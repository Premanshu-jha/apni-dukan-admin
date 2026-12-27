import { blockedText, freeDaysReasonProblem, newCustomersText } from './freeDays'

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

it('says why they cannot be given', () => {
  expect(blockedText('ALREADY_PAID', '2027-01-20T06:30:00Z')).toContain('paid for a month')
  expect(blockedText('PAYMENT_ON_ITS_WAY', '2027-01-20T06:30:00Z')).toContain('tomorrow')
  // A reason a newer server sends is still said
  expect(blockedText('SOMETHING_NEW' as 'SALON_CLOSED', '2027-01-20T06:30:00Z')).toContain('SOMETHING_NEW')
})
