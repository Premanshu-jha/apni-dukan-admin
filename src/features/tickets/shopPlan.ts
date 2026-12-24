import type { TicketShopPlan } from '../../api/types'
import { dateIst, dateTimeIst, timeIst } from '../../lib/time'
import { inFreeTrial, PLAN_LABELS } from '../shops/SubscriptionSection'

/** Their role at the salon, as the partner app names it. */
const ROLE: Record<Exclude<TicketShopPlan['role'], 'BARBER'>, string> = { OWNER: 'owner', HELPER: 'helper' }

/** "Sharma Hair: they are its owner." */
export function shopRoleText(p: TicketShopPlan): string {
  return p.role === 'BARBER' ? `${p.shopName}: they are on its staff.` : `${p.shopName}: they are its ${ROLE[p.role] ?? p.role.toLowerCase()}.`
}

/** "₹1,999" */
function rupees(n: number): string {
  return `₹${n.toLocaleString('en-IN')}`
}

/** The state, where it matters more than AutoPay (the trial's end, not paid, not started). */
function stateText(p: TicketShopPlan, trial: boolean): string | null {
  if (trial) return p.trialEndsAt ? `ends ${dateIst(p.trialEndsAt)}` : null
  switch (p.state) {
    case 'NONE':
      return 'not started (starts at its first approval)'
    case 'GRACE':
      return 'not paid: a few days left to pay'
    case 'HIDDEN':
      return 'not paid: hidden from customers'
    default:
      return null
  }
}

const PAYS_WITH: Record<string, string> = { RAZORPAY: 'Razorpay', GOOGLE_PLAY: 'Google Play' }

/** How the AutoPay is paid (autoPayMethod): it decides where the owner stops it. */
const METHOD: Record<string, string> = { CARD: 'card', UPI: 'UPI', NETBANKING: 'net banking', GOOGLE_PLAY: 'Google Play' }

/** "UPI, Razorpay", "Google Play" (never twice), or just the one known. */
function howPaid(p: TicketShopPlan): string | null {
  const via = p.paysWith ? PAYS_WITH[p.paysWith] ?? p.paysWith : null
  const method = p.autoPayMethod ? METHOD[p.autoPayMethod] ?? p.autoPayMethod.toLowerCase() : null
  const parts = [method, via].filter((x, i, all): x is string => x !== null && all.indexOf(x) === i)
  return parts.length ? parts.join(', ') : null
}

/** failedWith (backend 823f1d6): where the owner fixes the failed AutoPay. */
const FAILED_WITH: Record<string, string> = { GOOGLE_PLAY: 'Google Play', RAZORPAY_UPI: 'UPI', RAZORPAY_CARD: 'card', RAZORPAY_NETBANKING: 'netbanking' }

/** "AutoPay payment failed (UPI)"; plain when it isn't known. */
function failedText(p: TicketShopPlan): string {
  const where = p.failedWith ? FAILED_WITH[p.failedWith] ?? p.failedWith.toLowerCase() : null
  return `AutoPay payment failed${where ? ` (${where})` : ''}`
}

const LAST_PAYMENT: Record<string, string> = { PAID: 'paid', REFUNDING: 'being refunded', REFUNDED: 'refunded' }

/**
 * Support's one line about the salon's plan and payments (GET …/shop-plan), in plain words:
 * "Pro · ₹1,999 a month · AutoPay on (UPI, Razorpay) · changing to Start from 12 Jan 2027 · paid until 12 Jan 2027 ·
 * last payment 12 Dec 2026, paid".
 * In the free trial nothing is paid (backend ac92b3f: price 0 without AutoPay), so no price unless AutoPay is on:
 * "Pro (free trial) · ends 5 Jan 2027 · AutoPay on (UPI, Razorpay), ₹999 a month · changing to Grow from 5 Jan 2027".
 * autoPayFailed (backend 7bc8a4e): "AutoPay payment failed", never "AutoPay off"; with failedWith (823f1d6) where:
 * "AutoPay payment failed (UPI)", so support knows where to send the owner.
 */
export function planSummary(p: TicketShopPlan, now: number = Date.now()): string {
  const trial = inFreeTrial(p, now)
  const name = PLAN_LABELS[p.plan] ?? p.plan
  const parts = [trial ? `${name} (free trial)` : `${name} · ${rupees(p.pricePerMonth)} a month`]
  const state = stateText(p, trial)
  if (state) parts.push(state)
  if (p.state !== 'NONE') {
    const how = howPaid(p)
    const via = p.paysWith ? PAYS_WITH[p.paysWith] ?? p.paysWith : null
    parts.push(
      p.autoPay === 'ON'
        ? `AutoPay on${how ? ` (${how})` : ''}${trial ? `, ${rupees(p.pricePerMonth)} a month` : ''}`
        : p.autoPay === 'STOP_PENDING'
          ? `${p.autoPayFailed ? `${failedText(p)}, stop` : 'AutoPay stop'} pending (${via ?? 'Razorpay or Google Play'} hasn't confirmed yet)`
          : p.autoPayFailed
            ? failedText(p)
            : 'AutoPay off',
    )
  }
  if (p.planChangeWaiting) {
    const to = PLAN_LABELS[p.planChangeWaiting.to] ?? p.planChangeWaiting.to
    parts.push(`changing to ${to} ${p.planChangeWaiting.from ? `from ${dateIst(p.planChangeWaiting.from)}` : 'at the next payment'}`)
  }
  if (p.paidUntil) parts.push(`paid until ${dateIst(p.paidUntil)}`)
  if (p.lastPayment) {
    parts.push(`last payment ${dateIst(p.lastPayment.paidAt)}, ${LAST_PAYMENT[p.lastPayment.status] ?? p.lastPayment.status.toLowerCase()}${p.lastPayment.test ? ' (a test payment)' : ''}`)
  }
  return parts.join(' · ')
}

/** "Tried 2 times, last 4:10 PM" (another day: "last Thu 17 Dec, 4:10 PM"); nothing before a try. */
export function attemptsText(attempts: number | undefined, lastAttemptAt: string | null | undefined, now: number): string | null {
  if (!attempts || attempts < 1) return null
  const times = attempts === 1 ? 'Tried once' : `Tried ${attempts} times`
  if (!lastAttemptAt) return times
  const sameDay = dateIst(lastAttemptAt) === dateIst(new Date(now).toISOString())
  return `${times}, last ${sameDay ? timeIst(lastAttemptAt) : dateTimeIst(lastAttemptAt)}`
}
