import { test as base, expect, type BrowserContext, type Page } from '@playwright/test'
import { MockApi, type AdminRole } from './mockApi'

/**
 * Every test gets its own fake backend, attached to the browser context, and fails if the page's
 * Content-Security-Policy blocked anything (the built site carries it, so the tests run under it).
 */
export const test = base.extend<{ api: MockApi; cspClean: void; orangePlacement: void }>({
  // A sheet takes no tap in its first half second (components/ui.tsx): the tests' hand waits for it. Real touches
  // (page.touchscreen) don't wait: sheetOpening.spec.ts uses them
  page: async ({ page }, use) => {
    await page.addLocatorHandler(page.locator('[data-opening]'), async () => {})
    await use(page)
  },
  api: async ({ context }, use) => {
    const api = new MockApi()
    await api.attach(context)
    await use(api)
  },
  cspClean: [
    async ({ context }, use) => {
      const blocked: string[] = []
      context.on('console', (m) => {
        if (/Content Security Policy/i.test(m.text())) blocked.push(m.text())
      })
      await use()
      expect(blocked, 'blocked by the Content-Security-Policy').toEqual([])
    },
    { auto: true },
  ],
  // Where each orange goes (design-spec "Where each orange goes"), checked on the screen every test ends on; specs call
  // expectOrangePlacement(page) on the screens the rules name
  orangePlacement: [
    async ({ context }, use) => {
      await use()
      for (const page of context.pages()) await expectOrangePlacement(page, { soft: true })
    },
    { auto: true },
  ],
})
export { expect }

/**
 * Where each orange goes (design-spec "Where each orange goes"), on the screen as it is now: at most one element filled
 * with the main orange (action #f58a07) on top, the light orange (accent #ffbe7b) never filling anything bigger than an
 * 18 px badge, and only navy text on it. `soft`: report and carry on (the end-of-test check).
 */
export async function expectOrangePlacement(page: Page, { soft = false }: { soft?: boolean } = {}) {
  if (page.isClosed() || !page.url().startsWith('http')) return
  const found = await page
    .evaluate(() => {
      const onTop = (el: Element) => {
        const r = el.getBoundingClientRect()
        if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) return false
        const x = Math.min(Math.max(r.left + r.width / 2, 0), innerWidth - 1)
        const y = Math.min(Math.max(r.top + r.height / 2, 0), innerHeight - 1)
        const hit = document.elementFromPoint(x, y)
        return hit !== null && (hit === el || el.contains(hit))
      }
      const all = Array.from(document.querySelectorAll('body *'))
      const label = (el: Element) => (el.textContent ?? '').trim().slice(0, 40) || el.tagName
      // A pair of equal choices marked data-orange-pair (the kirana counter's Cash and UPI) is one action
      // (only marked pairs are merged: two unmarked buttons with the same words still count twice)
      const fills = all.filter((el) => getComputedStyle(el).backgroundColor === 'rgb(245, 138, 7)' && onTop(el))
      const pairs = new Set(fills.filter((el) => el.hasAttribute('data-orange-pair')).map((el) => `the pair "${el.getAttribute('data-orange-pair')}"`))
      const main = [...fills.filter((el) => !el.hasAttribute('data-orange-pair')).map(label), ...pairs]
      const bigLight = all
        .filter((el) => {
          const r = el.getBoundingClientRect()
          return getComputedStyle(el).backgroundColor === 'rgb(255, 190, 123)' && (r.width > 40 || r.height > 18) && onTop(el)
        })
        .map(label)
      // Peach is never behind white or light text: anything on it is navy (rgb 10, 31, 68)
      const lightOnPeach = all
        // (a dot under 12 px carries only screen-reader text, never visible letters)
        .filter((el) => getComputedStyle(el).backgroundColor === 'rgb(255, 190, 123)' && el.getBoundingClientRect().height >= 12 && (el.textContent ?? '').trim() !== '' && getComputedStyle(el).color !== 'rgb(10, 31, 68)')
        .map(label)
      return { main, bigLight, lightOnPeach }
    })
    .catch(() => null)
  if (!found) return
  const check = soft ? expect.soft : expect
  check(found.main.length, `more than one main-orange fill on ${page.url()}: ${found.main.join(' | ')}`).toBeLessThanOrEqual(1)
  check(found.bigLight, `light orange used as a large fill on ${page.url()}`).toEqual([])
  check(found.lightOnPeach, `light text on the light orange on ${page.url()}`).toEqual([])
}


/**
 * Starts the test already signed in (complete profile) with this admin role. A super admin by default: they see every
 * business (a field agent, ADMIN, sees only those assigned to them; see fieldagent.spec.ts).
 */
export async function signedIn(context: BrowserContext, api: MockApi, role: AdminRole = 'SUPER_ADMIN') {
  api.user = MockApi.completeUser(role)
  api.setRole(role)
  const session = api.savedSession()
  await context.addInitScript((s) => {
    // Once per test (shared by all its tabs), so a reload or a second tab doesn't put the old token back.
    if (localStorage.getItem('e2e.seeded')) return
    localStorage.setItem('e2e.seeded', '1')
    localStorage.setItem('ada.session', s)
  }, session)
}

/** Signed in and on the dashboard. */
export async function atDashboard(page: Page, context: BrowserContext, api: MockApi, role: AdminRole = 'SUPER_ADMIN') {
  await signedIn(context, api, role)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Businesses' })).toBeVisible()
}

/** "6:30 PM" for an instant in India time, as the app writes it. */
export function istTime(instant: string): string {
  return new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(instant)).replace(/\s/g, ' ')
}
