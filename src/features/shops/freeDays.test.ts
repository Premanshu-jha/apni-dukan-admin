import { ApiError } from '../../api/errors'
import type { SalonBooked } from '../../api/types'
import { autoPaySteps, blockedText, bookingsLine, freeDaysReasonProblem, namedSubscriptions, newCustomersText, REFUSALS, tellOwner, whyNobody } from './freeDays'

const END = '2027-01-20T06:30:00Z'
const BEFORE = Date.parse(END) - 1000
const booked = (over: Partial<SalonBooked> = {}): SalonBooked => ({ made: 0, came: 0, missed: 0, neverStarted: 0, cancelledBySalon: 0, cancelledByCustomer: 0, toCome: 0, ...over })

it('wants a reason of 3 to 300 characters, spaces not counted at the ends', () => {
  expect(freeDaysReasonProblem('  ab  ')).not.toBe('')
  expect(freeDaysReasonProblem('abc')).toBe('')
  expect(freeDaysReasonProblem('a'.repeat(300))).toBe('')
  expect(freeDaysReasonProblem('a'.repeat(301))).not.toBe('')
})

it('says how many came', () => {
  expect(newCustomersText(0)).toContain('Nobody')
  expect(newCustomersText(1)).toBe('1 person booked for the first time through Clozest and came.')
  expect(newCustomersText(4)).toBe('4 people booked for the first time through Clozest and came.')
})

it('says what became of the bookings, and why nobody new came', () => {
  expect(bookingsLine(booked())).toBeNull()
  expect(whyNobody(booked())).toEqual(['Nobody booked this salon on Clozest.'])
  expect(bookingsLine(booked({ made: 9, came: 2, missed: 3, cancelledBySalon: 1, cancelledByCustomer: 2, toCome: 1 }))).toBe('Online bookings: 9 booked, 2 came, 3 missed, 3 cancelled, 1 still to come.')
  const both = whyNobody(booked({ made: 26, missed: 25, neverStarted: 25, cancelledBySalon: 1 }))
  expect(both[0]).toMatch(/^25 bookings were never started\..*Call and ask before you give the days/)
  expect(both[1]).toBe('The salon cancelled 1 booking itself. Ask why.')
  expect(whyNobody(booked({ made: 1, toCome: 1 }))).toEqual([])
})

it('every code says what our person does', () => {
  for (const code of REFUSALS.filter((c) => c !== 'SUBSCRIPTION_NOT_STARTED')) expect(blockedText(code, END, BEFORE), code).not.toContain(code)
  expect(blockedText('AUTOPAY_STOPPING', END, BEFORE)).toContain('in a few minutes')
  expect(blockedText('PAYMENT_ON_ITS_WAY', END, BEFORE)).toContain('Check payment again')
  expect(blockedText('PAYMENT_SCREEN_OPEN', END, BEFORE)).toContain('Ask them not to pay')
  expect(blockedText('GOOGLE_PLAY_PENDING', END, BEFORE)).toContain('Look again tomorrow')
  // A reason a newer server sends is still said
  expect(blockedText('SOMETHING_NEW', END, BEFORE)).toContain('SOMETHING_NEW')
})

it('AutoPay on: once the trial is over, the payment is checked before anybody stops it', () => {
  expect(autoPaySteps(END, BEFORE)[0]).toBe('Tap Stop AutoPay.')
  expect(autoPaySteps(END, Date.parse(END)).slice(0, 3)).toEqual(['Tap Check payment again.', 'Nothing found? Tap Stop AutoPay.', 'Tap Look again here, then give the days.'])
  expect(blockedText('AUTOPAY_ON', END, Date.parse(END))).toContain('may have taken the payment already')
})

it('reads the AutoPays Razorpay does not know; what to tell the owner', () => {
  expect(namedSubscriptions(new ApiError(409, { code: 'NOT_AT_RAZORPAY', details: { subscriptions: ['sub_A', 7] } }))).toEqual(['sub_A'])
  expect(namedSubscriptions(new ApiError(409, { code: 'NOT_AT_RAZORPAY' }))).toEqual([])
  expect(tellOwner(END, true)).toBe('Your salon is on Clozest again, free until 20 Jan 2027. Nothing to pay before then.')
  expect(tellOwner(END, false)).not.toContain('again')
})
