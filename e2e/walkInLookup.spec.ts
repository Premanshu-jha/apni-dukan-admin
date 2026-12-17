import type { BrowserContext } from '@playwright/test'
import { expect, signedIn, test } from './helpers'
import { MockApi } from './mockApi'

const LOOKUP = '/api/v1/admin/salon/walk-in-numbers/lookup'
const DELETE = '/api/v1/admin/salon/walk-in-numbers/delete'

/** Signed in as a support person (an ADMIN with the SUPPORT designation): only tickets, no business pages. */
async function asSupport(context: BrowserContext, api: MockApi) {
  await signedIn(context, api, 'ADMIN')
  api.user = { ...api.user, designation: 'SUPPORT', name: 'Neha Support' }
  api.team = api.team.map((m) => (m.userId === api.user.id ? { ...m, designation: 'SUPPORT', pincodes: [], name: 'Neha Support' } : m))
}

/** Three salons; the walk-in's number (9000000777, the ticket's WhatsApp) at two of them. */
function salons(api: MockApi) {
  const sharma = api.addShop({ name: 'Sharma Hair', type: 'SALON', status: 'APPROVED' }, { approvedBefore: true })
  const style = api.addShop({ name: 'Style Point', type: 'SALON', status: 'APPROVED' }, { approvedBefore: true })
  const other = api.addShop({ name: 'Ace Cuts', type: 'SALON', status: 'APPROVED' }, { approvedBefore: true })
  api.walkInNumbers.set(`${style.id}:9000000777`, { walkIns: 2, birthday: true })
  api.walkInNumbers.set(`${sharma.id}:9000000777`, { walkIns: 0, birthday: true })
  api.walkInNumbers.set(`${other.id}:9811100000`, { walkIns: 5, birthday: false })
  return { sharma, style, other }
}

