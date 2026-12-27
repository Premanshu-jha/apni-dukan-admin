import type { Page } from '@playwright/test'
import { atDashboard, expect, signedIn, test } from './helpers'
import type { MockApi } from './mockApi'
import { at, note, photo, support, TELUGU, women } from './salonSeeds'

/* The start page's "What is due", the number on More, and "Your day". */

const DAY = 24
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
const list = (page: Page) => page.getByRole('list', { name: 'Due, soonest first' })
const reads = (api: MockApi, path: string) => api.calls.filter((c) => c.method === 'GET' && c.path.startsWith(`/api/v1/admin/${path}`)).length

/** A bit of everything: a nude report 1 h late, a ticket past its 7 days, one to tell by hand, and things still in time. */
function busy(api: MockApi) {
  photo(api, { covered: true, url: null, state: 'HIDDEN', reports: [{ userId: 'u9', name: null, reason: 'NUDITY_OR_FAKE', at: at(3), hid: true, falseBefore: false, how: 'APP', note: null }], dueBy: at(1.1) })
  api.checks.words.push({ id: 'w1', shopId: 'shop-b', salonName: 'Royal Cuts', shopCode: 1043, words: 'Since 2009', why: 'NO_ANSWER', since: at(20.5) })
  women(api, { hiddenAt: at(5.5) })
  api.checks.numbers.push({ shopId: 'shop-c', salonName: 'Naturals', shopCode: 1044, number: '04027001234', since: at(10.5), bookings: 'STOPPED' })
  api.addTicket({ subject: 'Seven days are over', createdAt: at(7 * DAY + 2.5) })
  api.addTicket({ subject: 'Six days old', createdAt: at(6 * DAY) })
  api.addTicket({ subject: 'New today', createdAt: at(1) })
}

test('nothing due: said plainly, no number on More, and no list is asked for', async ({ page, context, api }) => {
  await atDashboard(page, context, api)
  await expect(page.getByText(/^Nothing is due now\./)).toBeVisible()
  await expect(page.getByRole('link', { name: 'More', exact: true })).toBeVisible()
  expect(reads(api, 'salon-checks/photos') + reads(api, 'salon-checks/words') + reads(api, 'salon-checks/numbers') + reads(api, 'salon-checks/women-staff') + reads(api, 'tickets?')).toBe(0)
})

test('tickets and salon checks in one list, late ones first and in words, each one tap from its place; Back comes back (360 px)', async ({ page, context, api }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  busy(api)
  await atDashboard(page, context, api)
  await expect(page.getByText('2 late · 4 still in time')).toBeVisible()
  await expect(list(page).getByRole('listitem')).toHaveText([
    /Overdue by 1 h.*Photo: nudity or a faked picture.*శ్రీ/,
    /Overdue by 2 h.*Seven days are over/,
    /3 h left.*Owner's words.*Royal Cuts/,
    /13 h left.*Landline to call: no online bookings until then.*Naturals/,
    /18 h left.*Women staff: the owner replied.*Shine Salon/,
  ])
  await page.getByRole('button', { name: 'Show all 6' }).click()
  await expect(list(page).getByRole('listitem').last()).toContainText('Six days old')
  await expect(page.getByRole('list', { name: 'Waiting, without a due time here' })).toContainText('3 tickets wait for our answer')
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^More ?, 4 salon checks waiting/ })).toBeVisible()
  expect(await fits(page)).toBe(true)

  await list(page).getByRole('link', { name: /Photo: nudity/ }).click()
  await expect(page).toHaveURL(/\/salon-checks\/photos#item-p1$/)
  await expect(page.locator('#item-p1')).toBeFocused()
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'What is due' })).toBeVisible()
  await list(page).getByRole('link', { name: /Seven days are over/ }).click()
  await expect(page.getByRole('heading', { name: /CLZ-1001/ })).toBeVisible()
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'What is due' })).toBeVisible()
})

test('a price group note, paid more and a card wait too; a ticket on two lists is there once', async ({ page, context, api }) => {
  note(api, 1)
  api.checks.prices.push({ shopId: 'shop-a', salonName: TELUGU, shopCode: 1042, people: 3, yes: 3, answers: 5, askedAt: null, visits: [], earlier: [] })
  api.addTicket({ subject: 'Tell me', createdAt: at(6 * DAY), notAcknowledged: true })
  await atDashboard(page, context, api)
  await expect(list(page).getByRole('listitem')).toHaveText([/Overdue by 5 days.*Tell them yourself CLZ-1001.*Tell me/, /Price group: answer the owner.*Salon 1/])
  await expect(page.getByRole('link', { name: 'Paid more: 1 salon to ask' })).toBeVisible()
})

