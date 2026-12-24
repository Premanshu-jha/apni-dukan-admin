import { describe, expect, it } from 'vitest'
import type { TicketShopPlan } from '../../api/types'
import { attemptsText, planSummary, shopRoleText } from './shopPlan'

const pro: TicketShopPlan = {
  shopName: 'Sharma Hair',
  role: 'OWNER',
  plan: 'PRO',
  pricePerMonth: 1999,
  state: 'AUTOPAY',
  trialEndsAt: null,
  paidUntil: '2027-01-12T06:00:00Z',
  autoPay: 'ON',
  paysWith: 'RAZORPAY',
  lastPayment: { paidAt: '2026-12-12T06:00:00Z', status: 'PAID', test: false },
}

const NOW = Date.parse('2026-12-18T11:00:00Z')

describe("support's plan summary on a ticket (backend e42a052)", () => {
  it('in one plain line', () => {
    expect(planSummary(pro)).toBe('Pro · ₹1,999 a month · AutoPay on (Razorpay) · paid until 12 Jan 2027 · last payment 12 Dec 2026, paid')
    expect(shopRoleText(pro)).toBe('Sharma Hair: they are its owner.')
    expect(shopRoleText({ ...pro, role: 'BARBER' })).toBe('Sharma Hair: they are on its staff.')
  })
  it('a trial, Google Play, a stop pending, a refund, a test payment, not started', () => {
    expect(planSummary({ ...pro, pricePerMonth: 0, state: 'TRIAL', trialEndsAt: '2027-01-05T06:00:00Z', autoPay: 'OFF', paysWith: null, paidUntil: null, lastPayment: null }, NOW)).toBe(
      'Pro (free trial) · ends 5 Jan 2027 · AutoPay off',
    )
    expect(planSummary({ ...pro, paysWith: 'GOOGLE_PLAY', autoPay: 'STOP_PENDING' })).toMatch(/· AutoPay stop pending \(Google Play hasn't confirmed yet\) ·/)
    expect(planSummary({ ...pro, lastPayment: { paidAt: '2026-12-12T06:00:00Z', status: 'REFUNDING', test: true } })).toMatch(/last payment 12 Dec 2026, being refunded \(a test payment\)$/)
    expect(planSummary({ ...pro, state: 'NONE', autoPay: 'OFF', paidUntil: null, lastPayment: null })).toBe('Pro · ₹1,999 a month · not started (starts at its first approval)')
    expect(planSummary({ ...pro, state: 'HIDDEN', autoPay: 'OFF' })).toMatch(/not paid: hidden from customers · AutoPay off/)
  })
  it('a call-back\'s tries: none, today, another day', () => {
    const now = Date.parse('2026-12-18T11:00:00Z')
    expect(attemptsText(0, null, now)).toBeNull()
    expect(attemptsText(undefined, null, now)).toBeNull()
    expect(attemptsText(2, '2026-12-18T10:40:00Z', now)).toBe('Tried 2 times, last 4:10 PM')
    expect(attemptsText(1, '2026-12-17T10:40:00Z', now)).toBe('Tried once, last Thu 17 Dec, 4:10 PM')
  })
})

describe('backend 10963e6: how the AutoPay is paid, and a plan change waiting', () => {
  it('"AutoPay on (UPI, Razorpay)", Google Play once, and "changing to Start from …"', () => {
    expect(planSummary({ ...pro, autoPayMethod: 'UPI' })).toBe('Pro · ₹1,999 a month · AutoPay on (UPI, Razorpay) · paid until 12 Jan 2027 · last payment 12 Dec 2026, paid')
    expect(planSummary({ ...pro, autoPayMethod: 'CARD' })).toMatch(/AutoPay on \(card, Razorpay\)/)
    expect(planSummary({ ...pro, autoPayMethod: 'NETBANKING' })).toMatch(/AutoPay on \(net banking, Razorpay\)/)
    expect(planSummary({ ...pro, paysWith: 'GOOGLE_PLAY', autoPayMethod: 'GOOGLE_PLAY' })).toMatch(/AutoPay on \(Google Play\) ·/)
    expect(planSummary({ ...pro, autoPayMethod: null })).toMatch(/AutoPay on \(Razorpay\) ·/)
    expect(planSummary({ ...pro, planChangeWaiting: { to: 'START', from: '2027-01-12T06:00:00Z' } })).toMatch(/· changing to Start from 12 Jan 2027 ·/)
    expect(planSummary({ ...pro, planChangeWaiting: { to: 'PRO', from: null } })).toMatch(/· changing to Pro at the next payment ·/)
  })
})

describe('backend ac92b3f: the free trial is Pro and costs nothing (price 0 unless AutoPay is on)', () => {
  const trial: TicketShopPlan = {
    ...pro, pricePerMonth: 0, state: 'TRIAL', trialEndsAt: '2027-01-05T06:00:00Z', paidUntil: null, autoPay: 'OFF', paysWith: null, lastPayment: null,
  }
  it('a trial with no plan picked: "Pro (free trial)", no price', () => {
    expect(planSummary(trial, NOW)).toBe('Pro (free trial) · ends 5 Jan 2027 · AutoPay off')
    expect(planSummary(trial, NOW)).not.toMatch(/₹/)
  })
  it('a trial with AutoPay set up (state AUTOPAY): its price next to it, and the plan it moves to', () => {
    const autoPay: TicketShopPlan = {
      ...trial, state: 'AUTOPAY', pricePerMonth: 999, autoPay: 'ON', paysWith: 'RAZORPAY', autoPayMethod: 'UPI',
      planChangeWaiting: { to: 'GROW', from: '2027-01-05T06:00:00Z' },
    }
    expect(planSummary(autoPay, NOW)).toBe('Pro (free trial) · ends 5 Jan 2027 · AutoPay on (UPI, Razorpay), ₹999 a month · changing to Grow from 5 Jan 2027')
    // Pro's AutoPay: nothing changes at the trial's end
    expect(planSummary({ ...autoPay, pricePerMonth: 1999, planChangeWaiting: null }, NOW)).toBe('Pro (free trial) · ends 5 Jan 2027 · AutoPay on (UPI, Razorpay), ₹1,999 a month')
    // Its first charge on its way after the trial's end, nothing paid yet: still the trial
    expect(planSummary({ ...autoPay, planChangeWaiting: null }, Date.parse('2027-01-05T07:00:00Z'))).toMatch(/^Pro \(free trial\) · ends 5 Jan 2027 · AutoPay on \(UPI, Razorpay\), ₹999 a month$/)
  })
  it('a trial whose AutoPay stop is pending: no price', () => {
    expect(planSummary({ ...trial, autoPay: 'STOP_PENDING', paysWith: 'RAZORPAY' }, NOW)).toBe("Pro (free trial) · ends 5 Jan 2027 · AutoPay stop pending (Razorpay hasn't confirmed yet)")
  })
  it('paid, and after the trial: the plan and its price as before', () => {
    expect(planSummary({ ...pro, trialEndsAt: '2026-12-01T06:00:00Z' }, NOW)).toBe('Pro · ₹1,999 a month · AutoPay on (Razorpay) · paid until 12 Jan 2027 · last payment 12 Dec 2026, paid')
    expect(planSummary({ ...pro, plan: 'GROW', pricePerMonth: 999, state: 'GRACE', trialEndsAt: '2026-12-15T06:00:00Z', paidUntil: null, autoPay: 'OFF', paysWith: null, lastPayment: null }, NOW)).toBe(
      'Grow · ₹999 a month · not paid: a few days left to pay · AutoPay off',
    )
  })
})

describe('PlanRules.trialInEffect exactly (backend b019c5b) on the ticket line', () => {
  const ENDS = '2027-01-05T06:00:00Z'
  const paidAhead: TicketShopPlan = {
    ...pro, state: 'PAID', pricePerMonth: 0, trialEndsAt: ENDS, paidUntil: '2027-02-05T06:00:00Z', autoPay: 'OFF', paysWith: null,
  }
  it('paid past the trial: "Pro (free trial)" at trialEndsAt − 1 s, the plan and price at + 1 s', () => {
    expect(planSummary(paidAhead, Date.parse(ENDS) - 1000)).toBe('Pro (free trial) · ends 5 Jan 2027 · AutoPay off · paid until 5 Feb 2027 · last payment 12 Dec 2026, paid')
    expect(planSummary({ ...paidAhead, plan: 'GROW', pricePerMonth: 999 }, Date.parse(ENDS) + 1000)).toBe('Grow · ₹999 a month · AutoPay off · paid until 5 Feb 2027 · last payment 12 Dec 2026, paid')
  })
  it('nothing paid, AutoPay\'s first charge on its way: still the trial at + 1 s', () => {
    const waiting: TicketShopPlan = { ...paidAhead, state: 'AUTOPAY', paidUntil: null, lastPayment: null, pricePerMonth: 999, autoPay: 'ON', paysWith: 'RAZORPAY' }
    expect(planSummary(waiting, Date.parse(ENDS) + 1000)).toBe('Pro (free trial) · ends 5 Jan 2027 · AutoPay on (Razorpay), ₹999 a month')
  })
})

describe('backend 7bc8a4e: autoPayFailed says the AutoPay payment failed, never "AutoPay off"', () => {
  // As supportSummary answers it: autoPay OFF (or STOP_PENDING), paysWith and autoPayMethod null
  const failed: TicketShopPlan = { ...pro, state: 'PAID', autoPay: 'OFF', paysWith: null, autoPayMethod: null, autoPayFailed: true, paidUntil: '2026-12-20T06:00:00Z' }
  it('OFF: "AutoPay payment failed"', () => {
    expect(planSummary(failed, NOW)).toBe('Pro · ₹1,999 a month · AutoPay payment failed · paid until 20 Dec 2026 · last payment 12 Dec 2026, paid')
    expect(planSummary(failed, NOW)).not.toMatch(/AutoPay off/)
    expect(planSummary({ ...failed, state: 'GRACE', paidUntil: '2026-12-15T06:00:00Z' }, NOW)).toMatch(/^Pro · ₹1,999 a month · not paid: a few days left to pay · AutoPay payment failed ·/)
  })
  it('STOP_PENDING: failed, and the stop still waits', () => {
    expect(planSummary({ ...failed, autoPay: 'STOP_PENDING', paysWith: 'GOOGLE_PLAY' }, NOW)).toMatch(/· AutoPay payment failed, stop pending \(Google Play hasn't confirmed yet\) ·/)
  })
  it('false or missing (an older backend): as before', () => {
    expect(planSummary({ ...failed, autoPayFailed: false }, NOW)).toMatch(/· AutoPay off ·/)
    expect(planSummary({ ...failed, autoPayFailed: undefined }, NOW)).toMatch(/· AutoPay off ·/)
  })
  it('in the free trial too', () => {
    expect(planSummary({ ...failed, pricePerMonth: 0, trialEndsAt: '2027-01-05T06:00:00Z', lastPayment: null }, NOW)).toBe('Pro (free trial) · ends 5 Jan 2027 · AutoPay payment failed · paid until 20 Dec 2026')
  })
})

describe('backend 823f1d6: failedWith says where the AutoPay failed', () => {
  const failed: TicketShopPlan = { ...pro, state: 'PAID', autoPay: 'OFF', paysWith: null, autoPayMethod: null, autoPayFailed: true, paidUntil: '2026-12-20T06:00:00Z', lastPayment: null }
  it.each([
    ['GOOGLE_PLAY', 'AutoPay payment failed (Google Play)'],
    ['RAZORPAY_UPI', 'AutoPay payment failed (UPI)'],
    ['RAZORPAY_CARD', 'AutoPay payment failed (card)'],
    ['RAZORPAY_NETBANKING', 'AutoPay payment failed (netbanking)'],
  ] as const)('%s: "%s"', (failedWith, text) => {
    expect(planSummary({ ...failed, failedWith }, NOW)).toBe(`Pro · ₹1,999 a month · ${text} · paid until 20 Dec 2026`)
  })
  it('null or missing (not known, an older backend): plain "AutoPay payment failed"', () => {
    expect(planSummary({ ...failed, failedWith: null }, NOW)).toBe('Pro · ₹1,999 a month · AutoPay payment failed · paid until 20 Dec 2026')
    expect(planSummary({ ...failed, failedWith: undefined }, NOW)).toBe('Pro · ₹1,999 a month · AutoPay payment failed · paid until 20 Dec 2026')
  })
  it('with a stop pending too', () => {
    expect(planSummary({ ...failed, failedWith: 'GOOGLE_PLAY', autoPay: 'STOP_PENDING', paysWith: 'GOOGLE_PLAY' }, NOW)).toMatch(/· AutoPay payment failed \(Google Play\), stop pending \(Google Play hasn't confirmed yet\) ·/)
  })
})
