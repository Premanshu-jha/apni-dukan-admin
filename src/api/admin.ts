import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { isApiError } from './errors'
import { api, apiFile } from './client'
import { ApiError } from './errors'
import type {
  AccountDeleted,
  AccountToDelete,
  ByHandItem,
  CallbackWaiting,
  SubscriptionsWaiting,
  TicketShopPlan,
  DeletionCodeSent,
  DeletionCodeVerified,
  PaymentCheck,
  SubscriptionRefundFailing,
  AnalyticsSalonLine,
  BookingsView,
  FeeSettings,
  MoneyView,
  PeopleView,
  SalonsView,
  SubscriptionsView,
  VersionsView,
  AddressDeclineIn,
  AppName,
  AppRelease,
  AppReleasePage,
  AppUpdateSettings,
  AddressIn,
  AdminMe,
  AdminShop,
  Covered,
  Dashboard,
  DecisionIn,
  LicenceAiUsage,
  MemberIn,
  Moved,
  ShopDetail,
  ShopGroup,
  ShopType,
  StrikeLookup,
  WalkInHolder,
  WalkInNumberDeleted,
  TeamMember,
  TestModeState,
  TicketCounts,
  TicketAddEmail,
  TicketDetail,
  TicketMessagePage,
  TicketFromEmail,
  TicketStats,
  TicketSummary,
  TicketView,
  WhatsAppHealth,
  WhatsAppHold,
  TimelineEntry,
  TimelineNext,
  TimelinePage,
  AwayChange,
  AwayEntry,
  Brand,
  SalonSubscription,
  CardOffReason,
  CardPart,
  TeamCard, TeamCardPage,
  TeamChecks,
  CheckCounts,
  Decided,
  NumberToCall,
  PhotoDecision,
  ToldHow,
  TeamShopPhoto,
  ShopPhotoOff,
  PhotoReportReason,
  PriceCheckStep,
  PriceGroup,
  PriceNotes,
  PriceSalon,
  TeamPhoto,
  TeamPriceGroup,
  FoundSalon,
  TeamPage,
  TeamPrices,
  TeamWomen,
  TeamWords,
  CustomerNumber,
  UnreachedBookings,
  FreeDays,
  GiveFreeDaysIn,
  TellMeList,
  TellMeRequest,
} from './types'
import type { Decision } from '../lib/rules'

const A = '/api/v1/admin'
const CHECKS = `${A}/salon-checks`
const GROUPS = `${A}/price-groups`
const seg = encodeURIComponent
/** A full page of one of the "Salon checks" lists: a page of this many means there may be more. */
export const CHECKS_PAGE = 50
const paged = (page: number) => (page > 1 ? `?page=${page}` : '')

/** Days in India's calendar, both included (yyyy-MM-dd). */
export interface DayRange {
  from: string
  to: string
}

function rangeQuery(r: DayRange): string {
  return `from=${r.from}&to=${r.to}`
}

/** Which businesses a super admin's list shows: all, those nobody is assigned, or one agent's (their id). */
export type ShopFilter = 'ALL' | 'UNASSIGNED' | (string & {})

/** Called when a write is refused with 403 or 404: maybe this person's role changed. Set by the app. */
let onRoleDoubt: () => void = () => {}
export function whenRoleMayHaveChanged(fn: () => void) {
  onRoleDoubt = fn
}

/**
 * Every admin write goes through here (the screens call adminApi directly, not useMutation). A 403 (not an admin,
 * SUPER_ADMIN_ONLY) or 404 (taken off the team, or a missing shop) re-reads /admin/me at once, so the guards move
 * the person on; the error still goes to the screen.
 */
export async function write<T>(method: string, path: string, body?: unknown): Promise<T> {
  try {
    return await api<T>(method, path, body === undefined ? {} : { body })
  } catch (e) {
    // OWN_SHOP is about this shop, not this person's role: nothing to re-read
    if (e instanceof ApiError && (e.status === 403 || e.status === 404) && e.code !== 'OWN_SHOP') onRoleDoubt()
    throw e
  }
}

