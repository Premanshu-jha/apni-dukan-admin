/**
 * The next round's admin calls in the fake backend (backend `feat/loyalty-switch-2026-12`: BookingAlerts, FreeDays,
 * TicketService.tellMe), in the server's order of checks and with its codes. Who may call is decided here too.
 */
type Json = Record<string, unknown>
export interface NextAnswer {
  status: number
  body?: unknown
  headers?: Record<string, string>
}

const DAY = 86_400_000
/** SalonDayService.LATE_ALLOWANCE: a booking leaves the list this long after its time. */
const LATE_ALLOWANCE = 10 * 60_000
/** BookingAlerts.NUMBER_FROM and its two limits for one person. */
const NUMBER_FROM = 3 * 3_600_000
const NUMBERS_PER_HOUR = 30
const NUMBERS_PER_DAY = 60
/** SubscriptionService.overAtRazorpay */
const OVER = ['CANCELLED', 'COMPLETED', 'EXPIRED']

/** FreeDays.refused: the server's own words. */
const REFUSED: Record<string, string> = {
  ALREADY_GIVEN: 'This salon had its 30 more free days.',
  ALREADY_PAID: 'This salon has paid for a month already.',
  PAYMENT_ON_ITS_WAY: 'A payment of this salon is on its way. Tap Check payment again, or look again tomorrow.',
  AUTOPAY_ON: 'AutoPay is on and would take its first payment on the old day. Stop AutoPay first.',
  AUTOPAY_STOPPING: "Razorpay hasn't stopped the AutoPay yet. Try again in a few minutes.",
  GOOGLE_PLAY_PENDING: "The owner started a payment in Google Play that isn't finished. Look again tomorrow.",
  TRY_AGAIN: 'Something changed at this salon just now. Nothing was given. Look again, then try again.',
  GOOGLE_PLAY_ON: 'This salon pays through Google Play.',
  PLAN_CHANGE_WAITING: 'The owner is changing the plan. Wait until that is done or over.',
  PAYMENT_SCREEN_OPEN: 'The owner opened the payment screen. Ask them not to pay, and try again in about an hour.',
  SALON_CLOSED: 'This salon is closed.',
}

type Blocked = 'ALREADY_PAID' | 'SALON_CLOSED' | 'GOOGLE_PLAY_ON' | 'GOOGLE_PLAY_PENDING' | 'PLAN_CHANGE_WAITING' | 'PAYMENT_SCREEN_OPEN'

export interface MockFreeDays {
  newCustomers?: number
  /** Over: nobody ever booked */
  bookings?: Partial<Record<'made' | 'came' | 'missed' | 'neverStarted' | 'cancelledBySalon' | 'cancelledByCustomer' | 'toCome', number>>
  /** What the server knows itself, besides the salon's AutoPay and paid month */
  blocked?: Blocked | null
  /** What Razorpay says when it is asked, only on the POST: a payment not counted yet, a stop not done, ids it doesn't know, or silence */
  razorpay?: { notCounted?: boolean; stopping?: boolean; unknown?: string[]; silent?: boolean }
  /** Something changes at the salon while Razorpay is asked, once: 409 TRY_AGAIN */
  changesMeanwhile?: boolean
  given?: Json | null
}

export interface MockWho {
  id: string
  name: string | null
  superAdmin: boolean
  /** Support people and super admins */
  handles: boolean
}

type Subscriptions = Map<string, { trialEndsAt: string; paidUntil: string | null; status: string | null }>

export class MockNext {
  unreached: Json[] = []
  notSending: Json | null = null
  /** By shop id; nothing here: nobody new, nothing in the way */
  freeDays = new Map<string, MockFreeDays>()
  /** Customers' numbers by booking id; else 9848012345 */
  customerNumbers = new Map<string, string>()
  /** Every number shown (the team's change log and the booking's history): who looked, and at which booking */
  numbersShown: Array<{ by: string; bookingId: string; at: number }> = []
  /** With `assigneeId`: a support person sees their own */
  tellMe: Json[] = []

  /** A booking that reached no phone; `inMinutes` from now is when the customer comes. */
  addUnreached(over: Json & { inMinutes?: number } = {}): Json {
    const i = this.unreached.length + 1
    const { inMinutes = 120, ...rest } = over
    const line: Json = {
      bookingId: `booking${i}`, salonId: 'salon-a', shopCode: 1042, salonName: 'Sharma Hair', area: 'Yapral', city: 'Hyderabad',
      publicNumber: '04023456789', ownerName: 'Ramesh', ownerNumber: '9848012345', bookingNo: `SB7K3Q${i}`,
      startsAt: new Date(Date.now() + inMinutes * 60_000).toISOString(), services: ['Haircut'], barber: 'Ravi', customerName: 'Asha',
      bookedAt: new Date(Date.now() - 3_600_000).toISOString(), moved: false, why: 'NO_PHONE', since: new Date().toISOString(), ...rest,
    }
    this.unreached.push(line)
    return line
  }

