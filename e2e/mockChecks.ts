/*
 * The fake of AdminSalonPageController ("Salon checks", support people and super admins) and AdminPriceGroupController
 * (super admins; a salon's prices also the field agent it is assigned to): the backend's paths, field names, error codes
 * and paging (backend feat/city-and-profile-2026-12, 417aab36), with the second round as arjun-fixes-contract.md describes it (not yet built there).
 */
type Json = Record<string, unknown>

export interface Answer {
  status: number
  body?: unknown
}

export const NOTES_PAGE = 20
const LISTED = 50

const ok = (body?: unknown, status = 200): Answer => ({ status, body })
const fail = (status: number, code: string, message: string, details: Json = {}): Answer => ({ status, body: { code, message, details } })
const invalid = (details: Json) => fail(400, 'VALIDATION_FAILED', 'Some fields are not valid', details)
/** The backend refuses a field it doesn't know. */
const unknownField = (body: Json | null, known: string[]) => Object.keys(body ?? {}).some((k) => !known.includes(k))
const text = (v: unknown, min: number, max: number) => typeof v === 'string' && v.trim().length >= min && v.trim().length <= max

/** 50 a page from 1, as SalonPageDesk.skip. */
const cut = (list: Json[], page: number) => list.slice((page - 1) * LISTED, page * LISTED)
/** Oldest `key` first (nulls last): the order of each query in the backend. */
const oldest = (list: Json[], key: string, page = 1) => cut([...list].sort((a, b) => String(a[key] ?? '~').localeCompare(String(b[key] ?? '~'))), page)
/** PublicNumberStore.toCall: whose bookings have stopped, then those with a day ahead, then the rest; the longest waiting first. */
const URGENCY: Record<string, number> = { STOPPED: 0, STOP_ON_A_DAY: 1, ON: 2 }

/** What the fake needs of a salon it knows. */
export interface MockSalon {
  id: string
  name: string
  shopCode: number
  area: string
  city: string
  status: string
  /** The owner's sign-in number */
  phone: string
  services: Array<{ name: string; durationMinutes: number; pricePaise: number; priceIsFrom: boolean }>
}
export interface Salons {
  byId: (id: string) => MockSalon | null
  byCode: (code: number) => MockSalon | null
  /** FieldAssignments.requireCanSee: a super admin, or the field agent it is assigned to */
  canSee: (id: string) => boolean
}

const WORDS_REASONS = ['SEXUAL', 'HATEFUL', 'VIOLENT', 'CONTACT', 'OTHER_AD', 'PRICE', 'OTHER_SALON', 'UNSURE', 'OTHER']
/** PhotoReport.within, in hours */
const TOLD_WITHIN: Record<string, number> = { NUDITY_OR_FAKE: 2, UNDER_18: 24, ME: 24, NOT_THEIRS: 168, OTHER: 168 }
const PHOTO_REASONS = [...WORDS_REASONS, 'FAMOUS_PERSON', 'COPIED', 'QR_CODE', 'TOO_DARK', 'NOT_CLEAR', 'UNDER_18', 'MADE_WITH_AI']

export class MockChecks {
  /** null: an older backend (404 on every call of both). */
  on = true
  /** TeamPhoto; those with reports or a `check` wait to be decided. */
  photos: Json[] = []
  takenOff: Json[] = []
  words: Json[] = []
  /** TeamWomen, by salon. */
  women: Json[] = []
  numbers: Json[] = []
  prices: Json[] = []
  /** PriceNote, the longest waiting first. */
  notes: Json[] = []
  groups = new Map<string, Json>()
  /** The photos of the salon itself customers see, by salon. */
  shopPhotos = new Map<string, Json[]>()
  decisions = new Map<string, Json[]>()
  /** A salon's TeamPage over the default (its number: the one the owner signs in with); tests set what they need. */
  pages = new Map<string, Json>()
  /** The questions about a price: by `${shopId}|${serviceId}`, the one that waits and the last answer. */
  asked = new Map<string, { asked: Json | null; lastAnswer: 'YES' | 'NO' | null }>()
  /** The caller works in this salon (403 OWN_SHOP on asking). */
  ownShop: string | null = null

