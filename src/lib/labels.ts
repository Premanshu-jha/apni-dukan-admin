import { dateOnly, dateTimeIst, howLong } from './time'
import type { AdminRole, LicenceAiUsage, ChecklistItem, Language, PhotoReason, ReviewReason, SalonCategory, SalonLevel, ShopPhoto, StaffCount, ShopGroup, ShopStatus, ShopType, StrikeKind, TimelineEntry, Designation } from '../api/types'

export const SHOP_TYPES: ShopType[] = ['KIRANA', 'SALON']
export const TYPE_LABELS: Record<ShopType, string> = { KIRANA: 'Kirana', SALON: 'Salon' }

/** The dashboard's six counts, in the order the field team works them (closed shops last: nothing to do). */
export const GROUPS: ShopGroup[] = ['FIRST_VISIT', 'RECHECK', 'SENT_BACK', 'LIVE', 'SUSPENDED', 'CLOSED']

export const GROUP_LABELS: Record<ShopGroup, string> = {
  FIRST_VISIT: 'Waiting for first visit',
  RECHECK: 'Re-check after edit',
  SENT_BACK: 'Sent back',
  LIVE: 'Live',
  SUSPENDED: 'Suspended',
  CLOSED: 'Closed by the owner',
}

/**
 * How long a shop has been in its group, for its card: "Waiting 3 days", "Sent back 2 h ago", "Last checked 5 days ago".
 * `since` is the shop's statusSince: when it entered its current status.
 */
export function sinceText(group: ShopGroup | null, since: string, now: number = Date.now()): string {
  const d = howLong(since, now)
  const fresh = d === 'just now'
  switch (group) {
    case 'FIRST_VISIT':
    case 'RECHECK':
      return fresh ? 'Waiting since just now' : `Waiting ${d}`
    case 'SENT_BACK':
      return fresh ? 'Sent back just now' : `Sent back ${d} ago`
    case 'LIVE':
      // statusSince is the last approval: the first one, or the last re-check approved (the shop was live meanwhile)
      return fresh ? 'Checked just now' : `Last checked ${d} ago`
    case 'SUSPENDED':
      return fresh ? 'Suspended just now' : `Suspended for ${d}`
    case 'CLOSED':
      return fresh ? 'Closed just now' : `Closed ${d} ago`
    default:
      return fresh ? 'Since just now' : `For ${d}`
  }
}

export const STATUS_LABELS: Record<ShopStatus, string> = {
  DRAFT: 'Sent back to the owner',
  PENDING_VISIT: 'Waiting for our check',
  APPROVED: 'Live',
  SUSPENDED: 'Suspended',
  CLOSED: 'Closed by the owner',
}

/** The pill colour of each status. */
export const STATUS_TONES: Record<ShopStatus, 'good' | 'warn' | 'bad' | 'muted'> = {
  DRAFT: 'warn',
  PENDING_VISIT: 'warn',
  APPROVED: 'good',
  SUSPENDED: 'bad',
  CLOSED: 'muted',
}

export function isGroup(v: string | null | undefined): v is ShopGroup {
  return GROUPS.includes(v as ShopGroup)
}

export function isShopType(v: string | null | undefined): v is ShopType {
  return SHOP_TYPES.includes(v as ShopType)
}

export const CHECKLIST: ChecklistItem[] = [
  'NAME_BOARD_NOT_VISIBLE',
  'OWNER_PHOTO_UNCLEAR',
  'PIN_WRONG',
  'ADDRESS_MISMATCH',
  'GST_UDYAM_MISMATCH',
  'SHOP_SHUT',
  'OTHER',
]

/** The checklist offered for a business: a salon has no GSTIN or Udyam number now, so no "doesn't match" for them. */
export function checklistFor(type: ShopType): ChecklistItem[] {
  return type === 'SALON' ? CHECKLIST.filter((c) => c !== 'GST_UDYAM_MISMATCH') : CHECKLIST
}

