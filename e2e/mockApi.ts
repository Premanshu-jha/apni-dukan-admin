import { TicketFilesMock } from './ticketFiles'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { BrowserContext, Route } from '@playwright/test'
import { MockChecks, type MockSalon, type Salons } from './mockChecks'
import { MockNext } from './mockNext'

/**
 * A fake backend for the end-to-end tests, answering exactly as the admin API contract says (paths, fields, status
 * codes and error codes; errors are {code, message, details}). Sign-in follows the partner app's fake. State lives
 * per test. Where the contract leaves something open, the choice is written next to it and listed in the README.
 */
export const API = 'http://api.test'
/** Photo links point at their own server, like the real signed links (the CSP allows images from PHOTO_ORIGIN only). */
export const PHOTOS = 'https://photos.test'
const P = '/api/v1'

export type AdminRole = 'NONE' | 'ADMIN' | 'SUPER_ADMIN'
export type Status = 'DRAFT' | 'PENDING_VISIT' | 'APPROVED' | 'SUSPENDED' | 'CLOSED'
type Json = Record<string, unknown>
/** An answer refusing a request, before it is sent. */
type Refusal = { status: number; code: string; message: string; details: Json }

export interface MockUser {
  id: string
  phone: string
  name: string | null
  email: string | null
  emailVerified: boolean
  admin: boolean
  adminRole: AdminRole
  /** An ADMIN's designation (FIELD_AGENT when missing). */
  designation?: 'FIELD_AGENT' | 'SUPPORT'
  /** Per device, as the backend answers it (never stored on the person) */
  adminCodeNeeded?: boolean
}

/** A support ticket as the fake keeps it: the TicketDetail fields, plus who it's with. */
export interface MockTicket {
  id: string
  number: string
  subject: string
  status: 'OPEN' | 'WAITING' | 'RESOLVED'
  source: 'EMAIL' | 'CUSTOMER' | 'PARTNER' | 'WHATSAPP' | 'EMAIL_MANUAL'
  requester: string
  requesterId: string | null
  requesterEmail: string | null
  assigneeId: string | null
  createdAt: string
  lastMessageAt: string
  messages: Json[]
  events: Json[]
  profile: Json[]
  /** TicketService: the business of the account signed in when it wrote; else null. */
  requesterShop?: Json | null
  emailsWaiting: number
  emailsFailed: number
  version: number
  /** False: the first email's sender couldn't be proven. */
  senderVerified?: boolean
  /** The person's saved app language (users.language); null or missing: none. */
  requesterLanguage?: string | null
  /**
   * The WhatsApp side (TicketService.WhatsApp), with the number as wa_id digits in `wa`; missing: nobody wrote from
   * WhatsApp. `lastIn` is their newest WhatsApp message (the 24-hour window); `templateReady` as WHATSAPP_TEMPLATE_REPLY;
   * `notTheirs`: an account's phone is no longer that number (replies by email or in the app).
   */
  whatsapp?: { wa: string | null; lastIn: string; templateReady: boolean; deliveries: Json[]; optedOut?: boolean; notTheirs?: boolean }
  /** The "we've got it" didn't reach them (TicketStore.notAcknowledged). */
  notAcknowledged?: boolean
  /** When it was last opened again after a resolve (tickets.reopened_at): dueBy counts from it. */
  reopenedAt?: string | null
  /** The newest seq a support person opened it at (tickets.support_seen_seq); missing: never opened. */
  supportSeenSeq?: number
  /** "New ticket by hand": the form's id (tickets.request_id). */
  requestId?: string
  /** What that form sent (tickets.request_hash): the same id with edited fields is 409 REQUEST_REUSED. */
  requestHash?: string
  /** A ticket made by hand with a phone: support confirmed it is their own (tickets.phone_confirmed). */
  phoneConfirmed?: boolean
  /** From someone of a Pro salon (tickets.pro, priority support). */
  pro?: boolean
  /** A Pro owner's "Call me back" (callback_at) and when support marked it called (callback_done_at). */
  callbackAt?: string | null
  callbackDoneAt?: string | null
  /** callback_due_at: left out, worked out when asked (the next 10 am India time); null: an old call-back without one */
  callbackDueAt?: string | null
  /** The tries nobody answered (No answer, backend e42a052) and the last one's time. */
  callbackAttempts?: number
  callbackLastAttemptAt?: string | null
  /** GET …/shop-plan's answer (the person's salon plan); missing: they work in no salon (404 SALON_NOT_FOUND). */
  shopPlan?: Json
  /** The salon a call-back's owner owns now (CallbackService.Waiting); missing: none. */
  callbackSalon?: { shopId: string; name: string } | null
  /** The quick choice last tapped in the support chat (tickets.topic). */
  topic?: 'BOOKING' | 'SALON_PROBLEM' | 'MY_SALON' | 'OTHER' | null
}

/** TicketService.ADMIN_PAGE: the newest messages a ticket comes with, and the older ones a page at a time. */
export const TICKET_MESSAGES_PAGE = 100
/** TicketService.DUE_DAYS, the days a ticket is promised in: the screens never know it, only dueBy. */
const DUE_DAYS = 7
/** TicketService.DUE_SOON_DAYS */
const DUE_SOON_DAYS = 5

/** A delivery as the backend answers it (the fake keeps which message it belongs to in messageSeq). */
/** CallbackService.dueBy: the next 10 am India time after it was asked (before 10: that day's). */
function callbackDueBy(asked: string): string {
  const ist = new Date(new Date(asked).getTime() + 330 * 60_000)
  const ten = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), 10) - 330 * 60_000
  return new Date(ten > new Date(asked).getTime() ? ten : ten + 86_400_000).toISOString()
}

/** The call-back's due time as the backend sends it (backend PR #152): stored, or for an old one callbackAt itself. */
export function callbackDue(t: Pick<MockTicket, 'callbackAt' | 'callbackDueAt'>): string | null {
  if (!t.callbackAt) return null
  return t.callbackDueAt === null ? t.callbackAt : t.callbackDueAt ?? callbackDueBy(t.callbackAt)
}

/** A call-back waiting (asked, not called): in Due soon / Overdue by its own due time (TicketStore.list). */
function callbackWaitingDue(t: MockTicket): number | null {
  return t.callbackAt && !t.callbackDoneAt && t.status !== 'RESOLVED' ? Date.parse(callbackDue(t)!) : null
}

/** SubscriptionAdmin.rupees: "₹1,999", or "₹333.50" with paise. */
function mockRupees(paise: number): string {
  return paise % 100 === 0 ? `₹${(paise / 100).toLocaleString('en-IN')}` : `₹${(paise / 100).toFixed(2)}`
}

function withoutSeq(d: Json): Json {
  const out = { ...d }
  delete out.messageSeq
  return out
}

/** "+91 98480 12345" for an Indian mobile, else "+" and the digits (TicketService.shownPhone). */
function shownPhone(wa: string): string {
  return wa.length === 12 && wa.startsWith('91') ? `+91 ${wa.slice(2, 7)} ${wa.slice(7)}` : `+${wa}`
}

export interface Call {
  method: string
  path: string
  body: unknown
  auth: string | null
  /** X-Clozest-Client: which app made the call */
  client: string | null
  /** When it arrived (ms), to check the waits between retries. */
  at: number
}

/** The parts of a shop's page that are not the AdminShop itself. */
export interface ShopExtra {
  approvedBefore: boolean
  /** A live shop waiting for its re-check (the backend's recheck_since): it stays APPROVED meanwhile. */
  rechecking: boolean
  statusSince: string
  /** SalonFacts (the field team's facts about a salon); null for a kirana. */
  salon: Json | null
  /** The salon's registration document, or null. */
  registrationDoc: Json | null
  changes: Json[]
  pinMovedMetres: number | null
  previousOwnerPhotoUrl: string | null
  previousShopPhotoUrl: string | null
  /** The salon video's signed link (salons), or null. */
  videoUrl: string | null
  timeline: Json[]
  /** The owner's address change request waiting for the field team (AddressRequestStore), or null. */
  addressRequest?: Json | null
  /** Each photo with its check (round 2026-12, api.md §5); null: an older backend, which sends none of this round's fields. */
  photos: MockPhoto[] | null
  videoFromCamera?: boolean | null
  level: { now: string | null; requested: string | null; brandName: string | null; branchName: string | null; brandId: string | null }
}

export interface MockPhoto {
  id: string
  kind: 'OWNER' | 'FRONT' | 'INSIDE'
  url: string
  state: 'CHECKING' | 'OK' | 'SENT_BACK'
  reasons: string[]
  fromCamera: boolean | null
}

/** The reasons that fit each kind of photo (api.md §5), and the general code of each for older apps. */
const PHOTO_REASONS: Record<MockPhoto['kind'], string[]> = {
  OWNER: ['OWNER_PHOTO_UNCLEAR', 'TOO_DARK', 'SHAKY'],
  FRONT: ['BOARD_NOT_VISIBLE', 'TOO_DARK', 'SHAKY', 'SHOWS_A_FACE', 'NOT_THIS_SALON'],
  INSIDE: ['TOO_DARK', 'SHAKY', 'SHOWS_A_FACE', 'NOT_THIS_SALON'],
}
const BRAND_LEVELS = ['CITY_BRAND', 'BIG_BRAND']
const LEVELS = ['NEIGHBOURHOOD', 'PREMIUM', ...BRAND_LEVELS]

/** A real 20-second video (64×64, VP9 in MP4). */
const VIDEO = readFileSync(resolve('e2e/fixtures/salon-20s.mp4'))
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

/** ReviewReason on the backend: the fixed reasons for Send back, Ask to fix and declining an address. */
export const REVIEW_REASONS = [
  'SHOP_FRONT_PHOTO', 'BOARD_NOT_VISIBLE', 'INSIDE_PHOTOS', 'LICENCE_UNREADABLE', 'LICENCE_NAME_MISMATCH', 'LICENCE_EXPIRED',
  'LICENCE_WRONG_TYPE', 'ADDRESS_WRONG', 'PIN_WRONG_PLACE', 'SERVICES_MISSING', 'HOURS_MISSING', 'VIDEO_UNCLEAR', 'OWNER_NAME', 'OTHER',
  // Told to older apps for an owner's photo sent back (round 2026-12)
  'OWNER_PHOTO_UNCLEAR',
]

/** Each reason in English, as the owner's notice says it (notices/en.properties, reason.*). OTHER is never listed. */
export const REASON_ENGLISH: Record<string, string> = {
  SHOP_FRONT_PHOTO: "the shop front photo isn't clear",
  BOARD_NOT_VISIBLE: "the name board can't be seen in the photo",
  INSIDE_PHOTOS: 'photos of the inside are missing or unclear',
  OWNER_NAME: "the owner's name doesn't match",
  LICENCE_UNREADABLE: "the trade licence can't be read",
  LICENCE_NAME_MISMATCH: "the name on the trade licence doesn't match",
  LICENCE_EXPIRED: 'the trade licence has expired',
  LICENCE_WRONG_TYPE: "the document isn't a trade licence for a salon",
  ADDRESS_WRONG: 'the address is wrong',
  PIN_WRONG_PLACE: 'the pin on the map is in the wrong place',
  SERVICES_MISSING: 'services or prices are missing',
  HOURS_MISSING: 'opening hours are missing',
  VIDEO_UNCLEAR: "the salon video isn't clear",
  OWNER_PHOTO_UNCLEAR: "the owner's photo isn't clear",
}

type Reasons = { codes: string[]; words: string | null }

/**
 * ShopAdminService.reasons, step for step: `reasonCodes` missing or empty is the old rule (the reason is needed,
 * details.reason); otherwise at most 14, each known ("unknown reason: X" on details.reasonCodes), repeats dropped
 * (kept in the order sent); the note (`reason`) optional, 2–200 when given, needed with OTHER.
 */
function readReasons(codesInput: unknown, wordsInput: unknown): { problem: Json } | Reasons {
  const codes: string[] = []
  if (codesInput !== undefined && codesInput !== null) {
    if (!Array.isArray(codesInput)) return { problem: { reasonCodes: 'must be a list' } }
    if (codesInput.length > REVIEW_REASONS.length) return { problem: { reasonCodes: `at most ${REVIEW_REASONS.length} reasons` } }
    for (const code of codesInput) {
      if (typeof code !== 'string' || !REVIEW_REASONS.includes(code)) return { problem: { reasonCodes: `unknown reason: ${String(code)}` } }
      if (!codes.includes(code)) codes.push(code)
    }
  }
  if (codes.length === 0) {
    // An older admin app (no reasonCodes): the reason is required, as it always was
    const problem = textProblem(wordsInput, 2, 200)
    return problem ? { problem: { reason: problem } } : { codes: [], words: cleanText(wordsInput as string) }
  }
  const blank = typeof wordsInput !== 'string' || wordsInput.trim() === ''
  if (!blank) {
    const problem = textProblem(wordsInput, 2, 200)
    if (problem) return { problem: { reason: problem } }
  }
  const words = blank ? null : cleanText(wordsInput as string)
  if (codes.includes('OTHER') && words === null) return { problem: { reason: 'say what else to fix' } }
  return { codes, words }
}

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

/**
 * The backend's text rule, as TextCleaner does it, in its order: NFKC; refuse hidden characters (control codes but
 * tab, newline and carriage return; format; private use; unassigned; lone surrogates; line and paragraph
 * separators); collapse every kind of space and trim; at least 2 letters or decimal digits; length in code points.
 */
export function textProblem(value: unknown, min: number, max: number): string | null {
  const normal = (typeof value === 'string' ? value : '').normalize('NFKC')
  for (const ch of normal) {
    if (ch !== '\t' && ch !== '\n' && ch !== '\r' && /[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Cs}\u2028\u2029]/u.test(ch)) {
      return 'contains invisible or special characters'
    }
  }
  const t = cleanText(normal)
  if ((t.match(/\p{L}|\p{Nd}/gu) ?? []).length < 2) return 'must have at least 2 letters or digits'
  const length = [...t].length
  if (length < min || length > max) return `must be ${min} to ${max} characters`
  return null
}

/** As TextCleaner saves it: NFKC, every run of spaces as one, trimmed. */
export function cleanText(value: string): string {
  return value.normalize('NFKC').replace(/[\s\p{Z}]+/gu, ' ').trim()
}

const PHONE = /^[6-9]\d{9}$/
/** Emails.normalize's rule (after trimming and lower-casing). */
const EMAIL = /^[a-z0-9._%+-]{1,64}@([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/

/** Shops a list page returns (ShopReviewStore.PAGE). */
const SHOPS_PAGE = 50
/** Timeline entries per page (ShopReviewStore.TIMELINE_PAGE): the shop page's first, then .../timeline. */
const TIMELINE_PAGE = 50

/** Kirana lists the backend gives at most this many of, no paging (OnlineService.LIST_MAX, REVIEWS_MAX). */
const KIRANA_LIST_MAX = 100
/** Catalogue and GS1 rows per page (KiranaChecks.PAGE, CatalogueAdminService.GS1_PAGE). */
const KIRANA_PAGE = 50
/** CatalogueAdminService.IMPORT_MAX_BYTES and IMPORT_MAX. */
const KIRANA_IMPORT_MAX_BYTES = 2 * 1024 * 1024
const KIRANA_IMPORT_MAX_ROWS = 5000
/** FssaiCheckJob.MAX_TRIES: a CHECKING certificate is for a person once the AI tried this often. */
const FSSAI_MAX_TRIES = 5

/** Cursors.encode: base64url (no padding) of key + U+001F + id. */
export function encodeCursor(key: string, id: string): string {
  return Buffer.from(`${key}\u001f${id}`, 'utf8').toString('base64url')
}

/** Cursors.decode: the key and id, or null for a missing or broken token (then the first page). */
function decodeCursor(token: string | null): [string, string] | null {
  if (!token || token.length > 400) return null
  const s = Buffer.from(token, 'base64url').toString('utf8')
  const at = s.lastIndexOf('\u001f')
  return at < 0 ? null : [s.slice(0, at), s.slice(at + 1)]
}

/** The bytes of the multipart part named "file" (RequestPart("file")), or null when there is none. */
function multipartFile(raw: Buffer | null, contentType: string): Buffer | null {
  const boundary = /boundary=(?:"([^"]+)"|([^;]+))/.exec(contentType)
  if (!raw || !boundary) return null
  const marker = Buffer.from(`--${boundary[1] ?? boundary[2]}`, 'latin1')
  let at = raw.indexOf(marker)
  while (at >= 0) {
    const next = raw.indexOf(marker, at + marker.length)
    if (next < 0) break
    const part = raw.subarray(at + marker.length, next)
    const headEnd = part.indexOf('\r\n\r\n')
    const head = part.subarray(0, headEnd).toString('latin1')
    if (/name="file"/.test(head)) return part.subarray(headEnd + 4, part.length - 2)   // the CRLF before the next marker
    at = next
  }
  return null
}

/** CatalogueAdminService.parse: rows of a CSV (commas, quotes with "" inside, CRLF or LF), blank rows left out. */
export function parseCsv(csv: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const text = csv.startsWith('﻿') ? csv.slice(1) : csv
  const push = () => {
    row.push(cell)
    cell = ''
    if (row.some((c) => c.trim() !== '')) rows.push(row)
    row = []
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"'
        i++
      } else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      push()
    } else cell += ch
  }
  push()
  return rows
}

/** KiranaChecks.checkDigitOk: EAN-8, UPC-A, EAN-13 and GTIN-14's check digit; other codes always pass. */
export function checkDigitOk(code: string): boolean {
  const n = code.length
  if (![8, 12, 13, 14].includes(n) || !/^\d+$/.test(code)) return true
  let sum = 0
  for (let i = n - 2, w = 3; i >= 0; i--, w = 4 - w) sum += Number(code[i]) * w
  return (10 - (sum % 10)) % 10 === Number(code[n - 1])
}

/**
 * An instant's microseconds since 1970, from the backend's text ("…T04:30:00.123456Z"): the backend orders and
 * pages by the microsecond, so the fake does too (a JavaScript Date keeps only milliseconds).
 */
export function micros(instant: string): number {
  const fraction = (instant.match(/\.(\d+)Z$/)?.[1] ?? '').padEnd(6, '0').slice(0, 6)
  return Math.floor(Date.parse(instant) / 1000) * 1_000_000 + Number(fraction)
}

/** What Spring can read as an Instant query value (ISO-8601, in UTC). */
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?Z$/

/** An ETag as Spring's ShallowEtagHeaderFilter makes it: "0" and the MD5 of the body, in quotes. */
export function etagOf(body: string): string {
  return `"0${createHash('md5').update(body).digest('hex')}"`
}

