import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { adminApi, keys } from '../../api/admin'
import { explain, fieldError, isApiError } from '../../api/errors'
import type { SalonPlans, SalonSubscription } from '../../api/types'
import { Banner, Button, Card, Sheet, TextArea } from '../../components/ui'
import { useFocusAfter } from '../../lib/focusAfter'
import { dateIst, dateTimeIst } from '../../lib/time'
import { canCheckPayment, canStopAutoPay, checkText, paymentToolError, PLAY_STOP_PENDING_LINE, STOP_PENDING_LINE, stoppedText, stopReasonProblem } from './paymentTools'

/** The last day to pay: hiddenFrom is the midnight (India time) starting the day after. */
function payBy(s: SalonSubscription): string {
  return dateIst(new Date(Date.parse(s.hiddenFrom!) - 1).toISOString())
}

function stateText(s: SalonSubscription): string {
  switch (s.state) {
    case 'NONE':
      return 'Not started (starts at its first approval)'
    case 'AUTOPAY':
      return 'AutoPay on'
    case 'TRIAL':
      return 'Free trial'
    case 'PAID':
      // autoPayFailed: an AutoPay that isn't running, e.g. Google Play retrying a failed renewal (backend #149, N1),
      // so "off" would be wrong while Google may still charge
      return s.autoPayFailed ? 'Paid (AutoPay not running)' : 'Paid (AutoPay off)'
    case 'GRACE':
      // Hidden whenever payments are set up (enforced = paymentsReady); before that nobody can pay, so nobody is hidden
      return s.enforced ? `Not paid: hidden after ${payBy(s)}` : "Not paid: not hidden while payments aren't set up"
    case 'HIDDEN':
      return s.enforced ? 'Not paid: hidden from customers' : "Not paid: not hidden while payments aren't set up"
  }
}

/** The plans by their names in the apps (Plan on the backend). */
export const PLAN_LABELS: Record<string, string> = { START: 'Start', GROW: 'Grow', PRO: 'Pro' }

function planName(plan: string): string {
  return PLAN_LABELS[plan] ?? plan
}

/** A plan change waiting (PlanChanges.Waiting.status), in words. */
const CHANGE_STATUS: Record<string, string> = {
  OPEN: 'started, the difference not paid yet',
  PAID: 'the difference is paid; the owner still has to approve the new AutoPay',
  APPROVED: 'the new AutoPay is approved; waiting for Razorpay to confirm it',
}

/** Paid past the trial's end (PlanRules.inTrial is false): a paid month is recorded after it. */
function paidPastTrial(s: Pick<SalonSubscription, 'trialEndsAt' | 'paidUntil'>): boolean {
  return !!s.trialEndsAt && !!s.paidUntil && Date.parse(s.paidUntil) > Date.parse(s.trialEndsAt)
}

/**
 * The free trial is the plan in effect, exactly as PlanRules.trialInEffect (backend b019c5b): before trial_ends_at
 * whatever was paid (state PAID or AUTOPAY then), and after it while nothing was paid past it and AutoPay's first
 * charge is on its way (autoPayOn: state AUTOPAY). With AutoPay set up the state is AUTOPAY, not TRIAL.
 */
export function inFreeTrial(s: Pick<SalonSubscription, 'state' | 'trialEndsAt' | 'paidUntil'>, now: number): boolean {
  if (s.state === 'TRIAL') return true
  if (!s.trialEndsAt || s.state === 'NONE') return false
  return now < Date.parse(s.trialEndsAt) || (s.state === 'AUTOPAY' && !paidPastTrial(s))
}

/**
 * The subscription's first line. In the free trial (Pro, nothing to pay): the AutoPay's plan and price only when one
 * is set up, "Free trial (Pro) · AutoPay: Grow ₹999 a month from 17 Jan 2027"; pricePerMonth alone would be Grow's
 * even with no plan picked.
 */
export function headline(s: SalonSubscription, now: number): string {
  if (!inFreeTrial(s, now)) return `${stateText(s)} · ₹${s.pricePerMonth} a month`
  const trial = `Free trial (${planName(s.plans?.trialPlan ?? 'PRO')})`
  const autoPayPlan = s.plans?.autoPayPlan
  // Paid ahead without AutoPay: a plan was paid for (the Paid until line says to when), so not "no plan picked"
  if (!autoPayPlan) return `${trial} · ${!paidPastTrial(s) ? 'no plan picked yet' : s.autoPayFailed ? 'AutoPay not running' : 'AutoPay off'}`
  const price = s.plans?.prices?.[autoPayPlan] ?? s.pricePerMonth
  const from = s.accessUntil ?? s.trialEndsAt
  return `${trial} · AutoPay: ${planName(autoPayPlan)} ₹${price} a month${from ? ` from ${dateIst(from)}` : ''}`
}

