import type { Page } from '@playwright/test'
import { expect, signedIn, test } from './helpers'
import { PHOTOS, type MockApi } from './mockApi'

/* "Salon checks" and the price groups: what our team decides about salons' pages, photos and prices. */

const HOUR = 3_600_000
const at = (hoursAgo: number) => new Date(Date.now() - hoursAgo * HOUR).toISOString()
const TELUGU = 'శ్రీ వెంకటేశ్వర బ్యూటీ పార్లర్ అండ్ హెయిర్ స్టూడియో, యాప్రాల్'
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
const posts = (api: MockApi, end: string) => api.calls.filter((c) => c.method !== 'GET' && c.path.endsWith(end))

function support(api: MockApi) {
  api.user = { ...api.user, designation: 'SUPPORT' }
}

function photo(api: MockApi, over: Record<string, unknown> = {}) {
  const p = {
    id: 'p1', shopId: 'shop-a', salonName: TELUGU, shopCode: 1042, serviceName: 'Haircut', url: `${PHOTOS}/work.png`, covered: false, state: 'ON', check: null, refusal: null,
    reports: [{ userId: 'u9', name: 'Ravi', reason: 'NOT_THEIRS', at: at(3), hid: false, falseBefore: false }], reply: null, repliedAt: null, since: at(3), dueBy: at(-40), ...over,
  }
  api.checks.photos.push(p)
  return p
}

function women(api: MockApi, over: Record<string, unknown> = {}) {
  const w = {
    shopId: 'shop-a', salonName: 'Shine Salon', category: 'UNISEX_SALON', state: 'HIDDEN', women: [{ staffId: 's1', name: 'Lakshmi', saidYesAt: at(100) }],
    complaint: 'A customer says no woman works there.', hiddenAt: at(5), reply: 'She works on weekends.', repliedAt: at(2), decisions: [], ...over,
  }
  api.checks.women.push(w)
  return w
}

const view = (over: Record<string, unknown> = {}) => ({
  now: 'HIGHER', live: true,
  counted: [{ serviceId: 'sv1', serviceName: "Men's haircut", pricePaise: 200_000, priceIsFrom: false, group: 'HIGHER', ranges: { midFromPaise: 20_000, higherFromPaise: 50_000 } }],
  next: null, missing: [], bridalOnly: false, correctsUntil: null, levelsGone: false, suggestions: [], note: null, ...over,
})

function note(api: MockApi, n: number) {
  api.checks.notes.push({ id: `n${n}`, shopId: `shop-${n}`, salonName: `Salon ${n}`, words: 'We are not a costly salon.', at: at(50 - n), priceGroup: view() })
  api.checks.groups.set(`shop-${n}`, { shopId: `shop-${n}`, salonName: `Salon ${n}`, priceGroup: view(), history: [], suggestions: [] })
}

test('More counts what waits; a reported photo is taken off with a reason, once, and put back', async ({ page, context, api }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  photo(api)
  api.slow.set('/decide', 500)
  await signedIn(context, api, 'ADMIN')
  support(api)
  await page.goto('/more')
  const link = page.getByRole('link', { name: /Salon checks/ })
  await expect(link).toContainText('1 to decide')
  await link.click()
  const list = page.getByRole('list', { name: 'Work photos' })
  await expect(list).toContainText("This isn't the salon's work")
  await expect(list).toContainText('Who told us is for our team only')
  await expect(page.getByRole('tab', { name: /Price group/ })).toHaveCount(0)
  expect(await fits(page)).toBe(true)

  await list.getByRole('button', { name: /^Take it off:/ }).click()
  const sheet = page.getByRole('dialog')
  await expect(sheet.getByRole('button', { name: 'Take it off' })).toBeDisabled()
  await sheet.getByRole('radio', { name: 'Too dark' }).check()
  await sheet.getByRole('button', { name: 'Take it off' }).dblclick()
  await expect(page.getByText(/the photo is taken off\. The owner is told\./)).toBeVisible()
  await expect(page.getByText('Nothing to decide')).toBeVisible()
  expect(posts(api, '/decide').map((c) => c.body)).toEqual([{ decision: 'OFF', reason: 'TOO_DARK' }])

  await page.getByRole('button', { name: 'Taken off, last 30 days' }).click()
  await page.getByRole('list', { name: 'Work photos' }).getByRole('button', { name: /^Put it back:/ }).click()
  await page.getByRole('button', { name: 'Yes, show it' }).click()
  await expect(page.getByText('Nothing taken off')).toBeVisible()
  expect(posts(api, '/decide').at(-1)?.body).toEqual({ decision: 'BACK' })
})

