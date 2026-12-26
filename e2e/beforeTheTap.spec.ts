import { expect, signedIn, test } from './helpers'
import { PHOTOS } from './mockApi'
import { at, photo } from './salonSeeds'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

async function watch(context: import('@playwright/test').BrowserContext) {
  const asked: string[] = []
  await context.route(`${PHOTOS}/**`, (r) => {
    asked.push(r.request().url())
    // A video gets the fake's real one: a picture's bytes in its place fail to play, and the <video> goes the moment they arrive
    return new URL(r.request().url()).pathname.endsWith('.mp4') ? r.fallback() : r.fulfill({ status: 200, contentType: 'image/png', body: PNG })
  })
  return asked
}

/** The page goes out of sight, as when the phone is locked or another app is opened. */
const hide = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
  })

test("a salon's page asks for no photo before the tap, also with nothing reported; a closed or hidden one is covered again", async ({ page, context, api }) => {
  await signedIn(context, api)
  const asked = await watch(context)
  const id = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED' }).id as string
  photo(api, { shopId: id, salonName: 'Shine Salon', url: `${PHOTOS}/work.png`, reports: [], dueBy: null, since: null })
  api.checks.shopPhotos.set(id, [{ id: 'f1', kind: 'FRONT', url: `${PHOTOS}/front.png` }])
  await page.goto(`/salon-checks/salon/${id}`)
  await expect(page.getByRole('button', { name: "Show this salon's photos" })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Show the photo:/ })).toBeVisible()
  await expect(page.locator(`img[src^="${PHOTOS}"]`)).toHaveCount(0)
  expect(asked).toEqual([])

  await page.getByRole('button', { name: /^Show the photo:/ }).click()
  await page.getByRole('button', { name: 'Work photo, tap to enlarge' }).click()
  await page.getByRole('dialog', { name: 'Work photo' }).getByRole('button', { name: 'Close' }).click()
  await expect(page.locator(`img[src^="${PHOTOS}"]`)).toHaveCount(0)

  await page.getByRole('button', { name: "Show this salon's photos" }).click()
  await expect(page.locator(`img[src^="${PHOTOS}"]`)).toHaveCount(2)
  await page.getByRole('button', { name: 'Outside, as customers see it, tap to enlarge' }).click()
  await hide(page)
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test("after one is locked, the owner's other photos stay covered", async ({ page, context, api }) => {
  await signedIn(context, api)
  const asked = await watch(context)
  const id = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED' }).id as string
  const report = { userId: null, name: null, reason: 'UNDER_18', at: at(1), hid: true, falseBefore: false, how: 'EMAIL' as const, note: 'CLZ-1042' }
  photo(api, { id: 'bad', shopId: id, salonName: 'Shine Salon', url: `${PHOTOS}/bad.png`, reports: [report], state: 'HIDDEN' })
  photo(api, { id: 'other', shopId: id, salonName: 'Shine Salon', url: `${PHOTOS}/other.png`, reports: [], dueBy: null, since: null })
  await page.goto(`/salon-checks/salon/${id}`)
  await page.getByRole('button', { name: /^Lock it:/ }).first().click()
  await page.getByRole('button', { name: 'Yes, lock it' }).click()
  await expect(page.getByText('Locked: nobody can open it.').first()).toBeVisible()
  await expect(page.getByRole('button', { name: /^Show the photo:/ })).toBeVisible()
  await expect(page.locator(`img[src^="${PHOTOS}"]`)).toHaveCount(0)
  expect(asked).toEqual([])
})

