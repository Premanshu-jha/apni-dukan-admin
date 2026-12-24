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
  return "A customer's account. If they work at a salon as a helper or on its staff, they are taken off it too."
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

/**
 * autoPayStopPending (backend #126): Razorpay was asked to cancel the AutoPay and hasn't confirmed yet. Never
 * "stopped" until it has; the backend tries again by itself.
 */
export const AUTOPAY_STOP_PENDING =
  "AutoPay stop pending: we asked Razorpay to cancel it and it hasn't confirmed yet. It's tried again automatically until Razorpay confirms; you don't need to do anything."

/** googlePlayStopPending: Google was asked to stop the renewal and hasn't confirmed yet; never "stopped" until then. */
export const GOOGLE_PLAY_STOP_PENDING =
  "Google Play stop pending: we asked Google to stop the renewal and it hasn't confirmed yet. It's tried again automatically until Google confirms; you don't need to do anything."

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
      lines: ['Support deleted it before (from this ticket or another one, by you or someone else). Nothing more was done.'],
    }
  }
  const lines: string[] = []
  if (r.shopClosed && checked.shop) {
    lines.push(`${salonLabel(checked.shop.shopCode, checked.shop.name)} is closed.`)
    if (r.autoPayStopped && r.autoPayStopPending) lines.push(AUTOPAY_STOP_PENDING)
    else if (r.autoPayStopped) lines.push('AutoPay is stopped at Razorpay: nothing more is charged.')
    if (r.googlePlayStopped && r.googlePlayStopPending) lines.push(GOOGLE_PLAY_STOP_PENDING)
    else if (r.googlePlayStopped) lines.push('Google Play is stopped from renewing.')
    lines.push('Days already paid for are not refunded.')
  } else if (r.shopClosed) {
    lines.push(`Their ${checked.shop ? shopWord(checked.shop) : 'shop'} is closed.`)
  }
  lines.push(`${name === 'this person' ? 'Their' : `${name}'s`} account is deleted and signed out everywhere.`)
  lines.push("You can tell them it's done. If a reply on this ticket can't reach them any more, the ticket says so: close it when you're done.")
  return { title: 'Account deleted', lines }
}

/** The app's own refusals (409s with their own codes, e.g. BOOKING_SOON): shown as the backend sends them. */
const OWN_CODES = new Set(['SUPPORT_ONLY', 'NOT_FOUND', 'REQUEST_NOT_VERIFIED', 'CODE_NEEDED', 'CODE_NOT_NEEDED', 'ACCOUNT_NOT_FOUND', 'TEAM_MEMBER', 'ACCOUNT_CHANGED', 'VALIDATION_FAILED', 'TOO_MANY_REQUESTS', 'SERVICE_BUSY'])

/** A 409 that isn't one of this flow's own: the app refuses to delete for now (a booking about to start, …). */
export function isAppRefusal(e: unknown): boolean {
  return e instanceof ApiError && e.status === 409 && !OWN_CODES.has(e.code)
}

