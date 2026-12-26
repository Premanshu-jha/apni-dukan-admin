import type { Page } from '@playwright/test'
import { expect, signedIn, test } from './helpers'
import type { MockApi } from './mockApi'
import { at, photo, support, TELUGU, view, women } from './salonSeeds'

/* A photo somebody told us about by email, phone or chat, and what our team may take off a salon's page (backend D1). */

const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
const posts = (api: MockApi, end: string) => api.calls.filter((c) => c.method !== 'GET' && c.path.endsWith(end))
const unreported = { reports: [], dueBy: null, since: null }

test('a photo told of by email goes down in two taps from the salon\'s page, found by its name, and then waits for the decision (360 px)', async ({ page, context, api }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  const shop = api.addShop({ name: TELUGU, type: 'SALON', status: 'APPROVED' })
  photo(api, { ...unreported, shopId: shop.id })
  await signedIn(context, api)
  await page.goto('/salon-checks')
  await page.getByLabel('Find a salon by its code or name').fill('శ్రీ వెంకటేశ్వర')
  await page.getByRole('button', { name: 'Find', exact: true }).click()
  await page.getByRole('region', { name: 'Salons found' }).getByRole('link', { name: /శ్రీ/ }).click()
  const list = page.getByRole('list', { name: "This salon's work photos" })
  await expect(list).toContainText('On the page')
  expect(await fits(page)).toBe(true)

  await list.getByRole('button', { name: /^Somebody told us: take it down:/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Nudity or a faked picture' }).click()
  await expect(page.getByText(/the photo is off the page\. Now decide about it\./)).toBeVisible()
  await page.getByRole('button', { name: 'Decide now' }).click()
  await expect(page.locator('#item-p1')).toBeFocused()
  await expect(page.locator('#item-p1')).toBeInViewport()
  await expect(list).toContainText('Hidden')
  await expect(list).toContainText('By email')
  await expect(list).toContainText('1 h left')
  expect(posts(api, '/told').map((c) => c.body)).toEqual([{ reason: 'NUDITY_OR_FAKE', how: 'EMAIL' }])
  // Covered from now on; nobody is named, so no report can be called false
  await expect(list.getByRole('img', { name: 'Work photo' })).toHaveCount(0)
  await expect(list.getByRole('button', { name: /^The report was false/ })).toHaveCount(0)

  await list.getByRole('button', { name: /^Take it off:/ }).click()
  await page.getByRole('radio', { name: 'Not decent enough to show' }).check()
  await page.getByRole('dialog').getByRole('button', { name: 'Take it off' }).click()
  await expect(page.getByText(/the photo is taken off\. The owner is told\./)).toBeVisible()
  await expect(page.getByText(/Photo: Somebody told us/)).toContainText('By email: Nudity or a faked picture')
})

test('told by phone with a ticket number; "not their work" only notes it; one we saw ourselves is taken off at once with a reason', async ({ page, context, api }) => {
  women(api, { state: 'OFF' })
  photo(api, unreported)
  photo(api, { ...unreported, id: 'p2', serviceName: 'Beard trim' })
  await signedIn(context, api, 'ADMIN')
  support(api)
  await page.goto('/salon-checks/salon/shop-a')
  await page.getByRole('button', { name: /^Somebody told us: take it down:.*Haircut/ }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByRole('button', { name: 'Phone' }).click()
  await sheet.getByLabel(/Ticket number/).fill('CLZ-1042')
  await sheet.getByRole('button', { name: "This isn't the salon's work" }).click()
  await expect(page.getByText(/noted\. The photo stays on the page until you decide\./)).toBeVisible()
  expect(posts(api, '/told').map((c) => c.body)).toEqual([{ reason: 'NOT_THEIRS', how: 'PHONE', note: 'CLZ-1042' }])
  await expect(page.getByRole('list', { name: 'Reports' })).toContainText('CLZ-1042')

  await page.getByRole('button', { name: /^Take it off:.*Beard trim/ }).click()
  await page.getByRole('radio', { name: 'A poster or picture of a star' }).check()
  await sheet.getByRole('button', { name: 'Take it off' }).click()
  await expect(page.getByText(/the photo is taken off\./)).toBeVisible()
  expect(posts(api, '/decide').map((c) => c.body)).toEqual([{ decision: 'OFF', reason: 'FAMOUS_PERSON', version: 1 }])
})

test('two reports: whose was false must be ticked; one written down for somebody is not named', async ({ page, context, api }) => {
  photo(api, {
    reports: [
      { userId: 'u9', name: 'Ravi', reason: 'ME', at: at(3), hid: true, falseBefore: false, how: 'APP', note: null },
      { userId: 'u8', name: 'Asha', reason: 'OTHER', at: at(2), hid: false, falseBefore: false, how: 'APP', note: null },
      { userId: null, name: null, reason: 'OTHER', at: at(1), hid: false, falseBefore: false, how: 'CHAT', note: null },
    ],
  })
  await signedIn(context, api)
  await page.goto('/salon-checks')
  await expect(page.getByRole('button', { name: /^The report was false:/ })).toBeDisabled()
  await page.getByRole('button', { name: /^Show the photo:/ }).click()
  await page.getByRole('button', { name: /^The report was false:/ }).click()
  const sheet = page.getByRole('dialog')
  await expect(sheet.getByRole('checkbox')).toHaveCount(2)
  await expect(sheet.getByRole('button', { name: 'Yes, it was false' })).toBeDisabled()
  await sheet.getByRole('checkbox', { name: /Ravi/ }).check()
  await sheet.getByRole('button', { name: 'Yes, it was false' }).click()
  await expect(page.getByText('Nothing to decide')).toBeVisible()
  expect(posts(api, '/decide').map((c) => c.body)).toEqual([{ decision: 'FALSE_REPORT', falseReportsOf: ['u9'], version: 1 }])
})

test('a photo that may show somebody under 18 is covered with the warning beside "Show it"; one its owner removed is said to be gone when fine', async ({ page, context, api }) => {
  photo(api, { reports: [{ userId: 'u9', name: 'Ravi', reason: 'UNDER_18', at: at(3), hid: true, falseBefore: false, how: 'APP', note: null }], state: 'HIDDEN', removedByOwner: true })
  photo(api, { id: 'p2', shopId: 'shop-b', salonName: 'Royal Cuts', reports: [], check: 'CHILD_SEEN', state: 'CHECKING', dueBy: at(-60) })
  await signedIn(context, api)
  await page.goto('/salon-checks')
  await expect(page.getByText(/don't open it: lock it, and follow the written procedure/)).toHaveCount(2)
  await expect(page.getByText('The check says somebody in it is clearly a child. Look before it is shown.')).toBeVisible()
  await expect(page.getByText('The owner removed it. It is here until we decide.')).toBeVisible()
  await expect(page.getByRole('img', { name: 'Work photo' })).toHaveCount(0)
  await page.getByRole('button', { name: /^Show the photo: శ్రీ/ }).click()
  await expect(page.getByRole('img', { name: 'Work photo' })).toHaveCount(1)
  await page.getByRole('button', { name: /^Put it back: శ్రీ/ }).click()
  await expect(page.getByRole('dialog')).toContainText("doesn't come back")
  await page.getByRole('button', { name: "Yes, it's fine" }).click()
  await expect(page.getByText(/The owner had removed it, so it is gone\./)).toBeVisible()
})

test('photos of the salon itself, and the landmark, are taken off with a note; a landmark changed meanwhile is said and the note kept', async ({ page, context, api }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  const id = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED' }).id as string
  api.checks.shopPhotos.set(id, [{ id: 'f1', kind: 'FRONT', url: 'https://photos.test/work.png' }, { id: 'i1', kind: 'INSIDE', url: 'https://photos.test/work.png' }])
  await signedIn(context, api)
  await page.goto(`/salon-checks/salon/${id}`)
  await expect(page.getByRole('button', { name: 'Take it off: Outside' })).toBeVisible()
  await page.getByRole('button', { name: 'Take it off: Inside 1' }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByRole('radio', { name: "Shows somebody's face" }).check()
  await expect(sheet.getByRole('button', { name: 'Take it off' })).toBeDisabled()
  await sheet.getByLabel(/Who told us, or what we saw/).fill('Email, CLZ-1042')
  await sheet.getByRole('button', { name: 'Take it off' }).click()
  await expect(page.getByText(/The owner is asked for a new one, and the salon stays live\./)).toBeVisible()
  // Taken off, it stays listed without its picture, and can still be locked
  const own = page.getByRole('list', { name: 'Photos of the salon itself' })
  await expect(own).toContainText("Inside 1: customers don't see it")
  await expect(own).toContainText('Kept out of use until')
  await expect(page.getByRole('button', { name: 'Take it off: Inside 1' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Lock it: Inside 1' })).toBeVisible()
  expect(posts(api, '/shop-photos/i1/take-off').map((c) => c.body)).toEqual([{ reason: 'SHOWS_A_FACE', note: 'Email, CLZ-1042' }])
  expect(await fits(page)).toBe(true)

  api.checks.pages.get(id)!.landmark = 'Call 98480 12345'
  await page.reload()
  await page.getByRole('button', { name: 'Take the landmark off' }).click()
  await sheet.getByLabel(/^Why/).fill('A phone number')
  api.checks.pages.get(id)!.landmark = 'Near the temple'
  await sheet.getByRole('button', { name: 'Yes, take it off' }).click()
  await expect(page.getByText(/the landmark isn't the one you saw any more/)).toBeVisible()
  await expect(page.getByRole('region', { name: 'What the page says' })).toContainText('Near the temple')
  await page.getByRole('button', { name: 'Take the landmark off' }).click()
  await expect(sheet.getByLabel(/^Why/)).toHaveValue('A phone number')
  await sheet.getByRole('button', { name: 'Yes, take it off' }).click()
  await expect(page.getByText(/the landmark is off and the owner is told/)).toBeVisible()
  expect(posts(api, '/landmark/take-off').map((c) => c.body)).toEqual([{ landmark: 'Call 98480 12345', note: 'A phone number' }, { landmark: 'Near the temple', note: 'A phone number' }])
})

test('finding by name: too short is said, no match points to the other lists, offline can be tried again; a support person has the code only', async ({ page, context, api }) => {
  api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED' })
  await signedIn(context, api)
  await page.goto('/salon-checks')
  const field = page.getByLabel('Find a salon by its code or name')
  const find = page.getByRole('button', { name: 'Find', exact: true })
  await field.fill('Sh')
  await expect(page.getByText('Type at least 3 letters of the name.')).toBeVisible()
  await expect(find).toBeDisabled()
  await field.fill('Nobody here')
  await find.click()
  const found = page.getByRole('region', { name: 'Salons found' })
  await expect(found).toContainText('No live salon matches "Nobody here".')
  await expect(found.getByRole('link', { name: 'Suspended' })).toHaveAttribute('href', '/shops?type=SALON&group=SUSPENDED&q=Nobody+here')
  api.offline = true
  await field.fill('Shine')
  await find.click()
  await expect(page.getByText(/You're offline/).first()).toBeVisible({ timeout: 15_000 })
  api.offline = false
  await page.getByRole('button', { name: 'Try again' }).first().click()
  await expect(found.getByRole('link', { name: /Shine Salon/ })).toBeVisible()
})

test('a support person finds a salon by its code only', async ({ page, context, api }) => {
  await signedIn(context, api, 'ADMIN')
  support(api)
  await page.goto('/salon-checks')
  await page.getByLabel('Find a salon by its code').fill('Shine 10')
  await expect(page.getByLabel('Find a salon by its code')).toHaveValue('10')
  expect(api.calls.filter((c) => c.path.startsWith('/api/v1/admin/shops'))).toHaveLength(0)
})

test('lists say by when: our one day for words, women staff, landlines and price groups; a number that may be a mobile; a "from" price', async ({ page, context, api }) => {
  api.checks.words.push({ id: 'w1', shopId: 'shop-a', salonName: 'Shine Salon', shopCode: 1042, words: 'Since 2009', why: 'NO_ANSWER', since: at(26) })
  api.checks.women.push({ shopId: 'shop-a', salonName: 'Shine Salon', category: 'UNISEX_SALON', state: 'HIDDEN', women: [], complaint: 'x', hiddenAt: at(5.5), reply: null, repliedAt: null, decisions: [] })
  api.checks.numbers.push({ shopId: 'shop-a', salonName: 'Shine Salon', shopCode: 1042, number: '09848012345', since: at(23.5) })
  api.checks.notes.push({ id: 'n1', shopId: 'shop-a', salonName: 'Shine Salon', words: 'Not costly.', at: at(30), priceGroup: view({ fromPrices: [{ serviceId: 's2', serviceName: 'Facial', pricePaise: 90_000 }] }) })
  await signedIn(context, api)
  await page.goto('/salon-checks/words')
  await expect(page.getByText('Overdue by 2 h')).toBeVisible()
  await page.getByRole('tab', { name: /^Women staff/ }).click()
  await expect(page.getByText('18 h left')).toBeVisible()
  await page.getByRole('tab', { name: /^Numbers/ }).click()
  await expect(page.getByText('Under an hour left')).toBeVisible()
  await expect(page.getByText('This could be a mobile: ask first who has it.')).toBeVisible()
  await page.getByRole('tab', { name: /^Price group/ }).click()
  await expect(page.getByText('Overdue by 6 h')).toBeVisible()
  await expect(page.getByText(/Doesn't count, because the price says "from": Facial/)).toBeVisible()
})
