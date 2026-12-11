import type { Page } from '@playwright/test'
import { expect, signedIn, test } from './helpers'

/** The new Clozest look: the top bar on the tab screens only, the tagline on sign-in, one orange button per screen. */

/** Visible elements filled with the main button's orange (--color-action #f58a07). */
async function orangeFills(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('body *'))
      .filter((el) => {
        const r = el.getBoundingClientRect()
        return r.width > 1 && r.height > 1 && getComputedStyle(el).backgroundColor === 'rgb(245, 138, 7)'
      })
      .map((el) => (el.textContent ?? '').trim()),
  )
}

async function noSidewaysScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
}

test('sign-in: the logo, ADMIN and the tagline "Near You. For You."; the main button is orange once a number is typed', async ({ page }) => {
  await page.goto('/signin')
  await expect(page.getByText('Clozest Admin')).toBeAttached()
  await expect(page.locator('img[src="/brand/logo-on-dark.svg"]')).toBeVisible()
  await expect(page.getByText('Near You. For You.')).toBeVisible()
  // Disabled until a number is typed: grey (raised, muted text) at full strength, not orange and not faded
  expect(await orangeFills(page)).toEqual([])
  const send = page.getByRole('button', { name: 'Send code' })
  await expect(send).toBeDisabled()
  expect(await send.evaluate((el) => { const cs = getComputedStyle(el); return [cs.backgroundColor, cs.color, cs.opacity] })).toEqual([
    'rgb(21, 48, 95)',
    'rgb(169, 185, 218)',
    '1',
  ])
  await page.getByLabel('Mobile number').fill('9848012345')
  // Polled: the button's colour fades in (transition)
  await expect.poll(() => orangeFills(page)).toEqual(['Send code'])
})

test('the top bar is on every tab screen and on no inner screen; the logo opens the first tab', async ({ page, context, api }) => {
  const shop = api.addShop({ name: 'Shine Unisex Salon', type: 'SALON' })
  await signedIn(context, api)
  const bar = page.getByRole('banner').filter({ has: page.locator('img[src="/brand/logo-on-dark.svg"]') })
  for (const [path, heading] of [['/', 'Businesses'], ['/tickets', 'Support tickets'], ['/support', 'Customer strikes'], ['/team', 'Team'], ['/more', 'More']]) {
    await page.goto(path)
    await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible()
    await expect(bar).toBeVisible()
  }
  await bar.getByRole('link', { name: 'Clozest Admin' }).click()
  await expect(page).toHaveURL(/\/$/)
  // The initial (hidden from screen readers, so found by where it goes) opens More
  await bar.locator('a[href="/more"]').click()
  await expect(page.getByRole('heading', { name: 'More', level: 1 })).toBeVisible()
  // Inner screens keep their own bar with Back, and no logo bar
  await page.goto(`/shops/${shop.id as string}`)
  await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeVisible()
  await expect(bar).toHaveCount(0)
})

test('a field agent: the logo goes to Businesses (their first tab), the initial to More', async ({ page, context, api }) => {
  await signedIn(context, api, 'ADMIN')
  await page.goto('/leads')
  await expect(page.getByRole('heading', { name: 'Leads', level: 1 })).toBeVisible()
  await page.getByRole('banner').getByRole('link', { name: 'Clozest Admin' }).click()
  await expect(page.getByRole('heading', { name: 'Businesses', level: 1 })).toBeVisible()
  // The initial: hidden from screen readers (the More tab gives them the same link), so found by where it goes
  await page.getByRole('banner').locator('a[href="/more"]').click()
  await expect(page.getByRole('heading', { name: 'More', level: 1 })).toBeVisible()
})

test('a support person: the logo goes to Tickets (their first tab), the initial to More', async ({ page, context, api }) => {
  await signedIn(context, api, 'ADMIN')
  api.user = { ...api.user, designation: 'SUPPORT', name: 'Neha Support' }
  api.team = api.team.map((m) => (m.userId === api.user.id ? { ...m, designation: 'SUPPORT', pincodes: [], name: 'Neha Support' } : m))
  await page.goto('/more')
  await expect(page.getByRole('heading', { name: 'More', level: 1 })).toBeVisible()
  const bar = page.getByRole('banner')
  await expect(bar.locator('a[href="/more"]')).toHaveText('N')
  await bar.getByRole('link', { name: 'Clozest Admin' }).click()
  await expect(page).toHaveURL(/\/tickets$/)
  await expect(page.getByRole('heading', { name: 'My tickets', level: 1 })).toBeVisible()
  await bar.locator('a[href="/more"]').click()
  await expect(page.getByRole('heading', { name: 'More', level: 1 })).toBeVisible()
})

test('a salon waiting for its visit: only Approve is orange (Check again is not)', async ({ page, context, api }) => {
  const shop = api.addShop({ name: 'Shine Unisex Salon', type: 'SALON' })
  await signedIn(context, api)
  await page.goto(`/shops/${shop.id as string}`)
  await expect(page.getByRole('button', { name: 'Approve' })).toBeVisible()
  await expect.poll(() => orangeFills(page)).toEqual(['Approve'])
})

for (const width of [360, 390]) {
  test(`at ${width}px the top bar, the bottom bar and a busy ticket fit without scrolling sideways`, async ({ page, context, api }) => {
    await page.setViewportSize({ width, height: 740 })
    await signedIn(context, api)
    const t = api.addWhatsAppTicket({ message: 'Salon was closed when I reached. Please help.' })
    for (const path of ['/', '/tickets', '/team', '/more', `/tickets/${t.id}`]) {
      await page.goto(path)
      await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
      await noSidewaysScroll(page)
      expect((await orangeFills(page)).length).toBeLessThanOrEqual(1)
    }
  })
}