/** 409 CODE_NEEDED (backend #126): a ticket made by hand needs the code read back first. The sheet goes to that step. */
export function needsCode(e: unknown): boolean {
  return e instanceof ApiError && e.code === 'CODE_NEEDED'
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
      return "We can't be sure this request came from the account's owner, so the account can't be deleted from this ticket. Ask them to write to us in the app (Chat with us), and delete it from that ticket. They can't sign in? Make a ticket by hand with the account's mobile number and send them a code."
    case 'ACCOUNT_NOT_FOUND':
      return "This ticket doesn't lead to a Clozest account: no account has its number or email (or it was deleted already). Nothing was deleted. Ask them which mobile number they sign in with, then make a ticket by hand with that number."
    case 'TEAM_MEMBER':
      return 'This account is on our team, so it is not deleted from a ticket. A super admin takes them off the team first (Team page), then you can delete it.'
    case 'ACCOUNT_CHANGED':
      return 'This ticket now leads to a different account than the one you checked. Nothing was deleted. Check again, and confirm who it is with them.'
    case 'CODE_NEEDED':
      return "This ticket was made by hand, so first send a code to their account's phone and type in the code they read out to you. Nothing was deleted."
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

/**
 * What support says before asking for the code. The SMS uses the generic sign-in template, which doesn't say "delete"
 * (a deletion template needs a new DLT registration, Premanshu's step for later), so the person must hear it from us.
 */
export const DELETE_CODE_SCRIPT = 'This code is to DELETE your Clozest account. Only read it to me if you asked us to delete it.'

/** "We've sent a code to the number ending 45. Ask them to read it to you." (sentTo is "ending 45"). */
export function codeSentText(sentTo: string): string {
  return `We've sent a code to the number ${sentTo}. Ask them to read it to you.`
}

/** "28 minutes left (until 4:45 PM)" for the code's 30 minutes; null once over. */
export function verifiedLeft(verifiedUntil: string, now: number): string | null {
  const ms = Date.parse(verifiedUntil) - now
  if (!(ms > 0)) return null
  const minutes = Math.max(1, Math.ceil(ms / 60_000))
  return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} left`
}

/**
 * The code step's refusals (send-code and verify-code, backend #126): what to do next, in plain words. `step`: which
 * call it was. WRONG_CODE says how many tries are left (details.attemptsLeft).
 */
export function codeErrorText(e: unknown, step: 'send' | 'verify'): string {
  if (isNetwork(e)) {
    return step === 'send'
      ? "Not sure the code went: you're offline or the server can't be reached. Ask them if an SMS came; if not, send a new code."
      : "You're offline or the server can't be reached. Try the code again."
  }
  if (!(e instanceof ApiError)) return explain(e)
  const wait = () => {
    const minutes = Math.max(1, Math.ceil((e.retryAfterSeconds ?? 60) / 60))
    return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`
  }
  switch (e.code) {
    case 'CODE_NOT_NEEDED':
      return 'This request came from the app, WhatsApp or the account\'s email, so no code is needed. Close this and tap Delete their account again.'
    case 'WRONG_CODE': {
      const left = typeof e.details.attemptsLeft === 'number' ? e.details.attemptsLeft : null
      return left === null
        ? 'That code is not right. Ask them to read it again.'
        : `That code is not right. Ask them to read it again: ${left} ${left === 1 ? 'try' : 'tries'} left.`
    }
    case 'TOO_MANY_ATTEMPTS':
      return 'Too many wrong codes, so this code no longer works. Send a new code.'
    case 'CODE_EXPIRED':
      return 'This code has run out (codes last 10 minutes, and work once). Send a new code.'
    case 'VALIDATION_FAILED':
      return 'Type the 6 digits of the code they read out.'
    case 'ACCOUNT_CHANGED':
      return 'This ticket now leads to a different account than the one the code went to. Nothing was deleted. Send a new code.'
    case 'TOO_MANY_CODES':
    case 'TRY_LATER':
      return `Too many codes were sent to this number just now. Try again in ${wait()}.`
    case 'LOCKED_FOR_TODAY':
      return 'Too many wrong codes today from here. Try again tomorrow, or ask them to write to us in the app (Chat with us) instead.'
    case 'TOO_MANY_REQUESTS':
      return `You've checked or deleted 30 accounts in the last hour, the most allowed. Try again in ${wait()}.`
    case 'SMS_BUDGET':
    case 'SMS_PAUSED':
      return "We can't send codes right now (today's SMS limit was reached). Try again later, or ask them to write to us in the app (Chat with us)."
    case 'SUPPORT_CODE_SMS_OFF':
      // 503, M1 (backend 823f1d6): the support code's own SMS template isn't set, so no code was made or sent
      return "The code SMS isn't set up yet, so a ticket made by hand can't be deleted. Ask them to write 'Delete my Clozest account' in the app (Chat with us), and delete it on that ticket."
    case 'SMS_FAILED':
      return "The SMS couldn't be sent. Try again in a minute."
    case 'SERVICE_BUSY':
      return "We're having a short problem, so nothing was sent. Try again in a few seconds."
  }
  return deletionErrorText(e, false)
}
