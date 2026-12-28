// Response and request shapes, written to match the admin API contract (backend PR "Admin roles, OTP test mode,
// field-visit pages") and the sign-in records shared with the partner app.
// Instants are ISO strings in UTC; phone numbers are 10 digits without +91.

export type AdminRole = 'NONE' | 'ADMIN' | 'SUPER_ADMIN'
/**
 * An ADMIN's job title (a SUPER_ADMIN has none). FIELD_AGENT: visits only the businesses assigned to them. SUPPORT:
 * answers only the support tickets given to them (no businesses, no pincodes).
 */
export type Designation = 'FIELD_AGENT' | 'SUPPORT'

export interface User {
  id: string
  phone: string | null
  name: string | null
  email: string | null
  emailVerified: boolean
  /** true for ADMIN and SUPER_ADMIN (kept by the backend for older apps). */
  admin: boolean
  /** Missing on a session saved by an older backend: treated as NONE. */
  adminRole?: AdminRole
  /**
   * An admin whose sign-in on this device still has to pass the email step (a code to their verified email) before
   * the admin pages open; asked again 12 hours after it was passed. Missing from an older backend: not needed.
   */
  adminCodeNeeded?: boolean
}

/** After the email step: a new access token that opens the admin pages (the refresh token stays the same). */
export interface AdminAccess {
  accessToken: string
  accessExpiresAt: string
  user: User
}

export interface Tokens {
  accessToken: string
  accessExpiresAt: string
  refreshToken: string
  refreshExpiresAt: string
  user: User
  newUser: boolean
}

export interface ErrorBody {
  code: string
  message: string
  details?: Record<string, unknown>
}

// ---------- me ----------

export interface TestModeFlag {
  on: boolean
  until: string | null
}

/** GET /admin/me */
export interface AdminMe {
  userId: string
  name: string | null
  phone: string | null
  adminRole: AdminRole
  /** An ADMIN's designation; null for a super admin. Missing from a backend older than field agents. */
  designation?: Designation | null
  testMode: TestModeFlag
}

// ---------- shops ----------

export type ShopType = 'KIRANA' | 'SALON'
/** CLOSED: its owner closed it for good (no decision applies, 409 WRONG_STATUS). */
export type ShopStatus = 'DRAFT' | 'PENDING_VISIT' | 'APPROVED' | 'SUSPENDED' | 'CLOSED'
export type ShopGroup = 'FIRST_VISIT' | 'RECHECK' | 'SENT_BACK' | 'LIVE' | 'SUSPENDED' | 'CLOSED'

/** GET /admin/dashboard */
export type Dashboard = Record<ShopType, Record<ShopGroup, number>>

export interface AdminShop {
  id: string
  shopCode: number
  name: string
  ownerName: string
  addressLine: string
  area: string
  city: string
  pincode: string
  latitude: number
  longitude: number
  type: ShopType
  status: ShopStatus
  /** The team's words to the owner (a send back, fix asked for or suspension); null when none (also with ticks only). */
  statusReason: string | null
  /** The reasons ticked with a send back or fix asked for (the owner reads each in their language); empty when none. */
  statusReasonCodes: ReviewReason[]
  /** Links valid a few minutes. */
  ownerPhotoUrl: string | null
  shopPhotoUrl: string | null
  version: number
  createdAt: string
  group: ShopGroup | null
  ownerPhone: string | null
  gstin: string | null
  udyamNumber: string | null
  /** When it entered its current status (the waiting time; lists are sorted by it). */
  statusSince: string
  /** The field agent who visits it; null when unassigned (missing from a backend older than field agents). */
  assignedTo?: Assignee | null
  /**
   * Waiting for the field team: its first visit, a reinstated one's, or a live shop's re-check (status APPROVED: it
   * stays live while its changes are checked). Approve, Send back and Assign are for these. Missing from an older
   * backend: there, only PENDING_VISIT waits.
   */
  waitingForVisit?: boolean
  /** The owner asked for a new address and it waits for the field team (Approve applies it). */
  addressRequested?: boolean
  /** The language the owner reads (saved in the app); null if not chosen (missing from an older backend). */
  ownerLanguage?: Language | null
  /** A salon's kind and how many work there, as the owner said; null until then. Missing before round 2026-12. */
  category?: SalonCategory | null
  staffCount?: StaffCount | null
}

/** A new address and pin, as the owner asks for it or the field team sets it. */
export interface AddressIn {
  addressLine: string
  area: string
  city: string
  pincode: string
  latitude: number
  longitude: number
}

/** The owner's address change request waiting for the field team (GET /admin/shops/{id} `addressRequest`). */
export interface AddressRequest extends AddressIn {
  id: string
  status: 'PENDING' | 'APPROVED' | 'DECLINED' | 'CANCELLED'
  reason: string | null
  createdAt: string
  decidedAt: string | null
  /** The language the person who asked reads; null if not chosen (missing from an older backend). */
  requesterLanguage?: Language | null
}

export interface Assignee {
  id: string
  /** Null if they haven't set a name yet. */
  name: string | null
}

export type ChangeField =
  | 'name'
  | 'ownerName'
  | 'addressLine'
  | 'area'
  | 'city'
  | 'pincode'
  | 'location'
  | 'gstin'
  | 'udyamNumber'
  | 'ownerPhoto'
  | 'shopPhoto'
  | 'shopVideo'
  | 'registrationDoc'

export interface Change {
  field: ChangeField
  label: string
  /** null for photos (use the URLs) and for an empty value. */
  before: string | null
  after: string | null
}

/** The app languages a person can choose (users.language). */
export type Language = 'en' | 'hi' | 'te' | 'mr' | 'ta' | 'kn'

/**
 * Why the team sends a business back, asks for a fix or declines an address (ReviewReason on the backend). The owner
 * sees each one in their language; OTHER needs a note.
 */
export type ReviewReason =
  | 'SHOP_FRONT_PHOTO'
  | 'BOARD_NOT_VISIBLE'
  | 'INSIDE_PHOTOS'
  | 'LICENCE_UNREADABLE'
  | 'LICENCE_NAME_MISMATCH'
  | 'LICENCE_EXPIRED'
  | 'LICENCE_WRONG_TYPE'
  | 'ADDRESS_WRONG'
  | 'PIN_WRONG_PLACE'
  | 'SERVICES_MISSING'
  | 'HOURS_MISSING'
  | 'VIDEO_UNCLEAR'
  | 'OWNER_NAME'
  | 'OTHER'
  /** Never offered for a salon's photos: the general word for older apps (round 2026-12). */
  | 'OWNER_PHOTO_UNCLEAR'

/** What is wrong with one photo (round 2026-12): the owner reads each in their language, with how to fix it. */
export type PhotoReason = 'BOARD_NOT_VISIBLE' | 'OWNER_PHOTO_UNCLEAR' | 'TOO_DARK' | 'SHAKY' | 'SHOWS_A_FACE' | 'NOT_THIS_SALON' | 'NOT_ALLOWED'

/** A salon's photo as the team checks it. */
export interface ShopPhoto {
  id: string
  kind: 'OWNER' | 'FRONT' | 'INSIDE'
  url: string | null
  /** CHECKING: nobody decided yet. OK: approved, customers see it (never the owner's). SENT_BACK: the owner has to take it again. */
  state: 'CHECKING' | 'OK' | 'SENT_BACK'
  reasons: PhotoReason[]
  /** What the app says, never proof: taken with its own camera. Null: it didn't say. */
  fromCamera: boolean | null
}

/** A photo to take again, with 1 to 3 reasons. */
export interface PhotoBack {
  photoId: string
  reasons: PhotoReason[]
}

export type SalonLevel = 'NEIGHBOURHOOD' | 'PREMIUM' | 'CITY_BRAND' | 'BIG_BRAND'
export type SalonCategory = 'MENS_SALON' | 'BEAUTY_PARLOUR' | 'UNISEX_SALON' | 'SPA_WELLNESS' | 'OTHER'
export type StaffCount = 'FROM_1_TO_2' | 'FROM_3_TO_5' | 'FROM_6_TO_10' | 'OVER_10'

/** A brand our team made; its branches are linked by us, never by the owner typing its name. */
export interface Brand {
  id: string
  name: string
  branches: number
}

export interface ShopLevel {
  /** What customers see; null until there is one */
  now: SalonLevel | null
  /** A brand level the owner asked for, waiting for us; null when none waits */
  requested: SalonLevel | null
  /** As the owner typed them */
  brandName: string | null
  branchName: string | null
  /** The brand it is linked to */
  brand: Brand | null
}

export type ChecklistItem =
  | 'NAME_BOARD_NOT_VISIBLE'
  | 'OWNER_PHOTO_UNCLEAR'
  | 'PIN_WRONG'
  | 'ADDRESS_MISMATCH'
  | 'GST_UDYAM_MISMATCH'
  | 'SHOP_SHUT'
  | 'OTHER'

/** CLOSED: the owner closed it (reason: theirs, for the field team). HANDED_OVER: by = the new owner. */
export type TimelineEvent =
  | 'SUBMITTED'
  | 'EDITED'
  | 'APPROVED'
  | 'SENT_BACK'
  | 'SUSPENDED'
  | 'REINSTATED'
  | 'NOTE'
  | 'CLOSED'
  | 'HANDED_OVER'
  | 'FIX_ASKED'

export interface TimelineEntry {
  at: string
  event: TimelineEvent
  /** null = the owner or the system. */
  byName: string | null
  byAdmin: boolean
  /** What the owner saw in the team's words (the note under the ticked reasons); null when none. */
  reason: string | null
  /** The reasons ticked (a send back, fix asked for or address declined); empty when none. */
  reasonCodes: ReviewReason[]
  /** Admins only. */
  note: string | null
  checklist: ChecklistItem[]
  /** An approval where the owner's photo was compared with our call or video. Missing before round 2026-12. */
  ownerChecked?: boolean
}

/** A salon's service as the field team checks it (prices in paise). */
export interface SalonServiceFact {
  name: string
  durationMinutes: number
  pricePaise: number
  priceIsFrom: boolean
  /** Days after a visit the customer is reminded to come back; 0: never. */
  returnAfterDays: number
}