test('something that cannot be read is never "nothing is due": what is missing is named, and Try again brings it', async ({ page, context, api }) => {
  busy(api)
  await signedIn(context, api)
  const photos = /\/api\/v1\/admin\/salon-checks\/photos$/
  await page.route(photos, (route) => (route.request().method() === 'OPTIONS' ? route.fallback() : route.abort('internetdisconnected')))
  await page.goto('/')
  await expect(page.getByText(/^Couldn't read: Photos\./)).toBeVisible({ timeout: 15_000 })
  await expect(list(page)).toContainText('Seven days are over')
  await expect(page.getByText(/Nothing is due now/)).toHaveCount(0)
  await page.unroute(photos)
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(list(page)).toContainText('Photo: nudity')
  await expect(page.getByText(/^Couldn't read/)).toHaveCount(0)
})

test('while it is being read it says so, not "nothing"', async ({ page, context, api }) => {
  busy(api)
  api.slow.set('/salon-checks/counts', 1500)
  await atDashboard(page, context, api)
  await expect(page.getByText('Looking for more…').or(page.getByText('Looking for what is due…'))).toBeVisible()
  await expect(page.getByText(/Nothing is due now/)).toHaveCount(0)
  await expect(list(page)).toContainText('Photo: nudity')
})

test('a colleague decided one, and a new one came: the counts notice within half a minute, and only the changed list is read again', async ({ page, context, api }) => {
  busy(api)
  await page.clock.install()
  await atDashboard(page, context, api)
  await expect(list(page)).toContainText('Photo: nudity')
  await expect(list(page)).toContainText('Royal Cuts')
  const before = { photos: reads(api, 'salon-checks/photos'), words: reads(api, 'salon-checks/words'), numbers: reads(api, 'salon-checks/numbers'), counts: reads(api, 'salon-checks/counts') }
  api.checks.photos = []
  api.checks.words.push({ id: 'w2', shopId: 'shop-d', salonName: 'Late Comer', shopCode: 1045, words: 'Hello', why: 'NO_ANSWER', since: at(22.5) })
  await page.clock.runFor(31_000)
  await expect(list(page)).toContainText('Late Comer')
  await expect(list(page)).not.toContainText('Photo: nudity')
  await page.clock.runFor(120_000)
  expect(reads(api, 'salon-checks/words')).toBe(before.words + 1)
  expect(reads(api, 'salon-checks/photos')).toBe(before.photos)
  expect(reads(api, 'salon-checks/numbers')).toBe(before.numbers)
  // The count itself: every half minute, not more
  expect(reads(api, 'salon-checks/counts') - before.counts).toBeLessThanOrEqual(6)
})

test('an older backend without salon checks: the tickets are there, nothing else is said', async ({ page, context, api }) => {
  api.checks.on = false
  api.cardChecks = null
  api.addTicket({ subject: 'Seven days are over', createdAt: at(8 * DAY) })
  await atDashboard(page, context, api)
  await expect(list(page).getByRole('listitem')).toHaveCount(1)
  await expect(page.getByText(/Couldn't read/)).toHaveCount(0)
})

test('a field agent sees none of it, and nothing is asked', async ({ page, context, api }) => {
  await atDashboard(page, context, api, 'ADMIN')
  await expect(page.getByRole('heading', { name: 'What is due' })).toHaveCount(0)
  expect(reads(api, 'salon-checks') + reads(api, 'tickets') + reads(api, 'salon-cards')).toBe(0)
  await page.goto('/your-day')
  await expect(page.getByRole('heading', { name: 'Your day' })).toHaveCount(0)
})

test('"Your day" is one tap from the start page, and its steps open their screens (360 px)', async ({ page, context, api }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await atDashboard(page, context, api)
  await page.getByRole('link', { name: 'Your day, step by step' }).click()
  await expect(page.getByRole('heading', { name: 'Your day' })).toBeVisible()
  expect(await fits(page)).toBe(true)
  const pages = await page.getByRole('main').getByRole('link').evaluateAll((links) => [...new Set(links.map((l) => l.getAttribute('href')!))])
  expect(pages.length).toBeGreaterThan(12)
  for (const p of pages) {
    await page.goto(p)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.getByText('Page not found')).toHaveCount(0)
  }
  await page.goto('/your-day')
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Businesses' })).toBeVisible()
})

test('a support person has "Your day" without the pages only super admins open, and the number on More', async ({ page, context, api }) => {
  photo(api)
  await signedIn(context, api, 'ADMIN')
  support(api)
  await page.goto('/tickets')
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^More ?, 1 salon check waiting/ })).toBeVisible()
  await page.goto('/your-day')
  await expect(page.getByRole('heading', { name: 'Your day' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Price group' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'New salons' })).toHaveCount(0)
})

test('Overdue and Due soon tickets come by their day, not by the newest message', async ({ page, context, api }) => {
  api.addTicket({ subject: 'Eight days', createdAt: at(8 * DAY), lastMessageAt: at(1) })
  api.addTicket({ subject: 'Twenty days', createdAt: at(20 * DAY), lastMessageAt: at(400) })
  await signedIn(context, api)
  await page.goto('/tickets?view=OVERDUE')
  await expect(page.getByText('Soonest first.')).toBeVisible()
  await expect(page.getByRole('link', { name: /CLZ-/ })).toHaveText([/Twenty days/, /Eight days/])
})
