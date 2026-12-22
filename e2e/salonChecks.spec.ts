import type { Page } from '@playwright/test'
import { expect, signedIn, test } from './helpers'

/** Approving a salon: photo by photo, the owner, level and brand (backend round 2026-12, api.md §5). */

const TELUGU = 'శ్రీ వెంకటేశ్వర బ్యూటీ పార్లర్ అండ్ హెయిర్ స్టూడియో, యాప్రాల్'
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
const body = (api: { calls: Array<{ path: string; body: unknown }> }, end: string) => api.calls.filter((c) => c.path.endsWith(end)).at(-1)?.body

test('send back photo by photo: the reasons on each, Approve off meanwhile, Undo, and only the marked ones are sent (360 px, a Telugu name)', async ({ page, context, api }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  const shop = api.addShop({ name: TELUGU, type: 'SALON', ownerLanguage: 'te' })
  await signedIn(context, api)
  await page.goto(`/shops/${shop.id as string}`)
  const approve = page.getByRole('button', { name: 'Approve', exact: true })
  await expect(approve).toBeEnabled()
  await expect(page.getByText("App says: its own camera").first()).toBeVisible()

  await page.getByRole('button', { name: 'Send back: Front photo' }).click()
  await page.getByRole('button', { name: 'Send back: Owner photo' }).click()
  await page.getByRole('button', { name: 'Send back: Inside 2' }).click()
  await expect(page.getByText('3 photos go back, so Approve is off.')).toBeVisible()
  await expect(approve).toBeDisabled()
  await page.getByRole('button', { name: "Undo: Inside 2 doesn't go back" }).click()
  await expect(page.getByText('2 photos go back, so Approve is off.')).toBeVisible()
  expect(await fits(page)).toBe(true)

  // Nothing chosen for the front one yet: the sheet says so and nothing is sent
  await page.getByRole('button', { name: 'Send back', exact: true }).click()
  const sheet = page.getByRole('dialog')
  await expect(sheet.getByRole('list', { name: 'Photos that go back' })).toContainText('Say what is wrong with it first')
  await sheet.getByRole('button', { name: 'Send back' }).click()
  expect(api.calledTimes('POST', `/api/v1/admin/shops/${shop.id as string}/reject`)).toBe(0)
  await sheet.getByRole('button', { name: 'Cancel' }).click()

  const front = page.getByTestId(`photo-${shop.id as string}-front`)
  await page.getByTestId(`photo-${shop.id as string}-owner`).getByRole('button', { name: 'Owner photo unclear' }).click()
  await front.getByRole('button', { name: 'Name board not visible' }).click()
  await front.getByRole('button', { name: 'Too dark' }).click()
  await page.getByRole('button', { name: 'Send back', exact: true }).click()
  await expect(sheet.getByRole('list', { name: 'Photos that go back' }).getByRole('listitem')).toHaveText([/Owner photo.*Owner photo unclear/, /Front photo.*Name board not visible, Too dark/])
  // The photos are reason enough; the other reasons are there, without the licence and photo ones
  await expect(sheet.getByText('Anything else to fix?')).toBeVisible()
  await expect(sheet.getByLabel(/icence/)).toHaveCount(0)
  await sheet.getByRole('button', { name: 'Send back' }).dblclick()
  await expect(page.getByText('Sent back to the owner with the reasons you ticked.')).toBeVisible()
  expect(api.calledTimes('POST', `/api/v1/admin/shops/${shop.id as string}/reject`)).toBe(1)
  expect(body(api, '/reject')).toEqual({
    version: 3,
    photos: [
      { photoId: `${shop.id as string}-owner`, reasons: ['OWNER_PHOTO_UNCLEAR'] },
      { photoId: `${shop.id as string}-front`, reasons: ['BOARD_NOT_VISIBLE', 'TOO_DARK'] },
    ],
  })
  await expect(front).toContainText('Sent back: Name board not visible, Too dark')
  await expect(page.getByTestId(`photo-${shop.id as string}-in1`)).toContainText('Approved')
  // With the owner now: nothing to mark
  await expect(page.getByRole('button', { name: /^Send back/ })).toHaveCount(0)
})

