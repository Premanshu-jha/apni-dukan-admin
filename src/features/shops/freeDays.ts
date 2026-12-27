import type { FreeDays } from '../../api/types'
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

/** Why the days can't be given, in words. */
export function blockedText(blocked: NonNullable<FreeDays['blocked']>, until: string): string {
  switch (blocked) {
    case 'ALREADY_GIVEN':
      return 'This salon had its 30 more free days. They are given once.'
    case 'ALREADY_PAID':
      return "This salon has paid for a month already. Free days are only for the trial, so they can't be given."
    case 'PAYMENT_ON_ITS_WAY':
      return "AutoPay's first payment is due now. Look again tomorrow."
    case 'SALON_CLOSED':
      return "This salon is closed, or its owner is gone. Free days can't be given."
    default:
      return `They can't be given now (${String(blocked)}). The trial ends ${dateIst(until)}.`
  }
}
