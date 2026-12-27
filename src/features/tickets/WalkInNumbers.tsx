import { useEffect, useRef, useState } from 'react'
import { adminApi } from '../../api/admin'
import { isNetwork, phoneError } from '../../api/errors'
import type { WalkInHolder, WalkInNumberDeleted } from '../../api/types'
import { Banner, Button, Field, Sheet } from '../../components/ui'
import { normalizePhone } from '../../lib/phone'
import { WalkInWhatsAppStatus } from '../../components/WalkInWhatsAppStatus'
import { deletedText, heldText, LOYALTY_ONLY_NOTE, lookupErrorText, loyaltyOnly, runErrorText, salonLabel, shownNumber, WHAT_GOES_EACH, WHAT_STAYS } from '../shops/walkInNumber'

/** The lookup lists at most this many salons (SalonSupportService.LOOKUP_SALONS). */
const LOOKUP_MAX = 50

/** One salon's delete while it runs and after. */
interface Run {
  holder: WalkInHolder
  state: 'waiting' | 'deleting' | 'done' | 'failed'
  result?: WalkInNumberDeleted
  error?: unknown
}

type Step =
  | { at: 'enter' }
  | { at: 'pick'; phone: string; holders: WalkInHolder[] }
  | { at: 'confirm'; phone: string; holders: WalkInHolder[]; chosen: WalkInHolder[] }
  | { at: 'run'; phone: string; runs: Run[] }

/**
 * A ticket (M11): a walk-in asked us to delete their number. Look it up (which salons hold it, with real counts),
 * pick one salon or all, confirm on a second step that names the number and the salons, then one delete per salon,
 * one after another, with a result for each. `prefill`: the number they wrote from, if any (they can change it).
 * The number lives only in this open sheet: not stored, not logged.
 */