/** An open day: weekday 1 = Monday … 7 = Sunday, "HH:mm" ("24:00" = midnight). */
export interface OpenDay {
  weekday: number
  open: string
  close: string
}

/** A salon's size and setup. Older backends send only the two counts. */
export interface SalonFacts {
  barbers: number
  services: number
  serviceList?: SalonServiceFact[]
  /** Open days, Monday first; a weekday left out is closed. Empty until set. */
  hours?: OpenDay[]
  ratings?: number
  /** To one decimal; null with no ratings. */
  ratingAverage?: number | null
}

/** TRADE_LICENCE; a SHOPS_ESTABLISHMENT or UDYAM one was added before only a trade licence counted (it doesn't now). */
export type RegistrationDocType = 'SHOPS_ESTABLISHMENT' | 'TRADE_LICENCE' | 'UDYAM'

/** The automatic check of a salon's trade licence. */
export type LicenceCheck = 'PENDING' | 'PASSED' | 'FAILED'

/** GET /admin/shops/licence-ai-usage (super admins): the licence-reading AI this credit period. */
export interface LicenceAiUsage {
  periodStart: string
  periodEnd: string
  /** Licences read this period (each an answer Anthropic billed). */
  reads: number
  /** What they cost, counted by the backend from each answer's tokens (Console's Billing page is official). */
  spentUsd: number
  budgetUsd: number
  /** Anthropic refusing our account now: credit, the key, or the model's name; null while it answers. */
  problem: 'CREDIT' | 'KEY' | 'MODEL' | null
  problemSince: string | null
  /** False without ANTHROPIC_API_KEY: nothing is read, every licence waits as "Checking". */
  keySet: boolean
  /** Super admins with a verified email: who the alert emails reach (0: nobody). */
  alertRecipients: number
}

/** What the AI read from the licence (null where not on it). */
export interface LicenceRead {
  readable: boolean
  tradeLicence: boolean
  looksEdited: boolean
  provisional: boolean
  salonTrade: boolean
  issuingBody: string | null
  licenceNumber: string | null
  tradeName: string | null
  ownerName: string | null
  address: string | null
  pincode: string | null
  tradeCategory: string | null
  validUntil: string | null
}

/** A salon's trade licence and its automatic check: for the field team only. */
export interface RegistrationDoc {
  type: RegistrationDocType
  /** e.g. "Trade licence" */
  label: string
  /** A signed link to the photo or PDF (valid at least 15 more minutes); null if the file is gone. */
  url: string | null
  /** When it passed the automatic check; null: not (yet). */
  checkedAt?: string | null
  /** PENDING (being checked, or no AI key set yet), PASSED, FAILED; missing from an older backend. */
  check?: LicenceCheck | null
  /** Why it FAILED (e.g. NAME_MISMATCH); null otherwise. */
  reason?: string | null
  /** The number it passed with; null otherwise. */
  licenceNumber?: string | null
  /** Its last valid day (YYYY-MM-DD) once PASSED: customers see "Licensed" until then. */
  validUntil?: string | null
  /** What the AI read from it; null if not read. */
  read?: LicenceRead | null
  /** When this check started (a PENDING one has waited since then). */
  since?: string | null
}

/** GET /admin/shops/{id} */
export interface ShopDetail {
  shop: AdminShop
  salon: SalonFacts | null
  /** A salon's trade licence; null if none (kiranas, salons without one). */
  registrationDoc?: RegistrationDoc | null
  changes: Change[]
  pinMovedMetres: number | null
  previousOwnerPhotoUrl: string | null
  previousShopPhotoUrl: string | null
  /** The salon video the owner recorded at registration (a signed link, valid at least 15 more minutes); null if none. */
  videoUrl?: string | null
  /** The owner's address change request waiting for the field team; null if none (missing from an older backend). */
  addressRequest?: AddressRequest | null
  /** Each photo with where its check stands: the owner's, the front, the inside ones in order. Missing before round 2026-12. */
  photos?: ShopPhoto[]
  /** What the app says about the video's camera (never proof); null: it didn't say. */
  videoFromCamera?: boolean | null
  /** A salon's level and brand. Missing before round 2026-12. */
  level?: ShopLevel | null
  /** Newest first, the first 50 entries. */
  timeline: TimelineEntry[]
  /** Where the next 50 start (GET /admin/shops/{id}/timeline with these); null when there are no more. */
  timelineNext: TimelineNext | null
}

/** A timeline page's end, sent back exactly as received as `afterAt` and `afterSeq`. */
export interface TimelineNext {
  afterAt: string
  /** The order of entries made in the same instant (a database sequence: well inside a safe JavaScript number). */
  afterSeq: number
}

/** GET /admin/shops/{id}/timeline: the entries after a cursor, newest first, 50 a page. */
export interface TimelinePage {
  items: TimelineEntry[]
  next: TimelineNext | null
}

export interface DecisionIn {
  version: number
  /** What the owner is told: needed for Suspend; for Send back and Ask to fix, an optional note beside reasonCodes. */
  reason?: string
  /** Internal note: admins only. */
  note?: string
  checklist?: ChecklistItem[]
  /** Send back and Ask to fix: at least one, unless `photos` says what is wrong. */
  reasonCodes?: ReviewReason[]
  /** Send back and Ask to fix: the photos the owner takes again; the others of this check become OK. */
  photos?: PhotoBack[]
  /** Approve, while the owner's photo wasn't approved yet: the same person as on our call or video. */
  sameOwner?: boolean
}

/** POST /admin/shops/{id}/address-request/decline */
export interface AddressDeclineIn {
  version: number
  /** At least one. */
  reasonCodes: ReviewReason[]
  /** An optional note for the owner (needed with OTHER). */
  reason?: string
}

// ---------- support ----------

export type StrikeKind = 'NO_SHOW' | 'LATE_CANCEL'

export interface Strike {
  appointmentId: string
  bookingNo: string
  salonName: string
  kind: StrikeKind
  struckAt: string
}

export interface StrikeLookup {
  customerId: string
  blockedUntil: string | null
  strikes: Strike[]
  /** Only the number is paused, from an account that was deleted: nobody can take that back by hand */
  numberPaused?: boolean
}

/**
 * POST /admin/salon/walk-in-numbers/delete {shopId, phone} (SalonSupportService.NumberDeleted, M11): what support's
 * delete of one walk-in number at one salon took. `walkIns`: that salon's walk-in visits that had the number (the
 * visits stay, without it); `birthday`: whether a birthday was saved for it there. 0 and false: nothing was there.
 */
export interface WalkInNumberDeleted {
  walkIns: number
  birthday: boolean
}

/**
 * POST /admin/salon/walk-in-numbers/lookup {phone} (SalonSupportService.SalonWithNumber, M11): a salon holding one
 * walk-in number. The answer is a list by salon name, at most 50, [] when none.
 */
export interface WalkInHolder {
  shopId: string
  shopCode: number
  salonName: string
  /** Its walk-in visits with the number; 0 when only a birthday or loyalty is kept there. */
  walkIns: number
  birthday: boolean
  /**
   * Pro loyalty kept for the number there: visits counted toward a reward, or rewards not used yet (backend #120). A
   * salon holding only that is listed too (walkIns 0, birthday false). Missing from an older backend.
   */
  loyalty?: boolean
}

/**
 * M13 (backend #122, api.md §7b), step 1: POST /admin/tickets/{ticketId}/account-deletion/check (no body)
 * (SupportAccountDeletion.AccountToDelete): the account this ticket's verified request names, for support to confirm
 * with the person before deleting. `deleted`: deleted from this ticket already (then kind CUSTOMER, shop null).
 */
export interface AccountToDelete {
  userId: string
  /** CUSTOMER (a helper's or barber's place at a salon ends with it) or SHOP_OWNER (the shop is closed first) */
  kind: 'CUSTOMER' | 'SHOP_OWNER'
  /** The account's name; null when it has none */
  name: string | null
  shop: OwnedShop | null
  deleted: boolean
}

/** OwnedShops.OwnedShop: the shop an owner has, and what closing it stops. */
export interface OwnedShop {
  shopId: string
  shopCode: number
  name: string
  type: ShopType
  status: ShopStatus
  /** A Razorpay AutoPay is on: closing cancels it at Razorpay */
  autoPay: boolean
  /** A Google Play subscription renews by itself: closing stops it renewing */
  googlePlay: boolean
}

/**
 * M13, step 2: POST /admin/tickets/{ticketId}/account-deletion {userId} (SupportAccountDeletion.AccountDeleted).
 * `alreadyDeleted`: deleted before (a second tap, or another support person); nothing done now.
 */
export interface AccountDeleted {
  userId: string
  /** The shop closed first; null for a customer */
  shopClosed: string | null
  autoPayStopped: boolean
  /**
   * With autoPayStopped: the cancel was asked of Razorpay and it hasn't confirmed yet (tried again until it does).
   * Missing from a backend before #126.
   */
  autoPayStopPending?: boolean
  googlePlayStopped: boolean
  /**
   * With googlePlayStopped: the stop of its Google Play renewal was asked of Google and it hasn't confirmed yet (tried
   * again until it does; backend fix/panel2-kiran). Missing from an older backend.
   */
  googlePlayStopPending?: boolean
  alreadyDeleted: boolean
}

/**
 * M13 (backend #126, api.md §7b): a ticket made by hand (EMAIL_MANUAL) is verified only by a code sent by SMS to the
 * account's phone and read back by the person. POST …/account-deletion/send-code (no body) → 202 this.
 */
export interface DeletionCodeSent {
  userId: string
  /** "ending 45": the last two digits of the account's phone (never the number) */
  sentTo: string
}

/** POST …/account-deletion/verify-code {userId, code} → 200: check and delete work on this ticket until then. */
export interface DeletionCodeVerified {
  userId: string
  verifiedUntil: string
}

// ---------- super admin ----------