/** If-None-Match holds this ETag (a list, weak or strong, or *), as the filter compares them. */
function matches(ifNoneMatch: string | undefined, etag: string): boolean {
  if (!ifNoneMatch) return false
  return ifNoneMatch.split(',').some((t) => t.trim() === '*' || t.trim().replace(/^W\//, '') === etag)
}

export class MockApi {
  /** The next round's calls (./mockNext): bookings that reached no phone, free days, "Tell me when one opens". */
  next = new MockNext()
  /** Salon checks and price groups (mockChecks.ts). */
  checks = new MockChecks()

  /** What LicenceCheckJob's AI read from a passed licence. */
  static readonly licenceRead = {
    readable: true, tradeLicence: true, looksEdited: false, provisional: false, salonTrade: true,
    issuingBody: 'Greater Hyderabad Municipal Corporation', licenceNumber: 'TR-0934-422-0003', tradeName: 'Shine Unisex Salon',
    ownerName: 'Ravi Kumar', address: 'Shop 12, Ithum Tower', pincode: '201309', tradeCategory: 'Saloon', validUntil: '2099-03-31',
  }

  /** How many times a salon video link was signed (each read of a business page signs it again). */
  videoSigs = 0
  user: MockUser = MockApi.completeUser('ADMIN')
  calls: Call[] = []
  shops: Json[] = []
  /** salon_subscriptions by shop id: a salon's free trial end (set at its first approval) and paid month. */
  subscriptions = new Map<string, { trialEndsAt: string; paidUntil: string | null; status: string | null }>()
  /** Salons whose owner signed in with an OTP test number (ShopAdminService.endTrialNow allows only these). */
  testSalons = new Set<string>()
  /** SUBSCRIPTIONS_ENFORCED: unpaid salons really hidden. */
  /** Payments set up (Razorpay's keys and plan): then an unpaid salon is hidden (enforced = paymentsReady). */
  subscriptionsEnforced = false
  /** A salon's plans (SubscriptionService.PlansView) and Google Play AutoPay, over the default (Grow, nothing waiting). */
  subscriptionPlans = new Map<string, { plans?: Json; googlePlay?: boolean }>()
  /**
   * Check payment again (SubscriptionService.checkPayments, backend #117): per salon, its paid invoices at Razorpay and
   * the ones whose webhook was lost (applied once, then gone).
   */
  razorpayInvoices = new Map<string, { paid: number; missed: Array<{ paymentId: string; periodEnd: string; result: string }>; unknown?: string[] }>()
  /** Salons whose AutoPay was stopped: their row forgets it, Check payment again still reads it */
  stoppedAutoPays = new Set<string>()
  /** Walk-ins' WhatsApp set up (GET /admin/system/whatsapp {live}); null: a backend without it (404). */
  walkInWhatsAppLive: boolean | null = false
  /** Salons the WhatsApp safety brake holds (`waiting`: the held thank-yous a release lets go, what it answers: backend 0a61987, 0 when none waited even if a hold ended) */
  whatsAppHolds: Array<{ shopId: string; day: string; yeses: number; heldAt: string; waiting: number }> = []
  /** Salons' own cards (AdminSalonCardController), as TeamCard; newest reports first is worked out on the way out. */
  cards: Json[] = []
  /** null: an older backend (404 on every salon-cards call). */
  cardChecks: { on: boolean; checks: Json[]; stopped: Json[]; locked?: Json[]; usdSpentToday: number; usdPerDay: number; limitReached: boolean; problem: string | null } | null = {
    on: true, checks: [], stopped: [], usdSpentToday: 0, usdPerDay: 2, limitReached: false, problem: null,
  }
  /** Stop AutoPay leaves the cancel unconfirmed by Razorpay: autoPayStopPending on its answer and the GET (backend #124). */
  stopAutoPayPending = false
  /** Stop AutoPay leaves a Google Play stop unconfirmed by Google (googlePlayStopPending, backend e42a052). */
  stopGooglePlayPending = false
  playStopPendingShops = new Set<string>()
  /** Salons whose AutoPay cancel Razorpay hasn't confirmed yet (autoPayStopPending). */
  stopPendingShops = new Set<string>()
  /** AutoPay cancels Razorpay hasn't confirmed after 3 tries or an hour (the menu's cancelsStuck, M3). */
  cancelsStuck = 0
  /** Salon plans' refunds that aren't going through (SubscriptionAdmin.failingRefunds), newest first. */
  planRefundsFailing: Json[] = []
  /** The By hand list (backend #155): SubscriptionAdmin.ByHandItem, oldest first as given. */
  byHandItems: Json[] = []
  /** By hand Play reports (refIds) whose salon's PIN code still has no state: Send again answers 409 PIN_HAS_NO_STATE. */
  byHandPinNoState = new Set<string>()
  extra = new Map<string, ShopExtra>()
  /** Shops (ids) the signed-in admin works in (owner, helper or barber): decisions and notes answer 403 OWN_SHOP. */
  memberOf = new Set<string>()
  /** The team as GET /admin/team gives it (pendingVisits is counted from the shops when answering). */
  team: Json[] = [
    MockApi.teamMember({ userId: 'u0', name: 'Meera Super', phone: '9000000001', adminRole: 'SUPER_ADMIN', since: '2026-10-01T05:00:00Z' }),
    MockApi.teamMember({ userId: 'u5', name: 'Ravi Field', phone: '9000000005', pincodes: ['201309'], since: '2026-10-03T05:00:00Z' }),
  ]
  /** Accounts by phone that aren't on the team (a customer, say): 409 PHONE_IN_USE when a member's phone moves there. */
  otherPhones = new Set<string>(['9811122233'])
  /** Verified emails of accounts not on the team: 409 EMAIL_IN_USE. */
  otherEmails = new Set<string>(['owner@gmail.com'])
  /** GET /admin/shops/licence-ai-usage (LicenceAiWatch.usage): tests set what the AI has cost and any refusal. */
  licenceAi: Json = { periodStart: '2026-11-04', periodEnd: '2026-12-03', reads: 120, spentUsd: 1.2, budgetUsd: 100, problem: null, problemSince: null, keySet: true, alertRecipients: 1 }
  testMode: { on: boolean; until: string | null; turnedOnByName: string | null } = { on: false, until: null, turnedOnByName: null }
  /** App releases (AppReleases/AdminAppReleasesController): per app, the settings and the releases newest first. */
  appReleases: Record<string, { settings: Json; releases: Json[] }> = {
    partner: { settings: { minVersionCode: null, storeVersionCode: null, version: 0, changedAt: null, changedByName: null }, releases: [] },
    customer: { settings: { minVersionCode: null, storeVersionCode: null, version: 0, changedAt: null, changedByName: null }, releases: [] },
  }

  /** Adds a release as CI would (newest first), LIVE unless said otherwise. */
  addRelease(app: 'partner' | 'customer', build: number, status: 'UPLOADING' | 'LIVE' | 'PULLED' = 'LIVE') {
    const at = new Date(Date.now() - (1000 - build) * 60_000).toISOString()
    this.appReleases[app].releases.push({
      build, nativeLevel: 1, versionName: '0.30.0', commitSha: 'a1b2c3d4e5f6', sizeBytes: 1_167_104, status,
      createdAt: at, publishedAt: status === 'UPLOADING' ? null : at, changedAt: null, changedByName: null,
      urgent: false, urgentNote: null, urgentAt: null, urgentByName: null,
    })
    this.appReleases[app].releases.sort((a, b) => (b.build as number) - (a.build as number))
  }
  /**
   * Leads (AdminLeadsController/LeadService): districts with their areas (India Post pincodes), what a scan of each
   * area finds (businesses in the backend's ShopView shape, without their lead: the fake joins saved leads in), the
   * team's saved leads (version, assignment rules, 409 LEAD_CHANGED) and their history. Tests change them.
   */
  leads = {
    districts: [
      {
        district: 'Medchal Malkajgiri',
        state: 'Telangana',
        areas: [
          { pincode: '500072', places: 'Kukatpally, Vivekanandanagar Colony' },
          { pincode: '500085', places: 'Jawaharlal Nehru Technological University, KPHB Colony' },
          { pincode: '500090', places: 'Nizampet, Bachupally' },
          { pincode: '500087', places: 'JJ Nagar Colony, Jawahar Nagar' },
        ],
      },
      { district: 'Hyderabad', state: 'Telangana', areas: [{ pincode: '500073', places: 'Srinagar Colony' }] },
      { district: 'Ranga Reddy', state: 'Telangana', areas: [{ pincode: '500032', places: 'Gachibowli' }] },
      { district: 'Saharsa', state: 'Bihar', areas: [{ pincode: '852201', places: 'Saharsa, Saharsa Bazar' }] },
    ],
    /** Cities (india_cities): all areas of their districts, the city's own first. */
    cities: [{ name: 'Hyderabad', state: 'Telangana', otherNames: ['Secunderabad'], districts: ['Hyderabad', 'Medchal Malkajgiri', 'Ranga Reddy'] }],
    /** What Mapbox answers a place look-up with (name → pincode): GET /places. */
    onMapPlaces: { yapral: [{ name: 'Yapral', pincode: '500087' }] } as Record<string, { name: string; pincode: string }[]>,
    /** Pincodes the signed-in field agent covers. */
    mine: ['500072'],
    onClozest: {} as Record<string, number>,
    found: {} as Record<string, Json[]>,
    clozestOnly: {} as Record<string, Json[]>,
    saved: new Map<string, Json>(),
    history: new Map<string, Json[]>(),
    usage: { month: new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 7), used: 120, cap: 50000 },
    /** Every scan answers this (MAPBOX_OFF, MAPBOX_CAP_REACHED…), until cleared. */
    scanError: null as null | { status: number; code: string; message: string; retryAfter?: number },
    /** Areas whose scan answers this. */
    scanErrorFor: new Map<string, { status: number; code: string; message: string; retryAfter?: number }>(),
    /** Areas the map answered only in part. */
    partial: new Set<string>(),
    /** Requests one scan counts. */
    requestsPerScan: 37,
    /**
     * When something last changed in an area outside the team's leads (a Clozest salon registered or changed): POST
     * /changes lists the area when this or a saved lead there is newer than its `since`. Tests set it with the change.
     */
    changedAt: {} as Record<string, string>,
    /** Every check for changes / refresh answers this (429 TOO_MANY_REQUESTS…), until cleared. */
    checkError: null as null | { status: number; code: string; message: string },
    refreshError: null as null | { status: number; code: string; message: string },
  }
  /**
   * Analytics (AnalyticsService/AdminAnalyticsController): the answers per section, in the backend's shapes. Tests
   * change them; the fee rates are saved like the backend's (version, 409 SETTINGS_CHANGED).
   */
  analytics = {
    fees: { playFeeBps: 1500, userChoiceFeeBps: 1100, version: 0, changedAt: null as string | null, changedByName: null as string | null },
    months: [] as Json[],
    recurring: { salons: 0, monthlyPaise: 0, bySource: [] as Json[] } as Json,
    subscriptions: {
      trial: 0, trialWithAutoPay: 0, paying: 0,
      payingBySource: [
        { source: 'WEBSITE', salons: 0, renewing: 0 }, { source: 'APP_RAZORPAY', salons: 0, renewing: 0 }, { source: 'GOOGLE_PLAY', salons: 0, renewing: 0 },
      ],
      grace: 0, lapsed: 0, paymentProblems: 0, months: [], trialsEnding: [], problems: [],
    } as Json,
    people: { accounts: [], salons: [], salonsEverApproved: 0, signups: [], salonsRegistered: [], salonsApproved: [], approvalHoursMedian: null, activeDay: [], activeToday: [], activeWeek: [], activeMonth: [] } as Json,
    bookings: { created: [], visits: [], visitsByStatus: [], busiestHours: [], topAreas: [] } as Json,
    byPincode: {} as Record<string, { created: Json[]; visits: Json[] }>,
    salons: [] as Json[],
    quietSalons: 0,
    /** The salons behind the "3 days to pay" and "hidden" tiles (GET /admin/analytics/subscriptions/salons). */
    subscriptionGroups: { GRACE: [] as Json[], HIDDEN: [] as Json[] } as Record<string, Json[]>,
    versions: [] as Json[],
    csv: 'Date (India),Salon\r\n',
  }
  testPhones: Json[] = []
  testEmails: Json[] = []
  /** Answer test-mode state without `emails`, like a backend from before the list. */
  testEmailsMissing = false
  /** Emails verified by real accounts or admins: 409 REAL_ACCOUNT_EMAIL as a test email. */
  realEmails = new Set<string>(['owner@gmail.com'])
  customers = new Map<string, { customerId: string; blockedUntil: string | null; strikes: Json[] }>()
  /**
   * Walk-in numbers a salon holds (M11), by `${shopId}:${phone}`: how many of its walk-in visits have the number and
   * whether a birthday is saved for it; `loyalty`: Pro loyalty visits or rewards kept for it (backend #120). The delete
   * takes them all (SalonSupportService.deleteWalkInNumber) and answers only {walkIns, birthday}.
   */
  walkInNumbers = new Map<string, { walkIns: number; birthday: boolean; loyalty?: boolean }>()
  /** Walk-in number lookups made per person this hour (SalonSupportService.LOOKUPS_PER_HOUR: 30, then 429). */
  walkInLookups = new Map<string, number>()
  /** Seconds left in the hour, sent as Retry-After with the 429 (RateLimiter.secondsLeft). */
  walkInLookupRetryAfter = 1500
  /** Every request fails as with no network. */
  offline = false
  /** Answer requests whose path ends with this after a wait (ms), to see loading states. */
  slow = new Map<string, number>()
  /** The next call to a path (by suffix) is carried out, but its answer is lost on the way back (a weak network). */
  loseAnswer = new Set<string>()
  /** Numbers that already have a real account (a customer or a shop): they can't become test numbers. */
  realAccounts = new Set<string>(['9811122233'])
  /** Accounts made in test mode: they can't become admins. */
  testAccounts = new Set<string>()
  /**
   * This person signed in as a test account: once test mode no longer covers their number (switched off, ended, or
   * the number removed), their refresh answers 401 TEST_MODE_OFF.
   */
  signedInAsTestAccount = false
  /** How many next-page requests of a shop list fail with 500 (the pages already shown must stay). */
  failShopPages = 0
  /** How many earlier-timeline requests fail with 500 (the entries already shown must stay). */
  failTimelinePages = 0
  /** Paths (by suffix) answered 503 SERVICE_BUSY with Retry-After this many times. */
  busy = new Map<string, { times: number; retryAfter: number }>()
  /**
   * Each timeline entry's seq (shop_events.seq: the order entries were made, for ties in `at`). Kept beside the
   * entries, not in them: the backend's TimelineEntry has no seq, only the page cursors do.
   */
  private seqOf = new WeakMap<Json, number>()
  private lastSeq = 0
  /** Paths (with the query) answered 304 Not Modified, in order. */
  notModified: string[] = []
  /** Next answer of a path (by suffix): a code + status, once. */
  failOnce = new Map<string, { status: number; code: string; message: string; details?: Json }>()
  private n = 0
  /** Access token → the adminRole it was issued with (as the real token's claim). */
  private access = new Map<string, AdminRole>()
  refreshTokens = new Map<string, 'live' | 'rotated'>()
  /** Refresh token → the device sign-in (session) it belongs to, kept through every swap, as the backend's "sid". */
  private sessionOf = new Map<string, number>()
  /** Access token → its session. */
  private accessSession = new Map<string, number>()
  /** Sessions that passed the admin email step (within 12 hours): the backend's admin_sessions. */
  private adminVerified = new Set<number>()
  /** The code in the admin sign-in email. */
  static readonly ADMIN_CODE = '246810'

  /** A team member as the backend answers it; an ADMIN is a field agent. */
  static teamMember(over: Json): Json {
    const admin = (over.adminRole ?? 'ADMIN') === 'ADMIN'
    return {
      email: `${over.userId as string}@example.com`,
      emailVerified: true,
      adminRole: 'ADMIN',
      designation: admin ? 'FIELD_AGENT' : null,
      pincodes: [],
      version: 0,
      ...over,
    }
  }

  static completeUser(adminRole: AdminRole = 'ADMIN'): MockUser {
    return {
      id: 'u1',
      phone: '9848012345',
      name: 'Asha Field',
      email: 'asha@example.com',
      emailVerified: true,
      admin: adminRole !== 'NONE',
      adminRole,
    }
  }

  /** Makes this person's role on the backend change now (their token keeps the old one until refreshed). */
  setRole(role: AdminRole) {
    this.user = { ...this.user, adminRole: role, admin: role !== 'NONE' }
    // The signed-in person comes first in the default team when a super admin (the default one steps aside)
    this.team = this.team.filter((m) => m.userId !== this.user.id && !(role === 'SUPER_ADMIN' && m.userId === 'u0'))
    if (role !== 'NONE') this.team.unshift(this.member())
  }

  private member(): Json {
    return MockApi.teamMember({
      userId: this.user.id,
      name: this.user.name,
      phone: this.user.phone,
      email: this.user.email,
      adminRole: this.user.adminRole,
      pincodes: this.user.adminRole === 'ADMIN' ? ['201309'] : [],
      since: '2026-10-02T05:00:00Z',
    })
  }

  /** The signed-in person is a field agent who may see this shop (or a super admin, who sees all). */
  /** The salons as "Salon checks" and the price questions know them. */
  private salons(): Salons {
    const found = (shop: Json | undefined): MockSalon | null =>
      shop
        ? {
            id: String(shop.id), name: String(shop.name), shopCode: Number(shop.shopCode), area: String(shop.area), city: String(shop.city), status: String(shop.status), phone: String(shop.ownerPhone),
            services: ((this.extra.get(shop.id as string)?.salon as { serviceList?: MockSalon['services'] } | null)?.serviceList ?? []),
          }
        : null
    return {
      byId: (id) => found(this.shops.find((s) => s.id === id && s.type === 'SALON')),
      byCode: (code) => found(this.shops.find((s) => s.shopCode === code && s.type === 'SALON')),
      canSee: (id) => this.shops.some((s) => s.id === id && this.sees(s)),
    }
  }

  private sees(shop: Json): boolean {
    return this.user.adminRole === 'SUPER_ADMIN' || (shop.assignedTo as Json | null)?.id === this.user.id
  }

  /** Waiting businesses assigned to each member, as pendingVisits. */
  private withPending(m: Json): Json {
    const mine = this.shops.filter((s) => this.waits(s) && (s.assignedTo as Json | null)?.id === m.userId)
    // AdminTeamService.pendingLists: per list ("SALON:RECHECK"...), a re-check as ShopReviewStore.RECHECK_SQL counts one
    const pendingLists: Record<string, number> = {}
    for (const s of mine) {
      const recheck = Boolean(this.extra.get(s.id as string)?.rechecking) || (s.status === 'PENDING_VISIT' && Boolean(s.everApproved))
      const key = `${s.type as string}:${recheck ? 'RECHECK' : 'FIRST_VISIT'}`
      pendingLists[key] = (pendingLists[key] ?? 0) + 1
    }
    return { ...m, pendingVisits: mine.length, pendingLists }
  }

  /** Adds a shop; `over` sets AdminShop fields, `extra` the page's other parts. */
  addShop(over: Json = {}, extra: Partial<ShopExtra> = {}): Json {
    const i = ++this.n
    const shop: Json = {
      id: `shop${i}`,
      shopCode: 10230 + i,
      name: `Shop ${i}`,
      ownerName: 'Ravi Kumar',
      addressLine: 'Shop 12, Ithum Tower',
      area: 'Sector 62',
      city: 'Noida',
      pincode: '201309',
      latitude: 28.627,
      longitude: 77.372,
      type: 'KIRANA',
      status: 'PENDING_VISIT',
      statusReason: null,
      ownerPhotoUrl: `${PHOTOS}/owner-${i}.png`,
      shopPhotoUrl: `${PHOTOS}/shop-${i}.png`,
      version: 3,
      createdAt: '2026-11-01T04:30:00Z',
      ownerPhone: '9811122233',
      ownerLanguage: null,
      gstin: null,
      udyamNumber: null,
      assignedTo: { id: 'u5', name: 'Ravi Field' },
      ...over,
    }
    this.shops.push(shop)
    this.extra.set(shop.id as string, {
      approvedBefore: false,
      rechecking: false,
      statusSince: ago(3 * 24 * 60),
      salon: shop.type === 'SALON' ? {
        barbers: 2,
        services: 5,
        serviceList: [
          { name: 'Haircut', durationMinutes: 30, pricePaise: 15000, priceIsFrom: false, returnAfterDays: 21 },
          { name: 'Hair colour', durationMinutes: 60, pricePaise: 80000, priceIsFrom: true, returnAfterDays: 30 },
        ],
        hours: [1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, open: '10:00', close: '21:00' })),
        ratings: 7,
        ratingAverage: 4.4,
      } : null,
      registrationDoc: shop.type === 'SALON'
        ? shop.status === 'APPROVED'
          ? { type: 'TRADE_LICENCE', label: 'Trade licence', url: `${PHOTOS}/doc-${shop.id as string}.pdf`, checkedAt: ago(60 * 24), check: 'PASSED', reason: null, licenceNumber: 'TR-0934-422-0003', validUntil: '2099-03-31', read: MockApi.licenceRead }
          : { type: 'TRADE_LICENCE', label: 'Trade licence', url: `${PHOTOS}/doc-${shop.id as string}.pdf`, checkedAt: null, check: 'PENDING', reason: null, licenceNumber: null, validUntil: null, read: null }
        : null,
      changes: [],
      pinMovedMetres: null,
      previousOwnerPhotoUrl: null,
      previousShopPhotoUrl: null,
      videoUrl: shop.type === 'SALON' ? `${PHOTOS}/salon-${shop.id as string}.mp4` : null,
      photos: this.photosOf(shop, shop.status === 'APPROVED' || extra.approvedBefore === true ? 'OK' : 'CHECKING'),
      videoFromCamera: shop.type === 'SALON' ? true : null,
      level: { now: shop.type === 'SALON' ? 'NEIGHBOURHOOD' : null, requested: null, brandName: null, branchName: null, brandId: null },
      timeline: [{ at: ago(3 * 24 * 60), event: 'SUBMITTED', byName: 'Ravi Kumar', byAdmin: false, reason: null, note: null, checklist: [] }],
      ...extra,
    })
    return shop
  }

  private photosOf(shop: Json, state: MockPhoto['state']): MockPhoto[] {
    const id = shop.id as string
    const one = (kind: MockPhoto['kind'], name: string, url: string): MockPhoto => ({ id: `${id}-${name}`, kind, url, state, reasons: [], fromCamera: shop.type === 'SALON' ? true : null })
    return [
      one('OWNER', 'owner', shop.ownerPhotoUrl as string), one('FRONT', 'front', shop.shopPhotoUrl as string),
      ...(shop.type === 'SALON' ? [1, 2, 3].map((n) => one('INSIDE', `in${n}`, `${PHOTOS}/inside-${id}-${n}.png`)) : []),
    ]
  }

  private brandOf(x: ShopExtra): Json | null {
    const b = this.brands.find((k) => k.id === x.level.brandId)
    return b ? { ...b } : null
  }

  /** The owner edits the shop on their phone: a new version (and whatever fields change). */
  ownerEdits(id: string, over: Json = {}) {
    const shop = this.shops.find((s) => s.id === id)!
    Object.assign(shop, over, { version: (shop.version as number) + 1 })
  }

  /** The contract's groups. DRAFT without a reason (registration not finished) is in none. */
  groupOf(shop: Json): string | null {
    const x = this.extra.get(shop.id as string)!
    switch (shop.status) {
      case 'PENDING_VISIT':
        return x.approvedBefore ? 'RECHECK' : 'FIRST_VISIT'
      case 'DRAFT':
        return shop.statusReason || ((shop.statusReasonCodes as string[] | undefined) ?? []).length ? 'SENT_BACK' : null
      case 'APPROVED':
        return x.rechecking ? 'RECHECK' : 'LIVE'
      case 'SUSPENDED':
        return 'SUSPENDED'
      case 'CLOSED':
        return 'CLOSED'
      default:
        return null
    }
  }

  private view(shop: Json): Json {
    const x = this.extra.get(shop.id as string)!
    return { ...shop, statusReasonCodes: shop.statusReasonCodes ?? [], group: this.groupOf(shop), statusSince: x.statusSince, waitingForVisit: this.waits(shop), addressRequested: Boolean(x.addressRequest) }
  }

  /** Waiting for a visit (Shop.waitingForVisit): its first, a reinstated one's, or a live shop's re-check. */
  waits(shop: Json): boolean {
    return shop.status === 'PENDING_VISIT' || Boolean(this.extra.get(shop.id as string)?.rechecking)
  }

  /**
   * Taken off the team as the backend really does it: the access token stops working (401), the refresh then
   * succeeds with adminRole NONE, and /admin/me answers 403 to the new token. With `redisDown` the old access token
   * keeps working (the revocation list can't be read), so /admin/me answers 404 NOT_FOUND instead.
   */
  removeFromTeam(opts: { redisDown?: boolean } = {}) {
    this.setRole('NONE')
    if (!opts.redisDown) this.expireAccess()
  }

  /** A status change made elsewhere (another admin): the version moves on with it, as on the backend. */
  /**
   * The owner closes the shop (ShopOwnershipService.close, Shop.close): CLOSED with statusReason = their reason
   * (or null), and a timeline entry CLOSED by the owner with the same reason.
   */
  closeShop(id: string, reason: string | null) {
    const shop = this.shops.find((s) => s.id === id)!
    Object.assign(shop, { status: 'CLOSED', statusReason: reason, statusReasonCodes: [], version: (shop.version as number) + 1 })
    const x = this.extra.get(id)!
    x.statusSince = new Date().toISOString()
    x.timeline.unshift({ at: x.statusSince, event: 'CLOSED', byName: shop.ownerName, byAdmin: false, reason, note: null, checklist: [] })
  }

  setStatus(id: string, status: Status, reason: string | null = null) {
    const shop = this.shops.find((s) => s.id === id)!
    Object.assign(shop, { status, statusReason: reason, statusReasonCodes: [], version: (shop.version as number) + 1 })
    this.extra.get(id)!.statusSince = new Date().toISOString()
  }

  /** The person as the backend answers them on this device: an admin's adminCodeNeeded until the email step. */
  private userFor(session: number): MockUser {
    return { ...this.user, adminCodeNeeded: this.user.adminRole !== 'NONE' && !this.adminVerified.has(session) }
  }

  /** An access token for this session: admin access only once its email step is passed (as the backend's "adm"). */
  private accessToken(session: number): string {
    const access = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ sub: this.user.id, adminRole: this.user.adminRole })).toString('base64url')}.sig${++this.n}`
    this.access.set(access, this.adminVerified.has(session) ? this.user.adminRole : 'NONE')
    this.accessSession.set(access, session)
    return access
  }

  /** @param session the device sign-in: a new one for a new sign-in, the same one through every refresh */
  private tokens(session: number = ++this.n) {
    const access = this.accessToken(session)
    const refresh = `refresh-${++this.n}`
    this.refreshTokens.set(refresh, 'live')
    this.sessionOf.set(refresh, session)
    return {
      accessToken: access,
      accessExpiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      refreshToken: refresh,
      refreshExpiresAt: new Date(Date.now() + 30 * 86400_000).toISOString(),
      user: this.userFor(session),
      newUser: this.user.name === null,
    }
  }

  /** A saved session for the app to pick up (as if the person signed in earlier and passed the email step). */
  savedSession(): string {
    const refresh = `refresh-saved-${++this.n}`
    const session = ++this.n
    this.refreshTokens.set(refresh, 'live')
    this.sessionOf.set(refresh, session)
    this.adminVerified.add(session)
    return JSON.stringify({ refreshToken: refresh, user: this.userFor(session) })
  }

  /** A refresh token saved by a test itself, for a device that passed the email step. */
  verifiedRefresh(refresh: string) {
    const session = ++this.n
    this.refreshTokens.set(refresh, 'live')
    this.sessionOf.set(refresh, session)
    this.adminVerified.add(session)
  }

  /** 12 hours passed since every device's email step: the next refresh asks for it again. */
  expireAdminCodes() {
    this.adminVerified.clear()
  }

  /** Ends every access token now (as if they expired): the next call must refresh. */
  expireAccess() {
    this.access.clear()
  }

  calledTimes(method: string, pathStart: string): number {
    return this.calls.filter((c) => c.method === method && c.path.startsWith(pathStart)).length
  }

  async attach(context: BrowserContext) {
    await context.route(`${PHOTOS}/**`, async (route) => {
      // Support files are served by their own fake (a ticket's photos, videos and PDFs)
      if (await this.ticketFiles.handle(route, new URL(route.request().url()), route.request().method(), this.user.id, this.cors())) return
      // A 1×1 PNG, so photos load without the internet; a salon video is a real little one (or a few bytes that
      // aren't a video, for a link that can't play)
      const path = new URL(route.request().url()).pathname
      if (!path.endsWith('.mp4')) {
        return route.fulfill({ status: 200, headers: { 'Content-Type': 'image/png' }, body: Buffer.from(PNG, 'base64') })
      }
      return path.includes('broken')
        ? route.fulfill({ status: 200, headers: { 'Content-Type': 'video/mp4' }, body: Buffer.from('not a video') })
        : route.fulfill({ status: 200, headers: { 'Content-Type': 'video/mp4' }, body: VIDEO })
    })
    await context.route(`${API}/**`, async (route) => {
      if (this.offline) return route.abort('internetdisconnected')
      try {
        await this.handle(route)
      } catch (e) {
        console.error('mock api failed on', route.request().method(), route.request().url(), e)
        await route.fulfill({ status: 500, body: JSON.stringify({ code: 'MOCK_FAILED', message: String(e) }) })
      }
    })
  }

  private testModeOn(): boolean {
    if (this.testMode.on && this.testMode.until && Date.parse(this.testMode.until) <= Date.now()) {
      this.testMode = { on: false, until: null, turnedOnByName: null }
    }
    return this.testMode.on
  }

  private testState(): Json {
    this.testModeOn()
    if (this.testEmailsMissing) return { ...this.testMode, phones: this.testPhones }
    return { ...this.testMode, phones: this.testPhones, emails: this.testEmails }
  }

  private async handle(route: Route) {
    const req = route.request()
    const url = new URL(req.url())
    const method = req.method()
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: this.cors() })
    // Support files (photos and PDFs here, a video to the fake R2): before the body is read as JSON
    if (await this.ticketFiles.handle(route, url, method, this.user.id, this.cors())) return
    const raw = req.postData()
    // A file upload (the kirana product master) is multipart, not JSON: read where it is answered
    const multipart = (req.headers()['content-type'] ?? '').startsWith('multipart/form-data')
    const body = raw && !multipart ? JSON.parse(raw) : undefined
    const auth = req.headers()['authorization'] ?? null
    this.calls.push({ method, path: url.pathname + url.search, body, auth, client: req.headers()['x-clozest-client'] ?? null, at: Date.now() })
    const p = url.pathname.replace(P, '')
    for (const [suffix, ms] of this.slow) if (p.endsWith(suffix)) await new Promise((r) => setTimeout(r, ms))
    const lost = [...this.loseAnswer].find((suffix) => p.endsWith(suffix))
    if (lost) this.loseAnswer.delete(lost)
    const ok = (status: number, json?: unknown, extra: Record<string, string> = {}) => {
      if (lost) return route.abort('timedout')
      const text = json === undefined ? '' : JSON.stringify(json)
      // Every successful GET carries an ETag; sent back unchanged as If-None-Match, the answer is 304 with no body
      const etag = method === 'GET' && status >= 200 && status < 300 ? etagOf(text) : null
      if (etag && matches(req.headers()['if-none-match'], etag)) {
        this.notModified.push(url.pathname + url.search)
        return route.fulfill({ status: 304, headers: { ...this.cors(), ETag: etag }, body: '' })
      }
      return route.fulfill({
        status,
        headers: { ...this.cors(), 'Content-Type': 'application/json', ...(etag ? { ETag: etag } : {}), ...extra },
        body: text,
      })
    }
    const fail = (status: number, code: string, message: string, details: Json = {}) => ok(status, { code, message, details })
    const invalid = (details: Json) => fail(400, 'VALIDATION_FAILED', 'Some fields are not valid', details)

    // ---------- sign-in (public) ----------
    if (p === '/auth/otp/send') return ok(202)
    if (p === '/auth/otp/verify') return body.code === '123456' ? ok(200, this.tokens()) : fail(400, 'WRONG_CODE', 'That code is not right. 4 tries left.')
    if (p === '/auth/recover/start') return ok(202)
    if (p === '/auth/recover/complete') {
      if (body.emailCode !== '654321' || body.phoneCode !== '123456') return fail(400, 'WRONG_CODE', 'A code is not right.')
      this.user = { ...this.user, phone: body.newPhone }
      return ok(200, this.tokens())
    }
    if (p === '/auth/refresh') {
      const state = this.refreshTokens.get(body.refreshToken)
      if (state === 'rotated') return fail(401, 'REFRESH_TOKEN_REUSED', 'For your safety you were signed out everywhere. Sign in again.')
      if (state !== 'live') return fail(401, 'INVALID_REFRESH_TOKEN', 'Sign in again.')
      // A test account stays signed in only while test mode covers its number: on, and the number still listed.
      const covered = this.testModeOn() && this.testPhones.some((t) => t.phone === this.user.phone)
      if (this.signedInAsTestAccount && !covered) return fail(401, 'TEST_MODE_OFF', 'Test mode is off for this number. Sign in again.')
      this.refreshTokens.set(body.refreshToken, 'rotated')
      return ok(200, this.tokens(this.sessionOf.get(body.refreshToken)))
    }
    if (p === '/auth/logout') {
      this.refreshTokens.set(body.refreshToken, 'rotated')
      return ok(204)
    }

    const token = auth?.replace('Bearer ', '') ?? ''
    const tokenRole = this.access.get(token)
    if (tokenRole === undefined) return fail(401, 'TOKEN_EXPIRED', 'Your session has expired. Refresh it.')

    // 503 SERVICE_BUSY with Retry-After, as GlobalExceptionHandler answers a statement past its time limit
    for (const [suffix, b] of this.busy) {
      if (p.endsWith(suffix) && b.times > 0) {
        b.times -= 1
        return ok(503, { code: 'SERVICE_BUSY', message: "We're having a short problem. Try again in a few seconds.", details: {} }, { 'Retry-After': String(b.retryAfter) })
      }
    }
    for (const [suffix, f] of this.failOnce) {
      if (p.endsWith(suffix)) {
        this.failOnce.delete(suffix)
        return fail(f.status, f.code, f.message, f.details ?? {})
      }
    }

    if (p === '/auth/me' && method === 'PATCH') {
      this.user = { ...this.user, name: body.name }
      return ok(200, this.userFor(this.accessSession.get(token) ?? -1))
    }
    if (p === '/auth/admin-code/send' || p === '/auth/admin-code/verify') {
      if (this.user.adminRole === 'NONE') return fail(403, 'NOT_AN_ADMIN', 'This is only for the Clozest team.')
      if (p.endsWith('/send')) {
        if (!this.user.emailVerified) return fail(409, 'EMAIL_REQUIRED', 'Add and confirm your email first: the admin sign-in code goes there.')
        return ok(202)
      }
      if (body.code !== MockApi.ADMIN_CODE) return fail(400, 'WRONG_CODE', 'That code is not correct')
      const session = this.accessSession.get(token)!
      this.adminVerified.add(session)
      return ok(200, { accessToken: this.accessToken(session), accessExpiresAt: new Date(Date.now() + 15 * 60_000).toISOString(), user: this.userFor(session) })
    }
    if (p === '/auth/email/send-code') return ok(202)
    if (p === '/auth/email/verify') {
      if (body.code !== '654321') return fail(400, 'WRONG_CODE', 'That code is not right.')
      this.user = { ...this.user, email: body.email, emailVerified: true }
      return ok(200, this.userFor(this.accessSession.get(token) ?? -1))
    }

    if (!p.startsWith('/admin/')) return fail(404, 'NOT_FOUND', 'Not found.')

    // ---------- admin: who may call ----------
    // A token without an admin role: the security config's 403. A token issued while an admin, for someone who
    // isn't one any more: 404 NOT_FOUND (as the contract says).
    if (tokenRole === 'NONE') return fail(403, 'FORBIDDEN', "You can't do this.")
    if (this.user.adminRole === 'NONE') return fail(404, 'NOT_FOUND', 'Not found.')
    const superOnly = () => fail(403, 'SUPER_ADMIN_ONLY', 'Only the super admin can do this.')
    const isSuper = this.user.adminRole === 'SUPER_ADMIN'

    if (p === '/admin/me') {
      const on = this.testModeOn()
      return ok(200, {
        userId: this.user.id,
        name: this.user.name,
        phone: this.user.phone,
        adminRole: this.user.adminRole,
        designation: this.user.adminRole === 'ADMIN' ? (this.user.designation ?? 'FIELD_AGENT') : null,
        testMode: { on, until: on ? this.testMode.until : null },
      })
    }

    // TeamPushController (round 2026-12, api.md §9): this website's notifications, for anyone on the team
    if (p === '/admin/push-key' && method === 'GET') return ok(200, { publicKey: this.pushPublicKey })
    if (p === '/admin/push-subscriptions') {
      if (typeof body?.endpoint !== 'string' || !body.endpoint) return invalid({ endpoint: 'must not be blank' })
      if (method === 'DELETE') {
        this.pushSubscriptions.delete(body.endpoint)
        return ok(204)
      }
      if (++this.pushTries > 10) return ok(429, { code: 'TOO_MANY_REQUESTS', message: 'Too many tries. Try again later.', details: {} }, { 'Retry-After': '3000' })
      if (!/^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com)\//.test(body.endpoint)) return invalid({ endpoint: 'is not a known push service address' })
      this.pushSubscriptions.set(body.endpoint, this.user.id)
      return ok(204)
    }

    // AdminSystemController (backend fix/panel2-kiran): walk-ins' WhatsApp live, for anyone on the team; 404 on an
    // older backend (`walkInWhatsAppLive` null)
    if (p === '/admin/system/whatsapp' && method === 'GET') {
      return this.walkInWhatsAppLive === null ? fail(404, 'NOT_FOUND', 'Not found.') : ok(200, { live: this.walkInWhatsAppLive })
    }

    // The WhatsApp safety brake (AdminWhatsAppController, backend feat/round-2026-12 77dc7dd): super admins only;
    // `Held` is {shopId, day, yeses, heldAt}; a release answers {released: n}, 0 when nothing waits for that salon any more
    if (p === '/admin/whatsapp/holds' && method === 'GET') return isSuper ? ok(200, this.whatsAppHolds.map((h) => ({ shopId: h.shopId, day: h.day, yeses: h.yeses, heldAt: h.heldAt }))) : superOnly()
    const holdRelease = p.match(/^\/admin\/whatsapp\/holds\/([^/]+)\/release$/)
    if (holdRelease && method === 'POST') {
      if (!isSuper) return superOnly()
      const at = this.whatsAppHolds.findIndex((h) => h.shopId === holdRelease[1])
      if (at < 0) return ok(200, { released: 0 })
      const [gone] = this.whatsAppHolds.splice(at, 1)
      return ok(200, { released: gone.waiting })
    }

    const next = this.next.handle(
      method, p, url, body,
      { id: this.user.id, name: this.user.name, superAdmin: isSuper, handles: isSuper || (this.user.adminRole === 'ADMIN' && this.user.designation === 'SUPPORT') },
      this.subscriptions,
      (shopId, note) => this.extra.get(shopId)?.timeline.unshift({ at: new Date().toISOString(), event: 'NOTE', byName: this.user.name, byAdmin: true, reason: null, note, checklist: [] }),
    )
    if (next) return ok(next.status, next.body as Json, next.headers)

    const salonChecks = this.checks.handle(method, p, url, body, isSuper || (this.user.adminRole === 'ADMIN' && this.user.designation === 'SUPPORT'), isSuper, this.salons())
    if (salonChecks) return ok(salonChecks.status, salonChecks.body as Json)

    // ---------- salons' own cards (AdminSalonCardController): support people and super admins ----------
    if (p.startsWith('/admin/salon-cards')) {
      const checks = this.cardChecks
      if (checks === null) return fail(404, 'NOT_FOUND', 'Not found.')
      if (!(isSuper || (this.user.adminRole === 'ADMIN' && this.user.designation === 'SUPPORT'))) return fail(403, 'SUPPORT_ONLY', 'Only support can do this.')
      if (p === '/admin/salon-cards/taken-off') {
        return ok(200, this.cards.filter((c) => c.takenOff).slice(0, 50))
      }
      if (p === '/admin/salon-cards/reported') {
        const unanswered = (c: Json) => !c.fineAt || String(c.lastReportAt) > String(c.fineAt)
        return ok(200, this.cards.filter((c) => (c.reports as number) > 0 && !c.takenOff && unanswered(c)).sort((a, b) => String(b.lastReportAt).localeCompare(String(a.lastReportAt))).slice(0, 50))
      }
      if (p === '/admin/salon-cards/waiting') {
        // What nobody looked at first, then the other hidden ones; 50 a page
        const unseen = (c: Json) => (c.reports as number) > 0 && (!c.fineAt || String(c.lastReportAt) > String(c.fineAt))
        const all = this.cards.filter((c) => !c.takenOff && (unseen(c) || c.hiddenAt)).sort((a, b) => Number(unseen(b)) - Number(unseen(a)))
        const page = Number(url.searchParams.get('page') ?? 1)
        return ok(200, { cards: all.slice((page - 1) * 50, page * 50), total: all.length, page, perPage: 50 })
      }
      if (p === '/admin/salon-cards' && method === 'GET') {
        const code = url.searchParams.get('shopCode')
        if (code === null) return ok(200, this.cards.filter((c) => c.shopId === url.searchParams.get('shopId')))
        const found = this.cards.filter((c) => String(c.shopCode) === code)
        return found.length ? ok(200, found) : fail(404, 'SALON_NOT_FOUND', 'No such salon.')
      }
      if (p === '/admin/salon-cards/checks') return ok(200, { ...checks, locked: isSuper ? (checks.locked ?? []) : [] })
      const look = p.match(/^\/admin\/salon-cards\/checks\/([^/]+)\/(show|lock)$/)
      if (look && method === 'POST') {
        const found = checks.checks.find((c) => c.id === look[1])
        if (!found) return fail(409, 'CHECK_OVER', 'This was decided already, or the owner chose something else.')
        if (look[2] === 'show') return ok(200, { photoUrl: `${PHOTOS}/card.png` })
        checks.checks = checks.checks.filter((c) => c !== found)
        ;(checks.locked ??= []).push({ pictureId: `pic-${found.id}`, shopId: found.shopId, salonName: found.salonName, shopCode: found.shopCode, why: 'TEAM', lockedAt: new Date().toISOString(), storageKey: `cards/${found.id}.jpg` })
        return ok(200, { ...checks, locked: isSuper ? checks.locked : [] })
      }
      const unlock = p.match(/^\/admin\/salon-cards\/locked\/([^/]+)\/unlock$/)
      if (unlock) {
        if (!isSuper) return fail(403, 'SUPER_ADMIN_ONLY', 'Only a super admin can do this.')
        if (!(checks.locked ?? []).some((x) => x.pictureId === unlock[1])) return fail(409, 'NOT_LOCKED', 'It is not locked.')
        checks.locked = checks.locked!.filter((x) => x.pictureId !== unlock[1])
        return ok(200, checks)
      }
      const decide = p.match(/^\/admin\/salon-cards\/checks\/([^/]+)\/(yes|no)$/)
      if (decide) {
        const at = checks.checks.findIndex((c) => c.id === decide[1])
        if (at < 0) return fail(409, 'CHECK_OVER', 'This was decided already, or the owner chose something else.')
        const sameOff = (checks.checks[at] as unknown as Json).sameOff && decide[2] === 'yes'
        checks.checks.splice(at, 1)
        if (sameOff) return fail(409, 'CARD_TAKEN_OFF', 'We took a card with the same picture or words off. Put that back first.')
        return ok(200, checks)
      }
      const allow = p.match(/^\/admin\/salon-cards\/checks\/allow\/([^/]+)$/)
      if (allow) {
        checks.stopped = checks.stopped.filter((s) => s.shopId !== allow[1])
        return ok(200, checks)
      }
      const act = p.match(/^\/admin\/salon-cards\/([^/]+)\/(take-off|put-back|made-with-ai|lock|fine)$/)
      const card = act && this.cards.find((c) => c.id === act[1])
      if (!act || !card) return fail(404, 'CARD_NOT_FOUND', 'No such card.')
      if (act[2] === 'take-off') {
        // LINK is refused: no card has a link since the ads went (backend V308)
        const has: Record<string, unknown> = { PICTURE: card.photoUrl, WORDS: card.words, RULES: true }
        if (!has[body.reason]) return invalid({ reason: 'this card has none' })
        card.takenOff ??= { at: new Date().toISOString(), reason: body.reason }
      } else if (act[2] === 'fine') {
        // As the backend: a card with reports is marked fine only with the time of the last one that was seen
        if (card.lastReportAt && !body.lastReportAt) return invalid({ lastReportAt: 'required' })
        if (String(card.lastReportAt) <= String(body.lastReportAt)) {
          card.fineAt = new Date().toISOString()
          card.hiddenAt = null
        }
      } else if (act[2] === 'put-back') card.takenOff = null
      else if (act[2] === 'lock') {
        if (card.design !== 0) return invalid({ cardId: 'no picture of the owner' })
        card.photoUrl = null
        card.takenOff ??= { at: new Date().toISOString(), reason: 'PICTURE' }
      }
      else card.madeWithAi = true
      return ok(200, card)
    }

    // ---------- support tickets (TicketService) ----------
    const support = this.user.adminRole === 'ADMIN' && this.user.designation === 'SUPPORT'
    // M13 (TicketAdminController / SupportAccountDeletion, backend #122): support deletes an account on a verified
    // request, from its ticket, in two steps. The body's bean validation first (400 VALIDATION_FAILED userId), then
    // support people and super admins only (403 SUPPORT_ONLY, field agents too), the ticket (404 NOT_FOUND; a support
    // person's only when it is theirs), the hour's 30 (429 with Retry-After; 503 SERVICE_BUSY: `busy`), then the account
    const deletion = p.match(/^\/admin\/tickets\/([^/]+)\/account-deletion(\/check|\/send-code|\/verify-code)?$/)
    if (deletion && method === 'POST') {
      const checking = deletion[2] === '/check'
      const sendingCode = deletion[2] === '/send-code'
      const verifying = deletion[2] === '/verify-code'
      if (!checking && !sendingCode && (typeof body?.userId !== 'string' || !body.userId)) return invalid({ userId: 'must not be null' })
      if (verifying && !/^\d{6}$/.test(String(body?.code ?? ''))) return invalid({ code: 'must match "\\d{6}"' })
      if (!support && !isSuper) return fail(403, 'SUPPORT_ONLY', 'Only support can do this.')
      const t = this.tickets.find((x) => x.id === decodeURIComponent(deletion[1]))
      if (!t || (support && t.assigneeId !== this.user.id)) return fail(404, 'NOT_FOUND', 'Ticket not found')
      const made = (this.accountDeletionCalls.get(this.user.id) ?? 0) + 1
      if (made > 30) {
        return ok(429, { code: 'TOO_MANY_REQUESTS', message: 'Too many account deletions in the last hour. Please try again a little later.', details: {} },
          { 'Retry-After': String(this.accountDeletionRetryAfter) })
      }
      this.accountDeletionCalls.set(this.user.id, made)
      // N1 (backend #126): send-code and verify-code, for a ticket made by hand only
      if (sendingCode || verifying) {
        if (t.source !== 'EMAIL_MANUAL') return fail(409, 'CODE_NOT_NEEDED', 'This request came from the app, WhatsApp or the account\'s email: no code is needed.')
        const named = this.namedAccount(t)
        if (named === null) return fail(404, 'ACCOUNT_NOT_FOUND', "This ticket doesn't name a Clozest account (or it was deleted already).")
        if (sendingCode) {
          const a = this.deletionAccounts.get(named)
          if (a?.team) return fail(409, 'TEAM_MEMBER', 'This account is on the Apni Dukan team. Take it off the team first.')
          if (a?.refusal) return fail(409, a.refusal.code, a.refusal.message, a.refusal.details ?? {})
          const phone = a?.phone ?? Object.entries(this.accountsByPhone).find(([, v]) => v.id === named)?.[0] ?? '9811122233'
          const recent = (this.deletionCodesSent.get(phone) ?? []).filter((at) => at > Date.now() - 600_000)
          if (recent.length >= 3) return ok(429, { code: 'TOO_MANY_CODES', message: 'Too many codes. Try again later.', details: {} }, { 'Retry-After': '420' })
          // M1 (backend 823f1d6): the support code's own template not set: nothing made or sent, nothing on the ticket
          if (this.supportCodeSmsOff) return ok(503, { code: 'SUPPORT_CODE_SMS_OFF', message: "The support code SMS isn't set up yet (MSG91_SUPPORT_CODE_TEMPLATE_ID). Verify this request another way, or ask the owner to set it up.", details: {} })
          if (this.smsPaused) return ok(503, { code: 'SMS_PAUSED', message: "We can't send codes right now. Please try again later.", details: {} }, { 'Retry-After': '3600' })
          this.deletionCodesSent.set(phone, [...recent, Date.now()])
          this.deletionCodes.set(t.id, { userId: named, code: MockApi.DELETION_CODE, tries: 0, sentAt: Date.now() })
          t.events.push({ event: 'ACCOUNT_CODE_SENT', actor: this.user.name, detail: 'A code was sent by SMS to the account\'s phone, to confirm the deletion request', at: new Date().toISOString() })
          return ok(202, { userId: named, sentTo: `ending ${phone.slice(-2)}` })
        }
        if (named !== body.userId) return fail(409, 'ACCOUNT_CHANGED', 'This ticket now names another account. Check it again.')
        const c = this.deletionCodes.get(t.id)
        if (!c || c.userId !== named || Date.now() - c.sentAt > 600_000) return fail(400, 'CODE_EXPIRED', 'This code has expired. Ask for a new one.')
        if (body.code !== c.code) {
          c.tries += 1
          if (c.tries >= 5) {
            this.deletionCodes.delete(t.id)
            return ok(429, { code: 'TOO_MANY_ATTEMPTS', message: 'Too many wrong codes. Ask for a new one.', details: {} }, { 'Retry-After': '1' })
          }
          return fail(400, 'WRONG_CODE', 'That code is not correct', { attemptsLeft: 5 - c.tries })
        }
        this.deletionCodes.delete(t.id)
        const until = new Date(Date.now() + 30 * 60_000).toISOString()
        this.deletionCodeVerified.set(t.id, { userId: named, until })
        t.events.push({ event: 'ACCOUNT_CODE_VERIFIED', actor: this.user.name, detail: "The account's owner read back the code sent to the account's phone", at: new Date().toISOString() })
        return ok(200, { userId: named, verifiedUntil: until })
      }
      const accountOf = this.accountOfTicket(t)
      if ('codeNeeded' in accountOf) return fail(409, 'CODE_NEEDED', "Send a code to the account's phone and enter the code the person reads out to you.")
      if ('refused' in accountOf) return fail(409, 'REQUEST_NOT_VERIFIED', "We can't be sure this request came from the account's owner. Ask them to write from the app, from WhatsApp on the account's number, or from the account's email.")
      const notFound = () => fail(404, 'ACCOUNT_NOT_FOUND', "This ticket doesn't name a Clozest account (or it was deleted already).")
      const canDelete = (id: string) => {
        const a = this.deletionAccounts.get(id)
        if (a?.team) return fail(409, 'TEAM_MEMBER', 'This account is on the Apni Dukan team. Take it off the team first.')
        if (a?.refusal) return fail(409, a.refusal.code, a.refusal.message, a.refusal.details ?? {})
        return null
      }
      if (checking) {
        if (accountOf.id === null) {
          // Deleted from this ticket already: a second check says so (AccountDeletionLog.deletedFrom)
          if (t.requesterId && this.deletedBySupport(t.requesterId)) return ok(200, { userId: t.requesterId, kind: 'CUSTOMER', name: null, shop: null, deleted: true })
          return notFound()
        }
        const refused = canDelete(accountOf.id)
        if (refused) return refused
        const a = this.deletionAccounts.get(accountOf.id)
        const shop = a?.shop ?? null
        return ok(200, { userId: accountOf.id, kind: shop ? 'SHOP_OWNER' : 'CUSTOMER', name: a ? a.name : t.requester, shop, deleted: false })
      }
      const userId = String(body.userId)
      // Under the account's lock: deleted before (a second tap, two people at once) answers alreadyDeleted
      if (!this.accountLive(userId)) {
        if (this.deletedBySupport(userId)) return ok(200, { userId, shopClosed: null, autoPayStopped: false, autoPayStopPending: false, googlePlayStopped: false, googlePlayStopPending: false, alreadyDeleted: true })
        return notFound()
      }
      if (accountOf.id === null) return notFound()
      if (accountOf.id !== userId) return fail(409, 'ACCOUNT_CHANGED', 'This ticket now names another account. Check it again.')
      const refused = canDelete(userId)
      if (refused) return refused
      const a = this.deletionAccounts.get(userId) ?? { name: t.requester }
      const shop = (a.shop ?? null) as Json | null
      // The owner's own close first (OwnedShops.closeForAccountDeletion), then the app's own deletion
      if (shop) {
        const mine = this.shops.find((x) => x.id === shop.shopId)
        if (mine) mine.status = 'CLOSED'
      }
      this.deletionAccounts.set(userId, { ...a, active: false, shop: null })
      this.deletedFromTickets.add(`${t.number}:${userId}`)
      const now = new Date().toISOString()
      t.events.push({ event: 'ACCOUNT_DELETED', actor: this.user.name, detail: shop ? 'Their account was deleted on their request, after their shop was closed' : 'Their account was deleted on their request', at: now })
      if (t.requesterId === userId) {
        // As the ticket reads once the account is anonymised: no account to reply to in the app or by its email
        t.requester = 'Deleted account'
        t.requesterEmail = null
        t.profile = []
      }
      // autoPayStopPending: the cancel was asked of Razorpay and it hasn't confirmed yet (retried by the hourly job)
      const autoPayStopped = shop ? shop.autoPay === true : false
      const googlePlayStopped = shop ? shop.googlePlay === true : false
      return ok(200, { userId, shopClosed: shop ? shop.shopId : null, autoPayStopped, autoPayStopPending: autoPayStopped && a.autoPayStopPending === true, googlePlayStopped, googlePlayStopPending: googlePlayStopped && a.googlePlayStopPending === true, alreadyDeleted: false })
    }

    if (p.startsWith('/admin/tickets')) {
      if (!support && !isSuper) return fail(404, 'NOT_FOUND', 'Not found.')
      const names = (id: string | null) => (id === null ? null : (this.team.find((m) => m.userId === id)?.name as string | undefined) ?? 'Someone')
      const summary = (t: MockTicket) => ({
        id: t.id, number: t.number, subject: t.subject, status: t.status, source: t.source, requester: t.requester,
        assigneeId: t.assigneeId, assigneeName: names(t.assigneeId), createdAt: t.createdAt, lastMessageAt: t.lastMessageAt,
        requesterPhone: t.whatsapp?.wa ? shownPhone(t.whatsapp.wa) : null,
        // The grievance promise: resolved within DUE_DAYS of coming in, or of the last reopen (TicketService.DUE_DAYS); a
        // call-back waiting: its own due time (TicketService.summary)
        dueBy: t.status === 'RESOLVED' ? null : callbackWaitingDue(t) !== null ? callbackDue(t)
          : new Date(new Date(t.reopenedAt ?? t.createdAt).getTime() + DUE_DAYS * 86_400_000).toISOString(),
        notAcknowledged: t.notAcknowledged ?? false,
        reopenedAt: t.reopenedAt ?? null,
        tellBy: t.notAcknowledged ? new Date(new Date(t.reopenedAt ?? t.createdAt).getTime() + 86_400_000).toISOString() : null,
        preview: null as string | null, previewFrom: null as string | null, unread: false,
        topic: t.topic ?? null,
        pro: t.pro ?? false, callbackAt: t.callbackAt ?? null, callbackDoneAt: t.callbackDoneAt ?? null,
        ...(this.withoutCallbackFields ? {} : { callbackDueAt: callbackDue(t) }),
      })
      // Lists and search (TicketStore.previews): the newest message's first 140 characters, and whether they wrote after
      // support last opened it
      const listed = (t: MockTicket) => {
        const last = t.messages[t.messages.length - 1]
        const lastIn = Math.max(0, ...t.messages.filter((x) => x.direction === 'IN').map((x) => x.seq as number))
        return {
          ...summary(t),
          preview: last ? String(last.body).slice(0, 140) : null,
          previewFrom: last ? (last.direction as string) : null,
          // TicketService.summary: who wrote support's newest (their name and id)
          previewBy: last && last.direction === 'OUT' ? (last.author as string) : null,
          previewById: last && last.direction === 'OUT' ? ((last.authorId as string | undefined) ?? null) : null,
          unread: lastIn > 0 && (t.supportSeenSeq === undefined || lastIn > t.supportSeenSeq),
        }
      }
      // An older backend (before WhatsApp tickets): none of the WhatsApp or grievance fields
      const older = (x: Json): Json => {
        if (!this.olderBackend) return x
        const out = { ...x }
        for (const k of ['requesterPhone', 'dueBy', 'notAcknowledged', 'replyVia', 'whatsapp', 'matchedByWhatsApp', 'reopenedAt', 'preview', 'previewFrom', 'unread', 'previewBy', 'previewById', 'toTell', 'tellBy', 'pro', 'callbackAt', 'callbackDoneAt', 'callbackDueAt']) delete out[k]
        if (out.ticket) out.ticket = older(out.ticket as Json)
        if (Array.isArray(out.messages)) out.messages = (out.messages as Json[]).map((m) => {
          const n = { ...m }
          delete n.whatsapp
          delete n.whatsappDeliveries
          delete n.about
          delete n.aboutApp
          delete n.movable
          delete n.moveVia
          return n
        })
        return out
      }
      // TicketService.replyVia: WhatsApp when their newest message came by WhatsApp (WhatsApp on; a ticket made by hand:
      // whenever its confirmed phone WhatsApp can reach), else email (the account's or the address an emailed ticket came
      // from; never a ticket made by hand), else the app for a live account (a deleted one shows as "Deleted account"),
      // else by hand for a ticket made by hand for someone with no account
      const lastInByWhatsApp = (t: MockTicket) => [...t.messages].reverse().find((m) => m.direction === 'IN')?.whatsapp === true
      const live = (t: MockTicket) => t.requesterId !== null && t.requester !== 'Deleted account'
      const replyVia = (t: MockTicket) =>
        !this.whatsappOff && !t.whatsapp?.optedOut && !t.whatsapp?.notTheirs && t.whatsapp?.wa && ((t.source === 'EMAIL_MANUAL' && t.phoneConfirmed) || lastInByWhatsApp(t))
          ? 'WHATSAPP'
          : t.requesterEmail !== null && t.source !== 'EMAIL_MANUAL' ? 'EMAIL'
            : live(t) ? 'APP'
              : t.source === 'EMAIL_MANUAL' && t.requesterId === null && (t.requesterEmail !== null || !!t.whatsapp?.wa) ? 'BY_HAND' : null
      const whatsapp = (t: MockTicket) => {
        if (!t.whatsapp) return null
        const until = new Date(new Date(t.whatsapp.lastIn).getTime() + 24 * 3600_000)
        const ds = t.whatsapp.deliveries
        return {
          phone: t.whatsapp.wa ? shownPhone(t.whatsapp.wa) : null,
          optedOut: t.whatsapp.optedOut ?? false,
          windowOpenUntil: until.getTime() > Date.now() ? until.toISOString() : null,
          templateReady: t.whatsapp.templateReady,
          waiting: ds.filter((d) => d.status === 'PENDING' || d.status === 'HELD').length,
          failed: ds.filter((d) => d.status === 'FAILED').length,
          other: ds.filter((d) => !d.messageSeq).map(withoutSeq),
        }
      }
      // TicketService.theirs: an IN message of theirs (a fake message marked `unproven` is an email we couldn't prove);
      // movable when it isn't the first; moveVia as movedVia (WhatsApp for a WhatsApp message, else email, else the app)
      const firstIn = (t: MockTicket) => t.messages.find((x) => x.direction === 'IN')?.seq
      const theirs = (m: Json) => m.direction === 'IN' && m.unproven !== true
      const moveVia = (t: MockTicket, m: Json) =>
        m.whatsapp === true && t.whatsapp?.wa ? 'WHATSAPP' : t.requesterEmail !== null && t.source !== 'EMAIL_MANUAL' ? 'EMAIL' : live(t) ? 'APP' : 'BY_HAND'
      const withDeliveries = (t: MockTicket) =>
        t.messages.map((m) => ({
          ...m,
          whatsappDeliveries: (t.whatsapp?.deliveries ?? []).filter((d) => d.messageSeq === m.seq).map(withoutSeq),
          movable: theirs(m) && m.seq !== firstIn(t),
          moveVia: theirs(m) ? moveVia(t, m) : null,
          topic: m.topic ?? null,
          visit: m.visit ?? null,
        }))
      const detail = (t: MockTicket) => ({
        ticket: summary(t), requesterId: t.requesterId, requesterLanguage: t.requesterLanguage ?? null, requesterEmail: t.requesterEmail, messages: withDeliveries(t).slice(-TICKET_MESSAGES_PAGE),
        events: t.events, profile: t.profile, requesterShop: t.requesterShop ?? null, olderMessages: t.messages.length > TICKET_MESSAGES_PAGE, earlierTickets: t.requesterId ? this.tickets.filter((x) => x.requesterId === t.requesterId).length - 1 : 0, emailsWaiting: t.emailsWaiting, emailsFailed: t.emailsFailed,
        lastIncomingSeq: Math.max(0, ...t.messages.filter((m) => m.direction === 'IN').map((m) => m.seq as number)),
        version: t.version,
        senderVerified: t.senderVerified ?? true,
        replyVia: replyVia(t),
        whatsapp: whatsapp(t),
        matchedByWhatsApp: (t.source === 'WHATSAPP' || t.source === 'EMAIL_MANUAL') && t.requesterId !== null,
        phoneConfirmed: t.source === 'EMAIL_MANUAL' && t.whatsapp?.wa ? (t.phoneConfirmed ?? false) : null,
        manualAck: replyVia(t) === 'BY_HAND' || (t.source === 'EMAIL' && t.notAcknowledged) ? manualAck(t) : null,
      })
      // TicketService.manualAck: English (the fake knows no one's language for these), with the Due by day in India
      const manualAck = (t: MockTicket) => {
        const due = new Date(new Date(t.createdAt).getTime() + DUE_DAYS * 86_400_000)
        const day = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric' }).format(due)
        const call = `Clozest Support: we've got your request and opened ticket ${t.number}. We'll resolve it by ${day}.`
        // An email from an unproven address: only the number, the day and the question, never their words
        const text = t.source === 'EMAIL' && t.notAcknowledged && replyVia(t) !== 'BY_HAND' ? `${call} Did you write to us?` : `${call} To add anything, reply to this email and keep ${t.number} in the subject.`
        return [{ language: 'en', text, callText: call }]
      }
      if (p === '/admin/tickets' && method === 'GET') {
        const view = url.searchParams.get('view') ?? 'ACTIVE'
        if (view === 'UNASSIGNED' && !isSuper) return superOnly()
        // TO_TELL keeps resolved ones too (until "I've sent the acknowledgement"), as V117
        const statuses = view === 'OPEN' ? ['OPEN'] : view === 'WAITING' ? ['WAITING'] : view === 'RESOLVED' ? ['RESOLVED'] : view === 'TO_TELL' ? ['OPEN', 'WAITING', 'RESOLVED'] : ['OPEN', 'WAITING']
        const assignee = support ? this.user.id : url.searchParams.get('assignee')
        // DUE_SOON: DUE_SOON_DAYS to DUE_DAYS since it came in; OVERDUE: past them (TicketService.list); and the call-backs waiting by
        // their own due time: past it Overdue, before it Due soon (TicketStore.list, backend PR #152)
        const age = (t: MockTicket) => (Date.now() - new Date(t.reopenedAt ?? t.createdAt).getTime()) / 86_400_000
        const cb = (t: MockTicket) => callbackWaitingDue(t)
        const rows = this.tickets
          .filter((t) => statuses.includes(t.status))
          .filter((t) => (view === 'OVERDUE' ? age(t) > DUE_DAYS || (cb(t) !== null && cb(t)! <= Date.now())
            : view === 'DUE_SOON' ? (age(t) > DUE_SOON_DAYS && age(t) <= DUE_DAYS) || (cb(t) !== null && cb(t)! > Date.now()) : true))
          // TO_TELL ("Tell them yourself"): not acknowledged (resolved ones too)
          .filter((t) => view !== 'TO_TELL' || t.notAcknowledged === true)
          .filter((t) => (view === 'UNASSIGNED' ? t.assigneeId === null : assignee ? t.assigneeId === assignee : true))
          // ?pro=true: only tickets from Pro salons (TicketStore.list: AND pro)
          .filter((t) => url.searchParams.get('pro') !== 'true' || t.pro === true)
          // TicketStore.list (backend #117): Pro salons' tickets first on every page, then newest activity, then id
          .sort((a, b) => Number(b.pro === true) - Number(a.pro === true) || b.lastMessageAt.localeCompare(a.lastMessageAt) || a.id.localeCompare(b.id))
        const before = url.searchParams.get('before')
        const beforeId = url.searchParams.get('beforeId')
        // beforePro: the previous page's last ticket's pro; left out: read from that ticket
        const beforeProParam = url.searchParams.get('beforePro')
        if (view === 'TO_TELL') {
          // One page, the most urgent first (TicketStore.list: by when the 24 hours run out)
          if (before) return ok(200, [])
          const from = (t: MockTicket) => t.reopenedAt ?? t.createdAt
          return ok(200, [...rows].sort((a, b) => from(a).localeCompare(from(b)) || a.id.localeCompare(b.id)).slice(0, 50).map(listed).map(older))
        }
        // As TicketStore.list: after the cursor (pro, lastMessageAt, id): the rest of its group by time, then by id among
        // equal times, then every non-Pro ticket after a Pro one (a row that moved doesn't matter)
        const beforePro = beforeProParam !== null ? beforeProParam === 'true' : this.tickets.find((x) => x.id === beforeId)?.pro === true
        const later = (t: MockTicket) => t.lastMessageAt < before! || (t.lastMessageAt === before && t.id > String(beforeId))
        const after = before ? rows.filter((t) => ((t.pro === true) === beforePro ? later(t) : beforePro && t.pro !== true)) : rows
        return ok(200, after.slice(0, 50).map(listed).map(older))
      }
      if (p === '/admin/tickets/whatsapp' && method === 'GET') {
        return ok(200, { enabled: !this.whatsappOff, disconnectedAt: this.whatsappDisconnectedAt, disconnectEvent: this.whatsappDisconnectedAt ? 'PARTNER_REMOVED' : null, failedEvents: isSuper ? this.whatsappFailedEvents : 0 })
      }
      if (p === '/admin/tickets/whatsapp/requeue' && method === 'POST') {
        if (!isSuper) return superOnly()
        const requeued = this.whatsappFailedEvents
        this.whatsappFailedEvents = 0
        return ok(200, { requeued })
      }
      if (p === '/admin/tickets/search') {
        const q = (url.searchParams.get('q') ?? '').trim()
        const requester = url.searchParams.get('requester')
        // TicketService.search: a bare number, or "CLZ" and digits anywhere ("Re: [CLZ-1042] …"), else an email or a phone
        const num = /^(?:CLZ\s*-?\s*)?(\d{1,9})$/i.exec(q) ?? (q.includes('@') ? null : /\bCLZ\s*-?\s*(\d{1,9})\b/i.exec(q))
        let rows: MockTicket[]
        if (requester) rows = this.tickets.filter((t) => t.requesterId === requester)
        else if (num) rows = this.tickets.filter((t) => t.number === `CLZ-${Number(num[1])}`)
        else if (q.includes('@')) rows = this.tickets.filter((t) => (t.requesterEmail ?? '').toLowerCase() === q.toLowerCase())
        else if (/^\+?[\d\s-]{10,}$/.test(q)) rows = this.tickets.filter((t) => t.profile.some((s) => (s.lines as string[]).includes(`Phone: ${q.replace(/\D/g, '').slice(-10)}`)) || (t.whatsapp?.wa ?? '').endsWith(q.replace(/\D/g, '').slice(-10)))
        else return fail(400, 'VALIDATION_FAILED', 'Some fields are not valid', { q: 'type a ticket number (CLZ-1042), a mobile number or an email' })
        if (support) rows = rows.filter((t) => t.assigneeId === this.user.id)
        // 50 a page, newest activity first: the next after the last one's lastMessageAt and id (both or neither)
        const before = url.searchParams.get('before')
        const beforeId = url.searchParams.get('beforeId')
        if ((before === null) !== (beforeId === null)) return fail(400, 'VALIDATION_FAILED', 'Some fields are not valid', { beforeId: 'send before and beforeId together' })
        const ordered = rows.map(listed).sort((a, b) => (b.lastMessageAt as string).localeCompare(a.lastMessageAt as string) || (a.id as string).localeCompare(b.id as string))
        const rest = before === null ? ordered : ordered.filter((t) => (t.lastMessageAt as string) < before || ((t.lastMessageAt as string) === before && (t.id as string) > beforeId!))
        return ok(200, rest.slice(0, 50))
      }
      if (p === '/admin/tickets/away' && method === 'GET') {
        const all = [...this.away].map(([userId, since]) => ({ userId, since }))
        return ok(200, support ? all.filter((a) => a.userId === this.user.id) : all)
      }
      const awayMatch = p.match(/^\/admin\/tickets\/away\/([^/]+)$/)
      if (awayMatch && method === 'PUT') {
        const id = awayMatch[1]
        if (!isSuper && id !== this.user.id) return fail(404, 'NOT_FOUND', 'Page not found')
        if (!this.team.some((x) => x.userId === id && x.designation === 'SUPPORT')) return fail(400, 'NOT_SUPPORT', 'Only a support person can be away.')
        const recount = () => {
          this.team = this.team.map((x) => ({ ...x, openTickets: this.tickets.filter((t) => t.assigneeId === x.userId && t.status !== 'RESOLVED').length }))
        }
        if (body.away) {
          if (!this.away.has(id)) this.away.set(id, new Date().toISOString())
          const others = this.team.filter((x) => x.designation === 'SUPPORT' && x.userId !== id && !this.away.has(x.userId as string))
          let moved = 0
          for (const t of this.tickets.filter((x) => x.assigneeId === id && x.status !== 'RESOLVED')) {
            const free = others.filter((o) => o.userId !== t.requesterId)
            const target = free[moved % Math.max(1, free.length)]?.userId as string | undefined
            if (!target) continue
            t.assigneeId = target
            t.version += 1
            moved++
          }
          recount()
          return ok(200, { away: true, moved, stayed: this.tickets.filter((x) => x.assigneeId === id && x.status !== 'RESOLVED').length })
        }
        this.away.delete(id)
        // Back: they take their share of Unassigned (TicketAssigner.joinedSupport; here, all of it)
        for (const t of this.tickets.filter((x) => x.assigneeId === null && x.status !== 'RESOLVED' && x.requesterId !== id)) {
          t.assigneeId = id
          t.version += 1
        }
        recount()
        return ok(200, { away: false, moved: 0, stayed: this.tickets.filter((x) => x.assigneeId === id && x.status !== 'RESOLVED').length })
      }
      if (p === '/admin/tickets/move' && method === 'POST') {
        if (!isSuper) return superOnly()
        const to = (body.toUserId as string | null) ?? null
        if (to !== null && (to === body.fromUserId || !this.team.some((x) => x.userId === to && x.designation === 'SUPPORT'))) {
          return fail(400, 'NOT_SUPPORT', 'Choose another support person.')
        }
        const others = this.team.filter((x) => x.designation === 'SUPPORT' && x.userId !== body.fromUserId)
        let moved = 0
        for (const t of this.tickets.filter((x) => x.assigneeId === body.fromUserId && x.status !== 'RESOLVED')) {
          // Never to the person who asked it (TicketAssigner.moveAll): then by the rule, or it stays
          const free = others.filter((o) => o.userId !== t.requesterId)
          const target = (to && to !== t.requesterId ? to : null) ?? (free[moved % Math.max(1, free.length)]?.userId as string | undefined) ?? null
          if (!target) continue
          t.assigneeId = target
          t.version += 1
          moved++
        }
        this.team = this.team.map((x) => ({ ...x, openTickets: this.tickets.filter((t) => t.assigneeId === x.userId && t.status !== 'RESOLVED').length }))
        const stayed = this.tickets.filter((t) => t.assigneeId === body.fromUserId && t.status !== 'RESOLVED').length
        return ok(200, { moved, stayed })
      }
      if (p === '/admin/tickets/counts') {
        const mineOpen = this.tickets.filter((t) => t.assigneeId === this.user.id && t.status === 'OPEN').length
        const unassigned = isSuper ? this.tickets.filter((t) => t.assigneeId === null && t.status !== 'RESOLVED').length : 0
        // TicketService.counts: a support person's own, a super admin's everyone's
        const theirs = this.tickets.filter((t) => t.status !== 'RESOLVED' && (isSuper || t.assigneeId === this.user.id))
        const age = (t: MockTicket) => (Date.now() - new Date(t.reopenedAt ?? t.createdAt).getTime()) / 86_400_000
        const now = Date.now()
        const cbLate = (t: MockTicket) => callbackWaitingDue(t) !== null && callbackWaitingDue(t)! <= now
        const cbSoon = (t: MockTicket) => callbackWaitingDue(t) !== null && callbackWaitingDue(t)! > now
        return ok(200, this.olderBackend ? { mineOpen, unassigned } : {
          mineOpen, unassigned,
          // With the call-backs by their own due time (TicketStore.CALLBACKS_DUE_SOON / CALLBACKS_OVERDUE), each once
          dueSoon: theirs.filter((t) => (age(t) > DUE_SOON_DAYS && age(t) <= DUE_DAYS) || cbSoon(t)).length, overdue: theirs.filter((t) => age(t) > DUE_DAYS || cbLate(t)).length,
          ...(this.withoutCallbackFields ? {} : { callbacksWaiting: theirs.filter((t) => callbackWaitingDue(t) !== null).length, callbacksOverdue: theirs.filter(cbLate).length }),
          // Resolved ones too, until "I've sent the acknowledgement" (V117)
          toTell: this.tickets.filter((t) => t.notAcknowledged === true && (isSuper || t.assigneeId === this.user.id)).length,
          toTellLate: this.tickets.filter((t) => t.notAcknowledged === true && (isSuper || t.assigneeId === this.user.id)
            && Date.now() - new Date(t.reopenedAt ?? t.createdAt).getTime() > 86_400_000).length,
        })
      }
      if (p === '/admin/tickets/stats') {
        if (!isSuper) return superOnly()
        const people = this.team
          .filter((m) => m.designation === 'SUPPORT' || this.tickets.some((t) => t.assigneeId === m.userId))
          .map((m) => {
            const mine = this.tickets.filter((t) => t.assigneeId === m.userId)
            return { userId: m.userId, name: m.name, support: m.designation === 'SUPPORT', open: mine.filter((t) => t.status === 'OPEN').length,
              waiting: mine.filter((t) => t.status === 'WAITING').length, resolved: mine.filter((t) => t.status === 'RESOLVED').length }
          })
        return ok(200, { people, unassigned: this.tickets.filter((t) => t.assigneeId === null && t.status !== 'RESOLVED').length })
      }
      if (p === '/admin/tickets/from-email' && method === 'POST') {
        const r = this.fromEmail(body ?? {}, detail)
        return ok(r.status, r.body)
      }
      // CallbackService.waitingList (backend #117): asked and not called, oldest due first (due: 10 am India time after
      // it was asked; before 10, that day's), at most 200; a support person's own, a super admin's all
      if (p === '/admin/tickets/callbacks' && method === 'GET') {
        // The next page (backend #124): after (dueAt, ticketId), both or neither
        const afterDue = url.searchParams.get('afterDue')
        const afterId = url.searchParams.get('afterId')
        if ((afterDue === null) !== (afterId === null)) return invalid({ afterId: 'send afterDue and afterId together' })
        const phoneOf = (t: MockTicket) => {
          const line = t.profile.flatMap((x) => x.lines as string[]).find((l) => l.startsWith('Phone: '))
          const digits = line?.slice(7).replace(/\D/g, '') ?? ''
          return digits.length === 10 ? `${digits.slice(0, 5)} ${digits.slice(5)}` : null
        }
        const rows = this.tickets
          .filter((t) => t.callbackAt && !t.callbackDoneAt)
          .filter((t) => !support || t.assigneeId === this.user.id)
          .map((t) => {
            const due = callbackDue(t)!
            return {
              ticketId: t.id, number: t.number, status: t.status, askedAt: t.callbackAt, dueAt: due, overdue: Date.parse(due) <= Date.now(),
              shopId: t.callbackSalon?.shopId ?? null, salonName: t.callbackSalon?.name ?? null, phone: phoneOf(t), requester: t.requester,
              assigneeId: t.assigneeId, assigneeName: names(t.assigneeId),
              attempts: t.callbackAttempts ?? 0, lastAttemptAt: t.callbackLastAttemptAt ?? null,
            }
          })
          .sort((a, b) => a.dueAt.localeCompare(b.dueAt) || a.ticketId.localeCompare(b.ticketId))
          .filter((r) => afterDue === null || r.dueAt > afterDue || (r.dueAt === afterDue && r.ticketId > afterId!))
          .slice(0, 200)
        return ok(200, rows)
      }
      // Second round: a chat's or email's file locked away, by whoever may open the ticket
      const lockFile = p.match(/^\/admin\/tickets\/([^/]+)\/files\/([^/]+)\/lock$/)
      if (lockFile && method === 'POST') {
        const of = this.tickets.find((x) => x.id === lockFile[1])
        const file = of?.messages.flatMap((x) => (x.files ?? []) as Json[]).find((f) => f.id === lockFile[2])
        if (!of || !file || (support && of.assigneeId !== this.user.id)) return fail(404, 'NOT_FOUND', 'Ticket not found.')
        if (file.removed) return fail(409, 'FILE_REMOVED', 'This file is removed already.')
        Object.assign(file, { removed: true, locked: true, url: null, downloadUrl: null })
        return ok(200, detail(of))
      }
      const m = p.match(/^\/admin\/tickets\/([^/]+)(\/messages\/\d+\/move|\/messages|\/reply|\/close|\/assign|\/reopen|\/whatsapp\/[^/]+\/retry|\/whatsapp\/opt-out|\/whatsapp\/forget|\/from-email|\/acknowledged|\/called|\/no-answer|\/shop-plan)?$/)
      // The backend's ids are UUIDs (the fake's are t1001…): anything else is a 400 from the path's conversion
      if (m && !/^(t\d+|[0-9a-f-]{36})$/.test(decodeURIComponent(m[1]))) return fail(400, 'VALIDATION_FAILED', 'Some fields are not valid', { id: 'not valid' })
      const t = m ? this.tickets.find((x) => x.id === decodeURIComponent(m[1])) : undefined
      if (!m || !t) return fail(404, 'NOT_FOUND', 'Ticket not found.')
      // CallbackService.called: whoever may open it (404 otherwise, as TicketService.get), then 409 WRONG_STATUS when
      // it isn't a call-back waiting; CALLED_BACK in its history; the ticket
      // CallbackService.noAnswer (backend e42a052): as /called, but it stays waiting with one more try
      if (m[2] === '/no-answer' && method === 'POST') {
        if (support && t.assigneeId !== this.user.id) return fail(404, 'NOT_FOUND', 'Ticket not found.')
        if (!t.callbackAt || t.callbackDoneAt) return fail(409, 'WRONG_STATUS', "This isn't a call-back waiting.")
        // CallbackStore.noAnswer (scenario 22.98): a second tap within 60 s (NO_ANSWER_TWICE) is the same try: ignored,
        // the ticket answered unchanged
        const now = Date.now()
        if (t.callbackLastAttemptAt && Date.parse(t.callbackLastAttemptAt) > now - 60_000) return ok(200, detail(t))
        t.callbackAttempts = (t.callbackAttempts ?? 0) + 1
        t.callbackLastAttemptAt = new Date(now).toISOString()
        t.events.push({ event: 'CALLBACK_NO_ANSWER', actor: this.user.name, detail: null, at: t.callbackLastAttemptAt })
        return ok(200, detail(t))
      }
      // TicketService.shopPlan (backend e42a052): read only; the ticket as it may be opened, then the person's salon
      if (m[2] === '/shop-plan' && method === 'GET') {
        if (support && t.assigneeId !== this.user.id) return fail(404, 'NOT_FOUND', 'Ticket not found.')
        // autoPayFailed (backend 7bc8a4e) and failedWith (823f1d6): always sent, false / null unless the test sets them
        return t.shopPlan ? ok(200, { autoPayFailed: false, failedWith: null, ...t.shopPlan }) : fail(404, 'SALON_NOT_FOUND', 'They work in no salon.')
      }
      if (m[2] === '/called' && method === 'POST') {
        if (support && t.assigneeId !== this.user.id) return fail(404, 'NOT_FOUND', 'Ticket not found.')
        if (!t.callbackAt || t.callbackDoneAt) return fail(409, 'WRONG_STATUS', "This isn't a call-back waiting.")
        t.callbackDoneAt = new Date().toISOString()
        t.events.push({ event: 'CALLED_BACK', actor: this.user.name, detail: null, at: t.callbackDoneAt })
        return ok(200, detail(t))
      }
      // TicketService.assign: super admins only, checked first
      if (m[2] === '/assign' && !isSuper) return superOnly()
      if (m[2] === '/assign' && body.assigneeId && this.away.has(body.assigneeId as string)) {
        return fail(400, 'AWAY', 'That person is away. Choose someone who is here.')
      }
      if (support && t.assigneeId !== this.user.id) {
        // Adding an email or acknowledging: TicketService answers 404, as for reading it
        return m[2] && m[2] !== '/from-email' && m[2] !== '/acknowledged' ? fail(409, 'NOT_YOURS', 'This ticket was given to someone else meanwhile.') : fail(404, 'NOT_FOUND', 'Ticket not found.')
      }
      const now = new Date().toISOString()
      if (!m[2]) {
        // Opened by whoever holds it (or a super admin opening an Unassigned one): nothing of theirs is unread any more
        // (TicketService.get, TicketStore.seenBySupport); someone else looking in leaves it for the holder
        if (t.messages.length > 0 && (t.assigneeId === this.user.id || (t.assigneeId === null && isSuper))) t.supportSeenSeq = Math.max(t.supportSeenSeq ?? 0, ...t.messages.map((x) => x.seq as number))
        return ok(200, older(detail(t)))
      }
      if (m[2] === '/messages' && method === 'GET') {
        // TicketService.olderMessages: the 100 before a seq, oldest first; `before` is required
        const before = url.searchParams.get('before')
        if (before === null || !/^\d+$/.test(before)) return fail(400, 'VALIDATION_FAILED', 'Some fields are not valid', { before: 'is required' })
        const all = withDeliveries(t).filter((x) => (x as Json as { seq: number }).seq < Number(before))
        return ok(200, { messages: all.slice(-TICKET_MESSAGES_PAGE), olderMessages: all.length > TICKET_MESSAGES_PAGE })
      }
      if (m[2].startsWith('/messages/') && method === 'POST') {
        // TicketService.moveMessage: version, then the message (404), theirs (400 NOT_THEIRS), not the first (FIRST_MESSAGE)
        if (Number(body.version) !== t.version) return fail(409, 'TICKET_CHANGED', 'This ticket changed meanwhile. Check it again, then choose.')
        const seq = Number(m[2].split('/')[2])
        const msg = t.messages.find((x) => x.seq === seq)
        if (!msg) return fail(404, 'NOT_FOUND', 'Message not found.')
        if (!theirs(msg)) return fail(400, 'NOT_THEIRS', 'Only a message from them (proven to be theirs) can be moved to a new ticket.')
        if (t.messages.find((x) => x.direction === 'IN') === msg) return fail(400, 'FIRST_MESSAGE', 'This is the message the ticket began with, so it stays. Move a later one.')
        const words = String(msg.body).replace(/\s+/g, ' ').trim()
        // andLater: this message and every later one of theirs go together
        const moving = body.andLater === true ? t.messages.filter((x) => (x.seq as number) >= seq && theirs(x)) : [msg]
        const made = this.addTicket({
          subject: words ? (words.length <= 100 ? words : `${words.slice(0, 99)}…`) : '(a file they sent)',
          source: t.source, requester: t.requester, requesterId: t.requesterId, requesterEmail: t.requesterEmail,
          assigneeId: t.assigneeId, createdAt: msg.at as string, lastMessageAt: msg.at as string, profile: t.profile,
          messages: moving, whatsapp: t.whatsapp,
          events: [{ event: 'CREATED', actor: this.user.name, detail: `Moved from ${t.number} by ${this.user.name}`, at: now }],
        })
        t.messages = t.messages.filter((x) => !moving.includes(x))
        t.lastMessageAt = t.messages.reduce((a, x) => ((x.at as string) > a ? (x.at as string) : a), t.createdAt)
        t.version += 1
        t.events.push({ event: 'MOVED_OUT', actor: this.user.name, detail: `Their message moved to ${made.number} by ${this.user.name}`, at: now })
        this.movedMessages.push({ from: t.number, to: made.number })
        return ok(200, detail(made))
      }
      if (m[2] === '/acknowledged') {
        // TicketService.acknowledged: once; again changes nothing
        if (t.notAcknowledged) {
          t.notAcknowledged = false
          t.version += 1
          t.events.push({ event: 'ACK_SENT_BY_HAND', actor: this.user.name, detail: `Acknowledgement sent by ${this.user.name}`, at: now })
        }
        return ok(200, detail(t))
      }
      if (m[2] === '/from-email') {
        // TicketService.addEmail: their message only from the address on the ticket, else support's internal note
        const errors: Json = {}
        const email = String(body.email ?? '').trim().toLowerCase()
        const at = email.indexOf('@')
        if (!(at > 0 && at === email.lastIndexOf('@') && email.indexOf('.', at + 2) > 0 && !email.endsWith('.'))) errors.email = 'type their email address, like name@gmail.com'
        const text = String(body.message ?? '').trim()
        if (text.length < 2 || text.length > 10_000) errors.message = 'write 2 to 10000 characters'
        const arrivedProblem = this.arrivedProblem(body.arrivedAt)
        if (arrivedProblem) errors.arrivedAt = arrivedProblem
        if (Object.keys(errors).length > 0) return fail(400, 'VALIDATION_FAILED', 'Some fields are not valid', errors)
        const theirs = (t.requesterEmail ?? '').toLowerCase() === email
        const arrived = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
          .format(new Date(String(body.arrivedAt))).replace(' at ', ', ')
        const kept = theirs ? text : `Email from ${email} (not the address on this ticket), arrived ${arrived}:\n\n${text}`
        if (t.messages.some((x) => (x.body === kept || x.body === `(Pasted by support from an email: sender not proven)\n\n${kept}`) && Date.now() - new Date(String(x.at)).getTime() < 10 * 60_000)) return ok(200, detail(t))
        const taken = this.ticketFiles.take(body.fileIds, this.user.id)
        if (!Array.isArray(taken)) return fail(taken.status, taken.code, taken.message)
        const seq = t.messages.length + 1
        if (theirs) {
          // TicketService.addEmail: pasted by support, so never proven (no author, not in their app)
          t.messages.push({ seq, direction: 'IN', author: t.requester, body: `(Pasted by support from an email: sender not proven)\n\n${kept}`, attachments: 0, senderVerified: false, at: now, files: taken })
          t.events.push({ event: 'EMAIL_ADDED', actor: this.user.name, detail: `Their email pasted by ${this.user.name}: sender not proven`, at: now })
          if (t.status === 'RESOLVED') t.events.push({ event: 'REOPENED', actor: null, detail: 'They wrote again', at: now })
          t.status = 'OPEN'
          t.lastMessageAt = now
        } else {
          t.messages.push({ seq, direction: 'NOTE', author: this.user.name, body: kept, attachments: 0, senderVerified: true, at: now, files: taken })
          t.events.push({ event: 'NOTE_ADDED', actor: this.user.name, detail: `An email from another address kept as a note by ${this.user.name}`, at: now })
        }
        t.version += 1
        return ok(200, detail(t))
      }
      if (m[2] === '/whatsapp/opt-out') {
        if (!t.whatsapp?.wa) return fail(400, 'NO_WHATSAPP', 'This ticket has no WhatsApp number.')
        t.whatsapp.optedOut = !!body.optOut
        if (body.optOut) for (const x of t.whatsapp.deliveries) if (['PENDING', 'HELD', 'FAILED'].includes(String(x.status))) x.status = 'CANCELLED'
        t.events.push({ event: body.optOut ? 'WHATSAPP_OPTED_OUT' : 'WHATSAPP_OPTED_IN', actor: this.user.name, detail: null, at: now })
        return ok(200, detail(t))
      }
      if (m[2] === '/whatsapp/forget') {
        // TicketService.forgetWhatsAppNumber: a number with no account; words, subject and files gone
        if (t.requesterId !== null || !t.whatsapp?.wa) return fail(400, 'NOT_A_GUEST', 'Only a WhatsApp number with no Clozest account is forgotten here. Someone with an account deletes it in the app.')
        t.whatsapp.wa = null
        t.requester = 'Deleted account'
        t.subject = '(removed at their request)'
        t.messages = t.messages.map((x) => ({ ...x, body: '(removed at their request)', files: [] }))
        t.events.push({ event: 'FORGOTTEN', actor: this.user.name, detail: null, at: now })
        return ok(200, detail(t))
      }
      if (m[2] === '/reply') {
        const text = String(body.body ?? '').trim()
        const withFiles = Array.isArray(body.fileIds) && body.fileIds.length > 0
        if ((!text && !withFiles) || text.length > 5000) return invalid({ body: 'write 1 to 5000 characters' })
        const via = replyVia(t)
        if (via === null && t.whatsapp?.wa && t.whatsapp.optedOut) return fail(409, 'WHATSAPP_OPTED_OUT', 'They asked not to get WhatsApp messages from us and have no Clozest app, so call them instead.')
        if (via === null && t.whatsapp?.wa) return fail(409, 'WHATSAPP_OFF', "They wrote on WhatsApp, which is switched off on the server, so this reply can't reach them.")
        if (via === null) return fail(409, 'REQUESTER_GONE', 'They deleted their account, so there is no address to send a reply to. Close the ticket instead.')
        if (withFiles && t.requesterId === null && via !== 'WHATSAPP') {
          return fail(400, 'FILES_NEED_APP', t.source === 'EMAIL_MANUAL'
            ? "They have no Clozest app and this reply doesn't go on WhatsApp, so files can't reach them from here. Attach them to your own email to them."
            : "They wrote by email and have no Clozest account, so files can't reach them. Describe it in words.")
        }
        if (detail(t).lastIncomingSeq > Number(body.seenSeq)) return fail(409, 'NEW_MESSAGE', 'They wrote again while you were typing. Read their new message, then send your reply.')
        if (t.assigneeId === null) {
          t.assigneeId = this.user.id
          t.events.push({ event: 'ASSIGNED', actor: this.user.name, detail: `Taken by ${this.user.name}`, at: now })
        }
        const taken = this.ticketFiles.take(body.fileIds, this.user.id)
        if (!Array.isArray(taken)) return fail(taken.status, taken.code, taken.message)
        const seq = t.messages.length + 1
        t.messages.push({ seq, direction: 'OUT', author: this.user.name, body: text, attachments: 0, senderVerified: true, at: now, files: taken })
        t.status = body.resolve ? 'RESOLVED' : 'WAITING'
        t.lastMessageAt = now
        if (via === 'WHATSAPP' && t.whatsapp) {
          // TicketService.queueWhatsAppReply: the words (or the first file's caption), then each file
          const open = new Date(t.whatsapp.lastIn).getTime() + 24 * 3600_000 > Date.now()
          const status = open ? 'PENDING' : 'HELD'
          const n = () => `d${t.whatsapp!.deliveries.length + 1}`
          // The words go as the first file's caption when they fit one (1,024 with the signature, about 60)
          if (taken.length === 0 || text.length + 60 > 1024) t.whatsapp.deliveries.push({ id: n(), kind: 'REPLY', fileId: null, status, error: null, sentAt: null, messageSeq: seq })
          for (const f of taken) t.whatsapp.deliveries.push({ id: n(), kind: 'FILE', fileId: f.id, status, error: null, sentAt: null, messageSeq: seq })
        } else if (via === 'EMAIL') t.emailsWaiting += 1
        // A reply never clears "Not acknowledged" by itself ("I've sent the acknowledgement" does)
        t.version += 1
        const byHand = via === 'BY_HAND' ? (body.resolve ? 'With a reply kept here, to send by hand (email or call)' : 'Kept here, to send by hand (email or call)') : null
        t.events.push({ event: body.resolve ? 'RESOLVED' : 'REPLIED', actor: this.user.name, detail: byHand ?? (body.resolve ? 'With a reply' : null), at: now })
        this.replies.push({ id: t.id, body: text, resolve: !!body.resolve })
        return ok(200, detail(t))
      }
      if (m[2]?.startsWith('/whatsapp/') && m[2].endsWith('/retry')) {
        // TicketService.retryWhatsApp: only a failed one of this ticket, still with a number
        const id = decodeURIComponent(m[2].split('/')[2])
        const d = t.whatsapp?.deliveries.find((x) => x.id === id)
        if (!d || !['FAILED', 'EXPIRED'].includes(String(d.status)) || !t.whatsapp?.wa) return fail(409, 'NOT_FAILED', "That WhatsApp message isn't waiting to be sent again. Check the ticket again.")
        d.status = 'PENDING'
        d.error = null
        t.events.push({ event: 'WHATSAPP_RETRIED', actor: this.user.name, detail: `Sent again by ${this.user.name}`, at: now })
        return ok(200, detail(t))
      }
      if (m[2] === '/reopen') {
        if (Number(body.version) !== t.version) return fail(409, 'TICKET_CHANGED', 'This ticket changed meanwhile. Check it again, then choose.')
        if (t.status === 'RESOLVED') {
          t.status = 'OPEN'
          t.version += 1
          // Support's own reopen doesn't restart Due by (TicketService.reopen): reopenedAt stays the person's
          t.events.push({ event: 'REOPENED', actor: this.user.name, detail: 'Opened again (nobody was emailed)', at: now })
        }
        return ok(200, detail(t))
      }
      if (m[2] === '/close') {
        // TicketService.close: changed meanwhile (opened again, given to someone): look again first
        if (body.version !== undefined && body.version !== null && Number(body.version) !== t.version) return fail(409, 'TICKET_CHANGED', 'This ticket changed meanwhile. Check it again, then choose.')
        if (detail(t).lastIncomingSeq > Number(body.seenSeq)) return fail(409, 'NEW_MESSAGE', 'They wrote again. Read their new message before closing the ticket.')
        if (t.status !== 'RESOLVED') {
          if (t.assigneeId === null) t.assigneeId = this.user.id
          t.status = 'RESOLVED'
          t.version += 1
          t.events.push({ event: 'RESOLVED', actor: this.user.name, detail: 'Closed without a reply', at: now })
        }
        return ok(200, detail(t))
      }
      const to = (body.assigneeId as string | null) ?? null
      const holder = to === null ? null : this.team.find((x) => x.userId === to)
      if (to !== null && !(holder && (holder.designation === 'SUPPORT' || holder.adminRole === 'SUPER_ADMIN'))) {
        return fail(400, 'NOT_SUPPORT', "That person isn't in support. Choose a support person.")
      }
      if (to !== null && to === t.requesterId) return fail(400, 'OWN_TICKET', "That's their own question: give it to someone else.")
      if (Number(body.version) !== t.version) return fail(409, 'TICKET_CHANGED', 'This ticket changed meanwhile. Check it again, then choose.')
      if (t.assigneeId !== to) {
        t.assigneeId = to
        t.version += 1
        t.events.push({ event: to === null ? 'UNASSIGNED' : 'REASSIGNED', actor: this.user.name, detail: null, at: now })
      }
      return ok(200, detail(t))
    }
    // The businesses are the field team's: a support person gets 404 (TeamRole.onTeam is false for them)
    if (support && (p === '/admin/dashboard' || p.startsWith('/admin/shops') || p.startsWith('/admin/assignments'))) {
      return fail(404, 'NOT_FOUND', 'Not found.')
    }

    if (p === '/admin/dashboard') {
      const counts = (type: string) => {
        const c: Json = { FIRST_VISIT: 0, RECHECK: 0, SENT_BACK: 0, LIVE: 0, SUSPENDED: 0, CLOSED: 0 }
        for (const s of this.shops) {
          const g = this.groupOf(s)
          if (s.type === type && g && this.sees(s)) c[g] = (c[g] as number) + 1
        }
        return c
      }
      return ok(200, { KIRANA: counts('KIRANA'), SALON: counts('SALON') })
    }

    if (p === '/admin/shops' && method === 'GET') {
      // Spring reads every value first: a type or group it doesn't know is 400 BAD_REQUEST with the allowed values
      // (handleTypeMismatch); then the controller wants both (VALIDATION_FAILED naming each missing one)
      const type = url.searchParams.get('type') || null
      const group = url.searchParams.get('group') || null
      const TYPES = ['KIRANA', 'SALON']
      const GROUPS = ['FIRST_VISIT', 'RECHECK', 'SENT_BACK', 'LIVE', 'SUSPENDED', 'CLOSED']
      if (type !== null && !TYPES.includes(type)) return fail(400, 'BAD_REQUEST', `'${type}' is not a valid value for 'type'`, { allowed: TYPES })
      if (group !== null && !GROUPS.includes(group)) return fail(400, 'BAD_REQUEST', `'${group}' is not a valid value for 'group'`, { allowed: GROUPS })
      // The next page: after the last shop's statusSince and id (ShopAdminController). Spring reads the values first:
      // one that isn't an instant or an id (this fake's ids stand in for the backend's UUIDs) is 400 BAD_REQUEST from
      // GlobalExceptionHandler.handleTypeMismatch; an empty one counts as not sent. Then half a cursor is
      // 400 VALIDATION_FAILED.
      const afterSince = url.searchParams.get('afterSince') || null
      const afterId = url.searchParams.get('afterId') || null
      const unreadable = (value: string, name: string) => fail(400, 'BAD_REQUEST', `'${value}' is not a valid value for '${name}'`)
      if (afterSince !== null && (!/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(afterSince) || Number.isNaN(Date.parse(afterSince)))) {
        return unreadable(afterSince, 'afterSince')
      }
      if (afterId !== null && !/^shop\d+$/.test(afterId)) return unreadable(afterId, 'afterId')
      const missing: Json = {}
      if (type === null) missing.type = 'is required'
      if (group === null) missing.group = 'is required'
      if (Object.keys(missing).length) return invalid(missing)
      if ((afterSince === null) !== (afterId === null)) return invalid({ afterId: 'send afterSince and afterId together' })
      // A field agent always gets their own; a super admin may narrow to one agent's or to the unassigned ones
      const assignedTo = url.searchParams.get('assignedTo') || null
      const unassigned = url.searchParams.get('unassigned') === 'true'
      if (assignedTo !== null && unassigned) return invalid({ unassigned: 'send assignedTo or unassigned, not both' })
      if (unassigned && group !== 'FIRST_VISIT' && group !== 'RECHECK') return invalid({ unassigned: 'only for FIRST_VISIT and RECHECK' })
      // ShopAdminService.requireSearchable: 1 or 2 characters (code points) that aren't a shop number are refused
      const typed = (url.searchParams.get('q') ?? '').trim()
      if (typed && [...typed].length < 3 && !/^#?\d+$/.test(typed)) return invalid({ q: 'type at least 3 letters' })
      if (afterId !== null && this.failShopPages > 0) {
        this.failShopPages -= 1
        return fail(500, 'INTERNAL_ERROR', 'Something went wrong on our side.')
      }
      const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
      // Shop number exactly ("1042" or "#1042"); owner phone in part (spaces, "+91", dashes ignored); name or owner name.
      const number = q.replace(/^#/, '')
      const digits = q.replace(/^\+91/, '').replace(/[\s-]/g, '')
      const list = this.shops
        .filter((s) => s.type === type && this.groupOf(s) === group && this.sees(s))
        .filter((s) => {
          if (!isSuper) return true
          const who = (s.assignedTo as Json | null)?.id ?? null
          return unassigned ? who === null : assignedTo === null || who === assignedTo
        })
        .filter((s) => {
          if (!q) return true
          if (/^\d+$/.test(number) && String(s.shopCode) === number) return true
          if (/^\d+$/.test(digits) && typeof s.ownerPhone === 'string' && s.ownerPhone.includes(digits)) return true
          return [s.name, s.ownerName].some((v) => typeof v === 'string' && v.toLowerCase().includes(q))
        })
        // Longest waiting first, ties by id; a page is everything after the cursor (keyset), 50 at most
        .map((s) => ({ s, since: Date.parse(this.extra.get(s.id as string)!.statusSince), id: s.id as string }))
        .sort((a, b) => a.since - b.since || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
        .filter((x) => afterId === null || x.since > Date.parse(afterSince!) || (x.since === Date.parse(afterSince!) && x.id > afterId))
        .slice(0, SHOPS_PAGE)
      return ok(200, list.map((x) => this.view(x.s)))
    }

    const timelinePath = p.match(/^\/admin\/shops\/([^/]+)\/timeline$/)
    if (timelinePath && method === 'GET') {
      // Spring reads the values first: a time that isn't an instant or a seq that isn't a number is 400 BAD_REQUEST
      // (handleTypeMismatch; an empty one counts as not sent); then one without the other is VALIDATION_FAILED naming
      // afterSeq; then 404 for a shop that doesn't exist
      const afterAt = url.searchParams.get('afterAt') || null
      const afterSeq = url.searchParams.get('afterSeq') || null
      const unreadable = (value: string, name: string) => fail(400, 'BAD_REQUEST', `'${value}' is not a valid value for '${name}'`)
      if (afterAt !== null && (!INSTANT.test(afterAt) || Number.isNaN(Date.parse(afterAt)))) return unreadable(afterAt, 'afterAt')
      if (afterSeq !== null && !/^-?\d+$/.test(afterSeq)) return unreadable(afterSeq, 'afterSeq')
      if ((afterAt === null) !== (afterSeq === null)) return invalid({ afterSeq: 'send afterAt and afterSeq together' })
      const shop = this.shops.find((s) => s.id === timelinePath[1])
      if (!shop || !this.sees(shop)) return fail(404, 'NOT_FOUND', 'No such shop.')
      if (afterAt !== null && this.failTimelinePages > 0) {
        this.failTimelinePages -= 1
        return fail(500, 'INTERNAL_ERROR', 'Something went wrong on our side.')
      }
      return ok(200, this.timelinePage(shop.id as string, afterAt === null ? null : { at: micros(afterAt), seq: Number(afterSeq) }))
    }

    const assignPath = p.match(/^\/admin\/shops\/([^/]+)\/assign$/)
    if (assignPath && method === 'POST') {
      // ShopAssignments.assign: super admins; the shop (404), waiting (409 WRONG_STATUS), a field agent (400), not
      // one who works in it (409 OWN_SHOP); the same agent again changes nothing
      if (!isSuper) return superOnly()
      const shop = this.shops.find((s) => s.id === assignPath[1])
      if (!shop) return fail(404, 'NOT_FOUND', 'No such shop.')
      if (!this.waits(shop)) return fail(409, 'WRONG_STATUS', `The shop is ${shop.status}.`, { status: shop.status })
      const agent = this.team.find((m) => m.userId === body?.adminId && m.adminRole === 'ADMIN')
      if (!agent) return fail(400, 'NOT_A_FIELD_AGENT', "That person isn't a field agent on the team.")
      if (this.agentWorksIn.has(`${agent.userId as string}:${shop.id as string}`)) {
        return fail(409, 'OWN_SHOP', 'That field agent works in this business, so they can\'t visit it. Choose someone else.')
      }
      shop.assignedTo = { id: agent.userId, name: agent.name }
      return ok(204)
    }
    if (p === '/admin/assignments/move' && method === 'POST') {
      if (!isSuper) return superOnly()
      if (body?.fromAdminId === body?.toAdminId) return invalid({ toAdminId: 'choose someone else' })
      const agent = this.team.find((m) => m.userId === body?.toAdminId && m.adminRole === 'ADMIN')
      if (!agent) return fail(400, 'NOT_A_FIELD_AGENT', "That person isn't a field agent on the team.")
      let moved = 0
      let stayed = 0
      for (const s of this.shops) {
        if (!this.waits(s) || (s.assignedTo as Json | null)?.id !== body.fromAdminId) continue
        if (this.agentWorksIn.has(`${agent.userId as string}:${s.id as string}`)) stayed++
        else {
          s.assignedTo = { id: agent.userId, name: agent.name }
          moved++
        }
      }
      return ok(200, { moved, stayed })
    }

    if (p === '/admin/shops/licence-ai-usage' && method === 'GET') {
      if (!isSuper) return superOnly()   // ShopAdminService.licenceAiUsage: 403 SUPER_ADMIN_ONLY for other admins
      return ok(200, this.licenceAi)
    }
    if (p === '/admin/shops/licences-to-follow-up' && method === 'GET') {
      // ShopAdminService.licencesToFollowUp: super admins; not accepted, or waiting over half an hour
      if (!isSuper) return superOnly()
      const halfHourAgo = Date.now() - 30 * 60_000
      return ok(200, this.shops
        // Only a kirana's since round 2026-12
        .filter((s) => s.type === 'KIRANA' && s.status !== 'CLOSED')
        .filter((s) => {
          const d = this.extra.get(s.id as string)!.registrationDoc
          return d !== null && (d.check === 'FAILED' || (d.check === 'PENDING' && d.since && Date.parse(d.since as string) <= halfHourAgo))
        })
        .map((s) => this.view(s)))
    }
    // Salon plans' refunds that aren't going through (SubscriptionAdmin, backend #117 D6): super admins only
    // backend 36352fb (V247): each row's paidElsewherePaise, remainingPaise and todo (SubscriptionAdmin.failingRefunds)
    if (p === '/admin/subscriptions/refunds/failing' && method === 'GET') {
      if (!isSuper) return superOnly()
      return ok(200, this.planRefundsFailing.slice(0, 200).map((r) => {
        if (this.olderBackend) return r
        const amount = r.amountPaise as number
        const paid = (r.paidElsewherePaise as number | null | undefined) ?? null
        const remaining = amount - (paid ?? 0)
        const todo = paid === null
          ? "Razorpay didn't take this refund. Check it in Razorpay's dashboard; if you pay it back another way, mark it paid back by hand."
          : `Part-paid: Razorpay already refunds ${mockRupees(paid)} of ${mockRupees(amount)}. Refund the remaining ${mockRupees(remaining)} in Razorpay's dashboard; it leaves this list by itself once Razorpay's refunds cover it.`
        return { paidElsewherePaise: paid, remainingPaise: remaining, todo, ...r }
      }))
    }
    if (p === '/admin/subscriptions/waiting' && method === 'GET') return isSuper ? ok(200, { failingRefunds: this.planRefundsFailing.length, cancelsStuck: this.cancelsStuck, byHand: this.byHandItems.length }) : superOnly()
    // SubscriptionAdmin.byHand / byHandDone / byHandResend (backend #155): super admins only
    if (p === '/admin/subscriptions/by-hand' && method === 'GET') return isSuper ? ok(200, this.byHandItems.slice(0, 200)) : superOnly()
    const byHand = p.match(/^\/admin\/subscriptions\/by-hand\/([^/]+)\/([^/]+)\/(done|resend)$/)
    if (byHand && method === 'POST') {
      if (!isSuper) return superOnly()
      const kind = decodeURIComponent(byHand[1])
      const refId = decodeURIComponent(byHand[2])
      const note = typeof body?.note === 'string' ? body.note.trim() : ''
      if (byHand[3] === 'done' && (note.length < 3 || note.length > 200)) return invalid({ note: '3 to 200 characters' })
      const item = this.byHandItems.find((x) => x.kind === kind && x.refId === refId)
      if (!item) return fail(404, 'NOT_WAITING', "This item isn't waiting for a person.")
      if (byHand[3] === 'resend') {
        if (kind !== 'PLAY_REPORT' && kind !== 'PLAY_REFUND_REPORT') return fail(409, 'NOT_RESENDABLE', 'Only Play reports are sent again; mark this one done when it is finished.')
        if (kind === 'PLAY_REPORT' && this.byHandPinNoState.has(refId)) return fail(409, 'PIN_HAS_NO_STATE', "The salon's PIN code has no known state: fix it first.")
      }
      this.byHandItems = this.byHandItems.filter((x) => x !== item)
      return ok(204)
    }
    const settled = p.match(/^\/admin\/subscriptions\/refunds\/([^/]+)\/settled$/)
    if (settled && method === 'POST') {
      if (!isSuper) return superOnly()
      const how = typeof body?.note === 'string' ? body.note.trim() : ''
      if (how.length < 3 || how.length > 200) return invalid({ note: '3 to 200 characters' })
      // backend 36352fb: a part refund made in Razorpay's dashboard: never by hand (it would pay twice); the rest goes there
      const row = this.planRefundsFailing.find((r) => r.paymentId === decodeURIComponent(settled[1]))
      const paid = (row?.paidElsewherePaise as number | null | undefined) ?? null
      if (row && paid !== null) {
        const due = row.amountPaise as number
        return fail(409, 'REFUND_AT_RAZORPAY',
          `Razorpay already has a refund of ${mockRupees(paid)} of this payment's ${mockRupees(due)} (processed): don't pay it back by hand. Refund the remaining ${mockRupees(due - paid)} in Razorpay's dashboard; it leaves this list by itself once Razorpay's refunds cover it.`,
          { refundId: 'rfnd_Part1', status: 'processed', paidElsewherePaise: paid, remainingPaise: due - paid })
      }
      const before = this.planRefundsFailing.length
      this.planRefundsFailing = this.planRefundsFailing.filter((r) => r.paymentId !== decodeURIComponent(settled[1]))
      if (this.planRefundsFailing.length === before) return fail(409, 'NOT_FAILING', "This refund isn't one still to make.")
      return ok(204)
    }
    // A salon's subscription (ShopAdminController): anyone who sees the salon reads it; a super admin ends a test salon's trial
    const subPath = p.match(/^\/admin\/shops\/([^/]+)\/subscription(\/end-trial|\/stop-autopay|\/check-payment)?$/)
    if (subPath) {
      const shop = this.shops.find((s) => s.id === subPath[1])
      if (!shop || !this.sees(shop)) return fail(404, 'NOT_FOUND', 'No such shop.')
      const view = () => {
        const s = this.subscriptions.get(shop.id as string)
        // Hidden whenever payments are set up: enforced is paymentsReady (SubscriptionService.view)
        const extra = this.subscriptionPlans.get(shop.id as string) ?? {}
        const prices: Record<string, number> = { START: 499, GROW: 999, PRO: 1999 }
        // backend ac92b3f: the free trial is Pro (PlanRules.inEffect); the AutoPay's plan, none recorded: Grow (Plan.DEFAULT)
        const base = (inEffect: string, autoPayPlan: string | null, from: string | null) => {
          const plans = {
            plan: inEffect, trialPlan: 'PRO', prices, autoPayPlan,
            scheduledPlan: autoPayPlan && from && autoPayPlan !== inEffect ? autoPayPlan : null, scheduledFrom: autoPayPlan && from && autoPayPlan !== inEffect ? from : null,
            inAppProducts: {}, change: null, changeBlocked: null, changesFrom: null, autoPayCard: null, dropped: null, upgradeBlocked: null, upgradesUntil: null,
            originalExternalTransactionId: null, whatsAppCaps: { START: 0, GROW: 150, PRO: 300 }, ...extra.plans,
          }
          return {
            // M3 (backend #124): until Razorpay confirms the cancel
            autoPayStopPending: this.stopPendingShops.has(shop.id as string),
            googlePlayStopPending: this.playStopPendingShops.has(shop.id as string),
            // SubscriptionService.priceFor: the salon's own plan (its AutoPay's), else Grow
            pricePerMonth: prices[(plans.autoPayPlan as string | null) ?? 'GROW'] ?? 999,
            enforced: this.subscriptionsEnforced, paymentsReady: this.subscriptionsEnforced, testMode: true, canPay: false,
            googlePlay: extra.googlePlay ?? false,
            plans,
          }
        }
        if (!s) {
          return { state: 'NONE', trialEndsAt: null, paidUntil: null, accessUntil: null, hiddenFrom: null, razorpayStatus: null, autoPayFailed: false, testSalon: false, ...base('START', null, null) }
        }
        const trial = Date.parse(s.trialEndsAt)
        const access = Math.max(trial, s.paidUntil ? Date.parse(s.paidUntil) : 0)
        // SubscriptionStore.bookableAfter: midnight (India time) ending the third day after access
        const ist = 5.5 * 3_600_000
        const hidden = (Math.floor((access + 3 * 86_400_000 + ist) / 86_400_000) + 1) * 86_400_000 - ist
        const now = Date.now()
        const setUp = s.status === 'AUTHENTICATED' || s.status === 'ACTIVE'
        const autoPay = setUp && now < access + 86_400_000
        const inTrial = !s.paidUntil || Date.parse(s.paidUntil) <= trial
        const state = autoPay ? 'AUTOPAY' : now < access ? (inTrial ? 'TRIAL' : 'PAID') : now < hidden ? 'GRACE' : 'HIDDEN'
        // PlanRules.trialInEffect: before its end, or after it while nothing was paid and AutoPay's first charge is on its way
        const trialNow = now < trial || (inTrial && autoPay)
        const autoPayPlan = setUp ? 'GROW' : null
        const inEffect = trialNow ? 'PRO' : now < access ? 'GROW' : autoPay ? (autoPayPlan ?? 'GROW') : 'START'
        return {
          state, trialEndsAt: s.trialEndsAt, paidUntil: s.paidUntil, accessUntil: new Date(access).toISOString(), hiddenFrom: new Date(hidden).toISOString(),
          razorpayStatus: s.status, autoPayFailed: s.status === 'PENDING' || s.status === 'HALTED' || (setUp && !autoPay),
          testSalon: this.testSalons.has(shop.id as string),
          ...base(inEffect, autoPayPlan, now < access ? new Date(access).toISOString() : null),
        }
      }
      if (!subPath[2] && method === 'GET') return ok(200, view())
      // SubscriptionAdmin (backend #117): super admins only, then the reason (3 to 300), then the subscription
      if (subPath[2] === '/stop-autopay' && method === 'POST') {
        if (!isSuper) return superOnly()
        const why = typeof body?.reason === 'string' ? body.reason.trim() : ''
        if (why.length < 3 || why.length > 300) return invalid({ reason: '3 to 300 characters' })
        const s = this.subscriptions.get(shop.id as string)
        if (!s) return fail(409, 'SUBSCRIPTION_NOT_STARTED', "This salon's subscription hasn't started yet.")
        const extra = this.subscriptionPlans.get(shop.id as string) ?? {}
        const running = s.status === 'AUTHENTICATED' || s.status === 'ACTIVE' || s.status === 'PENDING' || s.status === 'HALTED' || s.status === 'PAUSED'
        if (!running && !extra.googlePlay) return fail(409, 'NO_AUTOPAY', 'This salon has no AutoPay to stop.')
        // Razorpay's subscription (and a Google Play renewal) cancelled; paid time stays, and the row forgets it
        // (SubscriptionStore.forgetSubscription), but "Check payment again" still reads it
        if (s.status) this.stoppedAutoPays.add(shop.id as string)
        s.status = null
        this.subscriptionPlans.set(shop.id as string, { ...extra, googlePlay: false })
        this.extra.get(shop.id as string)?.timeline.unshift({ at: new Date().toISOString(), event: 'NOTE', byName: this.user.name, byAdmin: true, reason: null, note: `AutoPay stopped by a super admin: ${why}`, checklist: [] })
        // Divya's coming change: autoPayStopPending while Razorpay hasn't confirmed the cancel (left out before it)
        if (this.stopAutoPayPending) this.stopPendingShops.add(shop.id as string)
        if (this.stopGooglePlayPending && extra.googlePlay) this.playStopPendingShops.add(shop.id as string)
        return ok(200, view())
      }
      if (subPath[2] === '/check-payment' && method === 'POST') {
        if (!isSuper) return superOnly()
        const s = this.subscriptions.get(shop.id as string)
        if (!s) return fail(409, 'SUBSCRIPTION_NOT_STARTED', "This salon's subscription hasn't started yet.")
        if (!s.status && !this.stoppedAutoPays.has(shop.id as string)) return fail(409, 'NO_AUTOPAY', 'This salon has no Razorpay AutoPay to check.')
        const inv = this.razorpayInvoices.get(shop.id as string) ?? { paid: 0, missed: [] }
        const applied = inv.missed
        // Each applied once, exactly as its subscription.charged webhook would have been (paid time)
        for (const a of applied) if ((a.result === 'CREDITED' || a.result === 'UPDATED') && (!s.paidUntil || a.periodEnd > s.paidUntil)) s.paidUntil = a.periodEnd
        this.razorpayInvoices.set(shop.id as string, { paid: inv.paid, missed: [], unknown: inv.unknown })
        const found = applied.length === 0 ? 'nothing missed' : `${applied.length} applied (${applied.map((a) => `${a.paymentId}: ${a.result}`).join(', ')})`
        this.extra.get(shop.id as string)?.timeline.unshift({ at: new Date().toISOString(), event: 'NOTE', byName: this.user.name, byAdmin: true, reason: null, note: `Payment checked again with Razorpay by a super admin: ${inv.paid} paid invoices, ${found}`, checklist: [] })
        return ok(200, { paidInvoices: inv.paid, applied, subscription: view(), notAtRazorpay: inv.unknown ?? [] })
      }
      if (subPath[2] === '/end-trial' && method === 'POST') {
        if (!isSuper) return superOnly()
        const s = this.subscriptions.get(shop.id as string)
        // SubscriptionService.endTrialNow: the trial ends now; what was paid and AutoPay stay (an unapproved checkout goes)
        if (!s) return fail(409, 'SUBSCRIPTION_NOT_STARTED', "Your salon's free trial starts when our field team approves it. Nothing to pay until then.")
        if (!this.testSalons.has(shop.id as string)) {
          return fail(409, 'NOT_A_TEST_SALON', 'Only a test salon (its owner signed in with an OTP test number) can have its trial ended.')
        }
        s.trialEndsAt = new Date().toISOString()
        if (s.status === 'CREATED') s.status = null
        return ok(200, view())
      }
    }
    // The trade licence is checked automatically now: "recheck" sends it again, "remove" takes it off
    const docPath = p.match(/^\/admin\/shops\/([^/]+)\/registration-document\/(remove|recheck)$/)
    if (docPath && method === 'POST') {
      const shop = this.shops.find((s) => s.id === docPath[1])
      if (!shop || !this.sees(shop)) return fail(404, 'NOT_FOUND', 'No such shop.')
      if (this.memberOf.has(shop.id as string)) return fail(403, 'OWN_SHOP', "You can't decide on a shop you belong to. Ask another admin.")
      if (shop.status === 'CLOSED') return fail(409, 'WRONG_STATUS', `A shop that is CLOSED can't be changed. Someone may have decided already; reload.`, { status: 'CLOSED' })
      if (body.version !== shop.version) return fail(409, 'SHOP_CHANGED', 'The shop changed after you loaded it. Reload and check the new details first.')
      const x = this.extra.get(shop.id as string)!
      if (!x.registrationDoc) return fail(409, 'NO_DOCUMENT', 'This salon has no registration document.')
      if (docPath[2] === 'recheck') {
        if (x.registrationDoc.type !== 'TRADE_LICENCE') return fail(409, 'NOT_TRADE_LICENCE', 'Only a trade licence is checked.')
        x.registrationDoc = { ...x.registrationDoc, check: 'PENDING', reason: null, licenceNumber: null, validUntil: null, read: null, checkedAt: null, since: new Date().toISOString() }
      } else {
        const problem = textProblem(body.reason, 2, 200)
        if (problem) return invalid({ reason: problem })
        x.registrationDoc = null
      }
      shop.version = (shop.version as number) + 1
      return ok(200, this.view(shop))
    }
    // ---- The address: the owner's request declined, or set by the field team (ShopAdminService) ----
    const addressPath = p.match(/^\/admin\/shops\/([^/]+)\/(address|address-request\/decline)$/)
    if (addressPath && ((addressPath[2] === 'address' && method === 'PATCH') || (addressPath[2] !== 'address' && method === 'POST'))) {
      const shop = this.shops.find((s) => s.id === addressPath[1])
      if (!shop || !this.sees(shop)) return fail(404, 'NOT_FOUND', 'No such shop.')
      if (this.memberOf.has(shop.id as string)) return fail(403, 'OWN_SHOP', "You can't decide on a shop you belong to. Ask another admin.")
      // The request body (@Valid) first, then the status, then the version, as the backend
      if (typeof body.version !== 'number') return invalid({ version: 'is required' })
      const bad: Json = {}
      // The controller: the note if one is given, else the reason
      const declined = addressPath[2] !== 'address'
        ? readReasons(body.reasonCodes, typeof body.note === 'string' && body.note.trim() ? body.note : body.reason)
        : null
      if (declined && 'problem' in declined) {
        Object.assign(bad, declined.problem)
      } else if (!declined) {
        for (const [k, min, max] of [['addressLine', 5, 200], ['area', 2, 100], ['city', 2, 60]] as const) {
          const problem = textProblem(body[k], min, max)
          if (problem) bad[k] = problem
        }
        if (!/^[1-9]\d{5}$/.test(body.pincode ?? '')) bad.pincode = 'must be a 6-digit pincode'
        if (!(body.latitude >= 6 && body.latitude <= 37.6)) bad.latitude = 'must be between 6.0 and 37.6'
        if (!(body.longitude >= 68 && body.longitude <= 97.5)) bad.longitude = 'must be between 68.0 and 97.5'
      }
      if (Object.keys(bad).length) return invalid(bad)
      if (shop.status === 'CLOSED') return fail(409, 'WRONG_STATUS', `A shop that is CLOSED can't be changed. Someone may have decided already; reload.`, { status: 'CLOSED' })
      if (body.version !== shop.version) return fail(409, 'SHOP_CHANGED', 'The shop changed after you loaded it. Reload and check the new details first.')
      const x = this.extra.get(shop.id as string)!
      if (addressPath[2] !== 'address') {
        if (!x.addressRequest) return fail(409, 'NO_ADDRESS_REQUEST', 'No address change waits for this shop any more. Reload.')
        x.addressRequest = null
        const r = declined as Reasons
        x.timeline.unshift({ at: new Date().toISOString(), event: 'NOTE', byName: this.user.name, byAdmin: true, reason: null, note: r.words ? `Address change declined: ${r.words}` : 'Address change declined',  // ShopAdminService: only the typed words (the codes are kept beside it)
 checklist: [], reasonCodes: r.codes })
        shop.version = (shop.version as number) + 1
        return ok(200, this.view(shop))
      }
      // ShopService.moveByFieldTeam: the same place changes nothing (no version, no note, a waiting request stays)
      const same = cleanText(body.addressLine) === shop.addressLine && cleanText(body.area) === shop.area
        && cleanText(body.city) === shop.city && body.pincode === shop.pincode && body.latitude === shop.latitude && body.longitude === shop.longitude
      if (same) return ok(200, this.view(shop))
      const old = `${shop.addressLine as string}, ${shop.area as string}, ${shop.city as string} ${shop.pincode as string}`
      Object.assign(shop, { addressLine: cleanText(body.addressLine), area: cleanText(body.area), city: cleanText(body.city), pincode: body.pincode, latitude: body.latitude, longitude: body.longitude })
      x.addressRequest = null   // the owner's waiting request is answered by this
      x.timeline.unshift({ at: new Date().toISOString(), event: 'NOTE', byName: this.user.name, byAdmin: true, reason: null, note: `Address changed by the field team: ${old} → ${shop.addressLine as string}, ${shop.area as string}, ${shop.city as string} ${shop.pincode as string}`, checklist: [] })
      shop.version = (shop.version as number) + 1
      return ok(200, this.view(shop))
    }
    // A salon's level and brand (round 2026-12, api.md §5)
    if (p === '/admin/brands') {
      const key = (n: string) => n.replace(/\s+/g, '').toLowerCase()
      if (method === 'GET') {
        const q = (url.searchParams.get('q') ?? '').trim()
        if (q.length < 2) return invalid({ q: 'at least 2 letters' })
        return ok(200, this.brands.filter((b) => b.name.toLowerCase().includes(q.toLowerCase())).slice(0, 20))
      }
      // A new brand: super admins only (backend feat/round-2026-12, Nikhil M2)
      if (this.user.adminRole !== 'SUPER_ADMIN') return fail(403, 'SUPER_ADMIN_ONLY', 'Only a super admin can do this.')
      const name = cleanText(String(body?.name ?? ''))
      if (name.length < 2 || name.length > 60) return invalid({ name: '2 to 60 characters' })
      const had = this.brands.find((b) => key(b.name) === key(name))
      if (had) return fail(409, 'BRAND_EXISTS', 'That brand is here already.', { id: had.id })
      const made = { id: `brand-${this.brands.length + 1}`, name, branches: 0 }
      this.brands.push(made)
      return ok(201, made)
    }
    // ShopAdminService.noBrand: super admins only; a brand asked for is refused, a linked one taken off, with its level
    const noBrand = p.match(/^\/admin\/shops\/([^/]+)\/no-brand$/)
    if (noBrand && method === 'POST') {
      if (this.user.adminRole !== 'SUPER_ADMIN') return fail(403, 'SUPER_ADMIN_ONLY', 'Only a super admin can do this.')
      if (Object.keys(body ?? {}).some((k) => k !== 'version')) return fail(400, 'UNKNOWN_FIELD', 'A field is not known.')
      const shop = this.shops.find((s) => s.id === noBrand[1])
      if (!shop || !this.sees(shop)) return fail(404, 'NOT_FOUND', 'No such shop.')
      const x = this.extra.get(shop.id as string)!
      if (shop.status === 'CLOSED') return fail(409, 'WRONG_STATUS', 'The shop is CLOSED.', { status: 'CLOSED' })
      if (body.version !== shop.version) return fail(409, 'SHOP_CHANGED', 'The shop was changed. Reload and check again.')
      if (shop.type !== 'SALON') return fail(409, 'NOT_A_SALON', 'Only a salon has a level and a brand.')
      const branded = (l: unknown) => typeof l === 'string' && BRAND_LEVELS.includes(l)
      if (!branded(x.level.now) && !x.level.requested && !x.level.brandId && x.level.brandName === null && x.level.branchName === null) return ok(200, this.view(shop))
      const was = this.brands.find((b) => b.id === x.level.brandId)
      if (was) was.branches -= 1
      x.timeline.unshift({ at: new Date().toISOString(), event: 'NOTE', byName: this.user.name, byAdmin: true, reason: null, reasonCodes: [], note: x.level.requested ? 'Brand refused' : 'Brand taken off', checklist: [] })
      Object.assign(x.level, { now: branded(x.level.now) ? null : x.level.now, requested: null, brandName: null, branchName: null, brandId: null })
      shop.version = (shop.version as number) + 1
      return ok(200, this.view(shop))
    }
    const levelPath = p.match(/^\/admin\/shops\/([^/]+)\/(level|brand)$/)
    if (levelPath && method === 'PUT') {
      // A brand level, and linking or unlinking a branch: super admins only, checked before anything else (as the backend does)
      if ((levelPath[2] === 'brand' || BRAND_LEVELS.includes(body?.level)) && this.user.adminRole !== 'SUPER_ADMIN') {
        return fail(403, 'SUPER_ADMIN_ONLY', 'Only a super admin can do this.')
      }
      const shop = this.shops.find((s) => s.id === levelPath[1])
      if (!shop || !this.sees(shop)) return fail(404, 'NOT_FOUND', 'No such shop.')
      const x = this.extra.get(shop.id as string)!
      if (shop.status === 'CLOSED') return fail(409, 'WRONG_STATUS', 'The shop is CLOSED.', { status: 'CLOSED' })
      if (body.version !== shop.version) return fail(409, 'SHOP_CHANGED', 'The shop was changed. Reload and check again.')
      if (levelPath[2] === 'level') {
        if (!LEVELS.includes(body.level)) return invalid({ level: 'unknown' })
        if (BRAND_LEVELS.includes(body.level) && !x.level.brandId) return fail(409, 'BRAND_NOT_LINKED', 'Link the brand first.')
        x.timeline.unshift({ at: new Date().toISOString(), event: 'NOTE', byName: this.user.name, byAdmin: true, reason: null, reasonCodes: [], note: `Level set to ${String(body.level)}`, checklist: [] })
        Object.assign(x.level, { now: body.level, requested: null })
      } else {
        if (body.brandId === null && x.level.now && BRAND_LEVELS.includes(x.level.now)) return fail(409, 'BRAND_NEEDED', 'Its level needs a brand.')
        const was = this.brands.find((b) => b.id === x.level.brandId)
        const now = this.brands.find((b) => b.id === body.brandId)
        if (body.brandId !== null && !now) return fail(404, 'NOT_FOUND', 'Brand not found.')
        if (was) was.branches -= 1
        if (now) now.branches += 1
        x.level.brandId = body.brandId
      }
      shop.version = (shop.version as number) + 1
      return ok(200, this.view(shop))
    }
    const shopPath = p.match(/^\/admin\/shops\/([^/]+)(?:\/(approve|reject|suspend|reinstate|ask-to-fix|notes))?$/)
    if (shopPath) {
      const action = shopPath[2]
      // ShopAdminService: suspending and reinstating are for super admins (checked first), then a field agent sees
      // only their own (404 for any other, as if it didn't exist)
      if ((action === 'suspend' || action === 'reinstate') && method === 'POST' && !isSuper) return superOnly()
      const shop = this.shops.find((s) => s.id === shopPath[1])
      if (!shop || !this.sees(shop)) return fail(404, 'NOT_FOUND', 'No such shop.')
      const x = this.extra.get(shop.id as string)!
      if (!action && method === 'GET') {
        // The first 50, and where the next 50 start (null when there are no more)
        const first = this.timelinePage(shop.id as string, null)
        return ok(200, {
          shop: this.view(shop),
          salon: x.salon,
          changes: x.changes,
          pinMovedMetres: x.pinMovedMetres,
          previousOwnerPhotoUrl: x.previousOwnerPhotoUrl,
          previousShopPhotoUrl: x.previousShopPhotoUrl,
          // Signed again on each read, as the backend does (a new query each time)
          videoUrl: x.videoUrl ? `${x.videoUrl}?sig=${++this.videoSigs}` : null,
          registrationDoc: x.registrationDoc,
          ...(x.photos === null ? {} : {
            photos: x.photos.map((f) => ({ ...f, url: `${f.url}?sig=${this.videoSigs}` })), videoFromCamera: x.videoFromCamera ?? null,
            level: shop.type === 'SALON' ? { now: x.level.now, requested: x.level.requested, brandName: x.level.brandName, branchName: x.level.branchName, brand: this.brandOf(x) } : null,
          }),
          addressRequest: x.addressRequest ?? null,
          timeline: first.items,
          timelineNext: first.next,
        })
      }
      // ShopAdminService.requireNotOwnShop: an admin who works in the shop, before anything else
      if (action && method === 'POST' && this.memberOf.has(shop.id as string)) {
        return fail(403, 'OWN_SHOP', "You can't decide on a shop you belong to. Ask another admin.")
      }
      const note = typeof body?.note === 'string' ? cleanText(body.note) : ''
      if (action === 'notes' && method === 'POST') {
        const problem = textProblem(body.note, 2, 500)
        if (problem) return invalid({ note: problem })
        const entry = { at: new Date().toISOString(), event: 'NOTE', byName: this.user.name, byAdmin: true, reason: null, reasonCodes: [], note, checklist: [] }
        x.timeline.unshift(entry)
        return ok(201, entry)
      }
      if (action && method === 'POST') {
        // Order of checks, as the backend: status (409 WRONG_STATUS with the status now), then version (409
        // SHOP_CHANGED), then the text fields (400 VALIDATION_FAILED). A missing version is a malformed request (400).
        if (typeof body.version !== 'number') return invalid({ version: 'is required' })
        const needsReason = action === 'reject' || action === 'suspend' || action === 'ask-to-fix'
        // Approve: a shop waiting for a visit, also a live one waiting for its re-check (it stays APPROVED). Send back:
        // PENDING_VISIT only. Ask the owner to fix: a live one waiting for its re-check only
        const from: Record<string, Status[]> = {
          approve: ['PENDING_VISIT', 'APPROVED'],
          reject: ['PENDING_VISIT'],
          'ask-to-fix': ['APPROVED'],
          suspend: ['APPROVED', 'PENDING_VISIT'],
          reinstate: ['SUSPENDED'],
        }
        const forWaiting = action === 'approve' || action === 'ask-to-fix'
        if (!from[action].includes(shop.status as Status) || (forWaiting && !this.waits(shop))) {
          return fail(409, 'WRONG_STATUS', `The shop is ${shop.status}.`, { status: shop.status })
        }
        if (body.version !== shop.version) return fail(409, 'SHOP_CHANGED', 'The shop was changed. Reload and check again.')
        // Send back and Ask to fix: fixed reasons and an optional note; Suspend: a reason
        const withCodes = action === 'reject' || action === 'ask-to-fix'
        // Photos sent back one by one (round 2026-12): then the reasons for the whole business may be left out
        const back = withCodes && Array.isArray(body.photos) ? (body.photos as Array<{ photoId: string; reasons: string[] }>) : []
        for (const b of back) {
          const f = x.photos?.find((k) => k.id === b.photoId)
          if (!f) return invalid({ photos: "a photo isn't this salon's" })
          if (!Array.isArray(b.reasons) || b.reasons.length < 1 || b.reasons.length > 3) return invalid({ photos: '1 to 3 reasons a photo' })
          if (b.reasons.some((r) => !PHOTO_REASONS[f.kind].includes(r))) return invalid({ photos: "a reason doesn't fit the photo" })
        }
        if (action === 'approve' && shop.type === 'SALON' && x.photos) {
          if (x.photos.some((f) => f.state === 'SENT_BACK')) return fail(409, 'PHOTOS_NOT_CHECKED', 'A photo was sent back and not taken again yet.')
          if (x.photos.some((f) => f.kind === 'OWNER' && f.state !== 'OK') && body.sameOwner !== true) return fail(409, 'OWNER_NOT_CHECKED', 'Check the owner first.')
          if (x.level.requested && BRAND_LEVELS.includes(x.level.requested) && !x.level.brandId) return fail(409, 'BRAND_NOT_LINKED', 'Link the brand first.')
        }
        const noCodes = back.length > 0 && !(Array.isArray(body.reasonCodes) && body.reasonCodes.length)
        const read: ReturnType<typeof readReasons> | null = !withCodes ? null
          : noCodes ? (body.reason === undefined ? { codes: [], words: null } : readReasons(undefined, body.reason)) : readReasons(body.reasonCodes, body.reason)
        const details: Json = read && 'problem' in read ? { ...read.problem } : {}
        const reasonProblem = needsReason && !withCodes ? textProblem(body.reason, 2, 200) : null
        if (reasonProblem) details.reason = reasonProblem
        const reasons: Reasons = read && !('problem' in read)
          ? read
          : { codes: [], words: needsReason && typeof body.reason === 'string' ? cleanText(body.reason) : null }
        // A note is optional: empty means none; given, it follows the text rule (2–500).
        const noteProblem = note ? textProblem(body.note, 2, 500) : null
        if (noteProblem) details.note = noteProblem
        const known = ['NAME_BOARD_NOT_VISIBLE', 'OWNER_PHOTO_UNCLEAR', 'PIN_WRONG', 'ADDRESS_MISMATCH', 'GST_UDYAM_MISMATCH', 'SHOP_SHUT', 'OTHER']
        if (body.checklist !== undefined && (!Array.isArray(body.checklist) || body.checklist.some((c: unknown) => !known.includes(c as string)))) {
          details.checklist = 'has an unknown item'
        }
        if (Object.keys(details).length) return invalid(details)
        const to: Record<string, Status> = { approve: 'APPROVED', reject: 'DRAFT', suspend: 'SUSPENDED', reinstate: 'PENDING_VISIT', 'ask-to-fix': 'APPROVED' }
        const event: Record<string, string> = { approve: 'APPROVED', reject: 'SENT_BACK', suspend: 'SUSPENDED', reinstate: 'REINSTATED', 'ask-to-fix': 'FIX_ASKED' }
        shop.status = to[action]
        // Asked for a fix: still waiting, in the same place in the queue (FIX_ASKED doesn't move statusSince)
        if (action !== 'ask-to-fix') {
          x.rechecking = false
          x.statusSince = new Date().toISOString()
        }
        // The note (none with reasons ticked alone: null, as AdminShopResponse.statusReason) and the reasons
        shop.statusReason = reasons.words || null
        shop.statusReasonCodes = reasons.codes
        shop.version = (shop.version as number) + 1
        const ownerChecked = action === 'approve' && body.sameOwner === true ? true : null
        if (withCodes && back.length > 0) {
          for (const f of x.photos!) {
            const b = back.find((k) => k.photoId === f.id)
            // Those not marked are fine now, but for the owner's own (compared on approving) and one still to be taken again
            if (!b && (f.kind === 'OWNER' || f.state === 'SENT_BACK')) continue
            f.state = b ? 'SENT_BACK' : 'OK'
            f.reasons = b ? b.reasons : []
          }
          // For older apps: the general code of each
          const general = back.map((b) => {
            const f = x.photos!.find((k) => k.id === b.photoId)!
            return f.kind === 'OWNER' ? 'OWNER_PHOTO_UNCLEAR' : f.kind === 'INSIDE' ? 'INSIDE_PHOTOS' : b.reasons.includes('BOARD_NOT_VISIBLE') ? 'BOARD_NOT_VISIBLE' : 'SHOP_FRONT_PHOTO'
          })
          reasons.codes = [...new Set([...general, ...reasons.codes])]
          shop.statusReasonCodes = reasons.codes
        }
        if (action === 'approve') {
          x.photos?.forEach((f) => Object.assign(f, { state: 'OK', reasons: [] }))
          if (x.level.requested) Object.assign(x.level, { now: x.level.requested, requested: null })
          // The owner's waiting address change request is applied with it
          const r = x.addressRequest
          if (r) {
            Object.assign(shop, { addressLine: r.addressLine, area: r.area, city: r.city, pincode: r.pincode, latitude: r.latitude, longitude: r.longitude })
            x.addressRequest = null
          }
          x.approvedBefore = true
          x.changes = []
          x.pinMovedMetres = null
          x.previousOwnerPhotoUrl = null
          x.previousShopPhotoUrl = null
        }
        if (action === 'reinstate') x.approvedBefore = true
        x.timeline.unshift({
          at: new Date().toISOString(),
          event: event[action],
          byName: this.user.name,
          byAdmin: true,
          reason: reasons.words || null,
          reasonCodes: reasons.codes,
          note: note || null,
          checklist: needsReason && Array.isArray(body.checklist) ? body.checklist : [],
          ownerChecked,
        })
        return ok(200, this.view(shop))
      }
    }

    // ---------- support ----------
    // M11 (SalonSupportController.deleteWalkInNumber): bean validation first (VALIDATION_FAILED), then
    // SalonSupportService: support people and super admins (403 SUPPORT_ONLY, field agents too), the number as
    // SalonDayService.walkInPhone takes it (400 INVALID_PHONE), the shop (404 SHOP_NOT_FOUND). 200 {walkIns, birthday};
    // nothing there: 0 and false (so a second delete answers that too)
    // M11 lookup (SalonSupportController.lookUpWalkInNumber): VALIDATION_FAILED, then 403 SUPPORT_ONLY, 400
    // INVALID_PHONE, then the hour's count (429 TOO_MANY_REQUESTS with Retry-After past 30; 503 SERVICE_BUSY: `busy`).
    // 200: the salons holding the number (walk-in rows, a birthday or Pro loyalty: CustomerStore.salonsWithNumber,
    // backend #120), by lower(name) then id, at most 50; [] if none
    if (p === '/admin/salon/walk-in-numbers/lookup' && method === 'POST') {
      if (typeof body?.phone !== 'string' || !body.phone.trim()) return invalid({ phone: 'must not be blank' })
      if (body.phone.length > 20) return invalid({ phone: 'size must be between 0 and 20' })
      if (!isSuper && !support) return fail(403, 'SUPPORT_ONLY', 'Only support can do this.')
      let digits = String(body.phone).replace(/\D/g, '')
      if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2)
      else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1)
      if (!PHONE.test(digits)) return fail(400, 'INVALID_PHONE', 'Enter a 10-digit Indian mobile number')
      const made = (this.walkInLookups.get(this.user.id) ?? 0) + 1
      if (made > 30) {
        return ok(429, { code: 'TOO_MANY_REQUESTS', message: 'Too many number lookups in the last hour. Please try again a little later.', details: {} },
          { 'Retry-After': String(this.walkInLookupRetryAfter) })
      }
      this.walkInLookups.set(this.user.id, made)
      const held = [...this.walkInNumbers.entries()]
        .filter(([key, v]) => key.endsWith(`:${digits}`) && (v.walkIns > 0 || v.birthday || v.loyalty === true))
        .map(([key, v]) => {
          const shop = this.shops.find((x) => x.id === key.slice(0, key.lastIndexOf(':')))
          return shop ? { shopId: shop.id as string, shopCode: Number(shop.shopCode), salonName: shop.name as string, walkIns: v.walkIns, birthday: v.birthday, loyalty: v.loyalty ?? false } : null
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .sort((a, b) => a.salonName.toLowerCase().localeCompare(b.salonName.toLowerCase()) || a.shopId.localeCompare(b.shopId))
        .slice(0, 50)
      return ok(200, held)
    }
    if (p === '/admin/salon/walk-in-numbers/delete' && method === 'POST') {
      const errors: Json = {}
      // (the backend takes a UUID; this fake's shop ids are "shop1", so only its presence is checked)
      if (typeof body.shopId !== 'string' || !body.shopId) errors.shopId = 'must not be null'
      if (typeof body.phone !== 'string' || !body.phone.trim()) errors.phone = 'must not be blank'
      else if (body.phone.length > 20) errors.phone = 'size must be between 0 and 20'
      if (Object.keys(errors).length) return invalid(errors)
      if (!isSuper && !support) return fail(403, 'SUPPORT_ONLY', 'Only support can do this.')
      let digits = String(body.phone).replace(/\D/g, '')
      if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2)
      else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1)
      if (!PHONE.test(digits)) return fail(400, 'INVALID_PHONE', 'Enter a 10-digit Indian mobile number')
      if (!this.shops.some((s) => s.id === body.shopId)) return fail(404, 'SHOP_NOT_FOUND', 'No salon has this id.')
      const key = `${body.shopId}:${digits}`
      const had = this.walkInNumbers.get(key) ?? { walkIns: 0, birthday: false }
      this.walkInNumbers.delete(key)
      // SalonSupportService.NumberDeleted: the loyalty goes too, but the answer doesn't count it
      return ok(200, { walkIns: had.walkIns, birthday: had.birthday })
    }
    if (p.startsWith('/admin/salon/strikes') && !isSuper) return superOnly()
    if (p === '/admin/salon/strikes/lookup' && method === 'POST') {
      if (!PHONE.test(body.phone ?? '')) return fail(400, 'INVALID_PHONE', 'That is not a valid mobile number.')
      const c = this.customers.get(body.phone)
      if (!c) return fail(404, 'CUSTOMER_NOT_FOUND', 'No customer with this number.')
      return ok(200, c)
    }
    const strike = p.match(/^\/admin\/salon\/strikes\/([^/]+)\/remove$/)
    if (strike && method === 'POST') {
      const problem = textProblem(body.reason, 2, 200)
      if (problem) return invalid({ reason: problem })
      for (const c of this.customers.values()) {
        const before = c.strikes.length
        c.strikes = c.strikes.filter((s) => s.appointmentId !== strike[1])
        if (c.strikes.length < before) {
          if (c.strikes.length < 2) c.blockedUntil = null
          return ok(204)
        }
      }
      return fail(404, 'STRIKE_NOT_FOUND', 'This strike was already removed.')
    }

    // ---------- super admin only ----------
    if (p === '/admin/team' && method === 'GET') {
      if (!isSuper) return superOnly()
      return ok(200, [...this.team].sort((a, b) => Number(b.adminRole === 'SUPER_ADMIN') - Number(a.adminRole === 'SUPER_ADMIN')).map((m) => this.withPending(m)))
    }
    if (p === '/admin/team/coverage' && method === 'GET') {
      if (!isSuper) return superOnly()
      const by = new Map<string, Json[]>()
      for (const m of this.team) for (const pin of m.pincodes as string[]) by.set(pin, [...(by.get(pin) ?? []), { userId: m.userId, name: m.name, phone: m.phone }])
      return ok(200, [...by.keys()].sort().map((pincode) => ({ pincode, agents: by.get(pincode) })))
    }
    if (p === '/admin/team' && method === 'POST') {
      // AdminTeamService.add, in its order: the fields; a listed test number; a test email; another account's email;
      // already on the team; an account made in test mode
      if (!isSuper) return superOnly()
      const checked = this.checkMember(body)
      if (checked.error) return fail(checked.error.status, checked.error.code, checked.error.message, checked.error.details)
      const email = checked.member.email as string
      if (this.testPhones.some((t) => t.phone === checked.phone)) return fail(409, 'TEST_PHONE', 'That is a test number. Remove it from the test numbers first.')
      if (this.testEmails.some((t) => t.email === email)) return fail(409, 'TEST_EMAIL', 'That is a test email.')
      const existing = this.team.find((m) => m.phone === checked.phone)
      if (this.emailOfAnother(email, existing ? (existing.userId as string) : null)) {
        return fail(409, 'EMAIL_IN_USE', 'This email is already used by another account')
      }
      if (existing) return fail(409, 'ALREADY_ADMIN', 'That person is an admin already.')
      if (this.testAccounts.has(checked.phone)) return fail(409, 'TEST_PHONE', "That number's account was made in test mode.")
      const m = MockApi.teamMember({ userId: `u${++this.n}`, ...checked.member, emailVerified: false, since: new Date().toISOString() })
      this.team.push(m)
      this.pickUpUnassigned(m, m.pincodes as string[])
      return ok(201, this.withPending(m))
    }
    const member = p.match(/^\/admin\/team\/([^/]+)$/)
    if (member && method === 'PUT') {
      // AdminTeamService.edit, in its order: the fields; on the team (404); the version; a new phone (test number,
      // another account's); a new email (test email, another account's)
      if (!isSuper) return superOnly()
      const checked = this.checkMember(body)
      if (checked.error) return fail(checked.error.status, checked.error.code, checked.error.message, checked.error.details)
      const m = this.team.find((t) => t.userId === member[1])
      if (!m) return fail(404, 'NOT_FOUND', 'No such admin.')
      if (body.version !== m.version) return fail(409, 'MEMBER_CHANGED', 'Someone changed this member after you opened it. Reload and try again.')
      const newPhone = checked.phone !== m.phone
      if (newPhone && this.testPhones.some((t) => t.phone === checked.phone)) return fail(409, 'TEST_PHONE', 'That is a test number. Use another number.')
      if (newPhone && (this.otherPhones.has(checked.phone) || this.team.some((t) => t !== m && t.phone === checked.phone))) {
        return fail(409, 'PHONE_IN_USE', 'Another Clozest account already uses this phone number.')
      }
      const email = checked.member.email as string
      const newEmail = email !== String(m.email ?? '').toLowerCase()
      if (newEmail && this.testEmails.some((t) => t.email === email)) return fail(409, 'TEST_EMAIL', 'That is a test email.')
      if (newEmail && this.emailOfAnother(email, m.userId as string)) return fail(409, 'EMAIL_IN_USE', 'This email is already used by another account')
      const removed = (m.pincodes as string[]).filter((pin) => !(checked.member.pincodes as string[]).includes(pin))
      const added = (checked.member.pincodes as string[]).filter((pin) => !(m.pincodes as string[]).includes(pin))
      const wasAgent = m.adminRole === 'ADMIN'
      Object.assign(m, checked.member, { version: (m.version as number) + 1, emailVerified: newEmail ? false : m.emailVerified })
      // The pending businesses they no longer cover: to another agent covering the pincode, else Unassigned
      if (wasAgent && (m.adminRole !== 'ADMIN' || removed.length)) this.reassignFrom(m, m.adminRole === 'ADMIN' ? removed : null)
      if (m.adminRole === 'ADMIN') this.pickUpUnassigned(m, added)
      if (m.userId === this.user.id) {
        // The signed-in person: /admin/me answers the new role at once; a new phone or email ends every session
        this.user = { ...this.user, adminRole: m.adminRole as AdminRole, admin: true, phone: m.phone as string, email: m.email as string }
        if (newPhone || newEmail) {
          this.expireAccess()
          for (const k of this.refreshTokens.keys()) this.refreshTokens.set(k, 'rotated')
        }
      }
      return ok(200, this.withPending(m))
    }
    if (member && method === 'DELETE') {
      if (!isSuper) return superOnly()
      const m = this.team.find((t) => t.userId === member[1])
      if (!m) return fail(404, 'NOT_FOUND', 'No such admin.')
      if (m.userId === this.user.id) return fail(409, 'CANT_REMOVE_YOURSELF', "You can't remove yourself. Ask another super admin.")
      this.team = this.team.filter((t) => t !== m)
      m.adminRole = 'NONE'
      this.reassignFrom(m)
      return ok(204)
    }
    const releasesOf = p.match(/^\/admin\/app-releases\/([^/]+)$/)
    if (releasesOf && method === 'GET') {
      // As the backend: the app is looked up first, then the role
      const app = this.appReleases[releasesOf[1]]
      if (!app) return fail(404, 'NOT_FOUND', 'App not found')
      if (!isSuper) return superOnly()
      const before = Number(url.searchParams.get('before') ?? Number.MAX_SAFE_INTEGER)
      const rows = app.releases.filter((r) => (r.build as number) < before)
      return ok(200, { settings: app.settings, releases: rows.slice(0, 20), more: rows.length > 20 })
    }
    const releaseChange = p.match(/^\/admin\/app-releases\/([^/]+)\/(\d+)\/(pull-back|restore)$/)
    if (releaseChange && method === 'POST') {
      if (!this.appReleases[releaseChange[1]]) return fail(404, 'NOT_FOUND', 'App not found')
      if (!isSuper) return superOnly()
      const r = this.appReleases[releaseChange[1]].releases.find((x) => x.build === Number(releaseChange[2]))
      if (!r) return fail(404, 'NOT_FOUND', 'Release not found')
      const pull = releaseChange[3] === 'pull-back'
      if (pull && r.status !== 'LIVE') return fail(409, 'RELEASE_NOT_LIVE', "This build isn't live (any more).")
      if (!pull && r.status !== 'PULLED') return fail(409, 'RELEASE_NOT_PULLED', "This build isn't pulled back.")
      Object.assign(r, { status: pull ? 'PULLED' : 'LIVE', changedAt: new Date().toISOString(), changedByName: this.user.name })
      return ok(200, r)
    }
    const urgency = p.match(/^\/admin\/app-releases\/([^/]+)\/(\d+)\/(urgent|not-urgent)$/)
    if (urgency && method === 'POST') {
      // As AppReleases.markUrgent / notUrgent
      if (!this.appReleases[urgency[1]]) return fail(404, 'NOT_FOUND', 'App not found')
      if (!isSuper) return superOnly()
      const r = this.appReleases[urgency[1]].releases.find((x) => x.build === Number(urgency[2]))
      if (!r) return fail(404, 'NOT_FOUND', 'Release not found')
      if (urgency[3] === 'not-urgent') {
        Object.assign(r, { urgent: false, urgentNote: null, urgentAt: null, urgentByName: null })
        return ok(200, r)
      }
      const note = typeof body?.note === 'string' ? body.note.trim().replace(/\s+/g, ' ') : ''
      if (note.length < 3 || note.length > 120) return invalid({ note: 'not valid' })
      if (r.status !== 'LIVE') return fail(409, 'RELEASE_NOT_LIVE', "This build isn't live (any more).")
      if (r.urgent && r.urgentNote !== note) return fail(409, 'ALREADY_URGENT', `Someone marked this release urgent already: ${r.urgentNote}`)
      if (!r.urgent) Object.assign(r, { urgent: true, urgentNote: note, urgentAt: new Date().toISOString(), urgentByName: this.user.name })
      return ok(200, r)
    }
    const releaseSettings = p.match(/^\/admin\/app-releases\/([^/]+)\/settings$/)
    if (releaseSettings && method === 'PUT') {
      const app = this.appReleases[releaseSettings[1]]
      if (!app) return fail(404, 'NOT_FOUND', 'App not found')
      if (!isSuper) return superOnly()
      // As the backend's @Min(1) @Max(2_100_000_000) on each, naming the field that is wrong
      const n = (v: unknown) => v === null || (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 2_100_000_000)
      const wrong: Json = {}
      if (!n(body.minVersionCode)) wrong.minVersionCode = 'must be between 1 and 2100000000'
      if (!n(body.storeVersionCode)) wrong.storeVersionCode = 'must be between 1 and 2100000000'
      if (Object.keys(wrong).length) return invalid(wrong)
      if (body.minVersionCode !== null && (body.storeVersionCode === null || body.minVersionCode > body.storeVersionCode)) {
        return fail(400, 'MIN_ABOVE_STORE', "The oldest allowed version can't be newer than the version on the Play Store.")
      }
      if (body.version !== app.settings.version) return fail(409, 'SETTINGS_CHANGED', 'Someone else changed these settings. Look again.')
      app.settings = {
        minVersionCode: body.minVersionCode, storeVersionCode: body.storeVersionCode, version: (app.settings.version as number) + 1,
        changedAt: new Date().toISOString(), changedByName: this.user.name,
      }
      return ok(200, app.settings)
    }
    // ---------- leads (field agents and super admins; 404 for support) ----------
    if (p.startsWith('/admin/leads')) {
      if (support) return fail(404, 'NOT_FOUND', 'Not found.')
      const L = this.leads
      const name = (id: string | null | undefined) => (id ? ((this.team.find((m) => m.userId === id)?.name as string | undefined) ?? (id === this.user.id ? this.user.name : null)) : null)
      const person = (id: string | null | undefined) => (id ? { id, name: name(id) } : null)
      // A city or district as LeadService.place: kind CITY gets all areas of its districts (its own first)
      type Place = { kind: 'CITY' | 'DISTRICT'; district: string; state: string; districts: string[]; areas: { pincode: string; places: string; district: string }[] }
      const districtPlace = (d: (typeof L.districts)[number]): Place => ({ kind: 'DISTRICT', district: d.district, state: d.state, districts: [d.district], areas: d.areas.map((a) => ({ ...a, district: d.district })) })
      const cityPlace = (c: (typeof L.cities)[number]): Place => ({
        kind: 'CITY', district: c.name, state: c.state, districts: c.districts,
        areas: c.districts.flatMap((n) => L.districts.find((d) => d.district === n && d.state === c.state)?.areas.map((a) => ({ ...a, district: n })) ?? []),
      })
      const placeOf = (pin: string): Place | undefined => {
        const d = L.districts.find((x) => x.areas.some((a) => a.pincode === pin))
        if (!d) return undefined
        const c = L.cities.find((x) => x.state === d.state && x.districts.includes(d.district))
        return c ? cityPlace(c) : districtPlace(d)
      }
      const hitOf = (pl: Place, matched: string | null, pincode: string | null): Json => ({
        kind: pl.kind, district: pl.district, state: pl.state, pincodes: pl.areas.length, districts: pl.districts, matched, pincode,
      })
      const kind = url.searchParams.get('kind') || 'DISTRICT'
      const wanted = url.searchParams.get('district')
      const wantedState = url.searchParams.get('state')
      const district: Place | undefined =
        kind === 'CITY'
          ? L.cities.filter((c) => c.name === wanted && c.state === wantedState).map(cityPlace)[0]
          : L.districts.filter((d) => d.district === wanted && d.state === wantedState).map(districtPlace)[0]
      const placesOf = (pin: string) => L.districts.flatMap((d) => d.areas).find((a) => a.pincode === pin)?.places
      const leadView = (l: Json) => ({
        status: l.status, note: l.note, assignedTo: person(l.assignedTo as string | null), followUpOn: l.followUpOn ?? null,
        whatsappOk: l.whatsappOk, whatsappOkAt: l.whatsappOkAt ?? null, whatsappOkBy: person(l.whatsappOkBy as string | null),
        signedUpAt: l.signedUpAt ?? null, creditedTo: person(l.creditedTo as string | null), version: l.version,
        updatedAt: l.updatedAt ?? null, updatedBy: person(l.updatedBy as string | null),
        forgottenAt: l.forgottenAt ?? null, forgottenReason: l.forgottenReason ?? null,
      })
      const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)
      if (p === '/admin/leads/districts' && method === 'GET') {
        const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
        if (q.length > 60) return invalid({ q: 'not valid' })
        if (q.length < 2) return ok(200, [])
        // As PincodeDirectory.search: cities (name or another name), districts, then areas (pincode or post office)
        const digits = /^\d+$/.test(q)
        const ranked: { rank: number; hit: Json }[] = []
        // Without cities=true (an admin website from before cities): districts only
        const withCities = url.searchParams.get('cities') === 'true'
        if (!digits && withCities) {
          for (const c of L.cities) {
            const other = c.otherNames.find((n) => n.toLowerCase().startsWith(q) || n.toLowerCase().includes(` ${q}`))
            const word = (n: string) => (n.toLowerCase().startsWith(q) ? 0 : n.toLowerCase().includes(` ${q}`) ? 1 : -1)
            const otherRank = other ? word(other) : -1
            const rank = word(c.name) >= 0 ? word(c.name) : otherRank
            if (rank >= 0) ranked.push({ rank, hit: hitOf(cityPlace(c), word(c.name) >= 0 ? null : other!, null) })
          }
        }
        if (!digits) {
          for (const d of L.districts) {
            const n = d.district.toLowerCase()
            const rank = n.startsWith(q) ? 0 : n.includes(` ${q}`) ? 1 : d.state.toLowerCase().startsWith(q) ? 2 : -1
            if (rank >= 0) ranked.push({ rank, hit: hitOf(districtPlace(d), null, null) })
          }
        }
        for (const a of L.districts.flatMap((d) => d.areas).sort((x, y) => x.pincode.localeCompare(y.pincode))) {
          // A post office whose name has a word starting with it ("alwal" isn't Palwal)
          const names = a.places.toLowerCase()
          if (!(digits ? a.pincode.startsWith(q) : names.startsWith(q) || names.includes(` ${q}`))) continue
          const where = withCities ? placeOf(a.pincode)! : districtPlace(L.districts.find((d) => d.areas.some((x) => x.pincode === a.pincode))!)
          const two = a.places.split(', ').slice(0, 2).join(', ')
          const matched = digits ? `${a.pincode} · ${two}` : `${a.places.split(', ').find((x) => x.toLowerCase().includes(q)) ?? a.places} (${a.pincode})`
          // Areas in a city first, then elsewhere
          ranked.push({ rank: where.kind === 'CITY' ? 3 : 4, hit: hitOf(where, matched, a.pincode) })
        }
        // As the backend: rank, then bigger places first (area hits count as size 0), then the place's name
        const size = (x: { rank: number; hit: Json }) => (x.hit.pincode ? 0 : (x.hit.pincodes as number))
        return ok(
          200,
          ranked
            .sort((x, y) => x.rank - y.rank || size(y) - size(x) || (x.hit.district as string).localeCompare(y.hit.district as string) || String(x.hit.pincode ?? '').localeCompare(String(y.hit.pincode ?? '')))
            .slice(0, 15)
            .map((x) => x.hit),
        )
      }
      if (p === '/admin/leads/places' && method === 'GET') {
        // As LeadService.places: a name our list lacks, looked up on Mapbox (one map search)
        const q = (url.searchParams.get('q') ?? '').trim()
        if (q.length < 3 || q.length > 60 || !/\p{L}/u.test(q)) return invalid({ q: 'not valid' })
        if (L.scanError) return ok(L.scanError.status, { code: L.scanError.code, message: L.scanError.message, details: {} })
        L.usage.used += 1
        const seen = new Set<string>()
        const out: Json[] = []
        for (const m of L.onMapPlaces[q.toLowerCase()] ?? []) {
          const where = placeOf(m.pincode)
          if (where && !seen.has(m.pincode)) {
            seen.add(m.pincode)
            out.push(hitOf(where, `${m.name} (${m.pincode})`, m.pincode))
          }
        }
        return ok(200, out)
      }
      if (p === '/admin/leads/areas' && method === 'GET') {
        if (!['CITY', 'DISTRICT'].includes(kind)) return invalid({ kind: 'not valid' })
        if (!district) return fail(404, 'DISTRICT_NOT_FOUND', "That city or district isn't in the list.")
        return ok(200, {
          kind: district.kind, district: district.district, state: district.state, districts: district.districts,
          areas: district.areas.map((a) => {
            const saved = [...L.saved.values()].filter((l) => l.pincode === a.pincode)
            return {
              ...a, mine: !isSuper && L.mine.includes(a.pincode), onMap: true,
              contacted: saved.filter((l) => l.status !== 'NEW' && l.status !== 'NO_ANSWER').length, interested: saved.filter((l) => l.status === 'INTERESTED').length,
              signedUp: saved.filter((l) => l.signedUpAt).length, onClozest: L.onClozest[a.pincode] ?? 0,
            }
          }),
        })
      }
      const scanPath = p.match(/^\/admin\/leads\/scan\/(.+)$/)
      if (scanPath && method === 'POST') {
        const pin = decodeURIComponent(scanPath[1])
        if (!placesOf(pin)) return fail(404, 'AREA_NOT_FOUND', "That pincode isn't in the list.")
        const e = L.scanErrorFor.get(pin) ?? L.scanError
        if (e) return ok(e.status, { code: e.code, message: e.message, details: {} }, e.retryAfter ? { 'Retry-After': String(e.retryAfter) } : {})
        L.usage.used += L.requestsPerScan
        const found = (L.found[pin] ?? []).map((x): Json => {
          const saved = L.saved.get(x.mapboxId as string)
          const clozest = x.clozest as Json | null
          return { ...x, lead: saved ? leadView(saved) : null, clozest: clozest ? { ...clozest, shopId: isSuper ? clozest.shopId : null } : null }
        })
        // LeadStore.contactedIn: forgotten leads (no name or point any more) aren't listed off the map
        const extra = [...L.saved.values()]
          .filter((l) => l.pincode === pin && l.status !== 'NEW' && !l.forgottenAt && !found.some((x) => x.mapboxId === l.mapboxId))
          .map((l) => ({
            mapboxId: l.mapboxId, name: l.name ?? '', address: null, latitude: l.latitude ?? 0, longitude: l.longitude ?? 0, pincode: pin, onMapbox: false,
            kind: 'LADIES_PARLOUR', chain: false, score: 60, priority: 'MEDIUM', phone: l.phone ?? null, website: null, hours: null, lead: leadView(l), clozest: null,
          }))
        return ok(200, {
          pincode: pin, places: placesOf(pin), district: L.districts.find((d) => d.areas.some((a) => a.pincode === pin))!.district, state: 'Telangana',
          shops: [...found, ...extra], clozestOnly: (L.clozestOnly[pin] ?? []).map((s) => ({ ...s, shopId: isSuper ? s.shopId : null })),
          requests: L.requestsPerScan, partial: L.partial.has(pin), capReached: false, usage: { ...L.usage },
          asOf: new Date(Date.now() - 30_000).toISOString(),
        })
      }
      // As LeadService.changes: which areas changed after their `since` (a saved lead's updatedAt, or L.changedAt)
      if (p === '/admin/leads/changes' && method === 'POST') {
        const areas = (body as Json | null)?.areas as Json[] | undefined
        if (!Array.isArray(areas) || areas.length > 300) return invalid({ areas: 'not valid' })
        if (areas.some((a) => !a || typeof a.pincode !== 'string' || !(a.pincode as string).trim() || (a.pincode as string).length > 6 || typeof a.since !== 'string' || Number.isNaN(Date.parse(a.since as string)))) {
          return invalid({ areas: 'not valid' })
        }
        const asOf = new Date(Date.now() - 30_000).toISOString()
        // A pincode no longer in the list is skipped, as the backend does
        const known = areas.filter((a) => placesOf(a.pincode as string))
        if (!known.length) return ok(200, { asOf, areas: [] })
        if (L.checkError) return ok(L.checkError.status, { code: L.checkError.code, message: L.checkError.message, details: {} })
        const changed = known.flatMap((a) => {
          const pin = a.pincode as string
          const times = [L.changedAt[pin], ...[...L.saved.values()].filter((l) => l.pincode === pin).map((l) => l.updatedAt as string)]
            .filter((t): t is string => !!t && Date.parse(t) > Date.parse(a.since as string))
          return times.length ? [{ pincode: pin, changedAt: times.sort().at(-1)! }] : []
        })
        return ok(200, { asOf, areas: changed })
      }
      // As LeadService.refresh (the fake doesn't match names or phones: tests put the salon on the business in L.found;
      // the real rules for what may be sent are checked): each business sent with its lead and Clozest salon now, contacted leads
      // not sent, and the salons no business matched
      const refreshPath = p.match(/^\/admin\/leads\/refresh\/(.+)$/)
      if (refreshPath && method === 'POST') {
        const pin = decodeURIComponent(refreshPath[1])
        if (!placesOf(pin)) return fail(404, 'AREA_NOT_FOUND', "That pincode isn't in the list.")
        // The backend takes up to 1 MB on this path (64 KB elsewhere)
        if (JSON.stringify(body ?? null).length > 1024 * 1024) return fail(413, 'REQUEST_TOO_LARGE', 'This request is too large')
        const sent = (body as Json | null)?.shops as Json[] | undefined
        const inIndia = (lat: unknown, lng: unknown) => typeof lat === 'number' && typeof lng === 'number' && lat >= 6 && lat <= 37.6 && lng >= 68 && lng <= 97.5
        const badShop = (x: Json | null) =>
          !x || typeof x.mapboxId !== 'string' || !x.mapboxId.trim() || x.mapboxId.length > 200 || (typeof x.name === 'string' && x.name.length > 300) ||
          (x.latitude == null) !== (x.longitude == null) || (x.latitude != null && !inIndia(x.latitude, x.longitude))
        if (!Array.isArray(sent) || sent.length > 3000 || sent.some(badShop)) return invalid({ shops: 'not valid' })
        if (L.refreshError) return ok(L.refreshError.status, { code: L.refreshError.code, message: L.refreshError.message, details: {} })
        const ids = sent.map((x) => x.mapboxId as string)
        const shops = ids.map((id) => {
          const l = L.saved.get(id)
          const c = (L.found[pin] ?? []).find((x) => x.mapboxId === id)?.clozest as Json | null | undefined
          return { mapboxId: id, lead: l ? leadView(l) : null, clozest: c ? { ...c, shopId: isSuper ? c.shopId : null } : null }
        })
        const saved = [...L.saved.values()]
          .filter((l) => l.pincode === pin && l.status !== 'NEW' && !l.forgottenAt && !ids.includes(l.mapboxId as string))
          .map((l) => ({
            mapboxId: l.mapboxId, name: l.name ?? '', address: null, latitude: l.latitude ?? 0, longitude: l.longitude ?? 0, pincode: pin, onMapbox: false,
            kind: 'LADIES_PARLOUR', chain: false, score: 60, priority: 'MEDIUM', phone: l.phone ?? null, website: null, hours: null, lead: leadView(l), clozest: null,
          }))
        return ok(200, {
          pincode: pin, shops, saved, clozestOnly: (L.clozestOnly[pin] ?? []).map((x) => ({ ...x, shopId: isSuper ? x.shopId : null })),
          asOf: new Date(Date.now() - 30_000).toISOString(),
        })
      }
      if (p === '/admin/leads/usage' && method === 'GET') return ok(200, { ...L.usage })
      if (p === '/admin/leads/due' && method === 'GET') {
        const everyone = url.searchParams.get('everyone') === 'true'
        if (everyone && !isSuper) return superOnly()
        const due = [...L.saved.values()]
          .filter((l) => l.followUpOn && (l.followUpOn as string) <= today && !l.signedUpAt && (everyone || l.assignedTo === this.user.id))
          .sort((a, b) => (a.followUpOn as string).localeCompare(b.followUpOn as string))
          .map((l) => ({
            mapboxId: l.mapboxId, name: l.name ?? null, phone: l.phone ?? null, latitude: l.latitude ?? null, longitude: l.longitude ?? null, pincode: l.pincode,
            places: placesOf(l.pincode as string) ?? l.pincode, status: l.status, followUpOn: l.followUpOn, note: l.note, assignedTo: person(l.assignedTo as string | null),
            whatsappOk: l.whatsappOk, version: l.version, updatedAt: l.updatedAt,
          }))
          .sort((a, b) => (a.followUpOn as string).localeCompare(b.followUpOn as string) || (a.mapboxId as string).localeCompare(b.mapboxId as string))
        // 200 a page: the next after the last one's followUpOn and mapboxId
        const afterDate = url.searchParams.get('afterDate')
        const afterId = url.searchParams.get('afterId')
        const rest = afterDate === null ? due : due.filter((d) => (d.followUpOn as string) > afterDate || ((d.followUpOn as string) === afterDate && (d.mapboxId as string) > afterId!))
        return ok(200, rest.slice(0, 200))
      }
      if (p === '/admin/leads/mine' && method === 'GET') {
        const everyone = url.searchParams.get('everyone') === 'true'
        if (everyone && !isSuper) return superOnly()
        const mine = [...L.saved.values()]
          .filter((l) => l.status !== 'NEW' && !l.signedUpAt && !l.forgottenAt && (everyone || l.assignedTo === this.user.id))
          .sort((a, b) => (b.updatedAt as string).localeCompare(a.updatedAt as string))
          .map((l) => ({
            mapboxId: l.mapboxId, name: l.name ?? null, phone: l.phone ?? null, latitude: l.latitude ?? null, longitude: l.longitude ?? null, pincode: l.pincode,
            places: placesOf(l.pincode as string) ?? l.pincode, status: l.status, followUpOn: l.followUpOn ?? null, note: l.note, assignedTo: person(l.assignedTo as string | null),
            whatsappOk: l.whatsappOk, version: l.version, updatedAt: l.updatedAt,
          }))
          .sort((a, b) => (b.updatedAt as string).localeCompare(a.updatedAt as string) || (a.mapboxId as string).localeCompare(b.mapboxId as string))
        // 300 a page: the next after the last one's updatedAt and mapboxId
        const afterAt = url.searchParams.get('afterUpdatedAt')
        const afterId = url.searchParams.get('afterId')
        const rest = afterAt === null ? mine : mine.filter((d) => (d.updatedAt as string) < afterAt || ((d.updatedAt as string) === afterAt && (d.mapboxId as string) > afterId!))
        return ok(200, rest.slice(0, 300))
      }
      if (p === '/admin/leads/funnel' && method === 'GET') {
        if (!isSuper) return superOnly()
        if (!['CITY', 'DISTRICT'].includes(kind)) return invalid({ kind: 'not valid' })
        if (!district) return fail(404, 'DISTRICT_NOT_FOUND', "That city or district isn't in the list.")
        const pins = new Set(district.areas.map((a) => a.pincode))
        const rows = [...L.saved.values()].filter((l) => pins.has(l.pincode as string))
        const areas = [...new Set(rows.map((l) => l.pincode as string))].sort().map((pin) => {
          const r = rows.filter((l) => l.pincode === pin)
          return { pincode: pin, places: placesOf(pin), touched: r.length, contacted: r.filter((l) => l.status !== 'NEW' && l.status !== 'NO_ANSWER').length, interested: r.filter((l) => l.status === 'INTERESTED').length, notInterested: r.filter((l) => l.status === 'NOT_INTERESTED').length, signedUp: r.filter((l) => l.signedUpAt).length }
        })
        const ids = [...new Set(rows.map((l) => l.assignedTo as string | null).filter((x): x is string => !!x))]
        const people = ids.map((id) => {
          const r = rows.filter((l) => l.assignedTo === id)
          return { person: person(id), assigned: r.length, contacted: r.filter((l) => l.status !== 'NEW' && l.status !== 'NO_ANSWER').length, interested: r.filter((l) => l.status === 'INTERESTED').length, signedUp: rows.filter((l) => l.creditedTo === id && l.signedUpAt).length }
        })
        return ok(200, { kind: district.kind, district: district.district, state: district.state, areas, people })
      }
      const historyPath = p.match(/^\/admin\/leads\/(.+)\/history$/)
      if (historyPath && method === 'GET') {
        // 50 a page, newest first, from page 0
        const page = Number(url.searchParams.get('page') ?? 0)
        return ok(200, (L.history.get(decodeURIComponent(historyPath[1])) ?? []).slice(page * 50, page * 50 + 50))
      }
      // As LeadService.forget: the business asked us to forget its details (DPDP)
      const forgetPath = p.match(/^\/admin\/leads\/([^/]+)\/forget$/)
      if (forgetPath && method === 'POST') {
        const id = decodeURIComponent(forgetPath[1])
        const b = (body ?? {}) as Json
        const before = L.saved.get(id)
        if (before ? b.version !== before.version : b.version != null) {
          return fail(409, 'LEAD_CHANGED', 'Someone else changed this lead just now. Check it and save again.', before ? { lead: leadView(before) } : {})
        }
        if (before?.forgottenReason === 'ASKED') return fail(409, 'LEAD_FORGOTTEN', "This business asked us to forget its details. Don't contact it.")
        const now = new Date().toISOString()
        if (!before && !placesOf(((b.pincode as string | null) ?? '').trim())) return invalid({ pincode: 'not valid' })
        const after: Json = before
          ? {
              ...before, name: null, phone: null, latitude: null, longitude: null, note: '', followUpOn: null, assignedTo: null,
              whatsappOk: false, whatsappOkAt: null, whatsappOkBy: null, version: (before.version as number) + 1, updatedAt: now,
              updatedBy: this.user.id, forgottenAt: now, forgottenReason: 'ASKED',
            }
          : {
              mapboxId: id, pincode: (b.pincode as string).trim(), status: 'NEW', note: '', assignedTo: null, followUpOn: null,
              name: null, phone: null, latitude: null, longitude: null, contactedAt: null, whatsappOk: false, whatsappOkAt: null,
              whatsappOkBy: null, signedUpAt: null, creditedTo: null, version: 0, updatedAt: now, updatedBy: this.user.id,
              forgottenAt: now, forgottenReason: 'ASKED',
            }
        L.saved.set(id, after)
        // Its history keeps what happened, without notes or numbers
        const events = (L.history.get(id) ?? []).map((e) =>
          e.field === 'NOTE' || e.field === 'PHONE' ? { ...e, oldValue: null, newValue: null } : e,
        )
        events.unshift({ at: now, by: person(this.user.id), field: 'FORGOTTEN', oldValue: null, newValue: 'ASKED' })
        L.history.set(id, events)
        return ok(200, leadView(after))
      }
      const leadPath = p.match(/^\/admin\/leads\/([^/]+)$/)
      if (leadPath && method === 'PUT') {
        // As LeadService.save, check by check in the same order
        const id = decodeURIComponent(leadPath[1])
        const b = body as Json
        const status = (b.status as string | null) ?? 'NEW'
        if (!['NEW', 'NO_ANSWER', 'CALLED', 'VISITED', 'INTERESTED', 'NOT_INTERESTED'].includes(status)) return invalid({ status: 'not valid' })
        const note = ((b.note as string | null) ?? '').trim()
        if (note.length > 500) return invalid({ note: 'not valid' })
        if (!placesOf(b.pincode as string)) return invalid({ pincode: 'not valid' })
        const tried = status !== 'NEW'
        const bizName = ((b.name as string | null) ?? '').trim() || null
        if (tried && (!bizName || bizName.length > 150)) return invalid({ name: 'not valid' })
        const phone = (b.phone as string | null) || null
        if (phone && !/^[6-9]\d{9}$/.test(phone)) return invalid({ phone: 'not valid' })
        const lat = (b.latitude as number | null) ?? null
        const lng = (b.longitude as number | null) ?? null
        if ((lat === null) !== (lng === null) || (lat !== null && (lat < 6 || lat > 37.6 || lng! < 68 || lng! > 97.5))) return invalid({ latitude: 'not valid' })
        const spoken = ['CALLED', 'VISITED', 'INTERESTED', 'NOT_INTERESTED'].includes(status)
        const wantsOk = !!b.whatsappOk
        if (wantsOk && (!spoken || !phone)) return invalid({ whatsappOk: 'not valid' })
        const before = L.saved.get(id)
        if (before ? b.version !== before.version : b.version != null) {
          return fail(409, 'LEAD_CHANGED', 'Someone else changed this lead just now. Check it and save again.', before ? { lead: leadView(before) } : {})
        }
        if (before?.forgottenReason === 'ASKED') return fail(409, 'LEAD_FORGOTTEN', "This business asked us to forget its details. Don't contact it.")
        const f = (b.followUpOn as string | null) ?? null
        if (f && f !== (before?.followUpOn ?? null) && (f < today || f > `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`)) return invalid({ followUpOn: 'not valid' })
        const current = (before?.assignedTo as string | null) ?? null
        const assignee = (b.assignedTo as string | null) ?? null
        const onTeam = (uid: string) => uid === this.user.id || this.team.some((m) => m.userId === uid && (m.adminRole === 'SUPER_ADMIN' || m.designation === 'FIELD_AGENT'))
        if (assignee && assignee !== current && !onTeam(assignee)) return invalid({ assignedTo: 'not valid' })
        if (before && before.status !== 'NEW' && !tried) return invalid({ status: 'not valid' })
        if (before?.signedUpAt && before.status !== status) return fail(409, 'LEAD_SIGNED_UP', 'This business has signed up on Clozest: its status stays as it was.')
        if (!isSuper && assignee !== current) {
          const free = current === null || !onTeam(current)
          if (!(free && assignee === this.user.id) && !(current === this.user.id && assignee === null)) {
            return fail(403, 'ASSIGNED_TO_SOMEONE_ELSE', 'Only a super admin can give this lead to someone else.')
          }
        }
        const now = new Date().toISOString()
        // A new (or no) phone ends the old consent, as the backend
        const consent = wantsOk && !(before?.whatsappOk && before.phone !== phone)
        const keep = !!before?.whatsappOk && consent
        const after: Json = {
          mapboxId: id, pincode: b.pincode, status, note, assignedTo: assignee, followUpOn: f,
          name: tried ? bizName : null, phone: tried ? phone : null, latitude: tried ? lat : null, longitude: tried ? lng : null,
          contactedAt: tried ? (before?.contactedAt ?? now) : null,
          whatsappOk: consent, whatsappOkAt: consent ? (keep ? before!.whatsappOkAt : now) : null, whatsappOkBy: consent ? (keep ? before!.whatsappOkBy : this.user.id) : null,
          signedUpAt: before?.signedUpAt ?? null, creditedTo: before?.creditedTo ?? null,
          version: before ? (before.version as number) : 0, updatedAt: now, updatedBy: this.user.id,
          forgottenAt: null, forgottenReason: null,
        }
        const fields = ['status', 'note', 'assignedTo', 'followUpOn', 'name', 'phone', 'latitude', 'longitude', 'whatsappOk', 'whatsappOkAt', 'forgottenReason']
        // The same work saved again: the lead as it is, no new version or history
        if (before && fields.every((k) => (before[k] ?? null) === (after[k] ?? null))) return ok(200, leadView(before))
        if (before) after.version = (before.version as number) + 1
        L.saved.set(id, after)
        const events = L.history.get(id) ?? []
        const ev = (field: string, oldValue: unknown, newValue: unknown) => events.unshift({ at: now, by: person(this.user.id), field, oldValue: oldValue ?? null, newValue: newValue ?? null })
        if (!before || before.status !== after.status) ev('STATUS', before?.status, after.status)
        if ((before?.note ?? '') !== note) ev('NOTE', before?.note, note)
        if ((before?.assignedTo ?? null) !== assignee) ev('ASSIGNED', name(current), name(assignee))
        if ((before?.followUpOn ?? null) !== f) ev('FOLLOW_UP', before?.followUpOn, f)
        if (!!before?.whatsappOk !== consent) ev('WHATSAPP', String(!!before?.whatsappOk), String(consent))
        if (before?.phone && before.phone !== after.phone) ev('PHONE', before.phone, after.phone)
        L.history.set(id, events)
        return ok(200, leadView(after))
      }
      return fail(404, 'NOT_FOUND', 'Not found.')
    }
    // ---------- analytics (super admins only: 403 SUPER_ADMIN_ONLY for the rest of the team) ----------
    if (p.startsWith('/admin/analytics/')) {
      if (!isSuper) return superOnly()
      const a = this.analytics
      const day = /^\d{4}-\d{2}-\d{2}$/
      const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)
      const range = () => {
        const to = url.searchParams.get('to') ?? today
        const from = url.searchParams.get('from') ?? new Date(Date.parse(to) - 29 * 86_400_000).toISOString().slice(0, 10)
        // As LocalDate.parse: a day that doesn't exist (2026-02-30) is refused; `to` from 2020 on, not after tomorrow
        const real = (d: string) => day.test(d) && !Number.isNaN(Date.parse(d)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d
        if (!real(from)) return { error: invalid({ from: 'not valid' }) }
        if (!real(to) || to < '2020-01-01' || to > new Date(Date.parse(today) + 86_400_000).toISOString().slice(0, 10)) return { error: invalid({ to: 'not valid' }) }
        if (from > to || Date.parse(to) - Date.parse(from) > 365 * 86_400_000) return { error: invalid({ from: 'not valid' }) }
        return { from, to }
      }
      const pin = url.searchParams.get('pincode')
      if (pin !== null && !/^[1-9]\d{5}$/.test(pin)) return invalid({ pincode: 'not valid' })
      if (p === '/admin/analytics/money' && method === 'GET') {
        const months = Number(url.searchParams.get('months') ?? 12)
        if (!Number.isInteger(months) || months < 1 || months > 36) return invalid({ months: 'not valid' })
        // As the backend: every month of the last `months`, oldest first, a month without payments all zeros
        const zero = (source: string | null) => ({ source, payments: 0, salons: 0, grossPaise: 0, refundsPaise: 0, refundCount: 0, razorpayFeePaise: 0, googleFeeEstimatePaise: 0, netPaise: 0 })
        const list: Json[] = []
        for (let i = months - 1; i >= 0; i--) {
          const [y, m] = today.slice(0, 7).split('-').map(Number)
          const month = new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7)
          list.push(a.months.find((x) => x.month === month) ?? { month, total: zero(null), bySource: [] })
        }
        return ok(200, { months: list, recurring: a.recurring, fees: a.fees })
      }
      const csv = p.match(/^\/admin\/analytics\/money\/(.+)\.csv$/)
      if (csv && method === 'GET') {
        if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(csv[1])) return invalid({ month: 'not valid' })
        return route.fulfill({ status: 200, headers: { ...this.cors(), 'Content-Type': 'text/csv; charset=UTF-8' }, body: a.csv })
      }
      if (p === '/admin/analytics/settings' && method === 'GET') return ok(200, a.fees)
      if (p === '/admin/analytics/settings' && method === 'PUT') {
        const bps = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 3000
        const wrong: Json = {}
        if (!bps(body.playFeeBps)) wrong.playFeeBps = 'must be between 0 and 3000'
        if (!bps(body.userChoiceFeeBps)) wrong.userChoiceFeeBps = 'must be between 0 and 3000'
        if (Object.keys(wrong).length) return invalid(wrong)
        if (body.version !== a.fees.version) return fail(409, 'SETTINGS_CHANGED', 'Someone else changed these rates. Look again.')
        a.fees = { playFeeBps: body.playFeeBps, userChoiceFeeBps: body.userChoiceFeeBps, version: a.fees.version + 1, changedAt: new Date().toISOString(), changedByName: this.user.name }
        return ok(200, a.fees)
      }
      if (p === '/admin/analytics/subscriptions' && method === 'GET') return ok(200, a.subscriptions)
      // AnalyticsService.subscriptionGroup: 50 a page from page 0, with more; GRACE and HIDDEN from groups (a test's own)
      if (p === '/admin/analytics/subscriptions/salons' && method === 'GET') {
        const group = url.searchParams.get('group') ?? ''
        const page = Number(url.searchParams.get('page') ?? 0)
        const all = (group === 'TRIALS_ENDING' ? a.subscriptions.trialsEnding : group === 'PROBLEMS' ? a.subscriptions.problems
          : group === 'GRACE' || group === 'HIDDEN' ? (a.subscriptionGroups[group] ?? []) : []) as unknown[]
        if (!['TRIALS_ENDING', 'PROBLEMS', 'GRACE', 'HIDDEN'].includes(group)) return fail(400, 'VALIDATION_FAILED', 'Some fields are not valid', { group: 'not valid' })
        return ok(200, { group, salons: all.slice(page * 50, page * 50 + 50), more: all.length > page * 50 + 50 })
      }
      if (p === '/admin/analytics/people' && method === 'GET') {
        const r = range()
        if ('error' in r) return r.error
        return ok(200, { ...a.people, from: r.from, to: r.to })
      }
      if (p === '/admin/analytics/bookings' && method === 'GET') {
        const r = range()
        if ('error' in r) return r.error
        if (pin) {
          const one = a.byPincode[pin] ?? { created: [], visits: [] }
          return ok(200, { from: r.from, to: r.to, pincode: pin, created: one.created, visits: one.visits, visitsByStatus: [], busiestHours: [], topAreas: [] })
        }
        return ok(200, { ...a.bookings, from: r.from, to: r.to, pincode: null })
      }
      if (p === '/admin/analytics/salons' && method === 'GET') {
        const sort = url.searchParams.get('sort') ?? 'quiet'
        if (sort !== 'quiet' && sort !== 'bookings') return invalid({ sort: 'not valid' })
        const page = Number(url.searchParams.get('page') ?? 0)
        const rows = a.salons
          .filter((x) => !pin || x.pincode === pin)
          .sort((x, y) => (sort === 'quiet' ? String(x.lastActiveDay ?? '').localeCompare(String(y.lastActiveDay ?? '')) : (y.bookings30d as number) - (x.bookings30d as number)))
        return ok(200, { salons: rows.slice(page * 50, page * 50 + 50), more: rows.length > page * 50 + 50, quietSalons: a.quietSalons })
      }
      if (p === '/admin/analytics/app-versions' && method === 'GET') return ok(200, { today, days: a.versions })
      return fail(404, 'NOT_FOUND', 'Not found')
    }
    if (p === '/admin/test-mode') {
      if (!isSuper) return superOnly()
      if (method === 'GET') return ok(200, this.testState())
      if (method === 'PUT') {
        if (!Number.isInteger(body.hours) || body.hours < 1 || body.hours > 8) return invalid({ hours: 'must be 1 to 8' })
        this.testMode = { on: true, until: new Date(Date.now() + body.hours * 3600_000).toISOString(), turnedOnByName: this.user.name }
        return ok(200, this.testState())
      }
      if (method === 'DELETE') {
        this.testMode = { on: false, until: null, turnedOnByName: null }
        return ok(200, this.testState())
      }
    }
    if (p === '/admin/test-mode/phones' && method === 'POST') {
      if (!isSuper) return superOnly()
      const details: Json = {}
      if (!PHONE.test(body.phone ?? '')) return fail(400, 'INVALID_PHONE', 'That is not a valid mobile number.')
      const labelProblem = textProblem(body.label, 2, 60)
      if (labelProblem) details.label = labelProblem
      if (Object.keys(details).length) return invalid(details)
      if (this.team.some((m) => m.phone === body.phone)) return fail(409, 'ADMIN_PHONE', "An admin's number can't be a test number.")
      if (this.realAccounts.has(body.phone)) return fail(409, 'REAL_ACCOUNT', 'This number already has a real account.')
      if (this.testPhones.some((t) => t.phone === body.phone)) return fail(409, 'ALREADY_TEST_PHONE', 'Already a test number.')
      this.testPhones.push({ phone: body.phone, label: cleanText(body.label), addedAt: new Date().toISOString(), hasAccount: false })
      return ok(201, this.testState())
    }
    if (p === '/admin/test-mode/emails' && method === 'POST') {
      if (!isSuper) return superOnly()
      const email = String(body.email ?? '').trim().toLowerCase()
      if (!/^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(email)) {
        return fail(400, 'INVALID_EMAIL', 'Enter a valid email address')
      }
      const labelProblem = textProblem(body.label, 2, 60)
      if (labelProblem) return invalid({ label: labelProblem })
      if (this.realEmails.has(email) || email === String(this.user.email ?? '').toLowerCase()) {
        return fail(409, 'REAL_ACCOUNT_EMAIL', 'That email belongs to a real account. Use an email nobody has verified on Clozest.')
      }
      if (this.testEmails.some((t) => t.email === email)) return fail(409, 'ALREADY_TEST_EMAIL', 'That email is a test email already.')
      this.testEmails.push({ email, label: cleanText(body.label), addedAt: new Date().toISOString(), inUse: false })
      return ok(201, this.testState())
    }
    const testEmail = p.match(/^\/admin\/test-mode\/emails\/([^/]+)$/)
    if (testEmail && method === 'DELETE') {
      if (!isSuper) return superOnly()
      this.testEmails = this.testEmails.filter((t) => t.email !== decodeURIComponent(testEmail[1]).toLowerCase())
      return ok(200, this.testState())
    }
    const testPhone = p.match(/^\/admin\/test-mode\/phones\/([^/]+)$/)
    if (testPhone && method === 'DELETE') {
      if (!isSuper) return superOnly()
      this.testPhones = this.testPhones.filter((t) => t.phone !== decodeURIComponent(testPhone[1]))
      return ok(200, this.testState())
    }

    // ---------- kirana (KiranaAdminController) ----------
    // CatalogueAdminService, CatalogueService and ScanService: super admins (403 SUPER_ADMIN_ONLY). OnlineService:
    // super admins, or the field team (field agents and super admins; never support people) for open orders and UPI
    // IDs to re-check (403 NOT_ALLOWED). Request bodies are validated (@Valid) before the service checks the role.
    if (p.startsWith('/admin/kirana/')) {
      const k = this.kirana
      const supportPerson = this.user.adminRole === 'ADMIN' && this.user.designation === 'SUPPORT'
      // UserDirectoryService.teamRole: an ADMIN is on the field team only as a FIELD_AGENT (no designation: NONE)
      const onTeam = isSuper || (this.user.adminRole === 'ADMIN' && !supportPerson && (this.user.designation ?? 'FIELD_AGENT') === 'FIELD_AGENT')
      // OnlineService.onlyAssignedTo: a field agent sees open orders and UPI IDs only of the shops assigned to them
      const mineIfAgent = (row: Json) => isSuper || row.assignee === this.user.id
      const superAdminOnly = () => fail(403, 'SUPER_ADMIN_ONLY', 'Only a super admin can do this.')
      const notAllowed = () => fail(403, 'NOT_ALLOWED', "You can't do this.")
      const nowIso = () => new Date().toISOString()
      const todayIst = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)
      // A "Show more" (a request with a cursor) that fails, while failPages lasts (the rows shown must stay)
      // Reading a list again that fails (500), while failReads lasts: the rows shown must stay, and it is said
      if (method === 'GET' && k.failReads > 0 && p !== '/admin/kirana/waiting') {
        k.failReads -= 1
        return fail(500, 'INTERNAL_ERROR', 'Something went wrong. Please try again.')
      }
      const failPage = () => {
        if (url.searchParams.get('cursor') && k.failPages > 0) {
          k.failPages -= 1
          return fail(500, 'INTERNAL_ERROR', 'Something went wrong. Please try again.')
        }
        return null
      }

      if (p === '/admin/kirana/catalogue/reviews' && method === 'GET') {
        if (!isSuper) return superAdminOnly()
        // Open ones, oldest first, at most REVIEWS_MAX (no paging)
        const open = k.reviews.filter((r) => r.status === 'OPEN').sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
        return ok(200, open.slice(0, KIRANA_LIST_MAX).map(({ status: _status, ...r }) => r))
      }
      const review = p.match(/^\/admin\/kirana\/catalogue\/reviews\/([^/]+)$/)
      if (review && method === 'POST') {
        if (!body?.itemId) return invalid({ itemId: 'Choose an item' })
        if (!isSuper) return superAdminOnly()
        const r = k.reviews.find((x) => x.id === review[1])
        if (!r) return fail(404, 'REVIEW_NOT_FOUND', 'No such review.')
        if (r.status !== 'OPEN') return fail(409, 'REVIEW_DONE', 'Someone decided this already.')
        const known = k.catalogue.some((i) => i.id === body.itemId) || [r.item, r.other].some((i) => (i as Json | null)?.id === body.itemId)
        if (!known) return invalid({ itemId: 'Choose an item of the catalogue' })
        r.status = 'DONE'
        k.decisions.push({ reviewId: r.id, itemId: body.itemId })
        return ok(204)
      }
      if (p === '/admin/kirana/catalogue/import' && method === 'POST') {
        if (!isSuper) return superAdminOnly()
        const file = multipartFile(req.postDataBuffer(), req.headers()['content-type'] ?? '')
        if (!file || file.length === 0) return invalid({ file: 'The file is empty' })
        if (file.length > KIRANA_IMPORT_MAX_BYTES) return fail(413, 'FILE_TOO_LARGE', 'At most 2 MB at a time: split the file.')
        k.imports.push(file.toString('utf8'))
        return this.kiranaImport(file.toString('utf8'), ok, invalid)
      }
      if (p === '/admin/kirana/gs1' && method === 'GET') {
        if (!isSuper) return superAdminOnly()
        const status = url.searchParams.get('status') ?? 'REFUSED'
        if (!['WAITING', 'FOUND', 'NOT_FOUND', 'REFUSED'].includes(status)) return invalid({ status: 'WAITING, FOUND, NOT_FOUND or REFUSED' })
        const failed = failPage()
        if (failed) return failed
        const rows = k.gs1
          .filter((g) => g.status === status)
          .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)) || String(b.id).localeCompare(String(a.id)))
        const after = decodeCursor(url.searchParams.get('cursor'))
        const rest = after ? rows.filter((g) => String(g.updatedAt) < after[0] || (g.updatedAt === after[0] && String(g.id) < after[1])) : rows
        const page = rest.slice(0, KIRANA_PAGE)
        const last = page[page.length - 1]
        const counts: Json = {}
        for (const g of k.gs1) counts[g.status as string] = ((counts[g.status as string] as number | undefined) ?? 0) + 1
        return ok(200, { counts, switchedOn: k.gs1On, items: page, next: rest.length > KIRANA_PAGE ? encodeCursor(String(last.updatedAt), String(last.id)) : null })
      }
      if (p === '/admin/kirana/scans/stats' && method === 'GET') {
        if (!isSuper) return superAdminOnly()
        const asked = Number(url.searchParams.get('days') ?? 30)
        if (!Number.isInteger(asked)) return invalid({ days: 'not valid' })
        const d = Math.max(1, Math.min(90, asked))
        const from = new Date(Date.parse(todayIst) - (d - 1) * 86_400_000).toISOString().slice(0, 10)
        return ok(200, k.scans.filter((s) => String(s.day) >= from).sort((a, b) => String(b.day).localeCompare(String(a.day))))
      }
      if (p === '/admin/kirana/catalogue' && method === 'GET') {
        if (!isSuper) return superAdminOnly()
        const failed = failPage()
        if (failed) return failed
        const q = (url.searchParams.get('q') ?? '').trim().toLowerCase().slice(0, 100)
        // By lower(name) COLLATE "C", then id; q anywhere in the name, or the start of a barcode
        const key = (i: Json) => String(i.name).toLowerCase()
        const rows = k.catalogue
          .filter((i) => !q || key(i).includes(q) || (i.codes as string[]).some((c) => c.startsWith(q.toUpperCase())))
          .sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : String(a.id).localeCompare(String(b.id))))
        const after = decodeCursor(url.searchParams.get('cursor'))
        const rest = after ? rows.filter((i) => key(i) > after[0] || (key(i) === after[0] && String(i.id) > after[1])) : rows
        const page = rest.slice(0, KIRANA_PAGE)
        const last = page[page.length - 1]
        return ok(200, { items: page, next: rest.length > KIRANA_PAGE ? encodeCursor(key(last), String(last.id)) : null })
      }
      const item = p.match(/^\/admin\/kirana\/catalogue\/([^/]+)$/)
      if (item && method === 'PATCH') {
        // CatalogueEdit's annotations first
        if (body?.version === undefined || body?.version === null) return invalid({ version: 'must not be null' })
        if (typeof body.name === 'string' && ([...body.name].length < 2 || [...body.name].length > 100)) return invalid({ name: 'Use 2 to 100 letters' })
        for (const [f, max] of [['brand', 60], ['size', 30], ['category', 40]] as const) {
          if (typeof body[f] === 'string' && [...body[f]].length > max) return invalid({ [f]: `size must be between 0 and ${max}` })
        }
        if (typeof body.mrpPaise === 'number' && body.mrpPaise < 1) return invalid({ mrpPaise: 'The MRP must be more than ₹0' })
        if (typeof body.mrpPaise === 'number' && body.mrpPaise > 10_000_000) return invalid({ mrpPaise: 'The MRP can be at most ₹1,00,000' })
        if (!isSuper) return superAdminOnly()
        const it = k.catalogue.find((i) => i.id === item[1])
        if (!it) return fail(404, 'CATALOGUE_NOT_FOUND', 'No such catalogue item.')
        if (it.version !== body.version) return fail(409, 'CATALOGUE_CHANGED', 'Someone changed this item just now. Reload and try again.')
        // TextCleaner: the name always; brand, size and category blank → none
        const next: Json = { ...it }
        if (typeof body.name === 'string') {
          const problem = textProblem(body.name, 2, 100)
          if (problem) return invalid({ name: problem })
          next.name = cleanText(body.name)
        }
        for (const [f, min, max] of [['brand', 1, 60], ['size', 1, 30], ['category', 2, 40]] as const) {
          if (typeof body[f] !== 'string') continue
          if (body[f].trim() === '') {
            next[f] = null
            continue
          }
          const problem = textProblem(body[f], min, max)
          if (problem) return invalid({ [f]: problem })
          next[f] = cleanText(body[f])
        }
        if (typeof body.mrpPaise === 'number') next.mrpPaise = body.mrpPaise
        const same = ['name', 'brand', 'size', 'mrpPaise', 'category'].every((f) => next[f] === it[f])
        if (same) return ok(200, it)
        Object.assign(it, next, { version: (it.version as number) + 1, updatedAt: nowIso() })
        return ok(200, it)
      }
      if (p === '/admin/kirana/fssai' && method === 'GET') {
        if (!isSuper) return notAllowed()
        const rejected = url.searchParams.get('status') === 'REJECTED'
        const rows = k.fssai
          .filter((f) => (rejected ? f.status === 'REJECTED' : f.status === 'CHECKING' && (f.tries as number) >= FSSAI_MAX_TRIES))
          .sort((a, b) => {
            const at = (f: Json) => (f.checkedAt as string | null) ?? ''
            return rejected ? at(b).localeCompare(at(a)) : at(a).localeCompare(at(b))
          })
        return ok(200, rows.slice(0, KIRANA_LIST_MAX).map(({ validUntil: _v, ...f }) => f))
      }
      const fssai = p.match(/^\/admin\/kirana\/shops\/([^/]+)\/fssai$/)
      if (fssai && method === 'POST') {
        if (typeof body?.verified !== 'boolean') return invalid({ verified: 'must not be null' })
        if (typeof body.fileId !== 'string' || typeof body.status !== 'string') {
          return invalid({ ...(typeof body.fileId !== 'string' ? { fileId: 'must not be null' } : {}), ...(typeof body.status !== 'string' ? { status: 'must not be null' } : {}) })
        }
        if (typeof body.reason === 'string' && [...body.reason].length > 300) return invalid({ reason: 'size must be between 0 and 300' })
        if (!isSuper) return notAllowed()
        const f = k.fssai.find((x) => x.shopId === fssai[1])
        if (!f || !f.fileId) return fail(409, 'NO_FSSAI', "This shop hasn't added its FSSAI certificate.")
        // OnlineService.decideFssai: decided on what the admin saw (a new certificate or another decision meanwhile: 409)
        if (f.fileId !== body.fileId || f.status !== body.status || !['CHECKING', 'REJECTED'].includes(f.status as string)) {
          return fail(409, 'FSSAI_CHANGED', 'This certificate changed meanwhile (a new one was sent, or someone decided). Look at it again.', { status: f.status })
        }
        if (body.verified && (typeof body.validUntil !== 'string' || body.validUntil < todayIst)) {
          return invalid({ validUntil: 'Enter the date the licence is valid until, as printed (not past)' })
        }
        f.status = body.verified ? 'VERIFIED' : 'REJECTED'
        f.reason = body.verified ? null : (typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim() : "The certificate couldn't be accepted.")
        f.validUntil = body.verified ? body.validUntil : null
        f.checkedAt = nowIso()
        if (body.verified || body.endCurrent === true) f.keptUntil = null
        k.decisions.push({ shopId: f.shopId, ...body })
        return ok(200, { number: f.number, fileId: f.fileId, status: f.status, reason: f.reason, validUntil: f.validUntil, currentValidUntil: f.keptUntil ?? null, checkedAt: f.checkedAt })
      }
      if (p === '/admin/kirana/orders/open' && method === 'GET') {
        if (!onTeam) return notAllowed()
        const before = Date.now() - 2 * 3600_000
        const rows = k.orders
          .filter((o) => ['PLACED', 'ACCEPTED', 'PACKED', 'OUT_FOR_DELIVERY'].includes(o.status as string) && Date.parse(o.placedAt as string) < before)
          .filter(mineIfAgent)
          .sort((a, b) => String(a.placedAt).localeCompare(String(b.placedAt)))
        return ok(200, rows.slice(0, KIRANA_LIST_MAX))
      }
      const cancel = p.match(/^\/admin\/kirana\/orders\/([^/]+)\/cancel$/)
      if (cancel && method === 'POST') {
        // RejectPart: @NotBlank "Say why", @Size(2, 200) "Use 2 to 200 letters"
        const reason = typeof body?.reason === 'string' ? body.reason : ''
        if (!reason.trim()) return invalid({ reason: 'Say why' })
        if ([...reason].length < 2 || [...reason].length > 200) return invalid({ reason: 'Use 2 to 200 letters' })
        if (!isSuper) return notAllowed()
        const o = k.orders.find((x) => x.id === cancel[1])
        if (!o) return fail(404, 'NOT_FOUND', 'Order not found')
        if (!['PLACED', 'ACCEPTED', 'PACKED', 'OUT_FOR_DELIVERY'].includes(o.status as string)) {
          return fail(409, 'WRONG_STATUS', 'Only an open, paid order can be cancelled.', { status: o.status })
        }
        const problem = textProblem(reason, 2, 200)
        if (problem) return invalid({ reason: problem })
        o.status = 'CANCELLED'
        o.cancelReason = `Cancelled by Clozest: ${cleanText(reason)}`
        return ok(204)
      }
      if (p === '/admin/kirana/upi-checks' && method === 'GET') {
        if (!onTeam) return notAllowed()
        return ok(200, [...k.upi].filter(mineIfAgent).sort((a, b) => String(a.changedAt).localeCompare(String(b.changedAt))).slice(0, KIRANA_LIST_MAX)
          .map(({ assignee: _a, ...u }) => ({ previousId: null, ownerPhone: null, ...u })))
      }
      const upi = p.match(/^\/admin\/kirana\/shops\/([^/]+)\/upi-check$/)
      if (upi && method === 'POST') {
        // UpiChecked: @NotBlank @Size(max = 100) upiId, before the role
        if (typeof body?.upiId !== 'string' || !body.upiId.trim()) return invalid({ upiId: 'must not be blank' })
        if (!onTeam) return notAllowed()
        const at = k.upi.findIndex((u) => u.shopId === upi[1])
        // OnlineService.upiChecked: a field agent's shop that isn't theirs is 404 first (here: any shop not listed for them)
        if (!isSuper && (at < 0 || k.upi[at].assignee !== this.user.id)) return fail(404, 'NOT_FOUND', 'Shop not found')
        if (at >= 0 && k.upi[at].upiId !== body.upiId.trim()) {
          return fail(409, 'UPI_CHANGED', 'The shop changed its UPI ID meanwhile. Check the new one with the owner.', k.upi[at].upiId ? { upiId: k.upi[at].upiId } : {})
        }
        if (at < 0) return fail(404, 'NOTHING_TO_CHECK', "This shop's UPI ID isn't waiting for a check.")
        k.upi.splice(at, 1)
        k.checkedUpi.push({ shopId: upi[1], upiId: body.upiId })
        return ok(204)
      }
      if (p === '/admin/kirana/refunds/failed' && method === 'GET') {
        if (!isSuper) return notAllowed()
        return ok(200, [...k.refunds].filter((r) => !r.settled).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, KIRANA_LIST_MAX)
          .map(({ settled: _s, ...r }) => ({ orderNos: null, shopNames: null, customerPhone: null, paymentId: null, ...r })))
      }
      const settle = p.match(/^\/admin\/kirana\/refunds\/([^/]+)\/settled$/)
      if (settle && method === 'POST') {
        // RefundSettled: @NotBlank @Size(max = 300) note, before the role
        if (typeof body?.note !== 'string' || !body.note.trim()) return invalid({ note: 'must not be blank' })
        if ([...body.note].length > 300) return invalid({ note: 'size must be between 0 and 300' })
        if (!isSuper) return notAllowed()
        // OnlineService.settleRefund: the note is cleaned (400) before the refund is looked at
        const problem = textProblem(body.note, 2, 300)
        if (problem) return invalid({ note: problem })
        const r = k.refunds.find((x) => x.id === settle[1])
        if (!r) return fail(404, 'NOT_FOUND', 'Refund not found')
        if (r.settled) return fail(409, 'NOT_FAILED', "This refund isn't waiting any more: it was settled already, or went through.")
        r.settled = cleanText(body.note)
        return ok(204)
      }
      if (p === '/admin/kirana/waiting' && method === 'GET') {
        // OnlineService.waiting: a field agent's own shops' open orders and UPI IDs; the rest for super admins only
        if (!onTeam) return notAllowed()
        const before = Date.now() - 2 * 3600_000
        const open = k.orders.filter((o) => ['PLACED', 'ACCEPTED', 'PACKED', 'OUT_FOR_DELIVERY'].includes(o.status as string) && Date.parse(o.placedAt as string) < before).filter(mineIfAgent).length
        const upiChecks = k.upi.filter(mineIfAgent).length
        if (!isSuper) return ok(200, { openOrders: open, upiChecks, fssaiToCheck: null, failedRefunds: null, failedPayouts: null })
        return ok(200, {
          openOrders: open,
          upiChecks,
          fssaiToCheck: k.fssai.filter((f) => f.status === 'CHECKING' && (f.tries as number) >= FSSAI_MAX_TRIES).length,
          failedRefunds: k.refunds.filter((r) => !r.settled).length,
          failedPayouts: k.payouts.filter((x) => (x.status === 'FAILED' || x.status === 'REVERSED') && !String(x.failure ?? '').endsWith('sent again')).length,
        })
      }
      if (p === '/admin/kirana/payouts' && method === 'GET') {
        if (!isSuper) return notAllowed()
        const status = url.searchParams.get('status') ?? 'FAILED'
        return ok(200, k.payouts
          .filter((x) => x.status === status)
          .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)) || String(b.id).localeCompare(String(a.id)))
          .slice(0, KIRANA_LIST_MAX)
          .map((x) => ({ shopName: 'A shop', currentUpiId: x.upiId, upiRecheck: false, ...x, sentAgain: String(x.failure ?? '').endsWith('sent again') })))
      }
      const retry = p.match(/^\/admin\/kirana\/payouts\/([^/]+)\/retry$/)
      if (retry && method === 'POST') {
        if (!isSuper) return notAllowed()
        const x = k.payouts.find((y) => y.id === retry[1])
        if (!x) return fail(404, 'NOT_FOUND', 'Payout not found')
        if (x.status !== 'FAILED' && x.status !== 'REVERSED') return fail(409, 'NOT_FAILED', 'Only a failed or reversed payout is sent again.')
        // Its earnings were freed already (by a first retry, or a checked new UPI ID): nothing to send again
        if (String(x.failure ?? '').endsWith('sent again')) return fail(409, 'SENT_AGAIN', 'This payout was sent again already.')
        // Its earnings go into the next run; the payout itself stays FAILED or REVERSED, noted "sent again"
        x.failure = `${x.failure ? `${x.failure as string} · ` : ''}sent again`
        x.updatedAt = nowIso()
        k.retried.push(x.id as string)
        return ok(204)
      }
      return fail(404, 'NOT_FOUND', 'Not found.')
    }

    return fail(404, 'NOT_FOUND', `No route ${method} ${p}`)
  }

  /**
   * The kirana admin pages' data, as the backend keeps it (KiranaAdminController). Tests put rows in: reviews
   * (ReviewView + status OPEN/DONE), the catalogue (CatalogueView), GS1 lookups, scan days, FSSAI certificates
   * (FssaiCheckView; fileId null = none added), orders (OpenOrderView with any status), UPI re-checks, failed refunds and
   * payouts (AdminPayoutView). Orders and UPI rows carry `assignee` (the field agent the shop is assigned to); a
   * refund `settled` once settled.
   */
  kirana = {
    reviews: [] as Json[],
    catalogue: [] as Json[],
    gs1: [] as Json[],
    gs1On: true,
    scans: [] as Json[],
    fssai: [] as Json[],
    orders: [] as Json[],
    upi: [] as Json[],
    refunds: [] as Json[],
    payouts: [] as Json[],
    /** How many "Show more" requests (with a cursor) of the catalogue or GS1 fail with 500. */
    failPages: 0,
    /** How many next reads (GET) of any kirana list fail with 500. */
    failReads: 0,
    /** Every import's CSV text that reached the backend. */
    imports: [] as string[],
    /** Review and FSSAI decisions, in order. */
    decisions: [] as Json[],
    /** Payouts sent again, in order. */
    retried: [] as string[],
    /** UPI IDs marked checked, with the ID the agent sent. */
    checkedUpi: [] as Json[],
  }

  /** CatalogueAdminService.importMaster, row by row (the header names the columns; barcode and name needed). */
  private kiranaImport(csv: string, ok: (status: number, json?: unknown) => Promise<void>, invalid: (details: Json) => Promise<void>) {
    const k = this.kirana
    const rows = parseCsv(csv)
    if (rows.length === 0) return invalid({ file: 'The file is empty' })
    const header = rows[0].map((h) => h.trim().toLowerCase())
    const column = (...names: string[]) => names.map((n) => header.indexOf(n)).find((i) => i >= 0) ?? -1
    const codeAt = column('barcode', 'ean', 'code', 'gtin')
    const nameAt = column('name', 'item', 'item name', 'description', 'product')
    if (codeAt < 0 || nameAt < 0) return invalid({ file: 'The first row must name the columns, with at least barcode and name' })
    if (rows.length - 1 > KIRANA_IMPORT_MAX_ROWS) return invalid({ file: `At most ${KIRANA_IMPORT_MAX_ROWS} rows at a time: split the file` })
    const brandAt = column('brand', 'company', 'mfr', 'manufacturer')
    const sizeAt = column('size', 'pack size', 'weight', 'net qty', 'quantity')
    const cell = (row: string[], at: number) => (at < 0 || at >= row.length || !row[at].trim() ? null : row[at].trim())
    let added = 0
    let confirmed = 0
    let reviews = 0
    const problems: Json[] = []
    for (let n = 1; n < rows.length; n++) {
      const row = rows[n]
      const line = n + 1
      const code = (cell(row, codeAt) ?? '').replace(/\s+/g, '').toUpperCase()
      if (!/^[A-Z0-9-]{4,32}$/.test(code) || !checkDigitOk(code)) {
        problems.push({ line, problem: "The barcode isn't valid" })
        continue
      }
      const name = cell(row, nameAt)
      if (!name || name.length < 2) {
        problems.push({ line, problem: 'The name is missing' })
        continue
      }
      const has = k.catalogue.find((i) => (i.codes as string[]).includes(code))
      if (!has) {
        k.catalogue.push(MockApi.catalogueItem({ name: name.slice(0, 100), brand: cell(row, brandAt), size: cell(row, sizeAt), codes: [code] }))
        added++
      } else if (String(has.name).toLowerCase() === name.toLowerCase()) {
        confirmed++
      } else if (k.reviews.some((r) => r.code === code && r.status === 'OPEN')) {
        problems.push({ line, problem: 'This barcode is already on the review list' })
      } else {
        const other = MockApi.catalogueItem({ name: name.slice(0, 100), codes: [] })
        k.catalogue.push(other)
        k.reviews.push({
          id: `rv-import-${k.reviews.length + 1}`, code, kind: 'IMPORT', status: 'OPEN',
          item: { id: has.id, name: has.name, brand: has.brand, size: has.size, mrpPaise: has.mrpPaise, shops: 1 },
          other: { id: other.id, name: other.name, brand: null, size: null, mrpPaise: null, shops: 0 },
          shopName: null, note: 'A product master names this barcode differently', createdAt: new Date().toISOString(),
        })
        reviews++
      }
    }
    return ok(200, { rows: rows.length - 1, added, confirmed, reviews, problems: problems.slice(0, 200), problemCount: problems.length })
  }

  /** A catalogue item as GET /admin/kirana/catalogue answers it. */
  static catalogueItem(over: Json = {}): Json {
    return {
      id: `ci-${Math.random().toString(36).slice(2, 10)}`, name: 'An item', brand: null, size: null, unit: 'PIECE', mrpPaise: null,
      category: null, pack: null, codes: [], version: 0, updatedAt: '2026-12-01T05:00:00Z', trusted: null, photoFileId: null,
      photoUrl: null, ...over,
    }
  }

  /** Answers as a backend before WhatsApp tickets: no replyVia, whatsapp, dueBy, notAcknowledged or grievance counts. */
  olderBackend = false
  /** A backend before PR #152: no callbackDueAt on tickets, no callbacksWaiting / callbacksOverdue in the counts. */
  withoutCallbackFields = false
  /** WHATSAPP_ENABLED off on the server: no reply goes on WhatsApp (TicketService.whatsAppNumber). */
  whatsappOff = false
  /** Meta reported the support number disconnected (GET /admin/tickets/whatsapp). */
  whatsappDisconnectedAt: string | null = null
  /** WhatsApp events given up on (super admins see the count). */
  whatsappFailedEvents = 0
  /** Brands our team made (round 2026-12). */
  brands: Array<{ id: string; name: string; branches: number }> = []
  /** The server's VAPID public key; empty: Web Push isn't set up. */
  pushPublicKey = Buffer.from([4, ...Array.from({ length: 64 }, (_, i) => i)]).toString('base64url')
  /** The browsers told, by endpoint, and for whom (TeamDeviceStore). */
  pushSubscriptions = new Map<string, string>()
  pushTries = 0
  /** Support tickets (TicketService), newest last added. */
  tickets: MockTicket[] = []
  /** Support files (TicketFileService): photos and PDFs, videos to the fake R2; shown from the photo server. */
  ticketFiles = new TicketFilesMock(API, PHOTOS)
  /** Support people marked away (TicketService.setAway): userId → since. */
  away = new Map<string, string>()
  /** Every reply sent, in order (one per tap that reached the backend). */
  replies: Array<{ id: string; body: string; resolve: boolean }> = []

  /** A ticket with one message from the person; open, given to `assigneeId` (default: the signed-in person). */
  /** Messages support moved to a new ticket, in order (TicketService.moveMessage). */
  movedMessages: Array<{ from: string; to: string }> = []

  addTicket(over: Partial<MockTicket> & { message?: string } = {}): MockTicket {
    const n = 1001 + this.tickets.length
    const at = over.createdAt ?? new Date(Date.now() - 3600_000).toISOString()
    const t: MockTicket = {
      id: `t${n}`,
      number: `CLZ-${n}`,
      subject: 'My booking shows cancelled',
      status: 'OPEN',
      source: 'CUSTOMER',
      requester: 'Ravi Customer',
      requesterId: 'c1',
      requesterEmail: 'ravi@gmail.com',
      assigneeId: this.user.id,
      createdAt: at,
      lastMessageAt: at,
      messages: [{ seq: 1, direction: 'IN', author: over.requester ?? 'Ravi Customer', body: over.message ?? 'The salon says it is fine but the app shows cancelled.', attachments: 0, senderVerified: true, at }],
      events: [{ event: 'CREATED', actor: null, detail: 'From the customer app', at }],
      profile: [{ order: 10, title: 'Account', lines: ['Name: Ravi Customer', 'Phone: 9811122233', 'Email: ravi@gmail.com (verified)'] }],
      emailsWaiting: 0,
      emailsFailed: 0,
      version: 0,
      ...over,
    }
    this.tickets.push(t)
    return t
  }

  /**
   * A WhatsApp ticket from a number with no account (TicketService.receiveWhatsApp): the "Got it" in `deliveries`
   * (sent); `hoursAgo` is when they last wrote (over 24: Meta's window has closed).
   */
  addWhatsAppTicket(over: Partial<MockTicket> & { message?: string; hoursAgo?: number; templateReady?: boolean } = {}): MockTicket {
    const at = new Date(Date.now() - (over.hoursAgo ?? 1) * 3600_000).toISOString()
    const t = this.addTicket({
      source: 'WHATSAPP', requester: 'Ravi K', requesterId: null, requesterEmail: null, profile: [], createdAt: at,
      events: [{ event: 'CREATED', actor: null, detail: 'By WhatsApp', at }],
      whatsapp: { wa: '919000000777', lastIn: at, templateReady: over.templateReady ?? true, deliveries: [{ id: 'd0', kind: 'ACK', fileId: null, status: 'READ', error: null, sentAt: at }] },
      ...over,
    })
    t.messages[0].whatsapp = true
    return t
  }

  /**
   * M13 (SupportAccountDeletion): the accounts a ticket can lead to, by user id. Missing: a live customer named as the
   * ticket's requester. `active` false: deleted; `team`: on the Apni Dukan team (409 TEAM_MEMBER); `refusal`: the app's
   * own 409 (a booking about to start, BOOKING_SOON); `shop`: the shop they own (OwnedShops.OwnedShop).
   */
  deletionAccounts = new Map<string, { name: string | null; active?: boolean; team?: boolean; refusal?: { code: string; message: string; details?: Json }; shop?: Json | null; phone?: string; autoPayStopPending?: boolean; googlePlayStopPending?: boolean }>()
  /** Accounts support deleted, as `${ticketNumber}:${userId}` (AccountDeletionLog.deletedFrom). */
  deletedFromTickets = new Set<string>()
  /** Account checks and deletions per person this hour (SupportAccountDeletion.PER_HOUR: 30, then 429). */
  accountDeletionCalls = new Map<string, number>()
  accountDeletionRetryAfter = 1500
  /** N1 (backend #126): a ticket made by hand's code read back: for which account, and until when (30 minutes). */
  deletionCodeVerified = new Map<string, { userId: string; until: string }>()
  /** The code sent for a ticket (the login code's rules: 10 minutes, 5 tries), as the fake knows it. */
  deletionCodes = new Map<string, { userId: string; code: string; tries: number; sentAt: number }>()
  /** Codes sent per phone in the last 10 minutes (the login code's limit: 3, then 429 TOO_MANY_CODES). */
  deletionCodesSent = new Map<string, number[]>()
  /** The day's SMS budget is used up: 503 SMS_PAUSED. */
  smsPaused = false
  /** MSG91_SUPPORT_CODE_TEMPLATE_ID not set: send-code answers 503 SUPPORT_CODE_SMS_OFF. */
  supportCodeSmsOff = false
  /** The code the fake sends. */
  static readonly DELETION_CODE = '246810'
  /** Live accounts by verified email (UserDirectory.findByVerifiedEmail): an emailed ticket's account. */
  accountsByEmail: Record<string, string> = {}

  /** Whether an account is live (UserDirectory.isActive): any id not marked deleted. */
  private accountLive(id: string): boolean {
    return this.deletionAccounts.get(id)?.active !== false
  }

  /**
   * SupportAccountDeletion.accountOf: a verified request (the app, WhatsApp, an email whose sender was proven, a ticket
   * made by hand whose phone was confirmed), then the account it came from, else the number's, else the proven email's.
   */
  private accountOfTicket(t: MockTicket): { id: string | null } | { refused: true } | { codeNeeded: true } {
    // A ticket made by hand (backend #126, N1): only the code read back for the account it names, in the last 30
    // minutes; support's "confirmed" tick is never enough
    if (t.source === 'EMAIL_MANUAL') {
      const id = this.namedAccount(t)
      if (id !== null) {
        const v = this.deletionCodeVerified.get(t.id)
        if (!v || v.userId !== id || Date.parse(v.until) <= Date.now()) return { codeNeeded: true }
      }
      return { id }
    }
    const verified = t.source === 'EMAIL' ? (t.senderVerified ?? true) : true
    if (!verified) return { refused: true }
    return { id: this.namedAccount(t) }
  }

  /** SupportAccountDeletion.named: the live account a ticket names (the one it came from, else its phone's, else the proven email's). */
  private namedAccount(t: MockTicket): string | null {
    if (t.requesterId !== null) return this.accountLive(t.requesterId) ? t.requesterId : null
    const digits = (t.whatsapp?.wa ?? '').replace(/^91(?=\d{10}$)/, '')
    if (digits) {
      const id = this.accountsByPhone[digits]?.id ?? null
      return id && this.accountLive(id) ? id : null
    }
    if (t.source === 'EMAIL' && t.requesterEmail) {
      const id = this.accountsByEmail[t.requesterEmail.toLowerCase()] ?? null
      return id && this.accountLive(id) ? id : null
    }
    return null
  }

  /** Deleted by support, from any ticket (AccountDeletionLog.deletedBySupport). */
  private deletedBySupport(userId: string): boolean {
    return [...this.deletedFromTickets].some((k) => k.endsWith(`:${userId}`))
  }

  /** Live accounts by phone (UserDirectory.findByPhone): a ticket made by hand with this phone is theirs. */
  accountsByPhone: Record<string, { id: string; name: string }> = { '9811122233': { id: 'c1', name: 'Ravi Customer' } }
  /** Numbers that wrote STOP (whatsapp_opt_outs), as wa_id digits. */
  optedOut = new Set<string>()

  /**
   * TicketService.fromEmail: "New ticket by hand". The same requestId again: the same ticket (200). A phone that
   * is a live account's links it; given to whoever makes it; the "Got it" queued on WhatsApp when the phone can get
   * one, else not acknowledged (ACK_BY_HAND).
   */
  private fromEmail(body: Json, detail: (t: MockTicket) => Json): { status: number; body: unknown } {
    const errors: Json = {}
    const email = String(body.email ?? '').trim().toLowerCase()
    const at = email.indexOf('@')
    const typedPhone = body.phone === null || body.phone === undefined ? '' : String(body.phone)
    const digits = typedPhone.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '').replace(/^0(?=\d{10}$)/, '')
    if (typedPhone.trim() && !PHONE.test(digits)) errors.phone = 'type an Indian mobile number (10 digits), or leave it empty'
    // An address, or a phone alone: at least one of the two (TicketService.fromEmail)
    if (!email && !typedPhone.trim()) errors.email = 'type their email address or their mobile number (at least one)'
    else if (email && !(email.length <= 254 && at > 0 && at === email.lastIndexOf('@') && email.indexOf('.', at + 2) > 0 && !email.endsWith('.')
      && [...email].every((c) => c > ' ' && c < '\u007f' && !'<>,;"()'.includes(c)))) errors.email = 'type their email address, like name@gmail.com'
    const name = String(body.name ?? '').trim().replace(/\s+/g, ' ')
    if (name.length < 1 || name.length > 100) errors.name = 'write 1 to 100 characters'
    const subject = String(body.subject ?? '').trim().replace(/\s+/g, ' ')
    if (subject.length > 100) errors.subject = 'write 0 to 100 characters'
    const text = String(body.message ?? '').trim()
    if (text.length < 2 || text.length > 10_000) errors.message = 'write 2 to 10000 characters'
    if (!body.requestId) errors.requestId = 'required'
    const arrivedProblem = this.arrivedProblem(body.arrivedAt)
    if (arrivedProblem) errors.arrivedAt = arrivedProblem
    if (Object.keys(errors).length > 0) return { status: 400, body: { code: 'VALIDATION_FAILED', message: 'Some fields are not valid', details: errors } }
    const phone = typedPhone.trim() ? digits : null
    const confirmed = phone !== null && body.phoneConfirmed === true
    // TicketService.fingerprint: what the form sent (the arrival to the minute, the files in any order)
    const hash = JSON.stringify([email, phone, confirmed, name, subject, text, Math.floor(new Date(String(body.arrivedAt)).getTime() / 60_000),
      [...((body.fileIds as string[] | undefined) ?? [])].sort()])
    const made = this.tickets.find((x) => x.requestId === body.requestId)
    if (made && made.requestHash !== hash) {
      return { status: 409, body: { code: 'REQUEST_REUSED', message: `This form already made ticket ${made.number} with different details. Open ${made.number} to check it, or start a new form for another complaint.`, details: {} } }
    }
    if (made) return { status: 200, body: detail(made) }
    const taken = this.ticketFiles.take(body.fileIds, this.user.id)
    if (!Array.isArray(taken)) return { status: taken.status, body: { code: taken.code, message: taken.message, details: {} } }
    // Only a confirmed phone links the ticket to its account and gets the "Got it" on WhatsApp
    const account = phone && confirmed ? this.accountsByPhone[phone] ?? null : null
    const wa = phone ? `91${phone}` : null
    const arrived = new Date(Math.min(new Date(String(body.arrivedAt)).getTime(), Date.now())).toISOString()
    const now = new Date().toISOString()
    const n = 1001 + this.tickets.length
    const reachable = confirmed && wa !== null && !this.whatsappOff && !this.optedOut.has(wa)
    const t: MockTicket = {
      id: `t${n}`, number: `CLZ-${n}`, source: 'EMAIL_MANUAL', status: 'OPEN',
      subject: subject.length >= 2 ? subject : text.replace(/\s+/g, ' ').slice(0, 100),
      requester: account?.name ?? name, requesterId: account?.id ?? null, requesterEmail: email || null,
      assigneeId: this.user.id as string, createdAt: arrived, lastMessageAt: arrived, requestId: String(body.requestId), requestHash: hash,
      phoneConfirmed: confirmed,
      messages: [{ seq: 1, direction: 'IN', author: account?.name ?? name, body: text, attachments: 0, senderVerified: true, at: arrived, files: taken }],
      events: [
        { event: 'CREATED', actor: this.user.name, detail: `Made by hand, entered by ${this.user.name}`, at: now },
        { event: 'ASSIGNED', actor: null, detail: `Given to ${this.user.name}`, at: now },
        ...(reachable ? [] : [{ event: 'ACK_BY_HAND', actor: null, detail: account ? 'No WhatsApp to acknowledge it on: send them the acknowledgement within 24 hours of when it came in' : 'Nothing is sent to them from here: send the acknowledgement by email or a call within 24 hours of when it came in', at: now }]),
      ],
      profile: account ? [{ order: 10, title: 'Account', lines: [`Name: ${account.name}`, `Phone: ${phone}`] }] : [],
      emailsWaiting: 0, emailsFailed: 0, version: 0,
      notAcknowledged: !reachable,
      // The person never wrote on WhatsApp: the window is closed (the template goes first, the "Got it" waits)
      whatsapp: wa ? { wa, lastIn: '2000-01-01T00:00:00Z', templateReady: true, optedOut: this.optedOut.has(wa), deliveries: reachable ? [{ id: 'd0', kind: 'ACK', fileId: null, status: 'HELD', error: null, sentAt: null }] : [] } : undefined,
    }
    this.tickets.push(t)
    return { status: 201, body: detail(t) }
  }

  /** TicketService.arrivedAt: required, at most 5 minutes ahead, at most 7 days back. */
  private arrivedProblem(value: unknown): string | null {
    const at = typeof value === 'string' ? new Date(value).getTime() : Number.NaN
    if (Number.isNaN(at)) return 'type when it came in (the date and time of the call, letter or email)'
    if (at > Date.now() + 5 * 60_000) return "that's in the future: type when it came in"
    if (at < Date.now() - 7 * 86_400_000) return "that's more than 7 days ago: answer them directly instead"
    return null
  }

  /** The person wrote again (a reply to our email): the ticket waits on us again. */
  incoming(id: string, text: string, files: Json[] = []) {
    const t = this.tickets.find((x) => x.id === id)!
    const at = new Date().toISOString()
    // SupportChat.write on a resolved ticket: opened again at that very moment
    if (t.status === 'RESOLVED') {
      t.events.push({ event: 'REOPENED', actor: null, detail: 'They wrote again', at })
      t.reopenedAt = at
    }
    t.messages.push({ seq: t.messages.length + 1, direction: 'IN', author: t.requester, body: text, attachments: 0, senderVerified: true, at, files })
    t.status = 'OPEN'
    t.lastMessageAt = at
    t.version += 1
  }

  /** Field agents who work in a shop ("agentId:shopId"): never assigned it (409 OWN_SHOP). */
  agentWorksIn = new Set<string>()

  /** AdminTeamService.clean: the add/edit form's checks, field by field (a super admin's pincodes are ignored). */
  private checkMember(body: Json): { error?: Refusal; phone: string; member: Json } {
    const errors: Json = {}
    const digits = String(body.phone ?? '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '').replace(/^0(?=\d{10}$)/, '')
    if (!PHONE.test(digits)) errors.phone = 'enter a 10-digit Indian mobile number'
    // Emails.normalize: trimmed, lower case; local part, dot-separated labels, a 2+ letter top level
    const email = String(body.email ?? '').trim().toLowerCase()
    if (!EMAIL.test(email) || email.length > 254) errors.email = 'enter a valid email address'
    if (textProblem(body.name, 2, 60)) errors.name = 'enter a name of 2 to 60 letters'
    const role = body.role
    if (role !== 'ADMIN' && role !== 'SUPER_ADMIN') errors.role = 'choose Admin or Super admin'
    let pincodes: string[] = []
    if (role === 'ADMIN' && body.designation !== 'FIELD_AGENT' && body.designation !== 'SUPPORT') errors.designation = 'choose a designation'
    if (role === 'ADMIN' && body.designation === 'FIELD_AGENT') {
      const list = Array.isArray(body.pincodes) ? (body.pincodes as unknown[]).map((x) => String(x ?? '').trim()) : []
      const bad = list.filter((x) => !/^[1-9]\d{5}$/.test(x))
      pincodes = [...new Set(list)].sort()
      if (bad.length) errors.pincodes = `not valid pincodes: ${bad.slice(0, 10).join(', ')}`
      else if (!list.length) errors.pincodes = 'add at least one pincode'
      else if (pincodes.length > 300) errors.pincodes = 'at most 300 pincodes'
    }
    if (Object.keys(errors).length) {
      return { error: { status: 400, code: 'VALIDATION_FAILED', message: 'Some fields are not valid', details: errors }, phone: digits, member: {} }
    }
    return {
      phone: digits,
      member: { phone: digits, email, name: cleanText(String(body.name)), adminRole: role, designation: role === 'ADMIN' ? body.designation : null, pincodes, openTickets: 0 },
    }
  }

  /** Someone else's verified email (a customer's, another member's): 409 EMAIL_IN_USE. */
  private emailOfAnother(email: string, self: string | null): boolean {
    const holder = this.team.find((m) => String(m.email ?? '').toLowerCase() === email && m.emailVerified)
    return this.otherEmails.has(email) || (holder !== undefined && holder.userId !== self)
  }

  /** ShopAssignments.coverageAdded: businesses waiting with nobody in these pincodes go to this agent. */
  private pickUpUnassigned(m: Json, pincodes: string[]) {
    if (m.adminRole !== 'ADMIN') return
    for (const s of this.shops) {
      if (this.waits(s) && !s.assignedTo && pincodes.includes(s.pincode as string)) {
        const next = this.pick(s, null)
        if (next) s.assignedTo = { id: next.userId, name: next.name }
      }
    }
  }

  /**
   * ShopAssignments.coverageChanged: this member's waiting businesses in the pincodes taken away (all, when `removed`
   * is null) go by the rule; one a super admin sent them elsewhere stays.
   */
  private reassignFrom(m: Json, removed: string[] | null = null) {
    for (const s of this.shops) {
      if (!this.waits(s) || (s.assignedTo as Json | null)?.id !== m.userId) continue
      if (removed !== null && !removed.includes(s.pincode as string)) continue
      if (m.adminRole === 'ADMIN' && (m.pincodes as string[]).includes(s.pincode as string)) continue
      const next = this.pick(s, m)
      s.assignedTo = next ? { id: next.userId, name: next.name } : null
    }
  }

  /**
   * ShopAssignmentStore.pick: a field agent covering the business's pincode (not `except`, never one who works in it),
   * the fewest waiting (this business not counted), the longest on the team on a tie.
   */
  private pick(shop: Json, except: Json | null): Json | undefined {
    const waiting = (a: Json) => this.shops.filter((x) => x !== shop && this.waits(x) && (x.assignedTo as Json | null)?.id === a.userId).length
    return this.team
      .filter((a) => a !== except && a.adminRole === 'ADMIN' && (a.pincodes as string[]).includes(shop.pincode as string))
      .filter((a) => !this.agentWorksIn.has(`${a.userId as string}:${shop.id as string}`))
      .sort((a, b) => waiting(a) - waiting(b) || String(a.since).localeCompare(String(b.since)))[0]
  }

  /**
   * A page of a shop's timeline as ShopReviewStore.timeline: `at` descending, then seq descending (the newest made
   * first), everything before the cursor, 50 at most; `next` is the last entry's at and seq when there are more.
   */
  private timelinePage(shopId: string, after: { at: number; seq: number } | null): { items: Json[]; next: Json | null } {
    const timeline = this.extra.get(shopId)!.timeline
    // Entries get their seq in the order they were made: the list is newest first, so from its end
    for (let i = timeline.length - 1; i >= 0; i--) if (!this.seqOf.has(timeline[i])) this.seqOf.set(timeline[i], ++this.lastSeq)
    const seq = (e: Json) => this.seqOf.get(e)!
    const at = (e: Json) => micros(e.at as string)
    const rest = [...timeline]
      .sort((x, y) => at(y) - at(x) || seq(y) - seq(x))
      .filter((e) => after === null || at(e) < after.at || (at(e) === after.at && seq(e) < after.seq))
    const page = rest.slice(0, TIMELINE_PAGE)
    const last = page[page.length - 1]
    // Every entry has its reasons (empty when none), as AdminShopDetail.TimelineEntry
    const items = page.map((e) => ({ ...e, reasonCodes: e.reasonCodes ?? [] }))
    return { items, next: rest.length > TIMELINE_PAGE ? { afterAt: last.at, afterSeq: seq(last) } : null }
  }

  private cors() {
    return {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, If-None-Match, X-Clozest-Client',
      'Access-Control-Expose-Headers': 'Retry-After, ETag',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    }
  }
}
