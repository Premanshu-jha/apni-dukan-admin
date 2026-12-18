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
      // The reply box is one line until it's used (Ananya): open it
      await page.locator('#ticket-reply').focus()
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

test.describe('a short phone (360x640)', () => {
  test.use({ viewport: { width: 360, height: 640 } })

  test('the reply box is compact: the paperclip beside Send reply and Send & resolve, which stay on one line', async ({ page, context, api }) => {
    await signedIn(context, api)
    const t = api.addTicket({ subject: 'Offer not applied to my booking SB12' })
    await page.goto(`/tickets/${t.id}`)
    await expect(page.getByRole('heading', { name: t.number })).toBeVisible()
    // Until it's used the reply box is one line, without its buttons (Ananya): small beside the tab bar
    const box = page.locator('#ticket-reply')
    const closed = await box.evaluate((el) => {
      let p = el as HTMLElement | null
      while (p && !p.className.includes('sticky')) p = p.parentElement
      return p!.getBoundingClientRect().height
    })
    expect(closed).toBeLessThanOrEqual(110)
    await expect(page.getByRole('button', { name: 'Send reply', exact: true })).toBeHidden()
    await box.focus()
    const send = page.getByRole('button', { name: 'Send reply', exact: true })
    const footerHeight = () =>
      send.evaluate((el) => {
        let p = el as HTMLElement | null
        while (p && !p.className.includes('sticky')) p = p.parentElement
        return p!.getBoundingClientRect().height
      })
    // 229 px empty and 277 px typed before; now about 167 and 189
    expect(await footerHeight()).toBeLessThanOrEqual(170)
    const clip = page.getByRole('button', { name: 'Add photo, video or file' })
    await expect(clip).toHaveCount(1)   // the text button is hidden here, the paperclip shown
    const [c, s, r] = await Promise.all([clip.boundingBox(), send.boundingBox(), page.getByRole('button', { name: 'Send & resolve' }).boundingBox()])
    expect(c!.y).toBe(s!.y)
    expect(s!.height).toBeLessThanOrEqual(48)
    expect(r!.height).toBeLessThanOrEqual(48)
    await page.getByLabel(/^Your reply/).fill('Hi, we checked this and the offer is applied now. '.repeat(4))
    expect(await footerHeight()).toBeLessThanOrEqual(195)
    // The paperclip picks files as the text button did: they show in the list to send
    const chooser = page.waitForEvent('filechooser')
    await clip.click()
    await (await chooser).setFiles({ name: 'bill.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 bill') })
    await expect(page.getByRole('list', { name: 'Files to send' })).toContainText('bill.pdf')
    // Taken out again: the keyboard goes back to the paperclip
    await page.getByRole('button', { name: 'Remove bill.pdf' }).click()
    await expect(clip).toBeFocused()
  })

  test('a business: Send back stays on one line, and nothing scrolls sideways', async ({ page, context, api }) => {
    const shop = api.addShop({ name: 'Shine Unisex Salon', type: 'SALON' })
    await signedIn(context, api)
    await page.goto(`/shops/${shop.id as string}`)
    const b = (await page.getByRole('button', { name: 'Send back', exact: true }).boundingBox())!
    expect(b.height).toBeLessThanOrEqual(48)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
  })

  test('above the tab bar a footer has no second safe-area padding: the bar keeps clear of it', async ({ page, context, api }) => {
    await signedIn(context, api)
    const t = api.addTicket()
    await page.goto(`/tickets/${t.id}`)
    await page.locator('#ticket-reply').focus()
    const pb = await page.getByRole('button', { name: 'Send reply', exact: true }).evaluate((el) => {
      let p = el as HTMLElement | null
      while (p && !p.className.includes('sticky')) p = p.parentElement
      return getComputedStyle(p!).paddingBottom
    })
    expect(pb).toBe('8px')
  })
})

test('a laptop or tall phone keeps the "Add photo, video or file" button above the reply, no paperclip', async ({ page, context, api }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await signedIn(context, api)
  const t = api.addTicket()
  await page.goto(`/tickets/${t.id}`)
  await page.locator('#ticket-reply').focus()
  const add = page.getByRole('button', { name: 'Add photo, video or file' })
  await expect(add).toHaveCount(1)
  await expect(add).toHaveText(/📎 Add photo, video or file/)
})
