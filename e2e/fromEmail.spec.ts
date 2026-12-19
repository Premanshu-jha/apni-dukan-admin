import { expect, signedIn, test } from './helpers'
import type { MockApi } from './mockApi'
import type { BrowserContext, Page } from '@playwright/test'

/** "New ticket by hand" (TicketService.fromEmail): the form, and how the ticket says a reply reaches them. */

async function asSupport(context: BrowserContext, api: MockApi) {
  await signedIn(context, api, 'ADMIN')
  api.user = { ...api.user, designation: 'SUPPORT', name: 'Neha Support' }
  api.team = api.team.map((m) => (m.userId === api.user.id ? { ...m, designation: 'SUPPORT', pincodes: [], name: 'Neha Support' } : m))
}

async function openForm(page: Page) {
  await page.goto('/tickets')
  await page.getByRole('link', { name: /New ticket by hand/ }).click()
  await expect(page.getByRole('heading', { name: 'New ticket by hand' })).toBeVisible()
}

/** "yyyy-MM-ddTHH:mm" in India time, `ms` ago: what "When it came in" takes. */
function istInput(ms: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(Date.now() - ms))
  const v = (t: string) => parts.find((x) => x.type === t)!.value
  return `${v('year')}-${v('month')}-${v('day')}T${v('hour')}:${v('minute')}`
}

const HOUR = 3600_000

async function fill(page: Page, f: { email: string; phone?: string; confirmed?: boolean; name: string; subject?: string; message: string; arrived?: string }) {
  await page.getByLabel('Their email address').fill(f.email)
  await page.getByLabel('When it came in (India time)').fill(f.arrived ?? istInput(HOUR))
  if (f.phone !== undefined) await page.getByLabel('Their mobile number (if they gave one)').fill(f.phone)
  if (f.confirmed) await page.getByLabel("I've confirmed this is their own number").check()
  await page.getByLabel('Their name').fill(f.name)
  if (f.subject !== undefined) await page.getByLabel('Subject (optional)').fill(f.subject)
  await page.getByLabel('What they said').fill(f.message)
}

const fromEmailCalls = (api: MockApi) => api.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/admin/tickets/from-email'))

test('each field is checked before anything is sent, in plain words', async ({ page, context, api }) => {
  await asSupport(context, api)
  await openForm(page)
  await page.getByRole('button', { name: 'Create ticket' }).click()
  await expect(page.getByText('Type their email address or their mobile number (at least one).')).toBeVisible()
  await expect(page.getByText('Type their name.')).toBeVisible()
  await expect(page.getByText('Type what they said, or paste the email.')).toBeVisible()
  await expect(page.getByText('Type when it came in: the date and time of the call, letter or email.')).toBeVisible()
  // Not in the future, at most 7 days back
  await page.getByLabel('When it came in (India time)').fill(istInput(-2 * HOUR))
  await expect(page.getByText("That's in the future: type when it came in.")).toBeVisible()
  await page.getByLabel('When it came in (India time)').fill(istInput(8 * 24 * HOUR))
  await expect(page.getByText("That's more than 7 days ago: answer them directly instead.")).toBeVisible()
  await page.getByLabel('Their email address').fill('vikram@gmail.com, v2@gmail.com')
  await page.getByLabel('Their mobile number (if they gave one)').fill('12345')
  await expect(page.getByText('Type only the address, like name@gmail.com (not their name or two addresses).')).toBeVisible()
  await expect(page.getByText("That isn't an Indian mobile number: check the 10 digits, or leave it empty.")).toBeVisible()
  await page.getByRole('button', { name: 'Create ticket' }).click()
  await expect(page.getByText('Check the fields marked in red.')).toBeVisible()
  expect(fromEmailCalls(api)).toHaveLength(0)
})

test('a sender copied from the inbox fills name and address, and a call is dated with one tap', async ({ page, context, api }) => {
  await asSupport(context, api)
  await openForm(page)
  await page.getByLabel('Their email address').fill('"లక్ష్మీ ప్రసన్న" <l.prasanna@gmail.com>')
  await expect(page.getByLabel('Their email address')).toHaveValue('l.prasanna@gmail.com')
  await expect(page.getByLabel('Their name')).toHaveValue('లక్ష్మీ ప్రసన్న')
  await page.getByRole('button', { name: 'It came just now' }).click()
  await page.getByLabel('What they said').fill('My booking was cancelled.')
  await page.getByRole('button', { name: 'Create ticket' }).click()
  await expect(page.getByText("Ticket CLZ-1001 made. It's yours.")).toBeVisible()
  const sent = fromEmailCalls(api)[0].body as Record<string, unknown>
  expect(sent).toMatchObject({ email: 'l.prasanna@gmail.com', name: 'లక్ష్మీ ప్రసన్న' })
  expect(Date.now() - new Date(String(sent.arrivedAt)).getTime()).toBeLessThan(2 * 60_000)
})

