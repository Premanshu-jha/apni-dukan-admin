import { STATUS_LABELS } from '../lib/labels'
import type { ErrorBody, ShopStatus } from './types'

/** Every failed call becomes one of these. `code` is the backend's error code, or NETWORK / UNKNOWN. */
export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details: Record<string, unknown>
  readonly retryAfterSeconds: number | null

  constructor(status: number, body: Partial<ErrorBody>, retryAfterSeconds: number | null = null) {
    super(body.message || 'Something went wrong. Please try again.')
    this.name = 'ApiError'
    this.status = status
    this.code = body.code || 'UNKNOWN'
    this.details = body.details ?? {}
    this.retryAfterSeconds = retryAfterSeconds
  }

  static network(): ApiError {
    return new ApiError(0, { code: 'NETWORK', message: "You're offline or the server can't be reached. Try again." })
  }
}

/**
 * How long TanStack Query waits before trying a failed read again: what the backend asked for in Retry-After when it
 * sent one (SERVICE_BUSY: 5 s; at most 30 s), else 1 s, 2 s, 4 s… up to 30 s. The client has already waited and tried
 * once more for SERVICE_BUSY, so a busy backend gets a call every 5 s at most, never a burst.
 */
export function retryDelay(attempt: number, error: unknown): number {
  if (error instanceof ApiError && error.retryAfterSeconds) return Math.min(error.retryAfterSeconds, 30) * 1000
  return Math.min(1000 * 2 ** attempt, 30_000)
}

export function isApiError(e: unknown, code?: string): e is ApiError {
  return e instanceof ApiError && (code === undefined || e.code === code)
}

/** The words to show a person for any error. The backend's messages are already written for people. */
export function messageOf(e: unknown): string {
  // 429 TRY_LATER (sign-in codes): this network has to wait before the next try; Retry-After says how long
  if (e instanceof ApiError && e.code === 'TRY_LATER') return tryLaterText(e.retryAfterSeconds)
  if (e instanceof ApiError) return e.message
  return 'Something went wrong. Please try again.'
}

/** VALIDATION_FAILED details map field names to messages; this picks one field's message. */
export function fieldError(e: unknown, field: string): string | undefined {
  if (!(e instanceof ApiError) || e.code !== 'VALIDATION_FAILED') return undefined
  const value = e.details[field]
  return typeof value === 'string' ? value : undefined
}

/**
 * The admin API's refusals, in the words the field team should see. These are fixed by the contract, so the app
 * says exactly what to do next rather than the backend's general message.
 */
export const ADMIN_MESSAGES: Record<string, string> = {
  SHOP_CHANGED: 'This business changed since you opened it (the owner or another admin). Reload and check again.',
  WRONG_STATUS: 'Someone else decided meanwhile.',
  ALREADY_ADMIN: 'This number is already on the team.',
  TEST_PHONE: 'This is a test number, or an account made in test mode, so it can\'t be an admin.',
  CANT_REMOVE_SUPER_ADMIN: "The super admin can't be removed from the team.",
  ADMIN_PHONE: "This number belongs to someone on the team, and an admin's number can't be a test number.",
  REAL_ACCOUNT: 'That number already has a real account (a customer or a business). Use a number nobody has signed in with.',
  ALREADY_TEST_PHONE: 'This number is already a test number.',
  REAL_ACCOUNT_EMAIL: 'That email belongs to a real account. Use an email nobody has verified on Clozest.',
  ALREADY_TEST_EMAIL: 'This email is already a test email.',
  INVALID_EMAIL: 'Enter an email address, like name@gmail.com',
  CUSTOMER_NOT_FOUND: 'No customer has an account with this number.',
  STRIKE_NOT_FOUND: 'This strike was already removed, maybe by someone else. The list now shows what is left.',
  INVALID_PHONE: "That isn't a valid mobile number. Check the 10 digits.",
  SUPER_ADMIN_ONLY: 'Only a super admin can do this.',
  SUPPORT_ONLY: "Only support people and super admins can delete a walk-in's number.",
  SHOP_NOT_FOUND: "This salon isn't there any more. Nothing was deleted. Go back to the list and find the salon again.",
  RELEASE_NOT_LIVE: 'This release was already pulled back (maybe by another super admin). The list now shows what it is.',
  RELEASE_NOT_PULLED: 'This release is already live again (maybe put back by another super admin).',
  MIN_ABOVE_STORE: "The oldest allowed version can't be newer than the version on the Play Store: phones would be told to update to a version Google doesn't have.",
  ALREADY_URGENT: 'Another super admin marked this release urgent first. Their note stays: look again.',
  SETTINGS_CHANGED: 'Another super admin changed these numbers after you opened the page. The page now shows theirs: check and save again.',
  CANT_REMOVE_YOURSELF: "You can't remove yourself from the team. Ask another super admin.",
  MEMBER_CHANGED: 'Someone changed this member after you opened it. Reload and try again.',
  PHONE_IN_USE: 'Another Clozest account already uses this number.',
  EMAIL_IN_USE: 'Another account already uses this email.',
  TEST_EMAIL: 'This is a test email. Remove it from the test emails first, or use another.',
  NOT_A_FIELD_AGENT: "That person isn't a field agent on the team any more. Reload the team and choose again.",
  OWNER_NOT_CHECKED: "Compare the owner's photo with the person on our call or video first, then tick that it is the same person.",
  PHOTOS_NOT_CHECKED: "A photo was sent back and the owner hasn't taken it again yet. Wait for the new one, then approve.",
  BRAND_NOT_LINKED: 'The owner says this salon is part of a brand: link the brand first, or send it back to have the brand name removed.',
  BRAND_NEEDED: 'Customers see this salon under its brand. The owner can remove the brand name in the app; or link another brand.',
  OWN_SHOP:
    "You work in this business (as its owner, a helper or a barber), so you can't decide on it or write notes about it. Ask another admin.",
  // Kirana (KiranaAdminController)
  NOT_ALLOWED: "Your role can't do this. Ask a super admin.",
  REVIEW_DONE: 'Someone else decided this barcode meanwhile. The list now shows what is left.',
  REVIEW_NOT_FOUND: 'This review is no longer there. The list now shows what is left.',
  CATALOGUE_CHANGED: 'Someone changed this item after you opened it. The list now shows theirs: open it and edit again.',
  CATALOGUE_NOT_FOUND: 'This item is no longer in the catalogue (a review decision may have removed it). The list now shows what is there.',
  NO_FSSAI: "This shop hasn't added its FSSAI certificate (it may have been removed meanwhile). The list now shows what is left.",
  NOTHING_TO_CHECK: "This shop's UPI ID isn't waiting for a check any more (checked already, by you or someone else). The list now shows what is left.",
  NOT_FAILED: "This isn't waiting any more (it was done meanwhile, by you or someone else). The list now shows where it stands.",
  SENT_AGAIN: 'This payout was sent again already (by you or someone else): its money goes into the next payout run.',
  FSSAI_CHANGED: 'This certificate changed after you opened it (a new one was sent, or someone else decided). The list now shows it as it is: look at it again.',
  UPI_CHANGED: 'The shop changed its UPI ID again while you were checking. The list now shows the new one: check that one with the owner.',
}

