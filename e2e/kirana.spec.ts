import { expect, signedIn, test } from './helpers'
import { MockApi } from './mockApi'

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
const todayIst = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)
const KIRANA = '/api/v1/admin/kirana'

function review(id: string, code: string, minutesAgo: number, names: [string, string]) {
  return {
    id, code, kind: 'CONFLICT', status: 'OPEN', shopName: 'Sri Ganesh Kirana', note: null, createdAt: ago(minutesAgo),
    item: { id: `${id}-a`, name: names[0], brand: 'Tata', size: '1 kg', mrpPaise: 2800, shops: 3 },
    other: { id: `${id}-b`, name: names[1], brand: null, size: null, mrpPaise: null, shops: 1 },
  }
}

test('a super admin finds every kirana screen under More → Kirana', async ({ page, context, api }) => {
  await signedIn(context, api, 'SUPER_ADMIN')
  await page.goto('/more')
  await page.getByRole('link', { name: /^▦ Kirana/ }).click()
  await expect(page.getByRole('heading', { name: 'Kirana' })).toBeVisible()
  const nav = page.getByRole('navigation', { name: 'Kirana screens' })
  await expect(nav.getByRole('link')).toHaveCount(10)
  for (const name of ['Open orders', 'UPI IDs to check', 'FSSAI certificates', 'Catalogue reviews', 'Catalogue', 'Import a product master', 'GS1 lookups', 'Scan numbers', 'Failed refunds', 'Payouts']) {
    await expect(nav.getByText(name, { exact: true })).toBeVisible()
  }
})

test('a support person has no Kirana in More, and its addresses send them to their tickets', async ({ page, context, api }) => {
  await signedIn(context, api, 'ADMIN')
  api.user = { ...api.user, designation: 'SUPPORT' }
  await page.goto('/more')
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
  await expect(page.getByRole('link', { name: /^▦ Kirana/ })).toBeHidden()
  await page.goto('/kirana/orders')
  await expect(page).toHaveURL(/\/tickets/)
  expect(api.calls.some((c) => c.path.startsWith(KIRANA))).toBe(false)
})

test('a field agent sees only open orders and UPI IDs, with no Cancel; super-admin screens are not reachable', async ({ page, context, api }) => {
  api.kirana.orders.push({ id: 'o1', orderNo: 1041, shopId: 's1', shopName: 'Sri Ganesh Kirana', shopPhone: '9848012399', status: 'ACCEPTED', placedAt: ago(180), assignee: 'u1' })
  // Another agent's shop: not theirs to see (OnlineService.onlyAssignedTo)
  api.kirana.orders.push({ id: 'o9', orderNo: 1099, shopId: 's9', shopName: 'Someone Else Kirana', shopPhone: '9848012300', status: 'ACCEPTED', placedAt: ago(200), assignee: 'u5' })
  await signedIn(context, api, 'ADMIN')
  await page.goto('/more')
  await page.getByRole('link', { name: /^▦ Kirana/ }).click()
  const nav = page.getByRole('navigation', { name: 'Kirana screens' })
  await expect(nav.getByRole('link')).toHaveCount(2)
  await nav.getByRole('link', { name: /Open orders/ }).click()
  const card = page.getByRole('list', { name: 'Open orders' }).getByRole('listitem')
  await expect(card).toHaveCount(1)
  await expect(card).toContainText('Order #1041')
  await expect(card.getByRole('link', { name: /Call the shop/ })).toHaveAttribute('href', 'tel:+919848012399')
  await expect(page.getByRole('button', { name: 'Cancel and refund' })).toBeHidden()
  for (const path of ['/kirana/payouts', '/kirana/fssai', '/kirana/catalogue', '/kirana/import']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { name: 'Businesses' })).toBeVisible()
  }
  // Never asked for what the backend would refuse them
  expect(api.calls.filter((c) => c.path.startsWith(KIRANA)).every((c) => c.path.startsWith(`${KIRANA}/orders/open`) || c.path === `${KIRANA}/waiting`)).toBe(true)
})