test("a support person deletes a walk-in's number from the ticket: the lookup shows which salons and real counts, all chosen, one delete each", async ({ page, context, api }) => {
  await asSupport(context, api)
  const { sharma, style, other } = salons(api)
  const t = api.addWhatsAppTicket({ subject: 'Please delete my number', message: 'Delete my number from the salons' })
  await page.goto(`/tickets/${t.id}`)
  await page.getByRole('button', { name: "Delete a walk-in's number" }).click()

  const sheet = page.getByRole('dialog')
  const field = sheet.getByLabel("Walk-in's mobile number")
  // The number they wrote from, ready (they can change it)
  await expect(field).toHaveValue('+91 90000 00777')
  await expect(sheet).toContainText('The number they wrote from.')
  api.slow.set('/walk-in-numbers/lookup', 400)
  await sheet.getByRole('button', { name: 'Find salons' }).dblclick()
  await field.press('Enter')

  // By name, with what each holds; only the number's salons (never other numbers)
  await expect(page.getByRole('dialog', { name: 'Salons with +91 90000 00777' })).toBeVisible()
  expect(api.calledTimes('POST', LOOKUP)).toBe(1)
  expect(api.calls.find((c) => c.path === LOOKUP)?.body).toEqual({ phone: '9000000777' })
  const boxes = sheet.getByRole('checkbox')
  await expect(boxes).toHaveCount(2)
  await expect(sheet.getByText(`#${sharma.shopCode} Sharma Hair`)).toBeVisible()
  await expect(sheet.getByText('Birthday saved', { exact: true })).toBeVisible()
  await expect(sheet.getByText('2 walk-in visits · birthday saved')).toBeVisible()
  await expect(sheet).not.toContainText('Ace Cuts')
  const order = await sheet.locator('label').allTextContents()
  expect(order[0]).toContain('Sharma Hair')
  // Several salons: nothing chosen until support picks
  await expect(boxes.first()).not.toBeChecked()
  await expect(sheet.getByRole('button', { name: 'Next' })).toBeDisabled()
  await sheet.getByRole('button', { name: 'Choose all 2' }).click()
  await expect(boxes.nth(1)).toBeChecked()
  await sheet.getByRole('button', { name: 'Next' }).click()

  const confirm = page.getByRole('dialog', { name: 'Delete +91 90000 00777?' })
  await expect(confirm).toContainText("This deletes +91 90000 00777 at these 2 salons")
  await expect(confirm.getByRole('list', { name: 'Salons to delete it at' }).getByRole('listitem')).toHaveCount(2)
  await expect(confirm.getByRole('button', { name: 'Back' })).toBeFocused()
  expect(api.calledTimes('POST', DELETE)).toBe(0)

  api.slow.set('/walk-in-numbers/delete', 300)
  await confirm.getByRole('button', { name: 'Yes, delete +91 90000 00777 at 2 salons' }).dblclick()
  const results = page.getByRole('list', { name: 'Deleting' })
  await expect(results).toContainText('Deleting…')
  await expect(page.getByRole('status')).toContainText('Deleted +91 90000 00777 at 2 salons')
  await expect(page.getByRole('button', { name: 'Done' })).toBeFocused()
  await expect(results.getByRole('listitem').nth(0)).toContainText('Deleted: birthday deleted.')
  await expect(results.getByRole('listitem').nth(1)).toContainText('Deleted: gone from 2 walk-in visits, birthday deleted.')
  // One delete per salon, one after another, in the list's order
  const deletes = api.calls.filter((c) => c.path === DELETE)
  expect(deletes.map((c) => c.body)).toEqual([
    { shopId: sharma.id, phone: '9000000777' },
    { shopId: style.id, phone: '9000000777' },
  ])
  expect(deletes[1].at).toBeGreaterThanOrEqual(deletes[0].at + 250)
  expect(api.walkInNumbers.get(`${other.id}:9811100000`)).toEqual({ walkIns: 5, birthday: false })
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }))
  expect(stored).not.toContain('9000000777')
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('walk-in lookup from a ticket: one salon is chosen for you; no salon has it; another number typed; Back', async ({ page, context, api }) => {
  await asSupport(context, api)
  const { other } = salons(api)
  const t = api.addTicket({ subject: 'Number', requesterId: null })
  await page.goto(`/tickets/${t.id}`)
  await page.getByRole('button', { name: "Delete a walk-in's number" }).click()
  const sheet = page.getByRole('dialog')
  const field = sheet.getByLabel("Walk-in's mobile number")
  // No WhatsApp number on this ticket: empty
  await expect(field).toHaveValue('')
  await sheet.getByRole('button', { name: 'Find salons' }).click()
  await expect(page.locator('#walk-in-lookup-phone-error')).toHaveText("That isn't a 10-digit Indian mobile number.")
  expect(api.calledTimes('POST', LOOKUP)).toBe(0)

  await field.fill('9123456789')
  await sheet.getByRole('button', { name: 'Find salons' }).click()
  await expect(sheet).toContainText('No salon has +91 91234 56789')
  await expect(sheet).toContainText('nothing to delete')
  await sheet.getByRole('button', { name: 'Change the number' }).click()
  await expect(field).toHaveValue('9123456789')

  await field.fill('098111 00000')
  await sheet.getByRole('button', { name: 'Find salons' }).click()
  await expect(sheet.getByRole('checkbox')).toHaveCount(1)
  await expect(sheet.getByRole('checkbox')).toBeChecked()
  await expect(sheet.getByRole('button', { name: /Choose all/ })).toHaveCount(0)
  await sheet.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByRole('dialog', { name: 'Delete +91 98111 00000?' })).toContainText(`#${other.shopCode} Ace Cuts`)
  await sheet.getByRole('button', { name: 'Back' }).click()
  await expect(sheet.getByRole('checkbox')).toBeChecked()
  await sheet.getByRole('button', { name: 'Next' }).click()
  await sheet.getByRole('button', { name: 'Yes, delete +91 98111 00000' }).click()
  await expect(page.getByRole('status')).toContainText(`Deleted +91 98111 00000 at #${other.shopCode} Ace Cuts`)
  expect(api.walkInNumbers.has(`${other.id}:9811100000`)).toBe(false)
})