/** Every admin call, one line each, as the contract names them. */
export const adminApi = {
  me: () => api<AdminMe>('GET', `${A}/me`),
  /** Support people and super admins: bookings that reached no phone of their salon. */
  unreached: () => api<UnreachedBookings>('GET', `${A}/unreached-bookings`),
  /** "Called": these bookings (1 to 50, the ones on the screen) leave everybody's list. Ticked already, or gone: no error. */
  calledUnreached: (bookingIds: string[]) => write<UnreachedBookings>('POST', `${A}/unreached-bookings/called`, { bookingIds }),
  /** Nobody at the salon answers: the customer's number, only on a tap (each look is logged). 409 TOO_EARLY {from}, NOT_WAITING; 429. */
  unreachedCustomer: (bookingId: string) => write<CustomerNumber>('POST', `${A}/unreached-bookings/${encodeURIComponent(bookingId)}/customer-number`),
  dashboard: () => api<Dashboard>('GET', `${A}/dashboard`),
  /**
   * One page of a group's shops; `after` is the last shop of the page before (null: the first page). `who` (super
   * admins): UNASSIGNED for those waiting with no agent, or an agent's id; a field agent always gets their own.
   */
  shops: (type: ShopType, group: ShopGroup, q: string, after: AdminShop | null, signal?: AbortSignal, who: ShopFilter = 'ALL') => {
    const params = new URLSearchParams({ type, group })
    if (q.trim()) params.set('q', q.trim())
    if (who === 'UNASSIGNED') params.set('unassigned', 'true')
    else if (who !== 'ALL') params.set('assignedTo', who)
    if (after) {
      // Exactly as received: the backend reads the instant back to the microsecond
      params.set('afterSince', after.statusSince)
      params.set('afterId', after.id)
    }
    return api<AdminShop[]>('GET', `${A}/shops?${params}`, { signal })
  },
  shop: (id: string) => api<ShopDetail>('GET', `${A}/shops/${encodeURIComponent(id)}`),
  /** The timeline entries after `after` (the shop page's `timelineNext`, or a page's `next`), exactly as received. */
  timeline: (id: string, after: TimelineNext, signal?: AbortSignal) =>
    api<TimelinePage>(
      'GET',
      `${A}/shops/${encodeURIComponent(id)}/timeline?${new URLSearchParams({ afterAt: after.afterAt, afterSeq: String(after.afterSeq) })}`,
      { signal },
    ),
  decide: (id: string, decision: Decision, body: DecisionIn) =>
    write<AdminShop>('POST', `${A}/shops/${encodeURIComponent(id)}/${decision}`, body),
  subscription: (id: string) => api<SalonSubscription>('GET', `${A}/shops/${encodeURIComponent(id)}/subscription`),
  /** Super admins: whether the salon may get 30 more free days. 409 SUBSCRIPTION_NOT_STARTED. */
  freeDays: (id: string) => api<FreeDays>('GET', `${A}/shops/${encodeURIComponent(id)}/subscription/free-days`),
  /**
   * Once a salon; Razorpay is asked first (at most about 10 s). 409 HAS_NEW_CUSTOMERS (needs overrideReason), a code of
   * `blocked`, TRY_AGAIN, NOT_AT_RAZORPAY {subscriptions} (needs notAtRazorpay); 503 PAYMENTS_UNAVAILABLE: nothing given.
   */
  giveFreeDays: (id: string, body: GiveFreeDaysIn) => write<FreeDays>('POST', `${A}/shops/${encodeURIComponent(id)}/subscription/free-days`, body),
  /** Support people (their own) and super admins: oldest first, 50 a page. */
  tellMe: (view: 'OPEN' | 'ALL', after: TellMeRequest | null) => {
    const params = new URLSearchParams({ view })
    if (after) {
      // Exactly as received, both or neither
      params.set('after', after.askedAt)
      params.set('afterId', after.id)
    }
    return api<TellMeList>('GET', `${A}/tickets/tell-me?${params}`)
  },
  /** Super admins: a test salon's free trial ends now (for Razorpay's reviewer). */
  endTestTrial: (id: string) => write<SalonSubscription>('POST', `${A}/shops/${encodeURIComponent(id)}/subscription/end-trial`),
  /**
   * Super admins (backend #117, D5): stops the salon's AutoPay (Razorpay's, and a Google Play renewal); paid time stays.
   * `reason` 3 to 300 characters, on the salon's timeline. 409 SUBSCRIPTION_NOT_STARTED, NO_AUTOPAY.
   */
  stopAutoPay: (id: string, reason: string) =>
    write<SalonSubscription>('POST', `${A}/shops/${encodeURIComponent(id)}/subscription/stop-autopay`, { reason }),
  /** Super admins (D7): reads the salon's paid invoices back from Razorpay and applies one whose webhook was lost. */
  checkPayment: (id: string) => write<PaymentCheck>('POST', `${A}/shops/${encodeURIComponent(id)}/subscription/check-payment`),
  /** Super admins (D6): salon plans' refunds that aren't going through, newest first, at most 200. */
  subscriptionRefundsFailing: () => api<SubscriptionRefundFailing[]>('GET', `${A}/subscriptions/refunds/failing`),
  /**
   * Whether walk-ins' WhatsApp is live (backend fix/panel2-kiran, api.md §10): the provider and the reminder's
   * templates are set up. Anyone on the team. False: no reminder or birthday wish goes to a walk-in.
   */
  walkInWhatsApp: () => api<{ live: boolean }>('GET', `${A}/system/whatsapp`),
  /** Super admins (backend feat/round-2026-12): salons whose WhatsApp thank-yous the safety brake holds. */
  whatsAppHolds: () => api<WhatsAppHold[]>('GET', `${A}/whatsapp/holds`),
  /** Super admins: a held salon's thank-yous go again; `released` is how many were waiting (0: none any more). */
  releaseWhatsAppHold: (shopId: string) => write<{ released: number }>('POST', `${A}/whatsapp/holds/${encodeURIComponent(shopId)}/release`, {}),
  /**
   * Support and super admins: cards waiting for our look, a page at a time (what nobody looked at first, then the other
   * hidden ones). A backend without pages (404) gives the first 50 of its reported list.
   */
  reportedCards: async (page = 1): Promise<TeamCardPage> => {
    try {
      return await api<TeamCardPage>('GET', `${A}/salon-cards/waiting?page=${page}`)
    } catch (e) {
      if (!isApiError(e) || e.status !== 404) throw e
      const cards = await api<TeamCard[]>('GET', `${A}/salon-cards/reported`)
      return { cards, total: cards.length, page: 1, perPage: 50 }
    }
  },
  /** What our team took off in the last 30 days and can still put back, the latest first, at most 50. */
  takenOffCards: () => api<TeamCard[]>('GET', `${A}/salon-cards/taken-off`),
  /** "It's fine": off the reported list until someone tells us again. `lastReportAt` exactly as the list gave it. */
  cardFine: (cardId: string, lastReportAt: string | null) => write<TeamCard>('POST', `${A}/salon-cards/${encodeURIComponent(cardId)}/fine`, { lastReportAt }),
  /** A salon's cards: those now, and those sent in the last 90 days, at most 50. */
  salonCards: (shopId: string) => api<TeamCard[]>('GET', `${A}/salon-cards?shopId=${encodeURIComponent(shopId)}`),
  /** The same by the salon's code; 404 SALON_NOT_FOUND. */
  salonCardsByCode: (shopCode: string) => api<TeamCard[]>('GET', `${A}/salon-cards?shopCode=${encodeURIComponent(shopCode)}`),
  /** Off everywhere at once; taking off twice changes nothing. 404 CARD_NOT_FOUND. */
  takeOffCard: (cardId: string, reason: CardOffReason) => write<TeamCard>('POST', `${A}/salon-cards/${encodeURIComponent(cardId)}/take-off`, { reason }),
  putBackCard: (cardId: string) => write<TeamCard>('POST', `${A}/salon-cards/${encodeURIComponent(cardId)}/put-back`),
  cardMadeWithAi: (cardId: string) => write<TeamCard>('POST', `${A}/salon-cards/${encodeURIComponent(cardId)}/made-with-ai`),
  // ---------- salon checks (support people and super admins) ----------
  checkCounts: () => api<CheckCounts>('GET', `${CHECKS}/counts`),
  /** To decide, the soonest due first, at most 50. */
  workPhotos: (page = 1) => api<{ photos: TeamPhoto[] }>('GET', `${CHECKS}/photos${paged(page)}`),
  /** Taken or kept off in the last 30 days. */
  workPhotosOff: (page = 1) => api<{ photos: TeamPhoto[] }>('GET', `${CHECKS}/photos/taken-off${paged(page)}`),
  salonWorkPhotos: (shopId: string) => api<{ photos: TeamPhoto[] }>('GET', `${CHECKS}/salons/${seg(shopId)}/photos`),
  salonDecisions: (shopId: string, page = 1) => api<Decided[]>('GET', `${CHECKS}/salons/${seg(shopId)}/decisions${paged(page)}`),
  /** A covered photo's link, on a tap of its own (in the security log). */
  showWorkPhoto: (photoId: string) => write<TeamPhoto>('POST', `${CHECKS}/photos/${seg(photoId)}/show`),
  /** Answers the list to decide again. 404 PHOTO_NOT_FOUND, 409 PHOTO_OVER; `reason` with OFF only. */
  /** `reason` with OFF; `falseReportsOf` (user ids) with FALSE_REPORT, needed when more than one person told us. */
  decideWorkPhoto: (photoId: string, decision: PhotoDecision, more: { reason?: string; falseReportsOf?: string[]; version?: number; tellOwner?: boolean } = {}) =>
    write<{ photos: TeamPhoto[] }>('POST', `${CHECKS}/photos/${seg(photoId)}/decide`, { decision, ...more }),
  /**
   * Somebody told us of it by email, phone or chat. Nudity or fake, under 18 and "this is me" take it off the page at once; then
   * it waits for a decision. 409 PHOTO_OVER: it isn't on the page any more. The same again changes nothing.
   */
  workPhotoTold: (photoId: string, told: { reason: PhotoReportReason; how: ToldHow; note?: string }) =>
    write<{ photos: TeamPhoto[] }>('POST', `${CHECKS}/photos/${seg(photoId)}/told`, told),
  /** The salon's own photos customers see now, outside first. */
  salonShopPhotos: (shopId: string) => api<TeamShopPhoto[]>('GET', `${CHECKS}/salons/${seg(shopId)}/shop-photos`),
  /** 409 PHOTO_OVER: customers don't see it any more. */
  takeShopPhotoOff: (shopId: string, photoId: string, reason: ShopPhotoOff, note: string) =>
    write<TeamShopPhoto[]>('POST', `${CHECKS}/salons/${seg(shopId)}/shop-photos/${seg(photoId)}/take-off`, { reason, note }),
  lockWorkPhoto: (photoId: string) => write<{ photos: TeamPhoto[] }>('POST', `${CHECKS}/photos/${seg(photoId)}/lock`),
  /** Tells the owner what he wasn't told yet. 409 NOTHING_TO_TELL. */
  tellPhotoOwner: (photoId: string) => write<{ photos: TeamPhoto[] }>('POST', `${CHECKS}/photos/${seg(photoId)}/tell-owner`),
  lockShopPhoto: (shopId: string, photoId: string, note: string) =>
    write<TeamShopPhoto[]>('POST', `${CHECKS}/salons/${seg(shopId)}/shop-photos/${seg(photoId)}/lock`, { note }),
  /** A picture or file of a chat or email: nobody opens it any more. Answers the ticket. */
  lockTicketFile: (ticketId: string, fileId: string) => write<TicketDetail>('POST', `${A}/tickets/${seg(ticketId)}/files/${seg(fileId)}/lock`),
  pageWords: (page = 1) => api<TeamWords[]>('GET', `${CHECKS}/words${paged(page)}`),
  /** 404 CHECK_NOT_FOUND, 409 CHECK_OVER. */
  pageWordsYes: (checkId: string) => write<TeamWords[]>('POST', `${CHECKS}/words/${seg(checkId)}/yes`),
  pageWordsNo: (checkId: string, reason: string) => write<TeamWords[]>('POST', `${CHECKS}/words/${seg(checkId)}/no`, { reason }),
  womenStaff: (page = 1) => api<TeamWomen[]>('GET', `${CHECKS}/women-staff${paged(page)}`),
  salonWomenStaff: (shopId: string) => api<TeamWomen>('GET', `${CHECKS}/women-staff/${seg(shopId)}`),
  /** 409 WOMEN_STAFF_OVER for these three. */
  hideWomenStaff: (shopId: string, words: string) => write<TeamWomen>('POST', `${CHECKS}/women-staff/${seg(shopId)}/hide`, { words }),
  womenStaffBack: (shopId: string) => write<TeamWomen>('POST', `${CHECKS}/women-staff/${seg(shopId)}/back`),
  takeWomenStaffOff: (shopId: string, note: string) => write<TeamWomen>('POST', `${CHECKS}/women-staff/${seg(shopId)}/take-off`, { note }),
  paidMore: (page = 1) => api<PriceSalon[]>('GET', `${CHECKS}/prices${paged(page)}`),
  /** 409 PRICES_OVER. */
  paidMoreStep: (shopId: string, step: PriceCheckStep, note?: string) =>
    write<PriceSalon[]>('POST', `${CHECKS}/prices/${seg(shopId)}`, note ? { step, note } : { step }),
  landlines: (page = 1) => api<NumberToCall[]>('GET', `${CHECKS}/numbers${paged(page)}`),
  /** 409 NUMBER_CHANGED. */
  landlineCalled: (shopId: string, number: string, theirs: boolean) =>
    write<NumberToCall[]>('POST', `${CHECKS}/numbers/${seg(shopId)}/${theirs ? 'confirm' : 'not-theirs'}`, { number }),

  /** A salon by the code on its page and poster; 404 SALON_NOT_FOUND. */
  salonByCode: (code: string) => api<FoundSalon>('GET', `${CHECKS}/salons?code=${seg(code)}`),
  /** What a salon's page says, and its number for customers. */
  salonPage: (shopId: string) => api<TeamPage>('GET', `${CHECKS}/salons/${seg(shopId)}/page`),
  /** The owner wrote that he wants no number: `number` is the one on screen (409 NUMBER_CHANGED). */
  takeNumberOff: (shopId: string, number: string, note: string) => write<TeamPage>('POST', `${CHECKS}/numbers/${seg(shopId)}/take-off`, { number, note }),
  /** "How to find us" isn't right: `landmark` is the words on screen (409 LANDMARK_CHANGED). The same words can't come back. */
  takeLandmarkOff: (shopId: string, landmark: string, note: string) => write<TeamPage>('POST', `${CHECKS}/salons/${seg(shopId)}/landmark/take-off`, { landmark, note }),

  // ---------- price groups (super admins; a salon's prices also its field agent) ----------
  salonPrices: (shopId: string) => api<TeamPrices>('GET', `${GROUPS}/${seg(shopId)}/prices`),
  /** Asks the owner whether one price is typed wrong; the price changes only with his yes. */
  askPrice: (shopId: string, serviceId: string, pricePaise: number) =>
    write<TeamPrices>('POST', `${GROUPS}/${seg(shopId)}/prices/${seg(serviceId)}/ask`, { pricePaise }),
  priceNotes: (page: number) => api<PriceNotes>('GET', `${GROUPS}/notes?page=${page}`),
  /** 404 NOTE_NOT_FOUND, 409 NOTE_OVER. */
  groupIsRight: (noteId: string, reason: string) => write<void>('POST', `${GROUPS}/notes/${seg(noteId)}/right`, { reason }),
  priceGroup: (shopId: string) => api<TeamPriceGroup>('GET', `${GROUPS}/${seg(shopId)}`),
  setPriceGroup: (shopId: string, group: PriceGroup | null, reason: string) => write<TeamPriceGroup>('PUT', `${GROUPS}/${seg(shopId)}`, { group, reason }),
  /** Asks the owner; the price changes only with his yes. 404 SERVICE_NOT_FOUND. */
  suggestPrice: (shopId: string, serviceId: string, pricePaise: number) =>
    write<TeamPriceGroup>('POST', `${GROUPS}/${seg(shopId)}/price-suggestions`, { serviceId, pricePaise }),

  /** Own pictures and words a person must decide on, the longest waiting first; and the stopped salons. */
  cardChecks: () => api<TeamChecks>('GET', `${A}/salon-cards/checks`),
  /** These three answer the whole list again. 404 CHECK_NOT_FOUND, 409 CHECK_OVER. */
  cardCheckYes: (id: string, madeWithAi: boolean) => write<TeamChecks>('POST', `${A}/salon-cards/checks/${encodeURIComponent(id)}/yes`, { madeWithAi }),
  cardCheckNo: (id: string, part: CardPart, reason: string) => write<TeamChecks>('POST', `${A}/salon-cards/checks/${encodeURIComponent(id)}/no`, { part, reason }),
  /** The link to a picture that is not loaded by itself (`hidden`). */
  cardCheckShow: (id: string) => write<{ photoUrl: string }>('POST', `${A}/salon-cards/checks/${encodeURIComponent(id)}/show`),
  /** Nobody can open the picture any more. */
  cardCheckLock: (id: string) => write<TeamChecks>('POST', `${A}/salon-cards/checks/${encodeURIComponent(id)}/lock`),
  /** The same for a card with the owner's own picture; takes it off everywhere. */
  lockCard: (cardId: string) => write<TeamCard>('POST', `${A}/salon-cards/${encodeURIComponent(cardId)}/lock`),
  /** Super admins only. */
  unlockCardPicture: (pictureId: string, why: string) => write<TeamChecks>('POST', `${A}/salon-cards/locked/${encodeURIComponent(pictureId)}/unlock`, { why }),
  allowCardSalon: (shopId: string) => write<TeamChecks>('POST', `${A}/salon-cards/checks/allow/${encodeURIComponent(shopId)}`),
  /** Super admins (backend #155): payment items only a person can finish, oldest first. */
  byHand: () => api<ByHandItem[]>('GET', `${A}/subscriptions/by-hand`),
  /** Done by hand (`note` 3 to 200 characters, on the salon's timeline): 204; 400 VALIDATION_FAILED, 404 NOT_WAITING. */
  byHandDone: (kind: string, refId: string, note: string) =>
    write<void>('POST', `${A}/subscriptions/by-hand/${encodeURIComponent(kind)}/${encodeURIComponent(refId)}/done`, { note }),
  /** A Google Play report sent again: 204; 404 NOT_WAITING, 409 NOT_RESENDABLE, 409 PIN_HAS_NO_STATE. */
  byHandResend: (kind: string, refId: string) =>
    write<void>('POST', `${A}/subscriptions/by-hand/${encodeURIComponent(kind)}/${encodeURIComponent(refId)}/resend`),
  /** Super admins: the menu's alert, {failingRefunds, cancelsStuck, byHand}. */
  subscriptionsWaiting: () => api<SubscriptionsWaiting>('GET', `${A}/subscriptions/waiting`),
  /** Paid back by hand: off the list, never tried again (`note` 3 to 200 characters). 409 NOT_FAILING. */
  settleSubscriptionRefund: (paymentId: string, note: string) =>
    write<void>('POST', `${A}/subscriptions/refunds/${encodeURIComponent(paymentId)}/settled`, { note }),
  /** Super admins: businesses that need a licence (no salon does any more) whose one wasn't accepted, or has waited over half an hour, longest first (≤ 100). */
  licencesToFollowUp: () => api<AdminShop[]>('GET', `${A}/shops/licences-to-follow-up`),
  /** Super admins: what the licence checks' AI has cost this credit period, and whether Anthropic refuses us. */
  licenceAiUsage: () => api<LicenceAiUsage>('GET', `${A}/shops/licence-ai-usage`),
  /** Take a wrong or someone else's trade licence off the salon, with the reason the owner is told ("Licensed" goes). */
  removeDocument: (id: string, version: number, reason: string) =>
    write<AdminShop>('POST', `${A}/shops/${encodeURIComponent(id)}/registration-document/remove`, { version, reason }),
  /** Refuse the owner's waiting address change request, with the reasons he is told (Approve applies it instead). */
  declineAddressRequest: (id: string, body: AddressDeclineIn) =>
    write<AdminShop>('POST', `${A}/shops/${encodeURIComponent(id)}/address-request/decline`, body),
  /** Set the business's address and pin (no re-check: the field team checked it); the owner is told. */
  changeAddress: (id: string, version: number, address: AddressIn) =>
    write<AdminShop>('PATCH', `${A}/shops/${encodeURIComponent(id)}/address`, { version, ...address }),
  /** Brands by name (2 letters or more), at most 20. */
  brands: (q: string, signal?: AbortSignal) => api<Brand[]>('GET', `${A}/brands?${new URLSearchParams({ q })}`, { signal }),
  /** 409 BRAND_EXISTS with `details.id` (capitals and spaces don't count). */
  addBrand: (name: string) => write<Brand>('POST', `${A}/brands`, { name }),
  /** Links the salon to a brand; null takes it off (409 BRAND_NEEDED while its level is a brand's). 409 SHOP_CHANGED. */
  setBrand: (id: string, version: number, brandId: string | null) =>
    write<unknown>('PUT', `${A}/shops/${encodeURIComponent(id)}/brand`, { version, brandId }),
  /** Super admins: refuses the brand the owner asked for, or takes his brand off. Nothing about levels is sent to him. */
  noBrand: (id: string, version: number) => write<unknown>('POST', `${A}/shops/${encodeURIComponent(id)}/no-brand`, { version }),
  addNote: (id: string, note: string) =>
    write<TimelineEntry>('POST', `${A}/shops/${encodeURIComponent(id)}/notes`, { note }),
  /** Super admins: give a business waiting for a visit to this field agent. */
  assign: (id: string, adminId: string) => write<void>('POST', `${A}/shops/${encodeURIComponent(id)}/assign`, { adminId }),
  /** Super admins: every business waiting for one agent's visit goes to another (leave). */
  moveAll: (fromAdminId: string, toAdminId: string) => write<Moved>('POST', `${A}/assignments/move`, { fromAdminId, toAdminId }),

  lookupStrikes: (phone: string) => write<StrikeLookup>('POST', `${A}/salon/strikes/lookup`, { phone }),
  removeStrike: (appointmentId: string, reason: string) =>
    write<void>('POST', `${A}/salon/strikes/${encodeURIComponent(appointmentId)}/remove`, { reason }),
  /**
   * M11: a walk-in asked us to delete their number at one salon. Support people and super admins (403 SUPPORT_ONLY);
   * 400 INVALID_PHONE; 404 SHOP_NOT_FOUND. Safe to send again: a second time finds nothing (0, false).
   */
  /**
   * M11: the salons holding one walk-in number, by name, at most 50 ([] when none). Support people and super admins
   * (403 SUPPORT_ONLY); 400 INVALID_PHONE; 429 TOO_MANY_REQUESTS past 30 an hour per person and 503 SERVICE_BUSY while
   * that can't be counted, both with Retry-After. Not repeated on its own (each lookup counts).
   */
  lookupWalkInNumber: (phone: string) => write<WalkInHolder[]>('POST', `${A}/salon/walk-in-numbers/lookup`, { phone }),
  deleteWalkInNumber: (shopId: string, phone: string) =>
    write<WalkInNumberDeleted>('POST', `${A}/salon/walk-in-numbers/delete`, { shopId, phone }),

  /**
   * M13 (api.md §7b), step 1: which account this ticket's verified request names (and the shop it owns). Counts toward
   * the 30 checks and deletions an hour; written to the team's change log.
   */
  checkAccountDeletion: (ticketId: string) =>
    write<AccountToDelete>('POST', `${A}/tickets/${encodeURIComponent(ticketId)}/account-deletion/check`),
  /**
   * M13 (backend #126), a ticket made by hand only: sends a one-time code by SMS to the phone of the account the
   * ticket names. 409 CODE_NOT_NEEDED for other tickets.
   */
  sendDeletionCode: (ticketId: string) =>
    write<DeletionCodeSent>('POST', `${A}/tickets/${encodeURIComponent(ticketId)}/account-deletion/send-code`),
  /** The 6 digits the person read out: then check and delete work on this ticket for 30 minutes. */
  verifyDeletionCode: (ticketId: string, userId: string, code: string) =>
    write<DeletionCodeVerified>('POST', `${A}/tickets/${encodeURIComponent(ticketId)}/account-deletion/verify-code`, { userId, code }),
  /** M13, step 2: deletes the account step 1 named (`userId`), closing the shop it owns first. Safe to send again. */
  deleteAccount: (ticketId: string, userId: string) =>
    write<AccountDeleted>('POST', `${A}/tickets/${encodeURIComponent(ticketId)}/account-deletion`, { userId }),
  /**
   * A page of tickets: Pro salons' first, then newest activity (every view but TO_TELL, which is by when the 24 hours
   * run out); `after` is the previous page's last row (null: the first page).
   */
  tickets: (view: TicketView, assignee: string | null, after: TicketSummary | null, signal?: AbortSignal, pro = false) => {
    const params = new URLSearchParams({ view })
    if (assignee) params.set('assignee', assignee)
    // Only tickets from Pro salons (priority support)
    if (pro) params.set('pro', 'true')
    if (after) {
      // Exactly as received: the backend reads the instant back to the microsecond
      params.set('before', after.lastMessageAt)
      params.set('beforeId', after.id)
      // Pro salons' tickets come first on every page (backend #117): the cursor is (pro, lastMessageAt, id). An older
      // backend sends no pro: then nothing is sent and the backend reads it from that ticket
      if (after.pro !== undefined) params.set('beforePro', String(after.pro))
    }
    return api<TicketSummary[]>('GET', `${A}/tickets?${params}`, { signal })
  },
  /**
   * A Pro owner's call-back is done (CallbackService.called): the ticket. 404 for a ticket the person can't open; 409
   * WRONG_STATUS when it isn't a call-back waiting (someone marked it already).
   */
  calledBack: (id: string) => write<TicketDetail>('POST', `${A}/tickets/${encodeURIComponent(id)}/called`),
  /** A call-back try nobody answered (backend e42a052): the ticket; it stays waiting. 409 WRONG_STATUS; 404. */
  noAnswer: (id: string) => write<TicketDetail>('POST', `${A}/tickets/${encodeURIComponent(id)}/no-answer`),
  /** The salon the ticket's person works in: its plan and payments, read only. 404 (SALON_NOT_FOUND: none). */
  ticketShopPlan: (id: string) => api<TicketShopPlan>('GET', `${A}/tickets/${encodeURIComponent(id)}/shop-plan`),
  /**
   * Call-backs waiting (CallbackService.waitingList): oldest due first, 200 a page; `after`: the previous page's last
   * row (backend #124: `afterDue` and `afterId`, both or neither). 404 for anyone not in support.
   */
  callbacks: (after: CallbackWaiting | null, signal?: AbortSignal) => {
    const params = new URLSearchParams()
    if (after) {
      // Exactly as received: the backend reads the instant back
      params.set('afterDue', after.dueAt)
      params.set('afterId', after.ticketId)
    }
    const q = params.toString()
    return api<CallbackWaiting[]>('GET', `${A}/tickets/callbacks${q ? `?${q}` : ''}`, { signal })
  },
  /** Tickets by a number (CLZ-1042), mobile number or email (`q`), or one account's (`requester`). */
  searchTickets: (q: string | null, requester: string | null, signal?: AbortSignal, after: TicketSummary | null = null) => {
    const params = new URLSearchParams()
    if (q) params.set('q', q)
    if (requester) params.set('requester', requester)
    if (after) {
      // Exactly as received, like the ticket list's pages
      params.set('before', after.lastMessageAt)
      params.set('beforeId', after.id)
    }
    return api<TicketSummary[]>('GET', `${A}/tickets/search?${params}`, { signal })
  },
  /** Super admins: every open ticket of one person to another (null: shared out by the rule). */
  moveTickets: (fromUserId: string, toUserId: string | null) =>
    /** `stayed`: open ones nobody else could take (their own question, or nobody else in support). */
    write<{ moved: number; stayed: number }>('POST', `${A}/tickets/move`, { fromUserId, toUserId }),
  /**
   * "Move to a new ticket" on one of their own messages (`andLater`: and their later ones, together): answers the new
   * ticket. 400 NOT_THEIRS (not theirs, or an email we couldn't prove) / FIRST_MESSAGE; 404 when the ticket isn't this
   * support person's, or there is no such message; 409 TICKET_CHANGED when `version` is old (it changed meanwhile).
   */
  moveMessage: (id: string, seq: number, version: number, andLater = false) =>
    write<TicketDetail>('POST', `${A}/tickets/${encodeURIComponent(id)}/messages/${seq}/move`, { version, andLater }),
  /** A resolved ticket opens again; nobody is emailed, and its Due by keeps counting from the person's own (409 TICKET_CHANGED). */
  reopenTicket: (id: string, version: number) =>
    write<TicketDetail>('POST', `${A}/tickets/${encodeURIComponent(id)}/reopen`, { version }),
  ticketCounts: () => api<TicketCounts>('GET', `${A}/tickets/counts`),
  /** Who is away: everyone for a super admin, themselves for a support person. */
  away: () => api<AwayEntry[]>('GET', `${A}/tickets/away`),
  /** Away: their open tickets go to the others and no new ones come; back: they take their share of Unassigned. */
  setAway: (userId: string, away: boolean) =>
    write<AwayChange>('PUT', `${A}/tickets/away/${encodeURIComponent(userId)}`, { away }),
  ticketStats: () => api<TicketStats>('GET', `${A}/tickets/stats`),
  ticket: (id: string) => api<TicketDetail>('GET', `${A}/tickets/${encodeURIComponent(id)}`),
  /** The 100 messages before `before` (the first one's seq on screen), oldest first. */
  ticketMessages: (id: string, before: number, signal?: AbortSignal) =>
    api<TicketMessagePage>('GET', `${A}/tickets/${encodeURIComponent(id)}/messages?before=${before}`, { signal }),
  /** "New ticket by hand": the ticket (the same one again when this form's requestId made it already). */
  ticketFromEmail: (form: TicketFromEmail) => write<TicketDetail>('POST', `${A}/tickets/from-email`, form),
  /** "Add to CLZ-1042 as their message": an email about that ticket (their message only from the ticket's own address, else an internal note). */
  addEmailToTicket: (id: string, form: TicketAddEmail) =>
    write<TicketDetail>('POST', `${A}/tickets/${encodeURIComponent(id)}/from-email`, form),
  /** "I've sent the acknowledgement": the ticket is no longer "Not acknowledged". */
  acknowledgeTicket: (id: string) => write<TicketDetail>('POST', `${A}/tickets/${encodeURIComponent(id)}/acknowledged`, {}),
  /** Sends the answer (on WhatsApp when they wrote there last, else by email); `resolve` also resolves the ticket. */
  replyTicket: (id: string, seenSeq: number, body: string, resolve: boolean, fileIds: string[] = []) =>
    write<TicketDetail>('POST', `${A}/tickets/${encodeURIComponent(id)}/reply`, { seenSeq, body, resolve, fileIds }),
  /** A WhatsApp message that wasn't delivered goes again (409 NOT_FAILED when it isn't one any more). */
  retryWhatsApp: (id: string, deliveryId: string) =>
    write<TicketDetail>('POST', `${A}/tickets/${encodeURIComponent(id)}/whatsapp/${encodeURIComponent(deliveryId)}/retry`, {}),
  /** Whether WhatsApp is on and linked, and (super admins) how many webhook events were given up on. */
  whatsAppHealth: () => api<WhatsAppHealth>('GET', `${A}/tickets/whatsapp`),
  /** Super admins: the WhatsApp events given up on are handled again. */
  requeueWhatsApp: () => write<{ requeued: number }>('POST', `${A}/tickets/whatsapp/requeue`, {}),
  /** "Don't WhatsApp" on the ticket's number (or allowed again). */
  setWhatsAppOptOut: (id: string, optOut: boolean) =>
    write<TicketDetail>('POST', `${A}/tickets/${encodeURIComponent(id)}/whatsapp/opt-out`, { optOut }),
  /** Forgets a WhatsApp number with no account, on their request: its words and files too. */
  forgetWhatsApp: (id: string) => write<TicketDetail>('POST', `${A}/tickets/${encodeURIComponent(id)}/whatsapp/forget`, {}),
  /** Resolves without emailing anyone. */
  closeTicket: (id: string, seenSeq: number, version: number) =>
    write<TicketDetail>('POST', `${A}/tickets/${encodeURIComponent(id)}/close`, { seenSeq, version }),
  /** Super admins: give it to someone else (null = Unassigned). */
  assignTicket: (id: string, version: number, assigneeId: string | null) =>
    write<TicketDetail>('POST', `${A}/tickets/${encodeURIComponent(id)}/assign`, { version, assigneeId }),

  team: () => api<TeamMember[]>('GET', `${A}/team`),
  coverage: () => api<Covered[]>('GET', `${A}/team/coverage`),
  addMember: (member: MemberIn) => write<TeamMember>('POST', `${A}/team`, member),
  editMember: (userId: string, version: number, member: MemberIn) =>
    write<TeamMember>('PUT', `${A}/team/${encodeURIComponent(userId)}`, { version, ...member }),
  removeMember: (userId: string) => write<void>('DELETE', `${A}/team/${encodeURIComponent(userId)}`),

  appReleases: (app: AppName, before?: number) =>
    api<AppReleasePage>('GET', `${A}/app-releases/${app}${before ? `?before=${before}` : ''}`),
  pullBackRelease: (app: AppName, build: number) => write<AppRelease>('POST', `${A}/app-releases/${app}/${build}/pull-back`),
  restoreRelease: (app: AppName, build: number) => write<AppRelease>('POST', `${A}/app-releases/${app}/${build}/restore`),
  markUrgent: (app: AppName, build: number, note: string) =>
    write<AppRelease>('POST', `${A}/app-releases/${app}/${build}/urgent`, { note }),
  notUrgent: (app: AppName, build: number) => write<AppRelease>('POST', `${A}/app-releases/${app}/${build}/not-urgent`),
  saveAppUpdateSettings: (app: AppName, body: { minVersionCode: number | null; storeVersionCode: number | null; version: number }) =>
    write<AppUpdateSettings>('PUT', `${A}/app-releases/${app}/settings`, body),
  analyticsMoney: (months: number) => api<MoneyView>('GET', `${A}/analytics/money?months=${months}`),
  /** A month's payments (yyyy-MM) as a CSV file */
  analyticsMoneyCsv: (month: string) => apiFile(`${A}/analytics/money/${month}.csv`),
  saveAnalyticsSettings: (body: { playFeeBps: number; userChoiceFeeBps: number; version: number }) =>
    write<FeeSettings>('PUT', `${A}/analytics/settings`, body),
  analyticsSubscriptions: () => api<SubscriptionsView>('GET', `${A}/analytics/subscriptions`),
  /** Every salon behind a subscription tile, 50 a page from page 0. */
  analyticsSubscriptionGroup: (group: SubscriptionGroup, page: number) =>
    api<SubscriptionGroupView>('GET', `${A}/analytics/subscriptions/salons?group=${group}&page=${page}`),
  analyticsPeople: (range: DayRange) => api<PeopleView>('GET', `${A}/analytics/people?${rangeQuery(range)}`),
  analyticsBookings: (range: DayRange, pincode: string | null) =>
    api<BookingsView>('GET', `${A}/analytics/bookings?${rangeQuery(range)}${pincode ? `&pincode=${pincode}` : ''}`),
  analyticsSalons: (sort: 'quiet' | 'bookings', pincode: string | null, page: number) =>
    api<SalonsView>('GET', `${A}/analytics/salons?sort=${sort}&page=${page}${pincode ? `&pincode=${pincode}` : ''}`),
  analyticsVersions: () => api<VersionsView>('GET', `${A}/analytics/app-versions`),
  testMode: () => api<TestModeState>('GET', `${A}/test-mode`),
  testModeOn: (hours: number) => write<TestModeState>('PUT', `${A}/test-mode`, { hours }),
  testModeOff: () => write<TestModeState>('DELETE', `${A}/test-mode`),
  addTestPhone: (phone: string, label: string) =>
    write<TestModeState>('POST', `${A}/test-mode/phones`, { phone, label }),
  removeTestPhone: (phone: string) => write<TestModeState>('DELETE', `${A}/test-mode/phones/${encodeURIComponent(phone)}`),
  addTestEmail: (email: string, label: string) =>
    write<TestModeState>('POST', `${A}/test-mode/emails`, { email, label }),
  removeTestEmail: (email: string) => write<TestModeState>('DELETE', `${A}/test-mode/emails/${encodeURIComponent(email)}`),
}