/** 409 WRONG_STATUS: "Someone else decided meanwhile: it is now Live." (details.status = the status now). */
export function wrongStatusText(e: unknown): string {
  const now = e instanceof ApiError ? (e.details.status as ShopStatus | undefined) : undefined
  return now && STATUS_LABELS[now] ? `Someone else decided meanwhile: it is now ${STATUS_LABELS[now]}.` : ADMIN_MESSAGES.WRONG_STATUS
}

/** The words for a phone field: 400 INVALID_PHONE (no details) or a VALIDATION_FAILED on `phone`. */
export function phoneError(e: unknown): string | undefined {
  if (isApiError(e, 'INVALID_PHONE')) return ADMIN_MESSAGES.INVALID_PHONE
  return fieldError(e, 'phone')
}

export function emailError(e: unknown): string | undefined {
  if (isApiError(e, 'INVALID_EMAIL')) return ADMIN_MESSAGES.INVALID_EMAIL
  return fieldError(e, 'email')
}

/** A network failure or timeout: the call may or may not have reached the backend. */
export function isNetwork(e: unknown): boolean {
  return e instanceof ApiError && e.status === 0
}

/**
 * The words for an error: the admin codes above, the backend's field reasons spelled out for VALIDATION_FAILED
 * (its message alone, "Some fields are not valid", doesn't say what to fix), else the backend's message.
 */
export function explain(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === 'WRONG_STATUS') return wrongStatusText(e)
    if (ADMIN_MESSAGES[e.code]) return ADMIN_MESSAGES[e.code]
    if (e.code === 'VALIDATION_FAILED') {
      const reasons = Object.entries(e.details)
        .filter(([, v]) => typeof v === 'string')
        .map(([k, v]) => `${FIELD_NAMES[k] ?? k} ${v}`)
      if (reasons.length) return `${reasons.join('. ')}.`
    }
  }
  return messageOf(e)
}

const FIELD_NAMES: Record<string, string> = {
  reason: 'The reason',
  note: 'The note',
  checklist: 'The checklist',
  reasonCodes: 'The reasons:',
  version: 'The version',
  phone: 'The number',
  label: 'The label',
  hours: 'The hours',
  name: 'The name',
  email: 'The email',
  pincodes: 'Pincodes:',
  designation: 'The designation:',
  role: 'The role:',
  q: 'The search:',
  body: 'The reply:',
  message: 'The message:',
  subject: 'The subject:',
  itemId: 'The item:',
  file: 'The file:',
  validUntil: 'The valid-until date:',
  mrpPaise: 'The MRP:',
  brand: 'The brand',
  size: 'The size',
  category: 'The category',
}

/** "Too many tries from this network. Try again in 4 minutes." (from Retry-After; at least a minute). */
export function tryLaterText(seconds: number | null): string {
  const minutes = Math.max(1, Math.ceil((seconds ?? 60) / 60))
  return `Too many tries from this network. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`
}
