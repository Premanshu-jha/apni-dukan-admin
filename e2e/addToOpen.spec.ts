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
function addFromApp(t: ReturnType<MockApi['addTicket']>, body: string, about: string | null) {
  const at = new Date().toISOString()
  t.messages.push({ seq: t.messages.length + 1, direction: 'IN', author: t.requester, body, attachments: 0, senderVerified: true, at, about })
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

  addFromApp(t, 'Also my payout for last week has not arrived', 'subscription')
  await page.reload()
  await expect(row).toContainText('New message')
  await expect(row).toContainText('They wrote: Also my payout for last week has not arrived')
  await row.click()
  await expect(page.getByText('Opened from: subscription')).toBeVisible()
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page.getByRole('link', { name: /CLZ-1001/ })).not.toContainText('New message')
})

test('"Move to a new ticket": asks first, then opens the new ticket; the first message has no such button', async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addTicket({ subject: 'My booking shows cancelled' })
  addFromApp(t, 'Different problem: my payout did not come', 'subscription')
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
  await expect(page.getByText('Opened from: subscription')).toBeVisible()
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
  addFromApp(t, 'Also my payout', 'subscription')
  await page.goto('/tickets')
  await expect(page.getByText('My booking shows cancelled')).toBeVisible()
  await expect(page.getByText('New message')).toBeHidden()
  await page.getByText('My booking shows cancelled').click()
  await expect(page.getByText('Also my payout')).toBeVisible()
  await expect(page.getByText(/Opened from/)).toBeHidden()
})
