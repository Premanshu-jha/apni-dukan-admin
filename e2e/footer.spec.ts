import type { Page } from '@playwright/test'
import { expect, signedIn, test } from './helpers'

/**
 * A screen's pinned footer (Page's footer) sits above the bottom tab bar, never under it: on a phone before scrolling
 * and on a laptop. Each button must be wholly above the bar and be what a tap at its middle reaches.
 */

async function onTop(page: Page, name: string) {
  const button = page.getByRole('button', { name, exact: true })
  await expect(button).toBeVisible()
  const b = (await button.boundingBox())!
  const bar = (await page.getByRole('navigation', { name: 'Main' }).boundingBox())!
  expect(b.y, `${name} starts on screen`).toBeGreaterThanOrEqual(0)
  expect(b.y + b.height, `${name} ends above the tab bar`).toBeLessThanOrEqual(bar.y)
  const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('button')?.textContent?.trim(), {
    x: b.x + b.width / 2,
    y: b.y + b.height / 2,
  })
  expect(hit, `a tap on ${name} reaches it`).toBe(name)
}

const SIZES = [
  { width: 360, height: 640 },
  { width: 390, height: 640 },
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]

for (const size of SIZES) {
  test.describe(`${size.width}x${size.height}`, () => {
    test.use({ viewport: size })

    test('New ticket by hand: Create ticket', async ({ page, context, api }) => {
      await signedIn(context, api, 'ADMIN')
      api.user = { ...api.user, designation: 'SUPPORT', name: 'Neha Support' }
      api.team = api.team.map((m) => (m.userId === api.user.id ? { ...m, designation: 'SUPPORT', pincodes: [], name: 'Neha Support' } : m))
      await page.goto('/tickets/new-from-email')
      await expect(page.getByRole('heading', { name: 'New ticket by hand' })).toBeVisible()
      for (const name of ['Cancel', 'Create ticket']) await onTop(page, name)
    })

    test('a ticket: Send reply and Send & resolve', async ({ page, context, api }) => {
      await signedIn(context, api)
      const t = api.addTicket({ subject: 'Offer not applied to my booking SB12' })
      await page.goto(`/tickets/${t.id}`)
      await expect(page.getByRole('heading', { name: t.number })).toBeVisible()
      for (const name of ['Send reply', 'Send & resolve']) await onTop(page, name)
    })

    test('a business: Approve and Add note', async ({ page, context, api }) => {
      const shop = api.addShop({ name: 'Shine Unisex Salon', type: 'SALON' })
      await signedIn(context, api)
      await page.goto(`/shops/${shop.id as string}`)
      await expect(page.getByRole('heading', { name: /Shine Unisex Salon/ })).toBeVisible()
      for (const name of ['Approve', 'Add note']) await onTop(page, name)
    })
  })
}
