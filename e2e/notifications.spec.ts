import type { BrowserContext, Page } from '@playwright/test'
import { expect, signedIn, test } from './helpers'
import type { MockApi } from './mockApi'

/** Notifications on this website (backend round 2026-12, api.md §9). */

/**
 * The browser's own side: its question (answered `answer`) and its push service, which a test browser can't reach. Kept over
 * reloads, as a browser keeps them.
 */
async function browserWith(context: BrowserContext, start: NotificationPermission, answer: NotificationPermission = 'granted') {
  await context.addInitScript(
    ({ start, answer }) => {
      const kept = (k: string) => localStorage.getItem(`e2e.${k}`)
      const permission = () => (kept('permission') ?? start) as NotificationPermission
      Object.defineProperty(Notification, 'permission', { configurable: true, get: permission })
      Notification.requestPermission = async () => {
        if (permission() === 'default') {
          localStorage.setItem('e2e.asked', String(Number(kept('asked') ?? 0) + 1))
          localStorage.setItem('e2e.permission', answer)
        }
        return permission()
      }
      const sub = (key: ArrayBuffer | null) => ({
        endpoint: 'https://fcm.googleapis.com/fcm/send/this-browser',
        options: { applicationServerKey: key },
        toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/this-browser', expirationTime: null, keys: { p256dh: 'p256dh', auth: 'auth' } }),
        unsubscribe: async () => {
          localStorage.removeItem('e2e.subscribed')
          return true
        },
      })
      Object.defineProperty(ServiceWorkerRegistration.prototype, 'pushManager', {
        configurable: true,
        get: () => ({
          getSubscription: async () => (kept('subscribed') ? sub(null) : null),
          subscribe: async (o: { applicationServerKey: Uint8Array<ArrayBuffer> }) => {
            localStorage.setItem('e2e.subscribed', '1')
            return sub(o.applicationServerKey.buffer)
          },
        }),
      })
    },
    { start, answer },
  )
}

async function asSupport(context: BrowserContext, api: MockApi) {
  await signedIn(context, api, 'ADMIN')
  api.user = { ...api.user, designation: 'SUPPORT' }
}

const strip = (page: Page) => page.getByRole('region', { name: 'Notifications' })
const told = (api: MockApi, method: string) => api.calls.filter((c) => c.path.endsWith('/admin/push-subscriptions') && c.method === method)

test('support allows notifications: the browser asks only after the tap, the line goes and stays gone; signing out turns them off', async ({ page, context, api }) => {
  await browserWith(context, 'default')
  await asSupport(context, api)
  await page.goto('/tickets')
  await expect(strip(page)).toContainText('Know when someone writes, even with this page closed.')
  expect(await page.evaluate(() => localStorage.getItem('e2e.asked'))).toBeNull()
  await strip(page).getByRole('button', { name: 'Allow notifications' }).click()
  await expect(strip(page)).toHaveCount(0)
  expect(told(api, 'POST').map((c) => c.body)).toEqual([{ endpoint: 'https://fcm.googleapis.com/fcm/send/this-browser', expirationTime: null, keys: { p256dh: 'p256dh', auth: 'auth' } }])

  await page.reload()
  await expect(page.getByRole('heading', { name: 'My tickets' })).toBeVisible()
  await expect(strip(page)).toHaveCount(0)
  await page.getByRole('link', { name: 'More', exact: true }).click()
  await expect(page.getByRole('switch', { name: 'Notifications in this browser' })).toBeChecked()
  expect(told(api, 'POST')).toHaveLength(1)   // not told again on every page

  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/signin$/)
  await expect.poll(() => api.pushSubscriptions.size).toBe(0)
  expect(told(api, 'DELETE').map((c) => c.body)).toEqual([{ endpoint: 'https://fcm.googleapis.com/fcm/send/this-browser' }])
  expect(await page.evaluate(() => localStorage.getItem('e2e.subscribed'))).toBeNull()
  // Told before the sign-in was ended
  await expect.poll(() => api.calledTimes('POST', '/api/v1/auth/logout')).toBe(1)
  const paths = api.calls.map((c) => `${c.method} ${c.path}`)
  expect(paths.indexOf('DELETE /api/v1/admin/push-subscriptions')).toBeLessThan(paths.indexOf('POST /api/v1/auth/logout'))
})

test('blocked in the browser: "Notifications are off on this device", and Turn on shows where to allow them in Chrome', async ({ page, context, api }) => {
  await browserWith(context, 'default', 'denied')
  await asSupport(context, api)
  await page.setViewportSize({ width: 360, height: 640 })
  await page.goto('/tickets')
  await strip(page).getByRole('button', { name: 'Allow notifications' }).click()
  await expect(strip(page)).toContainText('Notifications are off on this device.')
  await strip(page).getByRole('button', { name: 'Turn on' }).click()
  await expect(page.getByTestId('how-to-allow')).toContainText('In Chrome, tap the icon to the left of the address at the top.')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  // Allowed in the settings, then back here: Turn on works
  await page.evaluate(() => {
    localStorage.setItem('e2e.permission', 'granted')
    window.dispatchEvent(new Event('focus'))
  })
  await expect(page.getByTestId('how-to-allow')).toHaveCount(0)
  await strip(page).getByRole('button', { name: 'Turn on' }).click()
  await expect(strip(page)).toHaveCount(0)
  expect(api.pushSubscriptions.size).toBe(1)
})

