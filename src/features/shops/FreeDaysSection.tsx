import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { adminApi, keys } from '../../api/admin'
import { ApiError, explain, fieldError, isApiError } from '../../api/errors'
import type { FreeDays } from '../../api/types'
import { CopyButton } from '../../components/CopyButton'
import { JumpTo } from '../../components/JumpTo'
import { Banner, Button, Card, Sheet, TextArea } from '../../components/ui'
import { useFocusAfter } from '../../lib/focusAfter'
import { clean } from '../../lib/rules'
import { dateIst, dateTimeIst } from '../../lib/time'
import { AT_SUBSCRIPTION, autoPaySteps, blockedText, bookingsLine, FOR_GOOD, freeDaysReasonProblem, namedSubscriptions, newCustomersText, REFUSALS, refusalText, tellOwner, whyNobody } from './freeDays'

type Result = { tone: 'good' | 'warn'; text: string }
interface Draft {
  reason: string
  override: string
}
const EMPTY: Draft = { reason: '', override: '' }

/**
 * "Give 30 more free days" on a salon's page (super admins only; the page asks for nothing from anybody else). It is
 * money and it is given once: the button opens a sheet (reasons, then a clear question, each with the sheet's half
 * second), one send at a time, and a lost answer is settled by reading again, never by guessing. Refused while money is
 * moving: the code says what to do, and the reasons typed stay for the next try. `autoPayStopped`: with the button above,
 * on this visit.
 */
export function FreeDaysSection({ shopId, salon, autoPayStopped }: { shopId: string; salon: string; autoPayStopped: boolean }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: keys.freeDays(shopId), queryFn: () => adminApi.freeDays(shopId) })
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<Draft>(EMPTY)
  const [result, setResult] = useState<Result | null>(null)
  /** What only the giving found out (Razorpay is asked then); the next read doesn't know it */
  const [refused, setRefused] = useState<ApiError | null>(null)
  const focusAfter = useFocusAfter()

  // Not approved yet (no trial to lengthen), or a server without this: nothing to show
  if (!q.data && (isApiError(q.error, 'SUBSCRIPTION_NOT_STARTED') || (isApiError(q.error) && q.error.status === 404))) return null

  function finished(next: Result, why: ApiError | null) {
    setOpen(false)
    setResult(next)
    setRefused(why)
    if (!why) setDraft(EMPTY)
    void qc.invalidateQueries({ queryKey: keys.subscription(shopId) })
    // Its line on the salon's timeline
    void qc.invalidateQueries({ queryKey: keys.shop(shopId), exact: true })
    focusAfter(() => document.getElementById('free-days-result'))
  }

  const v = q.data
  const now = Date.now()
  const line = v ? bookingsLine(v.bookings) : null
  const why = v ? (v.blocked ?? (refused && !v.given ? refused.code : null)) : null
  return (
    <section aria-labelledby="free-days" className="flex flex-col gap-2">
      <h2 id="free-days" className="font-semibold">
        30 more free days
      </h2>
      <Card className="flex flex-col gap-2 text-sm [overflow-wrap:anywhere]">
        {result && (
          <div id="free-days-result" tabIndex={-1} className="rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-brand">
            <Banner tone={result.tone}>{result.text}</Banner>
          </div>
        )}
        {!v ? (
          q.isError ? (
            <>
              <p className="text-muted">Couldn&apos;t read this: {explain(q.error)}</p>
              <Button variant="secondary" busy={q.isFetching} onClick={() => void q.refetch()}>
                Read again
              </Button>
            </>
          ) : (
            <p className="text-muted">Loading…</p>
          )
        ) : (
          <>
            {q.isError && <Banner tone="warn">Couldn&apos;t read this again, so it may be out of date: {explain(q.error)}</Banner>}
            <p className="font-medium">{newCustomersText(v.newCustomers)}</p>
            {line && <p className={v.newCustomers === 0 ? 'text-base font-semibold' : 'text-muted'}>{line}</p>}
            {v.newCustomers === 0 && !v.given && whyNobody(v.bookings).map((t) => <p key={t}>{t}</p>)}
            {autoPayStopped && !v.given && !FOR_GOOD.includes(v.blocked ?? '') && (
              <p className="font-medium text-warn">AutoPay is stopped. The free days are not given yet.</p>
            )}
            {v.given && <Given given={v.given} />}
            {why && !v.given && (
              <>
                <p className="font-medium">{v.blocked ? blockedText(v.blocked, v.trialEndsAt, now) : refusalText(refused!, v, now)}</p>
                {why === 'AUTOPAY_ON' && (
                  <ol aria-label="AutoPay is on: what to do" className="flex list-decimal flex-col gap-1 pl-5">
                    {autoPaySteps(v.trialEndsAt, now).map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ol>
                )}
                {AT_SUBSCRIPTION.includes(why) && <JumpTo to="subscription">Go to Subscription, on this page</JumpTo>}
                {v.blocked && !FOR_GOOD.includes(v.blocked) && (
                  <Button variant="secondary" busy={q.isFetching} onClick={() => void q.refetch()}>
                    Look again
                  </Button>
                )}
              </>
            )}
            {!v.given && !v.blocked && (
              <>
                <p>
                  The free trial {Date.parse(v.trialEndsAt) > now ? 'ends' : 'ended'} {dateIst(v.trialEndsAt)}. With 30 more free days it ends{' '}
                  {dateIst(v.until)}.
                </p>
                <p className="text-muted">Once per salon. Meant for a salon Clozest has brought no new customer.</p>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setResult(null)
                    setOpen(true)
                  }}
                >
                  Give 30 more free days
                </Button>
              </>
            )}
          </>
        )}
      </Card>
      {open && v && (
        <GiveSheet
          shopId={shopId}
          salon={salon}
          view={v}
          draft={draft}
          onDraft={setDraft}
          onClose={() => {
            setOpen(false)
            // Left after a "not sure": read what really happened
            void qc.invalidateQueries({ queryKey: keys.freeDays(shopId) })
          }}
          onDone={finished}
        />
      )}
    </section>
  )
}

