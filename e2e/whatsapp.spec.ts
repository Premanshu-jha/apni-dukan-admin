import { expect, signedIn, test } from './helpers'
import { MockApi } from './mockApi'
import type { BrowserContext } from '@playwright/test'

/** Signed in as a support person (an ADMIN with the SUPPORT designation). */
async function asSupport(context: BrowserContext, api: MockApi) {
  await signedIn(context, api, 'ADMIN')
  api.user = { ...api.user, designation: 'SUPPORT', name: 'Neha Support' }
  api.team = api.team.map((m) => (m.userId === api.user.id ? { ...m, designation: 'SUPPORT', pincodes: [], name: 'Neha Support' } : m))
}

const now = () => new Date().toISOString()

test('a WhatsApp ticket from a number with no account shows the number in the list and on the ticket', async ({ page, context, api }) => {
  await asSupport(context, api)
  api.addWhatsAppTicket({ subject: 'Booking cancelled by itself', message: 'मेरी बुकिंग कैंसल हो गई' })
  await page.goto('/tickets')
  const row = page.getByRole('link', { name: /Booking cancelled by itself/ })
  await expect(row).toContainText('WhatsApp')
  await expect(row).toContainText('Ravi K · +91 90000 00777')
  await expect(row).toContainText('Due by')
  await row.click()
  await expect(page.getByRole('heading', { name: 'CLZ-1001' })).toBeVisible()
  await expect(page.getByRole('link', { name: '+91 90000 00777' })).toHaveAttribute('href', 'tel:+919000000777')
  await expect(page.getByText('no Clozest account uses this number', { exact: false })).toBeVisible()
  await expect(page.getByText('Ravi K · ', { exact: false }).first()).toContainText('on WhatsApp')
  await expect(page.getByText('Matched by WhatsApp number only')).toHaveCount(0)   // a guest: no profile matched
  await expect(page.getByText('"Got it" message', { exact: false })).toHaveCount(0)   // delivered: nothing to act on
})

test("an account holder's WhatsApp ticket says the profile was matched by the number only", async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addWhatsAppTicket({ requesterId: 'c1', requester: 'Ravi Customer', profile: [{ order: 10, title: 'Account', lines: ['Name: Ravi Customer', 'Phone: 9000000777'] }] })
  await page.goto(`/tickets/${t.id}`)
  await expect(page.getByText('Matched by WhatsApp number only')).toBeVisible()
  await expect(page.getByLabel('Your reply (sent on WhatsApp)')).toBeVisible()
})

test('a reply to a WhatsApp ticket goes on WhatsApp, with files even without an account', async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addWhatsAppTicket()
  await page.goto(`/tickets/${t.id}`)
  await page.locator('#ticket-reply').focus()
  await expect(page.getByText('other files (up to 10 MB) as documents', { exact: false })).toBeVisible()
  await page.locator('#reply-files').setInputFiles({ name: 'refund.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 x') })
  await expect(page.getByRole('list', { name: 'Files to send' }).getByText(/Attached/)).toBeVisible()
  await page.getByLabel('Your reply (sent on WhatsApp)').fill('Here is your refund receipt.')
  await page.getByRole('button', { name: 'Send reply' }).click()
  await expect(page.getByText('Sent. They get your reply and the files on WhatsApp.')).toBeVisible()
  await expect(page.getByText('WhatsApp file refund.pdf: sending')).toBeVisible()
  expect(api.replies).toEqual([{ id: t.id, body: 'Here is your refund receipt.', resolve: false }])
})

test('delivered and read show under the reply', async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addWhatsAppTicket()
  t.messages.push({ seq: 2, direction: 'OUT', author: 'Neha Support', body: 'Checked.', attachments: 0, senderVerified: true, at: now(), files: [] })
  t.messages.push({ seq: 3, direction: 'OUT', author: 'Neha Support', body: 'Refunded.', attachments: 0, senderVerified: true, at: now(), files: [] })
  t.whatsapp!.deliveries.push({ id: 'd7', kind: 'REPLY', fileId: null, status: 'DELIVERED', error: null, sentAt: now(), messageSeq: 2 })
  t.whatsapp!.deliveries.push({ id: 'd8', kind: 'REPLY', fileId: null, status: 'READ', error: null, sentAt: now(), messageSeq: 3 })
  await page.goto(`/tickets/${t.id}`)
  await expect(page.getByText('WhatsApp: delivered')).toBeVisible()
  await expect(page.getByText('WhatsApp: read')).toBeVisible()
})

