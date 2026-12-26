/* What the salon checks specs put into the fake backend. */
import { PHOTOS, type MockApi } from './mockApi'

const HOUR = 3_600_000
export const at = (hoursAgo: number) => new Date(Date.now() - hoursAgo * HOUR).toISOString()
export const TELUGU = 'శ్రీ వెంకటేశ్వర బ్యూటీ పార్లర్ అండ్ హెయిర్ స్టూడియో, యాప్రాల్'
export function support(api: MockApi) {
  api.user = { ...api.user, designation: 'SUPPORT' }
}

export function photo(api: MockApi, over: Record<string, unknown> = {}) {
  const p = {
    id: 'p1', shopId: 'shop-a', salonName: TELUGU, shopCode: 1042, serviceName: 'Haircut', url: `${PHOTOS}/work.png`, covered: false, state: 'ON', check: null, refusal: null,
    reports: [{ userId: 'u9', name: 'Ravi', reason: 'NOT_THEIRS', at: at(3), hid: false, falseBefore: false, how: 'APP', note: null }], reply: null, repliedAt: null, since: at(3), dueBy: at(-40), removedByOwner: false, version: 1, locked: false, keptUntil: null, ownerTold: true, ...over,
  }
  api.checks.photos.push(p)
  return p
}

export function women(api: MockApi, over: Record<string, unknown> = {}) {
  const w = {
    shopId: 'shop-a', salonName: 'Shine Salon', category: 'UNISEX_SALON', state: 'HIDDEN', women: [{ staffId: 's1', name: 'Lakshmi', saidYesAt: at(100) }],
    complaint: 'A customer says no woman works there.', hiddenAt: at(5), reply: 'She works on weekends.', repliedAt: at(2), decisions: [], ...over,
  }
  api.checks.women.push(w)
  return w
}

export const view = (over: Record<string, unknown> = {}) => ({
  now: 'HIGHER', live: true,
  counted: [{ serviceId: 'sv1', serviceName: "Men's haircut", pricePaise: 200_000, priceIsFrom: false, group: 'HIGHER', ranges: { midFromPaise: 20_000, higherFromPaise: 50_000 } }],
  next: null, missing: [], bridalOnly: false, correctsUntil: null, levelsGone: false, suggestions: [], note: null, ...over,
})

export function note(api: MockApi, n: number) {
  api.checks.notes.push({ id: `n${n}`, shopId: `shop-${n}`, salonName: `Salon ${n}`, words: 'We are not a costly salon.', at: at(50 - n), priceGroup: view() })
  api.checks.groups.set(`shop-${n}`, { shopId: `shop-${n}`, salonName: `Salon ${n}`, priceGroup: view(), history: [], suggestions: [] })
}