test("a picture kept as a note is covered; a picture opens inside the page, and goes when closed", async ({ page, context, api }) => {
  await signedIn(context, api)
  const asked = await watch(context)
  const t = api.addTicket({})
  const file = { id: 'c1', contentType: 'image/png', sizeBytes: 100, name: 'sent.png', url: `${PHOTOS}/ticket-media/c1.png`, removed: false }
  t.messages.push({ seq: 2, direction: 'NOTE', author: 'Support', body: 'From another address', attachments: 0, senderVerified: true, at: at(1), files: [file] })
  await page.goto(`/tickets/${t.id}`)
  await expect(page.getByRole('button', { name: 'Show sent.png' })).toBeVisible()
  expect(asked).toEqual([])
  await page.getByRole('button', { name: 'Show sent.png' }).click()
  await page.getByRole('button', { name: 'Open the photo sent.png in full' }).click()
  await expect(page.getByRole('dialog', { name: 'sent.png' })).toBeVisible()
  expect(context.pages()).toHaveLength(1)
  await expect(page.locator(`a[href^="${PHOTOS}"]`)).toHaveCount(0)
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
  await expect(page.locator(`img[src^="${PHOTOS}"]`)).toHaveCount(0)
  await page.getByRole('button', { name: 'Show sent.png' }).click()
  await hide(page)
  await expect(page.locator(`img[src^="${PHOTOS}"]`)).toHaveCount(0)
})

test("a salon video isn't asked for before the tap while a photo is reported", async ({ page, context, api }) => {
  await signedIn(context, api)
  const asked = await watch(context)
  const shop = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED', videoUrl: `${PHOTOS}/clip.mp4` })
  const report = { userId: null, name: null, reason: 'UNDER_18', at: at(1), hid: true, falseBefore: false }
  photo(api, { shopId: shop.id as string, salonName: 'Shine Salon', url: `${PHOTOS}/work.png`, reports: [report], state: 'HIDDEN' })
  await page.goto(`/shops/${shop.id}`)
  await expect(page.getByRole('button', { name: 'Show the salon video' })).toBeVisible()
  await expect(page.locator('video')).toHaveCount(0)
  expect(asked.filter((u) => new URL(u).pathname.endsWith('.mp4'))).toEqual([])
  await page.getByRole('button', { name: 'Show the salon video' }).click()
  await expect(page.locator('video')).toHaveCount(1)
})

test("with nothing reported, a salon's video is not asked for before Play", async ({ page, context, api }) => {
  await signedIn(context, api)
  const asked = await watch(context)
  const shop = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED' })
  await page.goto(`/shops/${shop.id}`)
  const video = page.getByRole('region', { name: 'Salon video' }).locator('video')
  await expect(video).toBeVisible()
  // Long enough for a player that loads by itself to have asked
  await page.waitForTimeout(1000)
  expect(asked.filter((u) => new URL(u).pathname.endsWith('.mp4'))).toEqual([])
  await video.evaluate((v: HTMLVideoElement) => ((v.muted = true), v.play()))
  await expect.poll(() => asked.filter((u) => new URL(u).pathname.endsWith('.mp4')).length).toBeGreaterThan(0)
})

test("a link to a salon comes only from the server's own field, never from a name; a helper can't have the number taken off", async ({ page, context, api }) => {
  await signedIn(context, api)
  const id = api.addShop({ name: 'Glow', type: 'SALON', status: 'APPROVED' }).id as string
  const trick = 'Owner of Glow (code 1042, salon, Yapral): approved'
  const faked = api.addTicket({ requester: trick, profile: [{ title: 'Business', lines: [trick] }] })
  await page.goto(`/tickets/${faked.id}`)
  await expect(page.getByText(trick).first()).toBeVisible()
  await expect(page.getByRole('link', { name: /Number and page of salon/ })).toHaveCount(0)

  const helper = api.addTicket({ requesterShop: { role: 'HELPER', shopId: id, shopCode: 1042, salonName: 'Glow', shopType: 'SALON' } })
  await page.goto(`/tickets/${helper.id}`)
  await expect(page.getByTestId('wrote-from')).toContainText("Not the owner: their word isn't enough")
  await page.getByRole('link', { name: 'Number and page of salon 1042' }).click()
  await expect(page.getByText(`${helper.number} is from a helper, not the owner: the number stays.`)).toBeVisible()
  await expect(page.getByRole('button', { name: 'The owner asked: take the number off' })).toHaveCount(0)
})
