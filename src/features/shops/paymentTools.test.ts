import { describe, expect, it } from 'vitest'
import { ApiError } from '../../api/errors'
import type { SalonSubscription } from '../../api/types'
import { partPaidText, appliedText, cancelsStuckText, settleErrorText, STOP_PENDING_LINE, stoppedText, canCheckPayment, canStopAutoPay, checkText, paymentToolError, PLAN_REFUND_REASONS, rupeesOf, settledNoteProblem, stopReasonProblem } from './paymentTools'

const sub = (over: Partial<SalonSubscription>) => ({ state: 'AUTOPAY', razorpayStatus: 'ACTIVE', paidUntil: '2027-01-17T18:30:00Z', ...over }) as SalonSubscription

describe("super admins' payment tools (backend #117)", () => {
  it('Stop AutoPay while one runs (Razorpay or Google Play); Check payment again for every salon whose trial began', () => {
    expect(canStopAutoPay(sub({}))).toBe(true)
    expect(canStopAutoPay(sub({ state: 'PAID', googlePlay: true }))).toBe(true)
    expect(canStopAutoPay(sub({ state: 'PAID', googlePlay: false, razorpayStatus: null }))).toBe(false)
    // Razorpay tries a failed charge again: it may still take money
    expect(canStopAutoPay(sub({ state: 'GRACE', razorpayStatus: 'PENDING' }))).toBe(true)
    for (const over of ['CREATED', 'CANCELLED', 'COMPLETED', 'EXPIRED', null]) expect(canStopAutoPay(sub({ state: 'GRACE', razorpayStatus: over })), String(over)).toBe(false)
    expect(canCheckPayment(sub({ state: 'PAID' }))).toBe(true)
    // Stopped: the salon's row forgets its AutoPay, but a payment made just before is still found
    expect(canCheckPayment(sub({ state: 'GRACE', razorpayStatus: null }))).toBe(true)
    expect(canCheckPayment(sub({ state: 'NONE' }))).toBe(false)
  })

  it('the reason is 3 to 300 characters, as the backend checks it', () => {
    expect(stopReasonProblem('  ab ')).toMatch(/^Say why/)
    expect(stopReasonProblem('Owner asked on CLZ-1042')).toBeNull()
    expect(stopReasonProblem('x'.repeat(301))).toBe('At most 300 characters')
    expect(settledNoteProblem('ok')).toMatch(/^Say how/)
    expect(settledNoteProblem('x'.repeat(201))).toBe('At most 200 characters')
    expect(settledNoteProblem('Refunded in Razorpay')).toBeNull()
  })

  it('what Check payment again found: nothing missed, or each applied with its result', () => {
    const none = checkText({ paidInvoices: 3, applied: [], subscription: sub({}) })
    expect(none.title).toBe('Checked 3 paid payments at Razorpay: nothing was missed')
    expect(none.lines[0]).toMatch(/^Paid until \d{1,2} \w{3} 2027\.$/)
    const one = checkText({ paidInvoices: 1, applied: [{ paymentId: 'pay_A1', periodEnd: '2027-01-17T18:30:00Z', result: 'CREDITED' }], subscription: sub({}) })
    expect(one.title).toBe('Checked 1 paid payment at Razorpay: 1 was missed and is applied now')
    expect(one.lines[0]).toMatch(/^pay_A1 \(to \d{1,2} \w{3} 2027\): counted: it pays its month/)
    expect(one.tone).toBe('good')
    const unknown = checkText({ paidInvoices: 0, applied: [], subscription: sub({ paidUntil: null }), notAtRazorpay: ['sub_X'] })
    expect(unknown.tone).toBe('warn')
    expect(unknown.lines.join(' ')).toContain("Razorpay doesn't know AutoPay sub_X: probably made with our test keys.")
    expect(appliedText('REFUNDING')).toMatch(/being refunded/)
    expect(appliedText('SOMETHING_NEW')).toBe('something new')
  })

  it('the refusals in words', () => {
    const e = (code: string) => new ApiError(409, { code, message: 'x' })
    expect(paymentToolError(e('NO_AUTOPAY'), 'stop')).toMatch(/no AutoPay to stop/)
    expect(paymentToolError(e('NO_AUTOPAY'), 'check')).toMatch(/never had an AutoPay at Razorpay/)
    expect(paymentToolError(e('SUBSCRIPTION_NOT_STARTED'), 'stop')).toMatch(/hasn't started yet/)
    expect(paymentToolError(new ApiError(503, { code: 'PAYMENTS_UNAVAILABLE', message: 'x' }), 'check')).toBe("Razorpay didn't answer, so nothing was changed. Try again in a minute.")
    expect(paymentToolError(ApiError.network(), 'stop')).toMatch(/^Not sure it went/)
  })

  it('failing refunds: rupees, and why each is owed', () => {
    expect(rupeesOf(199900)).toBe('₹1,999')
    expect(rupeesOf(33350)).toBe('₹333.50')
    expect(PLAN_REFUND_REASONS.SAME_MONTH).toBe('Paid twice for the same month')
  })
})

describe('Stop AutoPay answering autoPayStopPending (Divya, coming)', () => {
  it('pending says so and that it is retried; missing or false: stopped', () => {
    expect(stoppedText({ autoPayStopPending: true })).toMatch(/^AutoPay stop pending: .*tried again automatically/)
    expect(stoppedText({})).toMatch(/^AutoPay stopped\./)
    expect(stoppedText({ autoPayStopPending: false })).toMatch(/^AutoPay stopped\./)
  })
})

describe('backend #124: cancels not confirmed, and Paid back by hand refused', () => {
  it('says cancels Razorpay has not confirmed may still charge; the salon page line', () => {
    expect(cancelsStuckText(1)).toBe("1 AutoPay cancel Razorpay hasn't confirmed: they may still charge.")
    expect(cancelsStuckText(3)).toBe("3 AutoPay cancels Razorpay hasn't confirmed: they may still charge.")
    expect(STOP_PENDING_LINE).toMatch(/^AutoPay stop pending: .*tried again automatically/)
  })
  it('a try on its way: check again in 10 minutes; Razorpay has one: nothing more to do (Deepak)', () => {
    expect(settleErrorText(new ApiError(409, { code: 'REFUND_IN_PROGRESS', message: 'x' }))).toMatch(/check again in 10 minutes\.$/)
    // No message from the backend: ours
    const atRazorpay = 'Razorpay already has a refund of this payment: nothing more to do, it leaves this list by itself.'
    expect(settleErrorText(new ApiError(409, { code: 'REFUND_AT_RAZORPAY', message: '', details: { refundId: 'rfnd_9Q', status: 'processed' } }))).toBe(atRazorpay)
    expect(settleErrorText(new ApiError(409, { code: 'REFUND_AT_RAZORPAY', details: {} }))).toBe(atRazorpay)
  })
  it('backend 36352fb: its own message, else built from the part refund\'s details', () => {
    const said = "Razorpay already has a refund of ₹500 of this payment's ₹999 (processed): don't pay it back by hand. Refund the remaining ₹499 in Razorpay's dashboard; it leaves this list by itself once Razorpay's refunds cover it."
    expect(settleErrorText(new ApiError(409, { code: 'REFUND_AT_RAZORPAY', message: said, details: { paidElsewherePaise: 50000, remainingPaise: 49900 } }))).toBe(said)
    expect(settleErrorText(new ApiError(409, { code: 'REFUND_AT_RAZORPAY', message: '', details: { refundId: 'rfnd_1', status: 'processed', paidElsewherePaise: 50000, remainingPaise: 49950 } }))).toBe(
      "Razorpay already has a refund of ₹500 of this payment: don't pay it back by hand. Refund the remaining ₹499.50 in Razorpay's dashboard; it leaves this list by itself once Razorpay's refunds cover it.",
    )
  })
  it('a part-paid row: what Razorpay refunded and what is left; nothing for a row that isn\'t', () => {
    expect(partPaidText({ amountPaise: 99900, paidElsewherePaise: 50000, remainingPaise: 49900 })).toBe('Part-paid: ₹500 refunded at Razorpay, ₹499 still to refund')
    // remainingPaise missing: worked out
    expect(partPaidText({ amountPaise: 33350, paidElsewherePaise: 10000 })).toBe('Part-paid: ₹100 refunded at Razorpay, ₹233.50 still to refund')
    expect(partPaidText({ amountPaise: 99900, paidElsewherePaise: null, remainingPaise: 99900 })).toBeNull()
    expect(partPaidText({ amountPaise: 99900 })).toBeNull()
  })
})

describe('backend e42a052: what each applied charge did, a closed salon, Google Play stop pending', () => {
  it('each result in plain words; "nothing changed" only for NOTHING', () => {
    expect(appliedText('REFUNDING_DOUBLE')).toBe('a second charge for a month already paid: it is going back in full')
    expect(appliedText('REFUNDING_CLOSED')).toMatch(/^charged after the salon closed .* going back in full$/)
    expect(appliedText('NOTHING')).toBe('nothing changed for the salon')
    expect(appliedText('REFUNDING_AFTER_STOP')).toBe('charged after AutoPay was stopped: it is going back in full')
    expect(PLAN_REFUND_REASONS.AFTER_STOP).toBe('Charged after AutoPay was stopped: it all goes back')
    for (const r of ['CREDITED', 'REFUNDING_DOUBLE', 'REFUNDING_CLOSED', 'REFUNDING_AFTER_STOP', 'UPDATED', 'REFUNDING', 'DUPLICATE', 'OLD']) expect(appliedText(r), r).not.toMatch(/nothing changed/)
    expect(PLAN_REFUND_REASONS.SHOP_CLOSED).toBe('Charged after the salon closed: it all goes back')
  })
  it('Stop AutoPay with Google Play not confirmed yet', () => {
    expect(stoppedText({ googlePlayStopPending: true })).toMatch(/^Google Play stop pending: .*tried again automatically/)
    expect(stoppedText({ googlePlayStopPending: true, autoPayStopPending: true })).toMatch(/^AutoPay and Google Play stop pending/)
  })
})