  private decided(shopId: string, about: string, decision: string, note: string | null = null, item: string | null = null) {
    const list = this.decisions.get(shopId) ?? []
    list.unshift({ about, item, decision, byName: 'Meera Super', note, at: new Date().toISOString() })
    this.decisions.set(shopId, list)
  }

  private waiting(page = 1) {
    return cut(this.photos.filter((p) => (p.reports as unknown[]).length > 0 || p.check || p.state === 'HIDDEN').sort((a, b) => String(a.dueBy).localeCompare(String(b.dueBy))), page)
  }

  /** The salon's own photos as TeamShopPhoto; a test says what differs from one customers see. */
  private ofSalon(shopId: string): Json[] {
    return (this.shopPhotos.get(shopId) ?? []).map((k) => ({ shown: true, locked: false, keptUntil: null, ...k }))
  }

  private numberList(page = 1) {
    const rank = (n: Json) => URGENCY[String(n.bookings ?? 'ON')]
    const list = this.numbers.map((n): Json => ({ bookings: 'ON', stopsOn: null, couldBeMobile: /^0[6-9][0-9]{9}$/.test(String(n.number)), ...n }))
    return cut(list.sort((a, b) => rank(a) - rank(b) || String(a.since).localeCompare(String(b.since))), page)
  }

  /** SalonChecksDesk.page */
  page(s: MockSalon): Json & { number: Json } {
    let page = this.pages.get(s.id) as (Json & { number: Json }) | undefined
    if (!page) {
      page = {
        shopId: s.id, salonName: s.name, shopCode: s.shopCode, status: s.status,
        number: { shown: s.phone, chosen: true, sameAsSignIn: true, landline: false, waiting: null, takenBack: false, bookings: 'ON', stopsOn: null },
        readyLine: null, ownWords: null, newWords: null, knownFor: [], goodToKnow: [], womenStaff: 'OFF', landmark: null,
      }
      this.pages.set(s.id, page)
    }
    return page
  }

  /** PriceSuggestions.view: every active service. */
  private teamPrices(s: MockSalon): Json {
    return {
      shopId: s.id,
      salonName: s.name,
      prices: s.services.map((x, i) => {
        const serviceId = `${s.id}-s${i + 1}`
        const q = this.asked.get(`${s.id}|${serviceId}`)
        return { serviceId, name: x.name, pricePaise: x.pricePaise, priceIsFrom: x.priceIsFrom, durationMinutes: x.durationMinutes, asked: q?.asked ?? null, lastAnswer: q?.lastAnswer ?? null }
      }),
    }
  }

  /** A salon's price group as TeamPriceGroup, made when first asked for. */
  group(shopId: string, salonName: string, live = true): Json {
    let g = this.groups.get(shopId)
    if (!g) {
      g = {
        shopId,
        salonName,
        priceGroup: { now: null, live, counted: [], next: null, missing: ["Men's haircut", 'Beard trim'], fromPrices: [], bridalOnly: false, correctsUntil: null, levelsGone: false, suggestions: [], note: null },
        history: [],
        suggestions: [],
      }
      this.groups.set(shopId, g)
    }
    return g
  }

  private womenOf(shopId: string, salonName: string): Json {
    return (
      this.women.find((w) => w.shopId === shopId) ?? {
        shopId, salonName, category: 'UNISEX_SALON', state: 'OFF', women: [], complaint: null, hiddenAt: null, reply: null, repliedAt: null, decisions: [],
      }
    )
  }

  /** The most yes answers first. */
  private paidMore(page = 1) {
    return cut([...this.prices].sort((a, b) => Number(b.yes) - Number(a.yes)), page)
  }

  private womenList(page = 1) {
    return oldest(this.women.filter((w) => w.state === 'HIDDEN' || w.state === 'STOPPED'), 'hiddenAt', page)
  }

