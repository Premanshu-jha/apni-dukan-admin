import { expect, signedIn, test } from './helpers'
import { PHOTOS, type MockApi } from './mockApi'

/* Salons' own cards: what customers told us about, take off and put back, and what a person must decide. */

const HOUR = 3_600_000
const at = (hoursAgo: number) => new Date(Date.now() - hoursAgo * HOUR).toISOString()
const PHOTO = `${PHOTOS}/card.png`

function card(api: MockApi, over: Record<string, unknown> = {}) {
  const c = {
    id: 'card1', shopId: 'shop-a', salonName: 'శ్రీ వెంకటేశ్వర బ్యూటీ పార్లర్ అండ్ హెయిర్ స్టూడియో', shopCode: 1042, kind: 'NEXT_VISIT', design: 0, line: null,
    words: 'Half price for friends this week', photoUrl: PHOTO, madeWithAi: false,
    link: null,
    current: true, on: true, createdAt: at(72), takenOff: null, reports: 2, lastReportAt: at(1), ...over,
  }
  api.cards.push(c)
  return c
}

const fits = () => document.documentElement.scrollWidth <= innerWidth

test('support: the reported list, a take-off with its reason, and Undo', async ({ page, context, api }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  card(api)
  await signedIn(context, api, 'ADMIN')
  api.user = { ...api.user, designation: 'SUPPORT' }
  await page.goto('/more')
  const link = page.getByRole('link', { name: /Salon cards/ })
  await expect(link).toContainText('1 to look at')
  await link.click()
  const list = page.getByRole('list', { name: 'Reported cards' })
  await expect(list).toContainText('2 reports')
  await expect(list).toContainText('Half price for friends this week')
  // Reported: covered, and nothing of it loads before the tap
  await expect(list.getByRole('img', { name: 'Card photo' })).toHaveCount(0)
  expect(await page.evaluate(fits)).toBe(true)
  await list.getByRole('button', { name: 'Show Card photo' }).click()
  await expect(list.getByRole('img', { name: 'Card photo' })).toBeAttached()

  await page.getByRole('button', { name: /^Take off:/ }).click()
  const sheet = page.getByRole('dialog')
  await expect(sheet.getByRole('button', { name: 'Take it off' })).toBeDisabled()
  await sheet.getByRole('radio', { name: "The words aren't right to show" }).check()
  await sheet.getByRole('button', { name: 'Take it off' }).click()
  await expect(page.getByText(/card taken off\. The owner is told why\./)).toBeVisible()
  await expect(page.getByText('Nothing reported')).toBeVisible()
  expect(api.calls.filter((c) => c.path.endsWith('/take-off')).map((c) => c.body)).toEqual([{ reason: 'WORDS' }])

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText(/put back\. The owner isn't told/)).toBeVisible()
  await expect(page.getByRole('list', { name: 'Reported cards' })).toBeVisible()
})

test('a colleague already took it off: said, nothing sent', async ({ page, context, api }) => {
  const c = card(api)
  await signedIn(context, api)
  await page.goto('/salon-cards')
  await page.getByRole('button', { name: /^Take off:/ }).click()
  c.takenOff = { at: at(0), reason: 'PICTURE' } as never
  await page.getByRole('radio', { name: 'It is against our rules for cards' }).check()
  await page.getByRole('button', { name: 'Take it off' }).click()
  await expect(page.getByText(/someone else had already taken this card off \(The picture isn't right to show\)/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0)
  expect(api.calls.filter((x) => x.path.endsWith('/take-off'))).toHaveLength(0)
})

test("a salon's cards: put back, marked as made with AI, and only the reasons the card has", async ({ page, context, api }) => {
  card(api, { takenOff: { at: at(3), reason: 'LINK' } })
  card(api, { id: 'card2', kind: 'BIRTHDAY', design: 6, line: 'WARM', words: null, photoUrl: null, link: null, reports: 0, lastReportAt: null })
  await signedIn(context, api)
  await page.goto('/salon-cards/salon/shop-a')
  const items = page.getByRole('list', { name: "This salon's cards" }).getByRole('listitem')
  await expect(items).toHaveCount(2)
  await expect(items.first()).toContainText("The video or page it links to isn't right to show")
  await expect(items.nth(1)).toContainText('Warm wishes')

  await items.nth(1).getByRole('button', { name: /^Take off:/ }).click()
  await expect(page.getByRole('dialog').getByRole('radio')).toHaveCount(1)
  await page.getByRole('button', { name: 'Keep it' }).click()

  await items.first().getByRole('button', { name: /^Put back:/ }).click()
  await page.getByRole('button', { name: 'Yes, put it back' }).click()
  await expect(page.getByText(/put back\./)).toBeVisible()

  await items.first().getByRole('button', { name: /^Mark as made with AI:/ }).click()
  await page.getByRole('button', { name: 'Yes, mark it' }).click()
  await expect(items.first()).toContainText('Made with AI')
})

test('failed to load, then tried again; a take-off with no network keeps the reason chosen', async ({ page, context, api }) => {
  card(api)
  api.failOnce.set('/salon-cards/reported', { status: 500, code: 'INTERNAL', message: 'Something broke.' })
  await signedIn(context, api)
  await page.goto('/salon-cards')
  // The list reads again by itself once; a second failure would show the button
  const again = page.getByRole('button', { name: 'Try again' })
  const take = page.getByRole('button', { name: /^Take off:/ })
  await expect(again.or(take)).toBeVisible({ timeout: 10_000 })
  if (await again.isVisible()) await again.click()
  await take.click()
  await page.getByRole('radio', { name: "The picture isn't right to show" }).check()
  api.offline = true
  await page.getByRole('button', { name: 'Take it off' }).click()
  await expect(page.getByRole('dialog').getByText(/may or may not have happened/)).toBeVisible()
  await expect(page.getByRole('radio', { name: "The picture isn't right to show" })).toBeChecked()
  api.offline = false
  await page.getByRole('button', { name: 'Take it off' }).click()
  await expect(page.getByText(/card taken off/)).toBeVisible()
})

const check = (over: Record<string, unknown> = {}) => ({
  id: 'ch1', shopId: 'shop-a', salonName: 'Shine Salon', shopCode: 1042, kind: 'NEXT_VISIT', why: 'ASKED',
  refused: { part: 'PICTURE', reason: 'COPIED' }, checked: ['PICTURE', 'WORDS'], photoUrl: PHOTO, hidden: false, words: 'New chairs', madeWithAi: false,
  createdAt: at(8), since: at(5), ...over,
})

test('to decide: refuse with a reason for that part; show with the AI mark; a stopped salon with a locked picture', async ({ page, context, api }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  api.cardChecks!.checks = [check(), check({ id: 'ch2', salonName: 'Royal Cuts', why: 'NO_ANSWER', refused: null, checked: ['PICTURE'], words: null })]
  api.cardChecks!.stopped = [{ shopId: 'shop-z', salonName: 'Style Point', shopCode: 1050, refusals: 5, locked: true }]
  api.cardChecks!.problem = 'CREDIT'
  await signedIn(context, api)
  await page.goto('/salon-cards/checks')
  await expect(page.getByText('The AI refuses our account: no credit left.')).toBeVisible()
  await expect(page.getByText('The check said, about the picture: looks taken from a website')).toBeVisible()
  expect(await page.evaluate(fits)).toBe(true)

  await page.getByRole('button', { name: 'Refuse: Shine Salon' }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByRole('button', { name: 'Words' }).click()
  await expect(sheet.getByRole('radio', { name: 'Has a QR code' })).toHaveCount(0)
  await sheet.getByRole('radio', { name: 'Names another salon' }).check()
  await sheet.getByRole('button', { name: 'Refuse it' }).click()
  await expect(page.getByText('Shine Salon: refused. The owner is told why.')).toBeVisible()

  await page.getByRole('button', { name: 'Let it go on: Royal Cuts' }).click()
  await page.getByRole('checkbox', { name: /Made with AI/ }).check()
  await page.getByRole('button', { name: 'Yes, let it go on' }).click()
  await expect(page.getByText('Nothing to decide')).toBeVisible()

  // With a locked picture there is no Allow; without one there is
  await expect(page.getByText(/can't be allowed again/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Allow again: Style Point' })).toHaveCount(0)
  api.cardChecks!.stopped = [{ shopId: 'shop-z', salonName: 'Style Point', shopCode: 1050, refusals: 5, locked: false }]
  await page.reload()
  await page.getByRole('button', { name: 'Allow again: Style Point' }).click()
  await page.getByRole('button', { name: 'Yes, allow' }).click()
  await expect(page.getByText('Style Point: may add its own pictures and words again.')).toBeVisible()
  expect(api.calls.filter((c) => /\/(yes|no)$/.test(c.path)).map((c) => c.body)).toEqual([{ part: 'WORDS', reason: 'OTHER_SALON' }, { madeWithAi: true }])
})

test('to decide: a colleague decided first', async ({ page, context, api }) => {
  api.cardChecks!.checks = [check()]
  await signedIn(context, api)
  await page.goto('/salon-cards/checks')
  await page.getByRole('button', { name: 'Let it go on: Shine Salon' }).click()
  api.cardChecks!.checks = []
  await page.getByRole('button', { name: 'Yes, let it go on' }).click()
  await expect(page.getByText(/Someone else decided this/)).toBeVisible()
  await expect(page.getByText('Nothing to decide')).toBeVisible()
})

test('a hidden picture loads only when asked; then it is locked, and a super admin unlocks it with a reason', async ({ page, context, api }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  api.cardChecks!.checks = [check({ why: 'TAKEN_OFF', refused: null, photoUrl: null, hidden: true })]
  await signedIn(context, api)
  await page.goto('/salon-cards/checks')
  await expect(page.getByText('Nobody has checked this picture. It may be upsetting.')).toBeVisible()
  await expect(page.getByRole('img', { name: 'Card photo' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Let it go on: Shine Salon' })).toBeDisabled()
  expect(api.calls.filter((c) => c.path.endsWith('/show'))).toHaveLength(0)
  await page.getByRole('button', { name: 'Show the picture: Shine Salon' }).click()
  await expect(page.getByRole('img', { name: 'Card photo' })).toBeAttached()
  await expect(page.getByRole('button', { name: 'Let it go on: Shine Salon' })).toBeEnabled()

  await page.getByRole('button', { name: 'Lock it: Shine Salon' }).click()
  await expect(page.getByRole('dialog')).toContainText('Nobody can open it any more, and the super admins are told.')
  await page.getByRole('button', { name: 'Yes, lock it' }).click()
  const locked = page.getByRole('region', { name: 'Locked pictures' })
  await expect(locked).toContainText('cards/ch1.jpg')
  await expect(locked).toContainText("Don't open, send or delete these pictures.")
  await expect(locked.getByRole('img', { name: 'Card photo' })).toHaveCount(0)
  expect(await page.evaluate(fits)).toBe(true)

  await locked.getByRole('button', { name: /^Unlock:/ }).click()
  await expect(page.getByRole('button', { name: 'Unlock it' })).toBeDisabled()
  await page.getByLabel('Why? It is kept.').fill('A grown-up, checked by two of us')
  await page.getByRole('button', { name: 'Unlock it' }).click()
  await expect(page.getByRole('region', { name: 'Locked pictures' })).toHaveCount(0)
  expect(api.calls.filter((c) => c.path.endsWith('/unlock')).map((c) => c.body)).toEqual([{ why: 'A grown-up, checked by two of us' }])
})

test("a card with the owner's own picture can be locked from the reported list", async ({ page, context, api }) => {
  card(api)
  card(api, { id: 'card2', design: 6, reports: 0 })
  await signedIn(context, api, 'ADMIN')
  api.user = { ...api.user, designation: 'SUPPORT' }
  await page.goto('/salon-cards')
  await page.getByRole('button', { name: /^Lock it:/ }).click()
  await page.getByRole('button', { name: 'Yes, lock it' }).click()
  await expect(page.getByText(/the picture is locked away/)).toBeVisible()
  expect(api.calls.filter((c) => c.path.endsWith('/lock')).map((c) => c.path)).toEqual(['/api/v1/admin/salon-cards/card1/lock'])
})

test('a field agent has no link and no page; an older backend shows no link', async ({ page, context, api }) => {
  await signedIn(context, api, 'ADMIN')
  await page.goto('/more')
  await expect(page.getByRole('heading', { name: 'More' })).toBeVisible()
  await expect(page.getByRole('link', { name: /Salon cards/ })).toHaveCount(0)
  await page.goto('/salon-cards')
  await expect(page.getByRole('heading', { name: 'Salon cards' })).toHaveCount(0)
})

test('an older backend: no link on More, and the address says why', async ({ page, context, api }) => {
  api.cardChecks = null
  await signedIn(context, api)
  await page.goto('/more')
  await expect(page.getByRole('link', { name: /Salon cards/ })).toHaveCount(0)
  await page.goto('/salon-cards')
  await expect(page.getByText('The backend needs its update before this page works.')).toBeVisible()
})

/* The screen review of 23 Dec (M7, M8, M9). */

test("it's fine: off the reported list, and back when someone reports it again", async ({ page, context, api }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  const told = at(1)
  const c = card(api, { fineAt: null, lastReportAt: told })
  await signedIn(context, api)
  await page.goto('/salon-cards')
  await page.getByRole('button', { name: /^It's fine:/ }).click()
  await expect(page.getByText(/marked fine\. It comes back if someone reports it again/)).toBeVisible()
  await expect(page.getByText('Nothing reported')).toBeVisible()
  expect(api.calls.filter((x) => x.path.endsWith('/fine')).map((x) => x.body)).toEqual([{ lastReportAt: told }])

  c.lastReportAt = new Date(Date.now() + 60_000).toISOString()
  await page.reload()
  await expect(page.getByRole('list', { name: 'Reported cards' })).toContainText(/Reported again\. We looked at it on/)
  // A report that comes while he looks keeps it in the list
  c.lastReportAt = new Date(Date.now() + 120_000).toISOString()
  await page.getByRole('button', { name: /^It's fine:/ }).click()
  await expect(page.getByText(/reported it again while you were looking/)).toBeVisible()
  await expect(page.getByRole('list', { name: 'Reported cards' })).toBeVisible()
})

test('taken off lately: the list, and one put back', async ({ page, context, api }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  card(api, { fineAt: null, takenOff: { at: at(2), reason: 'WORDS' } })
  await signedIn(context, api)
  await page.goto('/salon-cards')
  await page.getByRole('tab', { name: 'Taken off' }).click()
  await expect(page).toHaveURL(/\/salon-cards\/taken-off$/)
  const list = page.getByRole('list', { name: 'Taken off cards' })
  await expect(list).toContainText("The words aren't right to show")
  await expect(list.getByRole('button', { name: /^It's fine:/ })).toHaveCount(0)
  expect(await page.evaluate(fits)).toBe(true)
  await list.getByRole('button', { name: /^Put back:/ }).click()
  await page.getByRole('button', { name: 'Yes, put it back' }).click()
  await expect(page.getByText(/put back\. The owner isn't told/)).toBeVisible()
  await expect(page.getByText('Nothing taken off')).toBeVisible()
})

test('after an action far down the list the answer is on the screen and has the focus; Show it focuses the picture', async ({ page, context, api }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  card(api)
  card(api, { id: 'card2' })
  card(api, { id: 'card3' })
  await signedIn(context, api)
  await page.goto('/salon-cards')
  await page.getByRole('button', { name: /^Take off:/ }).last().click()
  await page.getByRole('radio', { name: 'It is against our rules for cards' }).check()
  await page.getByRole('button', { name: 'Take it off' }).click()
  const undo = page.getByRole('button', { name: 'Undo' })
  await expect(undo).toBeInViewport()
  const inFocus = () => document.activeElement?.textContent ?? ''
  await expect.poll(() => page.evaluate(inFocus)).toContain('card taken off')
  await undo.click()
  await expect.poll(() => page.evaluate(inFocus)).toContain('put back')

  api.cardChecks!.checks = [check({ photoUrl: null, hidden: true })]
  await page.goto('/salon-cards/checks')
  await page.getByRole('button', { name: 'Show the picture: Shine Salon' }).click()
  await expect(page.getByRole('group', { name: 'The picture' })).toBeFocused()
  await page.getByRole('button', { name: 'Lock it: Shine Salon' }).click()
  await page.getByRole('button', { name: 'Yes, lock it' }).click()
  await expect.poll(() => page.evaluate(inFocus)).toContain('locked away')
})

test('to decide: yes on a card whose like was taken off is said, and the list is read again', async ({ page, context, api }) => {
  api.cardChecks!.checks = [check({ why: 'QR_CODE', refused: null, sameOff: true })]
  await signedIn(context, api)
  await page.goto('/salon-cards/checks')
  await expect(page.getByText('look whether a real code is among them')).toBeVisible()
  await page.getByRole('button', { name: 'Let it go on: Shine Salon' }).click()
  await page.getByRole('button', { name: 'Yes, let it go on' }).click()
  await expect(page.getByText(/Put that back first, from the Taken off tab/)).toBeVisible()
  await expect(page.getByText('Nothing to decide')).toBeVisible()
})

test('a hidden card with no report left is said so, and "It\'s fine" shows it again', async ({ page, context, api }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  card(api, { id: 'card9', kind: 'BIRTHDAY', design: 6, line: 'WARM', words: null, photoUrl: null, reports: 0, lastReportAt: null, fineAt: null, hiddenAt: at(1) })
  await signedIn(context, api, 'ADMIN')
  api.user = { ...api.user, designation: 'SUPPORT' }
  await page.goto('/salon-cards')
  const list = page.getByRole('list', { name: 'Reported cards' })
  await expect(list).toContainText("Hidden. Nobody's report is left.")
  await expect(page.getByText('1 to look at', { exact: true })).toBeVisible()
  expect(await page.evaluate(fits)).toBe(true)
  await page.getByRole('button', { name: /^It's fine:/ }).click()
  await expect(page.getByText(/marked fine/)).toBeVisible()
  await expect(page.getByText('Nothing reported')).toBeVisible()
})

test('the waiting list comes 50 at a time, and a salon is found by its code', async ({ page, context, api }) => {
  for (let i = 0; i < 51; i++) card(api, { id: `c${i}`, salonName: `Salon ${i}`, shopCode: 2000 + i, shopId: `shop-${i}`, photoUrl: null, design: 2, line: 'CHAIR', words: null, link: null, fineAt: null })
  await signedIn(context, api, 'ADMIN')
  api.user = { ...api.user, designation: 'SUPPORT' }
  await page.goto('/salon-cards')
  await expect(page.getByText('51 to look at', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Next page' }).click()
  await expect(page.getByText('Page 2 of 2')).toBeVisible()
  await expect(page.getByRole('list', { name: 'Reported cards' }).getByRole('listitem')).toHaveCount(1)
  // The new page starts at its top
  await expect(page.getByText('51 to look at', { exact: true })).toBeFocused()
  await expect(page.getByText('51 to look at', { exact: true })).toBeInViewport()
  // Its last card marked fine: back to the last page there is, not an empty "Page 2 of 1"
  await page.getByRole('button', { name: /^It's fine:/ }).click()
  await expect(page.getByText('50 to look at', { exact: true })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Reported cards' }).getByRole('listitem')).toHaveCount(50)
  await expect(page.getByText(/Page 2 of/)).toHaveCount(0)

  await page.getByLabel('Find a salon by its code').fill('2007')
  await page.getByRole('button', { name: 'Find' }).click()
  await expect(page.getByRole('heading', { name: 'Cards: Salon 7' })).toBeVisible()
  await page.goto('/salon-cards/code/999999')
  await expect(page.getByText('No salon with that code')).toBeVisible()
})


test('a hidden card is "Hidden", never "On"; with no report left "It\'s fine" sends no time', async ({ page, context, api }) => {
  card(api, { reports: 0, lastReportAt: null, fineAt: null, hiddenAt: at(1) })
  card(api, { id: 'card2', salonName: 'Royal Cuts', shopId: 'shop-b', fineAt: null, hiddenAt: at(2) })
  await signedIn(context, api, 'ADMIN')
  api.user = { ...api.user, designation: 'SUPPORT' }
  await page.goto('/salon-cards')
  const items = page.getByRole('list', { name: 'Reported cards' }).getByRole('listitem')
  await expect(items).toHaveCount(2)
  const unsaid = items.filter({ hasNotText: 'Royal Cuts' })
  await expect(items.filter({ hasText: 'Royal Cuts' })).toContainText('Hidden from everybody until you decide')
  await expect(unsaid.getByText('Hidden', { exact: true })).toBeVisible()
  await expect(items.getByText('On', { exact: true })).toHaveCount(0)
  await expect(unsaid).toContainText("It's fine counts for this card. His other cards stay hidden")
  await unsaid.getByRole('button', { name: /^It's fine:/ }).click()
  await expect(items).toHaveCount(1)
  expect(api.calls.filter((c) => c.path.endsWith('/fine')).map((c) => c.body)).toEqual([{ lastReportAt: null }])
})

test('a card held because another of his is hidden says so', async ({ page, context, api }) => {
  api.cardChecks!.checks = [check({ why: 'HIDDEN', refused: null })]
  await signedIn(context, api, 'ADMIN')
  api.user = { ...api.user, designation: 'SUPPORT' }
  await page.goto('/salon-cards/checks')
  await expect(page.getByText('Another card of his is hidden and not decided yet. Look at that one first.')).toBeVisible()
})

test('a backend without the paged list: the reported cards as before', async ({ page, context, api }) => {
  card(api)
  await page.route('**/api/v1/admin/salon-cards/waiting**', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ code: 'NOT_FOUND', message: 'Not found.' }), headers: { 'access-control-allow-origin': '*' } }))
  await signedIn(context, api, 'ADMIN')
  api.user = { ...api.user, designation: 'SUPPORT' }
  await page.goto('/salon-cards')
  await expect(page.getByRole('list', { name: 'Reported cards' }).getByRole('listitem')).toHaveCount(1)
  await expect(page.getByText('1 to look at')).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Pages' })).toHaveCount(0)
})

test("a salon's cards page offers its photos once, and asks for none before the tap", async ({ page, context, api }) => {
  await signedIn(context, api)
  card(api, { reports: 0, lastReportAt: null })
  await page.goto('/salon-cards/salon/shop-a')
  await expect(page.getByRole('list', { name: "This salon's cards" })).toBeVisible()
  await expect(page.getByRole('button', { name: "Show this salon's photos" })).toHaveCount(1)
  await expect(page.locator(`img[src^="${PHOTOS}"]`)).toHaveCount(0)
})
