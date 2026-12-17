import { expect, signedIn, test } from './helpers'

const DELETE = '/api/v1/admin/salon/walk-in-numbers/delete'

test("support deletes one walk-in's number at a salon: what goes, a second step naming the number, the result (a double tap deletes once)", async ({ page, context, api }) => {
  const salon = api.addShop({ name: 'Sharma Hair', type: 'SALON', status: 'APPROVED' }, { approvedBefore: true })
  const other = api.addShop({ name: 'Style Point', type: 'SALON', status: 'APPROVED' }, { approvedBefore: true })
  api.walkInNumbers.set(`${salon.id}:9848099999`, { walkIns: 4, birthday: true })
  api.walkInNumbers.set(`${other.id}:9848099999`, { walkIns: 2, birthday: false })
  await signedIn(context, api)
  await page.goto(`/shops/${salon.id as string}`)
  const section = page.getByRole('region', { name: "Walk-in's number" })
  await section.getByRole('button', { name: "Delete a walk-in's number" }).click()

  const sheet = page.getByRole('dialog', { name: "Delete a walk-in's number" })
  await expect(sheet).toContainText(`At #${salon.shopCode} Sharma Hair.`)
  const field = sheet.getByLabel("Walk-in's mobile number")
  await expect(field).toBeFocused()
  // What goes is said before anything is sent (the backend has no preview)
  await expect(sheet.getByRole('list', { name: 'What goes' }).getByRole('listitem')).toHaveCount(5)
  await expect(sheet).toContainText('If they replied STOP, that stays')

  // Not a number yet: said on the field, nothing sent
  await field.fill('98480')
  await sheet.getByRole('button', { name: 'Next' }).click()
  await expect(field).toHaveAttribute('aria-invalid', 'true')
  await expect(page.locator('#walk-in-phone-error')).toHaveText("That isn't a 10-digit Indian mobile number.")

  // Pasted with +91 and spaces
  await field.fill('+91 98480 99999')
  await sheet.getByRole('button', { name: 'Next' }).click()
  const confirm = page.getByRole('dialog', { name: 'Delete +91 98480 99999?' })
  await expect(confirm).toContainText(`This deletes +91 98480 99999 at #${salon.shopCode} Sharma Hair: the number on their walk-in visits`)
  await expect(confirm).toContainText("This can't be undone.")
  // Focus is on Back, never on the delete
  await expect(confirm.getByRole('button', { name: 'Back' })).toBeFocused()
  expect(api.calledTimes('POST', DELETE)).toBe(0)

  api.slow.set('/walk-in-numbers/delete', 500)
  await confirm.getByRole('button', { name: 'Yes, delete +91 98480 99999' }).dblclick()
  await expect(confirm.getByRole('button', { name: 'Deleting…' })).toBeDisabled()
  const done = page.getByRole('dialog', { name: "Walk-in's number" })
  await expect(done.getByRole('status')).toContainText(`Deleted +91 98480 99999 at #${salon.shopCode} Sharma Hair`)
  await expect(done).toContainText('The number is gone from 4 walk-in visits and their birthday is deleted.')
  expect(api.calledTimes('POST', DELETE)).toBe(1)
  expect(api.calls.find((c) => c.path === DELETE)?.body).toEqual({ shopId: salon.id, phone: '9848099999' })
  // Only this salon's records went
  expect(api.walkInNumbers.has(`${salon.id}:9848099999`)).toBe(false)
  expect(api.walkInNumbers.get(`${other.id}:9848099999`)).toEqual({ walkIns: 2, birthday: false })
  // Nothing of the number is kept on the device
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }))
  expect(stored).not.toContain('9848099999')

  await done.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // Again: nothing there any more, said as a warning to check the number and the salon
  await section.getByRole('button', { name: "Delete a walk-in's number" }).click()
  await expect(page.getByRole('dialog').getByLabel("Walk-in's mobile number")).toHaveValue('')
  await page.getByRole('dialog').getByLabel("Walk-in's mobile number").fill('09848099999')
  await page.getByRole('dialog').getByRole('button', { name: 'Next' }).click()
  api.slow.clear()
  await page.getByRole('dialog').getByRole('button', { name: 'Yes, delete +91 98480 99999' }).click()
  await expect(page.getByRole('status')).toContainText(`+91 98480 99999 wasn't found at #${salon.shopCode} Sharma Hair`)
  await expect(page.getByRole('dialog')).toContainText('If loyalty was still kept for it here (counted visits, unused rewards), that is deleted now.')
})