/** The salons behind a subscription tile. */
export type SubscriptionGroup = 'TRIALS_ENDING' | 'PROBLEMS' | 'GRACE' | 'HIDDEN'

export interface SubscriptionGroupView {
  group: SubscriptionGroup
  salons: AnalyticsSalonLine[]
  more: boolean
}

export const keys = {
  licencesToFollowUp: ['admin', 'shops', 'licences-to-follow-up'] as const,
  licenceAiUsage: ['admin', 'shops', 'licence-ai-usage'] as const,
  all: ['admin'] as const,
  me: ['admin', 'me'] as const,
  dashboard: ['admin', 'dashboard'] as const,
  unreached: ['admin', 'unreached-bookings'] as const,
  shops: ['admin', 'shops'] as const,
  shopList: (type: ShopType, group: ShopGroup, q: string, who: ShopFilter = 'ALL') =>
    ['admin', 'shops', type, group, q.trim(), who] as const,
  shop: (id: string) => ['admin', 'shop', id] as const,
  subscription: (id: string) => ['admin', 'shop', id, 'subscription'] as const,
  freeDays: (id: string) => ['admin', 'shop', id, 'free-days'] as const,
  /** Under tickets: answering or resolving one reads it again. */
  tellMe: (view: 'OPEN' | 'ALL') => ['admin', 'tickets', 'tell-me', view] as const,
  tellMeAll: ['admin', 'tickets', 'tell-me', 'all-open'] as const,
  /** Every shop page at once (an assignment or a Team change may change who visits any of them). */
  shopPages: ['admin', 'shop'] as const,
  /** Outside ['admin', 'shop', id]: refreshing the shop page doesn't ask the earlier entries again. */
  timeline: (id: string, start: TimelineNext | null) =>
    ['admin', 'timeline', id, start?.afterAt ?? null, start?.afterSeq ?? null] as const,
  brands: (q: string) => ['admin', 'brands', q] as const,
  team: ['admin', 'team'] as const,
  coverage: ['admin', 'team', 'coverage'] as const,
  testMode: ['admin', 'test-mode'] as const,
  appReleases: (app: AppName) => ['admin', 'app-releases', app] as const,
  analytics: ['admin', 'analytics'] as const,
  analyticsMoney: (months: number) => ['admin', 'analytics', 'money', months] as const,
  analyticsSubscriptions: ['admin', 'analytics', 'subscriptions'] as const,
  analyticsSubscriptionGroup: (group: SubscriptionGroup) => ['admin', 'analytics', 'subscriptions', group] as const,
  analyticsPeople: (r: DayRange) => ['admin', 'analytics', 'people', r.from, r.to] as const,
  analyticsBookings: (r: DayRange, pincode: string | null) => ['admin', 'analytics', 'bookings', r.from, r.to, pincode] as const,
  analyticsSalons: (sort: string, pincode: string | null) => ['admin', 'analytics', 'salons', sort, pincode] as const,
  analyticsVersions: ['admin', 'analytics', 'versions'] as const,
  tickets: ['admin', 'tickets'] as const,
  ticketList: (view: TicketView, assignee: string | null, pro = false) => ['admin', 'tickets', 'list', view, assignee, pro] as const,
  ticketCounts: ['admin', 'tickets', 'counts'] as const,
  callbacks: ['admin', 'tickets', 'callbacks'] as const,
  walkInWhatsApp: ['admin', 'system', 'whatsapp'] as const,
  whatsAppHolds: ['admin', 'whatsapp', 'holds'] as const,
  subscriptionRefundsFailing: ['admin', 'subscriptions', 'refunds', 'failing'] as const,
  subscriptionsWaiting: ['admin', 'subscriptions', 'waiting'] as const,
  byHand: ['admin', 'subscriptions', 'by-hand'] as const,
  reportedCards: ['admin', 'salon-cards', 'reported'] as const,
  salonCardsByCode: (code: string) => ['admin', 'salon-cards', 'code', code] as const,
  takenOffCards: ['admin', 'salon-cards', 'taken-off'] as const,
  salonCards: (shopId: string) => ['admin', 'salon-cards', 'salon', shopId] as const,
  cardChecks: ['admin', 'salon-cards', 'checks'] as const,
  salonChecks: ['admin', 'salon-checks'] as const,
  checkCounts: ['admin', 'salon-checks', 'counts'] as const,
  checkList: (which: 'photos' | 'taken-off' | 'words' | 'women' | 'prices' | 'numbers') => ['admin', 'salon-checks', which] as const,
  salonByCode: (code: string) => ['admin', 'salon-checks', 'code', code] as const,
  salonPrices: (shopId: string) => ['admin', 'salon-checks', 'prices-of', shopId] as const,
  salonPage: (shopId: string, part: 'photos' | 'shop-photos' | 'women' | 'decisions' | 'page') => ['admin', 'salon-checks', 'salon', shopId, part] as const,
  priceNotes: (page: number) => ['admin', 'salon-checks', 'price-notes', page] as const,
  priceGroup: (shopId: string) => ['admin', 'salon-checks', 'price-group', shopId] as const,
  whatsAppHealth: ['admin', 'tickets', 'whatsapp'] as const,
  away: ['admin', 'tickets', 'away'] as const,
  ticketSearch: (q: string, requester: string | null) => ['admin', 'tickets', 'search', q, requester] as const,
  ticketStats: ['admin', 'tickets', 'stats'] as const,
  ticket: (id: string) => ['admin', 'tickets', 'one', id] as const,
  ticketShopPlan: (id: string) => ['admin', 'tickets', 'one', id, 'shop-plan'] as const,
  ticketOlder: (id: string, start: number | null) => ['admin', 'tickets', 'one', id, 'older', start] as const,
  pushKey: ['admin', 'push-key'] as const,
}

