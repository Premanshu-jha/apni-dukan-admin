import { expect, signedIn, test } from './helpers'
import { MockApi } from './mockApi'
import type { BrowserContext } from '@playwright/test'

/** Signed in as a support person (an ADMIN with the SUPPORT designation). */
async function asSupport(context: BrowserContext, api: MockApi) {
  await signedIn(context, api, 'ADMIN')
  api.user = { ...api.user, designation: 'SUPPORT', name: 'Neha Support' }
  api.team = api.team.map((m) => (m.userId === api.user.id ? { ...m, designation: 'SUPPORT', pincodes: [], name: 'Neha Support' } : m))
}

/** A message they added from the app to a ticket already open (TicketService.addToMine), from a screen. */
function addFromApp(t: ReturnType<MockApi['addTicket']>, body: string, about: string | null, extra: Record<string, unknown> = {}) {
  const at = new Date().toISOString()
  t.messages.push({ seq: t.messages.length + 1, direction: 'IN', author: t.requester, body, attachments: 0, senderVerified: true, at, about, ...extra })
  t.lastMessageAt = at
  t.version += 1
}

test('a message added to an open ticket: the list shows it with "New message" until the ticket is opened', async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addTicket({ subject: 'My booking shows cancelled' })
  t.supportSeenSeq = 1   // the first message was read already
  await page.goto('/tickets')
  const row = page.getByRole('link', { name: /CLZ-1001/ })
  await expect(row).not.toContainText('New message')
  await expect(row).toContainText('They wrote: The salon says it is fine')

  addFromApp(t, 'Also my payout for last week has not arrived', 'bookings')
  await page.reload()
  await expect(row).toContainText('New message')
  await expect(row).toContainText('They wrote: Also my payout for last week has not arrived')
  await row.click()
  await expect(page.getByText('Opened from: Customer app → My bookings')).toBeVisible()
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page.getByRole('link', { name: /CLZ-1001/ })).not.toContainText('New message')
})

test('"Move to a new ticket": asks first, then opens the new ticket; the first message has no such button', async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addTicket({ subject: 'My booking shows cancelled' })
  addFromApp(t, 'Different problem: my payout did not come', 'bookings')
  await page.goto(`/tickets/${t.id}`)
  const conversation = page.getByRole('region', { name: 'Conversation' })
  await expect(conversation.getByRole('button', { name: 'Move to a new ticket' })).toHaveCount(1)   // not on the first
  await conversation.getByRole('button', { name: 'Move to a new ticket' }).click()
  const sheet = page.getByRole('dialog', { name: 'Move this message to a new ticket?' })
  await expect(sheet).toContainText('Different problem: my payout did not come')
  await expect(sheet).toContainText('We tell them the new number by email and in their app')
  await sheet.getByRole('button', { name: 'Keep it here' }).click()
  await expect(sheet).toBeHidden()
  expect(api.movedMessages).toEqual([])

  await conversation.getByRole('button', { name: 'Move to a new ticket' }).click()
  await page.getByRole('dialog', { name: 'Move this message to a new ticket?' }).getByRole('button', { name: 'Move it' }).click()
  await expect(page.getByRole('heading', { name: 'CLZ-1002' })).toBeVisible()
  await expect(page.getByText('Moved to the new ticket CLZ-1002. They are told its number.')).toBeVisible()
  await expect(page.getByText('Opened from: Customer app → My bookings')).toBeVisible()
  expect(api.movedMessages).toEqual([{ from: 'CLZ-1001', to: 'CLZ-1002' }])
  expect(t.messages).toHaveLength(1)
})

