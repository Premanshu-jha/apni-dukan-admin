import { expect, signedIn, test } from './helpers'

const HOUR = 3_600_000
const at = (hoursAgo: number) => new Date(Date.now() - hoursAgo * HOUR).toISOString()

/** The WhatsApp safety brake's holds (backend feat/round-2026-12, api.md "The safety brake"). */

test('super admins: salons on hold with their count and since when; a link on More with the number; Release asks first and says what went', async ({ page, context, api }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  const a = api.addShop({ name: 'శ్రీ వెంకటేశ్వర బ్యూటీ పార్లర్ అండ్ హెయిర్ స్టూడియో, యాప్రాల్', type: 'SALON', status: 'APPROVED' })
  const b = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED' })
  api.whatsAppHolds = [
    { shopId: a.id as string, day: '2026-12-20', yeses: 61, heldAt: at(5), waiting: 61 },
    { shopId: b.id as string, day: '2026-12-21', yeses: 1, heldAt: at(30), waiting: 1 },
  ]
  await signedIn(context, api)
  await page.goto('/more')
  const link = page.getByRole('link', { name: /WhatsApp thank-yous on hold/ })
  await expect(link).toContainText('2 on hold')
  await link.click()
  await expect(page.getByRole('heading', { name: 'WhatsApp thank-yous on hold' })).toBeVisible()
  await expect(page.getByTestId('holds-count')).toHaveText('2 salons on hold')
  const list = page.getByRole('list', { name: 'Salons on hold' })
  await expect(list.getByRole('listitem').first()).toContainText('శ్రీ వెంకటేశ్వర బ్యూటీ పార్లర్')
  await expect(list.getByRole('listitem').first()).toContainText('61 new yeses on 20 Dec 2026')
  await expect(list.getByRole('listitem').first()).toContainText('5 h')
  await expect(list.getByRole('listitem').nth(1)).toContainText('1 new yes on 21 Dec 2026')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

  // A confirm first; "Not yet" releases nothing
  await page.getByRole('button', { name: 'Release Shine Salon' }).click()
  const sheet = page.getByRole('dialog', { name: 'Release Shine Salon?' })
  await expect(sheet).toContainText("It can't be undone")
  await sheet.getByRole('button', { name: 'Not yet' }).click()
  expect(api.calls.filter((c) => c.path.endsWith('/release'))).toHaveLength(0)

  await page.getByRole('button', { name: 'Release Shine Salon' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Yes, release' }).click()
  await expect(page.getByText('Shine Salon: 1 thank-you goes now.')).toBeVisible()
  await expect(page.getByTestId('holds-count')).toHaveText('1 salon on hold')
  expect(api.calls.filter((c) => c.path.endsWith('/release')).map((c) => c.path)).toEqual([`/api/v1/admin/whatsapp/holds/${b.id as string}/release`])
})

test('nothing on hold says so; one released by someone else meanwhile says nothing was waiting', async ({ page, context, api }) => {
  const a = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED' })
  api.whatsAppHolds = [{ shopId: a.id as string, day: '2026-12-21', yeses: 55, heldAt: at(2), waiting: 55 }]
  await signedIn(context, api)
  await page.goto('/whatsapp/holds')
  await page.getByRole('button', { name: 'Release Shine Salon' }).click()
  api.whatsAppHolds = [] // a colleague released it while the sheet was open
  await page.getByRole('dialog').getByRole('button', { name: 'Yes, release' }).click()
  await expect(page.getByText('Shine Salon: hold ended. No thank-yous were waiting.')).toBeVisible()
  await expect(page.getByText('Nothing on hold')).toBeVisible()
})

test('not a super admin: no link on More, and the page is not theirs', async ({ page, context, api }) => {
  await signedIn(context, api, 'ADMIN')
  await page.goto('/more')
  await expect(page.getByRole('heading', { name: 'More' })).toBeVisible()
  await expect(page.getByRole('link', { name: /WhatsApp thank-yous on hold/ })).toHaveCount(0)
  await page.goto('/whatsapp/holds')
  await expect(page.getByRole('heading', { name: 'WhatsApp thank-yous on hold' })).toHaveCount(0)
})

test('a hold that ends with no thank-yous waiting says so', async ({ page, context, api }) => {
  const a = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED' })
  api.whatsAppHolds = [{ shopId: a.id as string, day: '2026-12-21', yeses: 55, heldAt: at(2), waiting: 0 }]
  await signedIn(context, api)
  await page.goto('/whatsapp/holds')
  await page.getByRole('button', { name: 'Release Shine Salon' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Yes, release' }).click()
  await expect(page.getByText('Shine Salon: hold ended. No thank-yous were waiting.')).toBeVisible()
  await expect(page.getByText('Nothing on hold')).toBeVisible()
})

test('the backend refusing a release (taken off the super admins meanwhile): nothing is released and they are moved off the page', async ({ page, context, api }) => {
  const a = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED' })
  api.whatsAppHolds = [{ shopId: a.id as string, day: '2026-12-21', yeses: 55, heldAt: at(2), waiting: 55 }]
  await signedIn(context, api)
  await page.goto('/whatsapp/holds')
  await page.getByRole('button', { name: 'Release Shine Salon' }).click()
  api.setRole('ADMIN')
  await page.getByRole('dialog').getByRole('button', { name: 'Yes, release' }).click()
  await expect(page).not.toHaveURL(/whatsapp\/holds/)
  expect(api.whatsAppHolds).toHaveLength(1)
})
