import type { BrowserContext } from '@playwright/test'
import { expect, signedIn, test } from './helpers'
import { MockApi } from './mockApi'

const HOUR = 3_600_000

async function asSupport(context: BrowserContext, api: MockApi) {
  await signedIn(context, api, 'ADMIN')
  api.user = { ...api.user, designation: 'SUPPORT', name: 'Neha Support' }
  api.team = api.team.map((m) => (m.userId === api.user.id ? { ...m, designation: 'SUPPORT', pincodes: [], name: 'Neha Support' } : m))
}

const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString()

test('Pro tickets: a Pro pill, first in the list, and "Pro only" asks the backend for them alone (in the address)', async ({ page, context, api }) => {
  await asSupport(context, api)
  api.addTicket({ subject: 'Newest, not Pro', lastMessageAt: ago(1), createdAt: ago(1) })
  api.addTicket({ subject: 'Older, Pro', pro: true, lastMessageAt: ago(5), createdAt: ago(5) })
  api.addTicket({ subject: 'Middle, not Pro', lastMessageAt: ago(3), createdAt: ago(3) })
  await page.goto('/tickets')
  const rows = page.getByRole('link', { name: /CLZ-/ })
  await expect(rows).toHaveCount(3)
  // Pro first, then the rest newest first
  await expect(rows.nth(0)).toContainText('Older, Pro')
  await expect(rows.nth(0).getByText('Pro', { exact: true })).toBeVisible()
  await expect(rows.nth(1)).toContainText('Newest, not Pro')
  await expect(rows.nth(2)).toContainText('Middle, not Pro')
  await expect(rows.nth(1).getByText('Pro', { exact: true })).toHaveCount(0)

  await page.getByRole('button', { name: 'Pro only' }).click()
  await expect(page).toHaveURL(/[?&]pro=true/)
  await expect(rows).toHaveCount(1)
  await expect(rows.nth(0)).toContainText('Older, Pro')
  expect(api.calls.some((c) => c.path.startsWith('/api/v1/admin/tickets?') && c.path.includes('pro=true'))).toBe(true)
  // Back from a ticket comes back to Pro only
  await rows.nth(0).click()
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page.getByRole('button', { name: 'Pro only' })).toHaveAttribute('aria-pressed', 'true')
  await expect(rows).toHaveCount(1)

  // No Pro tickets in a view: says so
  await page.getByRole('button', { name: 'Resolved' }).click()
  await expect(page.getByText('No Pro tickets here')).toBeVisible()
  await page.getByRole('button', { name: 'Pro only' }).click()
  await expect(page).not.toHaveURL(/pro=true/)
})

test('Pro first on every page (backend #117): the backend orders them, the next page carries beforePro, nothing is moved on screen', async ({ page, context, api }) => {
  await asSupport(context, api)
  // 50 Pro tickets (one full page), then 3 newer ones not from Pro salons on the next page
  for (let i = 0; i < 50; i++) api.addTicket({ subject: `Pro ${i}`, pro: true, lastMessageAt: ago(10 + i), createdAt: ago(10 + i) })
  for (let i = 0; i < 3; i++) api.addTicket({ subject: `Plain ${i}`, lastMessageAt: ago(1 + i), createdAt: ago(1 + i) })
  await page.goto('/tickets')
  const rows = page.getByRole('link', { name: /CLZ-/ })
  await expect(rows).toHaveCount(50)
  await expect(rows.nth(0)).toContainText('Pro 0')
  await expect(rows.nth(49)).toContainText('Pro 49')
  await page.getByRole('button', { name: 'Show more tickets' }).click()
  await expect(rows).toHaveCount(53)
  // The newer tickets come after every Pro one: in the backend's order, not re-sorted here
  await expect(rows.nth(50)).toContainText('Plain 0')
  await expect(rows.nth(52)).toContainText('Plain 2')
  const next = api.calls.find((c) => c.path.startsWith('/api/v1/admin/tickets?') && c.path.includes('before='))
  expect(next?.path).toContain('beforePro=true')
})