/**
 * How often the dashboard, the document list and the shop lists are read again while the tab is in front (and at
 * once when it comes back), so a salon or document that arrives while one sits open shows up without a reload.
 */
export const LIST_REFRESH_MS = 30_000

/** For a screen that shows only a summary of a list (the start page, the bottom bar): read it only when needed, and less often. */
export interface Slow {
  enabled?: boolean
  every?: number
}

/** An open ticket is a chat: what they write shows within this long (at once with notifications on, see PushMessages). */
export const TICKET_REFRESH_MS = 15_000

/** Pages of a shop list kept fresh on the timer: beyond this, re-reading every loaded page each time costs too much. */
const REFRESHED_PAGES = 2

/** Who is signed in and whether test mode is on. Re-read every minute and on focus, so the banner stays true. */
export function useMe() {
  return useQuery({ queryKey: keys.me, queryFn: adminApi.me, refetchInterval: 60_000, staleTime: 15_000 })
}

/** The contract's "ask every 60 s while the page is open". */
export const UNREACHED_REFRESH_MS = 60_000

export function useUnreachedBookings(enabled: boolean) {
  return useQuery({ queryKey: keys.unreached, queryFn: adminApi.unreached, enabled, staleTime: 10_000, refetchInterval: UNREACHED_REFRESH_MS })
}

