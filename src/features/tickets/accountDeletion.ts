import { ApiError, explain, isNetwork } from '../../api/errors'
import type { AccountDeleted, AccountToDelete, OwnedShop } from '../../api/types'
import { STATUS_LABELS, TYPE_LABELS } from '../../lib/labels'
import { salonLabel } from '../shops/walkInNumber'

/**
 * M13 (backend #122, api.md §7b): support deletes an account for someone who asks without the app (Google Play's
 * "delete your account without the app"), from the ticket, in two steps. These are the words for each step.
 */

/** "Sharma Hair" or "this person" when the account has no name. */
export function whoName(a: Pick<AccountToDelete, 'name'>): string {
  return a.name?.trim() || 'this person'
}

/** "#1042 Sharma Hair · Salon · Live", as the salon page names it. */
export function shopLine(s: OwnedShop): string {
  return `${salonLabel(s.shopCode, s.name)} · ${TYPE_LABELS[s.type] ?? s.type} · ${STATUS_LABELS[s.status] ?? s.status}`
}

/** "salon" or "shop": the word for what an owner's shop is. */
export function shopWord(s: Pick<OwnedShop, 'type'>): string {
  return s.type === 'SALON' ? 'salon' : 'shop'
}

/** What the account is, after the check: a customer's (helpers and barbers too), or a shop's owner. */
export function kindText(a: AccountToDelete): string {
  if (a.kind === 'SHOP_OWNER' && a.shop) return `Owner of ${salonLabel(a.shop.shopCode, a.shop.name)}`
  return "A customer's account. If they work at a salon as a helper or barber, they are taken off it too."
}

/**
 * What the delete does, read out to them before it (the backend's own close and deletion, one path each). For an
 * owner the shop is closed first: what AutoPay and Google Play the check found, and that paid days aren't refunded.
 */
export function whatHappens(a: AccountToDelete): string[] {
  const lines: string[] = []
  if (a.kind === 'SHOP_OWNER' && a.shop) {
    const word = shopWord(a.shop)
    lines.push(`The ${word} is closed first: it leaves the app, bookings ahead are cancelled, and everyone working there is taken off it.`)
    lines.push(a.shop.autoPay ? 'Its AutoPay is stopped at Razorpay: nothing more is charged.' : 'It has no AutoPay to stop.')
    if (a.shop.googlePlay) lines.push('Its Google Play subscription is stopped from renewing.')
    lines.push('Days already paid for are not refunded.')
  }
  lines.push('Their account is deleted the same way as Delete account in the app: signed out on every phone, and their details wiped.')
  return lines
}

/** The result, in words for support to tell them. */
export interface DeletedSummary {
  title: string
  lines: string[]
}

export function deletedSummary(r: AccountDeleted, checked: AccountToDelete): DeletedSummary {
  const name = whoName(checked)
  if (r.alreadyDeleted) {
    return {
      title: 'This account was already deleted',
      lines: ['It was deleted from this ticket before (by you, or by someone else at the same time). Nothing more was done.'],
    }
  }
  const lines: string[] = []
  if (r.shopClosed && checked.shop) {
    lines.push(`${salonLabel(checked.shop.shopCode, checked.shop.name)} is closed.`)
    if (r.autoPayStopped) lines.push('AutoPay is stopped at Razorpay: nothing more is charged.')
    if (r.googlePlayStopped) lines.push('Google Play is stopped from renewing.')
    lines.push('Days already paid for are not refunded.')
  } else if (r.shopClosed) {
    lines.push(`Their ${checked.shop ? shopWord(checked.shop) : 'shop'} is closed.`)
  }
  lines.push(`${name === 'this person' ? 'Their' : `${name}'s`} account is deleted and signed out everywhere.`)
  lines.push("You can tell them it's done. If a reply on this ticket can't reach them any more, the ticket says so: close it when you're done.")
  return { title: 'Account deleted', lines }
}

/** The app's own refusals (409s with their own codes, e.g. BOOKING_SOON): shown as the backend sends them. */
const OWN_CODES = new Set(['SUPPORT_ONLY', 'NOT_FOUND', 'REQUEST_NOT_VERIFIED', 'ACCOUNT_NOT_FOUND', 'TEAM_MEMBER', 'ACCOUNT_CHANGED', 'VALIDATION_FAILED', 'TOO_MANY_REQUESTS', 'SERVICE_BUSY'])

/** A 409 that isn't one of this flow's own: the app refuses to delete for now (a booking about to start, …). */
export function isAppRefusal(e: unknown): boolean {
  return e instanceof ApiError && e.status === 409 && !OWN_CODES.has(e.code)
}

/** 409 ACCOUNT_CHANGED: the ticket now names another account. The sheet offers Check again. */
export function needsCheckAgain(e: unknown): boolean {
  return e instanceof ApiError && e.code === 'ACCOUNT_CHANGED'
}

/**
 * Every refusal in plain words, saying what to do next. `deleting`: the answer to the delete (step 2), where a lost
 * answer may mean it went.
 */
export function deletionErrorText(e: unknown, deleting: boolean): string {
  if (isNetwork(e)) {
    return deleting
      ? "Not sure it went: you're offline or the server can't be reached. Tap the delete again: it is safe, an account is never deleted twice."
      : "You're offline or the server can't be reached. Try again."
  }
  if (!(e instanceof ApiError)) return explain(e)
  switch (e.code) {
    case 'SUPPORT_ONLY':
      return 'Only support people and super admins can delete an account. Ask a super admin.'
    case 'NOT_FOUND':
      return "This ticket isn't yours any more (it was given to someone else), or it's gone. Nothing was deleted. Go back to your tickets."
    case 'REQUEST_NOT_VERIFIED':
      return "We can't be sure this request came from the account's owner, so the account can't be deleted from this ticket. Ask them to write to us from the account's email, or on WhatsApp from the account's mobile number (or from the app), and delete it from that ticket."
    case 'ACCOUNT_NOT_FOUND':
      return "This ticket doesn't lead to a Clozest account: no account has its number or email (or it was deleted already). Nothing was deleted. Ask them which mobile number they sign in with, and to write to us from it."
    case 'TEAM_MEMBER':
      return 'This account is on our team, so it is not deleted from a ticket. A super admin takes them off the team first (Team page), then you can delete it.'
    case 'ACCOUNT_CHANGED':
      return 'This ticket now leads to a different account than the one you checked. Nothing was deleted. Check again, and confirm who it is with them.'
    case 'VALIDATION_FAILED':
      return 'The request was missing which account to delete. Nothing was deleted. Check again, then delete.'
    case 'TOO_MANY_REQUESTS': {
      const minutes = Math.max(1, Math.ceil((e.retryAfterSeconds ?? 60) / 60))
      return `You've checked or deleted 30 accounts in the last hour, the most allowed. Nothing was deleted. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`
    }
    case 'SERVICE_BUSY':
      return "We're having a short problem, so nothing was done. Try again in a few seconds: it is safe."
  }
  if (isAppRefusal(e)) return `Not deleted: the app refuses for now. It says: "${e.message}" Tell them, and delete it once that is sorted.`
  if (e.status === 400) return `Not done: ${explain(e)}`
  return explain(e)
}