export function WalkInNumberSheet({ prefill, onClose }: { prefill: string | null; onClose: () => void }) {
  const [typed, setTyped] = useState(prefill ?? '')
  const [shown, setShown] = useState(false)
  const [step, setStep] = useState<Step>({ at: 'enter' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const sending = useRef(false)
  const normalized = normalizePhone(typed)
  const running = step.at === 'run' && step.runs.some((r) => r.state === 'waiting' || r.state === 'deleting')
  const finished = step.at === 'run' && !running

  useEffect(() => {
    // The delete buttons are gone: focus moves to Done, after the results (read out as they come)
    if (finished) document.getElementById('walk-in-done')?.focus()
  }, [finished])

  /** One lookup at a time: a double tap (or Enter and a tap) sends one, as each one counts toward the hour's 30. */
  async function lookup(e: React.FormEvent) {
    e.preventDefault()
    setShown(true)
    if (!normalized || sending.current) return
    sending.current = true
    setBusy(true)
    setError(null)
    try {
      const holders = await adminApi.lookupWalkInNumber(normalized)
      // One salon: it is the choice; several: support picks (one or all)
      setPicked(new Set(holders.length === 1 ? [holders[0].shopId] : []))
      setStep({ at: 'pick', phone: normalized, holders })
    } catch (err) {
      setError(err)
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  /** Each chosen salon in turn (one delete each), carrying on after a failure so every salon gets its own result. */
  async function run(phone: string, runs: Run[]) {
    if (sending.current) return
    sending.current = true
    let now = runs
    const put = (i: number, r: Partial<Run>) => {
      now = now.map((x, j) => (j === i ? { ...x, ...r } : x))
      setStep({ at: 'run', phone, runs: now })
    }
    setStep({ at: 'run', phone, runs: now })
    try {
      for (let i = 0; i < now.length; i++) {
        if (now[i].state !== 'waiting') continue
        put(i, { state: 'deleting', error: undefined })
        try {
          put(i, { state: 'done', result: await adminApi.deleteWalkInNumber(now[i].holder.shopId, phone) })
        } catch (err) {
          put(i, { state: 'failed', error: err })
        }
      }
    } finally {
      sending.current = false
    }
  }

  const title =
    step.at === 'enter'
      ? "Delete a walk-in's number"
      : step.at === 'pick'
        ? `Salons with ${shownNumber(step.phone)}`
        : step.at === 'confirm'
          ? `Delete ${shownNumber(step.phone)}?`
          : "Walk-in's number"

  return (
    <Sheet open title={title} onClose={busy || running ? () => {} : onClose} step={step.at === 'confirm' ? 'confirm' : undefined}>
      <div className="flex max-h-[75dvh] flex-col gap-4 overflow-y-auto">
        {step.at === 'enter' && (
          <form onSubmit={(e) => void lookup(e)} noValidate className="flex flex-col gap-4">
            <p className="text-sm text-muted">Someone who visited a salon as a walk-in wants their number deleted there. Find the salons that have it.</p>
            <WalkInWhatsAppStatus />
            <Field
              id="walk-in-lookup-phone"
              autoFocus
              label="Walk-in's mobile number"
              type="tel"
              inputMode="tel"
              autoComplete="off"
              placeholder="98480 12345"
              value={typed}
              onChange={(e) => {
                setTyped(e.target.value)
                setError(null)
              }}
              hint={
                prefill && normalizePhone(prefill) === normalized
                  ? 'The number they wrote from. Change it if they asked about another number.'
                  : 'Type or paste it as they gave it: +91, 0 and spaces are fine.'
              }
              error={(shown && !normalized ? "That isn't a 10-digit Indian mobile number." : undefined) ?? phoneError(error)}
            />
            {error !== null && !phoneError(error) && <Banner tone="bad">{lookupErrorText(error)}</Banner>}
            <div className="flex gap-2">
              <Button variant="secondary" className="flex-1" onClick={onClose} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" className="flex-1" busy={busy}>
                Find salons
              </Button>
            </div>
          </form>
        )}

        {step.at === 'pick' && step.holders.length === 0 && (
          <>
            <Banner tone="warn">
              <span className="block font-semibold">No salon has {shownNumber(step.phone)}</span>
              <span className="mt-1 block">
                No walk-in visit, birthday or loyalty at any salon has this number, so there is nothing to delete. Check the number with them.
              </span>
            </Banner>
            <div className="flex gap-2">
              <Button autoFocus variant="secondary" className="flex-1" onClick={() => setStep({ at: 'enter' })}>
                Change the number
              </Button>
              <Button variant="secondary" className="flex-1" onClick={onClose}>
                Close
              </Button>
            </div>
          </>
        )}

        {step.at === 'pick' && step.holders.length > 0 && (
          <PickSalons
            phone={step.phone}
            holders={step.holders}
            picked={picked}
            onPick={setPicked}
            onBack={() => setStep({ at: 'enter' })}
            onNext={() => setStep({ at: 'confirm', phone: step.phone, holders: step.holders, chosen: step.holders.filter((h) => picked.has(h.shopId)) })}
          />
        )}

        {step.at === 'confirm' && (
          <>
            <p className="text-sm [overflow-wrap:anywhere]">
              This deletes <span className="font-semibold">{shownNumber(step.phone)}</span>{' '}
              {step.chosen.length === 1 ? 'at' : `at these ${step.chosen.length} salons`}: the number on their walk-in visits, their
              WhatsApp yes, their birthday, come-back reminders, waiting messages and their loyalty there. This can't be undone.
            </p>
            <ul className="flex flex-col gap-1 text-sm font-semibold" aria-label="Salons to delete it at">
              {step.chosen.map((h) => (
                <li key={h.shopId} className="[overflow-wrap:anywhere]">
                  {salonLabel(h.shopCode, h.salonName)}
                </li>
              ))}
            </ul>
            <div className="flex flex-col gap-2">
              {/* Focus on Back, never on the delete: an Enter left over from the Next can't delete */}
              <Button autoFocus variant="secondary" onClick={() => setStep({ at: 'pick', phone: step.phone, holders: step.holders })}>
                Back
              </Button>
              <Button
                variant="danger"
                onClick={() => void run(step.phone, step.chosen.map((holder) => ({ holder, state: 'waiting' })))}
              >
                {step.chosen.length === 1
                  ? `Yes, delete ${shownNumber(step.phone)}`
                  : `Yes, delete ${shownNumber(step.phone)} at ${step.chosen.length} salons`}
              </Button>
            </div>
          </>
        )}

        {step.at === 'run' && (
          <>
            <ul className="flex flex-col gap-2 text-sm" aria-label="Deleting" aria-live="polite">
              {step.runs.map((r) => (
                <li key={r.holder.shopId} className="flex flex-col gap-1 rounded-xl border border-line px-3 py-2">
                  <span className="font-semibold [overflow-wrap:anywhere]">{salonLabel(r.holder.shopCode, r.holder.salonName)}</span>
                  {r.state === 'waiting' && <span className="text-muted">Waiting…</span>}
                  {r.state === 'deleting' && <span className="text-muted">Deleting…</span>}
                  {r.state === 'done' && r.result && <span className="text-good">{deletedText(r.result, r.holder)}</span>}
                  {r.state === 'failed' && (
                    <span className="text-bad">
                      {isNetwork(r.error)
                        ? "Not sure it went: you're offline or the server can't be reached. Deleting again is safe."
                        : `Not deleted: ${runErrorText(r.error)}`}
                    </span>
                  )}
                </li>
              ))}
            </ul>
            {finished && <Finished phone={step.phone} runs={step.runs} />}
            {finished && step.runs.some((r) => r.state === 'failed') && (
              <Button
                variant="secondary"
                onClick={() => void run(step.phone, step.runs.map((r) => (r.state === 'failed' ? { ...r, state: 'waiting' } : r)))}
              >
                Try again for the {step.runs.filter((r) => r.state === 'failed').length === 1 ? 'salon' : 'salons'} that failed
              </Button>
            )}
            <Button id="walk-in-done" variant="secondary" disabled={running} onClick={onClose}>
              {running ? 'Deleting…' : 'Done'}
            </Button>
          </>
        )}
      </div>
    </Sheet>
  )
}

function PickSalons({
  phone,
  holders,
  picked,
  onPick,
  onBack,
  onNext,
}: {
  phone: string
  holders: WalkInHolder[]
  picked: Set<string>
  onPick: (next: Set<string>) => void
  onBack: () => void
  onNext: () => void
}) {
  const all = picked.size === holders.length
  return (
    <>
      <p className="text-sm text-muted">
        {holders.length === 1 ? 'One salon has' : `${holders.length} salons have`} {shownNumber(phone)}. Delete it where they asked: one salon, or all.
      </p>
      {holders.length >= LOOKUP_MAX && (
        <Banner tone="warn">Only the first {LOOKUP_MAX} salons are shown. That many is unusual: ask a super admin before deleting.</Banner>
      )}
      {holders.length > 1 && (
        <Button variant="secondary" className="self-start text-sm" onClick={() => onPick(new Set(all ? [] : holders.map((h) => h.shopId)))}>
          {all ? 'Clear all' : `Choose all ${holders.length}`}
        </Button>
      )}
      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">Salons with {shownNumber(phone)}</legend>
        {holders.map((h, i) => (
          <label
            key={h.shopId}
            className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 text-sm ${picked.has(h.shopId) ? 'border-2 border-brand' : 'border-line'}`}
          >
            <input
              type="checkbox"
              autoFocus={i === 0}
              className="h-6 w-6 shrink-0 accent-brand"
              checked={picked.has(h.shopId)}
              onChange={() => {
                const next = new Set(picked)
                if (next.has(h.shopId)) next.delete(h.shopId)
                else next.add(h.shopId)
                onPick(next)
              }}
            />
            <span className="flex min-w-0 flex-col">
              <span className="font-semibold [overflow-wrap:anywhere]">{salonLabel(h.shopCode, h.salonName)}</span>
              <span className="text-muted">{heldText(h)}</span>
              {loyaltyOnly(h) && <span className="mt-1">{LOYALTY_ONLY_NOTE}</span>}
            </span>
          </label>
        ))}
      </fieldset>
      <div className="flex flex-col gap-2 text-sm">
        <p className="font-semibold">What goes, at each salon chosen:</p>
        <ul className="flex list-disc flex-col gap-1 pl-5" aria-label="What goes">
          {WHAT_GOES_EACH.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
        <p className="text-muted">{WHAT_STAYS}</p>
      </div>
      <div className="flex gap-2">
        <Button variant="secondary" className="flex-1" onClick={onBack}>
          Back
        </Button>
        <Button className="flex-1" disabled={picked.size === 0} onClick={onNext}>
          Next
        </Button>
      </div>
    </>
  )
}

/** After every salon answered: all done, some not, or nothing was left. */
function Finished({ phone, runs }: { phone: string; runs: Run[] }) {
  const failed = runs.filter((r) => r.state === 'failed').length
  if (failed > 0) {
    return (
      <Banner tone="bad">
        Not done at {failed} of {runs.length} {runs.length === 1 ? 'salon' : 'salons'} for {shownNumber(phone)}. Try again for{' '}
        {failed === 1 ? 'it' : 'them'}: deleting again is safe.
      </Banner>
    )
  }
  return (
    <Banner tone="good">
      <span className="block font-semibold">
        Deleted {shownNumber(phone)} at {runs.length === 1 ? salonLabel(runs[0].holder.shopCode, runs[0].holder.salonName) : `${runs.length} salons`}
      </span>
      <span className="mt-1 block">You can tell them it's done.</span>
    </Banner>
  )
}