export const TELL_ME_PAGE = 50

export function useTellMe(view: 'OPEN' | 'ALL', enabled: boolean = true) {
  return useInfiniteQuery({
    queryKey: keys.tellMe(view),
    queryFn: ({ pageParam }) => adminApi.tellMe(view, pageParam),
    initialPageParam: null as TellMeRequest | null,
    getNextPageParam: (last) => (last.requests.length === TELL_ME_PAGE ? last.requests[last.requests.length - 1] : undefined),
    enabled,
    staleTime: 10_000,
    refetchInterval: (query) => ((query.state.data?.pages.length ?? 0) <= REFRESHED_PAGES ? LIST_REFRESH_MS : false),
  })
}

/** Every request not told yet, for "Asked near here": page after page, the oldest first, at most so many. */
export const TELL_ME_NEAR_MAX = 500

export function useTellMeAll() {
  return useQuery({
    queryKey: keys.tellMeAll,
    queryFn: async () => {
      const requests: TellMeRequest[] = []
      let page: TellMeRequest[]
      do {
        page = (await adminApi.tellMe('OPEN', requests[requests.length - 1] ?? null)).requests
        requests.push(...page)
      } while (page.length === TELL_ME_PAGE && requests.length < TELL_ME_NEAR_MAX)
      return { requests, more: page.length === TELL_ME_PAGE && requests.length >= TELL_ME_NEAR_MAX }
    },
    staleTime: 60_000,
  })
}