  private womenNow(shopId: string): Json {
    const w = this.women.find((x) => x.shopId === shopId)!
    w.decisions = (this.decisions.get(shopId) ?? []).filter((d) => d.about === 'WOMEN')
    return w
  }

  handle(method: string, p: string, url: URL, body: Json | null, support: boolean, isSuper: boolean, salons: Salons): Answer | null {
    const salonName = (id: string) => salons.byId(id)?.name ?? null
    if (p.startsWith('/admin/salon-checks')) {
      if (!this.on) return fail(404, 'NOT_FOUND', 'Not found.')
      if (!support) return fail(403, 'SUPPORT_ONLY', 'Only support can do this.')
      return this.checks(method, p.slice('/admin/salon-checks'.length), url, body, salons)
    }
    const prices = p.match(/^\/admin\/price-groups\/([^/]+)\/prices(?:\/([^/]+)\/ask)?$/)
    if (prices) return this.salonPrices(method, prices[1], prices[2], body, salons)
    if (p.startsWith('/admin/price-groups')) {
      if (!this.on) return fail(404, 'NOT_FOUND', 'Not found.')
      if (!isSuper) return fail(403, 'SUPER_ADMIN_ONLY', 'Only a super admin can do this.')
      return this.priceGroups(method, p.slice('/admin/price-groups'.length), url, body, salonName)
    }
    return null
  }

  /** AdminPriceGroupController prices and ask. */
  private salonPrices(method: string, shopId: string, serviceId: string | undefined, body: Json | null, salons: Salons): Answer {
    if (!this.on) return fail(404, 'NOT_FOUND', 'Not found.')
    const s = salons.byId(shopId)
    if (!s || !salons.canSee(shopId)) return fail(404, 'NOT_FOUND', 'No such shop.')
    if (method === 'GET' && !serviceId) return ok(this.teamPrices(s))
    if (method !== 'POST' || !serviceId) return fail(404, 'NOT_FOUND', 'Not found.')
    if (unknownField(body, ['pricePaise'])) return fail(400, 'UNKNOWN_FIELD', 'A field is not known.')
    const paise = Number(body?.pricePaise)
    if (!Number.isInteger(paise) || paise < 100 || paise > 10_000_000) return invalid({ pricePaise: 'must be between 100 and 10000000' })
    if (this.ownShop === shopId) return fail(403, 'OWN_SHOP', "You can't decide on a shop you belong to. Ask another admin.")
    const service = s.services.find((_, i) => `${s.id}-s${i + 1}` === serviceId)
    if (!service) return fail(404, 'SERVICE_NOT_FOUND', 'No such service.')
    if (service.pricePaise === paise) return invalid({ pricePaise: 'is its price already' })
    const key = `${shopId}|${serviceId}`
    const was = this.asked.get(key)
    // The same question again asks nothing new
    if (was?.asked?.suggestedPaise !== paise) {
      this.asked.set(key, { asked: { id: `ask-${this.asked.size + 1}`, suggestedPaise: paise, at: new Date().toISOString(), byName: 'Meera Super' }, lastAnswer: was?.lastAnswer ?? null })
    }
    return ok(this.teamPrices(s))
  }