test('a Pro owner\'s call-back: asked when and their number, "Called them" once, then called back (CALLED_BACK in History)', async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addTicket({
    subject: 'Call me back', source: 'PARTNER', pro: true, callbackAt: ago(2), callbackDoneAt: null,
    profile: [{ order: 10, title: 'Account', lines: ['Name: Ravi Owner', 'Phone: 9848012345'] }],
  })
  await page.goto('/tickets')
  await expect(page.getByRole('link', { name: /CLZ-/ }).first()).toContainText('Call-back asked')
  await page.goto(`/tickets/${t.id}`)
  await expect(page.getByText(/^Call-back asked /)).toBeVisible()
  await expect(page.getByRole('link', { name: '9848012345' }).first()).toHaveAttribute('href', 'tel:+919848012345')
  api.slow.set('/called', 400)
  // As on the list (Deepak): 5 s with Undo first; a double tap sends it once
  await page.getByRole('button', { name: 'Called them' }).dblclick()
  await expect(page.getByRole('status').filter({ hasText: 'Marking as called back in 5 seconds.' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Called them' })).toBeDisabled()
  expect(api.calledTimes('POST', `/api/v1/admin/tickets/${t.id}/called`)).toBe(0)
  await expect(page.getByText('Marked as called back.')).toBeVisible({ timeout: 10_000 })
  expect(api.calledTimes('POST', `/api/v1/admin/tickets/${t.id}/called`)).toBe(1)
  await expect(page.getByText(/· called back /)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Called them' })).toHaveCount(0)
  await page.getByText('History').click()
  await expect(page.getByText('Called them back')).toBeVisible()
})

test('a call-back someone else marked meanwhile (409 WRONG_STATUS) says so and shows it done', async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addTicket({ subject: 'Call me back', source: 'PARTNER', pro: true, callbackAt: ago(2), callbackDoneAt: null })
  await page.goto(`/tickets/${t.id}`)
  await expect(page.getByRole('button', { name: 'Called them' })).toBeVisible()
  t.callbackDoneAt = new Date().toISOString()
  await page.getByRole('button', { name: 'Called them' }).click()
  await expect(page.getByText('Someone already marked this call-back as done. The ticket now shows it.')).toBeVisible({ timeout: 10_000 })
  await expect(page.getByText(/· called back /)).toBeVisible()
})

test('Undo on the ticket\'s Called them and No answer (Deepak): nothing is sent, the buttons come back', async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addTicket({ subject: 'Call me back', source: 'PARTNER', pro: true, callbackAt: ago(2), callbackDoneAt: null })
  await page.goto(`/tickets/${t.id}`)
  await page.getByRole('button', { name: 'Called them' }).click()
  const waiting = page.locator('#callback-waiting')
  await expect(waiting).toContainText('Marking as called back in 5 seconds.')
  await expect(waiting).toBeFocused()
  await waiting.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText('Undone: not marked as called back.')).toBeVisible()
  await expect(waiting).toHaveCount(0)
  await page.getByRole('button', { name: 'No answer' }).click()
  await waiting.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText('Undone: no try noted.')).toBeVisible()
  await page.waitForTimeout(6000)
  expect(api.calledTimes('POST', `/api/v1/admin/tickets/${t.id}/called`)).toBe(0)
  expect(api.calledTimes('POST', `/api/v1/admin/tickets/${t.id}/no-answer`)).toBe(0)
  await expect(page.getByRole('button', { name: 'Called them' })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'No answer' })).toBeEnabled()
})

test("the salon page names the plan, what's about to change, Google Play AutoPay, and the new unpaid wording", async ({ page, context, api }) => {
  const DAY = 86_400_000
  const shop = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED' })
  api.subscriptions.set(shop.id as string, { trialEndsAt: new Date(Date.now() - 40 * DAY).toISOString(), paidUntil: new Date(Date.now() + 10 * DAY).toISOString(), status: 'ACTIVE' })
  api.subscriptionPlans.set(shop.id as string, {
    plans: { plan: 'PRO', autoPayPlan: 'PRO', scheduledPlan: 'START', scheduledFrom: new Date(Date.now() + 10 * DAY).toISOString() },
    googlePlay: true,
  })
  await signedIn(context, api)
  await page.goto(`/shops/${shop.id}`)
  const section = page.getByRole('region', { name: 'Subscription' })
  await expect(section).toContainText('Plan: Pro')
  await expect(section).toContainText(/Moves to Start from \d{1,2} [A-Z][a-z]{2} \d{4}/)
  await expect(section).toContainText('AutoPay through Google Play: the owner changes or stops it in the Play Store')

  // A change waiting
  api.subscriptionPlans.set(shop.id as string, {
    plans: { plan: 'GROW', autoPayPlan: 'GROW', change: { id: 'c1', plan: 'PRO', status: 'PAID', amountRupees: 333, daysLeft: 10, cycleDays: 30, from: null, approveBy: new Date(Date.now() + DAY).toISOString(), startedAt: new Date().toISOString(), card: false } },
  })
  await page.reload()
  await expect(section).toContainText('Plan: Grow')
  await expect(section).toContainText('Changing to Pro: the difference is paid; the owner still has to approve the new AutoPay (to finish by')
  await expect(section).not.toContainText('Google Play')

  // Unpaid while payments aren't set up: not hidden, said plainly
  api.subscriptions.set(shop.id as string, { trialEndsAt: new Date(Date.now() - 40 * DAY).toISOString(), paidUntil: null, status: null })
  api.subscriptionPlans.delete(shop.id as string)
  await page.reload()
  await expect(section).toContainText("Not paid: not hidden while payments aren't set up")
})

