import { atDashboard, expect, test } from './helpers'

/** Waits until the service worker controls the page (it takes control on its first start). */
async function controlled(page: import('@playwright/test').Page) {
  await page.waitForFunction(async () => {
    await navigator.serviceWorker.ready
    return navigator.serviceWorker.controller !== null
  })
}

test('the built site sends the security headers (as Caddy does on Railway)', async ({ page }) => {
  const res = (await page.goto('/signin'))!
  const h = res.headers()
  expect(h['content-security-policy']).toContain("frame-ancestors 'none'")
  expect(h['content-security-policy']).toContain("connect-src 'self' http://api.test")
  expect(h['strict-transport-security']).toContain('max-age=')
  expect(h['referrer-policy']).toBe('strict-origin-when-cross-origin')
  expect(h['x-content-type-options']).toBe('nosniff')
  expect(h['permissions-policy']).toContain('geolocation=()')
  // Photos only from their own server (PHOTO_ORIGIN), no longer any https address
  expect(h['content-security-policy']).toContain("img-src 'self' data: blob: https://photos.test")
})

test('installable: the manifest lists PNG icons (192, 512, maskable) that load, and the iPhone icon', async ({ page }) => {
  await page.goto('/signin')
  const manifest = await (await page.request.get('/manifest.webmanifest')).json()
  expect(manifest).toMatchObject({ name: 'Clozest Admin', short_name: 'Clozest Team', id: '/', start_url: '/', scope: '/', display: 'standalone', theme_color: '#0a1f44' })
  const icons = manifest.icons as Array<{ src: string; sizes: string; type: string; purpose: string }>
  expect(icons).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ src: '/icon-192.png', sizes: '192x192', purpose: 'any' }),
      expect.objectContaining({ src: '/icon-512.png', sizes: '512x512', purpose: 'any' }),
      expect.objectContaining({ src: '/icon-maskable-512.png', sizes: '512x512', purpose: 'maskable' }),
    ]),
  )
  const appleIcon = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href')
  for (const src of [...icons.map((i) => i.src), appleIcon!]) {
    const res = await page.request.get(src)
    expect(res.ok(), src).toBe(true)
    expect(res.headers()['content-type'], src).toMatch(/image\/(png|svg\+xml)/)
  }
})

// "New version available — Reload" is covered by unit tests (src/lib/swUpdate.test.tsx, src/sw.test.ts): the browser
// fetches a service worker update itself, outside what Playwright can route, so a test can't serve a "next" sw.js.

test('opened without a connection: the offline page, and "Try again" opens the app once back online', async ({ page, context, api }) => {
  await atDashboard(page, context, api)
  await controlled(page)

  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { name: "You're offline" })).toBeVisible()
  await expect(page).toHaveURL(/localhost:\d+\/$/)

  await context.setOffline(false)
  await page.getByRole('link', { name: 'Try again' }).click()
  await expect(page.getByRole('heading', { name: 'Businesses' })).toBeVisible()
})

test('the written procedure opens without a connection, and the offline page leads to it', async ({ page, context, api }) => {
  await atDashboard(page, context, api)
  await controlled(page)
  await page.goto('/procedure.html')
  await expect(page.getByRole('heading', { name: 'Serious photos: what to do (26 December 2026)' })).toBeVisible()

  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Serious photos: what to do (26 December 2026)' })).toBeVisible()
  await page.goto('/')
  await page.getByRole('link', { name: 'Serious photos: what to do' }).click()
  await expect(page.getByRole('heading', { name: 'B. A nude or sexual picture of an adult, real or faked, without their yes' })).toBeVisible()
  // Its own style came too
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(10, 31, 68)')
})
