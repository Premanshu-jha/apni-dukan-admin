import { ApiError, explain, isNetwork } from '../../api/errors'
import type { ByHandItem, PaymentCheck, SalonSubscription } from '../../api/types'
import { dateIst } from '../../lib/time'

/**
 * Super admins' payment tools on a salon's page (backend #117, api.md §6a): Stop AutoPay (D5) and Check payment again
 * (D7), and the words for what each found or why it was refused.
 */

/** Why AutoPay is stopped: 3 to 300 characters (SubscriptionAdmin.reason). */
export function stopReasonProblem(reason: string): string | null {
  const t = reason.trim()
  if (t.length < 3) return 'Say why, in a few words (it goes on the salon\'s timeline)'
  if (t.length > 300) return 'At most 300 characters'
  return null
}

/** Approved at Razorpay and not over (SubscriptionService.autoPayApproved): it may take money by itself. */
const APPROVED = ['AUTHENTICATED', 'ACTIVE', 'PENDING', 'HALTED', 'PAUSED']

/** Stop AutoPay is offered while one may charge: Razorpay's, also after a failed charge it tries again, or a Google Play renewal. */
export function canStopAutoPay(s: SalonSubscription): boolean {
  return s.state === 'AUTOPAY' || s.googlePlay === true || APPROVED.includes(s.razorpayStatus ?? '')
}

/**
 * After Stop AutoPay: stopped, or (autoPayStopPending, Divya's change; missing until then) asked of Razorpay and not
 * confirmed yet, which the backend tries again by itself. Never "stopped" before Razorpay confirms.
 */
export function stoppedText(after: Pick<SalonSubscription, 'autoPayStopPending' | 'googlePlayStopPending'>): string {
  if (after.googlePlayStopPending && !after.autoPayStopPending) {
    return "Google Play stop pending: we asked Google to stop the renewal and it hasn't confirmed yet. It's tried again automatically until Google confirms. Paid time stays; the owner can set AutoPay up again."
  }
  if (after.googlePlayStopPending && after.autoPayStopPending) {
    return "AutoPay and Google Play stop pending: we asked Razorpay and Google and they haven't confirmed yet. It's tried again automatically until they confirm. Paid time stays; the owner can set AutoPay up again."
  }
  return after.autoPayStopPending
    ? "AutoPay stop pending: we asked Razorpay to cancel it and it hasn't confirmed yet. It's tried again automatically until Razorpay confirms. Paid time stays; the owner can set AutoPay up again."
    : 'AutoPay stopped. Paid time stays and nothing more is charged. The owner can set AutoPay up again.'
}

/** On a salon's page while Razorpay hasn't confirmed a cancel (GET …/subscription's autoPayStopPending, backend #124). */
export const STOP_PENDING_LINE =
  "AutoPay stop pending: Razorpay hasn't confirmed the cancel yet. It's tried again automatically until it does."

/** The same for a Google Play renewal (googlePlayStopPending, backend e42a052). */
export const PLAY_STOP_PENDING_LINE =
  "Google Play stop pending: Google hasn't confirmed the renewal is stopped yet. It's tried again automatically until it does."

/** The More menu's line for AutoPay cancels Razorpay hasn't confirmed (cancelsStuck, backend #124 M3). */
export function cancelsStuckText(n: number): string {
  return `${n === 1 ? '1 AutoPay cancel' : `${n} AutoPay cancels`} Razorpay hasn't confirmed: they may still charge.`
}

/** ApiError's own words when the body had no message (errors.ts). */
const NO_MESSAGE = 'Something went wrong. Please try again.'

/**
 * Part-paid (backend 36352fb): "Part-paid: ₹500 refunded at Razorpay, ₹499 still to refund"; null when it isn't
 * (paidElsewherePaise null or missing).
 */
export function partPaidText(r: { amountPaise: number; paidElsewherePaise?: number | null; remainingPaise?: number }): string | null {
  if (r.paidElsewherePaise === null || r.paidElsewherePaise === undefined) return null
  const remaining = r.remainingPaise ?? r.amountPaise - r.paidElsewherePaise
  return `Part-paid: ${rupeesOf(r.paidElsewherePaise)} refunded at Razorpay, ${rupeesOf(remaining)} still to refund`
}

/**
 * Paid back by hand's refusals (backend #124): a try on its way (check again in 10 minutes), or Razorpay already has
 * a refund: the backend's own message (backend 36352fb: for a part refund it names the amounts), else built from its
 * details, else "nothing more to do, it leaves the list by itself" (Deepak). Else as explain.
 */
