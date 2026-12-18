import { expect, signedIn, test } from './helpers'

const HOUR = 3_600_000
const at = (hoursAgo: number) => new Date(Date.now() - hoursAgo * HOUR).toISOString()

test('By hand (backend #155): the count on More and Payments, each item in words, Send again and Done, each refusal', async ({ page, context, api }) => {
  const shop = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED' })
  api.byHandItems = [
    { kind: 'PLAY_REPORT', refId: 'rep-1', shopId: shop.id, shopName: 'Shine Salon', status: 'NO_STATE', since: at(30), detail: 'GPA.3344-1234',
      todo: "The salon's PIN code has no known state, so this in-app payment's report to Google waits. Fix the salon's PIN code, then send the report again (developer: Resend).", actions: ['RESEND', 'DONE'] },
    { kind: 'CHARGE_NO_SALON', refId: 'pay_N0Salon', shopId: null, shopName: null, status: 'OPEN', since: at(20), detail: 'sub_Q1',
      todo: "Razorpay charged a subscription no salon has. Find the payment in Razorpay's dashboard: refund it there, or tell a developer which salon it belongs to. Then mark it done.", actions: ['DONE'] },
    { kind: 'CAPTURE_FAILED', refId: 'fu-7', shopId: shop.id, shopName: 'Shine Salon', status: 'FAILED', since: at(10), detail: null,
      todo: "Razorpay didn't capture this plan change's payment after 30 tries. Then mark it done.", actions: ['DONE'] },
  ]
  api.byHandPinNoState.add('rep-1')
  await signedIn(context, api)
  await page.goto('/more')
  await expect(page.getByRole('link', { name: /Payments/ })).toContainText('3 by hand')

  await page.goto('/payments/refunds')
  const entry = page.getByRole('link', { name: /^By hand/ })
  await expect(entry).toHaveText('By hand (3)›')
  await expect(entry.locator('.text-bad')).toHaveText(' (3)')
  await entry.click()
  await expect(page).toHaveURL(/\/payments\/by-hand$/)

  const items = page.getByRole('list', { name: 'By hand' }).getByRole('listitem')
  await expect(items).toHaveCount(3)
  await expect(items.nth(0)).toContainText("An in-app payment's report to Google")
  await expect(items.nth(0).getByRole('link', { name: 'Shine Salon' })).toHaveAttribute('href', `/shops/${shop.id}`)
  await expect(items.nth(0)).toContainText(/Since \w{3} \d{1,2} \w{3}, \d{1,2}:\d{2} [AP]M · the salon's PIN code has no state/)
  await expect(items.nth(0)).toContainText('Detail: GPA.3344-1234')
  await expect(items.nth(0)).toContainText("Fix the salon's PIN code, then send the report again")
  await expect(items.nth(1)).toContainText('A Razorpay charge no salon has')
  await expect(items.nth(1)).toContainText('No salon known')
  await expect(items.nth(1).getByRole('button', { name: /^Send again/ })).toHaveCount(0)
  await expect(items.nth(2)).not.toContainText('Detail:')

  // Send again before the PIN code is fixed: refused, kept
  const notice = page.locator('#by-hand-notice')
  await items.nth(0).getByRole('button', { name: /^Send again/ }).click()
  await expect(notice).toHaveText("The salon's PIN code has no known state, so the report can't go to Google. Fix the salon's PIN code first, then send it again.")
  await expect(notice).toBeFocused()
  await expect(items).toHaveCount(3)
  api.byHandPinNoState.clear()
  await items.nth(0).getByRole('button', { name: /^Send again/ }).click()
  await expect(notice).toHaveText('Sent to Google again for Shine Salon. If Google refuses it again, it comes back here.')
  await expect(items).toHaveCount(2)

  // Done asks how first
  await items.nth(1).getByRole('button', { name: /^Done/ }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByRole('button', { name: 'Mark done' }).click()
  await expect(sheet).toContainText('Say how it was finished')
  expect(api.calls.filter((c) => c.path.endsWith('/done'))).toHaveLength(0)
  await sheet.getByLabel('How it was finished').fill('Captured in Razorpay, 18 Dec')
  await sheet.getByRole('button', { name: 'Mark done' }).click()
  await expect(notice).toHaveText("Marked done: A plan change's payment Razorpay didn't capture, Shine Salon. It's on the salon's timeline.")
  expect(api.calls.filter((c) => c.path === '/api/v1/admin/subscriptions/by-hand/CAPTURE_FAILED/fu-7/done').map((c) => c.body)).toEqual([{ note: 'Captured in Razorpay, 18 Dec' }])
  await expect(items).toHaveCount(1)

  // Someone finished it meanwhile (404 NOT_WAITING)
  api.byHandItems = []
  await items.nth(0).getByRole('button', { name: /^Done/ }).click()
  await sheet.getByLabel('How it was finished').fill('Refunded in Razorpay')
  await sheet.getByRole('button', { name: 'Mark done' }).click()
  await expect(notice).toHaveText("This item isn't waiting any more (someone finished it, or it cleared by itself). The list now shows what is left.")
  await expect(page.getByText('Nothing to do by hand')).toBeVisible()

  await page.goto('/payments/refunds')
  await expect(page.getByRole('link', { name: /^By hand/ })).toHaveText('By hand (0)›')
  await expect(page.getByText("once Razorpay's refunds cover the full amount")).toBeVisible()
})

test('By hand is for super admins only', async ({ page, context, api }) => {
  await signedIn(context, api, 'ADMIN')
  await page.goto('/payments/by-hand')
  await expect(page.getByRole('list', { name: 'By hand' })).toHaveCount(0)
  expect(api.calls.filter((c) => c.path === '/api/v1/admin/subscriptions/by-hand')).toHaveLength(0)
})