  private checks(method: string, p: string, url: URL, body: Json | null, salons: Salons): Answer {
    const salonName = (id: string) => salons.byId(id)?.name ?? null
    if (method === 'GET') {
      const page = Number(url.searchParams.get('page') ?? 1)
      if (!Number.isInteger(page) || page < 1 || page > 1000) return invalid({ page: 'must be from 1 to 1000' })
      if (p === '/salons') {
        const code = (url.searchParams.get('code') ?? '').trim()
        if (!/^[0-9]{1,12}$/.test(code)) return invalid({ code: 'digits only' })
        const s = salons.byCode(Number(code))
        return s ? ok({ shopId: s.id, salonName: s.name, shopCode: s.shopCode, area: s.area, city: s.city, status: s.status }) : fail(404, 'SALON_NOT_FOUND', 'No such salon.')
      }
      const salonPage = p.match(/^\/salons\/([^/]+)\/page$/)
      if (salonPage) {
        const s = salons.byId(salonPage[1])
        return s ? ok(this.page(s)) : fail(404, 'SALON_NOT_FOUND', 'No such salon.')
      }
      if (p === '/counts') {
        return ok({
          photos: this.photos.filter((x) => (x.reports as unknown[]).length > 0 || x.check || x.state === 'HIDDEN').length,
          words: this.words.length,
          womenStaff: this.women.filter((w) => w.state === 'HIDDEN').length,
          numbers: this.numbers.length,
          prices: this.prices.length,
        })
      }
      if (p === '/photos') return ok({ photos: this.waiting(page) })
      if (p === '/photos/taken-off') return ok({ photos: cut(this.takenOff, page) })
      if (p === '/words') return ok(oldest(this.words, 'since', page))
      if (p === '/women-staff') return ok(this.womenList(page))
      if (p === '/prices') return ok(this.paidMore(page))
      if (p === '/numbers') return ok(this.numberList(page))
      const salon = p.match(/^\/salons\/([^/]+)\/(photos|decisions)$/)
      if (salon) return ok(salon[2] === 'photos' ? { photos: this.photos.filter((x) => x.shopId === salon[1]) } : cut(this.decisions.get(salon[1]) ?? [], page))
      const shopPhotos = p.match(/^\/salons\/([^/]+)\/shop-photos$/)
      if (shopPhotos) return this.shopPhotos.has(shopPhotos[1]) || salons.byId(shopPhotos[1]) ? ok(this.ofSalon(shopPhotos[1])) : fail(404, 'SALON_NOT_FOUND', 'No such salon.')
      const women = p.match(/^\/women-staff\/([^/]+)$/)
      if (women) {
        const name = this.women.find((w) => w.shopId === women[1])?.salonName as string | undefined ?? salonName(women[1])
        return name === null ? fail(404, 'SALON_NOT_FOUND', 'No such salon.') : ok(this.womenOf(women[1], name))
      }
      return fail(404, 'NOT_FOUND', 'Not found.')
    }

    const photo = p.match(/^\/photos\/([^/]+)\/(show|decide|lock)$/)
    if (photo) {
      const x = this.photos.find((k) => k.id === photo[1]) ?? this.takenOff.find((k) => k.id === photo[1])
      if (!x) return fail(404, 'PHOTO_NOT_FOUND', 'No such photo.')
      if (this.ownShop === x.shopId) return fail(403, 'OWN_SHOP', 'You belong to this salon. Ask another person.')
      if (photo[2] === 'show') {
        if (x.locked || (x.keptUntil && x.state !== 'CHECKING')) return fail(409, 'PHOTO_KEPT', 'This photo is kept out of use.')
        return ok({ ...x, url: 'https://photos.test/work.png', covered: false })
      }
      if (photo[2] === 'lock') {
        Object.assign(x, { locked: true, url: null, covered: false, state: 'REFUSED', reports: [], check: null, ownerTold: false, version: Number(x.version ?? 0) + 1 })
        this.decided(x.shopId as string, 'PHOTO', 'LOCKED', null, x.id as string)
        return ok({ photos: this.waiting() })
      }
      if (unknownField(body, ['decision', 'reason', 'falseReportsOf', 'version', 'tellOwner'])) return fail(400, 'UNKNOWN_FIELD', 'A field is not known.')
      if (x.locked || (body?.version !== undefined && body.version !== x.version)) return fail(409, 'PHOTO_OVER', 'Someone else decided this.')
      const what = String(body?.decision)
      if (!['BACK', 'FALSE_REPORT', 'OFF', 'CANT_TELL'].includes(what)) return invalid({ decision: 'must not be null' })
      if (what === 'OFF' && !PHOTO_REASONS.includes(String(body?.reason))) return invalid({ reason: 'choose why, one for a photo' })
      const asked = (x.reports as unknown[]).length > 0 || Boolean(x.check) || x.state === 'HIDDEN'
      const shown = what === 'OFF' && x.state === 'ON'
      const undo = what === 'BACK' && x.state === 'REFUSED' && this.takenOff.includes(x)
      if (!asked && !undo && !shown) return fail(409, 'PHOTO_OVER', 'Someone else decided this.')
      if (what === 'FALSE_REPORT') {
        // WorkPhotoDesk.chosen: of those who told us; may be left out while only one did
        const all = (x.reports as Array<{ userId: string | null }>).map((r) => r.userId).filter((u) => u !== null)
        const liars = (body?.falseReportsOf as string[] | undefined) ?? []
        if (liars.length ? !liars.every((id) => all.includes(id)) : all.length > 1) return invalid({ falseReportsOf: 'say whose reports were false, of those who told us of this photo' })
      }
      const off = what === 'OFF' || what === 'CANT_TELL'
      const after: Json = { ...x, reports: [], check: null, state: off ? 'REFUSED' : 'ON', refusal: what === 'OFF' ? body!.reason : what === 'CANT_TELL' ? 'UNSURE' : null }
      if (x.version !== undefined) {
        // One that was up and is taken off is kept 180 days, with no link; nobody is told only when we said so
        const kept = off && (x.state === 'ON' || x.state === 'HIDDEN')
        Object.assign(after, { version: Number(x.version) + 1, ownerTold: !(off && body?.tellOwner === false), keptUntil: kept ? new Date(Date.now() + 180 * 86_400_000).toISOString() : null })
        if (kept) Object.assign(after, { url: null, covered: false })
      }
      this.photos = this.photos.filter((k) => k !== x && k.id !== x.id)
      // One the owner had taken away: decided, it is gone
      if (!x.removedByOwner) this.photos.push(after)
      this.takenOff = this.takenOff.filter((k) => k !== x && k.id !== x.id)
      if (off) this.takenOff.unshift(after)
      this.decided(x.shopId as string, 'PHOTO', what, what === 'OFF' ? String(body!.reason) : null, x.id as string)
      return ok({ photos: this.waiting() })
    }

    const tell = p.match(/^\/photos\/([^/]+)\/tell-owner$/)
    if (tell) {
      const x = this.photos.find((k) => k.id === tell[1]) ?? this.takenOff.find((k) => k.id === tell[1])
      if (!x) return fail(404, 'PHOTO_NOT_FOUND', 'No such photo.')
      if (x.ownerTold !== false) return fail(409, 'NOTHING_TO_TELL', 'There is nothing to tell.')
      x.ownerTold = true
      return ok({ photos: this.waiting() })
    }

    // Somebody told us by email, phone or chat
    const told = p.match(/^\/photos\/([^/]+)\/told$/)
    if (told) {
      if (unknownField(body, ['reason', 'how', 'at', 'note'])) return fail(400, 'UNKNOWN_FIELD', 'A field is not known.')
      const reason = String(body?.reason)
      const how = String(body?.how)
      if (!(reason in TOLD_WITHIN)) return invalid({ reason: 'must not be null' })
      if (!['EMAIL', 'PHONE', 'CHAT'].includes(how)) return invalid({ how: 'must not be null' })
      if (body?.note !== undefined && !text(body.note, 0, 300)) return invalid({ note: 'size must be between 0 and 300' })
      const x = this.photos.find((k) => k.id === told[1])
      if (!x) return fail(404, 'PHOTO_NOT_FOUND', 'No such photo.')
      const reports = x.reports as Json[]
      if (reports.some((r) => r.reason === reason && r.how === how)) return ok({ photos: this.waiting() })
      if (x.state !== 'ON' && x.state !== 'HIDDEN') return fail(409, 'PHOTO_OVER', 'Someone else decided this.')
      const now = new Date().toISOString()
      const hid = ['NUDITY_OR_FAKE', 'UNDER_18', 'ME'].includes(reason)
      const report = { userId: null, name: null, reason, at: now, hid, falseBefore: false, how, note: body?.note ?? null }
      const due = new Date(Date.now() + TOLD_WITHIN[reason] * 3_600_000).toISOString()
      if (hid && x.ownerTold !== undefined) x.ownerTold = reason === 'ME'
      Object.assign(x, { reports: [...reports, report], since: x.since ?? now, dueBy: x.dueBy && String(x.dueBy) < due ? x.dueBy : due, ...(hid ? { state: 'HIDDEN' } : {}), ...(reason === 'NUDITY_OR_FAKE' ? { covered: true, url: null } : {}) })
      this.decided(x.shopId as string, 'PHOTO', 'TOLD', `${how}: ${reason}`, x.id as string)
      return ok({ photos: this.waiting() })
    }

    const shopPhoto = p.match(/^\/salons\/([^/]+)\/shop-photos\/([^/]+)\/take-off$/)
    if (shopPhoto) {
      if (unknownField(body, ['reason', 'note'])) return fail(400, 'UNKNOWN_FIELD', 'A field is not known.')
      if (!['NOT_ALLOWED', 'SHOWS_A_FACE', 'NOT_THIS_SALON'].includes(String(body?.reason))) return invalid({ reason: 'must not be null' })
      if (!text(body?.note, 1, 300)) return invalid({ note: 'must not be blank' })
      const list = this.shopPhotos.get(shopPhoto[1]) ?? []
      const k = list.find((x) => x.id === shopPhoto[2])
      if (!k || k.shown === false) return fail(409, 'PHOTO_OVER', "Customers don't see this photo any more.")
      Object.assign(k, { shown: false, url: null, keptUntil: new Date(Date.now() + 180 * 86_400_000).toISOString() })
      this.decided(shopPhoto[1], 'SHOP_PHOTO', 'OFF', `${String(body!.reason)}: ${String(body!.note).trim()}`, shopPhoto[2])
      return ok(this.ofSalon(shopPhoto[1]))
    }

    const shopLock = p.match(/^\/salons\/([^/]+)\/shop-photos\/([^/]+)\/lock$/)
    if (shopLock) {
      if (unknownField(body, ['note'])) return fail(400, 'UNKNOWN_FIELD', 'A field is not known.')
      if (!text(body?.note, 1, 300)) return invalid({ note: 'must not be blank' })
      const k = (this.shopPhotos.get(shopLock[1]) ?? []).find((x) => x.id === shopLock[2])
      if (!k || k.locked) return fail(409, 'PHOTO_OVER', "This isn't one of the salon's photos any more.")
      Object.assign(k, { shown: false, locked: true, url: null })
      this.decided(shopLock[1], 'SHOP_PHOTO', 'LOCKED', String(body!.note).trim(), shopLock[2])
      return ok(this.ofSalon(shopLock[1]))
    }

    const words = p.match(/^\/words\/([^/]+)\/(yes|no)$/)
    if (words) {
      const w = this.words.find((k) => k.id === words[1])
      if (words[2] === 'no' && !WORDS_REASONS.includes(String(body?.reason))) return invalid({ reason: "isn't one for words" })
      if (!w) return fail(409, 'CHECK_OVER', 'Someone else decided this, or the owner changed it.')
      this.words = this.words.filter((k) => k !== w)
      return ok(oldest(this.words, 'since'))
    }

    const women = p.match(/^\/women-staff\/([^/]+)\/(hide|back|take-off)$/)
    if (women) {
      const [, shopId, act] = women
      const field = act === 'hide' ? 'words' : act === 'take-off' ? 'note' : null
      if (field && unknownField(body, [field])) return fail(400, 'UNKNOWN_FIELD', 'A field is not known.')
      if (field && !text(body?.[field], 1, 500)) return invalid({ [field]: 'must not be blank' })
      const w = this.women.find((k) => k.shopId === shopId)
      const can = w && (act === 'hide' ? w.state === 'ON' : act === 'back' ? w.state === 'HIDDEN' || w.state === 'STOPPED' : w.state !== 'STOPPED')
      if (!w || !can) return fail(409, 'WOMEN_STAFF_OVER', 'Someone else decided this, or the owner changed it.')
      if (act === 'hide') Object.assign(w, { state: 'HIDDEN', complaint: body!.words, hiddenAt: new Date().toISOString() })
      else if (act === 'back') Object.assign(w, { state: (w.women as unknown[]).length ? 'ON' : 'OFF', complaint: null, hiddenAt: null, reply: null, repliedAt: null })
      else Object.assign(w, { state: 'STOPPED', women: [], complaint: null, hiddenAt: null, reply: null, repliedAt: null })
      this.decided(shopId, 'WOMEN', act === 'hide' ? 'HIDDEN' : act === 'back' ? 'BACK' : 'TAKEN_OFF', field ? String(body![field]) : null)
      return ok(this.womenNow(shopId))
    }

    const price = p.match(/^\/prices\/([^/]+)$/)
    if (price) {
      if (unknownField(body, ['step', 'note'])) return fail(400, 'UNKNOWN_FIELD', 'A field is not known.')
      const step = String(body?.step)
      if (!['ASKED', 'EXPLAINED', 'LATER'].includes(step)) return invalid({ step: 'must not be null' })
      const s = this.prices.find((k) => k.shopId === price[1])
      if (!s || (step === 'ASKED' && s.askedAt)) return fail(409, 'PRICES_OVER', 'Someone else decided this.')
      this.decided(price[1], 'PRICES', step, body?.note ? String(body.note) : null)
      if (step === 'ASKED') s.askedAt = new Date().toISOString()
      else this.prices = this.prices.filter((k) => k !== s)
      return ok(this.paidMore())
    }

    const number = p.match(/^\/numbers\/([^/]+)\/(confirm|not-theirs)$/)
    if (number) {
      if (!text(body?.number, 1, 11)) return invalid({ number: 'must not be blank' })
      const n = this.numbers.find((k) => k.shopId === number[1] && k.number === body!.number)
      if (!n) return fail(409, 'NUMBER_CHANGED', 'Someone else decided this, or the owner chose another number.')
      this.numbers = this.numbers.filter((k) => k !== n)
      this.decided(number[1], 'NUMBER', number[2] === 'confirm' ? 'CONFIRMED' : 'NOT_THEIRS')
      return ok(this.numberList())
    }

    // SalonChecksDesk.takeLandmarkOff
    const landmark = p.match(/^\/salons\/([^/]+)\/landmark\/take-off$/)
    if (landmark) {
      if (unknownField(body, ['landmark', 'note'])) return fail(400, 'UNKNOWN_FIELD', 'A field is not known.')
      if (!text(body?.landmark, 1, 60)) return invalid({ landmark: 'must not be blank' })
      if (!text(body?.note, 1, 500)) return invalid({ note: 'must not be blank' })
      const s = salons.byId(landmark[1])
      if (!s) return fail(404, 'SALON_NOT_FOUND', 'No such salon.')
      const page = this.page(s)
      if (page.landmark !== body!.landmark) return fail(409, 'LANDMARK_CHANGED', 'Someone else did this, or the owner wrote something else.')
      page.landmark = null
      this.decided(landmark[1], 'LANDMARK', 'TAKEN_OFF', String(body!.note).trim())
      return ok(page)
    }

    // SalonChecksDesk.takeNumberOff
    const off = p.match(/^\/numbers\/([^/]+)\/take-off$/)
    if (off) {
      if (unknownField(body, ['number', 'note'])) return fail(400, 'UNKNOWN_FIELD', 'A field is not known.')
      if (!text(body?.number, 1, 11)) return invalid({ number: 'must not be blank' })
      if (!text(body?.note, 1, 500)) return invalid({ note: 'must not be blank' })
      const s = salons.byId(off[1])
      if (!s) return fail(404, 'SALON_NOT_FOUND', 'No such salon.')
      const page = this.page(s)
      const now = page.number
      const waiting = now.waiting as { number: string } | null
      if (body!.number !== now.shown && body!.number !== waiting?.number) return fail(409, 'NUMBER_CHANGED', 'Someone else did this, or the owner chose another number.')
      page.number = { shown: null, chosen: false, sameAsSignIn: false, landline: false, waiting: null, takenBack: true, bookings: 'STOPPED', stopsOn: null }
      this.numbers = this.numbers.filter((n) => n.shopId !== off[1])
      this.decided(off[1], 'NUMBER', 'TAKEN_BACK', String(body!.note).trim())
      return ok(page)
    }
    return fail(404, 'NOT_FOUND', 'Not found.')
  }

