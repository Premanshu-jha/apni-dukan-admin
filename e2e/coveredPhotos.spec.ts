import type { Page } from '@playwright/test'
import { expect, signedIn, test } from './helpers'
import { PHOTOS } from './mockApi'
import { at, photo, women } from './salonSeeds'

/* Reported photos, ones that may show a child and pictures sent to us: covered until tapped, and nothing loads before. */

const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)

/** The picture files asked for, from the moment it is called. */
function asked(page: Page) {
  const paths: string[] = []
  page.on('request', (r) => {
    if (r.url().startsWith(PHOTOS)) paths.push(new URL(r.url()).pathname)
  })
  return paths
}

const report = (reason: string, how = 'APP') => ({ userId: how === 'APP' ? 'u9' : null, name: how === 'APP' ? 'Ravi' : null, reason, at: at(3), hid: false, falseBefore: false, how, note: null })

test('the lists: a photo told of by phone and one taken off as under 18 are covered, with the procedure a tap away', async ({ page, context, api }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  photo(api, { url: `${PHOTOS}/told.png`, reports: [report('NOT_THEIRS', 'PHONE')] })
  api.checks.takenOff.push(photo(api, { id: 'p2', url: `${PHOTOS}/child.png`, state: 'REFUSED', refusal: 'UNDER_18', reports: [] }))
  api.checks.photos.pop()
  const paths = asked(page)
  await signedIn(context, api)
  await page.goto('/salon-checks')
  await expect(page.getByText('Covered: somebody told us about it.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Serious photos: what to do' })).toHaveAttribute('href', '/procedure.html')
  await expect(page.getByRole('img', { name: 'Work photo' })).toHaveCount(0)
  expect(await fits(page)).toBe(true)

  await page.getByRole('button', { name: 'Taken off, last 30 days' }).click()
  await expect(page.getByText('Covered: somebody in it may be under 18.')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Put it back:/ })).toBeDisabled()
  expect(paths).toEqual([])
})

for (const [name, address] of [['the salon checks page', (id: string) => `/salon-checks/salon/${id}`], ['the business page', (id: string) => `/shops/${id}`]] as const) {
  test(`${name}: with one photo reported, every photo of the salon waits for its own tap`, async ({ page, context, api }) => {
    await page.setViewportSize({ width: 360, height: 740 })
    const shop = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED' })
    const id = shop.id as string
    women(api, { shopId: id, state: 'OFF' })
    photo(api, { shopId: id, url: `${PHOTOS}/reported.png`, reports: [report('OTHER', 'EMAIL')] })
    photo(api, { id: 'p2', shopId: id, serviceName: 'Beard trim', url: `${PHOTOS}/other.png`, reports: [], dueBy: null, since: null })
    api.checks.shopPhotos.set(id, [{ id: 'f1', kind: 'FRONT', url: `${PHOTOS}/outside.png` }])
    const paths = asked(page)
    await signedIn(context, api)
    await page.goto(address(id))
    await expect(page.getByRole('list', { name: "This salon's work photos" })).toContainText('Covered: somebody told us about it.')
    await expect(page.getByRole('list', { name: "This salon's work photos" })).toContainText('Covered: a photo of this salon is reported.')
    await expect(page.getByRole('list', { name: 'Photos of the salon itself' }).getByRole('button', { name: 'Show Outside, as customers see it' })).toBeVisible()
    await expect(page.locator('img[src^="https://photos.test"]')).toHaveCount(0)
    expect(paths.filter((p) => !p.endsWith('.mp4'))).toEqual([])
    expect(await fits(page)).toBe(true)

    await page.getByRole('button', { name: 'Show Outside, as customers see it' }).click()
    await expect(page.getByRole('img', { name: 'Outside, as customers see it' })).toBeVisible()
    expect(paths.filter((p) => !p.endsWith('.mp4'))).toEqual(['/outside.png'])
  })
}

test('the business page: nothing loads while we can\'t read the reports, and a photo sent back as not allowed stays covered', async ({ page, context, api }) => {
  const shop = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED' })
  const id = shop.id as string
  const photos = api.extra.get(id)!.photos!
  Object.assign(photos.find((p) => p.kind === 'FRONT')!, { state: 'SENT_BACK', reasons: ['NOT_ALLOWED'] })
  const paths = asked(page)
  await signedIn(context, api)
  await context.route('**/admin/salon-checks/salons/*/photos', (route) => route.abort())
  await page.goto(`/shops/${id}`)
  await expect(page.getByText("Covered: we couldn't check whether a photo here is reported.").first()).toBeVisible()
  expect(paths.filter((p) => !p.endsWith('.mp4'))).toEqual([])

  await context.unroute('**/admin/salon-checks/salons/*/photos')
  await page.reload()
  await expect(page.getByRole('img', { name: 'Owner photo' })).toBeVisible()
  await expect(page.getByRole('img', { name: 'Front photo' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Show Front photo' })).toBeVisible()
})

test('the lock says what it is for, and links to the written procedure, which reads as written', async ({ page, context, api }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  photo(api)
  await signedIn(context, api)
  await page.goto('/salon-checks')
  await page.getByRole('button', { name: /^Lock it:/ }).click()
  const sheet = page.getByRole('dialog')
  await expect(sheet).toContainText('may show a child in a sexual way, or a nude or sexual picture of an adult put up without their yes')
  await expect(sheet).toContainText('Salon cards, "To decide", "Locked pictures"')
  const [procedure] = await Promise.all([context.waitForEvent('page'), sheet.getByRole('link', { name: 'Serious photos: what to do' }).click()])
  await expect(procedure.getByRole('heading', { name: 'A. It may show a child in a sexual way' })).toBeVisible()
  await expect(procedure.getByText('A limit in hours: (?).')).toBeVisible()
  expect(await fits(procedure)).toBe(true)
  await expect(sheet).toBeVisible()
})

test('how they told us and the ticket number stand above the reasons', async ({ page, context, api }) => {
  women(api, { state: 'OFF' })
  photo(api, { reports: [], dueBy: null, since: null })
  await signedIn(context, api)
  await page.goto('/salon-checks/salon/shop-a')
  await page.getByRole('button', { name: /^Somebody told us: take it down:/ }).click()
  const sheet = page.getByRole('dialog')
  const top = async (l: ReturnType<Page['getByRole']>) => (await l.boundingBox())!.y
  const reason = await top(sheet.getByRole('button', { name: 'Nudity or a faked picture' }))
  expect(await top(sheet.getByRole('button', { name: 'Email' }))).toBeLessThan(reason)
  expect(await top(sheet.getByLabel(/Ticket number/))).toBeLessThan(reason)
})
