import type { TicketShopPlan } from '../../api/types'
import { dateIst, dateTimeIst, timeIst } from '../../lib/time'
import { PLAN_LABELS } from '../shops/SubscriptionSection'

/** Their role at the salon, as the partner app names it. */
const ROLE: Record<TicketShopPlan['role'], string> = { OWNER: 'owner', HELPER: 'helper', BARBER: 'barber' }

/** "Sharma Hair: they are its owner." */
export function shopRoleText(p: TicketShopPlan): string {
  return `${p.shopName}: they are its ${ROLE[p.role] ?? p.role.toLowerCase()}.`
}

/** "₹1,999" */
function rupees(n: number): string {
  return `₹${n.toLocaleString('en-IN')}`
}

/** The state, where it matters more than AutoPay (the trial, not paid, not started). */
function stateText(p: TicketShopPlan): string | null {
  switch (p.state) {
    case 'NONE':
      return 'not started (starts at its first approval)'
    case 'TRIAL':
      return p.trialEndsAt ? `free trial until ${dateIst(p.trialEndsAt)}` : 'free trial'
    case 'GRACE':
      return 'not paid: a few days left to pay'
    case 'HIDDEN':
      return 'not paid: hidden from customers'
    default:
      return null
  }
}

const PAYS_WITH: Record<string, string> = { RAZORPAY: 'Razorpay', GOOGLE_PLAY: 'Google Play' }

const LAST_PAYMENT: Record<string, string> = { PAID: 'paid', REFUNDING: 'being refunded', REFUNDED: 'refunded' }

/**
 * Support's one line about the salon's plan and payments (GET …/shop-plan), in plain words:
 * "Pro · ₹1,999 a month · AutoPay on (Razorpay) · paid until 12 Jan 2027 · last payment 12 Dec 2026, paid".
 */
export function planSummary(p: TicketShopPlan): string {
  const parts = [`${PLAN_LABELS[p.plan] ?? p.plan} · ${rupees(p.pricePerMonth)} a month`]
  const state = stateText(p)
  if (state) parts.push(state)
  if (p.state !== 'NONE') {
    const via = p.paysWith ? PAYS_WITH[p.paysWith] ?? p.paysWith : null
    parts.push(
      p.autoPay === 'ON'
        ? `AutoPay on${via ? ` (${via})` : ''}`
        : p.autoPay === 'STOP_PENDING'
          ? `AutoPay stop pending (${via ?? 'Razorpay or Google Play'} hasn't confirmed yet)`
          : 'AutoPay off',
    )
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