  private priceGroups(method: string, p: string, url: URL, body: Json | null, salonName: (id: string) => string | null): Answer {
    if (p === '/notes' && method === 'GET') {
      const page = Number(url.searchParams.get('page') ?? 1)
      if (!Number.isInteger(page) || page < 1 || page > 1000) return invalid({ page: 'must be from 1 to 1000' })
      return ok({ notes: this.notes.slice((page - 1) * NOTES_PAGE, page * NOTES_PAGE), total: this.notes.length })
    }
    const right = p.match(/^\/notes\/([^/]+)\/right$/)
    if (right && method === 'POST') {
      if (!text(body?.reason, 2, 300)) return invalid({ reason: 'must be 2 to 300 characters' })
      const n = this.notes.find((k) => k.id === right[1])
      if (!n) return fail(409, 'NOTE_OVER', 'Someone else decided this.')
      this.notes = this.notes.filter((k) => k !== n)
      return ok(undefined, 204)
    }
    const salon = p.match(/^\/([^/]+?)(\/price-suggestions)?$/)
    if (!salon) return fail(404, 'NOT_FOUND', 'Not found.')
    const [, shopId, suggest] = salon
    const name = (this.groups.get(shopId)?.salonName as string | undefined) ?? (this.notes.find((n) => n.shopId === shopId)?.salonName as string | undefined) ?? salonName(shopId)
    if (name === null) return fail(404, 'SALON_NOT_FOUND', 'No such salon.')
    const g = this.group(shopId, name)
    const view = g.priceGroup as Json
    if (!suggest && method === 'GET') return ok(g)
    if (!suggest && method === 'PUT') {
      if (unknownField(body, ['group', 'reason'])) return fail(400, 'UNKNOWN_FIELD', 'A field is not known.')
      if (!text(body?.reason, 2, 300)) return invalid({ reason: 'must be 2 to 300 characters' })
      ;(g.history as Json[]).unshift({ kind: 'CORRECTED', from: view.now, to: body!.group ?? null, byName: 'Meera Super', reason: body!.reason, at: new Date().toISOString() })
      view.now = body!.group ?? null
      this.notes = this.notes.filter((n) => n.shopId !== shopId)
      return ok(g)
    }
    if (suggest && method === 'POST') {
      if (unknownField(body, ['serviceId', 'pricePaise'])) return fail(400, 'UNKNOWN_FIELD', 'A field is not known.')
      const paise = Number(body?.pricePaise)
      if (!Number.isInteger(paise) || paise < 100 || paise > 10_000_000) return invalid({ pricePaise: 'must be between 100 and 10000000' })
      const s = (view.counted as Json[]).find((c) => c.serviceId === body?.serviceId)
      if (!s) return fail(404, 'SERVICE_NOT_FOUND', 'No such service.')
      if (s.pricePaise === paise) return invalid({ pricePaise: 'is its price already' })
      const q = { id: `q-${(g.suggestions as Json[]).length + 1}`, serviceId: s.serviceId, serviceName: s.serviceName }
      view.suggestions = [...(view.suggestions as Json[]).filter((x) => x.serviceId !== s.serviceId), { ...q, pricePaise: s.pricePaise, suggestedPaise: paise }]
      ;(g.suggestions as Json[]).unshift({ ...q, oldPaise: s.pricePaise, suggestedPaise: paise, byName: 'Meera Super', at: new Date().toISOString(), answer: null, answeredAt: null })
      return ok(g)
    }
    return fail(404, 'NOT_FOUND', 'Not found.')
  }
}
