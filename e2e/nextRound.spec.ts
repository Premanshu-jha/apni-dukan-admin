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

  // The second one is a line until it is tapped; the first stays open
  await expect(salons.nth(1)).toContainText('Sharma Hair, 2 bookings')
  await expect(salons.nth(1).getByRole('link')).toHaveCount(0)
  await salons.nth(1).getByRole('button', { name: /Sharma Hair/ }).click()
  await expect(salons.nth(0).getByRole('link', { name: 'Call Owner, Lakshmi, Lakshmi Parlour' })).toBeVisible()
  await expect(salons.nth(1)).toContainText(/Asha comes (today|tomorrow), .+: Haircut, with Ravi/)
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
  await expect(page.getByText(/It is our side, not theirs: 31 bookings at 12 salons/)).toContainText('Open Claude and say: "Booking alerts reach no salon, look at Railway and Firebase."')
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

test('ten salons to call: one open, the rest one line each; a sooner one later doesn’t close the one being called; the way down to what is late', async ({ page, context, api }) => {
  for (let i = 1; i <= 10; i++) api.next.addUnreached({ salonId: `s${i}`, salonName: `Salon ${i}`, inMinutes: 100 + i })
  api.addTicket({ subject: 'Eight days old', createdAt: new Date(Date.now() - 8 * DAY).toISOString() })
  await signedIn(context, api)
  await page.clock.install()
  await page.goto('/')
  const salons = toCall(page).locator(':scope > li')
  await expect(salons).toHaveCount(10)
  await expect(salons.getByRole('button', { name: /^Called:/ })).toHaveCount(1)
  await expect(page.getByText('10 salons to call.')).toBeVisible()

  api.next.addUnreached({ salonId: 's0', salonName: 'Salon 0', inMinutes: 30 })
  await page.clock.fastForward(61_000)
  await expect(salons).toHaveCount(11)
  await expect(page.getByRole('button', { name: 'Called: Salon 0' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Called: Salon 1' })).toBeVisible()
  await expect(salons.getByRole('button', { name: /^Called:/ })).toHaveCount(2)

  await page.getByRole('button', { name: 'Also late: 1. See what is due' }).click()
  await expect(page.getByRole('heading', { name: 'What is due' })).toBeFocused()
  await expect(page.getByRole('heading', { name: 'What is due' })).toBeInViewport()
})

test('"Nobody answers": grey until 3 hours before; one call on a tap, the number with what to say, gone when hidden', async ({ page, context, api }) => {
  api.next.addUnreached({ inMinutes: 181 })
  api.next.customerNumbers.set('booking1', '9777712345')
  await support(context, api)
  await page.clock.install()
  await page.goto('/tickets')
  const nobody = page.getByRole('button', { name: 'Nobody answers: booking SB7K3Q1' })
  await expect(nobody).toBeDisabled()
  await expect(toCall(page)).toContainText(/From (today|tomorrow), .+ this shows the customer's number/)

  // The server's clock counts too: its line is 3 hours before now
  api.next.unreached[0].startsAt = new Date(Date.now() + 179 * 60_000).toISOString()
  await page.clock.fastForward(121_000)
  await expect(nobody).toBeEnabled()
  expect(calls(api, 'POST', '/customer-number')).toBe(0)
  await nobody.dblclick()
  const customer = page.getByRole('group', { name: 'Customer of booking SB7K3Q1' })
  await expect(customer).toBeFocused()
  await expect(customer).toContainText('Asha: 97777 12345')
  await expect(customer.getByRole('link', { name: /^Call the customer/ })).toHaveAttribute('href', 'tel:+919777712345')
  await expect(customer).toContainText("so please don't go. Please cancel it in the app now, while we talk: then it doesn't count against you.")
  await expect(customer).toContainText('Take it off under Strikes.')
  await expect(customer).toContainText("Don't tap Called")
  expect(calls(api, 'POST', '/customer-number')).toBe(1)
  // Kept nowhere in the browser
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain('9777712345')
  await customer.getByRole('button', { name: 'Hide the number' }).click()
  await expect(page.getByText('97777 12345')).toHaveCount(0)
  await expect(nobody).toBeFocused()
  // The line stays: only "Called" takes it off
  await expect(toCall(page)).toContainText('Sharma Hair')
})

test('"Nobody answers" refused: too early for the server, the limit of the hour and of the day, offline, off the list', async ({ page, context, api }) => {
  api.next.addUnreached({ inMinutes: 100, ownerNumber: '9000022222' })
  await signedIn(context, api)
  await page.goto('/')
  const nobody = page.getByRole('button', { name: 'Nobody answers: booking SB7K3Q1' })
  const said = toCall(page).getByRole('alert')
  api.failOnce.set('/customer-number', { status: 409, code: 'TOO_EARLY', message: 'x', details: { from: new Date(Date.now() + 600_000).toISOString() } })
  await nobody.click()
  await expect(said).toContainText('Too early: the customer')

  const look = (at: number) => ({ by: api.user.id, bookingId: 'other', at })
  api.next.numbersShown = Array.from({ length: 30 }, () => look(Date.now() - 1_800_000))
  await nobody.click()
  await expect(said).toContainText('Limit reached. Too many numbers in the last hour.')
  api.next.numbersShown = Array.from({ length: 60 }, () => look(Date.now() - 7_200_000))
  await nobody.click()
  await expect(said).toContainText('Limit reached. You have looked at as many customers')
  await expect(said).toContainText('Ask somebody else on the team.')

  api.next.numbersShown = []
  api.offline = true
  await nobody.click()
  await expect(said).toContainText('no number is shown')
  api.offline = false

  api.next.unreached = []
  await nobody.click()
  await expect(page.locator('#unreached-notice')).toContainText("isn't on the list any more")
  await expect(toCall(page)).toHaveCount(0)
})

// ---------- 30 more free days ----------

function salonInTrial(api: MockApi, status: string | null = null) {
  const shop = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED' })
  api.subscriptions.set(shop.id as string, { trialEndsAt: new Date(Date.now() + 5 * DAY).toISOString(), paidUntil: null, status })
  return shop.id as string
}

const freeDays = (page: Page) => page.getByRole('region', { name: '30 more free days' })
const gives = (api: MockApi) => calls(api, 'POST', '/free-days')
const sent = (api: MockApi) => api.calls.filter((c) => c.method === 'POST' && c.path.includes('/free-days')).map((c) => c.body)

/** The sheet, up to its question. */
async function openQuestion(page: Page) {
  await freeDays(page).getByRole('button', { name: 'Give 30 more free days' }).click()
  await page.getByRole('dialog').getByLabel("Why (goes on the salon's timeline)").fill('Slow start')
  await page.getByRole('dialog').getByRole('button', { name: 'Continue' }).click()
}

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
  await expect(what).toContainText('Shine Salon, Sector 62: the free trial, with everything in Pro, runs until')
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

test('with new customers a second reason is asked for from the start, and sent', async ({ page, context, api }) => {
  const id = salonInTrial(api)
  api.next.freeDays.set(id, { newCustomers: 3, bookings: { made: 5, came: 4, toCome: 1 } })
  await signedIn(context, api)
  await page.goto(`/shops/${id}`)
  const section = freeDays(page)
  await expect(section).toContainText('3 people booked for the first time through Clozest and came.')
  await expect(section).toContainText('5 booked, 4 came, 0 missed, 0 cancelled, 1 still to come.')
  await section.getByRole('button', { name: 'Give 30 more free days' }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByLabel("Why (goes on the salon's timeline)").fill('A family emergency')
  await sheet.getByRole('button', { name: 'Continue' }).click()
  await expect(sheet).toContainText('Write why, in at least 3 letters.')
  await sheet.getByLabel(/Why all the same/).fill('Prem agreed on the phone')
  await sheet.getByRole('button', { name: 'Continue' }).click()
  await sheet.getByRole('button', { name: 'Yes, give 30 more free days' }).click()
  await expect(section).toContainText('Given all the same: Prem agreed on the phone')
  expect(sent(api)).toEqual([{ reason: 'A family emergency', overrideReason: 'Prem agreed on the phone' }])
})

test('nobody new: what became of the bookings says why, before the button; a trial that is over starts at the tap', async ({ page, context, api }) => {
  const id = salonInTrial(api)
  api.subscriptions.get(id)!.trialEndsAt = new Date(Date.now() - 2 * DAY).toISOString()
  api.next.freeDays.set(id, { bookings: { made: 26, missed: 25, neverStarted: 25, cancelledBySalon: 1 } })
  await signedIn(context, api)
  await page.goto(`/shops/${id}`)
  const section = freeDays(page)
  await expect(section).toContainText('26 booked, 0 came, 25 missed, 1 cancelled, 0 still to come.')
  await expect(section).toContainText('25 bookings were never started.')
  await expect(section).toContainText('The salon cancelled 1 booking itself. Ask why.')
  await openQuestion(page)
  const sheet = page.getByRole('dialog')
  await expect(sheet).toContainText('The 30 days start now. Can customers book this salon today?')
  await expect(sheet).toContainText(/#\d+ Shine Salon, /)
  await sheet.getByRole('button', { name: 'Yes, give 30 more free days' }).click()
  await expect(section).toContainText('Call them too: "Your salon is on Clozest again, free until')
})

test('AutoPay on: stop it first, on the same page; what was typed stays; then the days, without any AutoPay field', async ({ page, context, api }) => {
  const id = salonInTrial(api)
  await signedIn(context, api)
  await page.goto(`/shops/${id}`)
  const section = freeDays(page)
  await openQuestion(page)
  // Set up while the sheet was open
  api.subscriptions.get(id)!.status = 'AUTHENTICATED'
  await page.getByRole('dialog').getByRole('button', { name: 'Yes, give 30 more free days' }).click()
  await expect(section.locator('#free-days-result')).toHaveText('Nothing was given now.')
  await expect(section).toContainText('In this order:')
  await expect(section.getByRole('list', { name: 'AutoPay is on: what to do' }).getByRole('listitem')).toHaveText(['Tap Stop AutoPay.', 'Tap Look again here, then give the days.', 'Tell the owner to set AutoPay up again later.'])
  await expect(section.getByRole('button', { name: 'Give 30 more free days' })).toHaveCount(0)
  await section.getByRole('button', { name: 'Go to Subscription, on this page' }).click()
  await expect(page.getByRole('heading', { name: 'Subscription' })).toBeFocused()

  const subscription = page.getByRole('region', { name: 'Subscription' })
  await subscription.getByRole('button', { name: 'Stop AutoPay' }).click()
  await page.getByRole('dialog').getByLabel("Why (goes on the salon's timeline)").fill('For the free days')
  await page.getByRole('dialog').getByRole('button', { name: 'Yes, stop AutoPay' }).click()
  await expect(section).toContainText('AutoPay is stopped. The free days are not given yet.')

  await section.getByRole('button', { name: 'Give 30 more free days' }).click()
  const sheet = page.getByRole('dialog')
  await expect(sheet.getByLabel("Why (goes on the salon's timeline)")).toHaveValue('Slow start')
  await sheet.getByRole('button', { name: 'Continue' }).click()
  await sheet.getByRole('button', { name: 'Yes, give 30 more free days' }).click()
  await expect(section).toContainText('30 more free days given.')
  await expect(section).not.toContainText('not given yet')
  expect(sent(api)).toEqual([{ reason: 'Slow start' }, { reason: 'Slow start' }])
})

test('a payment only Razorpay knows of: refused, then "Check payment again" finds it, also after AutoPay was stopped', async ({ page, context, api }) => {
  const id = salonInTrial(api)
  api.subscriptions.get(id)!.trialEndsAt = new Date(Date.now() - 2 * DAY).toISOString()
  api.stoppedAutoPays.add(id)
  api.next.freeDays.set(id, { razorpay: { notCounted: true } })
  api.razorpayInvoices.set(id, { paid: 1, missed: [{ paymentId: 'pay_L0st', periodEnd: new Date(Date.now() + 28 * DAY).toISOString(), result: 'CREDITED' }] })
  await signedIn(context, api)
  await page.goto(`/shops/${id}`)
  const section = freeDays(page)
  await openQuestion(page)
  await page.getByRole('dialog').getByRole('button', { name: 'Yes, give 30 more free days' }).click()
  await expect(section).toContainText('A payment of this salon is on its way. Tap Check payment again, or look again tomorrow.')
  await page.getByRole('region', { name: 'Subscription' }).getByRole('button', { name: 'Check payment again' }).click()
  await expect(page.getByRole('region', { name: 'Subscription' })).toContainText('1 was missed and is applied now')
  await expect(section).toContainText('has paid for a month already')
  await expect(section.getByRole('button')).toHaveCount(0)
})

test('each reason it waits for says what to do, and can be looked at again', async ({ page, context, api }) => {
  const id = salonInTrial(api)
  await signedIn(context, api)
  for (const [blocked, words] of [
    ['PAYMENT_SCREEN_OPEN', 'Ask them not to pay, and try again in about an hour.'],
    ['PLAN_CHANGE_WAITING', 'The owner is changing the plan.'],
    ['GOOGLE_PLAY_ON', 'pays through Google Play'],
    ['GOOGLE_PLAY_PENDING', "a payment in Google Play that isn't finished. Look again tomorrow."],
  ] as const) {
    api.next.freeDays.set(id, { blocked })
    await page.goto(`/shops/${id}`)
    await expect(freeDays(page)).toContainText(words)
    await expect(freeDays(page).getByRole('button', { name: 'Give 30 more free days' })).toHaveCount(0)
  }
  api.next.freeDays.set(id, {})
  await freeDays(page).getByRole('button', { name: 'Look again' }).click()
  await expect(freeDays(page).getByRole('button', { name: 'Give 30 more free days' })).toBeVisible()
})

test('Razorpay silent, something changed, an AutoPay still stopping: nothing given, said so, never "not sure"', async ({ page, context, api }) => {
  const id = salonInTrial(api)
  api.next.freeDays.set(id, { razorpay: { silent: true } })
  await signedIn(context, api)
  await page.goto(`/shops/${id}`)
  await openQuestion(page)
  const sheet = page.getByRole('dialog')
  const yes = sheet.getByRole('button', { name: 'Yes, give 30 more free days' })
  api.slow.set('/free-days', 700)
  await yes.click()
  await expect(sheet.getByText('Asking Razorpay whether a payment is on its way.')).toBeVisible()
  await expect(sheet.getByRole('alert')).toHaveText("Razorpay doesn't answer. Nothing was given. Try again in a minute.")
  api.slow.clear()

  api.next.freeDays.set(id, { changesMeanwhile: true })
  await yes.click()
  await expect(sheet.getByRole('alert')).toContainText('Something changed at this salon while Razorpay was asked. Nothing was given.')

  api.next.freeDays.set(id, { razorpay: { stopping: true } })
  await yes.click()
  await expect(freeDays(page)).toContainText("Razorpay hasn't stopped the AutoPay yet. Try again in a few minutes.")
  api.next.freeDays.set(id, {})
  await openQuestion(page)
  await yes.click()
  await expect(freeDays(page)).toContainText('30 more free days given.')
  await expect(freeDays(page)).not.toContainText("hasn't stopped")
})

test('Razorpay doesn’t know the AutoPay: the steps, a tick, then exactly these ids', async ({ page, context, api }) => {
  const id = salonInTrial(api)
  api.next.freeDays.set(id, { razorpay: { unknown: ['sub_Test1', 'sub_Test2'] } })
  await signedIn(context, api)
  await page.goto(`/shops/${id}`)
  await openQuestion(page)
  const sheet = page.getByRole('dialog')
  await sheet.getByRole('button', { name: 'Yes, give 30 more free days' }).click()
  await expect(page.getByRole('dialog', { name: "Razorpay doesn't know this AutoPay" })).toBeVisible()
  await expect(sheet.getByRole('list', { name: "AutoPays Razorpay doesn't know" })).toContainText('sub_Test1')
  await expect(sheet.getByRole('list', { name: 'What to do' })).toContainText(`It is there: don't give the days. Open Claude and say: "AutoPay sub_Test1, sub_Test2 is in Razorpay`)
  await expect(sheet).toContainText(`Did this come up for another salon before? Stop, and don't tick: our Razorpay keys are probably wrong. Open Claude and say: "Razorpay doesn't know AutoPay sub_Test1, sub_Test2, check our Razorpay keys."`)
  await sheet.getByRole('button', { name: 'Give the days again' }).click()
  await expect(sheet).toContainText('Search in Razorpay first, then tick.')
  expect(gives(api)).toBe(1)
  await sheet.getByRole('checkbox', { name: /^I searched/ }).check()
  await sheet.getByRole('button', { name: 'Give the days again' }).click()
  await expect(freeDays(page)).toContainText('30 more free days given.')
  expect(sent(api)[1]).toEqual({ reason: 'Slow start', notAtRazorpay: ['sub_Test1', 'sub_Test2'] })
  await expect(page.getByText('Searched for in Razorpay and not there: sub_Test1, sub_Test2')).toBeVisible()
})

test('somebody came while the sheet was open: the second reason is asked for, nothing given meanwhile', async ({ page, context, api }) => {
  const id = salonInTrial(api)
  await signedIn(context, api)
  await page.goto(`/shops/${id}`)
  await openQuestion(page)
  const sheet = page.getByRole('dialog')
  api.next.freeDays.set(id, { newCustomers: 1, bookings: { made: 1, came: 1 } })
  await sheet.getByRole('button', { name: 'Yes, give 30 more free days' }).click()
  await expect(sheet).toContainText('Clozest has brought this salon new customers.')
  expect(api.next.freeDays.get(id)!.given).toBeUndefined()
  await sheet.getByLabel(/Why all the same/).fill('Only one person')
  await sheet.getByRole('button', { name: 'Continue' }).click()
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
  api.next.addTellMe(62, { status: 'RESOLVED', resolvedAt: '2026-12-02T05:00:00Z', words: '-' })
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
  await expect(rows.last()).toContainText('No salon yet')
  await expect(rows.last()).toContainText('answered')
  await expect(page.getByRole('button', { name: 'Show more requests' })).toHaveCount(0)

  await page.getByRole('button', { name: 'All', exact: true }).click()
  await page.getByRole('button', { name: 'Show more requests' }).click()
  await expect(rows).toHaveCount(62)
  await expect(rows.last()).toContainText('Told, or ended by itself')
  await expect(rows.last()).toContainText('What they wrote is erased.')
  await expect(rows.last().getByRole('link', { name: 'See the place on the map' })).toHaveCount(0)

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

test('one in the app’s own words needs no answer: "No salon yet", never "answered"', async ({ page, context, api }) => {
  api.next.addTellMe(1, { status: 'WAITING', answeredAt: null })
  await signedIn(context, api)
  await page.goto('/tickets/tell-me')
  const row = page.getByRole('list', { name: 'Requests, oldest first' })
  await expect(row).toContainText('No salon yet')
  await expect(row).toContainText('nothing to answer yet')
  await expect(row).not.toContainText(/answered/i)
})

test('its ticket: the button’s name, the map before the place is erased, Send & resolve; told: erased', async ({ page, context, api }) => {
  const t = api.addTicket({ subject: 'Please tell me when a salon opens near me.', message: 'Please tell me when a salon opens near me.\nLocation: 28.627, 77.372' })
  t.messages[0].about = 'salons/tell-me'
  await signedIn(context, api)
  await page.goto(`/tickets/${t.id}`)
  await expect(page.getByText('Opened from: Customer app → Tell me when one opens')).toBeVisible()
  await expect(page.getByText('salons/tell-me')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'See the place on the map' })).toHaveAttribute('href', /query=28\.627,77\.372$/)
  await expect(page.getByText(/"Send reply" leaves them on the list/)).toBeVisible()
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.getByRole('button', { name: 'Copy the first answer' }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("We'll write to you here when one opens.")
  t.status = 'RESOLVED'
  t.messages[0].body = 'Please tell me when a salon opens near me.'
  await page.reload()
  await expect(page.getByText(/The place is erased/)).toBeVisible()
  await expect(page.getByRole('link', { name: 'See the place on the map' })).toHaveCount(0)
})

test('"Asked near here" on a live salon: within 5 km, nearest first, over two pages, with the text; back to the salon', async ({ page, context, api }) => {
  const shop = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED', latitude: 17.5, longitude: 78.54 })
  for (let n = 1; n <= 50; n++) api.next.addTellMe(n)
  api.next.addTellMe(51, { requester: 'Near Two', words: 'Please tell me.\nLocation: 17.530, 78.540' })
  api.next.addTellMe(52, { requester: 'Near One', words: 'Please tell me.\nLocation: 17.501, 78.541', status: 'WAITING' })
  await signedIn(context, api)
  await page.goto(`/shops/${shop.id as string}`)
  const near = page.getByRole('region', { name: 'Asked near here (2)' })
  const rows = near.getByRole('list', { name: 'Asked near here, nearest first' }).getByRole('link')
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText('Near One')
  await expect(rows.nth(1)).toContainText('3.3 km · Near Two')
  await expect(near).toContainText(/"Good news: Shine Salon in .+ is now on Clozest\. Search its name in the app to see its times and book\."/)
  await rows.nth(0).click()
  await expect(page).toHaveURL(/\/tickets\/tell52$/)
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page).toHaveURL(new RegExp(`/shops/${shop.id as string}$`))
})

test('"Asked near here": nobody, and a list that can’t be read says so; a salon not live yet asks nothing', async ({ page, context, api }) => {
  const live = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED' })
  const waiting = api.addShop({ name: 'New Salon', type: 'SALON', status: 'PENDING_VISIT' })
  await signedIn(context, api)
  await page.goto(`/shops/${waiting.id as string}`)
  await expect(page.getByRole('region', { name: 'Subscription' })).toContainText('Not started')
  await expect(page.getByRole('region', { name: 'Asked near here' })).toHaveCount(0)
  await page.route('**/tickets/tell-me*', (route) => route.abort('internetdisconnected'))
  await page.goto(`/shops/${live.id as string}`)
  const near = page.getByRole('region', { name: 'Asked near here' })
  await expect(near).toContainText("Couldn't read who asked", { timeout: 20_000 })
  await page.unroute('**/tickets/tell-me*')
  await near.getByRole('button', { name: 'Try again' }).click()
  await expect(near).toContainText('Nobody within 5 km is waiting for a salon.')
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

// ---------- By hand, and Your day ----------

test('a payment for free days on By hand: its id to copy and the exact steps, at Google without revoke', async ({ page, context, api }) => {
  const shop = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED' })
  const item = (refId: string, where: string, hours: number) => ({
    kind: 'PAID_FOR_FREE_DAYS', refId, shopId: shop.id, shopName: 'Shine Salon', status: 'OPEN', since: new Date(Date.now() - hours * 3_600_000).toISOString(),
    detail: `₹999 paid on 11 Dec 2026 ${where}, free until 10 Jan 2027`, todo: "The salon paid for days we gave it free. Give the whole amount back: a Razorpay payment (pay_...) in Razorpay's dashboard, a Google order (GPA...) in Play Console › Order management, without revoke. Tell the owner. Then mark it done.", actions: ['DONE'],
  })
  api.byHandItems = [item('pay_Fr33', 'with Razorpay', 3), item('GPA.3344-1234', 'in Google Play', 2)]
  await signedIn(context, api)
  await page.goto('/payments/by-hand')
  const items = page.locator('#by-hand-list > li')
  await expect(items.nth(0)).toContainText('Paid for free days: give it back')
  await expect(items.nth(0)).toContainText('Payment: pay_Fr33')
  await expect(items.nth(0).getByRole('list', { name: 'How to give it back' })).toContainText("Open Razorpay's dashboard in live mode")
  await expect(items.nth(0)).toContainText('Refund the full amount (₹999).')
  await expect(items.nth(0)).not.toContainText('revoke')
  await expect(items.nth(1)).toContainText('Refund the full amount (₹999), WITHOUT revoke')
  await expect(items.nth(1)).toContainText('Google takes the next payment on')
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await items.nth(1).getByRole('button', { name: 'Copy the payment GPA.3344-1234' }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('GPA.3344-1234')
  await items.nth(1).getByRole('button', { name: /^Done/ }).click()
  await expect(page.getByRole('dialog')).toContainText('Is the full amount refunded? Done gives nothing back')
})

test('Your day: true times, the evening call, and straight to the trials that end soon', async ({ page, context, api }) => {
  await signedIn(context, api)
  await page.goto('/your-day')
  await expect(page.getByRole('heading', { name: 'Morning, 10:00, about 30 minutes, calls first' })).toBeVisible()
  await expect(page.getByText('Any for tomorrow morning? Call now, not at 8.', { exact: false })).toBeVisible()
  await expect(page.getByText('an hour before every visit that is still on the list', { exact: false })).toBeVisible()
  await page.getByRole('link', { name: 'Mondays also: trials that end soon' }).click()
  await expect(page.getByRole('heading', { name: 'Free trials ending in the next 7 days, no AutoPay yet' })).toBeInViewport()
})

test('Your day has the three jobs with what to say; the page anybody can open has none of it', async ({ page, context, api }) => {
  // Not signed in
  await page.goto('/procedure.html')
  await expect(page.getByRole('heading', { name: /^You can't sign in, and your phone says/ })).toBeVisible()
  await expect(page.locator('body')).not.toContainText(/free days|Razorpay|Railway|Firebase|Hello, this is|Nobody answers/)
  await support(context, api)
  await page.goto('/your-day')
  await page.getByRole('button', { name: 'A booking that reached no salon phone' }).click()
  await expect(page.getByRole('heading', { name: 'A booking that reached no salon phone' })).toBeFocused()
  await expect(page.getByRole('region', { name: 'A booking that reached no salon phone' })).toContainText('Please cancel it in the app now, while we talk')
  // A support person can't give free days
  await expect(page.getByText('30 more free days')).toHaveCount(0)
})

test('Your day for a super admin: free days, one test booking for a new salon, all three subjects of the loud sound', async ({ page, context, api }) => {
  await signedIn(context, api)
  await page.goto('/your-day')
  await expect(page.getByRole('region', { name: '30 more free days' })).toContainText('give it back the same working day')
  await expect(page.getByText(/"reached no phone", "don't reach salons" or "nude or faked"/)).toBeVisible()
  await expect(page.getByText(/ask the owner on the phone "Did it ring\?", and cancel/)).toBeVisible()
  await expect(page.getByText(/first 20 bookings/)).toHaveCount(0)
})