export interface TeamMember {
  userId: string
  name: string | null
  phone: string
  email: string | null
  /** False until they confirm it at their next sign-in (an email typed on the Team page). */
  emailVerified: boolean
  adminRole: AdminRole
  /** An ADMIN's designation; null for a super admin. */
  designation: Designation | null
  /** The pincodes a field agent covers, in order; empty for a super admin. */
  pincodes: string[]
  /** Businesses waiting for their visit. */
  pendingVisits: number
  /** The same per list ("SALON:FIRST_VISIT", "SALON:RECHECK", "KIRANA:FIRST_VISIT", "KIRANA:RECHECK"): only those with any. */
  pendingLists?: Record<string, number>
  /** Support tickets given to them and not resolved yet (missing from an older backend: 0). */
  openTickets: number
  /** When they became an admin. */
  since: string
  /** Send it back with an edit (409 MEMBER_CHANGED if someone changed them since). */
  version: number
}

/** POST /admin/team, and PUT /admin/team/{id} with `version`. */
export interface MemberIn {
  phone: string
  email: string
  name: string
  role: 'ADMIN' | 'SUPER_ADMIN'
  /** Required for ADMIN; ignored for SUPER_ADMIN. */
  designation: Designation | null
  /** At least one for ADMIN; ignored for SUPER_ADMIN. */
  pincodes: string[]
}

/** GET /admin/team/coverage: each covered pincode with the agents covering it. */
export interface Covered {
  pincode: string
  agents: Array<{ userId: string; name: string | null; phone: string | null }>
}

/** POST /admin/assignments/move */
export interface Moved {
  moved: number
  /** Businesses the new agent works in, left with the old one. */
  stayed: number
}

export interface TestPhone {
  phone: string
  label: string
  addedAt: string
  hasAccount: boolean
}

export interface TestEmail {
  email: string
  label: string
  addedAt: string
  /** Whether an account has verified it yet. */
  inUse: boolean
}

export interface TestModeState {
  on: boolean
  until: string | null
  turnedOnByName: string | null
  phones: TestPhone[]
  /** Missing from a backend older than the test email list. */
  emails?: TestEmail[]
}

// ---------- support tickets ----------

/** OPEN: waiting on us. WAITING: we replied, waiting on them. RESOLVED: answered (their reply opens it again). */
export type TicketStatus = 'OPEN' | 'WAITING' | 'RESOLVED'
/** Where it came from: an email, either app, or a WhatsApp message to the support number. */
export type TicketSource = 'EMAIL' | 'CUSTOMER' | 'PARTNER' | 'WHATSAPP' | 'EMAIL_MANUAL'
/**
 * The lists: ACTIVE = open or waiting; UNASSIGNED is for super admins; DUE_SOON and OVERDUE: not resolved, close to the promised day,
 * and past it, by the backend's own count of days (the grievance promise).
 */
export type TicketView = 'ACTIVE' | 'OPEN' | 'WAITING' | 'RESOLVED' | 'UNASSIGNED' | 'DUE_SOON' | 'OVERDUE' | 'TO_TELL'

/** GET /admin/tickets: one row. */
/** The quick choice tapped in the support chat (SupportTopic). */
export type SupportTopic = 'BOOKING' | 'SALON_PROBLEM' | 'MY_SALON' | 'OTHER'

/** The visit a person picked when they wrote (SupportVisits.Visit): their own booking, or a walk-in's visit
 * (no booking number: null, api.md). */
export interface SupportVisit {
  bookingId: string
  bookingNo: string | null
  salonId: string
  salonName: string
  startsAt: string
  /** CONFIRMED, IN_SERVICE, COMPLETED, CANCELLED_BY_CUSTOMER, CANCELLED_BY_SALON, NO_SHOW */
  status: string
  barberName: string | null
  /** When they booked it */
  bookedAt: string
  /** Null until the salon started it */
  startedAt: string | null
  /** Null unless it was completed */
  finishedAt: string | null
  /** A missed booking the salon took back: NO_SHOW_UNDONE, or CAME_LATE (they came late and were added as a walk-in);
   *  null for anything else. Missing from an older backend. */
  cancelReasonCode?: string | null
  /** "I can't find the salon"; null for a walk-in and until 30 minutes before the visit. Missing from an older backend. */
  cantFind?: CantFind | null
}

export interface CantFind {
  /** Null: nothing was sent. */
  sentAt: string | null
  /** The salon had it on a screen. */
  seenAt: string | null
  answer: 'COMING_OUT' | 'WILL_CALL' | null
  answeredAt: string | null
  answeredBy: string | null
  nobodyAnswered: boolean
  /** A strike stands for this booking now. */
  counted: boolean
  /** The booking's time when they tapped, and when they then moved it to a later time. An older backend sends neither. */
  tappedFor?: string | null
  movedAt?: string | null
}

export interface TicketSummary {
  id: string
  /** CLZ-1042 */
  number: string
  subject: string
  status: TicketStatus
  source: TicketSource
  /** The account's name, an unknown sender's name or address, or "Deleted account". */
  requester: string
  /** null = Unassigned */
  assigneeId: string | null
  assigneeName: string | null
  createdAt: string
  lastMessageAt: string
  /** The WhatsApp number they wrote from ("+91 98480 12345"); null when nobody wrote from WhatsApp. Missing before WhatsApp tickets. */
  requesterPhone?: string | null
  /** Resolved by then, as the grievance promise says (the backend counts the days); null once resolved. Missing before WhatsApp tickets. */
  dueBy?: string | null
  /** The "we've got it" (email or WhatsApp) was skipped, cancelled or not delivered. */
  notAcknowledged?: boolean
  /** When it was last opened again after a resolve (dueBy counts from here); null: never. Missing before backend V114. */
  reopenedAt?: string | null
  /** Lists and search: the newest message's first 140 characters; null on a ticket's own page. Missing before V114. */
  preview?: string | null
  /** Who wrote that message: IN (them), OUT (support) or NOTE. */
  previewFrom?: 'IN' | 'OUT' | 'NOTE' | null
  /** They wrote after the person holding it last opened it (or nobody has yet). Missing before V114. */
  unread?: boolean
  /** Who wrote support's newest message (their name); null when the newest is theirs. Missing before V115. */
  previewBy?: string | null
  /** That support person's id: "You:" for one's own. */
  previewById?: string | null
  /** While not acknowledged: by when to tell them (24 hours from when it came in, or was opened again by them). Since V117. */
  tellBy?: string | null
  /** From someone of a salon on Pro (priority support: we reply to them first). Missing before Grow/Pro. */
  pro?: boolean
  /** A Pro owner's "Call me back": when they asked (call their sign-in number); null for other tickets. */
  callbackAt?: string | null
  /** When support marked that call-back done ("Called them"); null while it waits. */
  callbackDoneAt?: string | null
  /**
   * By when to call (the stored due time, backend PR #152): with callbackAt; an old call-back with none stored has
   * callbackAt itself (due at once); null without a call-back. Missing from an older backend.
   */
  callbackDueAt?: string | null
  /** The quick choice they last tapped in the support chat; null for none. Missing before round 2026-12. */
  topic?: SupportTopic | null
}

/**
 * GET /admin/tickets/callbacks (CallbackService.Waiting, backend #117): a Pro owner's call-back not done yet, for the
 * "Call-backs waiting" view: oldest due first, at most 200; a support person sees the ones they hold.
 */
export interface CallbackWaiting {
  ticketId: string
  /** "CLZ-1042" */
  number: string
  status: TicketStatus
  askedAt: string
  /** By when to call: 10 am India time after they asked (asked before 10: that day's 10 am) */
  dueAt: string
  /** Due by the time the list was read */
  overdue: boolean
  /** The salon they own now; null when they no longer own one */
  shopId: string | null
  salonName: string | null
  /** Their sign-in number, "98480 12345"; null for a deleted account */
  phone: string | null
  /** Their name, or "Deleted account" */
  requester: string
  assigneeId: string | null
  assigneeName: string | null
  /** The tries nobody answered, each marked No answer (0 / null); missing from an older backend */
  attempts?: number
  lastAttemptAt?: string | null
}

/**
 * GET /admin/tickets/{id}/shop-plan (backend e42a052, Deepak's 1): the salon the ticket's person works in, its plan
 * and payments, read only, for support. 404 when the ticket isn't theirs, 404 SALON_NOT_FOUND when the person works in
 * no salon.
 */
export interface TicketShopPlan {
  shopName: string
  /** The ticket person's role there */
  role: 'OWNER' | 'HELPER' | 'BARBER'
  /** In effect now: START, GROW or PRO */
  plan: string
  /** That plan's, in rupees; in the free trial its AutoPay's price when autoPay is ON, else 0 (backend ac92b3f) */
  pricePerMonth: number
  state: 'NONE' | 'TRIAL' | 'PAID' | 'AUTOPAY' | 'GRACE' | 'HIDDEN'
  trialEndsAt: string | null
  paidUntil: string | null
  autoPay: 'ON' | 'STOP_PENDING' | 'OFF'
  paysWith: 'RAZORPAY' | 'GOOGLE_PLAY' | null
  /** How that AutoPay is paid (backend 10963e6); null when not known or no AutoPay; missing from an older backend */
  autoPayMethod?: 'CARD' | 'UPI' | 'NETBANKING' | 'GOOGLE_PLAY' | null
  /** A plan change waiting: to which plan and from when (null: at the next payment); missing from an older backend */
  planChangeWaiting?: { to: string; from: string | null } | null
  lastPayment: { paidAt: string; status: 'PAID' | 'REFUNDING' | 'REFUNDED'; test: boolean } | null
  /**
   * The salon's AutoPay couldn't take a payment, as the owner's screen's autoPayFailed (backend 7bc8a4e): Razorpay
   * retrying or given up, a charge over a day overdue, Google Play retrying a renewal. autoPay is then OFF or
   * STOP_PENDING. Missing from an older backend.
   */
  autoPayFailed?: boolean
  /**
   * Where that AutoPay failed (backend 823f1d6), only with autoPayFailed: GOOGLE_PLAY (Google retrying its renewal) or
   * Razorpay's method; null otherwise, or when Razorpay's method isn't known. Missing from an older backend.
   */
  failedWith?: 'GOOGLE_PLAY' | 'RAZORPAY_UPI' | 'RAZORPAY_CARD' | 'RAZORPAY_NETBANKING' | null
}

