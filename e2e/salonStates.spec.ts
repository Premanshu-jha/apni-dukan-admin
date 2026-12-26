import type { Page } from '@playwright/test'
import { expect, signedIn, test } from './helpers'
import type { MockApi } from './mockApi'
import { at, note, photo, support, view, women } from './salonSeeds'

/*
 * Every list of "Salon checks" while it loads, when the server fails and offline; every decision when the server fails,
 * offline and tapped twice; and each answer "somebody else decided this first".
 */

const OFFLINE = "You're offline or the server can't be reached. Try again."
const BROKE = 'Something went wrong on our side.'
const SHOP = 'shop-a'

/** Only this call fails (the rest of the page works): 'error' answers 500, 'offline' never arrives. */
async function breakRead(page: Page, path: string, how: 'error' | 'offline') {
  const url = new RegExp(`/api/v1/admin/${path}(\\?.*)?$`)
  await page.route(url, (route) => {
    if (route.request().method() === 'OPTIONS') return route.fallback()
    if (how === 'offline') return route.abort('internetdisconnected')
    return route.fulfill({ status: 500, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ code: 'INTERNAL', message: BROKE }) })
  })
  return () => page.unroute(url)
}

interface Read {
  name: string
  /** After /api/v1/admin/ */
  path: string
  address: string
  /** Seeds it and returns a text only the loaded list has */
  seed: (api: MockApi) => string
  open?: (page: Page) => Promise<void>
}

const READS: Read[] = [
  { name: 'photos to decide', path: 'salon-checks/photos', address: '/salon-checks', seed: (api) => (photo(api), 'Who told us is for our team only') },
  {
    name: 'photos taken off', path: 'salon-checks/photos/taken-off', address: '/salon-checks',
    seed: (api) => (api.checks.takenOff.push(photo(api, { state: 'REFUSED', reports: [], refusal: 'TOO_DARK' })), 'Refused for: Too dark'),
    open: (page) => page.getByRole('button', { name: 'Taken off, last 30 days' }).click(),
  },
  { name: "owners' words", path: 'salon-checks/words', address: '/salon-checks/words', seed: (api) => (words(api), 'Since 2009') },
  { name: 'women staff', path: 'salon-checks/women-staff', address: '/salon-checks/women', seed: (api) => (women(api), 'She works on weekends.') },
  { name: 'numbers', path: 'salon-checks/numbers', address: '/salon-checks/numbers', seed: (api) => (number(api), 'Call 04027001234') },
  { name: 'paid more', path: 'salon-checks/prices', address: '/salon-checks/prices', seed: (api) => (paid(api), '3 of 5 said they paid more') },
  { name: 'price group notes', path: 'price-groups/notes', address: '/salon-checks/groups', seed: (api) => (note(api, 1), 'We are not a costly salon.') },
  { name: "a salon page's women staff", path: `salon-checks/women-staff/${SHOP}`, address: `/salon-checks/salon/${SHOP}`, seed: (api) => (salon(api), women(api), 'She works on weekends.') },
  { name: "a salon page's photos", path: `salon-checks/salons/${SHOP}/photos`, address: `/salon-checks/salon/${SHOP}`, seed: (api) => (salon(api), women(api), photo(api), 'Who told us is for our team only') },
  {
    name: "a salon page's decisions", path: `salon-checks/salons/${SHOP}/decisions`, address: `/salon-checks/salon/${SHOP}`,
    seed: (api) => (salon(api), women(api), api.checks.decisions.set(SHOP, [{ about: 'WOMEN', item: null, decision: 'HIDDEN', byName: 'Meera', note: 'Said on the phone', at: at(1) }]), 'Said on the phone'),
  },
]

/** The salon the other seeds speak of: its page can be read. */
function salon(api: MockApi) {
  api.addShop({ id: SHOP, name: 'Shine Salon', type: 'SALON' })
}
function words(api: MockApi, over: Record<string, unknown> = {}) {
  api.checks.words.push({ id: 'w1', shopId: SHOP, salonName: 'Shine Salon', shopCode: 1042, words: 'Since 2009', why: 'ASKED', since: at(5), ...over })
}
function number(api: MockApi, over: Record<string, unknown> = {}) {
  api.checks.numbers.push({ shopId: SHOP, salonName: 'Shine Salon', shopCode: 1042, number: '04027001234', since: at(5), ...over })
}
function paid(api: MockApi, over: Record<string, unknown> = {}) {
  api.checks.prices.push({ shopId: SHOP, salonName: 'Shine Salon', shopCode: 1042, people: 3, yes: 3, answers: 5, askedAt: null, visits: [], earlier: [], ...over })
}