test('a resolved WhatsApp ticket says the reply goes on WhatsApp and opens it again', async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addWhatsAppTicket({ status: 'RESOLVED' })
  await page.goto(`/tickets/${t.id}`)
  await expect(page.getByLabel('Reply (sent on WhatsApp; opens it again)')).toBeVisible()
})

test("after an account's phone changed, a WhatsApp ticket's reply is emailed", async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addWhatsAppTicket({ requesterId: 'c1', requester: 'Ravi Customer', requesterEmail: 'ravi@gmail.com' })
  t.whatsapp!.notTheirs = true
  await page.goto(`/tickets/${t.id}`)
  await expect(page.getByLabel('Your reply (shown in their app and emailed)')).toBeVisible()
})

test('outside the 24-hour window the reply box says the template goes first, or that it waits without one', async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addWhatsAppTicket({ hoursAgo: 30 })
  await page.goto(`/tickets/${t.id}`)
  // Closed, the box still says how the reply goes, in one short line
  await expect(page.getByTestId('reply-closed-note')).toHaveText(`No WhatsApp from them in 24 hours: it sends "We replied to ${t.number}" first.`)
  await page.locator('#ticket-reply').focus()
  await expect(page.getByTestId('reply-closed-note')).toHaveCount(0)
  await expect(page.getByText(`WhatsApp first sends "We replied to ${t.number}"`, { exact: false })).toBeVisible()
  await page.getByLabel('Your reply (sent on WhatsApp)').fill('Sorry for the wait.')
  await page.getByRole('button', { name: 'Send reply' }).click()
  await expect(page.getByText('WhatsApp: waiting for them to tap "Show reply" or write')).toBeVisible()

  const t2 = api.addWhatsAppTicket({ hoursAgo: 30, templateReady: false })
  await page.goto(`/tickets/${t2.id}`)
  await expect(page.getByTestId('reply-closed-note')).toHaveText('No WhatsApp from them in 24 hours: your reply waits until they write again.')
  await page.locator('#ticket-reply').focus()
  await expect(page.getByText('no WhatsApp template is set up, so your reply waits until they write again', { exact: false })).toBeVisible()
  await page.getByLabel('Your reply (sent on WhatsApp)').fill('Sorry for the wait.')
  await page.getByRole('button', { name: 'Send reply' }).click()
  await expect(page.getByText('WhatsApp: waiting until they write again')).toBeVisible()
})

test('a message not delivered says why in plain words and goes again with Try again; offline says so', async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addWhatsAppTicket()
  t.messages.push({ seq: 2, direction: 'OUT', author: 'Neha Support', body: 'We are checking.', attachments: 0, senderVerified: true, at: now(), files: [] })
  t.whatsapp!.deliveries.push({ id: 'd9', kind: 'REPLY', fileId: null, status: 'FAILED', error: 'HTTP_503', sentAt: null, messageSeq: 2 })
  await page.goto(`/tickets/${t.id}`)
  await expect(page.getByText("One WhatsApp message to them wasn't delivered. Use Try again below it, or call +91 90000 00777.")).toBeVisible()
  await expect(page.getByText('WhatsApp: not delivered: WhatsApp was down or busy')).toBeVisible()
  await expect(page.getByText('HTTP_503', { exact: true })).toBeVisible()   // the code, small, after the words
  // Offline: its own message, nothing changes
  api.offline = true
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText("You're offline: tap Try again when you're back.")).toBeVisible()
  api.offline = false
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText('Sending it again on WhatsApp.')).toBeVisible()
  await expect(page.getByText('WhatsApp: sending')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0)
})

