import { formatInTimeZone } from 'date-fns-tz'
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