/** One WhatsApp message we sent or will send (TicketService.Delivery). */
export interface WhatsAppDelivery {
  id: string
  /** ACK: the "Got it" reply. REPLY: the words. FILE: one file. */
  kind: 'ACK' | 'REPLY' | 'FILE'
  fileId: string | null
  /** HELD: waits for them to answer the template (or write again). FAILED: not delivered (Try again). */
  status: 'PENDING' | 'HELD' | 'SENT' | 'DELIVERED' | 'READ' | 'FAILED' | 'CANCELLED' | 'EXPIRED'
  /** Why it failed: META_ and Meta's code, HTTP_ and a status, NO_ANSWER, TEMPLATE_... */
  error: string | null
  sentAt: string | null
}

/** A ticket's WhatsApp side (TicketService.WhatsApp). */
export interface TicketWhatsApp {
  /** The number they wrote from; null once their account was deleted or the number forgotten. */
  phone: string | null
  /** The number asked not to get WhatsApp messages from us (STOP, or support set it). */
  optedOut?: boolean
  /** Until when a reply goes as a normal WhatsApp message (24 hours from their newest); null: closed. */
  windowOpenUntil: string | null
  /** The template for replies outside the window is set on the server. */
  templateReady: boolean
  waiting: number
  failed: number
  /** Messages not tied to a reply (the "Got it"). */
  other: WhatsAppDelivery[]
}

export interface TicketMessage {
  seq: number
  /** IN: from the person. OUT: our reply. NOTE: support's internal note (an email from another address about this ticket; never shown to them). */
  direction: 'IN' | 'OUT' | 'NOTE'
  author: string
  body: string
  /** Files an email had that weren't brought in (old emailed tickets only; not shown). */
  attachments: number
  /** False for an old email (source EMAIL) whose sender wasn't proven: shown as "sender not proven". */
  senderVerified: boolean
  at: string
  /** Photos, videos and PDFs sent with it in the apps or with a reply. Missing from a backend before round 4a. */
  files?: MessageFile[]
  /** It came by WhatsApp (IN), or the owner typed it in the WhatsApp Business app (OUT). */
  whatsapp?: boolean
  /** Our reply's WhatsApp messages (its words and files), with how far each got. */
  whatsappDeliveries?: WhatsAppDelivery[]
  /** The app screen it was written from (a key such as "bookings/sb12"): shown as "Opened from: Customer app → Booking SB12". Missing before V114. */
  about?: string | null
  /** The app that screen is in (CUSTOMER or PARTNER); null or missing for older messages (named from the ticket's source). Since V116. */
  aboutApp?: 'CUSTOMER' | 'PARTNER' | null
  /** "Move to a new ticket" may be offered: their own message (an account's, or proven), not the first. Missing before V115 (then: theirs and not the first). */
  movable?: boolean
  /** How they'd be told it moved: WHATSAPP, EMAIL (and their app), APP or BY_HAND. */
  moveVia?: 'WHATSAPP' | 'EMAIL' | 'APP' | 'BY_HAND' | null
  /** The quick choice tapped with it in the support chat; null for none. Missing before round 2026-12. */
  topic?: SupportTopic | null
  /** The visit they picked with it; null for none. Missing before round 2026-12. */
  visit?: SupportVisit | null
}

/** GET /admin/tickets/{id}/messages?before=: the 100 messages before a seq, oldest first. */
export interface TicketMessagePage {
  messages: TicketMessage[]
  /** There are more before these */
  olderMessages: boolean
}

/** A file on a ticket message (a photo, video or PDF shown; any other kind only downloaded). */
export interface MessageFile {
  id: string
  contentType: string
  sizeBytes: number
  name: string | null
  /** Opens it for at least 15 minutes (a file of a kind we don't show: downloads it); null once removed */
  url: string | null
  /** Saves it under its name; null once removed */
  downloadUrl?: string | null
  /** Deleted (6 months after the ticket was resolved, or the person deleted their account) */
  removed: boolean
  /** How long a voice message plays; null for every other file. Missing before round 2026-12. */
  durationSeconds?: number | null
  /** With `removed`: our team locked it away, nobody opens it. */
  locked?: boolean
}

export interface TicketEvent {
  event: string
  /** null = the system */
  actor: string | null
  detail: string | null
  at: string
}

/** One module's facts about the person (Account, Business, Latest bookings). */
export interface ProfileSection {
  order: number
  title: string
  lines: string[]
}

/** GET /admin/tickets/{id} */
export interface RequesterShop {
  role: 'OWNER' | 'HELPER' | 'BARBER'
  shopId: string
  shopCode: number
  salonName: string
  shopType: 'SALON' | 'KIRANA'
}

export interface TicketDetail {
  ticket: TicketSummary
  requesterId: string | null
  /** The language the person reads (their saved app language); null if not chosen or no account. */
  requesterLanguage?: Language | null
  /** Where replies go; null once they deleted their account. */
  requesterEmail: string | null
  /**
   * The business of the account that was signed in when the ticket was written (backend dd14c882); null without one, for
   * email, WhatsApp and tickets made by hand, and for a deleted account. The only thing a link to a salon is made from.
   */
  requesterShop?: RequesterShop | null
  messages: TicketMessage[]
  events: TicketEvent[]
  /** Empty for an email from an unknown address. */
  profile: ProfileSection[]
  earlierTickets: number
  emailsWaiting: number
  emailsFailed: number
  /** Send it back with a reply (409 NEW_MESSAGE if they wrote after it). */
  lastIncomingSeq: number
  /** Send it back with a reassignment (409 TICKET_CHANGED). */
  version: number
  /** False for an old emailed ticket (source EMAIL) whose sender wasn't proven: the "couldn't prove" banner shows. */
  senderVerified: boolean
  /**
   * Where a reply goes now: WHATSAPP, EMAIL, APP (only in their app), BY_HAND (kept on the ticket only: support emails
   * or calls them), or null: nowhere (close it). Missing before WhatsApp tickets: by email when there is an address.
   */
  replyVia?: ReplyVia | null
  /** Null when nobody wrote on it from WhatsApp. */
  whatsapp?: TicketWhatsApp | null
  /**
   * The profile is the account with this phone number, matched by the number alone: the WhatsApp number they wrote
   * from, or the phone given in an email support made into a ticket.
   */
  matchedByWhatsApp?: boolean
  /**
   * A ticket made by hand with a phone: whether support confirmed it is their own (false: not linked to
   * any account, nothing sent to it until a WhatsApp from it names the ticket's CLZ number); null or missing otherwise.
   */
  phoneConfirmed?: boolean | null
  /** BY_HAND: the acknowledgement to copy and send (English first, then their language when known); null otherwise. */
  manualAck?: ManualAck[] | null
  /** There are messages before the (newest 100) ones here. Missing before round 2026-12: all are here. */
  olderMessages?: boolean
}

/** The acknowledgement support sends by hand, in one language. */
export interface ManualAck {
  /** "en", "hi", "te", ... */
  language: string
  /** To send by email (asks them to reply keeping the ticket number in the subject). */
  text: string
  /** For a call or a letter: without "reply to this email" (missing from an older backend). */
  callText?: string
}

export type ReplyVia = 'WHATSAPP' | 'EMAIL' | 'APP' | 'BY_HAND'

/** POST /admin/tickets/from-email: "New ticket by hand". */
export interface TicketFromEmail {
  /** Made when the form opens: the same form sent twice is one ticket. */
  requestId: string
  /** Their email address; null when they gave only a mobile number (one of the two is required). */
  email: string | null
  /** An Indian mobile they gave; null: none. */
  phone: string | null
  /** "I've confirmed this is their own number": only then is the ticket linked to that phone's account and answered on WhatsApp. */
  phoneConfirmed: boolean
  name: string
  /** Empty: the email's first words. */
  subject: string
  message: string
  /** "When it came in" (ISO): the ticket's start; its 24 hours and its Due by count from it. Not in the future, at most 7 days back. */
  arrivedAt: string
  fileIds: string[]
}

/** POST /admin/tickets/{id}/from-email: "Add to CLZ-1042 as their message". */
export interface TicketAddEmail {
  /** Their message only when this is the address on the ticket; otherwise support's internal note. */
  email: string
  message: string
  arrivedAt: string
  fileIds: string[]
}

/** GET /admin/tickets/whatsapp: is WhatsApp on and linked; events given up on (super admins). */
export interface WhatsAppHealth {
  enabled: boolean
  /** When Meta reported the support number disconnected; null while linked. */
  disconnectedAt: string | null
  disconnectEvent: string | null
  failedEvents: number
}

/** GET /admin/tickets/counts: for the menu badge. */
/** GET /admin/tickets/away: a support person who is away (leave, sick), and since when. */
export interface AwayEntry {
  userId: string
  since: string
}

/** PUT /admin/tickets/away/{userId}: their open tickets given to others (marked away), and what stayed. */
export interface AwayChange {
  away: boolean
  moved: number
  stayed: number
}

export interface TicketCounts {
  mineOpen: number
  unassigned: number
  /** Not resolved and close to the promised day (yours; a super admin's: everyone's). Missing before WhatsApp tickets. */
  dueSoon?: number
  /** Not resolved, past the promised day. */
  overdue?: number
  /** "Tell them yourself": not resolved, with an acknowledgement or "we moved your message" to send by hand. Missing before V115. */
  toTell?: number
  /** Of those, past their 24 hours: the count turns red ("3 late"). Missing before this round. */
  toTellLate?: number
  /** Call-backs waiting, in the same scope as the other counts (backend PR #152); missing from an older backend */
  callbacksWaiting?: number
  /** Of those, due now or past */
  callbacksOverdue?: number
}

/** GET /admin/tickets/stats (super admins) */
export interface TicketStats {
  people: Array<{ userId: string; name: string; support: boolean; open: number; waiting: number; resolved: number }>
  unassigned: number
}

/**
 * A salon's subscription (GET /admin/shops/{id}/subscription, SubscriptionService.View): ₹500 a month after a 30-day
 * free trial from its first approval.
 */