for (const read of READS) {
  test(`${read.name}: loading, then a server failure and offline, each with Try again`, async ({ page, context, api }) => {
    const shown = read.seed(api)
    api.slow.set(`/admin/${read.path}`, 1500)
    await signedIn(context, api)
    await page.goto(read.address)
    await read.open?.(page)
    await expect(page.getByText('Loading…').first()).toBeAttached()
    await expect(page.getByText(shown).first()).toBeVisible()
    api.slow.clear()

    for (const [how, words] of [['error', BROKE], ['offline', OFFLINE]] as const) {
      const mend = await breakRead(page, read.path, how)
      await page.reload()
      await read.open?.(page)
      await expect(page.getByText(words)).toBeVisible({ timeout: 10_000 })
      await expect(page.getByText(/may or may not have happened/)).toHaveCount(0)
      await mend()
      await page.getByRole('button', { name: 'Try again' }).click()
      await expect(page.getByText(shown).first()).toBeVisible()
    }
  })
}

test("a business page's price group and salon page: loading, a server failure and offline, the rest of the page still there", async ({ page, context, api }) => {
  const shop = api.addShop({ name: 'Shine Salon', type: 'SALON' })
  const id = shop.id as string
  api.checks.groups.set(id, { shopId: id, salonName: 'Shine Salon', priceGroup: view(), history: [], suggestions: [] })
  api.slow.set(`/admin/price-groups/${id}`, 1500)
  await signedIn(context, api)
  await page.goto(`/shops/${id}`)
  const group = page.getByRole('region', { name: 'Price group' })
  await expect(group.getByText('Loading…')).toBeAttached()
  await expect(group).toContainText('₹₹₹ Higher-priced')
  api.slow.clear()
  for (const [how, words] of [['error', BROKE], ['offline', OFFLINE]] as const) {
    const mends = [await breakRead(page, `price-groups/${id}`, how), await breakRead(page, `salon-checks/salons/${id}/photos`, how)]
    await page.reload()
    await expect(group.getByText(words)).toBeVisible({ timeout: 10_000 })
    await expect(page.getByRole('region', { name: "Salon's page" }).getByText(words)).toBeVisible({ timeout: 10_000 })
    await expect(page.getByRole('button', { name: 'Approve', exact: true })).toBeVisible()
    for (const mend of mends) await mend()
    await group.getByRole('button', { name: 'Try again' }).click()
    await expect(group).toContainText('₹₹₹ Higher-priced')
  }
})

interface Act {
  name: string
  address: string
  seed: (api: MockApi) => void
  /** Up to the sheet, its fields filled */
  open: (page: Page) => Promise<void>
  yes: string
  /** How the path of its POST or PUT ends */
  sends: string
  done: RegExp
  /** What a colleague did meanwhile; none: the backend has no such answer for this call */
  over?: (api: MockApi) => void
}

const press = (name: string | RegExp) => (page: Page) => page.getByRole('button', { name, exact: typeof name === 'string' }).click()
/** A reported photo is covered: it is looked at before it can be called fine. */
const look = (name: RegExp) => async (page: Page) => {
  await press(/^Show the photo:/)(page)
  await press(name)(page)
}
const salonPage = `/salon-checks/salon/${SHOP}`
const decided = (api: MockApi) => Object.assign(api.checks.photos[0], { reports: [], check: null })
const woman = (api: MockApi) => api.checks.women[0]

