/*
 * The fake of AdminSalonPageController ("Salon checks", support people and super admins) and AdminPriceGroupController
 * (super admins): the backend's paths, field names, error codes and paging (backend feat/city-and-profile-2026-12).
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

/** Oldest `key` first (nulls last), then the first 50: the order of each query in the backend. */
const oldest = (list: Json[], key: string) => [...list].sort((a, b) => String(a[key] ?? '~').localeCompare(String(b[key] ?? '~'))).slice(0, LISTED)

const WORDS_REASONS = ['SEXUAL', 'HATEFUL', 'VIOLENT', 'CONTACT', 'OTHER_AD', 'PRICE', 'OTHER_SALON', 'UNSURE', 'OTHER']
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
  decisions = new Map<string, Json[]>()

  private decided(shopId: string, about: string, decision: string, note: string | null = null, item: string | null = null) {
    const list = this.decisions.get(shopId) ?? []
    list.unshift({ about, item, decision, byName: 'Meera Super', note, at: new Date().toISOString() })
    this.decisions.set(shopId, list)
  }

  private waiting() {
    return this.photos.filter((p) => (p.reports as unknown[]).length > 0 || p.check).sort((a, b) => String(a.dueBy).localeCompare(String(b.dueBy))).slice(0, LISTED)
  }

  /** A salon's price group as TeamPriceGroup, made when first asked for. */
  group(shopId: string, salonName: string, live = true): Json {
    let g = this.groups.get(shopId)
    if (!g) {
      g = {
        shopId,
        salonName,
        priceGroup: { now: null, live, counted: [], next: null, missing: ["Men's haircut", 'Beard trim'], bridalOnly: false, correctsUntil: null, levelsGone: false, suggestions: [], note: null },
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
  private paidMore() {
    return [...this.prices].sort((a, b) => Number(b.yes) - Number(a.yes)).slice(0, LISTED)
  }

  private womenList() {
    return oldest(this.women.filter((w) => w.state === 'HIDDEN' || w.state === 'STOPPED'), 'hiddenAt')
  }

  private womenNow(shopId: string): Json {
    const w = this.women.find((x) => x.shopId === shopId)!
    w.decisions = (this.decisions.get(shopId) ?? []).filter((d) => d.about === 'WOMEN')
    return w
  }

  /** @param salonName of a salon the fake knows, by id; null: no such salon */
  handle(method: string, p: string, url: URL, body: Json | null, support: boolean, isSuper: boolean, salonName: (id: string) => string | null): Answer | null {
    if (p.startsWith('/admin/salon-checks')) {
      if (!this.on) return fail(404, 'NOT_FOUND', 'Not found.')
      if (!support) return fail(403, 'SUPPORT_ONLY', 'Only support can do this.')
      return this.checks(method, p.slice('/admin/salon-checks'.length), body, salonName)
    }
    if (p.startsWith('/admin/price-groups')) {
      if (!this.on) return fail(404, 'NOT_FOUND', 'Not found.')
      if (!isSuper) return fail(403, 'SUPER_ADMIN_ONLY', 'Only a super admin can do this.')
      return this.priceGroups(method, p.slice('/admin/price-groups'.length), url, body, salonName)
    }
    return null
  }

  private checks(method: string, p: string, body: Json | null, salonName: (id: string) => string | null): Answer {
    if (method === 'GET') {
      if (p === '/counts') {
        return ok({
          photos: this.photos.filter((x) => (x.reports as unknown[]).length > 0 || x.check).length,
          words: this.words.length,
          womenStaff: this.women.filter((w) => w.state === 'HIDDEN').length,
          numbers: this.numbers.length,
          prices: this.prices.length,
        })
      }
      if (p === '/photos') return ok({ photos: this.waiting() })
      if (p === '/photos/taken-off') return ok({ photos: this.takenOff.slice(0, LISTED) })
      if (p === '/words') return ok(oldest(this.words, 'since'))
      if (p === '/women-staff') return ok(this.womenList())
      if (p === '/prices') return ok(this.paidMore())
      if (p === '/numbers') return ok(oldest(this.numbers, 'since'))
      const salon = p.match(/^\/salons\/([^/]+)\/(photos|decisions)$/)
      if (salon) return ok(salon[2] === 'photos' ? { photos: this.photos.filter((x) => x.shopId === salon[1]) } : (this.decisions.get(salon[1]) ?? []))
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
      if (photo[2] === 'show') return ok({ ...x, url: 'https://photos.test/work.png', covered: false })
      if (photo[2] === 'lock') {
        this.photos = this.photos.filter((k) => k !== x)
        this.decided(x.shopId as string, 'PHOTO', 'LOCKED', null, x.id as string)
        return ok({ photos: this.waiting() })
      }
      if (unknownField(body, ['decision', 'reason'])) return fail(400, 'UNKNOWN_FIELD', 'A field is not known.')
      const what = String(body?.decision)
      if (!['BACK', 'FALSE_REPORT', 'OFF', 'CANT_TELL'].includes(what)) return invalid({ decision: 'must not be null' })
      if (what === 'OFF' && !PHOTO_REASONS.includes(String(body?.reason))) return invalid({ reason: 'choose why, one for a photo' })
      const asked = (x.reports as unknown[]).length > 0 || Boolean(x.check)
      const undo = what === 'BACK' && x.state === 'REFUSED' && this.takenOff.includes(x)
      if (!asked && !undo) return fail(409, 'PHOTO_OVER', 'Someone else decided this.')
      const off = what === 'OFF' || what === 'CANT_TELL'
      const after = { ...x, reports: [], check: null, state: off ? 'REFUSED' : 'ON', refusal: what === 'OFF' ? body!.reason : what === 'CANT_TELL' ? 'UNSURE' : null }
      this.photos = [...this.photos.filter((k) => k !== x && k.id !== x.id), after]
      this.takenOff = this.takenOff.filter((k) => k !== x && k.id !== x.id)
      if (off) this.takenOff.unshift(after)
      this.decided(x.shopId as string, 'PHOTO', what, what === 'OFF' ? String(body!.reason) : null, x.id as string)
      return ok({ photos: this.waiting() })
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
      return ok(oldest(this.numbers, 'since'))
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