test('an email with no phone: a ticket of yours from when it arrived, acknowledged by hand, answered by hand', async ({ page, context, api }) => {
  await asSupport(context, api)
  await openForm(page)
  await fill(page, { email: '  Vikram.S@Gmail.com ', name: 'Vikram S', message: 'The barber cut my hair too short.\nI want a refund.', arrived: istInput(3 * HOUR) })
  await page.getByRole('button', { name: 'Create ticket' }).click()
  await expect(page.getByRole('heading', { name: 'CLZ-1001' })).toBeVisible()
  await expect(page.getByText("Ticket CLZ-1001 made. It's yours.")).toBeVisible()
  const sent = fromEmailCalls(api)[0].body as Record<string, unknown>
  expect(sent).toMatchObject({ email: 'Vikram.S@Gmail.com', phone: null, phoneConfirmed: false, name: 'Vikram S', subject: '' })
  expect(String(sent.requestId)).toMatch(/^[0-9a-f-]{36}$/)
  // The arrival is the ticket's start (to the minute), shown on it
  expect(Math.abs(new Date(String(sent.arrivedAt)).getTime() - (Date.now() - 3 * HOUR))).toBeLessThan(2 * 60_000)
  expect(api.tickets[0].createdAt).toBe(sent.arrivedAt)
  await expect(page.getByText(/Made by hand · Came in /)).toBeVisible()
  await expect(page.getByText(/^Not acknowledged: send the acknowledgement by /)).toBeVisible()
  // The acknowledgement to copy: the number and the day it will be resolved by
  await expect(page.getByTestId('manual-ack-en')).toContainText("opened ticket CLZ-1001. We'll resolve it by ")
  // For a call or a letter: the same without "reply to this email"
  await expect(page.getByTestId('manual-ack-call-en')).toContainText("opened ticket CLZ-1001. We'll resolve it by ")
  await expect(page.getByTestId('manual-ack-call-en')).not.toContainText('reply')
  await expect(page.getByRole('button', { name: 'Copy for a call or letter' })).toBeVisible()
  await expect(page.getByText('Nothing reaches them from here: answer them yourself (email vikram.s@gmail.com), then keep your answer on the ticket.')).toBeVisible()
  await expect(page.getByText(/not proven|support Gmail/)).toHaveCount(0)
  await page.getByLabel('Your reply (kept here: you send it yourself)').fill('We have refunded ₹200 to your card.')
  await page.getByRole('button', { name: 'Send reply' }).click()
  await expect(page.getByText('Kept on the ticket. Now send it to them yourself: email vikram.s@gmail.com.')).toBeVisible()
  // A reply kept here doesn't count as the acknowledgement: support says when they sent it
  await expect(page.getByText(/^Not acknowledged/)).toBeVisible()
  await page.getByRole('button', { name: "I've sent the acknowledgement" }).click()
  await expect(page.getByText('Marked acknowledged.')).toBeVisible()
  await expect(page.getByText(/^Not acknowledged/)).toHaveCount(0)
  await expect(page.getByRole('button', { name: "I've sent the acknowledgement" })).toHaveCount(0)
  await page.getByText('History').click()
  await expect(page.getByText(/Kept here, to send by hand \(email or call\)/)).toBeVisible()
  await expect(page.getByText(/Acknowledgement sent by Neha Support/)).toBeVisible()
})

test('a phone call: their mobile number alone is enough, answered by hand by calling them', async ({ page, context, api }) => {
  await asSupport(context, api)
  await openForm(page)
  await fill(page, { email: '', phone: '91234 56789', name: 'Ravi', message: 'He called: the salon charged him twice.' })
  await expect(page.getByText('Type their email address or their mobile number (at least one).')).toHaveCount(0)
  await page.getByRole('button', { name: 'Create ticket' }).click()
  await expect(page.getByRole('heading', { name: 'CLZ-1001' })).toBeVisible()
  expect(fromEmailCalls(api)[0].body).toMatchObject({ email: null, phone: '9123456789', phoneConfirmed: false })
  expect(api.tickets[0].requesterEmail).toBeNull()
  await expect(page.getByText('Nothing reaches them from here: answer them yourself (call +91 91234 56789), then keep your answer on the ticket.')).toBeVisible()
  await expect(page.getByLabel('Your reply (kept here: you send it yourself)')).toBeVisible()
  await expect(page.getByTestId('reply-closed-note')).toHaveText('Nothing is sent from here: you send it yourself.')
})

