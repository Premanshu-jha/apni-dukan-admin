import { expect, signedIn, test } from './helpers'

const DAY = 86_400_000
const STOP = (id: string) => `/api/v1/admin/shops/${id}/subscription/stop-autopay`
const CHECK = (id: string) => `/api/v1/admin/shops/${id}/subscription/check-payment`

test("a super admin stops a salon's AutoPay (backend #117 D5): why, what happens, a second tap; the section and timeline after", async ({ page, context, api }) => {
  const shop = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED' })
  api.subscriptions.set(shop.id as string, { trialEndsAt: new Date(Date.now() - 40 * DAY).toISOString(), paidUntil: new Date(Date.now() + 10 * DAY).toISOString(), status: 'ACTIVE' })
  api.subscriptionPlans.set(shop.id as string, { googlePlay: true })
  await signedIn(context, api)
  await page.goto(`/shops/${shop.id}`)
  const section = page.getByRole('region', { name: 'Subscription' })
  await expect(section).toContainText('AutoPay on')
  await section.getByRole('button', { name: 'Stop AutoPay' }).click()

  const sheet = page.getByRole('dialog', { name: "Stop this salon's AutoPay?" })
  await expect(sheet.getByRole('list', { name: 'What happens' })).toContainText('and its Google Play subscription stops renewing: nothing more is charged.')
  await expect(sheet).toContainText('Days already paid for stay. Nothing is refunded.')
  const reason = sheet.getByLabel("Why (goes on the salon's timeline)")
  await expect(reason).toBeFocused()
  await sheet.getByRole('button', { name: 'Yes, stop AutoPay' }).click()
  await expect(sheet).toContainText('Say why, in a few words')
  expect(api.calls.filter((c) => c.path === STOP(shop.id as string))).toHaveLength(0)

  await reason.fill('Owner asked on CLZ-1042: closing for a month')
  api.slow.set('/stop-autopay', 300)
  await sheet.getByRole('button', { name: 'Yes, stop AutoPay' }).dblclick()
  await expect(section.getByRole('status')).toContainText('AutoPay stopped. Paid time stays and nothing more is charged.')
  // The Stop AutoPay button is gone: focus is on the result, not lost (Ananya A1)
  await expect(page.locator(`#subscription-message-${shop.id}`)).toBeFocused()
  expect(api.calls.filter((c) => c.path === STOP(shop.id as string)).map((c) => c.body)).toEqual([{ reason: 'Owner asked on CLZ-1042: closing for a month' }])
  await expect(section).toContainText('Paid (AutoPay off)')
  await expect(section.getByRole('button', { name: 'Stop AutoPay' })).toHaveCount(0)
  await expect(page.getByText('AutoPay stopped by a super admin: Owner asked on CLZ-1042: closing for a month')).toBeVisible()
})