test('Call-backs waiting (backend #117): oldest due first with the number and salon, Overdue, Called them once, someone else marked one, empty', async ({ page, context, api }) => {
  await asSupport(context, api)
  const owner = (phone: string) => [{ order: 10, title: 'Account', lines: ['Name: Owner', `Phone: ${phone}`] }]
  // Asked 30 hours ago: overdue; asked just now: due by the next 10 am (a few seconds ago, so never due already)
  const late = api.addTicket({ subject: 'Call me', source: 'PARTNER', pro: true, requester: 'Lakshmi Owner', callbackAt: ago(30), profile: owner('9848012345'), callbackSalon: { shopId: 's1', name: 'Lakshmi Beauty Parlour and Bridal Studio, Hanamkonda' } })
  const soon = api.addTicket({ subject: 'Call me', source: 'PARTNER', pro: true, requester: 'Ravi Owner', callbackAt: ago(0.001), profile: owner('9000011111') })
  api.addTicket({ subject: 'Not mine', source: 'PARTNER', pro: true, callbackAt: ago(5), assigneeId: 'someone-else' })
  api.addTicket({ subject: 'Done', source: 'PARTNER', pro: true, callbackAt: ago(5), callbackDoneAt: ago(4) })
  await page.goto('/tickets')
  // The count by the link (Ananya): 2 of theirs, red as one is overdue
  const toCallbacks = page.getByRole('link', { name: /^Call-backs waiting/ })
  await expect(toCallbacks).toHaveText('Call-backs waiting (2) ›')
  await expect(toCallbacks.locator('span.text-bad')).toHaveText('(2)')
  // From the counts (backend PR #152): the call-backs list itself isn't read for it
  expect(api.calledTimes('GET', '/api/v1/admin/tickets/callbacks')).toBe(0)
  await toCallbacks.click()
  await expect(page).toHaveURL(/\/tickets\/callbacks$/)
  const items = page.getByRole('list', { name: 'Call-backs waiting' }).getByRole('listitem')
  await expect(items).toHaveCount(2)
  await expect(items.nth(0)).toContainText(late.number)
  // The ticket's link is a 48 px target (Ananya A2)
  const link = await items.nth(0).getByRole('link', { name: late.number }).boundingBox()
  expect(link!.height).toBeGreaterThanOrEqual(48)
  expect(link!.width).toBeGreaterThanOrEqual(48)
  await expect(items.nth(0)).toContainText(/Overdue: due \w{3} \d{1,2} \w{3}, 10:00 AM/)
  await expect(items.nth(0)).toContainText('Lakshmi Beauty Parlour and Bridal Studio, Hanamkonda')
  await expect(items.nth(0).getByRole('link', { name: '98480 12345' })).toHaveAttribute('href', 'tel:+919848012345')
  await expect(items.nth(1)).toContainText(soon.number)
  await expect(items.nth(1)).toContainText(/Call by \w{3} \d{1,2} \w{3}, 10:00 AM/)
  await expect(items.nth(1)).toContainText('No salon now')
  // A support person doesn't see who holds each (they're all theirs)
  await expect(items.nth(0)).not.toContainText('With ')

  api.slow.set('/called', 300)
  // A double tap: the first waits 5 s with Undo, focus on the notice; the second lands on a button that is off, never
  // on the next row's Called them
  await items.nth(0).getByRole('button', { name: `Called them: ${late.number}` }).dblclick()
  await expect(page.locator('#callbacks-notice')).toContainText(`Marking ${late.number} as called back in 5 seconds.`)
  // (The second tap of the double tap lands on this row's button, now off: the browser takes focus off the notice
  // then; a single tap leaves it there, as the Undo test checks)
  await expect(items.nth(1).getByRole('button', { name: `Called them: ${soon.number}` })).toBeDisabled()
  expect(api.calledTimes('POST', `/api/v1/admin/tickets/${late.id}/called`)).toBe(0)
  await expect(page.getByRole('status').first()).toContainText(`Marked ${late.number} as called back.`, { timeout: 10_000 })
  expect(api.calledTimes('POST', `/api/v1/admin/tickets/${late.id}/called`)).toBe(1)
  expect(api.calledTimes('POST', `/api/v1/admin/tickets/${soon.id}/called`)).toBe(0)
  await expect(items).toHaveCount(1)
  // Focus on the notice, not the next row's button (Ananya)
  await expect(page.locator('#callbacks-notice')).toBeFocused()

  // Someone else marked the other meanwhile
  soon.callbackDoneAt = new Date().toISOString()
  await items.nth(0).getByRole('button', { name: `Called them: ${soon.number}` }).click()
  await expect(page.getByText(`Someone already marked ${soon.number} as called back. The list now shows what is left.`)).toBeVisible({ timeout: 10_000 })
  await expect(page.locator('#callbacks-notice')).toBeFocused()
  await expect(page.getByText('No call-backs waiting')).toBeVisible()

  // The ticket opens from the list; Back returns to the tickets
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page).toHaveURL(/\/tickets$/)
})