export interface SalonSubscription {
  /** NONE (not approved yet), AUTOPAY, TRIAL, PAID (paid up, AutoPay off), GRACE (ended, 3 days to pay), HIDDEN */
  state: 'NONE' | 'AUTOPAY' | 'TRIAL' | 'PAID' | 'GRACE' | 'HIDDEN'
  trialEndsAt: string | null
  paidUntil: string | null
  accessUntil: string | null
  hiddenFrom: string | null
  razorpayStatus: string | null
  pricePerMonth: number
  /** Whether lapsed salons are really hidden (SUBSCRIPTIONS_ENFORCED) */
  enforced: boolean
  paymentsReady: boolean
  testMode: boolean
  /** The last AutoPay charge failed or is overdue */
  autoPayFailed?: boolean
  /** Its owner is an OTP test account: a super admin may end its trial (Razorpay's review) */
  testSalon?: boolean
  /** AutoPay runs through Google Play (bought in the Play Store app): changed or stopped in the Play Store */
  googlePlay?: boolean
  /** The plans (Grow/Pro backend); missing from an older backend */
  plans?: SalonPlans | null
  /**
   * The cancel was asked of Razorpay and it hasn't confirmed yet (tried again until it does): on the Stop AutoPay
   * answer and on GET …/subscription (backend #124, M3; also after a closing). Missing from an older backend.
   */
  autoPayStopPending?: boolean
  /** Until Google confirms a Google Play stop (backend e42a052, A2). Missing from an older backend. */
  googlePlayStopPending?: boolean
}

/**
 * POST /admin/shops/{id}/subscription/check-payment (SubscriptionService.PaymentCheck, backend #117): the salon's paid
 * invoices read back from Razorpay (the latest 100), those applied now (a lost webhook's), and the subscription after.
 */
export interface PaymentCheck {
  paidInvoices: number
  applied: AppliedPayment[]
  subscription: SalonSubscription
  /** The AutoPays Razorpay doesn't know (normally none); missing from an older backend */
  notAtRazorpay?: string[]
}

/** One missed payment applied: its webhook's answer (UPDATED, CREDITED, REFUNDING, DUPLICATE…). */
export interface AppliedPayment {
  paymentId: string
  periodEnd: string | null
  result: string
}

/** GET /admin/subscriptions/waiting: the More menu's alert (super admins). */
export interface SubscriptionsWaiting {
  failingRefunds: number
  /**
   * AutoPay cancels Razorpay hasn't confirmed after 3 tries or an hour: they may still charge (backend #124, M3).
   * Missing from an older backend.
   */
  cancelsStuck?: number
  /** Payment items only a person can finish (the By hand list, backend #155); missing from an older backend */
  byHand?: number
}

/** The kinds of By hand items (SubscriptionAdmin.ByHandItem.kind, backend #155). */
export type ByHandKind =
  | 'CAPTURE_FAILED'
  | 'PLAY_ORDER_REFUND_FAILED'
  | 'PLAY_REFUND_REPORT'
  | 'PLAY_REPORT'
  | 'CHARGE_NO_SALON'
  | 'CHARGE_GONE_SHOP_UNKNOWN'
  | 'CHARGE_CLOSED_NO_PAYMENT'
  | 'PLAY_DROP_NO_REASON'
  | 'PAID_FOR_FREE_DAYS'

/**
 * GET /admin/subscriptions/by-hand (SubscriptionAdmin.ByHandItem, backend #155): a payment item only a person can
 * finish, oldest first. kind and refId name it (its actions' path).
 */
export interface ByHandItem {
  kind: ByHandKind | string
  refId: string
  /** The salon, when known */
  shopId: string | null
  shopName: string | null
  /** Its state where it is kept: FAILED, REFUSED, NO_STATE, LATE (a Play report pending over 20 hours), OPEN */
  status: string
  since: string
  /** An id to find it by (Razorpay's order, Google's transaction…); null when none */
  detail: string | null
  /** What a person does, in plain words (the backend's) */
  todo: string
  /** DONE, and RESEND for Google Play reports */
  actions: Array<'DONE' | 'RESEND' | string>
}

/**
 * GET /admin/subscriptions/refunds/failing (SubscriptionAdmin.FailingRefund, backend #117): a salon plan's refund not
 * made yet that Razorpay failed at least once, or that was tried 3 times. Newest first, at most 200.
 */
export interface SubscriptionRefundFailing {
  paymentId: string
  shopId: string
  shopName: string
  amountPaise: number
  /** SAME_MONTH (paid twice for one month) or LATE_DIFFERENCE (a plan change's difference paid too late) */
  reason: string
  attempts: number
  failures: number
  createdAt: string
  lastTriedAt: string | null
  /**
   * Part-paid (backend 36352fb, V247): what a refund made in Razorpay's dashboard already covers; null unless it covers
   * only part (the row stays until Razorpay's refunds cover it all). Missing from an older backend.
   */
  paidElsewherePaise?: number | null
  /** amountPaise less paidElsewherePaise */
  remainingPaise?: number
  /** The step for support, in the backend's words ("Part-paid: … Refund the remaining ₹… in Razorpay's dashboard…") */
  todo?: string
}

/** A salon's plan (SubscriptionService.PlansView: the fields the admin shows). */
export interface SalonPlans {
  /** The plan in effect now: START, GROW or PRO (the free trial is PRO from 18 Dec 2026, backend ac92b3f) */
  plan: string
  /** The free trial's plan: PRO */
  trialPlan?: string | null
  /** The plans on sale and their monthly prices in rupees (a plan without its Razorpay plan isn't listed) */
  prices?: Record<string, number>
  /** The plan the next AutoPay charge is on; null without AutoPay */
  autoPayPlan?: string | null
  /** A lower plan the salon moves to at the next payment, from scheduledFrom; null when none */
  scheduledPlan?: string | null
  scheduledFrom?: string | null
  /** A plan change waiting (being paid, approved or confirmed); null when none */
  change?: PlanChangeWaiting | null
}

/** PlanChanges.Waiting: OPEN (started, the difference not paid), PAID (paid, the new AutoPay to approve), APPROVED. */
export interface PlanChangeWaiting {
  id: string
  plan: string
  status: string
  amountRupees: number
  from: string | null
  approveBy: string | null
  startedAt: string
  /** A card's AutoPay changed in place (no new approval) */
  card: boolean
}


/** The two Play Store apps (App releases page). */
export type AppName = 'partner' | 'customer'

/** Per app: who must update, and which app version Google has approved (AdminAppReleasesController.SettingsView). */
export interface AppUpdateSettings {
  /** Older app versions see "Please update to continue"; null: none have to */
  minVersionCode: number | null
  /** The newest version live on the Play Store; newer ones (in Google's review) get no screen updates */
  storeVersionCode: number | null
  /** Send back when saving (409 SETTINGS_CHANGED if another super admin saved meanwhile) */
  version: number
  changedAt: string | null
  changedByName: string | null
}

export type AppReleaseStatus = 'UPLOADING' | 'LIVE' | 'PULLED'

/** One screen release sent by CI after a merge (AdminAppReleasesController.ReleaseView). */
export interface AppRelease {
  /** The CI run's number: the same as the versionCode of that run's APK */
  build: number
  nativeLevel: number
  versionName: string
  commitSha: string
  sizeBytes: number
  status: AppReleaseStatus
  createdAt: string
  publishedAt: string | null
  changedAt: string | null
  changedByName: string | null
  /** Open phones show "A fix for the app is ready" with Restart once they have it */
  urgent: boolean
  /** What it fixes (only when urgent) */
  urgentNote: string | null
  urgentAt: string | null
  /** The super admin who marked it; null when CI did (a PR titled "[urgent] …") */
  urgentByName: string | null
}

export interface AppReleasePage {
  settings: AppUpdateSettings
  releases: AppRelease[]
  more: boolean
}

// ---- Analytics (super admins only) -----------------------------------------------------------------------------

export type PaymentSource = 'WEBSITE' | 'APP_RAZORPAY' | 'GOOGLE_PLAY'

/** One month's money (for one source, or all: source null), in paise. Google's fee is an estimate. */
export interface Money {
  source: PaymentSource | null
  payments: number
  salons: number
  grossPaise: number
  refundsPaise: number
  refundCount: number
  razorpayFeePaise: number
  googleFeeEstimatePaise: number
  netPaise: number
}

export interface MoneyMonth {
  /** yyyy-MM, India's month */
  month: string
  total: Money
  bySource: Money[]
}

export interface FeeSettings {
  /** basis points: 1500 = 15% */
  playFeeBps: number
  userChoiceFeeBps: number
  version: number
  changedAt: string | null
  changedByName: string | null
}

export interface MoneyView {
  months: MoneyMonth[]
  recurring: { salons: number; monthlyPaise: number; bySource: { source: PaymentSource; salons: number; monthlyPaise: number }[] }
  fees: FeeSettings
}

export interface AnalyticsSalonLine {
  shopId: string
  name: string
  area: string | null
  pincode: string | null
  /** when its free or paid time ends */
  ends: string
  state: 'TRIAL' | 'PAYING' | 'GRACE' | 'LAPSED'
  source: PaymentSource
}

export interface SubscriptionsView {
  trial: number
  trialWithAutoPay: number
  paying: number
  payingBySource: { source: PaymentSource; salons: number; renewing: number }[]
  grace: number
  lapsed: number
  paymentProblems: number
  months: { month: string; firstPayments: number; stopped: number }[]
  trialsEnding: AnalyticsSalonLine[]
  problems: AnalyticsSalonLine[]
}

/** A daily total: day (yyyy-MM-dd), what it is split by (a role, a pincode, an hour, "CUSTOMER:APP"…), the count. */
export interface Point {
  day: string
  dim: string
  value: number
}

export interface PeopleView {
  from: string
  to: string
  accounts: Point[]
  salons: Point[]
  salonsEverApproved: number
  signups: Point[]
  salonsRegistered: Point[]
  salonsApproved: Point[]
  approvalHoursMedian: number | null
  activeDay: Point[]
  activeToday: Point[]
  activeWeek: Point[]
  activeMonth: Point[]
}

export interface BookingsView {
  from: string
  to: string
  pincode: string | null
  created: Point[]
  visits: Point[]
  visitsByStatus: Point[]
  busiestHours: Point[]
  topAreas: Point[]
}