const ACTS: Act[] = [
  { name: 'photo: fine', address: '/salon-checks', seed: (a) => void photo(a), open: look(/^Put it back:/), yes: 'Yes, show it', sends: '/decide', done: /the photo is on the page\./, over: decided },
  {
    name: 'photo: take off', address: '/salon-checks', seed: (a) => void photo(a),
    open: async (p) => {
      await press(/^Take it off:/)(p)
      await p.getByRole('radio', { name: 'Too dark' }).check()
    },
    yes: 'Take it off', sends: '/decide', done: /the photo is taken off/,
    // Only when it is off already: one a colleague found fine is still on the page, and may be taken off
    over: (a) => void Object.assign(a.checks.photos[0], { state: 'REFUSED', reports: [] }),
  },
  { name: "photo: can't tell", address: '/salon-checks', seed: (a) => void photo(a), open: press(/^Can't tell:/), yes: 'Keep it off', sends: '/decide', done: /the photo stays off, with no mark against the salon/, over: decided },
  { name: 'photo: false report', address: '/salon-checks', seed: (a) => void photo(a), open: look(/^The report was false:/), yes: 'Yes, it was false', sends: '/decide', done: /next reports come to us first/, over: decided },
  { name: 'photo: lock', address: '/salon-checks', seed: (a) => void photo(a), open: press(/^Lock it:/), yes: 'Yes, lock it', sends: '/lock', done: /locked away/, over: (a) => void (a.checks.photos = []) },
  {
    name: 'photo: put back from taken off', address: '/salon-checks', seed: (a) => void a.checks.takenOff.push(photo(a, { state: 'REFUSED', reports: [] })),
    open: async (p) => {
      await press('Taken off, last 30 days')(p)
      await press(/^Put it back:/)(p)
    },
    yes: 'Yes, show it', sends: '/decide', done: /the photo is on the page/, over: (a) => void (a.checks.takenOff = []),
  },
  { name: 'photo: somebody told us', address: salonPage, seed: (a) => {
      women(a, { state: 'OFF' })
      photo(a, { reports: [], dueBy: null, since: null })
    }, open: press(/^Somebody told us: take it down:/), yes: 'Nudity or a faked picture', sends: '/told', done: /the photo is off the page\. Now decide about it/, over: (a) => void (a.checks.photos[0].state = 'REFUSED') },
  {
    name: 'photo of the salon: take off', address: salonPage, seed: (a) => {
      women(a, { state: 'OFF' })
      a.checks.shopPhotos.set(SHOP, [{ id: 'f1', kind: 'FRONT', url: null }])
    },
    open: async (p) => {
      await press('Take it off: Outside')(p)
      await p.getByRole('radio', { name: "Isn't this salon" }).check()
      await p.getByLabel(/Who told us, or what we saw/).fill('Email, CLZ-1042')
    },
    yes: 'Take it off', sends: '/take-off', done: /the photo is off\. The owner is asked for a new one/, over: (a) => void a.checks.shopPhotos.set(SHOP, []),
  },
  { name: 'words: show', address: '/salon-checks/words', seed: (a) => words(a), open: press(/^Show them:/), yes: 'Yes, show them', sends: '/yes', done: /the words show from now on/, over: (a) => void (a.checks.words = []) },
  {
    name: 'words: refuse', address: '/salon-checks/words', seed: (a) => words(a),
    open: async (p) => {
      await press(/^Don't show:/)(p)
      await p.getByRole('radio', { name: 'Another reason' }).check()
    },
    yes: 'Refuse them', sends: '/no', done: /the words are refused/, over: (a) => void (a.checks.words = []),
  },
  {
    name: 'women staff: hide', address: salonPage, seed: (a) => void women(a, { state: 'ON', complaint: null, hiddenAt: null }),
    open: async (p) => {
      await press(/^Credible complaint, hide it:/)(p)
      await p.getByLabel(/What we were told/).fill('No woman works there.')
    },
    yes: 'Hide it', sends: '/hide', done: /hidden\. The owner is told\./, over: (a) => void (woman(a).state = 'HIDDEN'),
  },
  { name: 'women staff: show again', address: salonPage, seed: (a) => void women(a), open: press(/^It's true, show it again:/), yes: 'Yes, show it', sends: '/back', done: /shown again/, over: (a) => void (woman(a).state = 'ON') },
  {
    name: 'women staff: take off', address: salonPage, seed: (a) => void women(a),
    open: async (p) => {
      await press(/^Take it off: Shine/)(p)
      await p.getByLabel('Note (our team only)').fill('Visited.')
    },
    yes: 'Take it off', sends: '/take-off', done: /taken off\. The owner is told\./, over: (a) => void (woman(a).state = 'STOPPED'),
  },
  { name: 'women staff: allow again', address: salonPage, seed: (a) => void women(a, { state: 'STOPPED', women: [], complaint: null }), open: press(/^Allow again:/), yes: 'Yes, allow', sends: '/back', done: /may tick it again/, over: (a) => void (woman(a).state = 'OFF') },
  { name: 'number: theirs', address: '/salon-checks/numbers', seed: (a) => number(a), open: press(/^It's the salon's number:/), yes: "Yes, it's theirs", sends: '/confirm', done: /customers can call it/, over: (a) => void (a.checks.numbers = []) },
  { name: 'number: not theirs', address: '/salon-checks/numbers', seed: (a) => number(a), open: press(/^It isn't the salon's number:/), yes: "No, it isn't", sends: '/not-theirs', done: /choose the number again/, over: (a) => void (a.checks.numbers = []) },
  { name: 'paid more: asked', address: '/salon-checks/prices', seed: (a) => paid(a), open: press(/^We asked the owner:/), yes: 'Yes', sends: `/prices/${SHOP}`, done: /marked as asked/, over: (a) => void (a.checks.prices[0].askedAt = at(0)) },
  { name: 'paid more: explained', address: '/salon-checks/prices', seed: (a) => paid(a), open: press(/^It's explained:/), yes: 'Yes', sends: `/prices/${SHOP}`, done: /explained\. It leaves the list/, over: (a) => void (a.checks.prices = []) },
  { name: 'paid more: look again', address: '/salon-checks/prices', seed: (a) => paid(a), open: press(/^Look again in 30 days:/), yes: 'Yes', sends: `/prices/${SHOP}`, done: /we look again in 30 days/, over: (a) => void (a.checks.prices = []) },
  {
    name: 'price group: right', address: '/salon-checks/groups', seed: (a) => note(a, 1),
    open: async (p) => {
      await press(/^The group is right:/)(p)
      await p.getByLabel('Why? The owner reads this.').fill('It stays.')
    },
    yes: 'Send the answer', sends: '/right', done: /answered\. The group stays/, over: (a) => void (a.checks.notes = []),
  },
  {
    name: 'price group: change', address: '/salon-checks/groups', seed: (a) => note(a, 1),
    open: async (p) => {
      await press(/^Change the group:/)(p)
      await p.getByRole('radio', { name: '₹₹ Mid-range' }).check()
      await p.getByLabel('Why? The owner may read this.').fill('Compared nearby.')
    },
    yes: 'Change the group', sends: '/price-groups/shop-1', done: /the group is now/,
  },
  {
    name: 'price: ask the owner', address: '/salon-checks/groups', seed: (a) => note(a, 1),
    open: async (p) => {
      await press(/^Ask about this price:/)(p)
      await p.getByLabel(/What should/).fill('200')
    },
    yes: 'Send the question', sends: '/price-suggestions', done: /The price changes only if the owner says yes/,
  },
]

const sent = (api: MockApi, end: string) => api.calls.filter((c) => c.method !== 'GET' && c.path.endsWith(end)).length

for (const act of ACTS) {
  test(`${act.name}: a server failure and offline keep the sheet; two taps send once`, async ({ page, context, api }) => {
    act.seed(api)
    await signedIn(context, api)
    await page.goto(act.address)
    await act.open(page)
    const sheet = page.getByRole('dialog')
    const yes = sheet.getByRole('button', { name: act.yes, exact: true })
    api.failOnce.set(act.sends, { status: 500, code: 'INTERNAL', message: BROKE })
    await yes.click()
    await expect(sheet.getByText(BROKE)).toBeVisible()
    api.offline = true
    await yes.click()
    await expect(sheet.getByText(/may or may not have happened/)).toBeVisible()
    api.offline = false
    const before = sent(api, act.sends)
    api.slow.set(act.sends, 600)
    await yes.dblclick()
    await expect(page.getByText(act.done).first()).toBeVisible()
    await expect(sheet).toHaveCount(0)
    expect(sent(api, act.sends) - before).toBe(1)
  })

  if (!act.over) continue
  test(`${act.name}: a colleague got there first, which is said`, async ({ page, context, api }) => {
    act.seed(api)
    await signedIn(context, api)
    await page.goto(act.address)
    await act.open(page)
    act.over!(api)
    await page.getByRole('dialog').getByRole('button', { name: act.yes, exact: true }).click()
    await expect(page.getByText(/Someone else decided this, or the owner changed it/)).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })
}

// The "gone altogether" answers, which the fake gives for no state of its own
for (const [code, name] of [['CHECK_NOT_FOUND', 'words: show'], ['NOTE_NOT_FOUND', 'price group: right']]) {
  test(`${code} is said like somebody else's decision`, async ({ page, context, api }) => {
    const act = ACTS.find((a) => a.name === name)!
    act.seed(api)
    await signedIn(context, api)
    await page.goto(act.address)
    await act.open(page)
    api.failOnce.set(act.sends, { status: 404, code, message: 'Gone.' })
    await page.getByRole('dialog').getByRole('button', { name: act.yes, exact: true }).click()
    await expect(page.getByText(/Someone else decided this, or the owner changed it/)).toBeVisible()
  })
}

test('"Show it" on a covered photo: a server failure and offline are said, two taps ask once, a photo gone is said', async ({ page, context, api }) => {
  const covered = { covered: true, url: null, state: 'HIDDEN' }
  photo(api, covered)
  await signedIn(context, api)
  await page.goto('/salon-checks')
  const show = page.getByRole('button', { name: /^Show the photo:/ })
  api.failOnce.set('/show', { status: 500, code: 'INTERNAL', message: BROKE })
  await show.click()
  await expect(page.getByText(BROKE)).toBeVisible()
  api.offline = true
  await show.click()
  await expect(page.getByText(/You're offline/)).toBeVisible()
  api.offline = false
  const before = sent(api, '/show')
  api.slow.set('/show', 600)
  await show.dblclick()
  await expect(page.getByRole('img', { name: 'Work photo' })).toBeVisible()
  expect(sent(api, '/show') - before).toBe(1)

  api.slow.clear()
  await page.reload()
  await expect(show).toBeVisible()
  api.checks.photos = []
  await show.click()
  await expect(page.getByText(/Someone else decided this/)).toBeVisible()
  await expect(page.getByText('Nothing to decide')).toBeVisible()
})

/* 50 a page: "Show more" reads the next one, in the order the backend sends them. */

const many = (n: number, add: (i: number) => void) => {
  for (let i = 0; i < n; i++) add(i)
}

interface Full {
  name: string
  address: string
  list: string
  /** After /api/v1/admin/salon-checks/ */
  path: string
  /** Seeds `n`; "Salon 0." comes last in the backend's order */
  seed: (api: MockApi, n: number) => void
}

const FULL: Full[] = [
  { name: 'words', address: '/salon-checks/words', list: "Owners' words", path: 'words', seed: (a, n) => many(n, (i) => words(a, { id: `w${i}`, salonName: `Salon ${i}.`, since: at(i + 1) })) },
  { name: 'numbers', address: '/salon-checks/numbers', list: 'Numbers to call', path: 'numbers', seed: (a, n) => many(n, (i) => number(a, { shopId: `s${i}`, salonName: `Salon ${i}.`, since: at(i + 1) })) },
  { name: 'paid more', address: '/salon-checks/prices', list: 'Prices to ask about', path: 'prices', seed: (a, n) => many(n, (i) => paid(a, { shopId: `s${i}`, salonName: `Salon ${i}.`, yes: 3 + i, answers: 90 })) },
  { name: 'photos', address: '/salon-checks', list: 'Work photos', path: 'photos', seed: (a, n) => many(n, (i) => photo(a, { id: `p${i}`, salonName: `Salon ${i}.`, url: null, dueBy: at(i - 100) })) },
  { name: 'women staff', address: '/salon-checks/women', list: 'Women staff', path: 'women-staff', seed: (a, n) => many(n, (i) => women(a, { shopId: `s${i}`, salonName: `Salon ${i}.`, hiddenAt: at(i + 1) })) },
]

for (const full of FULL) {
  test(`${full.name}: 51 come as 50 and then "Show more"; a failed page is said and asked again; 49 have no button`, async ({ page, context, api }) => {
    full.seed(api, 51)
    await signedIn(context, api)
    await page.goto(full.address)
    const list = page.getByRole('list', { name: full.list })
    const names = list.getByRole('link', { name: /^Salon \d+\.$/ })
    const more = page.getByRole('button', { name: 'Show more' })
    await expect(names).toHaveCount(50)
    await expect(list.getByRole('link', { name: 'Salon 0.', exact: true })).toHaveCount(0)

    const url = new RegExp(`/api/v1/admin/salon-checks/${full.path}\\?page=2$`)
    await page.route(url, (route) => (route.request().method() === 'OPTIONS' ? route.fallback() : route.abort('internetdisconnected')))
    await more.click()
    await expect(page.getByRole('alert')).toContainText(OFFLINE)
    await expect(names).toHaveCount(50)
    await page.unroute(url)
    await more.dblclick()
    await expect(names).toHaveCount(51)
    await expect(list.getByRole('link', { name: 'Salon 0.', exact: true })).toBeVisible()
    await expect(more).toHaveCount(0)

    api.checks.words = []
    api.checks.numbers = []
    api.checks.prices = []
    api.checks.photos = []
    api.checks.women = []
    full.seed(api, 49)
    await page.reload()
    await expect(names).toHaveCount(49)
    await expect(more).toHaveCount(0)
  })
}

test('after a decision the pages are read again from the first', async ({ page, context, api }) => {
  many(51, (i) => number(api, { shopId: `s${i}`, salonName: `Salon ${i}.`, since: at(i + 1) }))
  await signedIn(context, api)
  await page.goto('/salon-checks/numbers')
  await page.getByRole('button', { name: 'Show more' }).click()
  const names = page.getByRole('list', { name: 'Numbers to call' }).getByRole('link', { name: /^Salon \d+\.$/ })
  await expect(names).toHaveCount(51)
  await page.getByRole('button', { name: "It's the salon's number: Salon 0." }).click()
  await page.getByRole('button', { name: "Yes, it's theirs" }).click()
  await expect(names).toHaveCount(50)
  await expect(page.getByRole('button', { name: 'Show more' })).toHaveCount(0)
})

test("photos taken off and a salon page's decisions come 50 a page; the price group history says it is the latest 50", async ({ page, context, api }) => {
  const shop = api.addShop({ name: 'Shine Salon', type: 'SALON' })
  const id = shop.id as string
  many(51, (i) => api.checks.takenOff.push({ ...photo(api, { id: `p${i}`, url: null, state: 'REFUSED', reports: [] }) }))
  api.checks.decisions.set(id, Array.from({ length: 51 }, (_, i) => ({ about: 'PHOTO', item: null, decision: 'BACK', byName: 'Meera', note: null, at: at(i) })))
  api.checks.groups.set(id, { shopId: id, salonName: 'Shine Salon', priceGroup: view(), history: Array.from({ length: 50 }, (_, i) => ({ kind: 'MOVED', from: 'MID', to: 'HIGHER', byName: null, reason: null, at: at(i) })), suggestions: [] })
  await signedIn(context, api)
  await page.goto('/salon-checks')
  await page.getByRole('button', { name: 'Taken off, last 30 days' }).click()
  const photos = page.getByRole('list', { name: 'Work photos' }).getByRole('listitem')
  await expect(photos).toHaveCount(50)
  await page.getByRole('button', { name: 'Show more' }).click()
  await expect(photos).toHaveCount(51)
  await page.goto(`/shops/${id}`)
  await expect(page.getByText("Showing the latest 50. Older ones aren't listed.")).toHaveCount(1)
  await page.getByRole('button', { name: 'Show more' }).click()
  await expect(page.getByText('Photo: Fine: on the page', { exact: false })).toHaveCount(51)
  await expect(page.getByRole('button', { name: 'Show more' })).toHaveCount(0)
})

test('More: Salon checks is above the notification help while something waits, else with the other pages', async ({ page, context, api }) => {
  words(api)
  await signedIn(context, api, 'ADMIN')
  support(api)
  await page.goto('/more')
  const link = page.getByRole('link', { name: /Salon checks/ })
  await expect(link).toContainText('1 to decide')
  const help = page.getByText('Notifications', { exact: false }).first()
  const top = async (l: typeof link) => (await l.boundingBox())!.y
  await expect(help).toBeVisible()
  expect(await top(link)).toBeLessThan(await top(help))
  api.checks.words = []
  await page.reload()
  await expect(link).toBeVisible()
  await expect(link).not.toContainText('to decide')
  expect(await top(link)).toBeGreaterThan(await top(help))
})
