import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { adminApi, keys } from '../../api/admin'
import { ApiError, explain, fieldError, isApiError } from '../../api/errors'
import type { FreeDays } from '../../api/types'
import { Banner, Button, Card, Sheet, TextArea } from '../../components/ui'
import { useFocusAfter } from '../../lib/focusAfter'
import { clean } from '../../lib/rules'
import { dateIst, dateTimeIst } from '../../lib/time'
import { blockedText, freeDaysReasonProblem, newCustomersText } from './freeDays'

type Result = { tone: 'good' | 'bad' | 'warn'; text: string }

/** 409s that mean: look at the salon again, nothing was given by this tap. */
const LOOK_AGAIN = ['ALREADY_GIVEN', 'ALREADY_PAID', 'PAYMENT_ON_ITS_WAY', 'SALON_CLOSED', 'SUBSCRIPTION_NOT_STARTED']

/**
 * "Give 30 more free days" on a salon's page (super admins only; the page asks for nothing from anybody else). It is
 * money and it is given once: the button opens a sheet (reasons, then a clear question, each with the sheet's half
 * second), one send at a time, and a lost answer is settled by reading again, never by guessing.
 */
export function FreeDaysSection({ shopId, salon }: { shopId: string; salon: string }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: keys.freeDays(shopId), queryFn: () => adminApi.freeDays(shopId) })
  const [open, setOpen] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const focusAfter = useFocusAfter()

  // Not approved yet (no trial to lengthen), or a server without this: nothing to show
  if (!q.data && (isApiError(q.error, 'SUBSCRIPTION_NOT_STARTED') || (isApiError(q.error) && q.error.status === 404))) return null

  function finished(next: Result) {
    setOpen(false)
    setResult(next)
    void qc.invalidateQueries({ queryKey: keys.subscription(shopId) })
    // Its line on the salon's timeline
    void qc.invalidateQueries({ queryKey: keys.shop(shopId), exact: true })
    focusAfter(() => document.getElementById('free-days-result'))
  }

  const v = q.data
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
            <p className="font-medium">{newCustomersText(v.newCustomers)}</p>
            {v.given ? (
              <Given given={v.given} />
            ) : v.blocked ? (
              <p>{blockedText(v.blocked, v.trialEndsAt)}</p>
            ) : (
              <>
                <p>
                  The free trial {Date.parse(v.trialEndsAt) > Date.now() ? 'ends' : 'ended'} {dateIst(v.trialEndsAt)}. With 30 more free days it ends{' '}
                  {dateIst(v.until)}.
                </p>
                {v.autoPay && <p className="text-warn">AutoPay is set up: giving the days stops it, and the owner has to set it up again.</p>}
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

function doneText(v: FreeDays, stoppedAutoPay: boolean): string {
  const until = v.given?.until ?? v.until
  return `30 more free days given. The free trial, with everything in Pro, now ends ${dateIst(until)}. The owner is told in the app and by notification.${
    stoppedAutoPay ? ' AutoPay is stopped: the owner has to set it up again.' : ''
  }`
}

function GiveSheet({
  shopId,
  salon,
  view,
  onClose,
  onDone,
}: {
  shopId: string
  salon: string
  view: FreeDays
  onClose: () => void
  onDone: (result: Result) => void
}) {
  const qc = useQueryClient()
  const [step, setStep] = useState<'why' | 'sure'>('why')
  const [reason, setReason] = useState('')
  const [override, setOverride] = useState('')
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [message, setMessage] = useState<string | null>(null)
  const sending = useRef(false)
  const needsOverride = view.newCustomers > 0
  const problem = freeDaysReasonProblem(reason)
  const overrideProblem = needsOverride ? freeDaysReasonProblem(override) : ''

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
    const stopAutoPay = view.autoPay
    try {
      const after = await adminApi.giveFreeDays(shopId, {
        reason: clean(reason),
        ...(needsOverride ? { overrideReason: clean(override) } : {}),
        ...(stopAutoPay ? { stopAutoPay: true } : {}),
      })
      qc.setQueryData(keys.freeDays(shopId), after)
      onDone({ tone: 'good', text: doneText(after, stopAutoPay) })
      return
    } catch (e) {
      if (isApiError(e, 'HAS_NEW_CUSTOMERS')) {
        // Somebody came meanwhile: the second reason is asked for now
        const n = typeof e.details.newCustomers === 'number' ? e.details.newCustomers : 1
        const now = await look()
        if (!now || now.newCustomers === 0) qc.setQueryData(keys.freeDays(shopId), { ...view, newCustomers: n })
        setStep('why')
        setMessage('Clozest has brought this salon new customers. Say why it gets free days all the same.')
      } else if (isApiError(e, 'AUTOPAY_ON')) {
        const now = await look()
        if (!now?.autoPay) qc.setQueryData(keys.freeDays(shopId), { ...view, autoPay: true })
        setMessage('AutoPay was set up meanwhile. Read what happens to it, then tap Yes again.')
      } else if (isApiError(e) && LOOK_AGAIN.includes(e.code)) {
        await look()
        onDone({ tone: 'warn', text: `Nothing was given now. ${e.message}` })
        return
      } else if (isApiError(e, 'VALIDATION_FAILED')) {
        setError(e)
        setStep('why')
      } else if (!(e instanceof ApiError) || e.status === 0 || e.status >= 500) {
        // The answer may be lost after the days were given: read, don't guess
        const now = await look()
        if (now?.given) {
          onDone({ tone: 'good', text: doneText(now, stopAutoPay) })
          return
        }
        setMessage("Not sure it went through: you're offline or the server can't be reached. Tap Yes again: a salon can get these days only once.")
      } else {
        setMessage(explain(e))
      }
    }
    sending.current = false
    setBusy(false)
  }

  return (
    <Sheet open title={step === 'why' ? '30 more free days: why?' : 'Give 30 more free days?'} step={step} onClose={busy ? () => {} : onClose}>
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
            value={reason}
            onChange={(e) => {
              setReason(e.target.value)
              setError(null)
            }}
            error={(tried && problem) || fieldError(error, 'reason') || undefined}
          />
          {needsOverride && (
            <TextArea
              id="free-days-override"
              label="Why all the same, when Clozest brought new customers"
              maxLength={300}
              value={override}
              onChange={(e) => {
                setOverride(e.target.value)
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
      ) : (
        <div key="sure" className="flex flex-col gap-3 text-sm [overflow-wrap:anywhere]">
          <ul className="flex list-disc flex-col gap-1 pl-5" aria-label="What happens">
            <li>
              <strong>{salon}</strong>: the free trial, with everything in Pro, runs until <strong>{dateIst(view.until)}</strong>.
            </li>
            <li>It is money: once per salon, and it can&apos;t be taken back.</li>
            <li>If the salon is hidden from customers, it is found again at once.</li>
            {view.autoPay && (
              <li>
                <strong>Its AutoPay is stopped.</strong> The owner has to set it up again, and a payment screen open on their phone no longer works.
              </li>
            )}
            <li>The owner is told in the app and by notification.</li>
          </ul>
          {message && <Banner tone="bad">{message}</Banner>}
          <Button busy={busy} onClick={() => void give()}>
            Yes, give 30 more free days
          </Button>
          <Button variant="secondary" autoFocus disabled={busy} onClick={() => setStep('why')}>
            Go back
          </Button>
        </div>
      )}
    </Sheet>
  )
}