export function useDashboard() {
  return useQuery({ queryKey: keys.dashboard, queryFn: adminApi.dashboard, staleTime: 10_000, refetchInterval: LIST_REFRESH_MS })
}

/** Shops per page from the backend (ShopReviewStore.PAGE); a shorter page is the last one. */
export const SHOPS_PAGE = 50

/**
 * A group's shops, longest waiting first, a page at a time. The next page starts after the last shop's statusSince
 * and id (keyset paging), so a group with thousands of shops is never loaded at once. A new search, group or type
 * is a new key: it starts again from the first page.
 */
export function useShopList(type: ShopType, group: ShopGroup, q: string, who: ShopFilter = 'ALL') {
  return useInfiniteQuery({
    queryKey: keys.shopList(type, group, q, who),
    initialPageParam: null as AdminShop | null,
    queryFn: ({ pageParam, signal }) => adminApi.shops(type, group, q, pageParam, signal, who),
    getNextPageParam: (last: AdminShop[]) => (last.length < SHOPS_PAGE ? undefined : last[last.length - 1]),
    // Keep the last answer on screen while a new search is on its way.
    placeholderData: keepPreviousData,
    staleTime: 10_000,
    // Every loaded page is read again each time, so only while one or two are loaded (a long scroll still refreshes
    // when the tab comes back)
    refetchInterval: (query) => ((query.state.data?.pages.length ?? 0) <= REFRESHED_PAGES ? LIST_REFRESH_MS : false),
  })
}

/**
 * A shop's page. Its photo links last a few minutes, so it is re-read every 4 minutes while open (not every 30
 * seconds like the lists: each read signs new links, so the photos would load again and a playing video restart).
 */
/** The super admins' licences to follow up (Businesses → Salon), refreshed like the lists. */
export function useLicencesToFollowUp(enabled: boolean) {
  return useQuery({ queryKey: keys.licencesToFollowUp, queryFn: adminApi.licencesToFollowUp, enabled, staleTime: 10_000, refetchInterval: LIST_REFRESH_MS })
}

