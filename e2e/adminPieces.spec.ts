import type { Page } from '@playwright/test'
import { expect, signedIn, test } from './helpers'
import type { MockApi, MockTicket } from './mockApi'
import { at, support, TELUGU } from './salonSeeds'

/*
 * Piece 3b: a salon found by its code, its number and page texts, its number taken off, numbers to call by whose day is
 * soonest, and an email from an unproven address answered by hand.
 */

const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
const offline = async (page: Page, url: RegExp) => {
  await page.route(url, (route) => (route.request().method() === 'OPTIONS' ? route.fallback() : route.abort('internetdisconnected')))
  return () => page.unroute(url)
}
const takeOffs = (api: MockApi) => api.calls.filter((c) => c.path.endsWith('/take-off')).map((c) => c.body)

function salon(api: MockApi, over: Record<string, unknown> = {}) {
  return api.addShop({ name: TELUGU, type: 'SALON', status: 'APPROVED', ownerPhone: '9848012345', area: 'Yapral', city: 'Secunderabad', shopCode: 1042, ...over })
}

test('support finds a salon by its code and reads its number and what its page says (360 px)', async ({ page, context, api }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  const shop = salon(api)
  Object.assign(api.checks.page({ id: shop.id as string, name: TELUGU, shopCode: 1042, area: 'Yapral', city: 'Secunderabad', status: 'APPROVED', phone: '9848012345', services: [] }), {
    readyLine: 'ready2', newWords: { words: 'Call 98480 12345', state: 'REFUSED', reason: 'CONTACT' }, knownFor: ['Haircut', 'Bridal'], goodToKnow: ['AC', 'NO_STEPS'], womenStaff: 'ON', landmark: 'Next to the bank',
  })
  await signedIn(context, api, 'ADMIN')
  support(api)
  await page.goto('/salon-checks')
  const find = page.getByRole('button', { name: 'Find', exact: true })
  await expect(find).toBeDisabled()
  await page.getByLabel('Find a salon by its code').fill('99')
  await find.click()
  await expect(page.getByText('No salon with code 99.')).toBeVisible()
  await page.getByLabel('Find a salon by its code').fill('10-42 ')
  await page.getByLabel('Find a salon by its code').press('Enter')
  const found = page.getByRole('region', { name: 'Salon found' })
  await expect(found).toContainText('Code 1042')
  await expect(found).toContainText('Yapral, Secunderabad')
  await expect(found.getByRole('link', { name: 'Open the business' })).toHaveCount(0)
  expect(await fits(page)).toBe(true)
  await found.getByRole('link', { name: 'Number and page' }).click()

  const number = page.getByRole('region', { name: 'Number for customers' })
  await expect(number).toContainText('Customers see 9848012345')
  await expect(number).toContainText('The number the owner signs in with.')
  const says = page.getByRole('region', { name: 'What the page says' })
  for (const text of ['We tell you the price before we begin.', 'Refused: A phone number or an address', 'Haircut, Bridal', 'AC, No steps at the door', 'Next to the bank', 'Showing']) {
    await expect(says).toContainText(text)
  }
  expect(await fits(page)).toBe(true)
})