test('Undo on Called them and No answer (Ananya): nothing is sent, the row stays, focus on the notice', async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addTicket({ subject: 'Call me', source: 'PARTNER', pro: true, requester: 'Ravi Owner', callbackAt: ago(0.001), profile: [] })
  await page.goto('/tickets/callbacks')
  const item = page.getByRole('list', { name: 'Call-backs waiting' }).getByRole('listitem')
  const notice = page.locator('#callbacks-notice')

  await item.getByRole('button', { name: `Called them: ${t.number}` }).click()
  await expect(notice).toBeFocused()
  await notice.getByRole('button', { name: 'Undo' }).click()
  await expect(notice).toContainText(`Undone: ${t.number} is not marked as called back.`)
  await expect(notice.getByRole('button', { name: 'Undo' })).toHaveCount(0)
  await expect(notice).toBeFocused()

  await item.getByRole('button', { name: `No answer: ${t.number}` }).click()
  await notice.getByRole('button', { name: 'Undo' }).click()
  await expect(notice).toContainText(`Undone: no try noted on ${t.number}.`)

  // Well past the 5 seconds: nothing went, the row is still there with no try
  await page.waitForTimeout(6000)
  expect(api.calledTimes('POST', `/api/v1/admin/tickets/${t.id}/called`)).toBe(0)
  expect(api.calledTimes('POST', `/api/v1/admin/tickets/${t.id}/no-answer`)).toBe(0)
  await expect(item).toHaveCount(1)
  await expect(item).not.toContainText('Tried')
  await expect(item.getByRole('button', { name: `Called them: ${t.number}` })).toBeEnabled()
})

test("the ticket's call-back box says by when to call, as the list (Ananya): Call by, or Overdue", async ({ page, context, api }) => {
  await asSupport(context, api)
  const soon = api.addTicket({ subject: 'Call me', source: 'PARTNER', pro: true, requester: 'Ravi Owner', callbackAt: ago(0.001), profile: [] })
  const late = api.addTicket({ subject: 'Call me', source: 'PARTNER', pro: true, requester: 'Lakshmi Owner', callbackAt: ago(30), profile: [] })
  await page.goto(`/tickets/${soon.id}`)
  await expect(page.getByText(/^Call by \w{3} \d{1,2} \w{3}, 10:00 AM$/)).toBeVisible()
  await page.goto(`/tickets/${late.id}`)
  await expect(page.getByText(/^Overdue: due \w{3} \d{1,2} \w{3}, 10:00 AM$/)).toBeVisible()
  // The same time the list shows
  await page.goto('/tickets/callbacks')
  const lateRow = page.getByRole('list', { name: 'Call-backs waiting' }).getByRole('listitem').filter({ hasText: late.number })
  const listDue = (await lateRow.getByText(/^Overdue: due /).textContent())!
  await page.goto(`/tickets/${late.id}`)
  await expect(page.getByText(listDue, { exact: true })).toBeVisible()
})