export interface SalonUse {
  shopId: string
  name: string
  area: string | null
  pincode: string | null
  status: string
  lastActiveDay: string | null
  bookings30d: number
  completed30d: number
  walkIns30d: number
  noShows30d: number
  services: number
  staff: number
  pictures: number
}

export interface SalonsView {
  salons: SalonUse[]
  more: boolean
  quietSalons: number
}

export interface VersionsView {
  today: string
  days: { day: string; app: AppName; versionCode: number; store: boolean; phones: number }[]
}

// ---------- leads (salons found on the map) ----------

export type LeadStatus = 'NEW' | 'NO_ANSWER' | 'CALLED' | 'VISITED' | 'INTERESTED' | 'NOT_INTERESTED'
export type LeadKind =
  | 'LADIES_PARLOUR'
  | 'UNISEX_SALON'
  | 'MENS_SALON'
  | 'BRIDAL_MAKEUP'
  | 'MEHENDI'
  | 'SPA_MASSAGE'
  | 'NAIL_LASH'
  | 'SKIN_HAIR_CLINIC'
  | 'TATTOO'
  | 'COSMETICS_SHOP'
  | 'OTHER'
export type LeadPriority = 'HIGH' | 'MEDIUM' | 'LOW'

export interface LeadPerson {
  id: string
  /** Null when they have no name yet, or left the team. */
  name: string | null
}

/** A city (all areas of its districts: Hyderabad is India Post's Hyderabad, Medchal Malkajgiri and Ranga Reddy) or a district. */
export type PlaceKind = 'CITY' | 'DISTRICT'

export interface LeadDistrict {
  kind: PlaceKind
  /** Its name (a city's too: "Hyderabad"). */
  district: string
  state: string
  pincodes: number
  /** A city's districts; a district: itself. */
  districts: string[]
  /** What matched when it wasn't its name: "Bangalore", "500087 · JJ Nagar Colony", "Yapral (500087)". */
  matched: string | null
  /** The area that matched: ticked when it's picked. */
  pincode: string | null
}

export interface LeadArea {
  pincode: string
  places: string
  /** India Post's district it's filed under (shown in a city: "Medchal Malkajgiri"). */
  district: string
  /** The signed-in field agent covers this pincode. */
  mine: boolean
  /** India Post has a point for it (one without may still be on Mapbox). */
  onMap: boolean
  contacted: number
  interested: number
  signedUp: number
  onClozest: number
}

export interface LeadAreas {
  kind: PlaceKind
  district: string
  state: string
  districts: string[]
  areas: LeadArea[]
}

export interface Lead {
  status: LeadStatus
  note: string
  assignedTo: LeadPerson | null
  followUpOn: string | null
  whatsappOk: boolean
  whatsappOkAt: string | null
  whatsappOkBy: LeadPerson | null
  signedUpAt: string | null
  creditedTo: LeadPerson | null
  version: number
  updatedAt: string | null
  updatedBy: LeadPerson | null
  /** When its details were forgotten (DPDP); null if they weren't. Missing from older backends. */
  forgottenAt?: string | null
  /**
   * ASKED: the business asked us to forget it: don't contact it, it can't be saved again. INACTIVE: nobody worked on it
   * for a year, so its details were cleared: saving it again starts afresh. Null if not forgotten.
   */
  forgottenReason?: 'ASKED' | 'INACTIVE' | null
}

/** A Clozest salon; shopId only for super admins. */
export interface LeadClozest {
  shopId: string | null
  name: string
  status: ShopStatus
}

export interface LeadShop {
  mapboxId: string
  name: string
  address: string | null
  latitude: number
  longitude: number
  pincode: string
  /** False: a lead the team contacted that the map didn't list this time (its saved details). */
  onMapbox: boolean
  kind: LeadKind
  chain: boolean
  score: number
  priority: LeadPriority
  /** 10 digits for a mobile number, else as the map has it. */
  phone: string | null
  website: string | null
  hours: { days: number; opens: string; closes: string; late: boolean } | null
  lead: Lead | null
  clozest: LeadClozest | null
  /** Proof that `phone` is this business's own: sent back when bringing the area up to date. Null without a mobile. */
  matchKey?: string | null
  /** Added to the area by an update while the page was open (a lead a teammate saved): not from this search. */
  addedLive?: boolean
}

export interface LeadSalon {
  shopId: string | null
  name: string
  status: ShopStatus
  latitude: number
  longitude: number
}

export interface LeadUsage {
  month: string
  used: number
  cap: number
}

export interface LeadScan {
  pincode: string
  places: string
  district: string
  state: string
  shops: LeadShop[]
  clozestOnly: LeadSalon[]
  requests: number
  partial: boolean
  capReached: boolean
  usage: LeadUsage
  /**
   * Up to when this answer is current (the server's time, a little before it answered): the next check for changes
   * asks from here. Missing on areas saved before checks existed.
   */
  asOf?: string
}

/** Which searched areas changed (a lead saved or signed up, a Clozest salon registered or changed): POST /changes. */
export interface LeadChanges {
  /** The next `since` for every area not listed. */
  asOf: string
  areas: { pincode: string; changedAt: string }[]
}

/** A business the page shows, sent to bring its area up to date. */
export interface LeadSeen {
  mapboxId: string
  name: string
  latitude: number | null
  longitude: number | null
  phone: string | null
  /** The scan's key for `phone`: without it the phone isn't used for matching. */
  matchKey: string | null
}

/** One area as it is now (POST /refresh/{pincode}): no map search. */
export interface LeadAreaStatus {
  pincode: string
  /** Each business sent: its lead and Clozest salon now. */
  shops: { mapboxId: string; lead: Lead | null; clozest: LeadClozest | null }[]
  /** Contacted leads there the page didn't send (a teammate's), as a scan lists them. */
  saved: LeadShop[]
  clozestOnly: LeadSalon[]
  asOf: string
}

export interface LeadIn {
  status: LeadStatus
  note: string
  assignedTo: string | null
  followUpOn: string | null
  whatsappOk: boolean
  pincode: string
  name: string | null
  phone: string | null
  latitude: number | null
  longitude: number | null
  /** The version shown; null for a lead not saved yet. */
  version: number | null
}

export interface LeadEvent {
  at: string
  by: LeadPerson | null
  field: 'STATUS' | 'NOTE' | 'ASSIGNED' | 'FOLLOW_UP' | 'WHATSAPP' | 'PHONE' | 'SIGNED_UP' | 'FORGOTTEN'
  oldValue: string | null
  newValue: string | null
}

export interface LeadDue {
  mapboxId: string
  name: string | null
  phone: string | null
  latitude: number | null
  longitude: number | null
  pincode: string
  places: string
  status: LeadStatus
  followUpOn: string | null
  note: string
  assignedTo: LeadPerson | null
  whatsappOk: boolean
  version: number
  /** When it was last worked (My leads' order; with mapboxId, the next page's cursor). Missing from an older backend. */
  updatedAt?: string
}

export interface LeadFunnel {
  kind: PlaceKind
  district: string
  state: string
  areas: { pincode: string; places: string; touched: number; contacted: number; interested: number; notInterested: number; signedUp: number }[]
  people: { person: LeadPerson; assigned: number; contacted: number; interested: number; signedUp: number }[]
}

// ---------- kirana admin (KiranaAdminController: StockResponses, OrderResponses) ----------

/** One of a review's two items, and how many shops say the barcode is it (StockResponses.ReviewItem). */
export interface KiranaReviewItem {
  id: string
  name: string
  brand: string | null
  size: string | null
  mrpPaise: number | null
  shops: number
}

/** CONFLICT (shops disagree), CORRECTION (a shop corrected a trusted link), IMPORT (a product master's row clashes). */
export type KiranaReviewKind = 'CONFLICT' | 'CORRECTION' | 'IMPORT'

/** A barcode for the team to decide (StockResponses.ReviewView): `item` is what the catalogue says now. */
export interface KiranaReview {
  id: string
  code: string
  kind: KiranaReviewKind
  item: KiranaReviewItem | null
  other: KiranaReviewItem | null
  shopName: string | null
  note: string | null
  createdAt: string
}

/** POST /admin/kirana/catalogue/reviews/{id} (StockRequests.ReviewDecision). */
export interface KiranaReviewDecision {
  itemId: string
}

/** A row the import left out, and why (StockResponses.ImportProblem); `line` counts the header as line 1. */
export interface KiranaImportProblem {
  line: number
  problem: string
}

/** What an import did (StockResponses.ImportResult): `problems` are the first 200, `problemCount` all of them. */
export interface KiranaImportResult {
  rows: number
  added: number
  confirmed: number
  reviews: number
  problems: KiranaImportProblem[]
  problemCount: number
}

export type Gs1Status = 'WAITING' | 'FOUND' | 'NOT_FOUND' | 'REFUSED'

/** A GS1 DataKart lookup (StockResponses.Gs1LookupView): CODE a barcode's picture, NAME a product without one. */
export interface Gs1Lookup {
  id: string
  kind: 'CODE' | 'NAME'
  code: string | null
  status: Gs1Status
  note: string | null
  tries: number
  shopId: string | null
  shopName: string | null
  productId: string | null
  productName: string | null
  itemName: string | null
  updatedAt: string
}

/** GET /admin/kirana/gs1: 50 a page, newest change first; `counts` are of every lookup; `next` null on the last page. */
export interface Gs1Page {
  counts: Partial<Record<Gs1Status, number>>
  switchedOn: boolean
  items: Gs1Lookup[]
  next: string | null
}

/** A day of scanning over every shop (StockResponses.ScanStatsView); unknownRate 0 to 1. */
export interface ScanStatsDay {
  day: string
  shops: number
  scans: number
  unknown: number
  unknownRate: number
  sure: number
  picked: number
  created: number
}

/** A shared catalogue item (OrderResponses.CatalogueView); pack and trusted are for a shop's scan (null here). */
export interface CatalogueItem {
  id: string
  name: string
  brand: string | null
  size: string | null
  unit: 'PIECE' | 'KG'
  mrpPaise: number | null
  category: string | null
  pack: number | null
  codes: string[]
  version: number
  updatedAt: string
  trusted: boolean | null
  photoFileId: string | null
  photoUrl: string | null
}