test('a covered photo loads only when asked and can then be locked', async ({ page, context, api }) => {
  photo(api, { covered: true, url: null, state: 'HIDDEN', reports: [{ userId: 'u9', name: null, reason: 'NUDITY_OR_FAKE', at: at(3), hid: true, falseBefore: true }], dueBy: at(1) })
  await signedIn(context, api)
  await page.goto('/salon-checks')
  await expect(page.getByText(/Overdue by/)).toBeVisible()
  await expect(page.getByRole('img', { name: 'Work photo' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Put it back:/ })).toBeDisabled()
  await page.getByRole('button', { name: /^Show the photo:/ }).click()
  await expect(page.getByRole('img', { name: 'Work photo' })).toBeVisible()
  await page.getByRole('button', { name: /^Lock it:/ }).click()
  await page.getByRole('button', { name: 'Yes, lock it' }).click()
  await expect(page.getByText(/locked away\. The super admins are told\./)).toBeVisible()
  await expect(page.getByText('Nothing to decide')).toBeVisible()
})

test('two admins: a colleague decided the photo first, which is said and the list read again', async ({ page, context, api }) => {
  photo(api)
  await signedIn(context, api)
  await page.goto('/salon-checks')
  await page.getByRole('button', { name: /^Put it back:/ }).click()
  Object.assign(api.checks.photos[0], { reports: [] })
  await page.getByRole('button', { name: 'Yes, show it' }).click()
  await expect(page.getByText(/Someone else decided this, or the owner changed it/)).toBeVisible()
  await expect(page.getByText('Nothing to decide')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('offline: the list says so with Try again; a decision keeps its reason and says it may or may not have happened', async ({ page, context, api }) => {
  photo(api)
  api.offline = false
  await signedIn(context, api)
  await page.goto('/salon-checks')
  await page.getByRole('button', { name: /^Take it off:/ }).click()
  await page.getByRole('radio', { name: 'Too dark' }).check()
  api.offline = true
  await page.getByRole('dialog').getByRole('button', { name: 'Take it off' }).click()
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('it may or may not have happened')
  await expect(page.getByRole('radio', { name: 'Too dark' })).toBeChecked()
  await page.getByRole('button', { name: 'Not now' }).click()
  await page.getByRole('tab', { name: /^Words/ }).click()
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
  api.offline = false
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText("No owner's words are waiting for us.")).toBeVisible()
})

test("an owner's words are refused with a reason; women staff we hid is taken off with a note", async ({ page, context, api }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  api.checks.words.push({ id: 'w1', shopId: 'shop-a', salonName: 'Shine Salon', shopCode: 1042, words: 'Call us on 98480 12345', why: 'ASKED', since: at(5) })
  women(api)
  await signedIn(context, api)
  await page.goto('/salon-checks/words')
  await page.getByRole('button', { name: "Don't show: Shine Salon" }).click()
  await expect(page.getByRole('button', { name: 'Refuse them' })).toBeDisabled()
  await page.getByRole('radio', { name: 'A phone number or an address' }).check()
  await page.getByRole('button', { name: 'Refuse them' }).click()
  await expect(page.getByText(/the words are refused/)).toBeVisible()
  expect(posts(api, '/no').map((c) => c.body)).toEqual([{ reason: 'CONTACT' }])

  api.checks.words.push({ id: 'w2', shopId: 'shop-b', salonName: 'Royal Cuts', shopCode: 1043, words: 'Since 2009', why: 'NO_ANSWER', since: at(1) })
  await page.reload()
  await page.getByRole('button', { name: 'Show them: Royal Cuts' }).click()
  await page.getByRole('button', { name: 'Yes, show them' }).click()
  await expect(page.getByText(/the words show from now on/)).toBeVisible()
  expect(posts(api, '/yes').map((c) => c.path)).toEqual(['/api/v1/admin/salon-checks/words/w2/yes'])

  await page.getByRole('tab', { name: /^Women staff/ }).click()
  const list = page.getByRole('list', { name: 'Women staff' })
  await expect(list).toContainText('She works on weekends.')
  expect(await fits(page)).toBe(true)
  await list.getByRole('button', { name: 'Take it off: Shine Salon' }).click()
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Take it off' })).toBeDisabled()
  await page.getByLabel('Note (our team only)').fill('Visited: no woman works there.')
  await page.getByRole('dialog').getByRole('button', { name: 'Take it off' }).click()
  await expect(list).toContainText('Visited: no woman works there.')
  await expect(list.getByRole('button', { name: 'Allow again: Shine Salon' })).toBeVisible()
})

test('a landline is called and confirmed; one changed meanwhile is said', async ({ page, context, api }) => {
  api.checks.numbers.push({ shopId: 'shop-a', salonName: 'Shine Salon', shopCode: 1042, number: '04027001234', since: at(5) })
  api.checks.numbers.push({ shopId: 'shop-b', salonName: 'Royal Cuts', shopCode: 1043, number: '04027005678', since: at(4) })
  await signedIn(context, api)
  await page.goto('/salon-checks/numbers')
  await expect(page.getByRole('link', { name: 'Call 04027001234' })).toHaveAttribute('href', /tel:/)
  await page.getByRole('button', { name: "It's the salon's number: Shine Salon" }).click()
  await page.getByRole('button', { name: "Yes, it's theirs" }).click()
  await expect(page.getByText(/customers can call it from now on/)).toBeVisible()
  expect(posts(api, '/confirm').map((c) => c.body)).toEqual([{ number: '04027001234' }])
  await page.getByRole('button', { name: "It isn't the salon's number: Royal Cuts" }).click()
  api.checks.numbers[0].number = '04027009999'
  await page.getByRole('button', { name: "No, it isn't" }).click()
  await expect(page.getByText(/Someone else decided this/)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Call 04027009999' })).toBeVisible()
})

test('paid more: asked stays on the list, explained leaves it; no customer is named', async ({ page, context, api }) => {
  api.checks.prices.push({
    shopId: 'shop-a', salonName: 'Shine Salon', shopCode: 1042, people: 3, yes: 3, answers: 5, askedAt: null,
    visits: [{ bookingId: 'b1', bookingNo: 'CZ-1001', startsAt: at(30), pricePaise: 20_000, services: 'Haircut' }], earlier: [],
  })
  await signedIn(context, api)
  await page.goto('/salon-checks/prices')
  await expect(page.getByText('3 of 5 said they paid more, last 30 days')).toBeVisible()
  await expect(page.getByRole('list', { name: 'The visits' })).toContainText('CZ-1001')
  await page.getByRole('button', { name: 'We asked the owner: Shine Salon' }).click()
  await page.getByRole('button', { name: 'Yes', exact: true }).click()
  await expect(page.getByText(/marked as asked/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'We asked the owner: Shine Salon' })).toHaveCount(0)
  await page.getByRole('button', { name: "It's explained: Shine Salon" }).click()
  await page.getByLabel('Note (optional, our team only)').fill('Extra beard trim.')
  await page.getByRole('button', { name: 'Yes', exact: true }).click()
  await expect(page.getByText('Nothing to ask about')).toBeVisible()
  expect(posts(api, '/prices/shop-a').map((c) => c.body)).toEqual([{ step: 'ASKED' }, { step: 'EXPLAINED', note: 'Extra beard trim.' }])
})

test('price group notes come 20 a page; the group is right, changed, or the owner is asked about a price (never changed by us)', async ({ page, context, api }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  for (let i = 1; i <= 21; i++) note(api, i)
  await signedIn(context, api)
  await page.goto('/salon-checks/groups')
  await expect(page.getByText('21 waiting')).toBeVisible()
  await expect(page.getByRole('list', { name: 'Price group notes' }).locator(':scope > li')).toHaveCount(20)
  expect(await fits(page)).toBe(true)
  await page.getByRole('button', { name: 'Next page' }).click()
  await expect(page.getByText('Page 2 of 2')).toBeVisible()
  // Answering the last one of the last page goes back to the page there is
  await page.getByRole('button', { name: 'The group is right: Salon 21' }).click()
  await expect(page.getByRole('button', { name: 'Send the answer' })).toBeDisabled()
  await page.getByLabel('Why? The owner reads this.').fill('Your haircut is above the area range.')
  await page.getByRole('button', { name: 'Send the answer' }).click()
  await expect(page.getByText('20 waiting')).toBeVisible()
  await expect(page.getByRole('list', { name: 'Price group notes' }).locator(':scope > li')).toHaveCount(20)

  await page.getByRole('button', { name: 'Change the group: Salon 1', exact: true }).click()
  await page.getByRole('radio', { name: '₹₹ Mid-range' }).check()
  await page.getByLabel('Why? The owner may read this.').fill('Compared with shops nearby.')
  await page.getByRole('button', { name: 'Change the group', exact: true }).click()
  await expect(page.getByText('Salon 1: the group is now ₹₹ Mid-range. No price changed.')).toBeVisible()
  expect(posts(api, '/price-groups/shop-1').map((c) => c.body)).toEqual([{ group: 'MID', reason: 'Compared with shops nearby.' }])

  await page.getByRole('list', { name: 'Price group notes' }).locator(':scope > li').first().getByRole('button', { name: /^Ask about this price/ }).click()
  await page.getByLabel(/What should Men's haircut cost/).fill('2000')
  await expect(page.getByText('That is the price now.')).toBeVisible()
  await page.getByLabel(/What should Men's haircut cost/).fill('200')
  await expect(page.getByText('The owner reads: "We think Men\'s haircut ₹2,000 is typed wrong. Change it to ₹200?"')).toBeVisible()
  await page.getByRole('button', { name: 'Send the question' }).click()
  await expect(page.getByText(/The price changes only if the owner says yes/)).toBeVisible()
  expect(posts(api, '/price-suggestions').map((c) => c.body)).toEqual([{ serviceId: 'sv1', pricePaise: 20_000 }])
})

test('two super admins: a price group note answered first is said', async ({ page, context, api }) => {
  note(api, 1)
  await signedIn(context, api)
  await page.goto('/salon-checks/groups')
  await page.getByRole('button', { name: 'The group is right: Salon 1' }).click()
  await page.getByLabel('Why? The owner reads this.').fill('It stays.')
  api.checks.notes = []
  await page.getByRole('button', { name: 'Send the answer' }).click()
  await expect(page.getByText(/Someone else decided this/)).toBeVisible()
  await expect(page.getByText('No owner is waiting for us about a price group.')).toBeVisible()
})

test("a business's page: its price group and its salon page, where a credible complaint hides women staff", async ({ page, context, api }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  const shop = api.addShop({ name: 'Shine Salon', type: 'SALON' })
  const id = shop.id as string
  api.checks.groups.set(id, {
    shopId: id, salonName: 'Shine Salon', priceGroup: view(),
    history: [{ kind: 'FIRST', from: null, to: 'HIGHER', byName: null, reason: null, at: at(200) }],
    suggestions: [{ id: 'q0', serviceId: 'sv9', serviceName: 'Shave', oldPaise: 90_000, suggestedPaise: 9_000, byName: 'Meera', at: at(90), answer: 'NO', answeredAt: at(80) }],
  })
  women(api, { shopId: id, state: 'ON', complaint: null, hiddenAt: null, reply: null })
  photo(api, { shopId: id, reports: [], dueBy: null })
  await signedIn(context, api)
  await page.goto(`/shops/${id}`)
  const group = page.getByRole('region', { name: 'Price group' })
  await expect(group).toContainText('₹₹₹ Higher-priced')
  await expect(group.getByRole('list', { name: 'Prices we asked about' })).toContainText('The owner said no')
  await expect(group.getByRole('list', { name: 'Price group history' })).toContainText('First worked out')
  const salon = page.getByRole('region', { name: "Salon's page" })
  await expect(salon.getByRole('list', { name: "This salon's work photos" })).toContainText('Haircut')
  await salon.getByRole('button', { name: 'Credible complaint, hide it: Shine Salon' }).click()
  await expect(page.getByRole('button', { name: 'Hide it', exact: true })).toBeDisabled()
  await page.getByLabel(/What we were told/).fill('Nobody there is a woman.')
  await page.getByRole('button', { name: 'Hide it', exact: true }).click()
  await expect(salon).toContainText('hidden. The owner is told.')
  await expect(salon.getByRole('button', { name: "It's true, show it again: Shine Salon" })).toBeVisible()
  expect(posts(api, '/hide').map((c) => c.body)).toEqual([{ words: 'Nobody there is a woman.' }])
  expect(await fits(page)).toBe(true)
})

test('support reaches a salon page from a ticket, and has no price groups', async ({ page, context, api }) => {
  women(api, { shopId: 'shop-a' })
  await signedIn(context, api, 'ADMIN')
  support(api)
  await page.goto('/salon-checks/salon/shop-a')
  await expect(page.getByRole('heading', { name: 'Page: Shine Salon' })).toBeVisible()
  await expect(page.getByText('No work photos.')).toBeVisible()
  await page.goto('/salon-checks/groups')
  await expect(page).toHaveURL(/\/salon-checks$/)
  await page.goto('/salon-checks/salon/nobody')
  await expect(page.getByText('No such salon')).toBeVisible()
  expect(api.calls.filter((c) => c.path.startsWith('/api/v1/admin/price-groups'))).toHaveLength(0)
})

test('a field agent has no Salon checks; an older backend shows no link and says why', async ({ page, context, api }) => {
  await signedIn(context, api, 'ADMIN')
  await page.goto('/more')
  await expect(page.getByRole('heading', { name: 'More' })).toBeVisible()
  await expect(page.getByRole('link', { name: /Salon checks/ })).toHaveCount(0)
  await page.goto('/salon-checks')
  await expect(page.getByRole('heading', { name: 'Salon checks' })).toHaveCount(0)
  expect(api.calls.filter((c) => c.path.startsWith('/api/v1/admin/salon-checks'))).toHaveLength(0)
})

test('an older backend: no link on More, and the address says why', async ({ page, context, api }) => {
  api.checks.on = false
  await signedIn(context, api)
  await page.goto('/more')
  await expect(page.getByRole('heading', { name: 'More' })).toBeVisible()
  await expect(page.getByRole('link', { name: /Salon checks/ })).toHaveCount(0)
  await page.goto('/salon-checks')
  await expect(page.getByText('The backend needs its update before this page works.')).toBeVisible()
})

test("can't tell keeps a photo off; a false report puts it back on the page", async ({ page, context, api }) => {
  photo(api)
  photo(api, { id: 'p2', shopId: 'shop-b', salonName: 'Royal Cuts', dueBy: at(-60) })
  await signedIn(context, api)
  await page.goto('/salon-checks')
  await page.getByRole('button', { name: /^Can't tell: శ్రీ/ }).click()
  await page.getByRole('button', { name: 'Keep it off' }).click()
  await expect(page.getByText(/the photo|Royal Cuts/).first()).toBeVisible()
  await expect(page.getByRole('list', { name: 'Work photos' }).locator(':scope > li')).toHaveCount(1)
  await page.getByRole('button', { name: /^The report was false: Royal Cuts/ }).click()
  await page.getByRole('button', { name: 'Yes, it was false' }).click()
  await expect(page.getByText('Nothing to decide')).toBeVisible()
  expect(posts(api, '/decide').map((c) => c.body)).toEqual([{ decision: 'CANT_TELL' }, { decision: 'FALSE_REPORT' }])
})

test('paid more can be looked at again in 30 days; hidden women staff is shown again, and a stopped one allowed', async ({ page, context, api }) => {
  api.checks.prices.push({ shopId: 'shop-a', salonName: 'Shine Salon', shopCode: 1042, people: 2, yes: 2, answers: 2, askedAt: null, visits: [], earlier: [] })
  women(api)
  women(api, { shopId: 'shop-b', salonName: 'Royal Cuts', state: 'STOPPED', women: [], complaint: null, hiddenAt: null, reply: null })
  await signedIn(context, api)
  await page.goto('/salon-checks/prices')
  await page.getByRole('button', { name: 'Look again in 30 days: Shine Salon' }).click()
  await page.getByRole('button', { name: 'Yes', exact: true }).click()
  await expect(page.getByText('Nothing to ask about')).toBeVisible()
  expect(posts(api, '/prices/shop-a').map((c) => c.body)).toEqual([{ step: 'LATER' }])

  await page.getByRole('tab', { name: /^Women staff/ }).click()
  await page.getByRole('button', { name: "It's true, show it again: Shine Salon" }).click()
  await page.getByRole('button', { name: 'Yes, show it' }).click()
  await expect(page.getByText(/shown again\. The owner is told\./)).toBeVisible()
  await page.getByRole('button', { name: 'Allow again: Royal Cuts' }).click()
  await page.getByRole('button', { name: 'Yes, allow' }).click()
  await expect(page.getByText('Nothing to decide')).toBeVisible()
  expect(posts(api, '/back').map((c) => c.path)).toEqual(['/api/v1/admin/salon-checks/women-staff/shop-a/back', '/api/v1/admin/salon-checks/women-staff/shop-b/back'])
})

test('a list is sent 50 at most: how many more wait is said', async ({ page, context, api }) => {
  for (let i = 0; i < 51; i++) api.checks.words.push({ id: `w${i}`, shopId: `shop-${i}`, salonName: `Salon ${i}`, shopCode: 2000 + i, words: 'Best in town', why: 'ASKED', since: at(5) })
  await signedIn(context, api)
  await page.goto('/salon-checks/words')
  await expect(page.getByText('Showing the 50 most urgent of 51.', { exact: false })).toBeVisible()
  await expect(page.getByRole('list', { name: "Owners' words" }).getByRole('listitem')).toHaveCount(50)
})
