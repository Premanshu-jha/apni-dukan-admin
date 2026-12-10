import { expect, signedIn, test } from './helpers'
import { MockApi } from './mockApi'
import type { BrowserContext } from '@playwright/test'

/** Signed in as a support person (an ADMIN with the SUPPORT designation). */
async function asSupport(context: BrowserContext, api: MockApi) {
  await signedIn(context, api, 'ADMIN')
  api.user = { ...api.user, designation: 'SUPPORT', name: 'Neha Support' }
  api.team = api.team.map((m) => (m.userId === api.user.id ? { ...m, designation: 'SUPPORT', pincodes: [], name: 'Neha Support' } : m))
}

test('a WhatsApp ticket from a number with no account shows the number in the list and on the ticket', async ({ page, context, api }) => {
  await asSupport(context, api)
  api.addWhatsAppTicket({ subject: 'Booking cancelled by itself', message: 'मेरी बुकिंग कैंसल हो गई' })
  await page.goto('/tickets')
  const row = page.getByRole('link', { name: /Booking cancelled by itself/ })
  await expect(row).toContainText('WhatsApp')
  await expect(row).toContainText('Ravi K · +91 90000 00777')
  await row.click()
  await expect(page.getByRole('heading', { name: 'CLZ-1001' })).toBeVisible()
  await expect(page.getByRole('link', { name: '+91 90000 00777' })).toHaveAttribute('href', 'tel:+919000000777')
  await expect(page.getByText('no Clozest account uses this number', { exact: false })).toBeVisible()
  await expect(page.getByText('Ravi K · ', { exact: false }).first()).toContainText('on WhatsApp')
  await expect(page.getByText('"Got it" message', { exact: false })).toHaveCount(0)   // delivered: nothing to act on
})

test('a reply to a WhatsApp ticket goes on WhatsApp, with files even without an account', async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addWhatsAppTicket()
  await page.goto(`/tickets/${t.id}`)
  await expect(page.getByText('Goes on WhatsApp as a normal message', { exact: false })).toBeVisible()
  await page.locator('#reply-files').setInputFiles({ name: 'refund.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 x') })
  await expect(page.getByRole('list', { name: 'Files to send' }).getByText(/Attached/)).toBeVisible()
  await page.getByLabel('Your reply (sent on WhatsApp)').fill('Here is your refund receipt.')
  await page.getByRole('button', { name: 'Send reply' }).click()
  await expect(page.getByText('Sent. They get your reply and the files on WhatsApp.')).toBeVisible()
  await expect(page.getByText('WhatsApp file refund.pdf: sending')).toBeVisible()
  expect(api.replies).toEqual([{ id: t.id, body: 'Here is your refund receipt.', resolve: false }])
})

test('outside the 24-hour window the reply box says the template goes first, or that it waits without one', async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addWhatsAppTicket({ hoursAgo: 30 })
  await page.goto(`/tickets/${t.id}`)
  await expect(page.getByText(`WhatsApp first sends "We replied to ${t.number}"`, { exact: false })).toBeVisible()
  await page.getByLabel('Your reply (sent on WhatsApp)').fill('Sorry for the wait.')
  await page.getByRole('button', { name: 'Send reply' }).click()
  await expect(page.getByText('WhatsApp: waiting for them to tap "Show reply" or write')).toBeVisible()

  const t2 = api.addWhatsAppTicket({ hoursAgo: 30, templateReady: false })
  await page.goto(`/tickets/${t2.id}`)
  await expect(page.getByText('no WhatsApp template is set up, so your reply waits until they write again', { exact: false })).toBeVisible()
})

test('a WhatsApp message that was not delivered says so and goes again with Try again', async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addWhatsAppTicket()
  t.messages.push({ seq: 2, direction: 'OUT', author: 'Neha Support', body: 'We are checking.', attachments: 0, senderVerified: true, at: new Date().toISOString(), files: [] })
  t.whatsapp!.deliveries.push({ id: 'd9', kind: 'REPLY', fileId: null, status: 'FAILED', error: 'HTTP_503', sentAt: null, messageSeq: 2 })
  await page.goto(`/tickets/${t.id}`)
  await expect(page.getByText("One WhatsApp message to them wasn't delivered. Use Try again below it, or call +91 90000 00777.")).toBeVisible()
  await expect(page.getByText('WhatsApp: not delivered (HTTP_503)')).toBeVisible()
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText('Sending it again on WhatsApp.')).toBeVisible()
  await expect(page.getByText('WhatsApp: sending')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0)
})

test('what the owner typed in the WhatsApp Business app shows as support, marked as from the phone app', async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addWhatsAppTicket()
  t.messages.push({ seq: 2, direction: 'OUT', author: 'Support', body: 'Hi Ravi, Prem here.', attachments: 0, senderVerified: true, at: new Date().toISOString(), files: [], whatsapp: true })
  await page.goto(`/tickets/${t.id}`)
  await expect(page.getByText('Support (support) · ', { exact: false })).toContainText('typed in the WhatsApp Business app')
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
  await expect(page.getByText('"Got it" message: not delivered (META_131026)')).toBeVisible()
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
  expect(overflow).toBe(false)
})