/** What the salon's plan is and what is about to change, one line each (nothing from an older backend). */
export function planLines(s: SalonSubscription): string[] {
  const p: SalonPlans | null | undefined = s.plans
  if (!p || s.state === 'NONE') return []
  const lines = [`Plan: ${planName(p.plan)}${s.state === 'TRIAL' ? ' (the free trial has its features)' : ''}`]
  if (p.autoPayPlan && p.autoPayPlan !== p.plan && !p.scheduledPlan) lines.push(`AutoPay is set up for ${planName(p.autoPayPlan)}`)
  if (p.scheduledPlan) {
    lines.push(`Moves to ${planName(p.scheduledPlan)}${p.scheduledFrom ? ` from ${dateIst(p.scheduledFrom)}` : ' at the next payment'}`)
  }
  if (p.change) {
    const status = CHANGE_STATUS[p.change.status] ?? p.change.status.toLowerCase()
    const by = p.change.approveBy ? ` (to finish by ${dateTimeIst(p.change.approveBy)})` : ''
    lines.push(`Changing to ${planName(p.change.plan)}: ${status}${by}`)
  }
  if (s.googlePlay) lines.push('AutoPay through Google Play: the owner changes or stops it in the Play Store')
  return lines
}

/** Razorpay's status in words. */
const RAZORPAY: Record<string, string> = {
  CREATED: 'payment screen opened, not approved',
  AUTHENTICATED: 'AutoPay approved, first charge to come',
  ACTIVE: 'AutoPay running',
  PENDING: 'last AutoPay charge failed, Razorpay retrying',
  HALTED: 'AutoPay stopped after failed charges',
  CANCELLED: 'AutoPay cancelled',
  COMPLETED: 'finished',
  EXPIRED: 'expired',
  PAUSED: 'paused',
}

/**
 * A salon's subscription on its page: its state and dates. A super admin can end a test salon's trial (its owner
 * signed in with an OTP test number), so Razorpay's reviewer lands on the payment screen.
 */