/** GET /admin/kirana/catalogue: 50 a page by name; `next` null on the last page. */
export interface CataloguePage {
  items: CatalogueItem[]
  next: string | null
}

/**
 * PATCH /admin/kirana/catalogue/{id} (OrderRequests.CatalogueEdit): a field left out is kept; "" clears brand, size
 * or category. MRP can be changed, not removed.
 */
export interface CatalogueEdit {
  version: number
  name?: string
  brand?: string
  size?: string
  mrpPaise?: number
  category?: string
}

/** A shop's FSSAI certificate as the owner sees it (OrderResponses.FssaiView). */
export interface FssaiView {
  number: string | null
  fileId: string | null
  status: 'NONE' | 'CHECKING' | 'VERIFIED' | 'REJECTED'
  reason: string | null
  validUntil: string | null
  currentValidUntil: string | null
  checkedAt: string | null
}

/** A certificate waiting for a person, or refused (OrderResponses.FssaiCheckView). */
export interface FssaiCheck {
  shopId: string
  shopName: string
  number: string | null
  fileId: string | null
  status: 'CHECKING' | 'REJECTED'
  reason: string | null
  tries: number
  checkedAt: string | null
  /** During a renewal: the day the shop's earlier licence (and its orders) ends; null once past. */
  keptUntil: string | null
}

/** POST /admin/kirana/shops/{shopId}/fssai (OrderRequests.FssaiDecision). */
export interface FssaiDecision {
  verified: boolean
  reason?: string
  validUntil?: string
  endCurrent?: boolean
  /** The certificate and status the list showed: a new one, or another admin's decision meanwhile, is 409 FSSAI_CHANGED. */
  fileId: string
  status: FssaiCheck['status']
}

export type OpenOrderStatus = 'PLACED' | 'ACCEPTED' | 'PACKED' | 'OUT_FOR_DELIVERY'

/** A paid order still open 2 hours after it was placed (OrderResponses.OpenOrderView). */
export interface OpenOrder {
  id: string
  orderNo: number
  shopId: string
  shopName: string
  shopPhone: string | null
  status: OpenOrderStatus
  placedAt: string
}

/** A shop's UPI ID changed after approval, waiting for the field team (OrderResponses.UpiRecheckView). */
export interface UpiRecheck {
  shopId: string
  shopName: string
  /** The ID now; null when the shop has none (nothing to check: payouts stay on hold). */
  upiId: string | null
  /** The one it replaced (the last one the team checked); null if none was kept. */
  previousId: string | null
  /** The owner's phone, to call. */
  ownerPhone: string | null
  /** When it was changed (the last change). */
  changedAt: string
}

/** A refund Razorpay refused (OrderResponses.FailedRefundView). */
export interface FailedRefund {
  id: string
  checkoutId: string
  amountPaise: number
  reason: string
  failure: string | null
  updatedAt: string
  /** Its order's number, or every order's of the checkout ("1042, 1043"). */
  orderNos: string | null
  shopNames: string | null
  /** The customer's phone (null once their account is deleted). */
  customerPhone: string | null
  /** The Razorpay payment it was meant to go back to. */
  paymentId: string | null
}

export type PayoutStatus = 'SENDING' | 'SENT' | 'PROCESSED' | 'FAILED' | 'REVERSED'

/** A payout to a shop's UPI ID (OrderResponses.AdminPayoutView). */
export interface AdminPayout {
  id: string
  shopId: string
  shopName: string
  amountPaise: number
  upiId: string
  status: PayoutStatus
  failure: string | null
  updatedAt: string
  /** Sent again already: its earnings go into a later payout. */
  sentAgain: boolean
  /** The shop's UPI ID now (a payout sent again goes to it). */
  currentUpiId: string | null
  /** That ID waits for the field team's check: nothing is paid to it before. */
  upiRecheck: boolean
}

/** What waits on the kirana screens for this person (KiranaWaitingView); null where a field agent has no such screen. */
export interface KiranaWaiting {
  openOrders: number
  upiChecks: number
  fssaiToCheck: number | null
  failedRefunds: number | null
  failedPayouts: number | null
}

/** GET /admin/whatsapp/holds (super admins, WhatsAppPauses.Held): a salon whose thank-yous the safety brake holds. */
export interface WhatsAppHold {
  shopId: string
  /** The India day (YYYY-MM-DD) whose new yeses went over the limit. */
  day: string
  /** New WhatsApp yeses at the salon that day. */
  yeses: number
  /** Since when the salon's thank-yous wait. */
  heldAt: string
}

/*
 * Salons' own cards (backend AdminSalonCardController; support people and super admins). A card is what goes out with a
 * salon's next-visit reminder or birthday wish: a ready design or the owner's own picture (design 0), words, a link.
 */
export type CardKind = 'NEXT_VISIT' | 'BIRTHDAY'
export type CardOffReason = 'PICTURE' | 'WORDS' | 'LINK' | 'RULES'
export type CardPart = 'PICTURE' | 'WORDS'

export interface TeamCard {
  id: string
  shopId: string
  salonName: string
  shopCode: number
  kind: CardKind
  design: number
  /** A ready line's code; null with his own words, or none. */
  line: string | null
  words: string | null
  photoUrl: string | null
  madeWithAi: boolean
  /** Cards have had no link since the ads went (backend V308): always null. */
  link: null
  /** The salon's card of this kind now; false: an earlier one, still in messages sent. */
  current: boolean
  /** The owner has it on. */
  on: boolean
  createdAt: string
  takenOff: { at: string; reason: CardOffReason } | null
  /** How many people told us about it; never who. */
  reports: number
  lastReportAt: string | null
  /** When our team last said "It's fine"; an older backend doesn't send it. */
  fineAt?: string | null
  /** Since when nobody sees it, until we decide; an older backend doesn't send it. */
  hiddenAt?: string | null
}

/** A page of the cards waiting for our look: `total` is all of them. */
export interface TeamCardPage {
  cards: TeamCard[]
  total: number
  page: number
  perPage: number
}

/** A card's own picture or words the check left to our team. */
export interface TeamCheck {
  id: string
  shopId: string
  salonName: string
  shopCode: number
  kind: CardKind
  why: 'ASKED' | 'NO_ANSWER' | 'SPEAKS' | 'TAKEN_OFF' | 'QR_CODE' | 'HIDDEN' | 'CHILD_SEEN'
  /** What the check said, when the owner asked us to look again. */
  refused: { part: CardPart; reason: string } | null
  /** The parts to look at; the others were fine before. */
  checked: CardPart[]
  photoUrl: string | null
  /** Nobody has looked, or it was found indecent, violent or unsure: photoUrl is null until it is asked for. */
  hidden: boolean
  words: string | null
  madeWithAi: boolean
  createdAt: string
  since: string
}

/** A salon that can't add own pictures or words until we allow it again. */
export interface StoppedCardSalon {
  shopId: string
  salonName: string
  shopCode: number
  refusals: number
  /** One of its pictures is locked away: the written procedure comes first. */
  locked: boolean
}

/** A picture nobody can open any more; listed for super admins, without a link. */
export interface LockedCardPicture {
  pictureId: string
  /** Null for a chat's file */
  shopId: string | null
  salonName: string | null
  shopCode: number
  why: 'CHILD' | 'NO_LOOK' | 'TEAM'
  lockedAt: string
  storageKey: string
  /** An older backend locks card pictures only, and sends none of these three. CHAT: a ticket's file, of no salon. */
  kind?: 'CARD' | 'WORK' | 'SHOP' | 'CHAT'
  ticketNumber?: number | null
  keptUntil?: string | null
}

export interface TeamChecks {
  on: boolean
  checks: TeamCheck[]
  stopped: StoppedCardSalon[]
  /** Empty for support people. */
  locked: LockedCardPicture[]
  usdSpentToday: number
  usdPerDay: number
  limitReached: boolean
  /** CREDIT, KEY or MODEL while the AI refuses our account. */
  problem: string | null
}

/*
 * "Salon checks" (backend AdminSalonPageController, support people and super admins) and price groups
 * (AdminPriceGroupController, super admins only). Field names are the backend's records'.
 */

/** How much waits; `womenStaff` counts the hidden ones only. Price group notes are counted by their own list. */
export interface CheckCounts {
  photos: number
  words: number
  womenStaff: number
  numbers: number
  prices: number
}

export type WorkPhotoState = 'CHECKING' | 'ON' | 'REFUSED' | 'HIDDEN'
export type PhotoReportReason = 'NUDITY_OR_FAKE' | 'UNDER_18' | 'ME' | 'NOT_THEIRS' | 'OTHER'
export type PhotoDecision = 'BACK' | 'FALSE_REPORT' | 'OFF' | 'CANT_TELL'

/** How somebody told us, when it wasn't in the app. */
export type ToldHow = 'EMAIL' | 'PHONE' | 'CHAT'

/** Who told us what about a photo: for our team only, never for the owner. */
export interface PhotoReport {
  /** Null when our team wrote it down for somebody (`how` isn't APP). */
  userId: string | null
  name: string | null
  reason: PhotoReportReason
  at: string
  /** This report hid it. */
  hid: boolean
  /** An earlier report of this person was false, so this one hid nothing. */
  falseBefore: boolean
  /** An older backend doesn't send it: in the app. */
  how?: 'APP' | ToldHow
  /** Our team's, a ticket number */
  note?: string | null
}

export interface TeamPhoto {
  id: string
  shopId: string
  salonName: string
  shopCode: number
  /** Null when the salon doesn't offer it any more. */
  serviceName: string | null
  /** Null when `covered` (POST show gives it) or locked away. */
  url: string | null
  covered: boolean
  state: WorkPhotoState
  check: TeamCheck['why'] | null
  refusal: string | null
  reports: PhotoReport[]
  reply: string | null
  repliedAt: string | null
  since: string | null
  dueBy: string | null
  /** He took it away while it was said to be nude, faked or of a child: here until we decided. An older backend doesn't send it. */
  removedByOwner?: boolean
  /** Sent back with a decision; 409 PHOTO_OVER when somebody decided since. These five: an older backend doesn't send them. */
  version?: number
  /** Nobody gets it any more. */
  locked?: boolean
  /** Not null: it was up, we took it off, and it is kept out of use until then; no link for anybody. */
  keptUntil?: string | null
  /** False: its owner doesn't know yet. */
  ownerTold?: boolean
}

