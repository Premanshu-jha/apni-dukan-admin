import type { BrowserContext, Page } from '@playwright/test'
import { expect, signedIn, test } from './helpers'
import type { MockApi } from './mockApi'

const DAY = 86_400_000

/** A support person, as the backend knows them. */
async function support(context: BrowserContext, api: MockApi) {
  await signedIn(context, api, 'ADMIN')
  api.user = { ...api.user, designation: 'SUPPORT', name: 'Neha Support' }
  api.team = api.team.map((m) => (m.userId === api.user.id ? { ...m, designation: 'SUPPORT', pincodes: [], name: 'Neha Support' } : m))
}

const calls = (api: MockApi, method: string, path: string) => api.calls.filter((c) => c.method === method && c.path.includes(path)).length
const toCall = (page: Page) => page.getByRole('list', { name: 'Salons to call, soonest visit first' })

// ---------- bookings that reached no phone ----------

test('at the top of the start page: salons to call, the soonest visit first, one call for a salon’s bookings', async ({ page, context, api }) => {
  api.next.addUnreached({ inMinutes: 300 })
  api.next.addUnreached({ inMinutes: 600 })
  api.next.addUnreached({ inMinutes: 90, salonId: 'salon-b', salonName: 'Lakshmi Parlour', publicNumber: null, ownerName: 'Lakshmi', ownerNumber: '9000011111', why: 'NOT_SENT', moved: true })
  await signedIn(context, api)
  await page.goto('/')

  const section = page.getByRole('region', { name: /reached no salon phone/ })
  await expect(section.getByRole('heading', { name: 'Call now: 3 bookings reached no salon phone' })).toBeVisible()
  // Above everything else on the page
  const top = (await section.boundingBox())!.y
  expect(top).toBeLessThan((await page.getByRole('region', { name: 'What is due' }).boundingBox())!.y)

  const salons = toCall(page).locator(':scope > li')
  await expect(salons).toHaveCount(2)
  await expect(salons.nth(0)).toContainText('Lakshmi Parlour')
  await expect(salons.nth(0)).toContainText('in 1 hour')
  await expect(salons.nth(0)).toContainText("Our message hasn't got through yet")
  await expect(salons.nth(0)).toContainText('not that the customer moved it to this time')
  await expect(salons.nth(0).getByRole('link', { name: 'Call Owner, Lakshmi, Lakshmi Parlour' })).toHaveAttribute('href', 'tel:+919000011111')
  await expect(salons.nth(0).getByText('Number customers see')).toHaveCount(0)

  await expect(salons.nth(1)).toContainText('Sharma Hair')
  await expect(salons.nth(1).getByRole('list', { name: 'Bookings at Sharma Hair' }).locator('li')).toHaveCount(2)
  await expect(salons.nth(1).getByRole('link', { name: 'Call Number customers see, Sharma Hair' })).toHaveAttribute('href', /^tel:(\+91)?0?4023456789$/)
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await salons.nth(1).getByRole('button', { name: 'Copy Owner, Ramesh, Sharma Hair' }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('9848012345')
})

test('"Called" waits 5 seconds with Undo, ticks only the bookings on the screen, and says who and when', async ({ page, context, api }) => {
  api.next.addUnreached()
  api.next.addUnreached({ inMinutes: 200 })
  await support(context, api)
  await page.clock.install()
  await page.goto('/tickets')

  const called = page.getByRole('button', { name: 'Called: Sharma Hair' })
  await called.click()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText('Undone: Sharma Hair is not marked as called.')).toBeVisible()
  await page.clock.fastForward(10_000)
  expect(calls(api, 'POST', '/unreached-bookings/called')).toBe(0)

  await called.click()
  await page.clock.fastForward(5_000)
  await expect(page.getByText(/Sharma Hair: marked Called by Neha Support, .+\. It is off everybody's list\./)).toBeVisible()
  await expect(toCall(page)).toHaveCount(0)
  expect(api.calls.filter((c) => c.path.includes('/called')).map((c) => c.body)).toEqual([{ bookingIds: ['booking1', 'booking2'] }])
})

test('a lost answer to "Called" says so and reads the list again', async ({ page, context, api }) => {
  api.next.addUnreached()
  api.loseAnswer.add('/unreached-bookings/called')
  await signedIn(context, api)
  await page.goto('/')
  await page.getByRole('button', { name: 'Called: Sharma Hair' }).click()
  await expect(page.getByText(/Not sure Sharma Hair was marked/)).toBeVisible({ timeout: 15_000 })
  // It had arrived: the line is gone on the next read
  await expect(toCall(page)).toHaveCount(0)
})

test('nothing while the list is empty; a new one shows by itself within a minute', async ({ page, context, api }) => {
  await signedIn(context, api)
  await page.clock.install()
  await page.goto('/')
  await expect.poll(() => calls(api, 'GET', '/unreached-bookings')).toBeGreaterThan(0)
  await expect(page.getByText(/reached no salon phone/)).toHaveCount(0)
  await expect(page.getByText('Checking that new bookings reached the salons…')).toHaveCount(0)

  api.next.addUnreached()
  api.next.notSending = { salons: 12, bookings: 31 }
  await page.clock.fastForward(61_000)
  await expect(page.getByRole('heading', { name: 'Call now: 1 booking reached no salon phone' })).toBeVisible()
  await expect(page.getByText(/It is our side, not theirs: 31 bookings at 12 salons/)).toBeVisible()
})

test('more than fifty: the first fifty, and that more wait', async ({ page, context, api }) => {
  for (let i = 0; i < 51; i++) api.next.addUnreached({ salonId: `s${i}`, salonName: `Salon ${i}`, inMinutes: 60 + i })
  await signedIn(context, api)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Call now: 50+ bookings reached no salon phone' })).toBeVisible()
  await expect(toCall(page).locator(':scope > li')).toHaveCount(50)
  await expect(page.getByText('More wait, for later visits.')).toBeVisible()
})

test('a list that can’t be read says so, and never passes for nothing to call about', async ({ page, context, api }) => {
  api.next.addUnreached()
  await signedIn(context, api)
  await page.route('**/admin/unreached-bookings', (route) => route.abort('internetdisconnected'))
  await page.goto('/')
  await expect(page.getByText("You're offline: we couldn't check for bookings that reached no salon phone.")).toBeVisible({ timeout: 15_000 })
  await page.unroute('**/admin/unreached-bookings')
  await page.getByRole('button', { name: 'Check again' }).click()
  await expect(toCall(page)).toContainText('Sharma Hair')
})

test('a field agent is never asked about them and sees nothing', async ({ page, context, api }) => {
  api.next.addUnreached()
  await signedIn(context, api, 'ADMIN')
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Businesses' })).toBeVisible()
  await expect(page.getByRole('link', { name: /Leads/ }).first()).toBeVisible()
  expect(calls(api, 'GET', '/unreached-bookings')).toBe(0)
  await expect(page.getByText('Sharma Hair')).toHaveCount(0)
})

// ---------- 30 more free days ----------

function salonInTrial(api: MockApi, status: string | null = null) {
  const shop = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED' })
  api.subscriptions.set(shop.id as string, { trialEndsAt: new Date(Date.now() + 5 * DAY).toISOString(), paidUntil: null, status })
  return shop.id as string
}

const freeDays = (page: Page) => page.getByRole('region', { name: '30 more free days' })
const gives = (api: MockApi) => calls(api, 'POST', '/free-days')

test('30 more free days: the number, the reason, a clear question, once; then what the salon has', async ({ page, context, api }) => {
  const id = salonInTrial(api)
  await signedIn(context, api)
  await page.goto(`/shops/${id}`)
  const section = freeDays(page)
  await expect(section).toContainText('Nobody has booked for the first time through Clozest and come yet.')
  await section.getByRole('button', { name: 'Give 30 more free days' }).click()

  const sheet = page.getByRole('dialog')
  await sheet.getByRole('button', { name: 'Continue' }).click()
  await expect(sheet).toContainText('Write why, in at least 3 letters.')
  await expect(sheet.getByLabel(/Why all the same/)).toHaveCount(0)
  await sheet.getByLabel("Why (goes on the salon's timeline)").fill('Opened late, no bookings yet')
  await sheet.getByRole('button', { name: 'Continue' }).click()
  const what = sheet.getByRole('list', { name: 'What happens' })
  await expect(what).toContainText('Shine Salon: the free trial, with everything in Pro, runs until')
  await expect(what).toContainText("once per salon, and it can't be taken back")
  await expect(what).not.toContainText('AutoPay')
  expect(gives(api)).toBe(0)

  await sheet.getByRole('button', { name: 'Yes, give 30 more free days' }).dblclick()
  await expect(section).toContainText(/30 more free days given\. The free trial, with everything in Pro, now ends \d+ \w{3} \d{4}\./)
  await expect(section).toContainText('Why: Opened late, no bookings yet')
  await expect(section.getByRole('button', { name: 'Give 30 more free days' })).toHaveCount(0)
  expect(gives(api)).toBe(1)
  expect(api.calls.find((c) => c.method === 'POST' && c.path.includes('free-days'))!.body).toEqual({ reason: 'Opened late, no bookings yet' })
})

test('with new customers a second reason; AutoPay is said first and stopped', async ({ page, context, api }) => {
  const id = salonInTrial(api, 'AUTHENTICATED')
  api.next.freeDays.set(id, { newCustomers: 3 })
  await signedIn(context, api)
  await page.goto(`/shops/${id}`)
  const section = freeDays(page)
  await expect(section).toContainText('3 people booked for the first time through Clozest and came.')
  await expect(section).toContainText('giving the days stops it')
  await section.getByRole('button', { name: 'Give 30 more free days' }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByLabel("Why (goes on the salon's timeline)").fill('A family emergency')
  await sheet.getByRole('button', { name: 'Continue' }).click()
  await expect(sheet).toContainText('Write why, in at least 3 letters.')
  await sheet.getByLabel(/Why all the same/).fill('Prem agreed on the phone')
  await sheet.getByRole('button', { name: 'Continue' }).click()
  await expect(sheet.getByRole('list', { name: 'What happens' })).toContainText('Its AutoPay is stopped.')
  await sheet.getByRole('button', { name: 'Yes, give 30 more free days' }).click()
  await expect(section).toContainText('AutoPay is stopped: the owner has to set it up again.')
  await expect(section).toContainText('Given all the same: Prem agreed on the phone')
  expect(api.calls.find((c) => c.method === 'POST' && c.path.includes('free-days'))!.body).toEqual({ reason: 'A family emergency', overrideReason: 'Prem agreed on the phone', stopAutoPay: true })
})

test('somebody came, or AutoPay was set up, while the sheet was open: asked again, nothing given meanwhile', async ({ page, context, api }) => {
  const id = salonInTrial(api)
  await signedIn(context, api)
  await page.goto(`/shops/${id}`)
  await freeDays(page).getByRole('button', { name: 'Give 30 more free days' }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByLabel("Why (goes on the salon's timeline)").fill('Slow start')
  await sheet.getByRole('button', { name: 'Continue' }).click()
  api.next.freeDays.set(id, { newCustomers: 1 })
  await sheet.getByRole('button', { name: 'Yes, give 30 more free days' }).click()
  await expect(sheet).toContainText('Clozest has brought this salon new customers.')
  await sheet.getByLabel(/Why all the same/).fill('Only one person')
  await sheet.getByRole('button', { name: 'Continue' }).click()
  api.subscriptions.get(id)!.status = 'AUTHENTICATED'
  await sheet.getByRole('button', { name: 'Yes, give 30 more free days' }).click()
  await expect(sheet).toContainText('AutoPay was set up meanwhile.')
  await expect(sheet).toContainText('Its AutoPay is stopped.')
  expect(api.next.freeDays.get(id)!.given).toBeUndefined()
  await sheet.getByRole('button', { name: 'Yes, give 30 more free days' }).click()
  await expect(freeDays(page)).toContainText('30 more free days given.')
})

test('a lost answer: read again, shown as given, never sent twice', async ({ page, context, api }) => {
  const id = salonInTrial(api)
  await signedIn(context, api)
  await page.goto(`/shops/${id}`)
  await freeDays(page).getByRole('button', { name: 'Give 30 more free days' }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByLabel("Why (goes on the salon's timeline)").fill('Slow start')
  await sheet.getByRole('button', { name: 'Continue' }).click()
  // Only the POST's answer is lost (the same address is read by GET)
  api.loseAnswer.add('/free-days')
  await sheet.getByRole('button', { name: 'Yes, give 30 more free days' }).click()
  await expect(freeDays(page)).toContainText('30 more free days given.', { timeout: 15_000 })
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(gives(api)).toBe(1)
})

test('offline at the tap: it says it is not sure, and the next Yes gives it once', async ({ page, context, api }) => {
  const id = salonInTrial(api)
  await signedIn(context, api)
  await page.goto(`/shops/${id}`)
  await freeDays(page).getByRole('button', { name: 'Give 30 more free days' }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByLabel("Why (goes on the salon's timeline)").fill('Slow start')
  await sheet.getByRole('button', { name: 'Continue' }).click()
  api.offline = true
  await sheet.getByRole('button', { name: 'Yes, give 30 more free days' }).click()
  await expect(sheet).toContainText('Not sure it went through', { timeout: 20_000 })
  api.offline = false
  await sheet.getByRole('button', { name: 'Yes, give 30 more free days' }).click()
  await expect(freeDays(page)).toContainText('30 more free days given.')
  expect(gives(api)).toBe(1)
})

test('a double tap opens the sheet and answers nothing', async ({ page, context, api }) => {
  const id = salonInTrial(api)
  await signedIn(context, api)
  await page.goto(`/shops/${id}`)
  await freeDays(page).getByRole('button', { name: 'Give 30 more free days' }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByLabel("Why (goes on the salon's timeline)").fill('Slow start')
  const next = (await sheet.getByRole('button', { name: 'Continue' }).boundingBox())!
  // Real touches at one spot: the second half of the double tap lands on the question
  await page.touchscreen.tap(next.x + next.width / 2, next.y + next.height / 2)
  await page.waitForTimeout(120)
  // Read off the page: a locator here would run the helper that waits for the sheet's half second
  const yes = await page.evaluate(() => {
    const b = [...document.querySelectorAll('[role="dialog"] button')].find((x) => x.textContent?.startsWith('Yes, give'))!.getBoundingClientRect()
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
  })
  await page.touchscreen.tap(yes.x, yes.y)
  await page.waitForTimeout(300)
  expect(gives(api)).toBe(0)
  await expect(sheet.getByRole('list', { name: 'What happens' })).toBeVisible()
})

test('why it can’t be given is said, with no button; a salon not yet approved shows nothing', async ({ page, context, api }) => {
  const paid = salonInTrial(api)
  api.subscriptions.get(paid)!.paidUntil = new Date(Date.now() + 40 * DAY).toISOString()
  const waiting = api.addShop({ name: 'New Salon', type: 'SALON', status: 'PENDING_VISIT' })
  await signedIn(context, api)
  await page.goto(`/shops/${paid}`)
  await expect(freeDays(page)).toContainText('has paid for a month already')
  await expect(freeDays(page).getByRole('button')).toHaveCount(0)
  await page.goto(`/shops/${waiting.id as string}`)
  await expect(page.getByRole('region', { name: 'Subscription' })).toContainText('Not started')
  await expect.poll(() => calls(api, 'GET', `${waiting.id as string}/subscription/free-days`)).toBeGreaterThan(0)
  await expect(freeDays(page)).toHaveCount(0)
})

test('an ordinary admin sees no free days and asks nothing', async ({ page, context, api }) => {
  const id = salonInTrial(api)
  api.shops.find((s) => s.id === id)!.assignedTo = { id: 'u1', name: 'Asha Field' }
  await signedIn(context, api, 'ADMIN')
  await page.goto(`/shops/${id}`)
  await expect(page.getByRole('region', { name: 'Subscription' })).toContainText('Free trial')
  await expect(freeDays(page)).toHaveCount(0)
  expect(calls(api, 'GET', '/free-days')).toBe(0)
})

// ---------- Tell me when one opens ----------

test('the requests: from Tickets, oldest first, fifty at a time, a way into the chat', async ({ page, context, api }) => {
  for (let n = 60; n >= 1; n--) api.next.addTellMe(n)
  api.next.addTellMe(61, { status: 'WAITING', answeredAt: '2026-12-02T05:00:00Z' })
  api.next.addTellMe(62, { status: 'RESOLVED', resolvedAt: '2026-12-02T05:00:00Z' })
  await signedIn(context, api)
  await page.goto('/tickets')
  await page.getByRole('link', { name: /Tell me when one opens \(61\)/ }).click()
  const list = page.getByRole('list', { name: 'Requests, oldest first' })
  const rows = list.locator(':scope > li')
  await expect(rows).toHaveCount(50)
  await expect(rows.first()).toContainText('CLZ-1001')
  await expect(rows.first()).toContainText('Wants our answer')
  await expect(rows.first()).toContainText('Location: 28.627, 77.372')
  await expect(rows.first().getByRole('link', { name: 'See the place on the map' })).toHaveAttribute('href', /query=28\.627,77\.372$/)
  await page.getByRole('button', { name: 'Show more requests' }).click()
  await expect(rows).toHaveCount(61)
  await expect(rows.last()).toContainText('Answered, no salon yet')
  await expect(page.getByRole('button', { name: 'Show more requests' })).toHaveCount(0)

  await page.getByRole('button', { name: 'All', exact: true }).click()
  await page.getByRole('button', { name: 'Show more requests' }).click()
  await expect(rows).toHaveCount(62)
  await expect(rows.last()).toContainText('Told')

  await page.getByRole('link', { name: 'Open the chat CLZ-1001' }).click()
  await expect(page).toHaveURL(/\/tickets\/tell1$/)
})

test('a support person sees their own requests; none says so; offline says so', async ({ page, context, api }) => {
  await support(context, api)
  api.next.addTellMe(1)
  await page.goto('/tickets/tell-me')
  await expect(page.getByText('Nobody is waiting to be told')).toBeVisible()
  api.next.addTellMe(2, { assigneeId: api.user.id, words: null })
  await page.reload()
  await expect(page.getByRole('list', { name: 'Requests, oldest first' })).toContainText('Their account was deleted')
  await page.route('**/tickets/tell-me*', (route) => route.abort('internetdisconnected'))
  await page.reload()
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible({ timeout: 15_000 })
})

test('the start page counts them, and a field agent has no such page', async ({ page, context, api }) => {
  api.next.addTellMe(1)
  await signedIn(context, api)
  await page.goto('/')
  await page.getByRole('link', { name: 'Tell me when one opens: 1' }).click()
  await expect(page.getByRole('heading', { name: 'Tell me when one opens' })).toBeVisible()
  api.setRole('ADMIN')
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Businesses' })).toBeVisible()
})

// ---------- strikes: a number paused from a deleted account ----------

test('a paused number from a deleted account says it can’t be taken back by hand', async ({ page, context, api }) => {
  api.customers.set('9848012345', { customerId: 'c1', blockedUntil: new Date(Date.now() + 5 * DAY).toISOString(), strikes: [], numberPaused: true } as never)
  await signedIn(context, api)
  await page.goto('/support')
  await page.getByLabel("Customer's mobile number").fill('9848012345')
  await page.getByRole('button', { name: 'Look up' }).click()
  await expect(page.getByText(/Can't book until/)).toBeVisible()
  await expect(page.getByText("It can't be taken back by hand", { exact: false })).toBeVisible()
})