test('a backend without the counts\' callbacksWaiting: the link counts from the call-backs list instead', async ({ page, context, api }) => {
  api.withoutCallbackFields = true
  await asSupport(context, api)
  api.addTicket({ subject: 'Call me', source: 'PARTNER', pro: true, requester: 'Ravi Owner', callbackAt: ago(0.001), profile: [] })
  await page.goto('/tickets')
  const toCallbacks = page.getByRole('link', { name: /^Call-backs waiting/ })
  await expect(toCallbacks).toHaveText('Call-backs waiting (1) ›')
  await expect(toCallbacks.locator('span.text-bad')).toHaveCount(0)
  expect(api.calledTimes('GET', '/api/v1/admin/tickets/callbacks')).toBeGreaterThan(0)
})

test('callbackDueAt (backend PR #152): the ticket shows the stored time; an old call-back without one is overdue at once, in Overdue and its count', async ({ page, context, api }) => {
  await asSupport(context, api)
  // A stored time the 10 am rule would never give: the page shows the backend's, not its own
  const stored = api.addTicket({ subject: 'Call me', source: 'PARTNER', pro: true, requester: 'Ravi Owner', callbackAt: ago(0.001), callbackDueAt: '2099-01-05T12:15:00Z', profile: [] })
  await page.goto(`/tickets/${stored.id}`)
  await expect(page.getByText('Call by Mon 5 Jan, 5:45 PM')).toBeVisible()

  // An old call-back: due when it was asked
  const old = api.addTicket({ subject: 'Old call', source: 'PARTNER', pro: true, requester: 'Lakshmi Owner', callbackAt: ago(2), callbackDueAt: null, profile: [] })
  await page.goto(`/tickets/${old.id}`)
  await expect(page.getByText(/^Overdue: due /)).toBeVisible()
  await page.goto('/tickets')
  await expect(page.getByRole('button', { name: 'Overdue (1)' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Due soon (1)' })).toBeVisible()
  await expect(page.getByRole('link', { name: /^Call-backs waiting/ })).toHaveText('Call-backs waiting (2) ›')
  await page.getByRole('button', { name: 'Overdue (1)' }).click()
  await expect(page.getByRole('link', { name: /Old call/ })).toContainText('Overdue since')
  await expect(page.getByRole('link', { name: /Call me/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'Due soon (1)' }).click()
  await expect(page.getByRole('link', { name: /Call me/ })).toContainText('Due by Mon 5 Jan, 5:45 PM')
  await expect(page.getByRole('link', { name: /Old call/ })).toHaveCount(0)
})

test('Call-backs waiting for a super admin: everyone\'s, with who holds each; the ticket opens from it', async ({ page, context, api }) => {
  await signedIn(context, api)
  const t = api.addTicket({ subject: 'Call me', source: 'PARTNER', pro: true, callbackAt: ago(2), assigneeId: null, requester: 'Ravi Owner', profile: [] })
  await page.goto('/tickets/callbacks')
  const item = page.getByRole('list', { name: 'Call-backs waiting' }).getByRole('listitem')
  await expect(item).toContainText('With nobody (Unassigned)')
  await expect(item).toContainText('No number: their account was deleted.')
  await item.getByRole('link', { name: t.number }).click()
  await expect(page).toHaveURL(new RegExp(`/tickets/${t.id}$`))
  await expect(page.getByText(/^Call-back asked /)).toBeVisible()
})

test('Call-backs waiting, two pages (backend #124): 200, then Show more with afterDue and afterId; marking one on the second page', async ({ page, context, api }) => {
  await asSupport(context, api)
  // 201 waiting, asked an hour apart: the oldest due first
  const made = []
  for (let i = 0; i < 201; i++) made.push(api.addTicket({ subject: `Call ${i}`, source: 'PARTNER', pro: true, requester: `Owner ${i}`, callbackAt: ago(24 * 300 - i * 24), profile: [] }))
  await page.goto('/tickets/callbacks')
  const items = page.getByRole('list', { name: 'Call-backs waiting' }).getByRole('listitem')
  await expect(items).toHaveCount(200)
  await expect(items.nth(0)).toContainText('Owner 0')
  await page.getByRole('button', { name: 'Show more call-backs' }).click()
  await expect(items).toHaveCount(201)
  await expect(items.nth(200)).toContainText('Owner 200')
  await expect(page.getByRole('button', { name: 'Show more call-backs' })).toHaveCount(0)
  const next = api.calls.find((c) => c.path.startsWith('/api/v1/admin/tickets/callbacks?'))
  const q = new URLSearchParams(next!.path.split('?')[1])
  expect(q.get('afterId')).toBe(made[199].id)
  expect(q.get('afterDue')).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  await items.nth(200).getByRole('button', { name: `Called them: ${made[200].number}` }).click()
  await expect(page.getByRole('status').first()).toContainText(`Marked ${made[200].number} as called back.`, { timeout: 10_000 })
  await expect(items).toHaveCount(200)
})

test("No answer on a call-back (backend e42a052): from the list and the ticket, the tries shown, it stays waiting; Called them when done", async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addTicket({ subject: 'Call me', source: 'PARTNER', pro: true, requester: 'Ravi Owner', callbackAt: ago(0.001), profile: [{ order: 10, title: 'Account', lines: ['Phone: 9848012345'] }] })
  await page.goto('/tickets/callbacks')
  const item = page.getByRole('list', { name: 'Call-backs waiting' }).getByRole('listitem')
  await expect(item).not.toContainText('Tried')
  api.slow.set('/no-answer', 300)
  const noAnswer = item.getByRole('button', { name: `No answer: ${t.number}` })
  await noAnswer.dblclick()
  await expect(page.locator('#callbacks-notice')).toContainText(`Noting no answer on ${t.number} in 5 seconds.`)
  await expect(page.getByRole('status').first()).toContainText(`Noted: no answer on ${t.number}. It stays here; try again later, then tap Called them.`, { timeout: 10_000 })
  expect(api.calledTimes('POST', `/api/v1/admin/tickets/${t.id}/no-answer`)).toBe(1)
  await expect(item).toHaveCount(1)
  await expect(item).toContainText(/Tried once, last \d{1,2}:\d{2} [AP]M/)
  await expect(page.locator('#callbacks-notice')).toBeFocused()

  // On the ticket too, a later try (over 60 s after the last; a second tap within 60 s is ignored); History names it
  t.callbackLastAttemptAt = new Date(Date.now() - 61_000).toISOString()
  await page.goto(`/tickets/${t.id}`)
  await page.getByRole('button', { name: 'No answer' }).click()
  await expect(page.getByText("Noted: they didn't answer. The call-back stays waiting: try again later, then tap Called them.")).toBeVisible({ timeout: 10_000 })
  expect(t.callbackAttempts).toBe(2)
  await expect(page.getByText(/^Call-back asked /)).toBeVisible()

  // Someone marked it called meanwhile
  t.callbackDoneAt = new Date().toISOString()
  await page.getByRole('button', { name: 'No answer' }).click()
  await expect(page.getByText('Someone already marked this call-back as done. The ticket now shows it.')).toBeVisible({ timeout: 10_000 })
  await expect(page.getByRole('button', { name: 'No answer' })).toHaveCount(0)
})

test('No answer tapped twice within 60 s (scenario 22.98): the backend ignores the second, still "Tried once"', async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addTicket({ subject: 'Call me', source: 'PARTNER', pro: true, requester: 'Ravi Owner', callbackAt: ago(0.001) })
  await page.goto('/tickets/callbacks')
  const item = page.getByRole('list', { name: 'Call-backs waiting' }).getByRole('listitem')
  const noAnswer = item.getByRole('button', { name: `No answer: ${t.number}` })
  await noAnswer.click()
  await expect(page.getByRole('status').first()).toContainText(`Noted: no answer on ${t.number}.`, { timeout: 10_000 })
  await expect(item).toContainText(/Tried once, last \d{1,2}:\d{2} [AP]M/)
  // The second tap reaches the backend (the first has finished) and is ignored there
  await noAnswer.click()
  await expect.poll(() => api.calledTimes('POST', `/api/v1/admin/tickets/${t.id}/no-answer`), { timeout: 10_000 }).toBe(2)
  await expect(page.getByRole('status').first()).toContainText(`Noted: no answer on ${t.number}.`, { timeout: 10_000 })
  await expect(item).toContainText(/Tried once, last \d{1,2}:\d{2} [AP]M/)
  await expect(item).not.toContainText('Tried 2 times')
  expect(t.callbackAttempts).toBe(1)
  expect(t.events.filter((e) => e.event === 'CALLBACK_NO_ANSWER')).toHaveLength(1)
})

test('a salon whose AutoPay payment failed (autoPayFailed, backend 7bc8a4e): "AutoPay payment failed", never "AutoPay off"', async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addTicket({
    subject: 'My AutoPay failed', source: 'PARTNER', requester: 'Ravi Owner',
    shopPlan: { shopName: 'Shine Salon', role: 'OWNER', plan: 'GROW', pricePerMonth: 999, state: 'PAID', trialEndsAt: '2026-11-01T06:00:00Z',
      paidUntil: '2099-01-12T06:00:00Z', autoPay: 'OFF', paysWith: null, autoPayMethod: null, planChangeWaiting: null, lastPayment: null, autoPayFailed: true },
  })
  await page.goto(`/tickets/${t.id}`)
  const plan = page.getByTestId('ticket-shop-plan')
  await expect(plan).toContainText('Grow · ₹999 a month · AutoPay payment failed · paid until 12 Jan 2099')
  await expect(plan).not.toContainText('AutoPay off')

  // failedWith (backend 823f1d6): where it failed
  const play = api.addTicket({
    subject: 'Google Play failed', source: 'PARTNER', requester: 'Ravi Owner',
    shopPlan: { ...t.shopPlan, failedWith: 'GOOGLE_PLAY' },
  })
  await page.goto(`/tickets/${play.id}`)
  await expect(page.getByTestId('ticket-shop-plan')).toContainText('Grow · ₹999 a month · AutoPay payment failed (Google Play) · paid until 12 Jan 2099')
})

test("support's read-only plan summary on a ticket (backend e42a052); nothing for someone in no salon", async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addTicket({
    subject: 'My AutoPay', source: 'PARTNER', requester: 'Ravi Owner',
    shopPlan: { shopName: 'Sri Lakshmi Ladies Beauty Parlour and Bridal Studio, Hanamkonda', role: 'OWNER', plan: 'PRO', pricePerMonth: 1999, state: 'AUTOPAY', trialEndsAt: null,
      paidUntil: '2027-01-12T06:00:00Z', autoPay: 'ON', paysWith: 'RAZORPAY', autoPayMethod: 'UPI', planChangeWaiting: { to: 'START', from: '2027-01-12T06:00:00Z' },
      lastPayment: { paidAt: '2026-12-12T06:00:00Z', status: 'PAID', test: false } },
  })
  await page.goto(`/tickets/${t.id}`)
  const plan = page.getByTestId('ticket-shop-plan')
  await expect(plan).toContainText("Their salon's plan")
  await expect(plan).toContainText('Sri Lakshmi Ladies Beauty Parlour and Bridal Studio, Hanamkonda: they are its owner.')
  await expect(plan).toContainText('Pro · ₹1,999 a month · AutoPay on (UPI, Razorpay) · changing to Start from 12 Jan 2027 · paid until 12 Jan 2027 · last payment 12 Dec 2026, paid')
  await expect(plan).toContainText('Read only.')

  // The free trial (backend ac92b3f: Pro, price 0 without AutoPay): no price
  const trial = api.addTicket({
    subject: 'My trial', source: 'PARTNER', requester: 'Ravi Owner',
    shopPlan: { shopName: 'Shine Salon', role: 'OWNER', plan: 'PRO', pricePerMonth: 0, state: 'TRIAL', trialEndsAt: '2099-01-05T06:00:00Z',
      paidUntil: null, autoPay: 'OFF', paysWith: null, autoPayMethod: null, planChangeWaiting: null, lastPayment: null },
  })
  await page.goto(`/tickets/${trial.id}`)
  await expect(page.getByTestId('ticket-shop-plan')).toContainText('Pro (free trial) · ends 5 Jan 2099 · AutoPay off')
  await expect(page.getByTestId('ticket-shop-plan')).not.toContainText('₹')

  const none = api.addTicket({ subject: 'A booking' })
  await page.goto(`/tickets/${none.id}`)
  await expect(page.getByRole('heading', { name: 'Who asked' })).toBeVisible()
  await expect(page.getByTestId('ticket-shop-plan')).toHaveCount(0)
  // A 404 isn't asked again
  expect(api.calls.filter((c) => c.path === `/api/v1/admin/tickets/${none.id}/shop-plan`)).toHaveLength(1)
})