test('approving a new salon asks that the owner is the same person as on our call or video; it is on the timeline', async ({ page, context, api }) => {
  const shop = api.addShop({ name: 'Shine Salon', type: 'SALON' })
  await signedIn(context, api)
  await page.goto(`/shops/${shop.id as string}`)
  await page.getByRole('button', { name: 'Approve', exact: true }).click()
  const sheet = page.getByRole('dialog')
  await expect(sheet.getByRole('img', { name: "The owner's photo" })).toBeVisible()
  await sheet.getByRole('button', { name: 'Approve' }).click()
  await expect(sheet.getByRole('alert')).toContainText('Compare first, then tick this.')
  expect(api.calledTimes('POST', `/api/v1/admin/shops/${shop.id as string}/approve`)).toBe(0)
  await sheet.getByLabel('The same person as on our call or video').check()
  await sheet.getByRole('button', { name: 'Approve' }).click()
  await expect(page.getByText('Approved. The business is live now.')).toBeVisible()
  expect(body(api, '/approve')).toEqual({ version: 3, sameOwner: true })
  await expect(page.getByRole('list', { name: 'Timeline, newest first' })).toContainText("Owner's photo checked: the same person as on our call or video.")
})

test("a live salon's re-check: an owner approved before isn't asked about; a photo not taken again keeps Approve off; a lost answer is proven by the photos", async ({ page, context, api }) => {
  const shop = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED' }, { approvedBefore: true, rechecking: true })
  const front = api.extra.get(shop.id as string)!.photos!.find((p) => p.kind === 'FRONT')!
  Object.assign(front, { id: 'new-front', state: 'CHECKING', fromCamera: false })
  await signedIn(context, api)
  await page.goto(`/shops/${shop.id as string}`)
  await expect(page.getByTestId('photo-new-front')).toContainText('App says: not its own camera')
  await page.getByRole('button', { name: 'Approve', exact: true }).click()
  await expect(page.getByRole('dialog').getByRole('checkbox')).toHaveCount(0)
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()

  await page.getByRole('button', { name: 'Send back: Front photo' }).click()
  await page.getByTestId('photo-new-front').getByRole('button', { name: 'Shaky' }).click()
  await page.getByRole('button', { name: 'Ask the owner to fix', exact: true }).click()
  api.loseAnswer.add('/ask-to-fix')
  await page.getByRole('dialog').getByRole('button', { name: 'Ask the owner to fix' }).click()
  await expect(page.getByText('Sent to the owner. The business stays live and waits here until you approve it.')).toBeVisible()
  await expect(page.getByText("The owner hasn't taken 1 photo again yet, so Approve is off.")).toBeVisible()
  await expect(page.getByRole('button', { name: 'Approve', exact: true })).toBeDisabled()
  // Taken again: it can be approved
  Object.assign(front, { id: 'front-3', state: 'CHECKING', reasons: [], fromCamera: true })
  await page.reload()
  await expect(page.getByRole('button', { name: 'Approve', exact: true })).toBeEnabled()
})

test('a salon from an older app without inside photos: it says so, and they can be asked for', async ({ page, context, api }) => {
  const shop = api.addShop({ name: 'Old Cuts', type: 'SALON' })
  const x = api.extra.get(shop.id as string)!
  x.photos = x.photos!.filter((p) => p.kind !== 'INSIDE').map((p) => ({ ...p, fromCamera: null }))
  x.level = { now: null, requested: null, brandName: null, branchName: null, brandId: null }
  await signedIn(context, api)
  await page.goto(`/shops/${shop.id as string}`)
  await expect(page.getByText(/^No inside photos: the new app asks for at least 2/)).toBeVisible()
  await expect(page.getByRole('region', { name: 'Kind and level' })).toContainText('Not said yet')
  await page.getByRole('button', { name: 'Send back', exact: true }).click()
  await page.getByRole('dialog').getByLabel('Inside photos missing or unclear').check()
  await page.getByRole('dialog').getByRole('button', { name: 'Send back' }).click()
  await expect(page.getByText('Sent back to the owner with the reasons you ticked.')).toBeVisible()
  expect(body(api, '/reject')).toEqual({ version: 3, reasonCodes: ['INSIDE_PHOTOS'] })
})

