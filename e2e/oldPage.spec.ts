import type { Page } from '@playwright/test'
import { expect, signedIn, test } from './helpers'
import { PHOTOS } from './mockApi'
import { photo } from './salonSeeds'

/* A picture's link works 10 to 15 minutes: a page older than 10 minutes is read again before a picture opens (backend, second round). */

const NOT_READ = "Couldn't read the page again, so the picture wasn't opened. Check your internet and tap again."
const LIST = '**/admin/salon-checks/photos'
/** Ten minutes and more pass with no read getting through, as on a phone left in a pocket without a signal. */
const leftFor = async (page: Page, list: string) => {
  await page.context().route(list, (route) => route.abort())
  await page.clock.fastForward('11:00')
}
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Work photo' })
const thumb = (page: Page) => page.getByRole('button', { name: 'Work photo, tap to enlarge' })

test('a work photo on an old page: not opened while the page can’t be read; then read again, and the new link opens', async ({ page, context, api }) => {
  await page.clock.install()
  const p = photo(api, { reports: [], check: 'UNSURE', url: `${PHOTOS}/work.png?sig=1` })
  await signedIn(context, api)
  await page.goto('/salon-checks')
  await expect(thumb(page)).toBeVisible()
  await leftFor(page, LIST)
  await thumb(page).click()
  await expect(page.getByRole('alert').filter({ hasText: NOT_READ })).toBeVisible()
  await expect(dialog(page)).toHaveCount(0)

  await context.unroute(LIST)
  p.url = `${PHOTOS}/work.png?sig=2`
  await thumb(page).click()
  await expect(dialog(page).getByRole('img')).toHaveAttribute('src', `${PHOTOS}/work.png?sig=2`)
})

test('a page read just now opens a picture without another read', async ({ page, context, api }) => {
  await page.clock.install()
  photo(api, { reports: [], check: 'UNSURE' })
  await signedIn(context, api)
  await page.goto('/salon-checks')
  await expect(thumb(page)).toBeVisible()
  await context.route(LIST, (route) => route.abort())
  await page.clock.fastForward('09:00')
  await thumb(page).click()
  await expect(dialog(page)).toBeVisible()
})

test('a shown photo left open for long goes back behind "Show it", which asks for a new link', async ({ page, context, api }) => {
  await page.clock.install()
  photo(api)
  await signedIn(context, api)
  await page.goto('/salon-checks')
  await page.getByRole('button', { name: /^Show the photo:/ }).click()
  await expect(thumb(page)).toBeVisible()
  await page.clock.fastForward('11:00')
  await thumb(page).click()
  await expect(dialog(page)).toHaveCount(0)
  await page.getByRole('button', { name: /^Show the photo:/ }).click()
  await expect(thumb(page)).toBeVisible()
  expect(api.calls.filter((c) => c.path.endsWith('/show'))).toHaveLength(2)
})

test('a picture in a ticket, shown or covered, waits for the ticket to be read again', async ({ page, context, api }) => {
  await page.clock.install()
  const t = api.addTicket({})
  const file = (id: string) => ({ id, contentType: 'image/png', sizeBytes: 100, name: `${id}.png`, url: `${PHOTOS}/ticket-media/${id}.png`, removed: false })
  t.messages[0].files = [file('theirs')]
  t.messages.push({ seq: 2, direction: 'OUT', author: 'Support', body: 'Sent', attachments: 0, senderVerified: true, at: new Date().toISOString(), files: [file('ours')] })
  await signedIn(context, api)
  await page.goto(`/tickets/${t.id}`)
  const ours = page.getByRole('button', { name: 'Open the photo ours.png in full' })
  const covered = page.getByRole('button', { name: 'Show theirs.png' })
  await expect(ours).toBeVisible()
  await expect(covered).toBeVisible()
  const ticket = `**/admin/tickets/${t.id}`
  await leftFor(page, ticket)
  await ours.click()
  await expect(page.getByRole('alert').filter({ hasText: NOT_READ })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await covered.click()
  await expect(page.getByText(NOT_READ)).toHaveCount(2)
  await expect(page.getByRole('img', { name: 'theirs.png' })).toHaveCount(0)

  await context.unroute(ticket)
  await covered.click()
  await expect(page.getByRole('img', { name: 'theirs.png' })).toBeVisible()
  await ours.click()
  await expect(page.getByRole('dialog', { name: 'ours.png' })).toBeVisible()
})