test("a phone typed from an email isn't linked to that account unless confirmed: nothing of the email reaches it", async ({ page, context, api }) => {
  await asSupport(context, api)
  await openForm(page)
  await fill(page, { email: 'someone@yahoo.com', phone: '98111 22233', name: 'Someone', message: 'My private complaint.' })
  await expect(page.getByLabel("I've confirmed this is their own number")).not.toBeChecked()
  await expect(page.getByText(/Off: the ticket isn't linked to any account and nothing is sent to this number/)).toBeVisible()
  await page.getByRole('button', { name: 'Create ticket' }).click()
  await expect(page.getByRole('heading', { name: 'CLZ-1001' })).toBeVisible()
  expect(fromEmailCalls(api)[0].body).toMatchObject({ phone: '9811122233', phoneConfirmed: false })
  expect(api.tickets[0].requesterId).toBeNull()
  await expect(page.getByText(/not confirmed as theirs: not linked to any account/)).toBeVisible()
  await expect(page.getByText(/Matched by/)).toHaveCount(0)
  await expect(page.getByLabel('Your reply (kept here: you send it yourself)')).toBeVisible()
  // Changing the phone clears the tick
  await openForm(page)
  await fill(page, { email: 'a@b.co', phone: '98111 22233', confirmed: true, name: 'A', message: 'Hello there' })
  await page.getByLabel('Their mobile number (if they gave one)').fill('98111 22234')
  await expect(page.getByLabel("I've confirmed this is their own number")).not.toBeChecked()
})

test("a phone that is an account's links it, matched by the number only, and the reply shows in their app", async ({ page, context, api }) => {
  await asSupport(context, api)
  await openForm(page)
  await fill(page, { email: 'someone@yahoo.com', phone: '+91 98111 22233', confirmed: true, name: 'Ravi', subject: 'Booking', message: 'My booking at Glow was cancelled.' })
  await page.getByRole('button', { name: 'Create ticket' }).click()
  await expect(page.getByRole('heading', { name: 'CLZ-1001' })).toBeVisible()
  expect(fromEmailCalls(api)[0].body).toMatchObject({ phone: '9811122233', phoneConfirmed: true })
  await expect(page.getByText('Matched by the phone number typed in only')).toBeVisible()
  api.whatsappOff = true
  await page.reload()
  await expect(page.getByLabel('Your reply (shown in their app)')).toBeVisible()
  await expect(page.getByTestId('reply-closed-note')).toHaveText('Shown in their Clozest app; nothing is emailed.')
  await page.getByLabel('Your reply (shown in their app)').focus()
  await expect(page.getByText(/They get a notification; nothing is emailed\./)).toBeVisible()
})

test('a phone that can get WhatsApp: replies go there, the template first since they never wrote', async ({ page, context, api }) => {
  await asSupport(context, api)
  await openForm(page)
  await fill(page, { email: 'ravi@gmail.com', phone: '90000 00777', confirmed: true, name: 'Ravi K', message: 'Please call me about my refund' })
  await page.getByRole('button', { name: 'Create ticket' }).click()
  await expect(page.getByRole('heading', { name: 'CLZ-1001' })).toBeVisible()
  await expect(page.getByText('Phone (typed in):')).toBeVisible()
  await expect(page.getByRole('link', { name: '+91 90000 00777' })).toHaveAttribute('href', 'tel:+919000000777')
  await expect(page.getByLabel('Your reply (sent on WhatsApp)')).toBeVisible()
  await page.getByLabel('Your reply (sent on WhatsApp)').focus()
  await expect(page.getByText(/WhatsApp first sends "We replied to CLZ-1001" with a Show reply button/)).toBeVisible()
  await expect(page.getByText(/Not acknowledged/)).toHaveCount(0)
})

test("the email's attachments go with it; a double tap and a lost answer make one ticket; typing survives a reload", async ({ page, context, api }) => {
  await asSupport(context, api)
  await openForm(page)
  await fill(page, { email: 'asha@gmail.com', name: 'Asha', message: 'Photos of the bill attached.' })
  // Leaving and coming back keeps what was typed (and the form's id)
  await page.reload()
  await expect(page.getByLabel('Their name')).toHaveValue('Asha')
  await page.locator('#from-email-files').setInputFiles({ name: 'bill.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 x') })
  await expect(page.getByText(/Attached · .* · goes when you tap Create ticket/)).toBeVisible()
  // The answer is lost: the ticket was made, the page says offline; tapping again opens the same ticket
  api.loseAnswer.add('/admin/tickets/from-email')
  await page.getByRole('button', { name: 'Create ticket' }).dblclick()
  await expect(page.getByText(/You're offline\. What you typed is kept here/)).toBeVisible()
  await page.getByRole('button', { name: 'Create ticket' }).click()
  await expect(page.getByRole('heading', { name: 'CLZ-1001' })).toBeVisible()
  expect(api.tickets).toHaveLength(1)
  const ids = new Set(fromEmailCalls(api).map((c) => (c.body as Record<string, unknown>).requestId))
  expect(ids.size).toBe(1)
  await expect(page.getByRole('link', { name: /bill\.pdf/ }).first()).toBeVisible()
  // Made: the form starts empty next time
  await page.goto('/tickets/new-from-email')
  await expect(page.getByLabel('Their name')).toHaveValue('')
})

test('a long Telugu email on a 360 px phone: nothing spills sideways and the button stays reachable', async ({ page, context, api }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await asSupport(context, api)
  await openForm(page)
  await fill(page, {
    email: 'srinivasa.venkata.subrahmanyam.long.address@example-company-mail.co.in',
    name: 'శ్రీనివాస వెంకట సుబ్రహ్మణ్యం',
    subject: 'బుకింగ్ రద్దు అయింది కానీ డబ్బు తిరిగి రాలేదు దయచేసి సహాయం చేయండి',
    message: 'నా బుకింగ్ రద్దు అయింది. '.repeat(120),
  })
  const width = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(width).toBeLessThanOrEqual(360)
  await page.getByRole('button', { name: 'Create ticket' }).click()
  await expect(page.getByRole('heading', { name: 'CLZ-1001' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})

test('an email that names an existing ticket is added to it: as their message from its own address, else as a note', async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addTicket({ assigneeId: api.user.id as string, status: 'RESOLVED' })
  await openForm(page)
  await fill(page, { email: 'RAVI@gmail.com', name: 'Ravi', subject: `Re: [${t.number}] My booking shows cancelled`, message: 'Still not fixed, please help.' })
  await expect(page.getByText(`This looks like a reply to ${t.number}`)).toBeVisible()
  await expect(page.getByRole('link', { name: t.number })).toHaveAttribute('href', `/tickets/${t.id}`)
  await page.getByRole('button', { name: `Add to ${t.number} as their message` }).click()
  await expect(page.getByRole('heading', { name: t.number })).toBeVisible()
  await expect(page.getByText(`Added to ${t.number} as their message.`)).toBeVisible()
  await expect(page.getByText(/Still not fixed, please help\./)).toBeVisible()
  // Pasted by support: their message, but its sender isn't proven
  await expect(page.getByText(/\(Pasted by support from an email: sender not proven\)/)).toBeVisible()
  await expect(page.getByText(/· sender not proven/)).toBeVisible()
  expect(t.status).toBe('OPEN')
  expect(api.tickets).toHaveLength(1)   // no new ticket
  // From another address: kept as support's internal note
  await openForm(page)
  await fill(page, { email: 'stranger@gmail.com', name: 'Stranger', subject: '', message: `I am also writing about clz ${t.number.slice(4)}.` })
  await page.getByRole('button', { name: `Add to ${t.number} as their message` }).click()
  await expect(page.getByText(`Added to ${t.number} as an internal note: it came from another address than the ticket's.`)).toBeVisible()
  await expect(page.getByText('Internal note by Neha Support (not shown to them)')).toBeVisible()
  await expect(page.getByText(/Email from stranger@gmail\.com \(not the address on this ticket\)/)).toBeVisible()
  // A number nobody has, or one this person can't see: no warning, an ordinary new ticket
  await openForm(page)
  await fill(page, { email: 'x@gmail.com', name: 'X', subject: 'About CLZ-9999', message: 'Hello support' })
  await expect(page.getByText(/This looks like a reply to/)).toHaveCount(0)
})

test('the same form sent again with edited fields is refused, naming its ticket; it can be made a new ticket', async ({ page, context, api }) => {
  await asSupport(context, api)
  await openForm(page)
  await fill(page, { email: 'asha@gmail.com', name: 'Asha', message: 'First email.' })
  api.loseAnswer.add('/admin/tickets/from-email')
  await page.getByRole('button', { name: 'Create ticket' }).click()
  await expect(page.getByText(/You're offline\. What you typed is kept here/)).toBeVisible()
  // While "offline", the text is edited (another email pasted over it): the same form id with other words
  await page.getByLabel('What they said').fill('A different email altogether.')
  await page.getByRole('button', { name: 'Create ticket' }).click()
  await expect(page.getByText(/This form already made ticket CLZ-1001 with different details/)).toBeVisible()
  expect(api.tickets).toHaveLength(1)
  await page.getByRole('button', { name: 'Make it a new ticket' }).click()
  await page.getByRole('button', { name: 'Create ticket' }).click()
  await expect(page.getByRole('heading', { name: 'CLZ-1002' })).toBeVisible()
  expect(api.tickets).toHaveLength(2)
})