/** Every reason the team can give the owner, in the order the field team checks a business. */
// Without the four licence reasons: nobody asks a salon for one any more (round 2026-12). Their labels stay for old entries
export const REVIEW_REASONS: ReviewReason[] = [
  'SHOP_FRONT_PHOTO',
  'BOARD_NOT_VISIBLE',
  'INSIDE_PHOTOS',
  'ADDRESS_WRONG',
  'PIN_WRONG_PLACE',
  'SERVICES_MISSING',
  'HOURS_MISSING',
  'VIDEO_UNCLEAR',
  'OWNER_NAME',
  'OTHER',
]

/** The reasons for the team, in English (the owner sees each in their own language). */
export const REVIEW_REASON_LABELS: Record<ReviewReason, string> = {
  SHOP_FRONT_PHOTO: 'Shop front photo missing or unclear',
  BOARD_NOT_VISIBLE: 'Name board not visible',
  INSIDE_PHOTOS: 'Inside photos missing or unclear',
  LICENCE_UNREADABLE: "Licence can't be read",
  LICENCE_NAME_MISMATCH: "Name on the licence doesn't match",
  LICENCE_EXPIRED: 'Licence has expired',
  LICENCE_WRONG_TYPE: 'Not a trade licence',
  ADDRESS_WRONG: 'Address is wrong',
  PIN_WRONG_PLACE: 'Pin is in the wrong place',
  SERVICES_MISSING: 'Services or prices missing',
  HOURS_MISSING: 'Opening hours missing',
  VIDEO_UNCLEAR: 'Salon video unclear',
  OWNER_NAME: "Owner's name is wrong",
  OTHER: 'Other (say what in the note)',
  OWNER_PHOTO_UNCLEAR: 'Owner photo unclear',
}

/** What is wrong with one photo, for the team (the owner reads it in their language). */
export const PHOTO_REASON_LABELS: Record<PhotoReason, string> = {
  BOARD_NOT_VISIBLE: 'Name board not visible',
  OWNER_PHOTO_UNCLEAR: 'Owner photo unclear',
  TOO_DARK: 'Too dark',
  SHAKY: 'Shaky',
  SHOWS_A_FACE: "Shows a customer's face",
  NOT_THIS_SALON: 'Not this salon',
}

/** The reasons that fit each kind of photo, as the backend's PhotoReason (it refuses any other with 400). */
export const PHOTO_REASONS: Record<ShopPhoto['kind'], PhotoReason[]> = {
  OWNER: ['OWNER_PHOTO_UNCLEAR', 'TOO_DARK', 'SHAKY'],
  FRONT: ['BOARD_NOT_VISIBLE', 'TOO_DARK', 'SHAKY', 'SHOWS_A_FACE', 'NOT_THIS_SALON'],
  INSIDE: ['SHOWS_A_FACE', 'TOO_DARK', 'SHAKY', 'NOT_THIS_SALON'],
}

export const LEVELS: SalonLevel[] = ['NEIGHBOURHOOD', 'PREMIUM', 'CITY_BRAND', 'BIG_BRAND']
export const LEVEL_LABELS: Record<SalonLevel, string> = {
  NEIGHBOURHOOD: 'Neighbourhood',
  PREMIUM: 'Premium',
  CITY_BRAND: 'City Brand',
  BIG_BRAND: 'Big Brand',
}
export const CATEGORY_LABELS: Record<SalonCategory, string> = {
  MENS_SALON: "Men's Salon",
  BEAUTY_PARLOUR: 'Beauty Parlour',
  UNISEX_SALON: 'Unisex Salon',
  SPA_WELLNESS: 'Spa & Wellness',
  OTHER: 'Other',
}
export const STAFF_LABELS: Record<StaffCount, string> = { FROM_1_TO_2: '1–2', FROM_3_TO_5: '3–5', FROM_6_TO_10: '6–10', OVER_10: '10+' }

/**
 * A reason as the team reads it afterwards ("The owner was told", the timeline): its English label; Other as just
 * "Other" (its words are the note); a code this app doesn't know yet is shown as is.
 */
export function reviewReasonLabel(code: string): string {
  if (code === 'OTHER') return 'Other'
  return REVIEW_REASON_LABELS[code as ReviewReason] ?? code
}