test('catalogue reviews: oldest first, decided with one tap; someone deciding first is said and the list re-read', async ({ page, context, api }) => {
  api.kirana.reviews.push(review('r2', '8901058000017', 30, ['Tata Salt 1 kg', 'Tata Salt Lite']))
  api.kirana.reviews.push(review('r1', '8901063010017', 90, ['Parle-G 100 g', 'Parle Krackjack']))
  await signedIn(context, api, 'SUPER_ADMIN')
  await page.goto('/kirana/reviews')
  const cards = page.getByRole('list', { name: 'Reviews' }).getByRole('listitem')
  await expect(cards).toHaveCount(2)
  await expect(cards.first()).toContainText('8901063010017')
  await expect(cards.first()).toContainText('Shops disagree')
  await expect(cards.first()).toContainText('3 shops say this')

  // Main path: the catalogue's item is right
  await cards.first().getByRole('region', { name: 'The catalogue says now' }).getByRole('button', { name: "It's this one: barcode 8901063010017 is Parle-G 100 g" }).click()
  // Asked first: it changes every shop's scan and can't be undone; Back sends nothing
  const sure = page.getByRole('dialog', { name: 'Barcode 8901063010017 is "Parle-G 100 g"?' })
  await sure.getByRole('button', { name: 'Back' }).click()
  expect(api.kirana.decisions).toEqual([])
  await cards.first().getByRole('region', { name: 'The catalogue says now' }).getByRole('button', { name: /It's this one/ }).click()
  await sure.getByRole('button', { name: "Yes, it's this one" }).click()
  await expect(page.getByText('Decided: barcode 8901063010017 is "Parle-G 100 g" for every shop from now on.')).toBeVisible()
  await expect(cards).toHaveCount(1)
  expect(api.kirana.decisions).toEqual([{ reviewId: 'r1', itemId: 'r1-a' }])

  // Someone else decides the other one meanwhile: 409 REVIEW_DONE
  api.kirana.reviews.find((r) => r.id === 'r2')!.status = 'DONE'
  await cards.first().getByRole('region', { name: 'Another shop says' }).getByRole('button', { name: /It's this one/ }).click()
  await page.getByRole('button', { name: "Yes, it's this one" }).click()
  await expect(page.getByText('Barcode 8901058000017: Someone else decided this barcode meanwhile. The list now shows what is left.')).toBeVisible()
  await expect(page.getByText('Nothing to decide')).toBeVisible()
})

test('import: the CSV goes up and the result lists every bad row; a file over 2 MB is refused before sending', async ({ page, context, api }) => {
  api.kirana.catalogue.push(MockApi.catalogueItem({ id: 'ci-salt', name: 'Tata Salt 1 kg', codes: ['8901058000016'] }))
  await signedIn(context, api, 'SUPER_ADMIN')
  await page.goto('/kirana/import')

  // Too big: said at once, Import stays off, nothing is sent
  await page.getByLabel('CSV file').setInputFiles({ name: 'huge.csv', mimeType: 'text/csv', buffer: Buffer.alloc(2 * 1024 * 1024 + 1, 'a') })
  await expect(page.getByRole('alert')).toContainText('This file is 2.1 MB: at most 2 MB at a time. Split it into smaller files')
  await expect(page.getByRole('button', { name: 'Import' })).toBeDisabled()
  expect(api.calledTimes('POST', `${KIRANA}/catalogue/import`)).toBe(0)

  const csv = [
    'Barcode,Name,Brand,Size,MRP',
    '8901063010017,Parle-G,Parle,100 g,10',   // new
    '8901058000016,Tata Salt 1 kg,Tata,1 kg,28',   // the catalogue has it: confirmed
    '8901058000017,Bad check digit,,,',   // check digit wrong
    '8901030865275,,,,',   // no name
    '8901030865275,Lifebuoy Soap,HUL,125 g,40',   // new
  ].join('\n')
  await page.getByLabel('CSV file').setInputFiles({ name: 'master.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await expect(page.getByText('master.csv ·')).toBeVisible()
  await page.getByRole('button', { name: 'Import' }).click()
  const result = page.getByRole('region', { name: 'Import result' })
  await expect(result.getByText('Imported master.csv: 5 rows read.')).toBeVisible()
  await expect(result.getByText('New barcodes added')).toBeVisible()
  const left = result.getByRole('list', { name: 'Rows left out' }).getByRole('listitem')
  await expect(left).toHaveText(["Line 4: The barcode isn't valid", 'Line 5: The name is missing'])
  expect(api.kirana.imports).toHaveLength(1)
  expect(api.kirana.imports[0]).toBe(csv)
  expect(api.kirana.catalogue).toHaveLength(3)
})

test('catalogue: 50 a page with Show more, search, and an edit whose server reasons show on the fields', async ({ page, context, api }) => {
  for (let i = 1; i <= 60; i++) api.kirana.catalogue.push(MockApi.catalogueItem({ id: `ci-${String(i).padStart(3, '0')}`, name: `Item ${String(i).padStart(3, '0')}`, codes: [`89000000${String(i).padStart(5, '0')}`] }))
  api.kirana.catalogue.push(MockApi.catalogueItem({ id: 'ci-salt', name: 'Tata Salt', brand: 'Tata', size: '1 kg', mrpPaise: 2800, codes: ['8901058000017'], version: 4 }))
  await signedIn(context, api, 'SUPER_ADMIN')
  await page.goto('/kirana/catalogue')
  const cards = page.getByRole('list', { name: 'Catalogue items' }).getByRole('listitem')
  await expect(cards).toHaveCount(50)
  await page.getByRole('button', { name: 'Show more items' }).click()
  await expect(cards).toHaveCount(61)
  await expect(page.getByRole('button', { name: 'Show more items' })).toBeHidden()

  await page.getByLabel('Find an item').fill('salt')
  await expect(cards).toHaveCount(1)
  await expect(cards.first()).toContainText('Tata · 1 kg · MRP ₹28')
  await page.getByRole('button', { name: 'Edit Tata Salt' }).click()
  const sheet = page.getByRole('dialog', { name: 'Edit Tata Salt' })
  // The app's own check first
  await sheet.getByLabel('MRP in ₹').fill('0')
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(sheet.getByText('The MRP must be more than ₹0')).toBeVisible()
  expect(api.calledTimes('PATCH', `${KIRANA}/catalogue/`)).toBe(0)
  // The backend's reason, on its field (a hidden character the app can't see)
  await sheet.getByLabel('MRP in ₹').fill('30')
  await sheet.getByLabel('Brand (optional)').fill('Ta​ta Consumer')
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(sheet.locator('#cat-brand-error')).toHaveText('contains invisible or special characters')
  await sheet.getByLabel('Brand (optional)').fill('Tata Consumer')
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Saved "Tata Salt". Every shop\'s scan shows it from now on.')).toBeVisible()
  await expect(cards.first()).toContainText('Tata Consumer · 1 kg · MRP ₹30')
  const patch = api.calls.filter((c) => c.method === 'PATCH').pop()
  expect(patch?.body).toEqual({ version: 4, brand: 'Tata Consumer', mrpPaise: 3000 })

  // Someone else saves it while this admin types: what they typed stays, what was saved shows, Save again works
  await page.getByRole('button', { name: 'Edit Tata Salt' }).click()
  await sheet.getByLabel('Size (optional)').fill('1 kg pack')
  const salt = api.kirana.catalogue.find((x) => x.id === 'ci-salt')!
  Object.assign(salt, { mrpPaise: 3200, version: (salt.version as number) + 1 })
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(sheet.getByText(/Someone saved this item after you opened it\. It now reads:/)).toBeVisible()
  await expect(sheet.getByText(/MRP ₹32/)).toBeVisible()
  await expect(sheet.getByLabel('Size (optional)')).toHaveValue('1 kg pack')
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Saved "Tata Salt". Every shop\'s scan shows it from now on.')).toBeVisible()
  // Only what this admin changed, on the newer version: the other admin's MRP stays
  expect(api.calls.filter((c) => c.method === 'PATCH').pop()?.body).toEqual({ version: 6, size: '1 kg pack' })
  expect(salt.mrpPaise).toBe(3200)
})

test('a GS1 lookup GS1 refused leads to its catalogue item, with what it means first', async ({ page, context, api }) => {
  api.kirana.gs1.push({ id: 'g1', kind: 'CODE', code: '8901058000017', status: 'REFUSED', note: 'Brand differs', shopName: 'Sri Ganesh Kirana', itemName: 'Tata Salt', productName: null, tries: 1, updatedAt: ago(5) })
  api.kirana.catalogue.push(MockApi.catalogueItem({ id: 'ci-salt', name: 'Tata Salt', codes: ['8901058000017'] }))
  await signedIn(context, api, 'SUPER_ADMIN')
  await page.goto('/kirana/gs1')
  await expect(page.getByText(/didn’t match ours .* the shops keep their own name and picture/)).toBeVisible()
  await page.getByRole('link', { name: 'Find it in the catalogue' }).click()
  await expect(page).toHaveURL(/\/kirana\/catalogue\?q=8901058000017/)
  await expect(page.getByLabel('Find an item')).toHaveValue('8901058000017')
  await expect(page.getByRole('list', { name: 'Catalogue items' }).getByRole('listitem')).toHaveCount(1)
})

test('what waits shows where the team looks: Businesses, the More tab, More and each Kirana screen', async ({ page, context, api }) => {
  api.kirana.orders.push({ id: 'o1', orderNo: 1041, shopId: 's1', shopName: 'Sri Ganesh Kirana', shopPhone: null, status: 'PLACED', placedAt: ago(200) })
  api.kirana.upi.push({ shopId: 's1', shopName: 'Sri Ganesh Kirana', upiId: 'g@ybl', changedAt: ago(30) })
  api.kirana.refunds.push({ id: 'rf1', checkoutId: 'chk-1', amountPaise: 1000, reason: 'CANCELLED', failure: null, updatedAt: ago(10) })
  await signedIn(context, api, 'SUPER_ADMIN')
  await page.goto('/')
  await expect(page.getByText('Kirana waiting:')).toBeVisible()
  await expect(page.getByRole('link', { name: '1 open orders' })).toHaveAttribute('href', '/kirana/orders')
  await expect(page.getByRole('link', { name: '1 failed refunds' })).toHaveAttribute('href', '/kirana/refunds')
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /More.*3 kirana things waiting/ })).toBeVisible()
  await page.goto('/more')
  await expect(page.getByRole('link', { name: /Kirana.*3 waiting/ })).toBeVisible()
  await page.goto('/kirana')
  const nav = page.getByRole('navigation', { name: 'Kirana screens' })
  await expect(nav.getByRole('link', { name: /Open orders.*1 waiting/ })).toBeVisible()
  await expect(nav.getByRole('link', { name: /Catalogue reviews/ })).not.toContainText('waiting')
})