/** A photo of the salon itself: what customers see, and those waiting, sent back or taken off while they are the salon's. */
export interface TeamShopPhoto {
  id: string
  kind: 'FRONT' | 'INSIDE'
  url: string | null
  /** Customers see it. These three: an older backend doesn't send them, and lists only what customers see. */
  shown?: boolean
  locked?: boolean
  keptUntil?: string | null
}
export type ShopPhotoOff = 'NOT_ALLOWED' | 'SHOWS_A_FACE' | 'NOT_THIS_SALON'

export interface TeamWords {
  id: string
  shopId: string
  salonName: string
  shopCode: number
  words: string
  why: TeamCheck['why']
  since: string
}

export type WomenStaffState = 'ON' | 'OFF' | 'HIDDEN' | 'STOPPED'

/** One decision of our team about a salon's page. */
export interface Decided {
  about: string
  item: string | null
  decision: string
  /** Null for somebody who left the team. */
  byName: string | null
  note: string | null
  at: string
}

export interface TeamWomen {
  shopId: string
  salonName: string
  category: SalonCategory
  state: WomenStaffState
  women: Array<{ staffId: string; name: string; saidYesAt: string }>
  /** What we were told; never who said it. */
  complaint: string | null
  hiddenAt: string | null
  reply: string | null
  repliedAt: string | null
  decisions: Decided[]
}

/** A landline to call once. */
/** Whether a salon takes new online bookings, as far as its number for customers goes. */
export type NumberBookings = 'ON' | 'STOP_ON_A_DAY' | 'STOPPED'

export interface NumberToCall {
  shopId: string
  salonName: string
  shopCode: number
  number: string
  since: string
  /** STOPPED: it takes no online bookings until we call. STOP_ON_A_DAY: so from `stopsOn`. */
  bookings: NumberBookings
  /** yyyy-MM-dd, India's; null unless STOP_ON_A_DAY */
  stopsOn: string | null
  /** Without its 0 it is also how a mobile number looks. An older backend doesn't send it. */
  couldBeMobile?: boolean
}

export type PriceCheckStep = 'ASKED' | 'EXPLAINED' | 'LATER'

/** A salon where several customers say they paid more. Who said it is never sent. */
export interface PriceSalon {
  shopId: string
  salonName: string
  shopCode: number
  people: number
  yes: number
  answers: number
  askedAt: string | null
  visits: Array<{ bookingId: string; bookingNo: string; startsAt: string; pricePaise: number; services: string }>
  earlier: Decided[]
}

export type PriceGroup = 'POCKET' | 'MID' | 'HIGHER'

export interface CountedService {
  serviceId: string
  serviceName: string
  pricePaise: number
  priceIsFrom: boolean
  /** The group this price alone would give. */
  group: PriceGroup
  ranges: { midFromPaise: number; higherFromPaise: number }
}

export interface PriceGroupView {
  now: PriceGroup | null
  live: boolean
  counted: CountedService[]
  next: { group: PriceGroup | null; on: string } | null
  missing: string[]
  /** Services that would count with one fixed price instead of "from". An older backend doesn't send it. */
  fromPrices?: Array<{ serviceId: string; serviceName: string; pricePaise: number }>
  bridalOnly: boolean
  correctsUntil: string | null
  levelsGone: boolean
  /** Questions of ours that wait for the owner's yes or no. */
  suggestions: Array<{ id: string; serviceId: string; serviceName: string; pricePaise: number; suggestedPaise: number }>
  note: { words: string; at: string; answer: 'RIGHT' | 'CORRECTED' | null; reason: string | null } | null
}

export interface TeamPriceGroup {
  shopId: string
  salonName: string
  priceGroup: PriceGroupView
  history: Array<{ kind: 'FIRST' | 'FOLLOWED' | 'MOVED' | 'CORRECTED'; from: PriceGroup | null; to: PriceGroup | null; byName: string | null; reason: string | null; at: string }>
  suggestions: Array<{
    id: string
    serviceId: string
    serviceName: string
    oldPaise: number
    suggestedPaise: number
    byName: string | null
    at: string
    /** Null: waiting. */
    answer: 'YES' | 'NO' | 'REPLACED' | 'OVER' | null
    answeredAt: string | null
  }>
}

export interface PriceNote {
  id: string
  shopId: string
  salonName: string
  words: string
  at: string
  priceGroup: PriceGroupView
}

/** 20 a page, the longest waiting first; `total` is all of them. */
export interface PriceNotes {
  notes: PriceNote[]
  total: number
}

/** A salon found by its code. */
export interface FoundSalon {
  shopId: string
  salonName: string
  shopCode: number
  area: string
  city: string
  status: ShopStatus
}

/** A salon's number for customers, as our team sees it. */
export interface TeamNumber {
  /** What customers see now; null: none */
  shown: string | null
  /** The owner chose it for everybody; false with a number: the older "Show my number" */
  chosen: boolean
  sameAsSignIn: boolean
  landline: boolean
  /** The one he wants instead, not confirmed yet */
  waiting: { number: string; landline: boolean } | null
  /** He wrote that he wants none and our team took it off */
  takenBack: boolean
  bookings: NumberBookings
  stopsOn: string | null
}

/** What a salon tells customers. */
export interface TeamPage {
  shopId: string
  salonName: string
  shopCode: number
  status: ShopStatus
  number: TeamNumber
  /** ready1 to ready5; null: none, or his own words */
  readyLine: string | null
  ownWords: string | null
  /** Own words that wait for their check, or were refused */
  newWords: { words: string; state: 'CHECKING' | 'REFUSED'; reason: string | null } | null
  knownFor: string[]
  goodToKnow: string[]
  womenStaff: WomenStaffState
  landmark: string | null
}

/** Every active service of a salon with its price, for our team to ask the owner about. */
export interface TeamPrices {
  shopId: string
  salonName: string
  prices: TeamPrice[]
}

export interface TeamPrice {
  serviceId: string
  name: string
  pricePaise: number
  priceIsFrom: boolean
  durationMinutes: number
  /** The question that waits for the owner */
  asked: { id: string; suggestedPaise: number; at: string; byName: string | null } | null
  lastAnswer: 'YES' | 'NO' | null
}

/** A new or moved online booking that reached no phone of its salon (backend `feat/loyalty-switch-2026-12`, contract 1). */
export interface UnreachedBooking {
  bookingId: string
  salonId: string
  shopCode: number
  salonName: string
  area: string
  city: string
  /** The number customers see */
  publicNumber: string | null
  ownerName: string | null
  /** The one the owner signs in with; null only when he deleted his account */
  ownerNumber: string | null
  bookingNo: string
  startsAt: string
  services: string[]
  barber: string | null
  /** The customer's first name; null: none given */
  customerName: string | null
  bookedAt: string
  /** They knew of the booking, but not that the customer moved it to this time */
  moved: boolean
  why: 'NO_PHONE' | 'NOT_SENT'
  since: string
}

export interface UnreachedBookings {
  /** The soonest booking first, at most 50 */
  bookings: UnreachedBooking[]
  more: boolean
  /** Many salons within an hour: our side, not theirs */
  notSending: { salons: number; bookings: number } | null
}

/** Nobody at the salon answers: whom to tell. Kept nowhere, only shown. */
export interface CustomerNumber {
  name: string | null
  phone: string
}

/** Why 30 more free days can't be given (FreeDays.blocked). */
export type FreeDaysBlocked =
  | 'ALREADY_GIVEN'
  | 'ALREADY_PAID'
  | 'SALON_CLOSED'
  | 'AUTOPAY_ON'
  | 'AUTOPAY_STOPPING'
  | 'PAYMENT_ON_ITS_WAY'
  | 'PAYMENT_SCREEN_OPEN'
  | 'PLAN_CHANGE_WAITING'
  | 'GOOGLE_PLAY_ON'
  | 'GOOGLE_PLAY_PENDING'

/** What became of all online bookings of a salon (SalonFacts.Booked); neverStarted is part of missed. */
export interface SalonBooked {
  made: number
  came: number
  missed: number
  /** Nobody at the salon tapped anything: closed as missed by itself */
  neverStarted: number
  cancelledBySalon: number
  cancelledByCustomer: number
  toCome: number
}

/** "30 more free days" (backend contract 3): super admins only. */
export interface FreeDays {
  /** Who booked this salon through Clozest for the first time, and came; for all time */
  newCustomers: number
  /** Says why that number may be 0; refuses nothing */
  bookings: SalonBooked
  trialEndsAt: string
  /** When the trial would end with 30 days more */
  until: string
  /** What the server knows itself; Razorpay is asked only when the days are given */
  blocked: FreeDaysBlocked | null
  given: { at: string; by: string | null; reason: string; overrideReason: string | null; newCustomers: number; until: string } | null
}

export interface GiveFreeDaysIn {
  reason: string
  overrideReason?: string
  /** Exactly the ids of a 409 NOT_AT_RAZORPAY, once somebody searched for them in Razorpay's dashboard in vain */
  notAtRazorpay?: string[]
}

/** One "Tell me when one opens" request (backend contract 7): a ticket of its own. */
export interface TellMeRequest {
  id: string
  number: string
  /** OPEN: she waits for our answer. WAITING: no salon yet (answeredAt null: nothing to answer). RESOLVED: told, or ended by itself */
  status: 'OPEN' | 'WAITING' | 'RESOLVED'
  requester: string
  /** What she wrote, with the place until she was told; then only the app's sentence, or "-"; null once her account was deleted */
  words: string | null
  askedAt: string
  answeredAt: string | null
  resolvedAt: string | null
  assigneeName: string | null
}

export interface TellMeList {
  /** Not told yet, in all, whatever the page and view */
  open: number
  requests: TellMeRequest[]
}