/** Only a salon has services, hours and a video: a kirana is not offered those reasons. */
const SALON_ONLY_REASONS: ReviewReason[] = [
  'SERVICES_MISSING',
  'HOURS_MISSING',
  'VIDEO_UNCLEAR',
]

/** The reasons offered when sending a business back or asking for a fix. */
export function reviewReasonsFor(type: ShopType): ReviewReason[] {
  return type === 'SALON' ? REVIEW_REASONS : REVIEW_REASONS.filter((r) => !SALON_ONLY_REASONS.includes(r))
}

/** The reasons offered when declining an owner's new address. */
export const ADDRESS_DECLINE_REASONS: ReviewReason[] = ['ADDRESS_WRONG', 'PIN_WRONG_PLACE', 'OTHER']

/** The photo and video reasons: a live re-check (Ask to fix) is mostly about these, so they are listed first there. */
const MEDIA_REASONS: ReviewReason[] = ['SHOP_FRONT_PHOTO', 'BOARD_NOT_VISIBLE', 'INSIDE_PHOTOS', 'VIDEO_UNCLEAR']

/** The reasons offered for Ask to fix on a live re-check: the photo and video ones first, then the rest in order. */
export function fixReasonsFor(type: ShopType): ReviewReason[] {
  const all = reviewReasonsFor(type)
  return [...all.filter((r) => MEDIA_REASONS.includes(r)), ...all.filter((r) => !MEDIA_REASONS.includes(r))]
}

export const LANGUAGE_NAMES: Record<Language, string> = {
  en: 'English',
  hi: 'Hindi',
  te: 'Telugu',
  mr: 'Marathi',
  ta: 'Tamil',
  kn: 'Kannada',
}

/** The saved language's name ("Telugu"); null when none is saved. A code this app doesn't know yet is shown as is. */
export function languageName(language: string | null | undefined): string | null {
  if (!language) return null
  return LANGUAGE_NAMES[language as Language] ?? language
}

/** "Reads: Telugu" for the person's saved language; null when none is saved (nothing is shown). */
export function readsText(language: string | null | undefined): string | null {
  const name = languageName(language)
  return name ? `Reads: ${name}` : null
}

export const CHECKLIST_LABELS: Record<ChecklistItem, string> = {
  NAME_BOARD_NOT_VISIBLE: "Photo doesn't show the name board",
  OWNER_PHOTO_UNCLEAR: 'Owner photo unclear',
  PIN_WRONG: 'Pin is in the wrong place',
  ADDRESS_MISMATCH: "Address doesn't match",
  GST_UDYAM_MISMATCH: "GSTIN / Udyam doesn't match",
  SHOP_SHUT: 'Business was shut',
  OTHER: 'Other',
}

/** A timeline entry's headline: "Approved by Asha", "Submitted by the owner", "Owner changed it after approval". */
export function eventLabel(e: Pick<TimelineEntry, 'event' | 'byName' | 'byAdmin'>): string {
  const by = e.byName ? ` by ${e.byName}` : ''
  switch (e.event) {
    case 'SUBMITTED':
      return e.byName && !e.byAdmin ? `Submitted by ${e.byName}` : 'Submitted by the owner'
    case 'EDITED':
      return 'Owner changed it after approval'
    case 'APPROVED':
      return `Approved${by}`
    case 'SENT_BACK':
      return `Sent back${by}`
    case 'SUSPENDED':
      return `Suspended${by}`
    case 'REINSTATED':
      return `Reinstated${by}`
    case 'NOTE':
      return `Note${by}`
    case 'CLOSED':
      return e.byName ? `Closed by ${e.byName} (the owner)` : 'Closed by the owner'
    case 'FIX_ASKED':
      return `Asked the owner to fix${by}`
    case 'HANDED_OVER':
      return e.byName ? `Handed over to ${e.byName}` : 'Handed over to a new owner'
    default:
      return String(e.event)
  }
}

