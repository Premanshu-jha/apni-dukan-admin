import { ApiError } from '../../api/errors'
import type { UnreachedBooking } from '../../api/types'
import { bySalon, howSoon, numberProblem, tellCustomer, visitTime, whoComes, whyText } from './words'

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

it('says who comes, for the call', () => {
  const b = { customerName: 'Asha', startsAt: '2026-12-27T11:00:00Z', services: ['Haircut', 'Shave'], barber: 'Ravi' }
  expect(whoComes(b, NOW)).toBe('Asha comes today, 4:30 PM: Haircut, Shave, with Ravi')
  expect(whoComes({ ...b, customerName: null, barber: null, startsAt: '2026-12-30T05:30:00Z' }, NOW)).toBe('A customer (no name given) comes on Wed 30 Dec, 11:00 AM: Haircut, Shave')
  expect(tellCustomer(b.startsAt, NOW)).toBe(
    "Hello, this is Clozest. We can't reach the salon for your booking at 4:30 PM, so please don't go. Please cancel it in the app now, while we talk: then it doesn't count against you. You can book another time or salon.",
  )
  // Begun: the app can't cancel it any more, and it never counts
  expect(tellCustomer(b.startsAt, Date.parse(b.startsAt))).not.toContain('cancel')
})

it("says why the customer's number isn't shown, and when it is", () => {
  const e = (status: number, code: string, message = 'x', details = {}, retry: number | null = null) => new ApiError(status, { code, message, details }, retry)
  expect(numberProblem(e(409, 'TOO_EARLY', 'x', { from: '2026-12-27T09:30:00Z' }), NOW)).toContain('(today, 3:00 PM)')
  expect(numberProblem(e(429, 'TOO_MANY_REQUESTS', 'Too many numbers in the last hour.', {}, 1800), NOW)).toBe('Limit reached. Too many numbers in the last hour. You can look again from today, 2:30 PM.')
  expect(numberProblem(e(429, 'TOO_MANY_REQUESTS', 'Ask somebody else on the team.'), NOW)).toBe('Limit reached. Ask somebody else on the team.')
  // Not the words about walk-ins' numbers that this code has elsewhere
  expect(numberProblem(e(403, 'SUPPORT_ONLY'), NOW)).not.toContain('walk-in')
  expect(numberProblem(ApiError.network(), NOW)).toContain('offline')
})

it('says what to ask for each reason', () => {
  expect(whyText('NO_PHONE')).toContain('switch them on')
  expect(whyText('NOT_SENT')).toContain('keep trying')
})