test('walk-in number: offline, a lost answer (trying again is safe), Back keeps the number, Cancel', async ({ page, context, api }) => {
  const salon = api.addShop({ name: 'Sharma Hair', type: 'SALON', status: 'APPROVED' }, { approvedBefore: true })
  api.walkInNumbers.set(`${salon.id}:9848099999`, { walkIns: 1, birthday: false })
  await signedIn(context, api)
  await page.goto(`/shops/${salon.id as string}`)
  await page.getByRole('button', { name: "Delete a walk-in's number" }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByLabel("Walk-in's mobile number").fill('98480 99999')
  await sheet.getByRole('button', { name: 'Next' }).click()

  // Back keeps what was typed
  await sheet.getByRole('button', { name: 'Back' }).click()
  await expect(sheet.getByLabel("Walk-in's mobile number")).toHaveValue('98480 99999')
  await sheet.getByRole('button', { name: 'Next' }).click()

  // Offline: nothing reached the backend
  api.offline = true
  await sheet.getByRole('button', { name: 'Yes, delete +91 98480 99999' }).click()
  await expect(sheet).toContainText("You're offline or the server can't be reached. Try again. We can't tell whether it was deleted; deleting again is safe.")
  expect(api.walkInNumbers.has(`${salon.id}:9848099999`)).toBe(true)
  api.offline = false

  // The answer is lost on the way back: it was deleted, the next try finds nothing and says why
  api.loseAnswer.add('/walk-in-numbers/delete')
  await sheet.getByRole('button', { name: 'Yes, delete +91 98480 99999' }).click()
  await expect(sheet).toContainText("We can't tell whether it was deleted; deleting again is safe.")
  expect(api.walkInNumbers.has(`${salon.id}:9848099999`)).toBe(false)
  await sheet.getByRole('button', { name: 'Yes, delete +91 98480 99999' }).click()
  await expect(sheet.getByRole('status')).toContainText(`Nothing left for +91 98480 99999 at #${salon.shopCode} Sharma Hair`)
  await sheet.getByRole('button', { name: 'Done' }).click()

  // Cancel sends nothing
  const before = api.calledTimes('POST', DELETE)
  await page.getByRole('button', { name: "Delete a walk-in's number" }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(api.calledTimes('POST', DELETE)).toBe(before)
})

test("walk-in number: the backend's refusals (INVALID_PHONE on the field, SHOP_NOT_FOUND, SUPPORT_ONLY)", async ({ page, context, api }) => {
  const salon = api.addShop({ name: 'Sharma Hair', type: 'SALON', status: 'APPROVED' }, { approvedBefore: true })
  await signedIn(context, api)
  await page.goto(`/shops/${salon.id as string}`)
  await page.getByRole('button', { name: "Delete a walk-in's number" }).click()
  const sheet = page.getByRole('dialog')
  const field = sheet.getByLabel("Walk-in's mobile number")
  await field.fill('9848099999')
  await sheet.getByRole('button', { name: 'Next' }).click()

  api.failOnce.set('/walk-in-numbers/delete', { status: 400, code: 'INVALID_PHONE', message: 'Enter a 10-digit Indian mobile number' })
  await sheet.getByRole('button', { name: 'Yes, delete +91 98480 99999' }).click()
  await expect(field).toHaveAttribute('aria-invalid', 'true')
  await expect(page.locator('#walk-in-phone-error')).toHaveText("That isn't a valid mobile number. Check the 10 digits.")
  await sheet.getByRole('button', { name: 'Next' }).click()

  api.failOnce.set('/walk-in-numbers/delete', { status: 404, code: 'SHOP_NOT_FOUND', message: 'No salon has this id.' })
  await sheet.getByRole('button', { name: 'Yes, delete +91 98480 99999' }).click()
  await expect(sheet).toContainText("This salon isn't there any more. Nothing was deleted.")

  api.failOnce.set('/walk-in-numbers/delete', { status: 403, code: 'SUPPORT_ONLY', message: 'Only support can do this.' })
  await sheet.getByRole('button', { name: 'Yes, delete +91 98480 99999' }).click()
  await expect(sheet).toContainText("Only support people and super admins can delete a walk-in's number.")
})

test('walk-in number: only on a salon, only for super admins; a closed salon says its numbers already went', async ({ page, context, api }) => {
  const kirana = api.addShop({ name: 'Gupta General Store', type: 'KIRANA', status: 'APPROVED' }, { approvedBefore: true })
  const closed = api.addShop({ name: 'Old Cuts', type: 'SALON', status: 'CLOSED' }, { approvedBefore: true })
  await signedIn(context, api)
  await page.goto(`/shops/${kirana.id as string}`)
  await expect(page.getByRole('heading', { name: `#${kirana.shopCode} Gupta General Store` })).toBeVisible()
  await expect(page.getByRole('region', { name: "Walk-in's number" })).toHaveCount(0)
  await page.goto(`/shops/${closed.id as string}`)
  const section = page.getByRole('region', { name: "Walk-in's number" })
  await expect(section).toContainText('its walk-in numbers were already deleted when it closed')
  await expect(section.getByRole('button')).toHaveCount(0)
})

test("walk-in number: a field agent doesn't see it (the backend refuses them, 403 SUPPORT_ONLY)", async ({ page, context, api }) => {
  const mine = api.addShop({ name: 'Raju Hair', type: 'SALON', assignedTo: { id: 'u1', name: 'Asha Field' } })
  await signedIn(context, api, 'ADMIN')
  await page.goto(`/shops/${mine.id as string}`)
  await expect(page.getByRole('button', { name: 'Approve', exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: "Walk-in's number" })).toHaveCount(0)
})
