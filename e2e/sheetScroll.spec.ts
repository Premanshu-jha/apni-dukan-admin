import { expect, signedIn, test } from './helpers'

/** Ananya H1 (round 2026-12): the shared bottom sheet scrolls, so its top is never cut off at large text on a small phone. */

test.describe('a 360x560 phone (a 640 one minus the browser bars) with 130% text', () => {
  test.use({ viewport: { width: 360, height: 560 } })

  test('the tallest sheet (Send back) keeps its title on screen, scrolls inside itself, and its last button can be reached', async ({ page, context, api }) => {
    const shop = api.addShop({ name: 'Shine Salon', type: 'SALON' })
    await signedIn(context, api)
    await page.goto(`/shops/${shop.id as string}`)
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '130%'
    })
    await page.getByRole('button', { name: 'Send back', exact: true }).click()
    const sheet = page.getByRole('dialog')
    await expect(sheet).toBeVisible()
    const box = (await sheet.boundingBox())!
    // The top is on screen (before the fix it was above the screen and could not be reached)
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.y + box.height).toBeLessThanOrEqual(560)
    await expect(sheet.getByRole('heading')).toBeInViewport()
    // It is taller inside than shown, so it scrolls, and the bottom is reachable
    expect(await sheet.evaluate((el) => el.scrollHeight > el.clientHeight && getComputedStyle(el).overflowY)).toBe('auto')
    const last = sheet.getByRole('button').last()
    await last.scrollIntoViewIfNeeded()
    await expect(last).toBeInViewport()
  })
})