test('it did not work: said in words, and the line stays (the backend refuses, offline, not set up)', async ({ page, context, api }) => {
  await browserWith(context, 'granted')
  await asSupport(context, api)
  await page.goto('/tickets')
  const on = strip(page).getByRole('button', { name: 'Turn on' })
  api.pushTries = 10
  await on.click()
  await expect(strip(page).getByRole('alert')).toHaveText('Too many tries in an hour. Try again a little later.')
  api.pushTries = 0
  api.offline = true
  await on.click()
  await expect(strip(page).getByRole('alert')).toContainText("You're offline")
  api.offline = false
  api.pushPublicKey = ''
  await on.click()
  await expect(strip(page).getByRole('alert')).toHaveText("Notifications aren't set up on the server yet. Tell a super admin.")
  expect(await page.evaluate(() => localStorage.getItem('e2e.subscribed'))).toBeNull()
})

test('a field agent has the line on Businesses; the switch on More turns them on and off', async ({ page, context, api }) => {
  await browserWith(context, 'granted')
  await signedIn(context, api, 'ADMIN')
  await page.goto('/')
  await expect(strip(page)).toBeVisible()
  await page.goto('/more')
  const sw = page.getByRole('switch', { name: 'Notifications in this browser' })
  await expect(sw).not.toBeChecked()
  await sw.click()
  await expect(sw).toBeChecked()
  expect(api.pushSubscriptions.size).toBe(1)
  await sw.click()
  await expect(sw).not.toBeChecked()
  expect(api.pushSubscriptions.size).toBe(0)
})

test("the browser's tab carries the count on Tickets, and nothing when nothing waits", async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addTicket()
  api.addTicket({ subject: 'Another' })
  await page.goto('/tickets')
  await expect(page).toHaveTitle('(2) Clozest Admin')
  for (const x of api.tickets) x.status = 'RESOLVED'
  await page.goto(`/tickets/${t.id}`)
  await expect(page).toHaveTitle('Clozest Admin')
})

test('a notification that comes while the page is open: what it is about is read at once; a tapped one opens its ticket without loading the page again, and what was typed stays', async ({ page, context, api }) => {
  await asSupport(context, api)
  const first = api.addTicket()
  await page.goto(`/tickets/${first.id}`)
  await page.getByLabel(/Your reply/).fill('Half written')
  const second = api.addTicket({ subject: 'The new one' })
  const before = api.calledTimes('GET', '/api/v1/admin/tickets/counts')
  // As the service worker (public/sw.js, src/sw.test.ts) says it to an open page
  const hear = (data: unknown) =>
    page.evaluate((d) => {
      ;(window as unknown as { stayed: boolean }).stayed = true
      const { port1, port2 } = new MessageChannel()
      return new Promise<boolean>((done) => {
        port1.onmessage = () => done(true)
        navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: d, ports: [port2] }))
        setTimeout(() => done(false), 300)
      })
    }, data)
  await hear({ kind: 'push', type: 'TEAM_TICKET' })
  await expect.poll(() => api.calledTimes('GET', '/api/v1/admin/tickets/counts')).toBeGreaterThan(before)
  await expect(page).toHaveTitle('(2) Clozest Admin')

  expect(await hear({ kind: 'open', path: `/tickets/${second.id}` })).toBe(true)
  await expect(page.getByRole('heading', { name: 'The new one' })).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { stayed?: boolean }).stayed)).toBe(true)
  await page.goBack()
  await expect(page.getByLabel(/Your reply/)).toHaveValue('Half written')
})

test('the real service worker shows what comes, one per ticket, and opening the ticket takes it away', async ({ page, context, api, baseURL }) => {
  await context.grantPermissions(['notifications'], { origin: baseURL })
  await asSupport(context, api)
  const t = api.addTicket({ id: '7d7d0d0e-1111-4222-8333-444455556666' })
  const cdp = await context.newCDPSession(page)
  const registration = new Promise<string>((done) => {
    cdp.on('ServiceWorker.workerRegistrationUpdated', (e: { registrations: Array<{ registrationId: string }> }) => e.registrations[0] && done(e.registrations[0].registrationId))
  })
  await cdp.send('ServiceWorker.enable')
  await page.goto('/more')
  await page.evaluate(async () => void (await navigator.serviceWorker.ready))
  const registrationId = await registration
  // The headless-shell build CI uses keeps no shown notifications to read back (or ignores the granted permission); the worker's own rules are in src/sw.test.ts
  const keepsShown = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready
    if (Notification.permission !== 'granted') return false
    await reg.showNotification('probe', { tag: 'probe' }).catch(() => undefined)
    const kept = (await reg.getNotifications({ tag: 'probe' })).length > 0
    ;(await reg.getNotifications()).forEach((n) => n.close())
    return kept
  })
  test.skip(!keepsShown, 'this browser build does not keep shown notifications')
  const deliver = (title: string) =>
    cdp.send('ServiceWorker.deliverPushMessage', { origin: baseURL!, registrationId, data: JSON.stringify({ type: 'TEAM_TICKET', title, body: 'Tap to open it.', url: `/tickets/${t.id}` }) })
  const shown = () => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => ({ title: n.title, body: n.body, url: n.data.url })))
  await deliver('Ravi wrote in ticket CLZ-1001')
  await expect.poll(shown).toEqual([{ title: 'Ravi wrote in ticket CLZ-1001', body: 'Tap to open it.', url: `/tickets/${t.id}` }])
  await deliver('Ravi wrote in ticket CLZ-1001')
  await page.waitForTimeout(300)
  expect(await shown()).toHaveLength(1)
  await page.getByRole('link', { name: /^Tickets/ }).click()
  await page.getByRole('link', { name: /CLZ-1001/ }).click()
  await expect(page.getByRole('region', { name: 'Conversation' })).toBeVisible()
  await expect.poll(shown).toEqual([])
})