export const STRIKE_LABELS: Record<StrikeKind, string> = { NO_SHOW: 'No-show', LATE_CANCEL: 'Late cancel' }

export const ROLE_LABELS: Record<AdminRole, string> = { NONE: 'Not on the team', ADMIN: 'Admin', SUPER_ADMIN: 'Super admin' }
export const DESIGNATION_LABELS: Record<Designation, string> = { FIELD_AGENT: 'Field agent', SUPPORT: 'Support' }
export const DESIGNATIONS: Designation[] = ['FIELD_AGENT', 'SUPPORT']

/** Whole cents, rounding half up the way the backend's emails do (1.005 is $1.01, not the float's $1.00). */
function cents(amount: number): number {
  return Math.round(Number((amount * 100).toFixed(6)))
}

/** "$12.34": a dollar amount, to the cent. */
export function usd(amount: number): string {
  return `$${(cents(amount) / 100).toFixed(2)}`
}

/**
 * The dashboard's line about the licence checks' AI: how many it read this credit period and what that cost of the
 * budget ("4 Nov 2026 to 3 Dec 2026: 120 licences read, $1.20 of $100.00 (1%)"). The percent is of the cents shown,
 * rounded down, so it never says 100% before the amount does.
 */
export function licenceAiText(u: LicenceAiUsage): string {
  const budget = cents(u.budgetUsd)
  const percent = budget > 0 ? Math.floor((cents(u.spentUsd) * 100) / budget) : 0
  const read = u.reads === 1 ? '1 licence read' : `${u.reads} licences read`
  return `${dateOnly(u.periodStart)} to ${dateOnly(u.periodEnd)}: ${read}, ${usd(u.spentUsd)} of ${usd(u.budgetUsd)} (${percent}%)`
}

/** Where to fix each problem: the Console's Billing or API keys page. */
export const CONSOLE_BILLING = 'https://platform.claude.com/settings/billing'
export const CONSOLE_KEYS = 'https://platform.claude.com/settings/keys'

/**
 * Why the licence checks stopped and what to do, or null while they work: the AI refusing our account, or no key
 * at all. The link (Console's page to fix it) is shown after the text, when there is one.
 */
export function licenceAiProblem(u: LicenceAiUsage): { text: string; link: { href: string; label: string } | null } | null {
  if (!u.keySet) {
    return {
      text: 'Licence checks are off: ANTHROPIC_API_KEY isn\'t set on the backend (Railway, apni-dukan-backend, Variables). Every licence waits as "Checking…".',
      link: { href: CONSOLE_KEYS, label: 'Create a key in the Claude Console' },
    }
  }
  if (!u.problem) return null
  const since = u.problemSince ? ` since ${dateTimeIst(u.problemSince)}` : ''
  const waiting = ' Salons see "Checking…"; nothing is refused, and every waiting licence is read once it works again.'
  switch (u.problem) {
    case 'CREDIT':
      return {
        text: `Licence checks are stopped${since}: Anthropic refuses for the API credit. Add credits (or turn on auto-reload), or they start again when next month's credit arrives.${waiting}`,
        link: { href: CONSOLE_BILLING, label: 'Open Billing in the Claude Console' },
      }
    case 'KEY':
      return {
        text: `Licence checks are stopped${since}: Anthropic refuses our API key. Create a key and paste it in Railway (apni-dukan-backend, Variables, ANTHROPIC_API_KEY), then Deploy.${waiting}`,
        link: { href: CONSOLE_KEYS, label: 'Open API keys in the Claude Console' },
      }
    case 'MODEL':
      return {
        text: `Licence checks are stopped${since}: Anthropic doesn't know the AI model asked for. In Railway (apni-dukan-backend, Variables), remove LICENCE_AI_MODEL or set a current model, then Deploy. The key works.${waiting}`,
        link: null,
      }
  }
}

/** Shown when no super admin has a verified email: the alerts reach nobody. */
export const NO_ALERT_RECIPIENTS =
  'No super admin has a verified email, so nobody gets the emails about the licence checks (credit running low or used up, checks stopped). Add and verify an email in your profile.'
