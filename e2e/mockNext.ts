/**
 * The next round's admin calls in the fake backend (backend `feat/loyalty-switch-2026-12`: BookingAlerts, FreeDays,
 * TicketService.tellMe), in the server's order of checks and with its codes. Who may call is decided here too.
 */
type Json = Record<string, unknown>
export interface NextAnswer {
  status: number
  body?: unknown
}

const DAY = 86_400_000
/** SalonDayService.LATE_ALLOWANCE: a booking leaves the list this long after its time. */
const LATE_ALLOWANCE = 10 * 60_000

export interface MockFreeDays {
  newCustomers?: number
  blocked?: 'ALREADY_PAID' | 'PAYMENT_ON_ITS_WAY' | 'SALON_CLOSED' | null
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
  /** With `assigneeId`: a support person sees their own */
  tellMe: Json[] = []

  /** A booking that reached no phone; `inMinutes` from now is when the customer comes. */
  addUnreached(over: Json & { inMinutes?: number } = {}): Json {
    const i = this.unreached.length + 1
    const { inMinutes = 120, ...rest } = over
    const line: Json = {
      bookingId: `booking${i}`, salonId: 'salon-a', shopCode: 1042, salonName: 'Sharma Hair', area: 'Yapral', city: 'Hyderabad',
      publicNumber: '04023456789', ownerName: 'Ramesh', ownerNumber: '9848012345', bookingNo: `SB7K3Q${i}`,
      startsAt: new Date(Date.now() + inMinutes * 60_000).toISOString(), services: ['Haircut'], barber: 'Ravi',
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

    const free = p.match(/^\/admin\/shops\/([^/]+)\/subscription\/free-days$/)
    if (free) {
      if (!who.superAdmin) return fail(403, 'SUPER_ADMIN_ONLY', 'Only the super admin can do this.')
      const shopId = free[1]
      const s = subscriptions.get(shopId)
      const notStarted = () => fail(409, 'SUBSCRIPTION_NOT_STARTED', "This salon's subscription hasn't started yet.")
      const f = this.freeDays.get(shopId) ?? {}
      const until = () => new Date(Math.max(Date.parse(s!.trialEndsAt), Date.now()) + 30 * DAY).toISOString()
      const autoPay = () => s!.status === 'AUTHENTICATED' || s!.status === 'ACTIVE' || s!.status === 'PENDING' || s!.status === 'HALTED'
      const blocked = () => (f.given ? 'ALREADY_GIVEN' : s!.paidUntil ? 'ALREADY_PAID' : (f.blocked ?? null))
      const view = () => ({ newCustomers: f.newCustomers ?? 0, trialEndsAt: s!.trialEndsAt, until: until(), autoPay: autoPay(), blocked: blocked(), given: f.given ?? null })
      if (method === 'GET') return s ? { status: 200, body: view() } : notStarted()
      const reason = (name: string, value: unknown) => {
        const n = typeof value === 'string' ? value.trim().length : 0
        return n < 3 || n > 300 ? fail(400, 'VALIDATION_FAILED', 'Some fields are not valid', { [name]: '3 to 300 characters' }) : null
      }
      const why = reason('reason', body?.reason)
      if (why) return why
      const override = typeof body?.overrideReason === 'string' && body.overrideReason.trim() ? body.overrideReason.trim() : null
      if (override) {
        const bad = reason('overrideReason', override)
        if (bad) return bad
      }
      if (!s) return notStarted()
      const no = blocked()
      if (no) return fail(409, no, no === 'ALREADY_GIVEN' ? 'This salon had its 30 more free days.' : "They can't be given now.")
      const came = f.newCustomers ?? 0
      if (came > 0 && !override) return fail(409, 'HAS_NEW_CUSTOMERS', 'Clozest brought this salon new customers.', { newCustomers: came })
      const stops = autoPay()
      if (stops && body?.stopAutoPay !== true) return fail(409, 'AUTOPAY_ON', 'AutoPay has to stop.')
      const to = until()
      f.given = { at: new Date().toISOString(), by: who.name, reason: (body!.reason as string).trim(), overrideReason: came ? override : null, newCustomers: came, until: to }
      this.freeDays.set(shopId, f)
      s.trialEndsAt = to
      if (stops) s.status = 'CANCELLED'
      timeline(shopId, `30 more free days given by a super admin: ${f.given.reason as string}`)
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