test('a send that kept stopping before WhatsApp answered (NO_OUTCOME) says so, not "refused", with Try again', async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addWhatsAppTicket()
  t.messages.push({ seq: 2, direction: 'OUT', author: 'Neha Support', body: 'We are checking.', attachments: 0, senderVerified: true, at: now(), files: [] })
  t.whatsapp!.deliveries.push({ id: 'dn', kind: 'REPLY', fileId: null, status: 'FAILED', error: 'NO_OUTCOME', sentAt: null, messageSeq: 2 })
  await page.goto(`/tickets/${t.id}`)
  await expect(page.getByText('WhatsApp: not delivered: Sending kept stopping before WhatsApp answered: tap Try again')).toBeVisible()
  await expect(page.getByText('NO_OUTCOME', { exact: true })).toBeVisible()
  await expect(page.getByText('WhatsApp refused it', { exact: false })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(1)
})

test('two not delivered: the banner counts them; a template not approved and an expired reply say so', async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addWhatsAppTicket()
  t.messages.push({ seq: 2, direction: 'OUT', author: 'Neha Support', body: 'One.', attachments: 0, senderVerified: true, at: now(), files: [] })
  t.whatsapp!.deliveries.push({ id: 'da', kind: 'REPLY', fileId: null, status: 'FAILED', error: 'TEMPLATE_META_132001', sentAt: null, messageSeq: 2 })
  t.whatsapp!.deliveries.push({ id: 'db', kind: 'REPLY', fileId: null, status: 'FAILED', error: 'META_131026', sentAt: null, messageSeq: 2 })
  t.whatsapp!.deliveries.push({ id: 'dc', kind: 'REPLY', fileId: null, status: 'EXPIRED', error: 'HELD_TOO_LONG', sentAt: null, messageSeq: 2 })
  await page.goto(`/tickets/${t.id}`)
  await expect(page.getByText("2 WhatsApp messages to them weren't delivered. Use Try again below each, or call +91 90000 00777.")).toBeVisible()
  await expect(page.getByText('WhatsApp: not delivered: Template not approved')).toBeVisible()
  await expect(page.getByText("WhatsApp: not delivered: This number can't get WhatsApp messages: call them")).toBeVisible()
  await expect(page.getByText("WhatsApp: expired: they didn't write for 7 days")).toBeVisible()
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(3)
})

test('what the owner typed in the WhatsApp Business app shows as the owner, from the app', async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addWhatsAppTicket()
  t.messages.push({ seq: 2, direction: 'OUT', author: 'Owner, from the WhatsApp Business app', body: 'Hi Ravi, Prem here.', attachments: 0, senderVerified: true, at: now(), files: [], whatsapp: true })
  await page.goto(`/tickets/${t.id}`)
  await expect(page.getByText('Owner, from the WhatsApp Business app · ', { exact: false })).toBeVisible()
  await expect(page.getByText('Owner, from the WhatsApp Business app (support)', { exact: false })).toHaveCount(0)
})

test("\"Don't WhatsApp them\": a guest's reply box goes, saying to call; allowed again it comes back", async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addWhatsAppTicket()
  await page.goto(`/tickets/${t.id}`)
  await page.getByRole('button', { name: "Don't WhatsApp them" }).click()
  await expect(page.getByText("Marked \"Don't WhatsApp\". Replies go only in their app, or call them.")).toBeVisible()
  await expect(page.getByText('They asked not to get WhatsApp messages from us and have no Clozest app: call them on +91 90000 00777.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Send reply' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Allow WhatsApp again' }).click()
  await expect(page.getByLabel('Your reply (sent on WhatsApp)')).toBeVisible()
})

test('a guest asks to be forgotten: a confirmation, then their number and words are gone', async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addWhatsAppTicket({ message: 'My address is 12 MG Road' })
  await page.goto(`/tickets/${t.id}`)
  await page.getByRole('button', { name: 'Forget this number' }).click()
  await expect(page.getByText('Only when they asked us to delete their data.', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Forget it' }).click()
  await expect(page.getByText('Their number, words and files are removed. The ticket number and dates stay.')).toBeVisible()
  await expect(page.getByText('My address is 12 MG Road')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'CLZ-1001' })).toBeVisible()
})