test('walk-in lookup refusals: 429 says when, 503 busy, INVALID_PHONE on the field, offline', async ({ page, context, api }) => {
  await asSupport(context, api)
  salons(api)
  const t = api.addWhatsAppTicket({ subject: 'Delete' })
  await page.goto(`/tickets/${t.id}`)
  await page.getByRole('button', { name: "Delete a walk-in's number" }).click()
  const sheet = page.getByRole('dialog')
  const find = sheet.getByRole('button', { name: 'Find salons' })

  // 30 an hour per person: the 31st is refused with Retry-After (25 minutes)
  api.walkInLookups.set(api.user.id, 30)
  await find.click()
  await expect(sheet).toContainText("You've looked up 30 numbers in the last hour, the most allowed. Try again in 25 minutes.")
  api.walkInLookups.set(api.user.id, 0)

  api.busy.set('/walk-in-numbers/lookup', { times: 1, retryAfter: 5 })
  await find.click()
  await expect(sheet).toContainText("We're having a short problem. Try again in a few seconds.")
  // Not repeated on its own: each lookup counts
  expect(api.calledTimes('POST', LOOKUP)).toBe(2)

  api.failOnce.set('/walk-in-numbers/lookup', { status: 400, code: 'INVALID_PHONE', message: 'Enter a 10-digit Indian mobile number' })
  await find.click()
  await expect(page.locator('#walk-in-lookup-phone-error')).toHaveText("That isn't a valid mobile number. Check the 10 digits.")

  api.offline = true
  await find.click()
  await expect(sheet).toContainText("You're offline or the server can't be reached. Try again.")
  api.offline = false
  await find.click()
  await expect(sheet.getByRole('checkbox')).toHaveCount(2)
})