export function SubscriptionSection({ shopId, superAdmin, onAutoPayStopped }: { shopId: string; superAdmin: boolean; onAutoPayStopped?: () => void }) {
  const qc = useQueryClient()
  const sub = useQuery({ queryKey: keys.subscription(shopId), queryFn: () => adminApi.subscription(shopId) })
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null)
  // Super admins' payment tools (backend #117): Stop AutoPay's sheet, and Check payment again's answer
  const [stopping, setStopping] = useState(false)
  const [checking, setChecking] = useState(false)
  const [checked, setChecked] = useState<ReturnType<typeof checkText> | null>(null)
  const checkSent = useRef(false)
  const focusAfter = useFocusAfter()
  /** What stands against 30 more free days (below on the page) changes with the payment and AutoPay. */
  const readFreeDays = () => void qc.invalidateQueries({ queryKey: keys.freeDays(shopId) })

  /** Check payment again: once per tap (it calls Razorpay); what it found, and the subscription after. */
  async function checkPayment() {
    if (checkSent.current) return
    checkSent.current = true
    setChecking(true)
    // The last answer stays till this one is here: taken off at the tap, the buttons would move up under a second tap
    try {
      const r = await adminApi.checkPayment(shopId)
      qc.setQueryData(keys.subscription(shopId), r.subscription)
      setMessage(null)
      setChecked(checkText(r))
      readFreeDays()
      // Its note on the salon's timeline (the shop page's first entries)
      void qc.invalidateQueries({ queryKey: keys.shop(shopId), exact: true })
    } catch (e) {
      setChecked(null)
      setMessage({ tone: 'bad', text: paymentToolError(e, 'check') })
      if (isApiError(e, 'NO_AUTOPAY')) void sub.refetch()
    } finally {
      checkSent.current = false
      setChecking(false)
    }
  }

  async function endTrial() {
    if (!window.confirm('End this test salon’s free trial now? Its owner (the test number) will see the payment screen.')) return
    setBusy(true)
    setMessage(null)
    try {
      const after = await adminApi.endTestTrial(shopId)
      qc.setQueryData(keys.subscription(shopId), after)
      readFreeDays()
      setMessage(
        after.state === 'GRACE' || after.state === 'HIDDEN'
          ? { tone: 'good', text: 'Trial ended: the test number now sees the payment screen.' }
          : { tone: 'bad', text: `Trial ended, but it is ${stateText(after).toLowerCase()}: nothing to pay yet.` },
      )
    } catch (e) {
      setMessage({
        tone: 'bad',
        text: isApiError(e, 'NOT_A_TEST_SALON')
          ? 'Only a test salon’s trial can be ended (its owner signed in with an OTP test number).'
          : explain(e),
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="subscription" className="flex flex-col gap-2">
      <h2 id="subscription" className="scroll-mt-20 font-semibold outline-none focus-visible:ring-2 focus-visible:ring-brand">Subscription</h2>
      {sub.isPending ? (
        <Card className="text-sm text-muted">Loading…</Card>
      ) : sub.isError ? (
        <Card className="flex flex-col gap-2 text-sm">
          <p className="text-muted">Couldn't load the subscription: {explain(sub.error)}</p>
          <Button variant="secondary" busy={sub.isFetching} onClick={() => void sub.refetch()}>
            Try again
          </Button>
        </Card>
      ) : (
        <Card className="flex flex-col gap-1 text-sm">
          <p className="font-medium">
            {headline(sub.data, Date.now())}
          </p>
          {planLines(sub.data).map((l) => (
            <p key={l}>{l}</p>
          ))}
          {sub.data.autoPayFailed && <p className="text-bad">The last AutoPay payment didn't go through.</p>}
          {sub.data.autoPayStopPending && <p className="text-warn">{STOP_PENDING_LINE}</p>}
          {sub.data.googlePlayStopPending && <p className="text-warn">{PLAY_STOP_PENDING_LINE}</p>}
          {sub.data.trialEndsAt && <p className="text-muted">Free trial until {dateIst(sub.data.trialEndsAt)}</p>}
          {sub.data.paidUntil && <p className="text-muted">Paid until {dateIst(sub.data.paidUntil)}</p>}
          {sub.data.razorpayStatus && (
            <p className="text-muted">Razorpay: {RAZORPAY[sub.data.razorpayStatus] ?? sub.data.razorpayStatus.toLowerCase()}</p>
          )}
          {checked && (
            <Banner tone={checked.tone}>
              <span className="block font-semibold">{checked.title}</span>
              {checked.lines.map((l) => (
                <span key={l} className="mt-1 block [overflow-wrap:anywhere]">
                  {l}
                </span>
              ))}
            </Banner>
          )}
          {message && (
            <div id={`subscription-message-${shopId}`} tabIndex={-1} className="outline-none focus-visible:ring-2 focus-visible:ring-brand rounded-xl">
              <Banner tone={message.tone}>{message.text}</Banner>
            </div>
          )}
          {superAdmin && (canCheckPayment(sub.data) || canStopAutoPay(sub.data)) && (
            <div className="mt-1 flex flex-wrap gap-2">
              {canCheckPayment(sub.data) && (
                <Button variant="secondary" className="flex-1 text-sm" busy={checking} onClick={() => void checkPayment()}>
                  Check payment again
                </Button>
              )}
              {canStopAutoPay(sub.data) && (
                <Button variant="danger" className="flex-1 text-sm" disabled={checking} onClick={() => setStopping(true)}>
                  Stop AutoPay
                </Button>
              )}
            </div>
          )}
          {superAdmin && sub.data.testSalon && sub.data.state === 'TRIAL' && (
            <Button variant="secondary" busy={busy} onClick={() => void endTrial()}>
              End trial now (test salon)
            </Button>
          )}
        </Card>
      )}
      {stopping && sub.data && (
        <StopAutoPaySheet
          shopId={shopId}
          googlePlay={sub.data.googlePlay === true}
          onClose={() => setStopping(false)}
          onDone={(text, tone) => {
            setStopping(false)
            readFreeDays()
            if (tone === 'good') onAutoPayStopped?.()
            setChecked(null)
            setMessage({ tone, text })
            // The Stop AutoPay button the sheet would hand focus back to is gone: the result instead
            focusAfter(() => document.getElementById(`subscription-message-${shopId}`))
          }}
        />
      )}
    </section>
  )
}

/**
 * Stop AutoPay (D5): why (3 to 300 characters, on the salon's timeline), what it does, and a second tap. Focus starts
 * on the reason, never on the stop.
 */
function StopAutoPaySheet({ shopId, googlePlay, onClose, onDone }: { shopId: string; googlePlay: boolean; onClose: () => void; onDone: (text: string, tone: 'good' | 'bad') => void }) {
  const qc = useQueryClient()
  const [reason, setReason] = useState('')
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const problem = stopReasonProblem(reason)

  async function stop() {
    if (busy) return
    setTried(true)
    if (problem) return
    setBusy(true)
    setError(null)
    try {
      const after = await adminApi.stopAutoPay(shopId, reason.trim())
      qc.setQueryData(keys.subscription(shopId), after)
      void qc.invalidateQueries({ queryKey: keys.shop(shopId), exact: true })
      onDone(stoppedText(after), 'good')
    } catch (e) {
      if (isApiError(e, 'NO_AUTOPAY') || isApiError(e, 'SUBSCRIPTION_NOT_STARTED')) {
        void qc.invalidateQueries({ queryKey: keys.subscription(shopId) })
        onDone(paymentToolError(e, 'stop'), 'bad')
        return
      }
      setError(e)
      setBusy(false)
    }
  }

  return (
    <Sheet open title="Stop this salon's AutoPay?" onClose={busy ? () => {} : onClose}>
      <form
        className="flex flex-col gap-3 text-sm"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          void stop()
        }}
      >
        <ul className="flex list-disc flex-col gap-1 pl-5" aria-label="What happens">
          <li>Its AutoPay at Razorpay is cancelled{googlePlay ? ', and its Google Play subscription stops renewing' : ''}: nothing more is charged.</li>
          <li>Days already paid for stay. Nothing is refunded.</li>
          <li>The owner can set AutoPay up again in the app.</li>
        </ul>
        <TextArea
          id="stop-autopay-reason"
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
        {error !== null && !fieldError(error, 'reason') && <Banner tone="bad">{paymentToolError(error, 'stop')}</Banner>}
        <Button variant="danger" type="submit" busy={busy}>
          Yes, stop AutoPay
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          Keep AutoPay
        </Button>
      </form>
    </Sheet>
  )
}
