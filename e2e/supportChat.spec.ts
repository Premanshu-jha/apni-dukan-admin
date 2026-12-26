import type { BrowserContext, Page } from '@playwright/test'
import { expect, signedIn, test } from './helpers'
import type { MockApi } from './mockApi'

/** What people write in the apps' support chat, on the ticket (backend round 2026-12, api.md §1). */

const NOW = new Date('2026-12-19T15:30:00Z')   // 9:00 PM in India
const at = (iso: string) => new Date(iso).toISOString()

async function asSupport(page: Page, context: BrowserContext, api: MockApi) {
  await signedIn(context, api, 'ADMIN')
  api.user = { ...api.user, name: 'Meena Rao', designation: 'SUPPORT' }
  await page.clock.setFixedTime(NOW)
}

const visit = {
  bookingId: 'b1', bookingNo: 'SB7K3Q9X', salonId: 's1', salonName: 'శ్రీ వెంకటేశ్వర బ్యూటీ పార్లర్ అండ్ హెయిర్ స్టూడియో, యాప్రాల్', startsAt: at('2026-12-12T12:00:00Z'), status: 'COMPLETED',
  barberName: 'रविशंकर प्रसाद श्रीवास्तव', bookedAt: at('2026-12-11T05:00:00Z'), startedAt: at('2026-12-12T12:41:00Z'), finishedAt: at('2026-12-12T13:10:00Z'),
}
const voice = (name: string, seconds = 21) => ({
  id: name, contentType: 'audio/webm', sizeBytes: 42_000, name: null, url: `https://photos.test/ticket-media/${name}.webm?sig=1`, downloadUrl: `https://photos.test/ticket-media/${name}.webm?save=1`, removed: false, durationSeconds: seconds,
})
const said = (seq: number, when: string, body: string, over: Record<string, unknown> = {}) => ({ seq, direction: 'IN', author: 'ఆశా రాణి', body, attachments: 0, senderVerified: true, at: at(when), files: [], ...over })

/** A problem with a salon: a voice message, an answer that solved it, and opened again four days later. */
function problem(api: MockApi) {
  api.addTicket({ subject: 'Earlier question', status: 'RESOLVED', createdAt: at('2026-11-01T05:00:00Z'), assigneeId: 'someone' })
  return api.addTicket({
    subject: 'I booked 5:30 but waited 40 minutes', requester: 'ఆశా రాణి', topic: 'SALON_PROBLEM', createdAt: at('2026-12-12T13:18:00Z'), reopenedAt: at('2026-12-17T04:00:00Z'), lastMessageAt: at('2026-12-17T04:00:00Z'),
    messages: [
      said(1, '2026-12-12T13:18:00Z', 'I booked 5:30 but waited 40 minutes', { topic: 'SALON_PROBLEM', visit }),
      said(2, '2026-12-12T13:20:00Z', '', { files: [voice('v1')] }),
      { seq: 3, direction: 'OUT', author: 'Meena Rao', body: 'Sorry about that. We called the salon.', attachments: 0, senderVerified: true, at: at('2026-12-13T05:00:00Z') },
      said(4, '2026-12-17T04:00:00Z', 'It happened again'),
    ],
    events: [
      { event: 'CREATED', actor: null, detail: 'From the customer app', at: at('2026-12-12T13:18:00Z') },
      { event: 'RESOLVED', actor: 'Meena Rao', detail: null, at: at('2026-12-13T05:00:00Z') },
      { event: 'REOPENED', actor: null, detail: 'They wrote again', at: at('2026-12-17T04:00:00Z') },
    ],
  })
}

const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)

