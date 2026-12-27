import { ApiError, explain } from '../../api/errors'
import type { FreeDays, SalonBooked } from '../../api/types'
import { clean, codePoints } from '../../lib/rules'
import { dateIst } from '../../lib/time'

/** The backend's rule for both reasons (SubscriptionAdmin.reason): 3 to 300 characters. */
export function freeDaysReasonProblem(reason: string): string {
  const n = codePoints(clean(reason))
  return n < 3 ? 'Write why, in at least 3 letters.' : n > 300 ? 'At most 300 letters.' : ''
}

export function newCustomersText(n: number): string {
  if (n === 0) return 'Nobody has booked for the first time through Clozest and come yet.'
  return `${n === 1 ? '1 person' : `${n} people`} booked for the first time through Clozest and came.`
}

/** All the salon's online bookings in one line; null when there never was one. */
export function bookingsLine(b: SalonBooked): string | null {
  if (b.made === 0) return null
  return `Online bookings: ${b.made} booked, ${b.came} came, ${b.missed} missed, ${b.cancelledBySalon + b.cancelledByCustomer} cancelled, ${b.toCome} still to come.`
}

/** With no new customer: why the number is 0, and what to do before giving the days. */
export function whyNobody(b: SalonBooked): string[] {
  if (b.made === 0) return ['Nobody booked this salon on Clozest.']
  const out: string[] = []
  if (b.neverStarted > 0) {
    out.push(
      `${b.neverStarted === 1 ? '1 booking was' : `${b.neverStarted} bookings were`} never started. Either nobody came, or the salon doesn't tap Start. Call and ask before you give the days: free days don't help a salon that doesn't use the app.`,
    )
  }
  if (b.cancelledBySalon > 0) out.push(`The salon cancelled ${b.cancelledBySalon === 1 ? '1 booking' : `${b.cancelledBySalon} bookings`} itself. Ask why.`)
  return out
}

/** Why the days can't be given, and what our person does, in words. `now`: AutoPay may have been charged once the trial is over. */
export function blockedText(blocked: string, trialEndsAt: string, now: number): string {
  switch (blocked) {
    case 'ALREADY_GIVEN':
      return 'This salon had its 30 more free days. They are given once.'
    case 'ALREADY_PAID':
      return "This salon has paid for a month already. Free days are only for the trial, so they can't be given."
    case 'SALON_CLOSED':
      return "This salon is closed, or its owner is gone. Free days can't be given."
    case 'AUTOPAY_ON':
      return Date.parse(trialEndsAt) <= now ? 'AutoPay is on, and may have taken the payment already. In this order:' : 'AutoPay is on and would take its first payment on the old day. In this order:'
    case 'AUTOPAY_STOPPING':
      return "Razorpay hasn't stopped the AutoPay yet. Try again in a few minutes."
    case 'PAYMENT_ON_ITS_WAY':
      return 'A payment of this salon is on its way. Tap Check payment again, or look again tomorrow.'
    case 'PAYMENT_SCREEN_OPEN':
      return 'The owner opened the payment screen. Ask them not to pay, and try again in about an hour.'
    case 'PLAN_CHANGE_WAITING':
      return 'The owner is changing the plan. Wait until that is done or over, then look again.'
    case 'GOOGLE_PLAY_ON':
      return "This salon pays through Google Play, so free days can't be given."
    case 'GOOGLE_PLAY_PENDING':
      return "The owner started a payment in Google Play that isn't finished. Look again tomorrow. (Check payment again doesn't help: it asks only Razorpay.)"
    default:
      return `They can't be given now. Open Claude and say: "Free days for a salon are refused with ${blocked}. What does it mean?"`
  }
}

/** AutoPay is on: what to do, in order. Once the trial is over, nobody stops an AutoPay that may just have paid. */
export function autoPaySteps(trialEndsAt: string, now: number): string[] {
  return [
    ...(Date.parse(trialEndsAt) <= now ? ['Tap Check payment again.', 'Nothing found? Tap Stop AutoPay.'] : ['Tap Stop AutoPay.']),
    'Tap Look again here, then give the days.',
    'Tell the owner to set AutoPay up again later.',
  ]
}

/** Codes of `blocked` that never change by waiting: nothing to read again. */
export const FOR_GOOD: string[] = ['ALREADY_GIVEN', 'ALREADY_PAID', 'SALON_CLOSED']

/** Those whose next step is a button of the Subscription part. */
export const AT_SUBSCRIPTION: string[] = ['AUTOPAY_ON', 'PAYMENT_ON_ITS_WAY']

/** Every 409 that means: nothing was given, and the salon says why. */
export const REFUSALS: string[] = [
  ...FOR_GOOD, ...AT_SUBSCRIPTION, 'AUTOPAY_STOPPING', 'PAYMENT_SCREEN_OPEN', 'PLAN_CHANGE_WAITING', 'GOOGLE_PLAY_ON', 'GOOGLE_PLAY_PENDING', 'SUBSCRIPTION_NOT_STARTED',
]

/** The AutoPays a 409 NOT_AT_RAZORPAY names. */
export function namedSubscriptions(e: ApiError): string[] {
  const ids = e.details.subscriptions
  return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : []
}

/** What to tell the owner once the days are given: on the phone, since a salon without alerts sees our message only in the app. */
export function tellOwner(until: string, wasOver: boolean): string {
  return wasOver
    ? `Your salon is on Clozest again, free until ${dateIst(until)}. Nothing to pay before then.`
    : `Your free trial now ends on ${dateIst(until)}. Nothing to pay before then.`
}

/** A refusal the words above don't cover. */
export function refusalText(e: ApiError, view: Pick<FreeDays, 'trialEndsAt'>, now: number): string {
  if (e.code === 'SUBSCRIPTION_NOT_STARTED') return "This salon isn't approved yet, so it has no free trial."
  return REFUSALS.includes(e.code) ? blockedText(e.code, view.trialEndsAt, now) : explain(e)
}