test('walk-in deletes from a ticket: one salon fails (a lost answer, a salon gone), the others still go; try again for the failed ones', async ({ page, context, api }) => {
  await asSupport(context, api)
  const { sharma, style } = salons(api)
  const t = api.addWhatsAppTicket({ subject: 'Delete' })
  await page.goto(`/tickets/${t.id}`)
  await page.getByRole('button', { name: "Delete a walk-in's number" }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByRole('button', { name: 'Find salons' }).click()
  await sheet.getByRole('button', { name: 'Choose all 2' }).click()
  await sheet.getByRole('button', { name: 'Next' }).click()

  // The first (Sharma Hair) is deleted but its answer is lost; the second goes
  api.loseAnswer.add('/walk-in-numbers/delete')
  await sheet.getByRole('button', { name: 'Yes, delete +91 90000 00777 at 2 salons' }).click()
  const rows = page.getByRole('list', { name: 'Deleting' }).getByRole('listitem')
  await expect(rows.nth(0)).toContainText("Not sure it went: you're offline or the server can't be reached. Deleting again is safe.")
  await expect(rows.nth(1)).toContainText('Deleted: gone from 2 walk-in visits, birthday deleted.')
  await expect(sheet.getByRole('alert')).toContainText('Not done at 1 of 2 salons for +91 90000 00777.')
  expect(api.walkInNumbers.has(`${sharma.id}:9000000777`)).toBe(false)
  expect(api.walkInNumbers.has(`${style.id}:9000000777`)).toBe(false)

  // Trying again sends only the failed one; it finds nothing left and says so
  const before = api.calledTimes('POST', DELETE)
  await sheet.getByRole('button', { name: 'Try again for the salon that failed' }).click()
  await expect(rows.nth(0)).toContainText('Nothing left here: no visit or birthday had the number any more')
  await expect(rows.nth(1)).toContainText('Deleted: gone from 2 walk-in visits')
  expect(api.calledTimes('POST', DELETE)).toBe(before + 1)
  await expect(page.getByRole('status')).toContainText('Deleted +91 90000 00777 at 2 salons')

  // A salon removed between the lookup and the delete
  api.walkInNumbers.set(`${style.id}:9000000777`, { walkIns: 1, birthday: false })
  await sheet.getByRole('button', { name: 'Done' }).click()
  await page.getByRole('button', { name: "Delete a walk-in's number" }).click()
  await sheet.getByRole('button', { name: 'Find salons' }).click()
  await expect(sheet.getByRole('checkbox')).toBeChecked()
  await sheet.getByRole('button', { name: 'Next' }).click()
  api.failOnce.set('/walk-in-numbers/delete', { status: 404, code: 'SHOP_NOT_FOUND', message: 'No salon has this id.' })
  await sheet.getByRole('button', { name: 'Yes, delete +91 90000 00777' }).click()
  await expect(rows.nth(0)).toContainText("Not deleted: this salon isn't there any more (removed meanwhile), so there is nothing to delete.")
})

test("walk-in lookup: a super admin can use it from a ticket too; the backend's SUPPORT_ONLY in words", async ({ page, context, api }) => {
  await signedIn(context, api)
  salons(api)
  const t = api.addWhatsAppTicket({ subject: 'Delete', assigneeId: null })
  await page.goto(`/tickets/${t.id}`)
  await page.getByRole('button', { name: "Delete a walk-in's number" }).click()
  const sheet = page.getByRole('dialog')
  api.failOnce.set('/walk-in-numbers/lookup', { status: 403, code: 'SUPPORT_ONLY', message: 'Only support can do this.' })
  await sheet.getByRole('button', { name: 'Find salons' }).click()
  await expect(sheet).toContainText("Only support people and super admins can delete a walk-in's number.")
  await sheet.getByRole('button', { name: 'Find salons' }).click()
  await expect(sheet.getByRole('checkbox')).toHaveCount(2)
})

test('walk-in lookup (#120): a salon holding the number only in Pro loyalty is listed as "Loyalty only", explained, and deleted like the others', async ({ page, context, api }) => {
  await asSupport(context, api)
  const { sharma, style } = salons(api)
  const zed = api.addShop({ name: 'Zed Barbers', type: 'SALON', status: 'APPROVED' }, { approvedBefore: true })
  api.walkInNumbers.set(`${zed.id}:9000000777`, { walkIns: 0, birthday: false, loyalty: true })
  api.walkInNumbers.set(`${style.id}:9000000777`, { walkIns: 2, birthday: true, loyalty: true })
  const t = api.addWhatsAppTicket({ subject: 'Delete my number' })
  await page.goto(`/tickets/${t.id}`)
  await page.getByRole('button', { name: "Delete a walk-in's number" }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByRole('button', { name: 'Find salons' }).click()

  // By name: Sharma Hair, Style Point, Zed Barbers; each with what it holds
  const labels = sheet.locator('label')
  await expect(labels).toHaveCount(3)
  await expect(labels.nth(0)).toContainText('Birthday saved')
  await expect(labels.nth(1)).toContainText('2 walk-in visits · birthday saved · loyalty')
  await expect(labels.nth(2)).toContainText(`#${zed.shopCode} Zed Barbers`)
  await expect(labels.nth(2)).toContainText('Loyalty only')
  await expect(labels.nth(2)).toContainText('the salon still keeps it for loyalty (visits counted toward a reward, rewards not used yet). Deleting here takes that.')
  // The explanation only under the loyalty-only salon
  await expect(sheet.getByText('Deleting here takes that.')).toHaveCount(1)
  await expect(sheet.getByRole('list', { name: 'What goes' })).toContainText('Their loyalty there')

  await labels.nth(2).getByRole('checkbox').check()
  await sheet.getByRole('button', { name: 'Next' }).click()
  const confirm = page.getByRole('dialog', { name: 'Delete +91 90000 00777?' })
  await expect(confirm).toContainText(`#${zed.shopCode} Zed Barbers`)
  await expect(confirm).toContainText('their loyalty there')
  await confirm.getByRole('button', { name: 'Yes, delete +91 90000 00777' }).click()
  // The delete answers {0, false}: the screen says the loyalty went, never "nothing left"
  const rows = page.getByRole('list', { name: 'Deleting' }).getByRole('listitem')
  await expect(rows.nth(0)).toContainText('Deleted: their loyalty here (visits counted toward a reward, rewards not used yet).')
  await expect(rows.nth(0)).not.toContainText('Nothing left')
  await expect(page.getByRole('status')).toContainText(`Deleted +91 90000 00777 at #${zed.shopCode} Zed Barbers`)
  expect(api.calls.filter((c) => c.path === DELETE).map((c) => c.body)).toEqual([{ shopId: zed.id, phone: '9000000777' }])
  expect(api.walkInNumbers.has(`${zed.id}:9000000777`)).toBe(false)
  expect(api.walkInNumbers.has(`${sharma.id}:9000000777`)).toBe(true)

  // Looked up again: that salon is gone from the list
  await page.getByRole('button', { name: 'Done' }).click()
  await page.getByRole('button', { name: "Delete a walk-in's number" }).click()
  await sheet.getByRole('button', { name: 'Find salons' }).click()
  await expect(sheet.locator('label')).toHaveCount(2)
  await expect(sheet).not.toContainText('Zed Barbers')
})