  addTellMe(n: number, over: Json = {}): Json {
    const request: Json = {
      id: `tell${n}`, number: `CLZ-${1000 + n}`, status: 'OPEN', requester: `Asha ${n}`,
      words: 'Please tell me when a salon opens near me.\nLocation: 28.627, 77.372',
      askedAt: new Date(Date.UTC(2026, 11, 1) + n * 60_000).toISOString(), answeredAt: null, resolvedAt: null,
      assigneeName: 'Deepak', assigneeId: 'u9', ...over,
    }
    this.tellMe.push(request)
    return request
  }

  handle(method: string, p: string, url: URL, body: Json | undefined, who: MockWho, subscriptions: Subscriptions, timeline: (shopId: string, note: string) => void): NextAnswer | null {
    const fail = (status: number, code: string, message: string, details: Json = {}) => ({ status, body: { code, message, details } })

    if (p === '/admin/unreached-bookings' || p === '/admin/unreached-bookings/called') {
      if (!who.handles) return fail(403, 'SUPPORT_ONLY', 'Only support can do this.')
      if (method === 'POST') {
        const ids = body?.bookingIds
        if (!Array.isArray(ids) || ids.length < 1 || ids.length > 50) {
          return fail(400, 'VALIDATION_FAILED', 'Some fields are not valid', { bookingIds: '1 to 50' })
        }
        this.unreached = this.unreached.filter((b) => !ids.includes(b.bookingId))
      }
      const waiting = this.unreached
        .filter((b) => Date.parse(b.startsAt as string) > Date.now() - LATE_ALLOWANCE)
        .sort((a, b) => String(a.startsAt).localeCompare(String(b.startsAt)))
      return { status: 200, body: { bookings: waiting.slice(0, 50), more: waiting.length > 50, notSending: this.notSending } }
    }

    const number = p.match(/^\/admin\/unreached-bookings\/([^/]+)\/customer-number$/)
    if (number && method === 'POST') {
      if (!who.handles) return fail(403, 'SUPPORT_ONLY', 'Only support can do this.')
      const now = Date.now()
      const b = this.unreached.find((x) => x.bookingId === number[1])
      const starts = b ? Date.parse(b.startsAt as string) : 0
      if (!b || starts <= now - LATE_ALLOWANCE) return fail(409, 'NOT_WAITING', "This booking isn't on the list any more.")
      if (now < starts - NUMBER_FROM) {
        return fail(409, 'TOO_EARLY', "The customer's number is shown from 3 hours before the visit. Try the salon again until then.", { from: new Date(starts - NUMBER_FROM).toISOString() })
      }
      const within = (ms: number) => this.numbersShown.filter((x) => x.by === who.id && x.at > now - ms)
      const left = (looks: Array<{ at: number }>, ms: number) => String(Math.ceil((looks[0].at + ms - now) / 1000))
      const hour = within(3_600_000)
      if (hour.length >= NUMBERS_PER_HOUR) {
        return { ...fail(429, 'TOO_MANY_REQUESTS', 'Too many numbers in the last hour. Please try again a little later.'), headers: { 'Retry-After': left(hour, 3_600_000) } }
      }
      const day = within(DAY)
      if (day.length >= NUMBERS_PER_DAY) {
        return { ...fail(429, 'TOO_MANY_REQUESTS', "You have looked at as many customers' numbers as one person may in a day. Ask somebody else on the team."), headers: { 'Retry-After': left(day, DAY) } }
      }
      this.numbersShown.push({ by: who.id, bookingId: number[1], at: now })
      return { status: 200, body: { name: b.customerName, phone: this.customerNumbers.get(number[1]) ?? '9848012345' } }
    }

    const free = p.match(/^\/admin\/shops\/([^/]+)\/subscription\/free-days$/)
    if (free) {
      if (!who.superAdmin) return fail(403, 'SUPER_ADMIN_ONLY', 'Only the super admin can do this.')
      const shopId = free[1]
      const s = subscriptions.get(shopId)
      const notStarted = () => fail(409, 'SUBSCRIPTION_NOT_STARTED', "This salon's subscription hasn't started yet.")
      const f = this.freeDays.get(shopId) ?? {}
      const until = () => new Date(Math.max(Date.parse(s!.trialEndsAt), Date.now()) + 30 * DAY).toISOString()
      // SubscriptionService.autoPayApproved: approved and not over, also when its last charge failed
      const autoPay = () => !!s!.status && s!.status !== 'CREATED' && !OVER.includes(s!.status)
      const chargeDue = () => (s!.status === 'AUTHENTICATED' || s!.status === 'ACTIVE') && Date.now() >= Date.parse(s!.trialEndsAt) && Date.now() < Date.parse(s!.trialEndsAt) + DAY
      const blocked = () =>
        f.given ? 'ALREADY_GIVEN' : s!.paidUntil ? 'ALREADY_PAID' : f.blocked === 'SALON_CLOSED' || f.blocked === 'GOOGLE_PLAY_ON' || f.blocked === 'GOOGLE_PLAY_PENDING' ? f.blocked
          : autoPay() ? (chargeDue() ? 'PAYMENT_ON_ITS_WAY' : 'AUTOPAY_ON') : (f.blocked ?? null)
      const bookings = { made: 0, came: 0, missed: 0, neverStarted: 0, cancelledBySalon: 0, cancelledByCustomer: 0, toCome: 0, ...f.bookings }
      const view = () => ({ newCustomers: f.newCustomers ?? 0, bookings, trialEndsAt: s!.trialEndsAt, until: until(), blocked: blocked(), given: f.given ?? null })
      if (method === 'GET') return s ? { status: 200, body: view() } : notStarted()
      const reason = (name: string, value: unknown) => {
        const n = typeof value === 'string' ? value.trim().length : 0
        return n < 3 || n > 300 ? fail(400, 'VALIDATION_FAILED', 'Some fields are not valid', { [name]: '3 to 300 characters' }) : null
      }
      // fail-on-unknown-properties: a field the server doesn't have is refused before anything else
      const strange = Object.keys(body ?? {}).find((k) => !['reason', 'overrideReason', 'notAtRazorpay'].includes(k))
      if (strange) return fail(400, 'UNKNOWN_FIELD', `'${strange}' is not a field of this request`, { field: strange })
      const why = reason('reason', body?.reason)
      if (why) return why
      const override = typeof body?.overrideReason === 'string' && body.overrideReason.trim() ? body.overrideReason.trim() : null
      if (override) {
        const bad = reason('overrideReason', override)
        if (bad) return bad
      }
      const searched = (body?.notAtRazorpay ?? []) as string[]
      if (searched.length > 20 || !searched.every((x) => /^sub_[A-Za-z0-9]{1,36}$/.test(x))) return fail(400, 'VALIDATION_FAILED', 'Some fields are not valid', { notAtRazorpay: 'the subscriptions the last answer named' })
      if (!s) return notStarted()
      const refused = (code: string) => fail(409, code, REFUSED[code])
      const came = f.newCustomers ?? 0
      const no = blocked()
      if (no && no !== 'AUTOPAY_ON') return refused(no)
      if (!no && came > 0 && !override) return fail(409, 'HAS_NEW_CUSTOMERS', 'Clozest brought this salon new customers. Say why it gets free days all the same.', { newCustomers: came })
      const there = f.razorpay ?? {}
      if (there.silent) return { ...fail(503, 'PAYMENTS_UNAVAILABLE', "Couldn't reach the payment service. Please try again in a minute."), headers: { 'Retry-After': '30' } }
      // Before AUTOPAY_ON: nobody stops an AutoPay that has just paid
      if (there.notCounted) return refused('PAYMENT_ON_ITS_WAY')
      if (no) return refused(no)
      if (f.changesMeanwhile) {
        f.changesMeanwhile = false
        return refused('TRY_AGAIN')
      }
      if (there.stopping) return refused('AUTOPAY_STOPPING')
      const unknown = there.unknown ?? []
      if (!unknown.every((x) => searched.includes(x))) {
        return fail(409, 'NOT_AT_RAZORPAY', "Razorpay doesn't know this salon's AutoPay. Search for it in Razorpay's dashboard, in live mode, before you give the days.", { subscriptions: unknown })
      }
      const to = until()
      f.given = { at: new Date().toISOString(), by: who.name, reason: (body!.reason as string).trim(), overrideReason: came ? override : null, newCustomers: came, until: to }
      this.freeDays.set(shopId, f)
      s.trialEndsAt = to
      timeline(shopId, `30 more free days given by a super admin: ${f.given.reason as string}`)
      if (unknown.length > 0) timeline(shopId, `Searched for in Razorpay and not there: ${unknown.join(', ')}`)
      return { status: 200, body: view() }
    }

    if (p === '/admin/tickets/tell-me' && method === 'GET') {
      if (!who.handles) return fail(403, 'SUPPORT_ONLY', 'Only support can do this.')
      const view = url.searchParams.get('view') || 'OPEN'
      if (view !== 'OPEN' && view !== 'ALL') return fail(400, 'VALIDATION_FAILED', 'Some fields are not valid', { view: 'OPEN or ALL' })
      const after = url.searchParams.get('after')
      const afterId = url.searchParams.get('afterId')
      if (!after !== !afterId) return fail(400, 'VALIDATION_FAILED', 'Some fields are not valid', { afterId: 'send after and afterId together' })
      const theirs = this.tellMe.filter((r) => who.superAdmin || r.assigneeId === who.id)
      const key = (r: Json) => `${r.askedAt as string} ${r.id as string}`
      const rows = theirs
        .filter((r) => view === 'ALL' || r.status !== 'RESOLVED')
        .sort((a, b) => key(a).localeCompare(key(b)))
        .filter((r) => !after || key(r) > `${after} ${afterId}`)
        .slice(0, 50)
      return {
        status: 200,
        body: { open: theirs.filter((r) => r.status !== 'RESOLVED').length, requests: rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== 'assigneeId'))) },
      }
    }
    return null
  }
}