export function useLicenceAiUsage(enabled: boolean) {
  return useQuery({ queryKey: keys.licenceAiUsage, queryFn: adminApi.licenceAiUsage, enabled, staleTime: 10_000, refetchInterval: LIST_REFRESH_MS })
}

export function useShopDetail(id: string) {
  return useQuery({ queryKey: keys.shop(id), queryFn: () => adminApi.shop(id), refetchInterval: 4 * 60_000 })
}

/**
 * A shop's earlier timeline entries, 50 a page, after the shop page's first 50 (`start` = its `timelineNext`). Asked
 * only once "Show earlier entries" is tapped (`enabled`). Keyed by `start`: when new entries push the first 50 down
 * (a note, a decision), the shop page's `timelineNext` changes and the earlier entries start again from there, so
 * nothing is missing between the two or shown twice. Old entries don't change, so loaded pages are never asked again
 * (no refetch on focus); the memory grows only with the admin's taps.
 */
export function useEarlierTimeline(id: string, start: TimelineNext | null, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: keys.timeline(id, start),
    initialPageParam: start,
    queryFn: ({ pageParam, signal }) => adminApi.timeline(id, pageParam!, signal),
    getNextPageParam: (last: TimelinePage) => last.next ?? undefined,
    enabled: enabled && start !== null,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })
}

/** The team (super admins only), or nothing while `enabled` is false (a field agent never asks). */
export function useTeam(enabled = true) {
  return useQuery({ queryKey: keys.team, queryFn: adminApi.team, enabled })
}

export function useCoverage() {
  return useQuery({ queryKey: keys.coverage, queryFn: adminApi.coverage })
}

/** One app's settings and its releases, newest first, 20 a page ("Show older" asks for the next). */
export function useAppReleases(app: AppName) {
  return useInfiniteQuery({
    queryKey: keys.appReleases(app),
    queryFn: ({ pageParam }) => adminApi.appReleases(app, pageParam),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => (last.more ? last.releases[last.releases.length - 1]?.build : undefined),
  })
}

// Analytics: worked out hourly by the backend, so nothing here asks more often than every 5 minutes
const ANALYTICS_STALE = 5 * 60 * 1000

export function useAnalyticsMoney(months: number) {
  return useQuery({ queryKey: keys.analyticsMoney(months), queryFn: () => adminApi.analyticsMoney(months), staleTime: ANALYTICS_STALE })
}

export function useAnalyticsSubscriptions() {
  return useQuery({ queryKey: keys.analyticsSubscriptions, queryFn: adminApi.analyticsSubscriptions, staleTime: ANALYTICS_STALE })
}

export function useAnalyticsPeople(range: DayRange) {
  return useQuery({
    queryKey: keys.analyticsPeople(range),
    queryFn: () => adminApi.analyticsPeople(range),
    staleTime: ANALYTICS_STALE,
    placeholderData: keepPreviousData,
  })
}

export function useAnalyticsBookings(range: DayRange, pincode: string | null) {
  return useQuery({
    queryKey: keys.analyticsBookings(range, pincode),
    queryFn: () => adminApi.analyticsBookings(range, pincode),
    staleTime: ANALYTICS_STALE,
    placeholderData: keepPreviousData,
  })
}

export function useAnalyticsSalons(sort: 'quiet' | 'bookings', pincode: string | null) {
  return useInfiniteQuery({
    queryKey: keys.analyticsSalons(sort, pincode),
    queryFn: ({ pageParam }) => adminApi.analyticsSalons(sort, pincode, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.more ? pages.length : undefined),
    staleTime: ANALYTICS_STALE,
  })
}

export function useAnalyticsVersions() {
  return useQuery({ queryKey: keys.analyticsVersions, queryFn: adminApi.analyticsVersions, staleTime: ANALYTICS_STALE })
}

export function useTestMode() {
  return useQuery({ queryKey: keys.testMode, queryFn: adminApi.testMode })
}

/** Tickets per page from the backend (TicketService.PAGE); a shorter page is the last one. */
export const TICKETS_PAGE = 50

/** A ticket list, newest activity first, a page at a time; refreshed every 30 seconds while in front. */
export function useTicketList(view: TicketView, assignee: string | null, pro = false, { enabled = true, every = LIST_REFRESH_MS }: Slow = {}) {
  return useInfiniteQuery({
    queryKey: keys.ticketList(view, assignee, pro),
    enabled,
    initialPageParam: null as TicketSummary | null,
    queryFn: ({ pageParam, signal }) => adminApi.tickets(view, assignee, pageParam, signal, pro),
    getNextPageParam: (last: TicketSummary[]) => (last.length < TICKETS_PAGE ? undefined : last[last.length - 1]),
    placeholderData: keepPreviousData,
    staleTime: 10_000,
    refetchInterval: (query) => ((query.state.data?.pages.length ?? 0) <= REFRESHED_PAGES ? every : false),
  })
}

/** The menu badge: my tickets waiting on us (and Unassigned for super admins). */
export function useAway(enabled: boolean) {
  return useQuery({ queryKey: keys.away, queryFn: adminApi.away, enabled, staleTime: 10_000 })
}

export function useTicketCounts(enabled: boolean) {
  return useQuery({ queryKey: keys.ticketCounts, queryFn: adminApi.ticketCounts, enabled, staleTime: 10_000, refetchInterval: LIST_REFRESH_MS })
}

/** The By hand list (super admins), read again every 30 seconds while in front. */
export function useByHand() {
  return useQuery({ queryKey: keys.byHand, queryFn: adminApi.byHand, staleTime: 10_000, refetchInterval: LIST_REFRESH_MS })
}

/** Salon plans' refunds failing (super admins), read again every 30 seconds while in front. */
export function useSubscriptionRefundsFailing() {
  return useQuery({ queryKey: keys.subscriptionRefundsFailing, queryFn: adminApi.subscriptionRefundsFailing, staleTime: 10_000, refetchInterval: LIST_REFRESH_MS })
}

/**
 * Walk-ins' WhatsApp live or not: it changes only when the backend is set up, so read every 5 minutes at most, once
 * for every screen that shows it. An older backend (404): nothing shown.
 */
export function useWalkInWhatsAppLive() {
  return useQuery({ queryKey: keys.walkInWhatsApp, queryFn: adminApi.walkInWhatsApp, staleTime: 5 * 60_000, retry: false })
}

/** Salons held by the WhatsApp safety brake (super admins), read again every 30 seconds while in front. */
export function useWhatsAppHolds(enabled = true) {
  return useQuery({ queryKey: keys.whatsAppHolds, queryFn: adminApi.whatsAppHolds, enabled, staleTime: 10_000, refetchInterval: LIST_REFRESH_MS })
}

export function useReportedCards(enabled = true, page = 1, every = LIST_REFRESH_MS) {
  return useQuery({ queryKey: [...keys.reportedCards, page], queryFn: () => adminApi.reportedCards(page), enabled, staleTime: 10_000, refetchInterval: every, placeholderData: keepPreviousData })
}

export function useTakenOffCards() {
  return useQuery({ queryKey: keys.takenOffCards, queryFn: adminApi.takenOffCards, staleTime: 10_000, refetchInterval: LIST_REFRESH_MS })
}

export function useSalonCards(by: { shopId: string } | { code: string }) {
  return useQuery({
    queryKey: 'code' in by ? keys.salonCardsByCode(by.code) : keys.salonCards(by.shopId),
    queryFn: () => ('code' in by ? adminApi.salonCardsByCode(by.code) : adminApi.salonCards(by.shopId)),
    staleTime: 10_000,
    refetchInterval: LIST_REFRESH_MS,
  })
}

export function useCardChecks(enabled = true, every = LIST_REFRESH_MS) {
  return useQuery({ queryKey: keys.cardChecks, queryFn: adminApi.cardChecks, enabled, staleTime: 10_000, refetchInterval: every })
}

/* Salon checks: read again on the lists' timer, so a colleague's decision shows. */
const CHECK = { staleTime: 10_000, refetchInterval: LIST_REFRESH_MS }

export function useCheckCounts(enabled = true, every = LIST_REFRESH_MS) {
  return useQuery({ queryKey: keys.checkCounts, queryFn: adminApi.checkCounts, enabled, ...CHECK, refetchInterval: every })
}
/**
 * A "Salon checks" list, 50 a page from page 1: "Show more" asks for the next while the last one came full. Reading again
 * (after a decision, or on the timer) starts from page 1. One that moved between pages meanwhile is shown once.
 */
