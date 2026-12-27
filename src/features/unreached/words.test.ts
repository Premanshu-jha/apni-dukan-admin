import type { UnreachedBooking } from '../../api/types'
import { bySalon, howSoon, visitTime, whyText } from './words'

// 27 Dec 2026, 2:00 PM in India
const NOW = Date.parse('2026-12-27T08:30:00Z')

it('says today, tomorrow or the date, in India time', () => {
  expect(visitTime('2026-12-27T11:00:00Z', NOW)).toBe('Today, 4:30 PM')
  // 00:15 IST the next day is still the 27th in UTC
  expect(visitTime('2026-12-27T18:45:00Z', NOW)).toBe('Tomorrow, 12:15 AM')
  expect(visitTime('2026-12-30T05:30:00Z', NOW)).toBe('Wed 30 Dec, 11:00 AM')
})

it('says how soon, rounded down', () => {
  const at = (min: number) => new Date(NOW + min * 60_000).toISOString()
  expect(howSoon(at(179), NOW)).toBe('in 2 hours')
  expect(howSoon(at(60), NOW)).toBe('in 1 hour')
  expect(howSoon(at(59), NOW)).toBe('in 59 min')
  expect(howSoon(at(0), NOW)).toBe('now')
  expect(howSoon(at(-5), NOW)).toBe('started 5 min ago')
  expect(howSoon(at(49 * 60), NOW)).toBe('in 2 days')
})

it('keeps one salon together, in the order of its soonest visit', () => {
  const b = (bookingId: string, salonId: string) => ({ bookingId, salonId }) as UnreachedBooking
  expect(bySalon([b('1', 'a'), b('2', 'b'), b('3', 'a')]).map((g) => g.map((x) => x.bookingId))).toEqual([['1', '3'], ['2']])
})

it('says what to ask for each reason', () => {
  expect(whyText('NO_PHONE')).toContain('switch them on')
  expect(whyText('NOT_SENT')).toContain('keep trying')
})