test('offline while finding or reading a salon: said, with a way to try again', async ({ page, context, api }) => {
  const shop = salon(api)
  await signedIn(context, api)
  await page.goto('/salon-checks')
  const mend = await offline(page, /salon-checks\/salons\?code=1042$/)
  await page.getByLabel('Find a salon by its code').fill('1042')
  await page.getByRole('button', { name: 'Find', exact: true }).click()
  await expect(page.getByText("You're offline or the server can't be reached", { exact: false })).toBeVisible()
  await mend()
  await page.getByRole('button', { name: 'Find', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Salon found' }).getByRole('link', { name: 'Open the business' })).toHaveAttribute('href', `/shops/${shop.id as string}`)
})

test('an owner asked: the number is taken off once, with the note, after a clear warning', async ({ page, context, api }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  const shop = salon(api)
  api.slow.set('/take-off', 500)
  await signedIn(context, api, 'ADMIN')
  support(api)
  await page.goto(`/salon-checks/salon/${shop.id as string}`)
  await page.getByRole('button', { name: 'The owner asked: take the number off' }).click()
  const sheet = page.getByRole('dialog', { name: 'Take this number off?' })
  await expect(sheet).toContainText(`New online bookings for ${TELUGU} stop at once.`)
  const yes = sheet.getByRole('button', { name: 'Yes, take it off' })
  await expect(yes).toBeDisabled()
  await sheet.getByLabel(/Where did the owner write/).fill('   ')
  await expect(yes).toBeDisabled()
  await sheet.getByLabel(/Where did the owner write/).fill(' Wrote to us, CLZ-1042 ')

  const mend = await offline(page, /\/take-off$/)
  await yes.click()
  await expect(sheet.getByRole('alert')).toContainText('may or may not have happened')
  await expect(sheet.getByLabel(/Where did the owner write/)).toHaveValue(' Wrote to us, CLZ-1042 ')
  await mend()
  await yes.dblclick()
  await expect(page.getByText('the number is off and the owner is told. New online bookings have stopped.')).toBeVisible()
  const number = page.getByRole('region', { name: 'Number for customers' })
  await expect(number).toContainText('Customers see no number.')
  await expect(number).toContainText('Our team took the number off: the owner asked.')
  await expect(number.getByRole('button')).toHaveCount(0)
  await expect(page.getByText('Number: Number taken off: the owner asked')).toBeVisible()
  expect(takeOffs(api)).toEqual([{ number: '9848012345', note: 'Wrote to us, CLZ-1042' }])
  expect(await fits(page)).toBe(true)
})

test('two admins: the number changed meanwhile, which is explained; the new one is shown and the note kept', async ({ page, context, api }) => {
  const shop = salon(api)
  await signedIn(context, api)
  await page.goto(`/salon-checks/salon/${shop.id as string}`)
  await page.getByRole('button', { name: 'The owner asked: take the number off' }).click()
  await page.getByLabel(/Where did the owner write/).fill('CLZ-7')
  const current = api.checks.pages.get(shop.id as string)! as { number: Record<string, unknown> }
  current.number = { ...current.number, shown: null, waiting: { number: '04023456789', landline: true } }
  await page.getByRole('button', { name: 'Yes, take it off' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText("Nothing was done now: the number isn't the one you saw any more.", { exact: false })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Number for customers' })).toContainText('Waiting: 04023456789')
  await page.getByRole('button', { name: 'The owner asked: take the number off' }).click()
  await expect(page.getByLabel(/Where did the owner write/)).toHaveValue('CLZ-7')
  await page.getByRole('button', { name: 'Yes, take it off' }).click()
  await expect(page.getByText('the number is off', { exact: false }).first()).toBeVisible()
  expect(takeOffs(api).at(-1)).toEqual({ number: '04023456789', note: 'CLZ-7' })
})

test('numbers to call: whose bookings stop soonest is first, with the day', async ({ page, context, api }) => {
  const add = (shopId: string, salonName: string, over: Record<string, unknown>) => api.checks.numbers.push({ shopId, salonName, shopCode: 1, number: '04027001234', since: at(5), ...over })
  add('c', 'No hurry', { since: at(90) })
  add('b', 'From the day', { bookings: 'STOP_ON_A_DAY', stopsOn: '2027-01-15', since: at(50) })
  add('a', 'Stopped now', { bookings: 'STOPPED', since: at(1) })
  await signedIn(context, api)
  await page.goto('/salon-checks/numbers')
  const items = page.getByRole('list', { name: 'Numbers to call' }).getByRole('listitem')
  await expect(items).toContainText(['Stopped now', 'From the day', 'No hurry'])
  await expect(items.nth(0)).toContainText('No online bookings until we call.')
  await expect(items.nth(1)).toContainText('Online bookings stop on 15 Jan 2027 unless we call first.')
  await expect(items.nth(2)).not.toContainText('Online bookings')
})

function email(api: MockApi, over: Partial<MockTicket> = {}) {
  return api.addTicket({
    source: 'EMAIL', subject: 'Charged twice', requester: 'ravi@example.com', requesterId: null, requesterEmail: 'ravi@example.com', assigneeId: 'u1',
    createdAt: new Date(Date.now() - 3 * 3_600_000).toISOString(), senderVerified: false, notAcknowledged: true,
    profile: [{ title: 'Business', lines: ['Owner of Shine Salon (code 1042, salon, Yapral, Secunderabad): approved'] }],
    ...over,
  })
}

test('an email from an unproven address: "Send this answer by hand" is on top, the text is copied, "I sent it" marks it once (360 px)', async ({ page, context, api }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  salon(api)
  const t = email(api)
  api.slow.set('/acknowledged', 500)
  await signedIn(context, api)
  await page.goto(`/tickets/${t.id}`)
  const byHand = page.getByRole('region', { name: 'Send this answer by hand' })
  await expect(byHand).toBeInViewport()
  await expect(byHand).toContainText('a complaint must be answered within 24 hours')
  await expect(byHand).toContainText('the ticket number only, not what they wrote')
  await expect(byHand).toContainText('ravi@example.com')
  await expect(byHand).toContainText("Not proven: this may be somebody else's address")
  await expect(byHand).toContainText('but only if their answer has the ticket number in it')
  await byHand.getByRole('button', { name: 'Copy the text' }).click()
  await expect(byHand.getByRole('button', { name: 'Copied' })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(`opened ticket ${t.number}`)
  expect(await fits(page)).toBe(true)

  const mend = await offline(page, /\/acknowledged$/)
  await byHand.getByRole('button', { name: 'I sent it' }).click()
  await expect(byHand.getByRole('alert')).toContainText('it may not be marked')
  await mend()
  await byHand.getByRole('button', { name: 'I sent it' }).dblclick()
  await expect(page.getByText('Marked acknowledged.')).toBeVisible()
  await expect(byHand).toHaveCount(0)
  expect(api.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/acknowledged'))).toHaveLength(1)

  // Nobody signed in to send an email: the business line is words only
  await expect(page.getByRole('link', { name: /Number and page of salon/ })).toHaveCount(0)
})

test('no "by hand" box when there is nothing to send: a proven address already got the copy', async ({ page, context, api }) => {
  const t = email(api, { senderVerified: true, notAcknowledged: false })
  await signedIn(context, api)
  await page.goto(`/tickets/${t.id}`)
  await expect(page.getByRole('heading', { name: 'Charged twice' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Send this answer by hand' })).toHaveCount(0)
})

test('a proven address our automatic answer did not reach: the box never says "Not proven"', async ({ page, context, api }) => {
  salon(api)
  const t = email(api, { senderVerified: true })
  await signedIn(context, api)
  await page.goto(`/tickets/${t.id}`)
  const byHand = page.getByRole('region', { name: 'Send this answer by hand' })
  await expect(byHand).toContainText("Our automatic answer didn't reach them.")
  await expect(byHand).not.toContainText('Not proven')
  await expect(byHand).not.toContainText("Their words aren't in it")
})