function useCheckPages<P, T>(queryKey: readonly unknown[], read: (page: number) => Promise<P>, itemsOf: (page: P) => T[], idOf: (item: T) => string, { enabled = true, every = LIST_REFRESH_MS }: Slow = {}) {
  return useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) => read(pageParam),
    initialPageParam: 1,
    getNextPageParam: (last: P, all) => (itemsOf(last).length >= CHECKS_PAGE && all.length < 1000 ? all.length + 1 : undefined),
    select: (data) => [...new Map(data.pages.flatMap(itemsOf).map((item) => [idOf(item), item])).values()],
    ...CHECK,
    enabled,
    refetchInterval: every,
  })
}
export function useWorkPhotos(which: 'photos' | 'taken-off', slow?: Slow) {
  return useCheckPages(keys.checkList(which), which === 'photos' ? adminApi.workPhotos : adminApi.workPhotosOff, (p) => p.photos, (p) => p.id, slow)
}
export function usePageWords(slow?: Slow) {
  return useCheckPages(keys.checkList('words'), adminApi.pageWords, (p) => p, (w) => w.id, slow)
}
export function useWomenStaff(slow?: Slow) {
  return useCheckPages(keys.checkList('women'), adminApi.womenStaff, (p) => p, (w) => w.shopId, slow)
}
export function usePaidMore() {
  return useCheckPages(keys.checkList('prices'), adminApi.paidMore, (p) => p, (s) => s.shopId)
}
export function useLandlines(slow?: Slow) {
  return useCheckPages(keys.checkList('numbers'), adminApi.landlines, (p) => p, (n) => n.shopId, slow)
}
export function useSalonByCode(code: string | null) {
  return useQuery({ queryKey: keys.salonByCode(code ?? ''), queryFn: () => adminApi.salonByCode(code!), enabled: code !== null, retry: false })
}
export function useSalonPage(shopId: string) {
  return useQuery({ queryKey: keys.salonPage(shopId, 'page'), queryFn: () => adminApi.salonPage(shopId), ...CHECK })
}
export function useSalonPrices(shopId: string, enabled = true) {
  return useQuery({ queryKey: keys.salonPrices(shopId), queryFn: () => adminApi.salonPrices(shopId), enabled, ...CHECK })
}
export function useSalonWorkPhotos(shopId: string, enabled = true) {
  return useQuery({ queryKey: keys.salonPage(shopId, 'photos'), queryFn: () => adminApi.salonWorkPhotos(shopId), enabled, ...CHECK })
}
export function useSalonShopPhotos(shopId: string, enabled = true) {
  // Its links last a few minutes, and each read signs new ones: not on the lists' quick timer
  return useQuery({ queryKey: keys.salonPage(shopId, 'shop-photos'), queryFn: () => adminApi.salonShopPhotos(shopId), staleTime: 10_000, refetchInterval: 4 * 60_000, enabled })
}
export function useSalonWomenStaff(shopId: string) {
  return useQuery({ queryKey: keys.salonPage(shopId, 'women'), queryFn: () => adminApi.salonWomenStaff(shopId), ...CHECK })
}
export function useSalonDecisions(shopId: string) {
  return useCheckPages(keys.salonPage(shopId, 'decisions'), (page) => adminApi.salonDecisions(shopId, page), (p) => p, (d) => `${d.at}|${d.about}|${d.decision}|${d.item}`)
}
/** Super admins only. */
export function usePriceNotes(page: number, enabled = true, every = LIST_REFRESH_MS) {
  return useQuery({ queryKey: keys.priceNotes(page), queryFn: () => adminApi.priceNotes(page), enabled, placeholderData: keepPreviousData, ...CHECK, refetchInterval: every })
}
/** Super admins only. */
export function usePriceGroup(shopId: string, enabled = true) {
  return useQuery({ queryKey: keys.priceGroup(shopId), queryFn: () => adminApi.priceGroup(shopId), enabled, ...CHECK })
}

/** The More menu's alert for failing refunds (super admins only). */
export function useSubscriptionsWaiting(enabled: boolean) {
  return useQuery({ queryKey: keys.subscriptionsWaiting, queryFn: adminApi.subscriptionsWaiting, enabled, staleTime: 30_000, refetchInterval: 60_000 })
}

/** Call-backs waiting a page (CallbackService.WAITING_MAX); a shorter page is the last. */
export const CALLBACKS_PAGE = 200

/**
 * Call-backs waiting, oldest due first, a page at a time ("Show more call-backs"). Read again every 30 seconds while
 * the view is in front (never in the background), while no more than two pages are loaded.
 */
export function useCallbacksWaiting(enabled: boolean = true) {
  return useInfiniteQuery({
    queryKey: keys.callbacks,
    enabled,
    initialPageParam: null as CallbackWaiting | null,
    queryFn: ({ pageParam, signal }) => adminApi.callbacks(pageParam, signal),
    getNextPageParam: (last: CallbackWaiting[]) => (last.length < CALLBACKS_PAGE ? undefined : last[last.length - 1]),
    staleTime: 10_000,
    refetchInterval: (query) => ((query.state.data?.pages.length ?? 0) <= REFRESHED_PAGES ? LIST_REFRESH_MS : false),
  })
}

/** WhatsApp's link and failed events, read with the lists (a disconnected number shows a banner). */
export function useWhatsAppHealth() {
  return useQuery({ queryKey: keys.whatsAppHealth, queryFn: adminApi.whatsAppHealth, staleTime: 30_000, refetchInterval: LIST_REFRESH_MS })
}

export function useTicketStats(enabled: boolean) {
  return useQuery({ queryKey: keys.ticketStats, queryFn: adminApi.ticketStats, enabled, staleTime: 10_000, refetchInterval: LIST_REFRESH_MS })
}

/**
 * A ticket, re-read every 30 seconds while open so a new message from them shows up. A resolved one isn't polled; it
 * is read again on coming back to the tab (a reply that reopens it shows then).
 */
/**
 * The ticket person's salon plan (support's read-only summary). Not tried again on a 404 (the person works in no
 * salon, or an older backend): nothing is shown then.
 */
export function useTicketShopPlan(id: string) {
  return useQuery({ queryKey: keys.ticketShopPlan(id), queryFn: () => adminApi.ticketShopPlan(id), staleTime: 60_000, retry: (n, e) => !(e instanceof ApiError && e.status === 404) && n < 2 })
}

export function useTicket(id: string) {
  return useQuery({
    queryKey: keys.ticket(id),
    queryFn: () => adminApi.ticket(id),
    // Never while the tab is hidden (TanStack's default). A resolved one too: they may write again in the chat
    refetchInterval: (q) => (q.state.data?.ticket.status === 'RESOLVED' ? 60_000 : TICKET_REFRESH_MS),
  })
}

/**
 * The messages before `start` (null: not asked for), 100 a page, the newest page first. Read again every 10 minutes while
 * shown: their files' links last about 15.
 */
export function useOlderMessages(id: string, start: number | null) {
  return useInfiniteQuery({
    queryKey: keys.ticketOlder(id, start),
    initialPageParam: start ?? 0,
    queryFn: ({ pageParam, signal }) => adminApi.ticketMessages(id, pageParam, signal),
    getNextPageParam: (last: TicketMessagePage) => (last.olderMessages && last.messages.length > 0 ? last.messages[0].seq : undefined),
    enabled: start !== null,
    staleTime: 10 * 60_000,
    refetchInterval: 10 * 60_000,
  })
}

/** A search (or one person's tickets): asked only once something is typed or chosen. */
/** Tickets per page of a search (TicketService.PAGE); a shorter page is the last. */
export const TICKET_SEARCH_PAGE = 50

/** A search's tickets, 50 a page: every one of a person's tickets can be reached with "Show more tickets". */
export function useTicketSearch(q: string, requester: string | null) {
  return useInfiniteQuery({
    queryKey: keys.ticketSearch(q, requester),
    queryFn: ({ signal, pageParam }) => adminApi.searchTickets(q || null, requester, signal, pageParam),
    initialPageParam: null as TicketSummary | null,
    getNextPageParam: (last: TicketSummary[]) => (last.length < TICKET_SEARCH_PAGE ? undefined : last[last.length - 1]),
    enabled: q.length > 0 || requester !== null,
    staleTime: 10_000,
    placeholderData: keepPreviousData,
  })
}

/** Every salon behind a subscription tile, page by page ("Show more salons"). */
export function useSubscriptionGroup(group: SubscriptionGroup) {
  return useInfiniteQuery({
    queryKey: keys.analyticsSubscriptionGroup(group),
    queryFn: ({ pageParam }) => adminApi.analyticsSubscriptionGroup(group, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last: SubscriptionGroupView, all) => (last.more ? all.length : undefined),
    staleTime: 60_000,
  })
}
