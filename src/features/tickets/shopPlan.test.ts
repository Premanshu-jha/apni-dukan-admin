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

describe("support's plan summary on a ticket (backend e42a052)", () => {
  it('in one plain line', () => {
    expect(planSummary(pro)).toBe('Pro · ₹1,999 a month · AutoPay on (Razorpay) · paid until 12 Jan 2027 · last payment 12 Dec 2026, paid')
    expect(shopRoleText(pro)).toBe('Sharma Hair: they are its owner.')
    expect(shopRoleText({ ...pro, role: 'BARBER' })).toBe('Sharma Hair: they are its barber.')
  })
  it('a trial, Google Play, a stop pending, a refund, a test payment, not started', () => {
    expect(planSummary({ ...pro, plan: 'GROW', pricePerMonth: 999, state: 'TRIAL', trialEndsAt: '2027-01-05T06:00:00Z', autoPay: 'OFF', paysWith: null, paidUntil: null, lastPayment: null })).toBe(
      'Grow · ₹999 a month · free trial until 5 Jan 2027 · AutoPay off',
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