test('the grievance promise: overdue and due-soon filters with counts, due by and not acknowledged', async ({ page, context, api }) => {
  await asSupport(context, api)
  const old = api.addWhatsAppTicket({ subject: 'Old complaint', createdAt: new Date(Date.now() - 8 * 86_400_000).toISOString(), notAcknowledged: true })
  api.addTicket({ subject: 'Six days old', createdAt: new Date(Date.now() - 6 * 86_400_000).toISOString() })
  api.addTicket({ subject: 'New one' })
  await page.goto('/tickets')
  await expect(page.getByRole('button', { name: 'Overdue (1)' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Due soon (1)' })).toBeVisible()
  await page.getByRole('button', { name: 'Overdue (1)' }).click()
  const row = page.getByRole('link', { name: /Old complaint/ })
  await expect(row).toContainText('Overdue since')
  await expect(row).toContainText('Not acknowledged')
  await expect(page.getByText('New one')).toHaveCount(0)
  await page.getByRole('button', { name: 'Due soon (1)' }).click()
  await expect(page.getByText('Six days old')).toBeVisible()
  // Not acknowledged on WhatsApp: the backend's "Got it" clears it, so there's no "I've sent the acknowledgement"
  await page.goto(`/tickets/${old.id}`)
  await expect(page.getByRole('heading', { name: old.number })).toBeVisible()
  await expect(page.getByRole('button', { name: "I've sent the acknowledgement" })).toHaveCount(0)
})

test('WhatsApp disconnected shows a banner; a super admin sees events given up on and queues them again', async ({ page, context, api }) => {
  await signedIn(context, api, 'SUPER_ADMIN')
  api.whatsappDisconnectedAt = new Date().toISOString()
  api.whatsappFailedEvents = 2
  await page.goto('/tickets')
  await expect(page.getByText('WhatsApp disconnected', { exact: false })).toContainText('open the WhatsApp Business app on the support phone and reconnect')
  await expect(page.getByText("2 WhatsApp messages couldn't be read", { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Queue again' }).click()
  await expect(page.getByText('2 queued again.')).toBeVisible()
})

test('WhatsApp switched off on the server: a guest ticket has no reply box and says to call', async ({ page, context, api }) => {
  await asSupport(context, api)
  api.whatsappOff = true
  const t = api.addWhatsAppTicket()
  await page.goto(`/tickets/${t.id}`)
  await expect(page.getByText("They wrote on WhatsApp, which is switched off on the server, so a reply can't reach them. Call them on +91 90000 00777.")).toBeVisible()
  await expect(page.getByRole('button', { name: 'Send reply' })).toHaveCount(0)
  await expect(page.getByText('WhatsApp disconnected', { exact: false })).toHaveCount(0)
})

test('an older backend (before WhatsApp): the screen works as before, by email', async ({ page, context, api }) => {
  await asSupport(context, api)
  api.olderBackend = true
  const t = api.addTicket({ subject: 'From an older server' })
  await page.goto('/tickets')
  const row = page.getByRole('link', { name: /From an older server/ })
  await expect(row).not.toContainText('Due by')
  await row.click()
  await expect(page.getByLabel('Your reply (shown in their app and emailed)')).toBeVisible()
  await expect(page.getByText('Matched by WhatsApp number only')).toHaveCount(0)
  expect(t.id).toBe('t1001')
})

test('a WhatsApp number is found by the search', async ({ page, context, api }) => {
  await asSupport(context, api)
  api.addWhatsAppTicket({ subject: 'Found by number' })
  api.addTicket({ subject: 'Someone else' })
  await page.goto('/tickets?q=9000000777')
  await expect(page.getByText('Found by number')).toBeVisible()
  await expect(page.getByText('Someone else')).toHaveCount(0)
})

test('on a 360 px phone a WhatsApp ticket fits: the number and the delivery line wrap', async ({ page, context, api }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await asSupport(context, api)
  const t = api.addWhatsAppTicket({ requester: 'Venkata Satya Narayana Murthy Garu (Hyderabad)' })
  t.whatsapp!.deliveries[0] = { id: 'd0', kind: 'ACK', fileId: null, status: 'FAILED', error: 'META_131026', sentAt: null }
  await page.goto(`/tickets/${t.id}`)
  await expect(page.getByText("\"Got it\" message: not delivered: This number can't get WhatsApp messages: call them")).toBeVisible()
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
  expect(overflow).toBe(false)
})
