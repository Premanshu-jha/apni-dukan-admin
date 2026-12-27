import { signedIn, test, expect } from './helpers'

/** A double tap on what opens a question must not answer it: real touches, at one spot of a phone's screen. */
test('a double tap on "Forget this number" forgets nothing; a normal tap after that does', async ({ page, context, api }) => {
  await signedIn(context, api, 'ADMIN')
  api.user = { ...api.user, designation: 'SUPPORT', name: 'Neha Support' }
  api.team = api.team.map((m) => (m.userId === api.user.id ? { ...m, designation: 'SUPPORT', pincodes: [], name: 'Neha Support' } : m))
  const t = api.addWhatsAppTicket({ message: 'My address is 12 MG Road' })
  // No WhatsApp for them: no reply box is pinned over the foot of the screen
  t.whatsapp!.optedOut = true
  await page.goto(`/tickets/${t.id}`)
  const opener = page.getByRole('button', { name: 'Forget this number' })
  const yes = page.getByRole('button', { name: 'Forget it' })
  const forgets = () => api.calls.filter((c) => c.path.endsWith('/whatsapp/forget')).length
  // Scrolled to the foot of the screen, "Forget this number" overlaps the place where the sheet puts "Forget it":
  // here a tap on the button's lower edge, just above the bottom bar (the phone's height is set to put it there)
  const box = (await opener.boundingBox())!
  const at = { x: box.x + box.width * 0.6, y: box.y + box.height - 6 }
  await page.setViewportSize({ width: page.viewportSize()!.width, height: Math.round(at.y + 62) })
  expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.textContent, [at.x, at.y])).toBe('Forget this number')

  await page.touchscreen.tap(at.x, at.y)
  await page.waitForTimeout(120)
  // The second half of the double tap lands on "Forget it"
  expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.textContent, [at.x, at.y])).toBe('Forget it')
  await page.touchscreen.tap(at.x, at.y)
  await page.waitForTimeout(400)
  expect(forgets()).toBe(0)
  expect(await yes.isVisible()).toBe(true)

  // A second after opening, one ordinary tap counts. Read off the page: an expect() here would run the helper that waits
  // for the sheet, and a guard stuck for seconds would pass
  await page.waitForTimeout(500)
  expect(await page.evaluate(() => document.querySelector('[data-opening]'))).toBeNull()
  await page.touchscreen.tap(at.x, at.y)
  await expect.poll(forgets).toBe(1)
})