export function settleErrorText(e: unknown): string {
  if (e instanceof ApiError && e.code === 'REFUND_IN_PROGRESS') {
    return "A refund try is on its way to Razorpay right now. Don't pay it back by hand yet: check again in 10 minutes."
  }
  if (e instanceof ApiError && e.code === 'REFUND_AT_RAZORPAY') {
    if (e.message && e.message !== NO_MESSAGE) return e.message
    const paid = typeof e.details.paidElsewherePaise === 'number' ? e.details.paidElsewherePaise : null
    const left = typeof e.details.remainingPaise === 'number' ? e.details.remainingPaise : null
    if (paid !== null && left !== null && left > 0) {
      return `Razorpay already has a refund of ${rupeesOf(paid)} of this payment: don't pay it back by hand. Refund the remaining ${rupeesOf(left)} in Razorpay's dashboard; it leaves this list by itself once Razorpay's refunds cover it.`
    }
    return 'Razorpay already has a refund of this payment: nothing more to do, it leaves this list by itself.'
  }
  return explain(e)
}

/** Check payment again reads a Razorpay subscription's paid invoices: only when there is one. */
export function canCheckPayment(s: SalonSubscription): boolean {
  return s.state !== 'NONE'
}

/** What applying one missed payment did (its webhook's answer: SubscriptionService.handle). */
const APPLIED: Record<string, string> = {
  // backend e42a052 (A1): what the charge did
  CREDITED: 'counted: it pays its month (another charge for that month goes back, if there was one)',
  REFUNDING_DOUBLE: 'a second charge for a month already paid: it is going back in full',
  REFUNDING_CLOSED: 'charged after the salon closed (or its owner deleted the account): it is going back in full',
  REFUNDING_AFTER_STOP: 'charged after AutoPay was stopped: it is going back in full',
  NOTHING: 'nothing changed for the salon',
  // An older backend's
  UPDATED: 'paid time added',
  REFUNDING: 'a second payment for a month already paid: it is being refunded',
  DUPLICATE: 'already counted',
  OLD: 'older than what is already counted',
}

export function appliedText(result: string): string {
  return APPLIED[result] ?? result.toLowerCase().replace(/_/g, ' ')
}

/** "Checked 3 paid payments at Razorpay: nothing was missed." or what was applied, and paid until when. */
export function checkText(r: PaymentCheck): { tone: 'good' | 'warn'; title: string; lines: string[] } {
  const paid = r.paidInvoices === 1 ? '1 paid payment' : `${r.paidInvoices} paid payments`
  const until = r.subscription.paidUntil ? `Paid until ${dateIst(r.subscription.paidUntil)}.` : null
  const unknown = (r.notAtRazorpay ?? []).map((id) => `Razorpay doesn't know AutoPay ${id}: probably made with our test keys. For another salon too? Then our Razorpay keys are probably wrong. Open Claude and say: "Razorpay doesn't know AutoPay ${id}, check our Razorpay keys."`)
  const tone = unknown.length > 0 ? 'warn' : 'good'
  if (r.applied.length === 0) {
    return { tone, title: `Checked ${paid} at Razorpay: nothing was missed`, lines: [until ?? 'Nothing to change.', ...unknown] }
  }
  const missed = r.applied.length === 1 ? '1 was missed and is applied now' : `${r.applied.length} were missed and are applied now`
  return {
    tone,
    title: `Checked ${paid} at Razorpay: ${missed}`,
    lines: [
      ...r.applied.map((a) => `${a.paymentId}${a.periodEnd ? ` (to ${dateIst(a.periodEnd)})` : ''}: ${appliedText(a.result)}`),
      ...(until ? [until] : []),
      ...unknown,
    ],
  }
}

/** The refusals of both tools, in words. `tool`: which one was tapped. */
export function paymentToolError(e: unknown, tool: 'stop' | 'check'): string {
  if (isNetwork(e)) {
    return tool === 'stop'
      ? "Not sure it went: you're offline or the server can't be reached. The section shows it once it loads again; stopping again is safe."
      : "You're offline or the server can't be reached. Try again."
  }
  if (e instanceof ApiError) {
    switch (e.code) {
      case 'SUBSCRIPTION_NOT_STARTED':
        return "This salon's subscription hasn't started yet (it starts at its first approval): nothing to do."
      case 'NO_AUTOPAY':
        return tool === 'stop'
          ? 'This salon has no AutoPay to stop (it may have been stopped already). The section now shows it.'
          : 'This salon never had an AutoPay at Razorpay, so there is no payment to check. A Google Play payment is checked in the Play Console.'
      case 'PAYMENTS_UNAVAILABLE':
        return "Razorpay didn't answer, so nothing was changed. Try again in a minute."
      case 'SUPER_ADMIN_ONLY':
        return 'Only a super admin can do this.'
    }
  }
  return explain(e)
}

// ---------- Refunds failing (salon plans, D6) ----------

/** The most the backend lists (SubscriptionAdmin.LIST_MAX). */
export const PLAN_REFUNDS_MAX = 200

/** Why the refund is owed (PlanChanges' refund reasons). */
export const PLAN_REFUND_REASONS: Record<string, string> = {
  SAME_MONTH: 'Paid twice for the same month',
  LATE_DIFFERENCE: 'A plan change paid too late: the difference goes back',
  SHOP_CLOSED: 'Charged after the salon closed: it all goes back',
  AFTER_STOP: 'Charged after AutoPay was stopped: it all goes back',
}

