import type { Page } from '@playwright/test'
import { expect, signedIn, test } from './helpers'
import { type MockApi, PHOTOS } from './mockApi'
import { at, photo, women } from './salonSeeds'

/* The second round (backend): what a photo's version, "locked", "kept" and "the salon doesn't know" change, and locking. */

const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
const posts = (api: MockApi, end: string) => api.calls.filter((c) => c.method !== 'GET' && c.path.endsWith(end))
const under18 = { userId: 'u9', name: 'Ravi', reason: 'UNDER_18', at: at(3), hid: true, falseBefore: false, how: 'APP', note: null }

test('under 18, taken off with "Not yet": the salon hears nothing until "Tell them", and the photo is kept with no link', async ({ page, context, api }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  photo(api, { reports: [under18], state: 'HIDDEN', ownerTold: false })
  await signedIn(context, api)
  await page.goto('/salon-checks')
  await expect(page.getByText("The salon doesn't know yet.")).toHaveCount(0)
  await page.getByRole('button', { name: /^Take it off:/ }).click()
  const sheet = page.getByRole('dialog')
  await expect(sheet.getByRole('radio', { name: 'Tell the salon now' })).toBeChecked()
  await sheet.getByRole('radio', { name: 'Somebody in it is under 18' }).check()
  await sheet.getByRole('radio', { name: 'Not yet' }).check()
  expect(await fits(page)).toBe(true)
  await sheet.getByRole('button', { name: 'Take it off' }).click()
  await expect(page.getByText(/The salon doesn't know yet: tell them from the photo/)).toBeVisible()
  expect(posts(api, '/decide').map((c) => c.body)).toEqual([{ decision: 'OFF', reason: 'UNDER_18', version: 1, tellOwner: false }])

  await page.getByRole('button', { name: 'Taken off, last 30 days' }).click()
  await expect(page.getByText(/Off the page\. Kept out of use until \d{1,2} \w+ \d{4}\./)).toBeVisible()
  await expect(page.getByRole('button', { name: /^Show the photo:/ })).toHaveCount(0)
  // It can be put back without being seen, and locked
  await expect(page.getByRole('button', { name: /^Put it back:/ })).toBeEnabled()
  await expect(page.getByRole('button', { name: /^Lock it:/ })).toBeVisible()
  await page.getByRole('button', { name: /^Tell them:/ }).click()
  await expect(sheet).toContainText('tell the salon nothing until the police agree')
  await sheet.getByRole('button', { name: 'Yes, tell them' }).dblclick()
  await expect(page.getByText(/the owner is told\./)).toBeVisible()
  await expect(page.getByText("The salon doesn't know yet.")).toHaveCount(0)
  expect(posts(api, '/tell-owner')).toHaveLength(1)
})

test('a colleague decided while "Take it off" was open: it stays as they left it', async ({ page, context, api }) => {
  const p = photo(api)
  await signedIn(context, api)
  await page.goto('/salon-checks')
  await page.getByRole('button', { name: /^Take it off:/ }).click()
  await page.getByRole('radio', { name: 'Too dark' }).check()
  Object.assign(p, { version: 2 })
  await page.getByRole('dialog').getByRole('button', { name: 'Take it off' }).click()
  await expect(page.getByText(/Someone else decided this/)).toBeVisible()
  expect(p.state).toBe('ON')
})

test('a locked photo says so, with no picture and nothing to decide', async ({ page, context, api }) => {
  women(api, { state: 'OFF' })
  photo(api, { locked: true, url: null, state: 'REFUSED', reports: [], dueBy: null })
  await signedIn(context, api)
  await page.goto('/salon-checks/salon/shop-a')
  const list = page.getByRole('list', { name: "This salon's work photos" })
  await expect(list).toContainText('Locked: nobody can open it.')
  await expect(list.getByRole('img')).toHaveCount(0)
  await expect(list.getByRole('button')).toHaveCount(0)
})

test('an outside photo is locked with a note: off at once, listed as locked; a failed try keeps the note', async ({ page, context, api }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  const id = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED' }).id as string
  api.checks.shopPhotos.set(id, [{ id: 'f1', kind: 'FRONT', url: `${PHOTOS}/outside.png` }])
  await signedIn(context, api)
  await page.goto(`/salon-checks/salon/${id}`)
  await page.getByRole('button', { name: 'Lock it: Outside' }).click()
  const sheet = page.getByRole('dialog')
  await expect(sheet).toContainText('The salon gets no message')
  await expect(sheet.getByRole('link', { name: 'Serious photos: what to do' })).toBeVisible()
  await expect(sheet.getByRole('button', { name: 'Yes, lock it' })).toBeDisabled()
  await sheet.getByLabel(/Who told us, or what we saw/).fill('CLZ-1042')
  // No connection for this call
  await context.route('**/shop-photos/f1/lock', (route) => route.abort())
  await sheet.getByRole('button', { name: 'Yes, lock it' }).click()
  await expect(sheet).toContainText("You're offline")
  await expect(sheet.getByLabel(/Who told us/)).toHaveValue('CLZ-1042')
  await context.unroute('**/shop-photos/f1/lock')
  await sheet.getByRole('button', { name: 'Yes, lock it' }).click()
  await expect(page.getByText(/the photo is locked away\./)).toBeVisible()
  const own = page.getByRole('list', { name: 'Photos of the salon itself' })
  await expect(own).toContainText('Locked: nobody can open it.')
  await expect(own.getByRole('button')).toHaveCount(0)
  expect(posts(api, '/shop-photos/f1/lock').map((c) => c.body)).toEqual([{ note: 'CLZ-1042' }])
  expect(await fits(page)).toBe(true)
})

test('a picture sent in a chat is locked without being opened', async ({ page, context, api }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await signedIn(context, api)
  const t = api.addTicket({})
  t.messages[0].files = [{ id: 'c1', contentType: 'image/jpeg', sizeBytes: 1000, name: 'sent.jpg', url: `${PHOTOS}/ticket-media/c1.png`, removed: false }]
  const paths: string[] = []
  page.on('request', (r) => void (r.url().startsWith(PHOTOS) && paths.push(r.url())))
  await page.goto(`/tickets/${t.id}`)
  await page.getByRole('button', { name: 'Lock it: sent.jpg' }).click()
  const sheet = page.getByRole('dialog')
  await expect(sheet).toContainText("The email itself stays in Gmail. Don't open it.")
  await expect(sheet.getByRole('link', { name: 'Serious photos: what to do' })).toBeVisible()
  await sheet.getByRole('button', { name: 'Yes, lock it' }).dblclick()
  await expect(page.getByText('📎 sent.jpg: Locked: nobody can open it.')).toBeVisible()
  await expect(page.getByRole('button', { name: /sent\.jpg/ })).toHaveCount(0)
  expect(posts(api, '/files/c1/lock')).toHaveLength(1)
  expect(paths).toEqual([])
  expect(await fits(page)).toBe(true)
})

test('the Locked list names each kind; unlocking a kept one says it does not come back', async ({ page, context, api }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  const base = { shopId: null, salonName: null, shopCode: 0, why: 'TEAM', lockedAt: at(2), storageKey: 'k/1', keptUntil: '2027-06-24T00:00:00Z' }
  api.cardChecks!.locked = [{ ...base, pictureId: 'a', kind: 'CHAT', ticketNumber: 1042 }, { ...base, pictureId: 'b', kind: 'WORK', shopId: 'shop-a', salonName: 'Shine Salon', shopCode: 1042, keptUntil: null }]
  await signedIn(context, api)
  await page.goto('/salon-cards/checks')
  const locked = page.getByRole('region', { name: 'Locked pictures' })
  await expect(locked).toContainText('Ticket CLZ-1042')
  await expect(locked).toContainText('A picture or file from a chat or email')
  await expect(locked).toContainText('A work photo')
  expect(await fits(page)).toBe(true)
  await locked.getByRole('button', { name: 'Unlock: Ticket CLZ-1042' }).click()
  await expect(page.getByRole('dialog')).toContainText("It doesn't come back: it stays out of use until 24 June 2027")
})