test('Stop AutoPay refused: someone stopped it meanwhile (409 NO_AUTOPAY), the reason refused (400); an ordinary admin sees neither tool', async ({ page, context, api }) => {
  const shop = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED', assignedTo: { id: 'u1', name: 'Asha Field' } })
  api.subscriptions.set(shop.id as string, { trialEndsAt: new Date(Date.now() - 40 * DAY).toISOString(), paidUntil: new Date(Date.now() + 10 * DAY).toISOString(), status: 'ACTIVE' })
  await signedIn(context, api)
  await page.goto(`/shops/${shop.id}`)
  const section = page.getByRole('region', { name: 'Subscription' })
  await section.getByRole('button', { name: 'Stop AutoPay' }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByLabel("Why (goes on the salon's timeline)").fill('Owner asked')
  api.failOnce.set('/stop-autopay', { status: 400, code: 'VALIDATION_FAILED', message: 'Some fields are not valid', details: { reason: '3 to 300 characters' } })
  await sheet.getByRole('button', { name: 'Yes, stop AutoPay' }).click()
  await expect(sheet).toContainText('3 to 300 characters')
  api.subscriptions.get(shop.id as string)!.status = 'CANCELLED'
  await sheet.getByRole('button', { name: 'Yes, stop AutoPay' }).click()
  await expect(section.getByRole('alert')).toContainText('This salon has no AutoPay to stop (it may have been stopped already). The section now shows it.')
  await expect(section.getByRole('button', { name: 'Stop AutoPay' })).toHaveCount(0)
})

test('an ordinary admin sees no payment tools on a salon with AutoPay', async ({ page, context, api }) => {
  const shop = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED', assignedTo: { id: 'u1', name: 'Asha Field' } })
  api.subscriptions.set(shop.id as string, { trialEndsAt: new Date(Date.now() - 40 * DAY).toISOString(), paidUntil: new Date(Date.now() + 10 * DAY).toISOString(), status: 'ACTIVE' })
  await signedIn(context, api, 'ADMIN')
  await page.goto(`/shops/${shop.id}`)
  const section = page.getByRole('region', { name: 'Subscription' })
  await expect(section).toContainText('AutoPay on')
  await expect(section.getByRole('button')).toHaveCount(0)
})

test('Check payment again (D7): a missed payment applied once, then nothing missed; Razorpay not answering', async ({ page, context, api }) => {
  const shop = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED' })
  const until = new Date(Date.now() + 2 * DAY).toISOString()
  const next = new Date(Date.now() + 32 * DAY).toISOString()
  api.subscriptions.set(shop.id as string, { trialEndsAt: new Date(Date.now() - 40 * DAY).toISOString(), paidUntil: until, status: 'ACTIVE' })
  api.razorpayInvoices.set(shop.id as string, { paid: 3, missed: [{ paymentId: 'pay_N1x2y3z4', periodEnd: next, result: 'CREDITED' }, { paymentId: 'pay_D0ub1e', periodEnd: next, result: 'REFUNDING_DOUBLE' }, { paymentId: 'pay_St0p', periodEnd: next, result: 'REFUNDING_AFTER_STOP' }] })
  await signedIn(context, api)
  await page.goto(`/shops/${shop.id}`)
  const section = page.getByRole('region', { name: 'Subscription' })

  api.failOnce.set('/check-payment', { status: 503, code: 'PAYMENTS_UNAVAILABLE', message: 'Razorpay did not answer.' })
  await section.getByRole('button', { name: 'Check payment again' }).click()
  await expect(section.getByRole('alert')).toContainText("Razorpay didn't answer, so nothing was changed. Try again in a minute.")

  api.slow.set('/check-payment', 300)
  await section.getByRole('button', { name: 'Check payment again' }).dblclick()
  const found = section.getByRole('status').filter({ hasText: 'Checked' })
  await expect(found).toContainText('Checked 3 paid payments at Razorpay: 3 were missed and are applied now')
  await expect(found).toContainText(/pay_St0p \(to \d{1,2} \w{3} \d{4}\): charged after AutoPay was stopped: it is going back in full/)
  await expect(found).toContainText(/pay_N1x2y3z4 \(to \d{1,2} \w{3} \d{4}\): counted: it pays its month/)
  await expect(found).toContainText(/pay_D0ub1e \(to \d{1,2} \w{3} \d{4}\): a second charge for a month already paid: it is going back in full/)
  await expect(found).not.toContainText('nothing changed')
  await expect(found).toContainText(/Paid until \d{1,2} \w{3} \d{4}\./)
  expect(api.calls.filter((c) => c.path === CHECK(shop.id as string))).toHaveLength(2)
  expect(api.subscriptions.get(shop.id as string)?.paidUntil).toBe(next)

  await section.getByRole('button', { name: 'Check payment again' }).click()
  await expect(found).toContainText('Checked 3 paid payments at Razorpay: nothing was missed')
  await expect(page.getByText(/Payment checked again with Razorpay by a super admin: 3 paid invoices, nothing missed/)).toBeVisible()
})

test('Refunds failing (D6): the More alert, the list with what to do, Paid back by hand with how; someone else did it; empty', async ({ page, context, api }) => {
  const shop = api.addShop({ name: 'Sri Lakshmi Ladies Beauty Parlour and Bridal Studio, Hanamkonda', type: 'SALON', status: 'APPROVED' })
  const now = Date.now()
  api.planRefundsFailing = [
    { paymentId: 'pay_R2', shopId: shop.id, shopName: shop.name, amountPaise: 199900, reason: 'SAME_MONTH', attempts: 3, failures: 1, createdAt: new Date(now - 2 * DAY).toISOString(), lastTriedAt: new Date(now - DAY).toISOString() },
    { paymentId: 'pay_R1', shopId: shop.id, shopName: shop.name, amountPaise: 33350, reason: 'LATE_DIFFERENCE', attempts: 1, failures: 1, createdAt: new Date(now - 5 * DAY).toISOString(), lastTriedAt: null },
  ]
  await signedIn(context, api)
  await page.goto('/more')
  const link = page.getByRole('link', { name: /Payments: refunds failing/ })
  await expect(link).toContainText('2 failing')
  await link.click()
  await expect(page).toHaveURL(/\/payments\/refunds$/)
  const items = page.getByRole('list', { name: 'Refunds failing' }).getByRole('listitem')
  await expect(items).toHaveCount(2)
  await expect(items.nth(0)).toContainText('₹1,999')
  await expect(items.nth(0)).toContainText('Paid twice for the same month')
  await expect(items.nth(0)).toContainText('Tried 3 times, failed 1 time · last tried')
  await expect(items.nth(0)).toContainText('pay_R2')
  await expect(items.nth(1)).toContainText('₹333.50')
  await expect(items.nth(1)).toContainText('A plan change paid too late')

  await items.nth(0).getByRole('button', { name: /Paid back by hand: ₹1,999/ }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByRole('button', { name: 'Mark paid back' }).click()
  await expect(sheet).toContainText('Say how it was paid back')
  await sheet.getByLabel('How it was paid back').fill('Refunded by hand in Razorpay, 17 Dec')
  await sheet.getByRole('button', { name: 'Mark paid back' }).click()
  await expect(page.getByRole('status')).toContainText(`Marked paid back by hand: ₹1,999 to ${shop.name}. It won't be tried again.`)
  await expect(items).toHaveCount(1)
  // On to the next refund (Ananya A1)
  await expect(items.nth(0).getByRole('button', { name: /Paid back by hand: ₹333.50/ })).toBeFocused()
  expect(api.calls.find((c) => c.path.endsWith('/refunds/pay_R2/settled'))?.body).toEqual({ note: 'Refunded by hand in Razorpay, 17 Dec' })

  // Someone else marked the other meanwhile
  api.planRefundsFailing = []
  await items.nth(0).getByRole('button', { name: /Paid back by hand/ }).click()
  await sheet.getByLabel('How it was paid back').fill('UPI to the owner')
  await sheet.getByRole('button', { name: 'Mark paid back' }).click()
  await expect(page.getByRole('alert')).toContainText("this refund isn't waiting any more")
  await expect(page.locator('#plan-refunds-notice')).toBeFocused()
  await expect(page.getByText('No refunds failing')).toBeVisible()

  // Back in More: no alert now
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page.getByRole('link', { name: /Payments: refunds failing/ })).not.toContainText(/\d+ failing/)
})

test('an ordinary admin has no Payments in More', async ({ page, context, api }) => {
  await signedIn(context, api, 'ADMIN')
  await page.goto('/more')
  await expect(page.getByRole('link', { name: /Payments/ })).toHaveCount(0)
  expect(api.calls.some((c) => c.path.includes('/admin/subscriptions/'))).toBe(false)
})

test('Stop AutoPay answering autoPayStopPending (Divya, coming): "AutoPay stop pending", retried automatically', async ({ page, context, api }) => {
  const shop = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED' })
  api.subscriptions.set(shop.id as string, { trialEndsAt: new Date(Date.now() - 40 * DAY).toISOString(), paidUntil: new Date(Date.now() + 10 * DAY).toISOString(), status: 'ACTIVE' })
  api.stopAutoPayPending = true
  await signedIn(context, api)
  await page.goto(`/shops/${shop.id}`)
  const section = page.getByRole('region', { name: 'Subscription' })
  await section.getByRole('button', { name: 'Stop AutoPay' }).click()
  await page.getByRole('dialog').getByLabel("Why (goes on the salon's timeline)").fill('Owner asked')
  await page.getByRole('dialog').getByRole('button', { name: 'Yes, stop AutoPay' }).click()
  await expect(section.getByRole('status')).toContainText("AutoPay stop pending: we asked Razorpay to cancel it and it hasn't confirmed yet. It's tried again automatically")
  await expect(section.getByRole('status')).not.toContainText('AutoPay stopped.')
})

test('backend #124: AutoPay cancels Razorpay has not confirmed in More and on Refunds failing; a salon page says stop pending; Paid back by hand refused twice', async ({ page, context, api }) => {
  const shop = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED' })
  api.subscriptions.set(shop.id as string, { trialEndsAt: new Date(Date.now() - 40 * DAY).toISOString(), paidUntil: new Date(Date.now() + 10 * DAY).toISOString(), status: 'CANCELLED' })
  api.stopPendingShops.add(shop.id as string)
  api.cancelsStuck = 2
  api.planRefundsFailing = [{ paymentId: 'pay_R9', shopId: shop.id, shopName: shop.name, amountPaise: 99900, reason: 'SAME_MONTH', attempts: 3, failures: 2, createdAt: new Date().toISOString(), lastTriedAt: null }]
  await signedIn(context, api)
  await page.goto('/more')
  await expect(page.getByRole('link', { name: /Payments: refunds failing/ })).toContainText('2 not cancelled')
  await expect(page.getByText("2 AutoPay cancels Razorpay hasn't confirmed: they may still charge.")).toBeVisible()
  await page.getByRole('link', { name: /Payments: refunds failing/ }).click()
  await expect(page.getByRole('alert').first()).toContainText("2 AutoPay cancels Razorpay hasn't confirmed: they may still charge.")

  const item = page.getByRole('list', { name: 'Refunds failing' }).getByRole('listitem')
  await item.getByRole('button', { name: /Paid back by hand/ }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByLabel('How it was paid back').fill('UPI to the owner')
  api.failOnce.set('/settled', { status: 409, code: 'REFUND_IN_PROGRESS', message: 'A try of this refund is on its way to Razorpay. Check again in 10 minutes.' })
  await sheet.getByRole('button', { name: 'Mark paid back' }).click()
  await expect(sheet.getByRole('alert')).toHaveText("A refund try is on its way to Razorpay right now. Don't pay it back by hand yet: check again in 10 minutes.")
  // The backend's own words (backend 36352fb)
  api.failOnce.set('/settled', { status: 409, code: 'REFUND_AT_RAZORPAY', message: 'Razorpay already has a refund of this payment (pending): nothing more to do, it leaves this list by itself.', details: { refundId: 'rfnd_9Q', status: 'pending' } })
  await sheet.getByRole('button', { name: 'Mark paid back' }).click()
  await expect(sheet.getByRole('alert')).toHaveText('Razorpay already has a refund of this payment (pending): nothing more to do, it leaves this list by itself.')
  expect(api.planRefundsFailing).toHaveLength(1)
  await sheet.getByRole('button', { name: 'Not yet' }).click()

  await page.goto(`/shops/${shop.id}`)
  await expect(page.getByRole('region', { name: 'Subscription' })).toContainText("AutoPay stop pending: Razorpay hasn't confirmed the cancel yet. It's tried again automatically until it does.")
})

test('Stop AutoPay with Google Play not confirmed yet (googlePlayStopPending, backend e42a052); a refund owed after a salon closed', async ({ page, context, api }) => {
  const shop = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED' })
  api.subscriptions.set(shop.id as string, { trialEndsAt: new Date(Date.now() - 40 * DAY).toISOString(), paidUntil: new Date(Date.now() + 10 * DAY).toISOString(), status: 'ACTIVE' })
  api.subscriptionPlans.set(shop.id as string, { googlePlay: true })
  api.stopGooglePlayPending = true
  api.planRefundsFailing = [
    { paymentId: 'pay_C1', shopId: shop.id, shopName: shop.name, amountPaise: 199900, reason: 'SHOP_CLOSED', attempts: 1, failures: 1, createdAt: new Date().toISOString(), lastTriedAt: null },
    { paymentId: 'pay_S1', shopId: shop.id, shopName: shop.name, amountPaise: 99900, reason: 'AFTER_STOP', attempts: 1, failures: 1, createdAt: new Date(Date.now() - 1000).toISOString(), lastTriedAt: null },
  ]
  await signedIn(context, api)
  await page.goto(`/shops/${shop.id}`)
  const section = page.getByRole('region', { name: 'Subscription' })
  await section.getByRole('button', { name: 'Stop AutoPay' }).click()
  await page.getByRole('dialog').getByLabel("Why (goes on the salon's timeline)").fill('Owner asked')
  await page.getByRole('dialog').getByRole('button', { name: 'Yes, stop AutoPay' }).click()
  await expect(section.getByRole('status')).toContainText('Google Play stop pending: we asked Google to stop the renewal')
  await page.reload()
  await expect(section).toContainText("Google Play stop pending: Google hasn't confirmed the renewal is stopped yet. It's tried again automatically until it does.")
  await page.goto('/payments/refunds')
  await expect(page.getByRole('list', { name: 'Refunds failing' })).toContainText('Charged after the salon closed: it all goes back')
  await expect(page.getByRole('list', { name: 'Refunds failing' })).toContainText('Charged after AutoPay was stopped: it all goes back')
})

test('a part-paid refund (backend 36352fb): what Razorpay refunded and what is left, the backend\'s step, never by hand', async ({ page, context, api }) => {
  const shop = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED' })
  api.planRefundsFailing = [
    { paymentId: 'pay_P1', shopId: shop.id, shopName: shop.name, amountPaise: 99900, reason: 'SAME_MONTH', attempts: 1, failures: 0, createdAt: new Date().toISOString(), lastTriedAt: null, paidElsewherePaise: 50000 },
    { paymentId: 'pay_F1', shopId: shop.id, shopName: shop.name, amountPaise: 49900, reason: 'AFTER_STOP', attempts: 3, failures: 3, createdAt: new Date().toISOString(), lastTriedAt: null },
  ]
  await signedIn(context, api)
  await page.goto('/payments/refunds')
  const items = page.getByRole('list', { name: 'Refunds failing' }).getByRole('listitem')
  await expect(items.nth(0)).toContainText('Part-paid: ₹500 refunded at Razorpay, ₹499 still to refund')
  await expect(items.nth(0)).toContainText("Part-paid: Razorpay already refunds ₹500 of ₹999. Refund the remaining ₹499 in Razorpay's dashboard; it leaves this list by itself once Razorpay's refunds cover it.")
  await expect(items.nth(1)).not.toContainText('Part-paid')
  await expect(items.nth(1)).toContainText("Razorpay didn't take this refund. Check it in Razorpay's dashboard; if you pay it back another way, mark it paid back by hand.")
  // Every row says what to do: the page's own general step isn't repeated
  await expect(page.getByText('Use Paid back by hand only for money returned outside Razorpay.')).toHaveCount(0)

  await items.nth(0).getByRole('button', { name: /Paid back by hand: ₹999/ }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByLabel('How it was paid back').fill('UPI to the owner')
  await sheet.getByRole('button', { name: 'Mark paid back' }).click()
  await expect(sheet.getByRole('alert')).toHaveText("Razorpay already has a refund of ₹500 of this payment's ₹999 (processed): don't pay it back by hand. Refund the remaining ₹499 in Razorpay's dashboard; it leaves this list by itself once Razorpay's refunds cover it.")
  expect(api.planRefundsFailing).toHaveLength(2)
})

test('an older backend without todo: the page keeps its own general step', async ({ page, context, api }) => {
  const shop = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED' })
  api.olderBackend = true
  api.planRefundsFailing = [{ paymentId: 'pay_O1', shopId: shop.id, shopName: shop.name, amountPaise: 99900, reason: 'SAME_MONTH', attempts: 3, failures: 1, createdAt: new Date().toISOString(), lastTriedAt: null }]
  await signedIn(context, api)
  await page.goto('/payments/refunds')
  await expect(page.getByText(/once Razorpay's refunds cover the full amount\. Use Paid back by hand only for money returned outside Razorpay\./)).toBeVisible()
  await expect(page.getByRole('list', { name: 'Refunds failing' })).not.toContainText('Part-paid')
})