test('an FSSAI decision made on what another admin changed meanwhile is refused and the list read again', async ({ page, context, api }) => {
  api.kirana.fssai.push({ shopId: 's1', shopName: 'Sri Ganesh Kirana', number: '10022013000s1', fileId: 'f-s1', status: 'CHECKING', reason: null, tries: 5, checkedAt: ago(30), keptUntil: null })
  await signedIn(context, api, 'SUPER_ADMIN')
  await page.goto('/kirana/fssai')
  const cards = page.getByRole('list', { name: 'Certificates' }).getByRole('listitem')
  await cards.first().getByRole('button', { name: 'Approve' }).click()
  // Another admin refused it meanwhile
  Object.assign(api.kirana.fssai[0], { status: 'REJECTED', reason: 'Blurred' })
  const approve = page.getByRole('dialog', { name: "Approve Sri Ganesh Kirana's FSSAI licence?" })
  await approve.getByLabel('Valid until, as printed').fill('2030-03-31')
  await approve.getByRole('button', { name: 'Approve' }).click()
  await expect(page.getByText(/Sri Ganesh Kirana: This certificate changed after you opened it/)).toBeVisible()
  await expect(page.getByText(/No certificate|Nothing to check/)).toBeVisible()
  expect(api.kirana.fssai[0].status).toBe('REJECTED')
})