function Given({ given }: { given: NonNullable<FreeDays['given']> }) {
  return (
    <div className="flex flex-col gap-1">
      <p>
        Given on {dateTimeIst(given.at)} by {given.by ?? 'a super admin'}. Free trial until {dateIst(given.until)}.
      </p>
      <p>Why: {given.reason}</p>
      {given.overrideReason && <p>Given all the same: {given.overrideReason}</p>}
      <p className="text-muted">
        New customers through Clozest then: {given.newCustomers}
      </p>
    </div>
  )
}

/** Given; `before`: the salon as it was. Someone else's days (a lost answer, two at once) read the same. */
function doneText(v: FreeDays, before: FreeDays): string {
  const until = v.given?.until ?? v.until
  return `30 more free days given. The free trial, with everything in Pro, now ends ${dateIst(until)}. The owner is told in the app and by notification. Call them too: "${tellOwner(until, Date.parse(before.trialEndsAt) <= Date.now())}"`
}

interface GiveProps {
  shopId: string
  salon: string
  view: FreeDays
  draft: Draft
  onDraft: (d: Draft) => void
  onClose: () => void
  onDone: (result: Result, refused: ApiError | null) => void
}

function GiveSheet({ shopId, salon, view, draft, onDraft, onClose, onDone }: GiveProps) {
  const qc = useQueryClient()
  const [step, setStep] = useState<'why' | 'sure' | 'search'>('why')
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [message, setMessage] = useState<string | null>(null)
  // The AutoPays Razorpay doesn't know, and the tick that somebody searched for exactly these
  const [unknown, setUnknown] = useState<string[]>([])
  const [searched, setSearched] = useState(false)
  const sending = useRef(false)
  const needsOverride = view.newCustomers > 0
  const problem = freeDaysReasonProblem(draft.reason)
  const overrideProblem = needsOverride ? freeDaysReasonProblem(draft.override) : ''
  const over = Date.parse(view.trialEndsAt) <= Date.now()

  async function look(): Promise<FreeDays | null> {
    try {
      const now = await adminApi.freeDays(shopId)
      qc.setQueryData(keys.freeDays(shopId), now)
      return now
    } catch {
      return null
    }
  }

  async function give() {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    setMessage(null)
    setError(null)
    try {
      const after = await adminApi.giveFreeDays(shopId, {
        reason: clean(draft.reason),
        // Never sent without new customers: the server wouldn't keep it
        ...(needsOverride ? { overrideReason: clean(draft.override) } : {}),
        ...(unknown.length > 0 && searched ? { notAtRazorpay: unknown } : {}),
      })
      qc.setQueryData(keys.freeDays(shopId), after)
      onDone({ tone: 'good', text: doneText(after, view) }, null)
      return
    } catch (e) {
      if (isApiError(e, 'HAS_NEW_CUSTOMERS')) {
        // Somebody came meanwhile: the second reason is asked for now
        const n = typeof e.details.newCustomers === 'number' ? e.details.newCustomers : 1
        const now = await look()
        if (!now || now.newCustomers === 0) qc.setQueryData(keys.freeDays(shopId), { ...(now ?? view), newCustomers: n })
        setStep('why')
        setMessage('Clozest has brought this salon new customers. Say why it gets free days all the same.')
      } else if (isApiError(e, 'NOT_AT_RAZORPAY')) {
        setUnknown(namedSubscriptions(e))
        setSearched(false)
        setTried(false)
        setStep('search')
      } else if (isApiError(e, 'PAYMENTS_UNAVAILABLE')) {
        setMessage("Razorpay doesn't answer. Nothing was given. Try again in a minute.")
      } else if (isApiError(e, 'TRY_AGAIN')) {
        const now = await look()
        if (now?.blocked) {
          onDone({ tone: 'warn', text: 'Nothing was given. Something changed at this salon just now:' }, e)
          return
        }
        setMessage('Something changed at this salon while Razorpay was asked. Nothing was given. Read the lines above, then tap again.')
      } else if (isApiError(e) && REFUSALS.includes(e.code)) {
        await look()
        onDone({ tone: 'warn', text: 'Nothing was given now.' }, e)
        return
      } else if (isApiError(e, 'VALIDATION_FAILED')) {
        if (fieldError(e, 'reason') || fieldError(e, 'overrideReason')) {
          setError(e)
          setStep('why')
        } else setMessage(`Nothing was given. ${explain(e)}`)
      } else if (!(e instanceof ApiError) || e.status === 0 || e.status >= 500) {
        // The answer may be lost after the days were given: read, don't guess
        const now = await look()
        if (now?.given) {
          onDone({ tone: 'good', text: doneText(now, view) }, null)
          return
        }
        setMessage("Not sure it went through: you're offline or the server can't be reached. Tap again: a salon can get these days only once.")
      } else {
        setMessage(explain(e))
      }
    }
    sending.current = false
    setBusy(false)
  }

  const asking = busy && (
    <p role="status" className="text-muted">
      Asking Razorpay whether a payment is on its way. This can take about 10 seconds: wait here.
    </p>
  )

  return (
    <Sheet
      open
      title={step === 'why' ? '30 more free days: why?' : step === 'sure' ? 'Give 30 more free days?' : "Razorpay doesn't know this AutoPay"}
      step={step}
      onClose={busy ? () => {} : onClose}
    >
      {step === 'why' ? (
        <form
          key="why"
          className="flex flex-col gap-3 text-sm"
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            setTried(true)
            if (problem || overrideProblem) return
            setMessage(null)
            setStep('sure')
          }}
        >
          {message && <Banner tone="warn">{message}</Banner>}
          <p>{newCustomersText(view.newCustomers)}</p>
          <TextArea
            id="free-days-reason"
            autoFocus
            label="Why (goes on the salon's timeline)"
            maxLength={300}
            value={draft.reason}
            onChange={(e) => {
              onDraft({ ...draft, reason: e.target.value })
              setError(null)
            }}
            error={(tried && problem) || fieldError(error, 'reason') || undefined}
          />
          {needsOverride && (
            <TextArea
              id="free-days-override"
              label="Why all the same, when Clozest brought new customers"
              maxLength={300}
              value={draft.override}
              onChange={(e) => {
                onDraft({ ...draft, override: e.target.value })
                setError(null)
              }}
              error={(tried && overrideProblem) || fieldError(error, 'overrideReason') || undefined}
            />
          )}
          <Button type="submit">Continue</Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </form>
      ) : step === 'sure' ? (
        <div key="sure" className="flex flex-col gap-3 text-sm [overflow-wrap:anywhere]">
          <ul className="flex list-disc flex-col gap-1 pl-5" aria-label="What happens">
            <li>
              <strong>{salon}</strong>: the free trial, with everything in Pro, runs until <strong>{dateIst(view.until)}</strong>.
            </li>
            {over && (
              <li>
                <strong>The 30 days start now.</strong> Can customers book this salon today? If not, wait: give them on the day they can.
              </li>
            )}
            <li>It is money: once per salon, and it can&apos;t be taken back.</li>
            <li>If the salon is hidden from customers, it is found again at once.</li>
            <li>The owner is told in the app and by notification.</li>
          </ul>
          {message && <Banner tone="bad">{message}</Banner>}
          {asking}
          <Button busy={busy} onClick={() => void give()}>
            Yes, give 30 more free days
          </Button>
          <Button variant="secondary" autoFocus disabled={busy} onClick={() => setStep('why')}>
            Go back
          </Button>
        </div>
      ) : (
        <form
          key="search"
          className="flex flex-col gap-3 text-sm [overflow-wrap:anywhere]"
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            setTried(true)
            if (searched) void give()
          }}
        >
          <p>Nothing was given. Trying again doesn&apos;t help until somebody has looked for {unknown.length === 1 ? 'it' : 'them'} at Razorpay.</p>
          <ul aria-label="AutoPays Razorpay doesn't know" className="flex flex-col gap-2">
            {unknown.map((id) => (
              <li key={id} className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono">{id}</span>
                <CopyButton text={id} label="Copy" name={`Copy ${id}`} />
              </li>
            ))}
          </ul>
          <ol className="flex list-decimal flex-col gap-2 pl-5" aria-label="What to do">
            <li>
              Open Razorpay&apos;s dashboard, Subscriptions, in <strong>live mode</strong>, and search for {unknown.length === 1 ? 'it' : 'each one'}.
            </li>
            <li>
              <strong>It isn&apos;t there:</strong> it was made with our test keys and can&apos;t take money. Tick below and give the days again.
            </li>
            <li>
              <strong>It is there:</strong> don&apos;t give the days. Open Claude and say: &quot;AutoPay {unknown.join(', ')} is in Razorpay, but our server says Razorpay doesn&apos;t know it.
              Check our Razorpay keys.&quot;
            </li>
          </ol>
          <Banner tone="warn">
            Did this come up for another salon before? Stop, and don&apos;t tick: our Razorpay keys are probably wrong. Open Claude and say: &quot;Razorpay doesn&apos;t know AutoPay {unknown.join(', ')}, check our Razorpay keys.&quot;
          </Banner>
          <label className="flex min-h-12 items-center gap-3 font-semibold">
            <input type="checkbox" className="h-6 w-6 shrink-0" checked={searched} disabled={busy} onChange={(e) => setSearched(e.target.checked)} />I searched: {unknown.length === 1 ? "it isn't" : "none of them is"} in Razorpay
          </label>
          {tried && !searched && (
            <p role="alert" className="text-bad">
              Search in Razorpay first, then tick.
            </p>
          )}
          {message && <Banner tone="bad">{message}</Banner>}
          {asking}
          <Button type="submit" busy={busy}>
            Give the days again
          </Button>
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            Don&apos;t give them
          </Button>
        </form>
      )}
    </Sheet>
  )
}
