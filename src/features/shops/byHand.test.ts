import { describe, expect, it } from 'vitest'
import { ApiError } from '../../api/errors'
import { BY_HAND_KINDS, byHandErrorText, byHandKindText, byHandNoteProblem, byHandStatusText, giveBackSteps } from './paymentTools'

describe('the By hand list in plain words (backend #155)', () => {
  it('every kind the backend sends has words; an unknown one shows as sent', () => {
    for (const k of ['CAPTURE_FAILED', 'PLAY_ORDER_REFUND_FAILED', 'PLAY_REFUND_REPORT', 'PLAY_REPORT', 'CHARGE_NO_SALON', 'CHARGE_GONE_SHOP_UNKNOWN', 'CHARGE_CLOSED_NO_PAYMENT', 'PLAY_DROP_NO_REASON', 'PAID_FOR_FREE_DAYS']) {
      expect(BY_HAND_KINDS[k], k).toBeTruthy()
    }
    expect(byHandKindText('PLAY_REPORT')).toBe("An in-app payment's report to Google")
    expect(byHandKindText('SOMETHING_NEW')).toBe('SOMETHING_NEW')
  })
  it('statuses: FAILED, REFUSED, NO_STATE, LATE, OPEN; else lower case', () => {
    expect(byHandStatusText('FAILED')).toBe('failed')
    expect(byHandStatusText('REFUSED')).toBe('refused by Google')
    expect(byHandStatusText('NO_STATE')).toBe("the salon's PIN code has no state")
    expect(byHandStatusText('LATE')).toBe('waiting over 20 hours')
    expect(byHandStatusText('OPEN')).toBe('waiting')
    expect(byHandStatusText('PENDING')).toBe('pending')
  })
  it('a payment for free days: in full at Razorpay; at Google in full WITHOUT revoke; another kind or id keeps the backend\'s words', () => {
    const detail = '₹1,999 paid on 11 Dec 2026 with Razorpay, free until 10 Jan 2027'
    const razorpay = giveBackSteps({ kind: 'PAID_FOR_FREE_DAYS', refId: 'pay_A1', detail })!.join(' ')
    expect(razorpay).toContain("Razorpay's dashboard")
    expect(razorpay).toContain('Refund the full amount (₹1,999).')
    expect(razorpay).not.toMatch(/revoke|Google/)
    const google = giveBackSteps({ kind: 'PAID_FOR_FREE_DAYS', refId: 'GPA.3344-1', detail: null })!.join(' ')
    expect(google).toContain('Refund the full amount, WITHOUT revoke')
    expect(google).toContain('Google takes the next payment on')
    expect(giveBackSteps({ kind: 'PAID_FOR_FREE_DAYS', refId: 'x', detail })).toBeNull()
    expect(giveBackSteps({ kind: 'CHARGE_NO_SALON', refId: 'pay_A1', detail })).toBeNull()
  })
  it("Done's note: 3 to 200 characters", () => {
    expect(byHandNoteProblem('  ab ')).toMatch(/^Say how it was finished/)
    expect(byHandNoteProblem('abc')).toBeNull()
    expect(byHandNoteProblem('x'.repeat(201))).toBe('At most 200 characters')
  })
  it('each refusal in plain words', () => {
    const e = (status: number, code: string) => new ApiError(status, { code, message: 'x', details: {} })
    expect(byHandErrorText(e(404, 'NOT_WAITING'), 'done')).toMatch(/^This item isn't waiting any more/)
    expect(byHandErrorText(e(404, 'NOT_WAITING'), 'resend')).toMatch(/^This item isn't waiting any more/)
    expect(byHandErrorText(e(409, 'NOT_RESENDABLE'), 'resend')).toBe('Only Google Play reports can be sent again. Mark this one done once it is finished.')
    expect(byHandErrorText(e(409, 'PIN_HAS_NO_STATE'), 'resend')).toBe(
      "The salon's PIN code has no known state, so the report can't go to Google. Fix the salon's PIN code first, then send it again.",
    )
    expect(byHandErrorText(e(400, 'VALIDATION_FAILED'), 'done')).toBe('Say how it was finished: 3 to 200 characters.')
  })
})