/** "₹1,999" (or "₹333.50") from paise. */
export function rupeesOf(paise: number): string {
  const r = paise / 100
  return `₹${r.toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(r) ? 0 : 2, maximumFractionDigits: 2 })}`
}

/** How it was paid back: 3 to 200 characters (SubscriptionAdmin.settled). */
export function settledNoteProblem(note: string): string | null {
  const t = note.trim()
  if (t.length < 3) return 'Say how it was paid back (e.g. "Refunded by hand in Razorpay, 17 Dec")'
  if (t.length > 200) return 'At most 200 characters'
  return null
}

/** The By hand list's kinds in plain words (SubscriptionAdmin.ByHandItem.kind, backend #155). */
export const BY_HAND_KINDS: Record<string, string> = {
  CAPTURE_FAILED: "A plan change's payment Razorpay didn't capture",
  PLAY_ORDER_REFUND_FAILED: "A Google Play refund that didn't go through",
  PLAY_REFUND_REPORT: "A refund's report to Google that didn't go through",
  PLAY_REPORT: "An in-app payment's report to Google",
  CHARGE_NO_SALON: 'A Razorpay charge no salon has',
  CHARGE_GONE_SHOP_UNKNOWN: "A charge to a closed shop, when it was made isn't known",
  CHARGE_CLOSED_NO_PAYMENT: 'A charge to a closed shop with no usable payment',
  PLAY_DROP_NO_REASON: 'Google charged a purchase the salon dropped',
  PAID_FOR_FREE_DAYS: 'Paid for free days: give it back',
}

/**
 * A payment for days we gave free: the steps to give it back, by where it was paid (Neha's Re-check). In full, and at
 * Google never with revoke, or the salon's plan stops. Null for another kind, or an id that is neither: the backend's words.
 */
export function giveBackSteps(i: Pick<ByHandItem, 'kind' | 'refId' | 'detail'>): string[] | null {
  if (i.kind !== 'PAID_FOR_FREE_DAYS') return null
  const google = /^GPA/i.test(i.refId)
  if (!google && !i.refId.startsWith('pay_')) return null
  const amount = /₹[\d,.]*\d/.exec(i.detail ?? '')?.[0]
  const words = `You paid${amount ? ` ${amount}` : ''} for days that are free. We gave it back; it takes some days.`
  return google
    ? [
        "Open Play Console, Order management, and search for this order.",
        `Refund the full amount${amount ? ` (${amount})` : ''}, WITHOUT revoke: with revoke the salon's plan stops.`,
        'Look there for the day of its next payment.',
        `Tell the owner: "${words} Google takes the next payment on [that day]."`,
        'Then tap Done here and write how.',
      ]
    : [
        "Open Razorpay's dashboard in live mode, and search for this payment.",
        `Refund the full amount${amount ? ` (${amount})` : ''}.`,
        `Tell the owner: "${words}"`,
        'Then tap Done here and write how.',
      ]
}

/** Its state where it is kept, in words. */
const BY_HAND_STATUS: Record<string, string> = {
  FAILED: 'failed',
  REFUSED: 'refused by Google',
  NO_STATE: "the salon's PIN code has no state",
  LATE: 'waiting over 20 hours',
  OPEN: 'waiting',
}

export function byHandKindText(kind: string): string {
  return BY_HAND_KINDS[kind] ?? kind
}

export function byHandStatusText(status: string): string {
  return BY_HAND_STATUS[status] ?? status.toLowerCase()
}

/** How it was finished: 3 to 200 characters (SubscriptionAdmin.byHandDone). */
export function byHandNoteProblem(note: string): string | null {
  const t = note.trim()
  if (t.length < 3) return 'Say how it was finished (e.g. "Refunded in Razorpay, 18 Dec")'
  if (t.length > 200) return 'At most 200 characters'
  return null
}

/** Done's and Resend's refusals (backend #155), in plain words. */
export function byHandErrorText(e: unknown, action: 'done' | 'resend'): string {
  if (isNetwork(e)) {
    return action === 'done'
      ? "Not sure it was marked: you're offline or the server can't be reached. Check the list, then try again."
      : "Not sure it was sent: you're offline or the server can't be reached. Check the list, then try again."
  }
  if (e instanceof ApiError) {
    switch (e.code) {
      case 'NOT_WAITING':
        return "This item isn't waiting any more (someone finished it, or it cleared by itself). The list now shows what is left."
      case 'NOT_RESENDABLE':
        return 'Only Google Play reports can be sent again. Mark this one done once it is finished.'
      case 'PIN_HAS_NO_STATE':
        return "The salon's PIN code has no known state, so the report can't go to Google. Fix the salon's PIN code first, then send it again."
      case 'VALIDATION_FAILED':
        return 'Say how it was finished: 3 to 200 characters.'
    }
  }
  return explain(e)
}