test('moving a message on a ticket that changed meanwhile says so and shows it again', async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addTicket({ subject: 'My booking shows cancelled' })
  addFromApp(t, 'Different problem: my payout did not come', null)
  await page.goto(`/tickets/${t.id}`)
  await page.getByRole('button', { name: 'Move to a new ticket' }).click()
  t.version += 1   // someone reassigned it meanwhile
  await page.getByRole('button', { name: 'Move it' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(page.getByText('This ticket changed meanwhile. Check it again, then choose.')).toBeVisible()
  expect(api.movedMessages).toEqual([])
})

test('an older backend (no previews, no unread, no screen): the list and the ticket still work', async ({ page, context, api }) => {
  await asSupport(context, api)
  api.olderBackend = true
  const t = api.addTicket({ subject: 'My booking shows cancelled' })
  addFromApp(t, 'Also my payout', 'bookings')
  await page.goto('/tickets')
  await expect(page.getByText('My booking shows cancelled')).toBeVisible()
  await expect(page.getByText('New message')).toBeHidden()
  await page.getByText('My booking shows cancelled').click()
  await expect(page.getByText('Also my payout')).toBeVisible()
  await expect(page.getByText(/Opened from/)).toBeHidden()
})

test('round 3: only their own messages can move; "this and their later messages" moves them together; 44 px button', async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addTicket({ subject: 'My booking shows cancelled' })
  addFromApp(t, 'Someone pretending to be them', null, { unproven: true, senderVerified: false })
  addFromApp(t, 'Different problem: my payout did not come', 'bookings/sb12')
  // A photo sent from the app (files, no emailed attachments)
  addFromApp(t, 'It was due on Monday', null, {
    files: [{ id: 'f-app', contentType: 'image/jpeg', sizeBytes: 1200, name: 'payout.jpg', url: null, removed: false }],
  })
  await page.goto(`/tickets/${t.id}`)
  const conversation = page.getByRole('region', { name: 'Conversation' })
  await expect(conversation.getByRole('button', { name: 'Move to a new ticket' })).toHaveCount(2)   // not the first, not the unproven
  await expect(page.getByText('Opened from: Customer app → Booking SB12')).toBeVisible()
  const move = conversation.getByRole('button', { name: 'Move to a new ticket' }).first()
  expect((await move.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await move.click()
  const sheet = page.getByRole('dialog', { name: 'Move this message to a new ticket?' })
  await expect(sheet).not.toContainText('files')   // this one has none
  await sheet.getByLabel('This and their 1 later message').check()
  await expect(sheet).toContainText('with these messages (and their files)')   // the later one's photo from the app
  await expect(sheet).toContainText('We tell them the new number by email and in their app')
  await sheet.getByRole('button', { name: 'Move it' }).click()
  await expect(page.getByRole('heading', { name: 'CLZ-1002' })).toBeVisible()
  await expect(page.getByText('It was due on Monday')).toBeVisible()
  expect(t.messages.map((m) => m.body)).toEqual(['The salon says it is fine but the app shows cancelled.', 'Someone pretending to be them'])
})

test("round 3: a colleague's reply shows by name in the list, yours as You; a reopened ticket says when it first came in", async ({ page, context, api }) => {
  await asSupport(context, api)
  const at = new Date().toISOString()
  const mine = api.addTicket({ subject: 'Mine replied', reopenedAt: at })
  mine.messages.push({ seq: 2, direction: 'OUT', author: 'Neha Support', authorId: api.user.id, body: 'We are on it.', attachments: 0, senderVerified: true, at })
  const theirs = api.addTicket({ subject: 'Ravi replied' })
  theirs.messages.push({ seq: 2, direction: 'OUT', author: 'Ravi', authorId: 'u9', body: 'Checked with the salon.', attachments: 0, senderVerified: true, at })
  await page.goto('/tickets')
  await expect(page.getByText('You: We are on it.')).toBeVisible()
  await expect(page.getByText('Ravi: Checked with the salon.')).toBeVisible()
  await expect(page.getByRole('link', { name: /CLZ-1001/ })).toContainText(/Opened again .* · first came in /)
})

test('round 3: "Tell them yourself" lists what support must still send by hand, with its count', async ({ page, context, api }) => {
  await asSupport(context, api)
  api.addTicket({ subject: 'Moved message, no way to reach them', notAcknowledged: true })
  api.addTicket({ subject: 'All fine here' })
  await page.goto('/tickets')
  await page.getByRole('button', { name: 'Tell them yourself (1)' }).click()
  await expect(page.getByText('Moved message, no way to reach them')).toBeVisible()
  await expect(page.getByText('All fine here')).toBeHidden()
})

test('round 3: a super admin looking at a support person\'s ticket leaves "New message" for its holder', async ({ page, context, api }) => {
  await signedIn(context, api, 'SUPER_ADMIN')
  const t = api.addTicket({ subject: 'Held by Neha', assigneeId: 'u9' })
  await page.goto(`/tickets/${t.id}`)
  await expect(page.getByRole('heading', { name: 'CLZ-1001' })).toBeVisible()
  expect(t.supportSeenSeq).toBeUndefined()
})

test('Tell them yourself: resolved ones stay, the most urgent first, each with by when (red once late); Opened from names the sending app', async ({ page, context, api }) => {
  await asSupport(context, api)
  const late = api.addTicket({ subject: 'Came in two days ago' })
  late.createdAt = new Date(Date.now() - 2 * 86_400_000).toISOString()
  late.notAcknowledged = true
  late.status = 'RESOLVED'
  const soon = api.addTicket({ subject: 'Came in an hour ago' })
  soon.createdAt = new Date(Date.now() - 3_600_000).toISOString()
  soon.notAcknowledged = true
  await page.goto('/tickets?view=TO_TELL')
  // The count says how many are late, in red
  await expect(page.getByRole('button', { name: /Tell them yourself \(2 · 1 late\)/ })).toBeVisible()
  await expect(page.getByText('(2 · 1 late)')).toHaveClass(/text-bad/)
  const rows = page.getByRole('link', { name: /Came in/ })
  await expect(rows).toHaveCount(2)
  // The one already past its 24 hours first, though resolved
  await expect(rows.first()).toContainText('Came in two days ago')
  await expect(rows.first()).toContainText('Should have been told by')
  // 23 hours from now: tomorrow, with the day; between midnight and 1 am India time it is later today, without it
  await expect(rows.nth(1)).toContainText(/Tell them by (\w{3} \d{1,2} \w{3}, )?\d{1,2}:\d{2} [AP]M/)
  // A partner-app screen on a customer ticket: named from the message's own app
  addFromApp(soon, 'Also on my salon day', 'salon/time-off', { aboutApp: 'PARTNER' })
  await page.goto(`/tickets/${soon.id}`)
  await expect(page.getByText('Opened from: Partner app → Time off')).toBeVisible()
})
