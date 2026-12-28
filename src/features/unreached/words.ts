import { formatInTimeZone } from 'date-fns-tz'
import { ApiError, explain, isNetwork } from '../../api/errors'
import type { UnreachedBooking } from '../../api/types'
import { IST, timeIst, todayInIndia } from '../../lib/time'

const DAY = 86_400_000

/** "Today, 4:30 PM", "Tomorrow, 11:00 AM", "Tue 30 Dec, 11:00 AM": when the customer comes. */
export function visitTime(startsAt: string, now: number): string {
  const day = todayInIndia(Date.parse(startsAt))
  const name =
    day === todayInIndia(now) ? 'Today' : day === todayInIndia(now + DAY) ? 'Tomorrow' : formatInTimeZone(new Date(startsAt), IST, 'EEE d MMM')
  return `${name}, ${timeIst(startsAt)}`
}

/** "in 2 hours", "in 25 min", "started 5 min ago": rounded down, so it never sounds further off than it is. */
export function howSoon(startsAt: string, now: number): string {
  const minutes = Math.floor((Date.parse(startsAt) - now) / 60_000)
  if (minutes < 0) return `started ${-minutes} min ago`
  if (minutes < 1) return 'now'
  if (minutes < 60) return `in ${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `in ${hours} ${hours === 1 ? 'hour' : 'hours'}`
  const days = Math.floor(hours / 24)
  return `in ${days} ${days === 1 ? 'day' : 'days'}`
}

export function whyText(why: UnreachedBooking['why']): string {
  return why === 'NO_PHONE'
    ? 'No phone there has booking alerts on. Ask them to open the app and switch them on.'
    : "Our message hasn't got through yet. We keep trying; tell them now."
}

/** One call for all of a salon's bookings: grouped, the salon with the soonest visit first (the list comes soonest first). */
export function bySalon(bookings: UnreachedBooking[]): UnreachedBooking[][] {
  const salons = new Map<string, UnreachedBooking[]>()
  for (const b of bookings) salons.set(b.salonId, [...(salons.get(b.salonId) ?? []), b])
  return [...salons.values()]
}

/** What to tell the salon: "Asha comes today, 4:30 PM: Haircut, with Ravi". */
export function whoComes(b: Pick<UnreachedBooking, 'customerName' | 'startsAt' | 'services' | 'barber'>, now: number): string {
  const when = visitTime(b.startsAt, now)
  const day = /^To(day|morrow)/.test(when) ? when.toLowerCase().replace(/[ap]m$/, (m) => m.toUpperCase()) : `on ${when}`
  return `${b.customerName ?? 'A customer (no name given)'} comes ${day}: ${b.services.join(', ')}${b.barber ? `, with ${b.barber}` : ''}`
}

/** The customer's number is shown from 3 hours before the visit (BookingAlerts.NUMBER_FROM). */
export const NUMBER_FROM_MS = 3 * 3_600_000

/**
 * Our words for the customer, when nobody at the salon answers (Deepak's R1). Cancelling is free while nobody there has seen the booking
 * (BookingService.cancel, BookingAlertStore.notKnown), so they cancel while we talk: seen later, a missed booking would count. Once it has
 * begun the app can't cancel it any more, and one nobody knew of by then never counts.
 */
export function tellCustomer(startsAt: string, now: number): string {
  const cant = `Hello, this is Clozest. We can't reach the salon for your booking at ${timeIst(startsAt)}, so please don't go.`
  const another = 'You can book another time or salon.'
  return Date.parse(startsAt) > now
    ? `${cant} Please cancel it in the app now, while we talk: then it doesn't count against you. ${another}`
    : `${cant} It doesn't count against you. ${another}`
}

/** Why the number wasn't shown, and what to do. `now`: when the answer came. */
export function numberProblem(e: unknown, now: number): string {
  if (isNetwork(e)) return "You're offline or the server can't be reached, so no number is shown. Tap Nobody answers again."
  if (e instanceof ApiError) {
    if (e.code === 'TOO_EARLY') {
      const from = typeof e.details.from === 'string' ? visitTime(e.details.from, now).replace(/^To/, 'to') : null
      return `Too early: the customer's number is shown from 3 hours before the visit${from ? ` (${from})` : ''}. Call the salon again until then.`
    }
    if (e.code === 'TOO_MANY_REQUESTS') {
      // The server says which of the two limits it is
      const again = e.retryAfterSeconds ? ` You can look again from ${visitTime(new Date(now + e.retryAfterSeconds * 1000).toISOString(), now).replace(/^To/, 'to')}.` : ''
      return `Limit reached. ${e.message}${again}`
    }
    if (e.code === 'SUPPORT_ONLY') return "Only support people and super admins see a customer's number. Ask one of them to call."
  }
  return explain(e)
}