test('a ticket from the chat: its topic, the visit and when it really started, the chat\'s lines, and the name they see (360 px, Telugu and Hindi names)', async ({ page, context, api }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await asSupport(page, context, api)
  const t = problem(api)
  await page.goto('/tickets')
  const row = page.getByRole('link', { name: /I booked 5:30/ })
  await expect(row).toContainText('Problem with a salon')
  await row.click()
  await expect(page.getByText('Problem with a salon')).toBeVisible()
  const card = page.getByRole('region', { name: 'The visit and the salon' })
  await expect(card).toContainText('శ్రీ వెంకటేశ్వర బ్యూటీ పార్లర్')
  await expect(card).toContainText('Sat 12 Dec, 5:30 PM · SB7K3Q9X')
  await expect(card).toContainText('रविशंकर प्रसाद श्रीवास्तव')
  await expect(card).toContainText('6:11 PM, 41 min late')
  await expect(card).toContainText('6:40 PM')
  // Salon pages are the field team's and super admins'
  await expect(card.getByRole('link', { name: 'Open salon' })).toHaveCount(0)
  // What support may decide about the salon's page is one tap away
  await expect(card.getByRole('link', { name: "Salon's number and page" })).toHaveAttribute('href', /\/salon-checks\/salon\//)
  await expect(page.getByTestId('chat-line')).toHaveText([
    'New request CLZ-1002 · Sat 12 Dec, 6:48 PM',
    'Solved by Meena Rao · Sun 13 Dec, 10:30 AM',
    'Opened again: they wrote again · Thu 17 Dec, 9:30 AM',
  ])
  // The order on the screen: the answer, Solved, Opened again, their message
  const talk = await page.getByRole('region', { name: 'Conversation' }).innerText()
  const places = ['We called the salon', 'Solved by', 'Opened again', 'It happened again'].map((x) => talk.indexOf(x))
  expect([...places].sort((a, b) => a - b)).toEqual(places)
  await page.getByLabel(/Your reply/).focus()
  // A short phone has the name only on the messages; a taller one also under the box
  await expect(page.getByTestId('shown-as')).toBeHidden()
  await expect(page.getByText('they see "Clozest support · Meena"')).toBeVisible()
  expect(await noSidewaysScroll(page)).toBe(true)
  expect(api.calledTimes('GET', `/api/v1/admin/tickets/${t.id}/messages`)).toBe(0)
  await page.setViewportSize({ width: 360, height: 800 })
  await page.getByLabel(/Your reply/).focus()
  await expect(page.getByTestId('shown-as')).toHaveText('In their chat it says: Clozest support · Meena')
})

test('a super admin opens the salon from the visit', async ({ page, context, api }) => {
  await signedIn(context, api)
  const t = problem(api)
  await page.goto(`/tickets/${t.id}`)
  await expect(page.getByRole('link', { name: 'Open salon' })).toHaveAttribute('href', '/shops/s1')
})

test('a voice message plays in the page and keeps playing while the ticket is read again; one that fails can be downloaded', async ({ page, context, api }) => {
  await asSupport(page, context, api)
  const t = problem(api)
  t.messages.push(said(5, '2026-12-17T04:01:00Z', '', { files: [voice('broken', 125)] }))
  await page.goto(`/tickets/${t.id}`)
  const player = page.getByRole('group', { name: 'Voice message, 21 seconds' })
  await expect(player).toContainText('0:21')
  expect(api.ticketFiles.heard).toEqual([])
  await player.getByRole('button', { name: 'Play' }).click()
  await expect(player.getByRole('button', { name: 'Pause' })).toBeVisible()
  await expect(player).toContainText(/0:0[1-9] \/ 0:21/)
  // The ticket is read again with another link to the same recording
  ;(t.messages[1].files as Array<{ url: string }>)[0].url = 'https://photos.test/ticket-media/v1.webm?sig=2'
  const reads = api.calledTimes('GET', `/api/v1/admin/tickets/${t.id}`)
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
  await expect.poll(() => api.calledTimes('GET', `/api/v1/admin/tickets/${t.id}`), { timeout: 20_000 }).toBeGreaterThan(reads)
  await expect(player.getByRole('button', { name: 'Pause' })).toBeVisible()
  expect(api.ticketFiles.heard.some((h) => h.includes('sig=2'))).toBe(false)

  const second = page.getByRole('group', { name: 'Voice message, 2 minutes 5 seconds' })
  await second.getByRole('button', { name: 'Play' }).click()
  await expect(second.getByRole('alert')).toContainText("It couldn't be played here")
  await expect(second.getByRole('link', { name: 'download it' })).toHaveAttribute('href', /broken\.webm\?save=1/)
  await expect(player.getByRole('button', { name: 'Play' })).toBeVisible()
})

/** 250 messages, a minute apart. */
function long(api: MockApi) {
  return api.addTicket({
    requester: 'ఆశా రాణి', createdAt: at('2026-12-18T05:00:00Z'),
    messages: Array.from({ length: 250 }, (_, i) => said(i + 1, new Date(Date.parse('2026-12-18T05:00:00Z') + i * 60_000).toISOString(), `Message number ${i + 1}.`)),
  })
}

test('"Show older messages": 100 at a time up to the first, what was on screen stays in place, and a failed try can be repeated', async ({ page, context, api }) => {
  await asSupport(page, context, api)
  const t = long(api)
  await page.goto(`/tickets/${t.id}`)
  const talk = page.getByRole('region', { name: 'Conversation' })
  await expect(talk.getByText('Message number 151.')).toBeAttached()
  await expect(talk.getByText('Message number 150.')).toHaveCount(0)
  const more = page.getByRole('button', { name: 'Show older messages' })

  api.failOnce.set('/messages', { status: 400, code: 'BAD', message: 'Something broke.' })
  await more.click()
  await expect(page.getByText(/Couldn't load older messages/)).toBeVisible()

  const first = talk.getByText('Message number 151.')
  await more.scrollIntoViewIfNeeded()
  const before = (await first.boundingBox())!.y
  await more.click()
  await expect(talk.getByText('Message number 51.')).toBeAttached()
  expect(Math.abs((await first.boundingBox())!.y - before)).toBeLessThan(4)
  await expect(page.getByText(/Couldn't load older messages/)).toHaveCount(0)
  await more.click()
  await expect(talk.getByText('Message number 1.', { exact: true })).toBeAttached()
  await expect(more).toHaveCount(0)
  expect(await talk.getByText(/^Message number \d+\.$/).count()).toBe(250)
  expect(api.calls.filter((c) => c.path.includes('/messages?')).map((c) => c.path.split('?')[1])).toEqual(['before=151', 'before=151', 'before=51'])
})

test('a ticket with exactly 100 messages has nothing older to show', async ({ page, context, api }) => {
  await asSupport(page, context, api)
  const t = long(api)
  t.messages = t.messages.slice(0, 100)
  await page.goto(`/tickets/${t.id}`)
  await expect(page.getByText('Message number 1.', { exact: true })).toBeAttached()
  await expect(page.getByRole('button', { name: 'Show older messages' })).toHaveCount(0)
})

test('they write while the ticket is open: it appears by itself, what is being typed stays, and nothing from before goes', async ({ page, context, api }) => {
  test.setTimeout(70_000)
  await asSupport(page, context, api)
  const t = long(api)
  t.messages = t.messages.slice(0, 100)
  await page.goto(`/tickets/${t.id}`)
  await expect(page.getByText('Message number 100.')).toBeAttached()

  // Nothing typed: a line above the box leads to it
  api.incoming(t.id, 'Are you there?')
  const line = page.getByText('New message from ఆశా రాణి.')
  await expect(line).toBeVisible({ timeout: 25_000 })
  await line.getByRole('button', { name: 'Show it' }).click()
  await expect(page.getByText('Are you there?')).toBeInViewport()
  await expect(line).toHaveCount(0)
  // The newest 100 moved on by one: the first is still there, and nothing older is offered
  await expect(page.getByText('Message number 1.', { exact: true })).toBeAttached()
  await expect(page.getByRole('button', { name: 'Show older messages' })).toHaveCount(0)

  await page.getByLabel(/Your reply/).fill('We are checking it and')
  api.incoming(t.id, 'Please hurry')
  await expect(page.getByText('They wrote again while you were typing: read it above.')).toBeVisible({ timeout: 25_000 })
  await expect(page.getByLabel(/Your reply/)).toHaveValue('We are checking it and')
  await expect(page.getByRole('button', { name: 'Send reply' })).toBeDisabled()
  await page.getByRole('button', { name: 'Show it' }).click()
  await expect(page.getByText('Please hurry')).toBeInViewport()
  await page.getByRole('button', { name: "I've read it" }).click()
  await expect(page.getByRole('button', { name: 'Send reply' })).toBeEnabled()
  await expect(page.getByLabel(/Your reply/)).toHaveValue('We are checking it and')
})

test('the list: a message of files alone says so instead of nothing', async ({ page, context, api }) => {
  await asSupport(page, context, api)
  const t = api.addTicket({ subject: 'My booking', topic: 'BOOKING', message: '' })
  t.messages[0].files = [voice('v9')]
  await page.goto('/tickets')
  const row = page.getByRole('link', { name: /CLZ-1001/ })
  await expect(row).toContainText('They sent a voice message, photo or file')
  // The backend titles a message without words by its topic: not said twice
  expect((await row.innerText()).match(/My booking/g)).toHaveLength(1)
})

test("a walk-in's visit has no booking number: its line and the About line don't end in a dot", async ({ page, context, api }) => {
  await asSupport(page, context, api)
  const walkIn = { ...visit, bookingNo: null, bookingId: 'w1' }
  const other = { ...visit, bookingNo: null, bookingId: 'w2', salonName: 'Shine Salon', startsAt: at('2026-12-10T12:00:00Z') }
  const t = api.addTicket({
    subject: 'My visit was not counted', requester: 'Asha Rani', topic: 'SALON_PROBLEM', createdAt: at('2026-12-12T13:18:00Z'), lastMessageAt: at('2026-12-12T13:20:00Z'),
    messages: [said(1, '2026-12-12T13:18:00Z', 'My visit was not counted', { topic: 'SALON_PROBLEM', visit: walkIn }), said(2, '2026-12-12T13:20:00Z', 'Also this one', { visit: other })],
  })
  await page.goto(`/tickets/${t.id}`)
  const card = page.getByRole('region', { name: 'The visit and the salon' })
  // The card shows the newest message's visit
  expect((await card.locator('p.text-muted').first().innerText()).trim()).toBe('Thu 10 Dec, 5:30 PM')
  // The first message is about another visit (the salon of the card's first): its About line
  const about = await page.getByText(/^About: /).innerText()
  expect(about.trim()).toBe('About: శ్రీ వెంకటేశ్వర బ్యూటీ పార్లర్ అండ్ హెయిర్ స్టూడియో, యాప్రాల్, Sat 12 Dec, 5:30 PM')
})

test('a visit whose customer came late and was added as a walk-in: said so, not "Cancelled by the salon"', async ({ page, context, api }) => {
  await asSupport(page, context, api)
  await page.setViewportSize({ width: 360, height: 740 })
  const t = api.addTicket({
    subject: 'My booking says cancelled', requester: 'Asha Rani', topic: 'BOOKING', createdAt: at('2026-12-12T13:18:00Z'), lastMessageAt: at('2026-12-12T13:18:00Z'),
    messages: [said(1, '2026-12-12T13:18:00Z', 'My booking says cancelled', { topic: 'BOOKING', visit: { ...visit, status: 'CANCELLED_BY_SALON', cancelReasonCode: 'CAME_LATE', startedAt: null, finishedAt: null } })],
  })
  await page.goto(`/tickets/${t.id}`)
  const card = page.getByRole('region', { name: 'The visit and the salon' })
  await expect(card.getByText('Came late, added as a walk-in')).toBeVisible()
  await expect(card.getByText('Cancelled by the salon')).toHaveCount(0)
  expect(await noSidewaysScroll(page)).toBe(true)
})

test("a missed booking: what became of \"I can't find the salon\", and whether it counts now", async ({ page, context, api }) => {
  await asSupport(page, context, api)
  await page.setViewportSize({ width: 360, height: 740 })
  const cantFind = { sentAt: at('2026-12-12T12:05:00Z'), seenAt: at('2026-12-12T12:06:00Z'), answer: null, answeredAt: null, answeredBy: null, nobodyAnswered: true, counted: false }
  const t = api.addTicket({
    subject: 'I could not find it', requester: 'Asha Rani', topic: 'BOOKING', createdAt: at('2026-12-12T13:18:00Z'), lastMessageAt: at('2026-12-12T13:18:00Z'),
    messages: [said(1, '2026-12-12T13:18:00Z', 'I could not find it', { topic: 'BOOKING', visit: { ...visit, status: 'NO_SHOW', startedAt: null, finishedAt: null, cantFind } })],
  })
  await page.goto(`/tickets/${t.id}`)
  const card = page.getByRole('region', { name: 'The visit and the salon' })
  await expect(card).toContainText('Sent at 5:35 PM. The salon had it on a screen at 5:36 PM. Nobody answered.')
  await expect(card).toContainText('Counts as missedNo')
  expect(await noSidewaysScroll(page)).toBe(true)
})