test('the level is corrected with a question first; someone else changing the salon meanwhile is said', async ({ page, context, api }) => {
  const shop = api.addShop({ name: 'Shine Salon', type: 'SALON', category: 'UNISEX_SALON', staffCount: 'FROM_3_TO_5' })
  await signedIn(context, api)
  await page.goto(`/shops/${shop.id as string}`)
  const level = page.getByRole('region', { name: 'Kind and level' })
  await expect(level).toContainText('Unisex Salon')
  await expect(level).toContainText('3–5')
  await expect(level.getByRole('button', { name: 'Neighbourhood' })).toHaveAttribute('aria-pressed', 'true')
  await level.getByRole('button', { name: 'Premium' }).click()
  const sheet = page.getByRole('dialog', { name: 'Set the level to Premium?' })
  await expect(sheet).toContainText("The owner's is Neighbourhood. The owner is told in their app")
  await sheet.getByRole('button', { name: 'Set it' }).click()
  await expect(page.getByText('Level set to Premium. The owner is told.')).toBeVisible()
  await expect(level.getByRole('button', { name: 'Premium' })).toHaveAttribute('aria-pressed', 'true')
  expect(body(api, '/level')).toEqual({ version: 3, level: 'PREMIUM' })

  // A brand level without a brand: the backend refuses, and says what to do
  await level.getByRole('button', { name: 'City Brand' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Set it' }).click()
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('link the brand first')
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()

  api.ownerEdits(shop.id as string)
  await level.getByRole('button', { name: 'Neighbourhood' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Set it' }).click()
  await expect(page.getByText('This business changed since you opened it', { exact: false })).toBeVisible()
})

test('a brand the owner asked for: Approve waits for the link; the brand is found, or added once, and can be taken off', async ({ page, context, api }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  api.brands = [{ id: 'brand-1', name: 'Looks Salon', branches: 4 }]
  const shop = api.addShop({ name: 'Looks Yapral', type: 'SALON' })
  const x = api.extra.get(shop.id as string)!
  x.level = { now: null, requested: 'CITY_BRAND', brandName: 'looks  salon', branchName: 'Yapral', brandId: null }
  await signedIn(context, api)
  await page.goto(`/shops/${shop.id as string}`)
  await expect(page.getByText('The owner asked for City Brand: link the brand below, or set another level. Then approve.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Approve', exact: true })).toBeDisabled()
  const level = page.getByRole('region', { name: 'Kind and level' })
  await expect(level).toContainText('The owner wrote: looks salon, branch Yapral')
  await level.getByRole('button', { name: 'City Brand' }).click()
  await expect(page.getByRole('dialog')).toContainText('It is what the owner asked for.')
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
  await level.getByRole('button', { name: 'Link the brand' }).click()
  const sheet = page.getByRole('dialog', { name: 'Link the brand' })
  await expect(sheet.getByRole('list', { name: 'Brands found' })).toContainText('Looks Salon · 4 branches')
  // Written the same but for capitals and spaces: no second one is offered
  await expect(sheet.getByRole('button', { name: /as a new brand/ })).toHaveCount(0)
  await sheet.getByRole('button', { name: 'Link to Looks Salon' }).click()
  await expect(page.getByText('Linked to Looks Salon.')).toBeVisible()
  await expect(level).toContainText('Linked to Looks Salon · 5 branches')
  expect(body(api, '/brand')).toEqual({ version: 3, brandId: 'brand-1' })
  expect(await fits(page)).toBe(true)

  await page.getByRole('button', { name: 'Approve', exact: true }).click()
  await page.getByRole('dialog').getByLabel('The same person as on our call or video').check()
  await page.getByRole('dialog').getByRole('button', { name: 'Approve' }).click()
  await expect(page.getByText('Approved. The business is live now.')).toBeVisible()
  await expect(level.getByRole('button', { name: 'City Brand' })).toHaveAttribute('aria-pressed', 'true')

  // Its level needs a brand: taking it off is refused in words; another, new brand is added and linked
  await level.getByRole('button', { name: 'Change the brand' }).click()
  await sheet.getByRole('button', { name: 'Take it off Looks Salon' }).click()
  await expect(sheet.getByRole('alert')).toContainText("Its level is a brand's, so it needs a brand.")
  await sheet.getByLabel("The brand's name").fill('Green Trends')
  await sheet.getByRole('button', { name: /Add “Green Trends” as a new brand and link it/ }).click()
  await expect(page.getByText('Linked to Green Trends.')).toBeVisible()
  expect(api.brands.map((b) => [b.name, b.branches])).toEqual([['Looks Salon', 4], ['Green Trends', 1]])
})

test('keeping the level customers see answers a brand the owner asked for: he is told, and Approve is on again', async ({ page, context, api }) => {
  const shop = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED' }, { approvedBefore: true, rechecking: true })
  api.extra.get(shop.id as string)!.level = { now: 'PREMIUM', requested: 'BIG_BRAND', brandName: 'Naturals', branchName: 'Yapral', brandId: null }
  await signedIn(context, api)
  await page.goto(`/shops/${shop.id as string}`)
  await expect(page.getByRole('button', { name: 'Approve', exact: true })).toBeDisabled()
  await page.getByRole('region', { name: 'Kind and level' }).getByRole('button', { name: 'Premium' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Set it' }).click()
  await expect(page.getByText('Level set to Premium. The owner is told.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Approve', exact: true })).toBeEnabled()
})

test('an older backend sends none of this: the page is as before', async ({ page, context, api }) => {
  const shop = api.addShop({ name: 'Shine Salon', type: 'SALON' }, { photos: null })
  await signedIn(context, api)
  await page.goto(`/shops/${shop.id as string}`)
  await expect(page.getByRole('button', { name: 'Front photo, tap to enlarge' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Kind and level' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Approve', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Approve' }).click()
  await expect(page.getByText('Approved. The business is live now.')).toBeVisible()
  expect(body(api, '/approve')).toEqual({ version: 3 })
})

const asha = { id: 'u1', name: 'Asha Field' }

test('a field agent sees the level and the brand link read-only, with one line saying only a super admin changes them; ordinary levels stay theirs', async ({ page, context, api }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  api.brands = [{ id: 'brand-1', name: 'Looks Salon', branches: 4 }]
  const shop = api.addShop({ name: 'Looks Yapral', type: 'SALON', assignedTo: asha })
  const x = api.extra.get(shop.id as string)!
  x.level = { now: 'PREMIUM', requested: 'CITY_BRAND', brandName: 'Looks Salon', branchName: 'Yapral', brandId: null }
  await signedIn(context, api, 'ADMIN')
  await page.goto(`/shops/${shop.id as string}`)
  const level = page.getByRole('region', { name: 'Kind and level' })
  await expect(level).toContainText('The owner wrote: Looks Salon, branch Yapral')
  await expect(level).toContainText('Not linked to a brand yet')
  await expect(level.getByText('Only a super admin can set City Brand or Big Brand, or link and unlink branches.')).toBeVisible()
  // Read-only: no link button, the two brand levels can't be pressed; the ordinary ones can
  await expect(level.getByRole('button', { name: 'Link the brand' })).toHaveCount(0)
  await expect(level.getByRole('button', { name: 'City Brand' })).toBeDisabled()
  await expect(level.getByRole('button', { name: 'Big Brand' })).toBeDisabled()
  await expect(level.getByRole('button', { name: 'Neighbourhood' })).toBeEnabled()
  // Approve says who can link it
  await expect(page.getByText('The owner asked for City Brand: a super admin links the brand, or you set another level. Then approve.')).toBeVisible()
  await level.getByRole('button', { name: 'Neighbourhood' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Set it' }).click()
  await expect(page.getByText('Level set to Neighbourhood. The owner is told.')).toBeVisible()
  expect(await fits(page)).toBe(true)

  // Once a super admin linked it, the agent sees the link, still read-only
  x.level.brandId = 'brand-1'
  await page.reload()
  await expect(level).toContainText('Linked to Looks Salon · 4 branches')
  await expect(level.getByRole('button', { name: 'Change the brand' })).toHaveCount(0)
  expect(api.calls.filter((c) => c.path.endsWith('/brand') && c.method === 'PUT')).toHaveLength(0)
})

test('a super admin is the one who sees the brand controls: the line is not shown to them', async ({ page, context, api }) => {
  const shop = api.addShop({ name: 'Looks Yapral', type: 'SALON' })
  api.extra.get(shop.id as string)!.level = { now: null, requested: 'CITY_BRAND', brandName: 'Looks Salon', branchName: 'Yapral', brandId: null }
  await signedIn(context, api)
  await page.goto(`/shops/${shop.id as string}`)
  const level = page.getByRole('region', { name: 'Kind and level' })
  await expect(level.getByRole('button', { name: 'Link the brand' })).toBeVisible()
  await expect(level.getByRole('button', { name: 'City Brand' })).toBeEnabled()
  await expect(level.getByText('Only a super admin can set City Brand', { exact: false })).toHaveCount(0)
})

test("the backend's refusal (SUPER_ADMIN_ONLY: the role changed while the page was open) is said plainly on the level and on the link", async ({ page, context, api }) => {
  api.brands = [{ id: 'brand-1', name: 'Looks Salon', branches: 4 }]
  const shop = api.addShop({ name: 'Looks Yapral', type: 'SALON', assignedTo: asha })
  const x = api.extra.get(shop.id as string)!
  x.level = { now: null, requested: 'CITY_BRAND', brandName: 'Looks Salon', branchName: 'Yapral', brandId: null }
  await signedIn(context, api)
  await page.goto(`/shops/${shop.id as string}`)
  const level = page.getByRole('region', { name: 'Kind and level' })
  await level.getByRole('button', { name: 'Link the brand' }).click()
  const sheet = page.getByRole('dialog', { name: 'Link the brand' })
  await expect(sheet.getByRole('button', { name: 'Link to Looks Salon' })).toBeVisible()
  api.setRole('ADMIN') // taken off the super admins meanwhile; this page still shows the controls
  await sheet.getByRole('button', { name: 'Link to Looks Salon' }).click()
  // Said on the page itself: the role is read again at the same moment and may reload the page, but the words stay
  await expect(page.getByText('Only a super admin can set a brand level or link branches. Ask one to do it.')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(x.level.brandId).toBeNull()
})