test('GS1 lookups: counts per status, 50 a page; a failed Show more keeps the rows and says so', async ({ page, context, api }) => {
  for (let i = 0; i < 55; i++) {
    api.kirana.gs1.push({ id: `g${i}`, kind: 'CODE', code: `890100000${String(i).padStart(4, '0')}`, status: 'REFUSED', note: 'GS1 names another product', tries: 1, shopId: null, shopName: null, productId: null, productName: null, itemName: `Refused ${i}`, updatedAt: ago(i) })
  }
  api.kirana.gs1.push({ id: 'w1', kind: 'NAME', code: null, status: 'WAITING', note: null, tries: 0, shopId: 's1', shopName: 'Sri Ganesh Kirana', productId: 'p1', productName: 'Loose rice', itemName: null, updatedAt: ago(5) })
  await signedIn(context, api, 'SUPER_ADMIN')
  await page.goto('/kirana/gs1')
  await expect(page.getByRole('button', { name: 'Refused (55)' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Waiting (1)' })).toBeVisible()
  const cards = page.getByRole('list', { name: 'Lookups' }).getByRole('listitem')
  await expect(cards).toHaveCount(50)
  await expect(cards.first()).toContainText('Refused 0')

  api.kirana.failPages = 3   // the first try and both automatic retries
  await page.getByRole('button', { name: 'Show more lookups' }).click()
  await expect(page.getByRole('alert')).toContainText("Couldn't load more")
  await expect(page.getByRole('alert')).toContainText('The rows above are kept')
  await expect(cards).toHaveCount(50)
  await page.getByRole('button', { name: 'Show more lookups' }).click()
  await expect(cards).toHaveCount(55)
  await expect(page.getByRole('alert')).toBeHidden()

  await page.getByRole('button', { name: 'Waiting (1)' }).click()
  await expect(page).toHaveURL(/status=WAITING/)
  await expect(cards).toHaveCount(1)
  await expect(cards.first()).toContainText('Loose rice')
  await expect(cards.first()).toContainText('Product without a barcode')
})

test('scan numbers: a table per day, for 1 to 90 days', async ({ page, context, api }) => {
  const day = (n: number) => new Date(Date.parse(todayIst()) - n * 86_400_000).toISOString().slice(0, 10)
  api.kirana.scans.push({ day: day(0), shops: 4, scans: 200, unknown: 25, unknownRate: 0.125, sure: 10, picked: 8, created: 7 })
  api.kirana.scans.push({ day: day(20), shops: 2, scans: 50, unknown: 5, unknownRate: 0.1, sure: 1, picked: 2, created: 2 })
  await signedIn(context, api, 'SUPER_ADMIN')
  await page.goto('/kirana/scans')
  await expect(page.getByRole('button', { name: '30 days' })).toHaveAttribute('aria-pressed', 'true')
  const rows = page.getByRole('table', { name: 'Scans per day' }).getByRole('row')
  await expect(rows).toHaveCount(3)
  await expect(rows.nth(1)).toContainText('25 (12.5%)')
  await page.getByRole('button', { name: '7 days' }).click()
  await expect(rows).toHaveCount(2)
  expect(api.calls.some((c) => c.path === `${KIRANA}/scans/stats?days=7`)).toBe(true)
})

test('FSSAI: approve with the date as printed; a refusal needs the reason the owner reads', async ({ page, context, api }) => {
  const cert = (shopId: string, shopName: string, minutes: number) => ({ shopId, shopName, number: `1002201300${shopId}`, fileId: `f-${shopId}`, status: 'CHECKING', reason: 'Our team is checking it', tries: 5, checkedAt: ago(minutes), keptUntil: null })
  api.kirana.fssai.push(cert('s1', 'Sri Ganesh Kirana', 30), cert('s2', 'Lakshmi Stores', 60))
  api.kirana.fssai.push({ ...cert('s3', 'Old Refusal', 10), status: 'REJECTED', reason: 'Blurred' })
  await signedIn(context, api, 'SUPER_ADMIN')
  await page.goto('/kirana/fssai')
  const cards = page.getByRole('list', { name: 'Certificates' }).getByRole('listitem')
  await expect(cards).toHaveCount(2)
  await expect(cards.first()).toContainText('Lakshmi Stores')

  await cards.first().getByRole('button', { name: 'Approve' }).click()
  const approve = page.getByRole('dialog', { name: "Approve Lakshmi Stores's FSSAI licence?" })
  await approve.getByRole('button', { name: 'Approve' }).click()
  await expect(approve.getByText('Enter the date the licence is valid until, as printed')).toBeVisible()
  await approve.getByLabel('Valid until, as printed').fill('2030-03-31')
  await approve.getByRole('button', { name: 'Approve' }).click()
  await expect(page.getByText("Approved: Lakshmi Stores's licence is verified until 31 Mar 2030.")).toBeVisible()
  await expect(cards).toHaveCount(1)

  await cards.first().getByRole('button', { name: 'Refuse' }).click()
  const refuse = page.getByRole('dialog', { name: "Refuse Sri Ganesh Kirana's FSSAI licence?" })
  await refuse.getByRole('button', { name: 'Refuse' }).click()
  await expect(refuse.getByText('Say why, so the owner knows what to fix')).toBeVisible()
  expect(api.kirana.decisions).toHaveLength(1)
  await refuse.getByLabel('Why (the owner reads this)').fill('The certificate is for another address')
  await refuse.getByRole('button', { name: 'Refuse' }).click()
  await expect(page.getByText("Refused: Sri Ganesh Kirana's owner is told why.")).toBeVisible()
  // Sent with the certificate and status the list showed (FSSAI_CHANGED if another came or someone decided)
  expect(api.kirana.decisions[1]).toEqual({ shopId: 's1', verified: false, reason: 'The certificate is for another address', fileId: 'f-s1', status: 'CHECKING' })

  await page.getByRole('button', { name: 'Refused' }).click()
  await expect(cards).toHaveCount(2)
  await expect(cards.first()).toContainText('Sri Ganesh Kirana')
})

test('open orders: a super admin cancels one with a reason behind a confirm sheet; no reason, nothing sent', async ({ page, context, api }) => {
  api.kirana.orders.push({ id: 'o1', orderNo: 1041, shopId: 's1', shopName: 'Sri Ganesh Kirana', shopPhone: '9848012399', status: 'PLACED', placedAt: ago(200) })
  api.kirana.orders.push({ id: 'o2', orderNo: 1050, shopId: 's2', shopName: 'Lakshmi Stores', shopPhone: null, status: 'PACKED', placedAt: ago(150) })
  api.kirana.orders.push({ id: 'o3', orderNo: 1060, shopId: 's2', shopName: 'Lakshmi Stores', shopPhone: null, status: 'PLACED', placedAt: ago(30) })   // not 2 hours yet
  await signedIn(context, api, 'SUPER_ADMIN')
  await page.goto('/kirana/orders')
  const cards = page.getByRole('list', { name: 'Open orders' }).getByRole('listitem')
  await expect(cards).toHaveCount(2)
  await expect(cards.first()).toContainText('Order #1041')
  await expect(cards.first()).toContainText('Not accepted yet')

  await cards.first().getByRole('button', { name: 'Cancel and refund' }).click()
  const sheet = page.getByRole('dialog', { name: 'Cancel order #1041?' })
  await expect(sheet).toContainText('refunded in full')
  await sheet.getByRole('button', { name: 'Cancel the order and refund' }).click()
  await expect(sheet.getByText('Say why (the customer is told)')).toBeVisible()
  expect(api.calledTimes('POST', `${KIRANA}/orders/`)).toBe(0)
  await sheet.getByLabel('Why (the customer is told)').fill('The shop is closed for a wedding')
  await sheet.getByRole('button', { name: 'Cancel the order and refund' }).click()
  await expect(page.getByText('Order #1041 cancelled. The customer is refunded in full and told why.')).toBeVisible()
  await expect(cards).toHaveCount(1)
  expect(api.kirana.orders[0].cancelReason).toBe('Cancelled by Clozest: The shop is closed for a wedding')

  // Delivered meanwhile: 409 WRONG_STATUS, nothing cancelled, said so
  api.kirana.orders[1].status = 'DELIVERED'
  await cards.first().getByRole('button', { name: 'Cancel and refund' }).click()
  await page.getByLabel('Why (the customer is told)').fill('Shop not answering')
  await page.getByRole('button', { name: 'Cancel the order and refund' }).click()
  await expect(page.getByText("Order #1050: This order isn't open any more (it was delivered meanwhile): nothing was cancelled.")).toBeVisible()
  await expect(page.getByText('No order is stuck')).toBeVisible()
})

test('UPI IDs: compared with the one before and checked with the ID shown; a change meanwhile is refused; a failed refresh keeps the rows', async ({ page, context, api }) => {
  api.kirana.upi.push({ shopId: 's1', shopName: 'Sri Ganesh Kirana', upiId: 'ganesh@okaxis', previousId: 'ganesh.old@ybl', ownerPhone: '9848012399', changedAt: ago(300), assignee: 'u1' })
  api.kirana.upi.push({ shopId: 's2', shopName: 'Lakshmi Stores', upiId: 'lakshmi.stores.yapral.long.name@okhdfcbank', previousId: null, ownerPhone: null, changedAt: ago(100), assignee: 'u1' })
  api.kirana.upi.push({ shopId: 's3', shopName: 'Third Kirana', upiId: 'third@ybl', previousId: null, ownerPhone: null, changedAt: ago(50), assignee: 'u1' })
  api.kirana.upi.push({ shopId: 's9', shopName: 'Not Mine Kirana', upiId: 'other@ybl', previousId: null, ownerPhone: null, changedAt: ago(400), assignee: 'u5' })
  await signedIn(context, api, 'ADMIN')   // a field agent: only the shops assigned to them
  await page.goto('/kirana/upi')
  const cards = page.getByRole('list', { name: 'UPI IDs to check' }).getByRole('listitem')
  await expect(cards).toHaveCount(3)
  await expect(cards.first()).toContainText('New: ganesh@okaxis')
  await expect(cards.first()).toContainText('Before: ganesh.old@ybl')
  await expect(cards.first().getByRole('link', { name: /Call the owner/ })).toHaveAttribute('href', 'tel:+919848012399')
  await expect(page.getByText("If it isn't theirs, don't tap anything")).toBeVisible()

  // The owner changed it again while the agent was on the phone: refused, and the new one shows
  api.kirana.upi[0].upiId = 'ganesh.third@okaxis'
  await cards.first().getByRole('button', { name: "Checked: ganesh@okaxis is Sri Ganesh Kirana's owner's UPI ID" }).click()
  await expect(page.getByText(/Sri Ganesh Kirana: The shop changed its UPI ID again .* It is now ganesh.third@okaxis\./)).toBeVisible()
  await expect(cards.first()).toContainText('New: ganesh.third@okaxis')
  await cards.first().getByRole('button', { name: /Checked: ganesh.third@okaxis/ }).click()
  await expect(page.getByText('Sri Ganesh Kirana: payouts go to ganesh.third@okaxis again.')).toBeVisible()
  expect(api.kirana.checkedUpi).toEqual([{ shopId: 's1', upiId: 'ganesh.third@okaxis' }])
  await expect(cards).toHaveCount(2)

  // Reading the list again fails (and its automatic retries): the checked row is gone at once, the others stay, said
  api.kirana.failReads = 3
  await cards.first().getByRole('button', { name: /Checked: lakshmi/ }).click()
  await expect(page.getByText(/Couldn't refresh the list: .*What is shown below was read before/)).toBeVisible()
  await expect(cards).toHaveCount(1)
  await expect(cards.first()).toContainText('Third Kirana')
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(cards).toHaveCount(1)
})

test('failed refunds: a first read that fails offers Try again; listed newest first; a full list says it is cut at 100', async ({ page, context, api }) => {
  api.kirana.refunds.push({ id: 'rf1', checkoutId: 'chk-1', amountPaise: 45_050, reason: 'MISSING', failure: 'The UPI account is closed', updatedAt: ago(10) })
  for (let i = 0; i < 100; i++) api.kirana.refunds.push({ id: `rf-old-${i}`, checkoutId: `chk-old-${i}`, amountPaise: 1000, reason: 'CANCELLED', failure: null, updatedAt: ago(1000 + i) })
  await signedIn(context, api, 'SUPER_ADMIN')
  api.kirana.failReads = 3   // the first try and both automatic retries
  await page.goto('/kirana/refunds')
  await expect(page.getByText('Something went wrong. Please try again.')).toBeVisible()
  await page.getByRole('button', { name: 'Try again' }).click()
  const cards = page.getByRole('list', { name: 'Failed refunds' }).getByRole('listitem')
  await expect(cards).toHaveCount(100)
  await expect(cards.first()).toContainText('₹450.50')
  await expect(cards.first()).toContainText('Items the shop didn’t have')
  await expect(cards.first()).toContainText('The UPI account is closed')
  await expect(page.getByText('Showing the first 100 refunds (newest first): there may be more.')).toBeVisible()
})

test('a failed refund names its order, shops and customer, and is settled once with how it was paid', async ({ page, context, api }) => {
  api.kirana.refunds.push({ id: 'rf1', checkoutId: 'chk-1', amountPaise: 45_050, reason: 'MISSING', failure: 'The UPI account is closed', updatedAt: ago(10), orderNos: '1042, 1043', shopNames: 'Sri Ganesh Kirana, Lakshmi Stores', customerPhone: '9848044004', paymentId: 'pay_123' })
  api.kirana.refunds.push({ id: 'rf2', checkoutId: 'chk-2', amountPaise: 1000, reason: 'CANCELLED', failure: null, updatedAt: ago(20), orderNos: '1050', shopNames: 'Lakshmi Stores', customerPhone: null, paymentId: null })
  await signedIn(context, api, 'SUPER_ADMIN')
  await page.goto('/kirana/refunds')
  const cards = page.getByRole('list', { name: 'Failed refunds' }).getByRole('listitem')
  await expect(cards.first()).toContainText('Order #1042, #1043')
  await expect(cards.first()).toContainText('Sri Ganesh Kirana, Lakshmi Stores')
  await expect(cards.first()).toContainText('pay_123')
  await expect(cards.first().getByRole('link', { name: /Call the customer/ })).toHaveAttribute('href', 'tel:+919848044004')
  await expect(cards.nth(1)).toContainText('The customer deleted their account: no phone.')

  await cards.first().getByRole('button', { name: /Settled: ₹450.50 refund of order #1042, 1043/ }).click()
  const sheet = page.getByRole('dialog', { name: /Settled ₹450.50/ })
  await sheet.getByRole('button', { name: 'Mark settled' }).click()
  await expect(sheet.getByText(/Say how it was paid back/)).toBeVisible()
  await sheet.getByLabel('How it was paid back').fill('Paid by UPI to 98480 44004')
  await sheet.getByRole('button', { name: 'Mark settled' }).click()
  await expect(page.getByText('Settled: ₹450.50 (order #1042, 1043). The customer sees the refund as done.')).toBeVisible()
  await expect(cards).toHaveCount(1)
  expect(api.kirana.refunds[0].settled).toBe('Paid by UPI to 98480 44004')

  // Settled by another admin meanwhile: said, and the list read again
  api.kirana.refunds[1].settled = 'Cash'
  await cards.first().getByRole('button', { name: /Settled/ }).click()
  await page.getByLabel('How it was paid back').fill('Paid in cash')
  await page.getByRole('button', { name: 'Mark settled' }).click()
  await expect(page.getByText(/₹10 \(order #1050\): This isn't waiting any more/)).toBeVisible()
  await expect(page.getByText('No failed refunds')).toBeVisible()
})

test('payouts: by status; Retry on a failed one sends it again once', async ({ page, context, api }) => {
  api.kirana.payouts.push({ id: 'po1', shopId: 's1', shopName: 'Sri Ganesh Kirana', amountPaise: 1_25_000, upiId: 'ganesh@okaxis', status: 'FAILED', failure: 'Invalid UPI ID', updatedAt: ago(60), currentUpiId: 'ganesh.new@okaxis', upiRecheck: true })
  api.kirana.payouts.push({ id: 'po3', shopId: 's3', shopName: 'Same ID Stores', amountPaise: 9_000, upiId: 'same@ybl', status: 'FAILED', failure: 'Invalid UPI ID', updatedAt: ago(90), currentUpiId: 'same@ybl', upiRecheck: false })
  api.kirana.payouts.push({ id: 'po2', shopId: 's2', amountPaise: 50_000, upiId: 'lakshmi@ybl', status: 'PROCESSED', failure: null, updatedAt: ago(30) })
  await signedIn(context, api, 'SUPER_ADMIN')
  await page.goto('/kirana/payouts')
  const cards = page.getByRole('list', { name: 'Payouts' }).getByRole('listitem')
  await expect(cards).toHaveCount(2)
  await expect(cards.first()).toContainText('₹1,250')
  await expect(cards.first().getByRole('link', { name: 'Sri Ganesh Kirana' })).toHaveAttribute('href', '/shops/s1')
  await expect(cards.first()).toContainText('Would go to ganesh.new@okaxis, once the field team checks it')
  await expect(cards.nth(1)).toContainText('Still the same UPI ID as this failed payout')
  await cards.first().getByRole('button', { name: "Retry Sri Ganesh Kirana's payout of ₹1,250" }).click()
  await expect(page.getByText("₹1,250 goes into the next payout run to the shop's UPI ID.")).toBeVisible()
  await expect(cards.first()).toContainText('Sent again')
  await expect(cards.first().getByRole('button', { name: /Retry/ })).toBeHidden()
  expect(api.kirana.retried).toEqual(['po1'])

  await page.getByRole('button', { name: 'Paid' }).click()
  await expect(page).toHaveURL(/status=PROCESSED/)
  await expect(cards).toHaveCount(1)
  await expect(cards.first()).toContainText('lakshmi@ybl')
  await expect(cards.first().getByRole('button', { name: /Retry/ })).toBeHidden()
})
