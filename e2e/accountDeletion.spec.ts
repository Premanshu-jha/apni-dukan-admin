import type { BrowserContext, Page } from '@playwright/test'
import { expect, signedIn, test } from './helpers'
import { MockApi } from './mockApi'

const CHECK = (id: string) => `/api/v1/admin/tickets/${id}/account-deletion/check`
const DELETE = (id: string) => `/api/v1/admin/tickets/${id}/account-deletion`

/** Signed in as a support person (an ADMIN with the SUPPORT designation): only tickets, no business pages. */
async function asSupport(context: BrowserContext, api: MockApi) {
  await signedIn(context, api, 'ADMIN')
  api.user = { ...api.user, designation: 'SUPPORT', name: 'Neha Support' }
  api.team = api.team.map((m) => (m.userId === api.user.id ? { ...m, designation: 'SUPPORT', pincodes: [], name: 'Neha Support' } : m))
}

/** Opens the ticket and the sheet: the first step, nothing checked yet. */
async function openSheet(page: Page, ticketId: string) {
  await page.goto(`/tickets/${ticketId}`)
  await page.getByRole('button', { name: 'Delete their account' }).click()
  return page.getByRole('dialog')
}

test("M13: a customer's account is deleted from their ticket: check who it is, a tick that they asked, then the delete; the result and the ticket's history", async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addTicket({ subject: 'Please delete my account', message: "I can't open the app any more. Delete my account." })
  const sheet = await openSheet(page, t.id)
  await expect(page.getByRole('dialog', { name: 'Delete their Clozest account' })).toContainText('Nothing is deleted yet.')
  expect(api.calledTimes('POST', CHECK(t.id))).toBe(0)

  // Each check counts toward the hour's 30: a double tap sends one
  api.slow.set('/account-deletion/check', 300)
  await sheet.getByRole('button', { name: 'Check who it is' }).dblclick()
  const who = page.getByRole('dialog', { name: 'Account: Ravi Customer' })
  await expect(who).toContainText("A customer's account. If they work at a salon as a helper or on its staff, they are taken off it too.")
  await expect(who.getByRole('list', { name: 'What happens' })).toContainText('signed out on every phone')
  await expect(who).not.toContainText('AutoPay')
  expect(api.calledTimes('POST', CHECK(t.id))).toBe(1)
  // No body: the ticket says whose account it is
  expect(api.calls.find((c) => c.path === CHECK(t.id))?.body ?? null).toBeNull()
  await expect(who.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await who.getByRole('button', { name: 'Next' }).click()

  // The strong confirm: its own screen, Back focused, the delete off until the tick
  const confirm = page.getByRole('dialog', { name: "Delete Ravi Customer's account?" })
  await expect(confirm).toContainText("This deletes Ravi Customer's account. It can't be undone.")
  await expect(confirm.getByRole('button', { name: 'Back' })).toBeFocused()
  const del = confirm.getByRole('button', { name: "Yes, delete Ravi Customer's account" })
  await expect(del).toBeDisabled()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Account: Ravi Customer' })).toBeVisible()
  await sheet.getByRole('button', { name: 'Next' }).click()
  expect(api.calls.filter((c) => c.path === DELETE(t.id))).toHaveLength(0)
  await confirm.getByRole('checkbox', { name: /They asked on this ticket to delete their account/ }).check()

  api.slow.set('/account-deletion', 300)
  await del.dblclick()
  const done = page.getByRole('dialog', { name: 'Account deleted' })
  await expect(done.getByRole('status')).toContainText("Ravi Customer's account is deleted and signed out everywhere.")
  await expect(done.getByRole('status')).toContainText("You can tell them it's done.")
  await expect(done.getByRole('status')).not.toContainText('closed')
  await expect(done.getByRole('button', { name: 'Done' })).toBeFocused()
  const deletes = api.calls.filter((c) => c.path === DELETE(t.id))
  expect(deletes.map((c) => c.body)).toEqual([{ userId: 'c1' }])
  await done.getByRole('button', { name: 'Done' }).click()

  // The ticket is read again: its history names it, and replies can't reach a deleted account
  await expect(page.getByText("They deleted their account, so there's no address to reply to.")).toBeVisible()
  await page.getByText('History').click()
  await expect(page.getByText('Account deleted on their request')).toBeVisible()

  // Checked again: deleted already, nothing more to do
  await page.getByRole('button', { name: 'Delete their account' }).click()
  await sheet.getByRole('button', { name: 'Check who it is' }).click()
  await expect(page.getByRole('dialog', { name: 'Already deleted' })).toContainText('Support deleted this account already')
  await expect(sheet.getByRole('button', { name: /Yes, delete/ })).toHaveCount(0)
})

test('M13: a salon owner on AutoPay and Google Play: the salon closed first, AutoPay and the renewal stopped, paid days not refunded', async ({ page, context, api }) => {
  await asSupport(context, api)
  const salon = api.addShop({ name: 'Sharma Hair Studio and Bridal Makeup, Kukatpally', type: 'SALON', status: 'APPROVED' }, { approvedBefore: true })
  api.deletionAccounts.set('o1', {
    name: 'Ramesh Sharma',
    shop: { shopId: salon.id, shopCode: Number(salon.shopCode), name: salon.name, type: 'SALON', status: 'APPROVED', autoPay: true, googlePlay: true },
  })
  const t = api.addTicket({ subject: 'Close my salon and delete me', source: 'PARTNER', requester: 'Ramesh Sharma', requesterId: 'o1', requesterEmail: 'ramesh@gmail.com' })
  const sheet = await openSheet(page, t.id)
  await sheet.getByRole('button', { name: 'Check who it is' }).click()

  const who = page.getByRole('dialog', { name: 'Account: Ramesh Sharma' })
  await expect(who).toContainText(`Owner of #${salon.shopCode} Sharma Hair Studio and Bridal Makeup, Kukatpally`)
  await expect(who).toContainText(`#${salon.shopCode} Sharma Hair Studio and Bridal Makeup, Kukatpally · Salon · Live`)
  const happens = who.getByRole('list', { name: 'What happens' })
  await expect(happens).toContainText('The salon is closed first: it leaves the app, bookings ahead are cancelled')
  await expect(happens).toContainText('Its AutoPay is stopped at Razorpay: nothing more is charged.')
  await expect(happens).toContainText('Its Google Play subscription is stopped from renewing.')
  await expect(happens).toContainText('Days already paid for are not refunded.')
  await who.getByRole('button', { name: 'Next' }).click()

  const confirm = page.getByRole('dialog', { name: "Delete Ramesh Sharma's account?" })
  await expect(confirm).toContainText(`This deletes Ramesh Sharma's account and closes ${salon.name}. It can't be undone.`)
  await confirm.getByRole('checkbox').check()
  await confirm.getByRole('button', { name: "Yes, delete Ramesh Sharma's account" }).click()

  const status = page.getByRole('dialog', { name: 'Account deleted' }).getByRole('status')
  await expect(status).toContainText(`#${salon.shopCode} ${salon.name} is closed.`)
  await expect(status).toContainText('AutoPay is stopped at Razorpay: nothing more is charged.')
  await expect(status).toContainText('Google Play is stopped from renewing.')
  await expect(status).toContainText('Days already paid for are not refunded.')
  await expect(status).toContainText("Ramesh Sharma's account is deleted and signed out everywhere.")
  expect(api.shops.find((s) => s.id === salon.id)?.status).toBe('CLOSED')
})

test("M13 refusals before anything is deleted: an unproven email, no account, a team member, the app's own 409 as the backend sends it", async ({ page, context, api }) => {
  await asSupport(context, api)
  // An email whose sender we couldn't prove: say exactly what to ask them
  const unproven = api.addTicket({ subject: 'Delete me', source: 'EMAIL', requesterId: null, requesterEmail: 'someone@gmail.com', senderVerified: false })
  let sheet = await openSheet(page, unproven.id)
  await sheet.getByRole('button', { name: 'Check who it is' }).click()
  await expect(sheet.getByRole('alert')).toContainText(
    "We can't be sure this request came from the account's owner, so the account can't be deleted from this ticket. Ask them to write to us in the app (Chat with us), and delete it from that ticket. They can't sign in? Make a ticket by hand",
  )
  // Still on the first step: nothing to delete
  await expect(sheet.getByRole('button', { name: 'Check who it is' })).toBeVisible()

  // WhatsApp from a number no account has
  const guest = api.addWhatsAppTicket({ subject: 'Delete my account' })
  sheet = await openSheet(page, guest.id)
  await sheet.getByRole('button', { name: 'Check who it is' }).click()
  await expect(sheet.getByRole('alert')).toContainText("This ticket doesn't lead to a Clozest account: no account has its number or email")
  await expect(sheet.getByRole('alert')).toContainText('Ask them which mobile number they sign in with')

  // Someone on the team
  api.deletionAccounts.set('c9', { name: 'Kiran Agent', team: true })
  const team = api.addTicket({ subject: 'Delete me', requester: 'Kiran Agent', requesterId: 'c9' })
  sheet = await openSheet(page, team.id)
  await sheet.getByRole('button', { name: 'Check who it is' }).click()
  await expect(sheet.getByRole('alert')).toContainText('This account is on our team, so it is not deleted from a ticket. A super admin takes them off the team first (Team page)')

  // The app's own refusal at the delete (a booking about to start): its words, unchanged
  const message = "You have a booking starting within the hour or in progress (B-1042). Cancel it or wait until it's over, then delete your account."
  const soon = api.addTicket({ subject: 'Delete me' })
  sheet = await openSheet(page, soon.id)
  await sheet.getByRole('button', { name: 'Check who it is' }).click()
  await sheet.getByRole('button', { name: 'Next' }).click()
  await sheet.getByRole('checkbox').check()
  api.deletionAccounts.set('c1', { name: 'Ravi Customer', refusal: { code: 'BOOKING_SOON', message, details: { bookingId: 'b1' } } })
  await sheet.getByRole('button', { name: "Yes, delete Ravi Customer's account" }).click()
  await expect(sheet.getByRole('alert')).toHaveText(`Not deleted: the app refuses for now. It says: "${message}" Tell them, and delete it once that is sorted.`)
  // Still on the confirm step, nothing deleted; once sorted, the same delete goes
  api.deletionAccounts.set('c1', { name: 'Ravi Customer' })
  await sheet.getByRole('button', { name: "Yes, delete Ravi Customer's account" }).click()
  await expect(page.getByRole('dialog', { name: 'Account deleted' })).toBeVisible()
})

test('M13: the ticket leads to another account by the delete (409 ACCOUNT_CHANGED): nothing deleted, Check again shows who it is now', async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addTicket({ subject: 'Delete my account' })
  const sheet = await openSheet(page, t.id)
  await sheet.getByRole('button', { name: 'Check who it is' }).click()
  await sheet.getByRole('button', { name: 'Next' }).click()
  await sheet.getByRole('checkbox').check()
  // Meanwhile the ticket was matched to another account
  api.deletionAccounts.set('c2', { name: 'Ravi Kumar' })
  t.requesterId = 'c2'
  await sheet.getByRole('button', { name: "Yes, delete Ravi Customer's account" }).click()
  await expect(sheet.getByRole('alert')).toContainText('This ticket now leads to a different account than the one you checked. Nothing was deleted. Check again')
  await expect(sheet.getByRole('button', { name: /Yes, delete/ })).toHaveCount(0)
  await expect(sheet.getByRole('button', { name: 'Check again' })).toBeFocused()
  await sheet.getByRole('button', { name: 'Check again' }).click()
  await expect(page.getByRole('dialog', { name: 'Account: Ravi Kumar' })).toBeVisible()
  // The tick is asked again for the new account
  await sheet.getByRole('button', { name: 'Next' }).click()
  await expect(sheet.getByRole('checkbox')).not.toBeChecked()
  expect(api.deletionAccounts.get('c1')?.active).not.toBe(false)
})

test('M13 limits and failures: 429 says when, 503 busy, a lost answer (deleting again is safe and says already deleted), 404, 403, 400', async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addTicket({ subject: 'Delete my account' })
  const sheet = await openSheet(page, t.id)
  const check = sheet.getByRole('button', { name: 'Check who it is' })

  api.accountDeletionCalls.set(api.user.id, 30)
  await check.click()
  await expect(sheet.getByRole('alert')).toContainText("You've checked or deleted 30 accounts in the last hour, the most allowed. Nothing was deleted. Try again in 25 minutes.")
  api.accountDeletionCalls.set(api.user.id, 0)

  // Busy (the count can't be checked): the words, and nothing sent again on its own
  api.busy.set('/account-deletion/check', { times: 1, retryAfter: 1 })
  await check.click()
  await expect(sheet.getByRole('alert')).toContainText("We're having a short problem, so nothing was done. Try again in a few seconds: it is safe.")
  expect(api.calls.filter((c) => c.path === CHECK(t.id))).toHaveLength(2)

  api.failOnce.set('/account-deletion/check', { status: 403, code: 'SUPPORT_ONLY', message: 'Only support can do this.' })
  await check.click()
  await expect(sheet.getByRole('alert')).toContainText('Only support people and super admins can delete an account. Ask a super admin.')

  await check.click()
  await sheet.getByRole('button', { name: 'Next' }).click()
  await sheet.getByRole('checkbox').check()
  const del = sheet.getByRole('button', { name: "Yes, delete Ravi Customer's account" })

  api.failOnce.set('/account-deletion', { status: 400, code: 'VALIDATION_FAILED', message: 'Some fields are not valid', details: { userId: 'must not be null' } })
  await del.click()
  await expect(sheet.getByRole('alert')).toContainText('The request was missing which account to delete. Nothing was deleted.')

  // Deleted, but the answer is lost on the way back: deleting again is safe and says so
  api.loseAnswer.add('/account-deletion')
  await del.click()
  await expect(sheet.getByRole('alert')).toContainText("Not sure it went: you're offline or the server can't be reached. Tap the delete again: it is safe, an account is never deleted twice.")
  expect(api.deletionAccounts.get('c1')?.active).toBe(false)
  await del.click()
  const done = page.getByRole('dialog', { name: 'Account deleted' })
  await expect(done.getByRole('status')).toContainText('This account was already deleted')
  await expect(done.getByRole('status')).toContainText('Nothing more was done.')
  await done.getByRole('button', { name: 'Done' }).click()

  // Given to someone else meanwhile: 404, in words
  const other = api.addTicket({ subject: 'Delete my account', requesterId: 'c3', requester: 'Asha' })
  await openSheet(page, other.id)
  other.assigneeId = 'someone-else'
  await sheet.getByRole('button', { name: 'Check who it is' }).click()
  await expect(sheet.getByRole('alert')).toContainText("This ticket isn't yours any more (it was given to someone else), or it's gone. Nothing was deleted.")
})

test('M13: a super admin can delete from any ticket too; the sheet stays open while the delete runs', async ({ page, context, api }) => {
  await signedIn(context, api)
  const t = api.addTicket({ subject: 'Delete my account', assigneeId: null })
  const sheet = await openSheet(page, t.id)
  await sheet.getByRole('button', { name: 'Check who it is' }).click()
  await sheet.getByRole('button', { name: 'Next' }).click()
  await sheet.getByRole('checkbox').check()
  api.slow.set('/account-deletion', 600)
  await sheet.getByRole('button', { name: "Yes, delete Ravi Customer's account" }).click()
  // A tap outside or Escape can't close it mid-delete
  await page.keyboard.press('Escape')
  await page.mouse.click(5, 5)
  await expect(page.getByRole('dialog', { name: 'Account deleted' })).toBeVisible()
})

const SEND = (id: string) => `/api/v1/admin/tickets/${id}/account-deletion/send-code`
const VERIFY = (id: string) => `/api/v1/admin/tickets/${id}/account-deletion/verify-code`

/** A ticket made by hand from an email, its phone linked to Ravi's account (9811122233). */
function handMade(api: MockApi) {
  return api.addTicket({ subject: 'Delete my account', source: 'EMAIL_MANUAL', requesterEmail: 'ravi@gmail.com', phoneConfirmed: true })
}

test('M13, a ticket made by hand (backend #126): a code to their phone first, wrong once, right; the time left; then check and delete', async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = handMade(api)
  const sheet = await openSheet(page, t.id)
  // The code comes first: no Check yet, and support's "confirmed" tick isn't enough
  await expect(page.getByRole('dialog', { name: 'First, a code to their phone' })).toContainText(`${t.number} was made by hand`)
  await expect(sheet.getByRole('button', { name: 'Check who it is' })).toHaveCount(0)
  api.slow.set('/send-code', 300)
  await sheet.getByRole('button', { name: 'Send code' }).dblclick()
  await expect(sheet.getByRole('status')).toHaveText("We've sent a code to the number ending 33. Ask them to read it to you.")
  // The SMS is the generic sign-in code: the script says what it is for, before they read it out
  const script = sheet.getByRole('note', { name: 'Say this before asking for the code' })
  await expect(script).toContainText('“This code is to DELETE your Clozest account. Only read it to me if you asked us to delete it.”')
  const [scriptBox, codeBox] = await Promise.all([script.boundingBox(), sheet.getByLabel('The code they read out').boundingBox()])
  expect(scriptBox!.y).toBeLessThan(codeBox!.y)
  expect(api.calls.filter((c) => c.path === SEND(t.id))).toHaveLength(1)

  const box = sheet.getByLabel('The code they read out')
  await expect(box).toBeFocused()
  await expect(sheet.getByRole('button', { name: 'Check the code' })).toBeDisabled()
  await box.fill('111111')
  await sheet.getByRole('button', { name: 'Check the code' }).click()
  await expect(sheet.getByRole('alert')).toHaveText('That code is not right. Ask them to read it again: 4 tries left.')
  await box.fill(MockApi.DELETION_CODE)
  await box.press('Enter')
  expect(api.calls.filter((c) => c.path === VERIFY(t.id)).map((c) => c.body)).toEqual([
    { userId: 'c1', code: '111111' },
    { userId: 'c1', code: MockApi.DELETION_CODE },
  ])

  await expect(page.getByRole('dialog', { name: 'Delete their Clozest account' })).toContainText(/Code checked: 30 minutes left to check and delete \(until \d{1,2}:\d{2} [AP]M\)\./)
  await sheet.getByRole('button', { name: 'Check who it is' }).click()
  await expect(page.getByRole('dialog', { name: 'Account: Ravi Customer' })).toContainText('Code checked')
  await sheet.getByRole('button', { name: 'Next' }).click()
  await sheet.getByRole('checkbox').check()
  await sheet.getByRole('button', { name: "Yes, delete Ravi Customer's account" }).click()
  await expect(page.getByRole('dialog', { name: 'Account deleted' })).toBeVisible()
  // Its history names the code steps
  await page.getByRole('button', { name: 'Done' }).click()
  await page.getByText('History').click()
  await expect(page.getByText('Account deleted on their request')).toBeVisible()
})

test("M13 code refusals: a wrong code 5 times, it ran out, too many codes, SMS paused, not needed; the code's 30 minutes over sends you back", async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = handMade(api)
  const sheet = await openSheet(page, t.id)
  const send = sheet.getByRole('button', { name: /^(Send code|Send a new code)$/ })
  await send.click()
  const box = sheet.getByLabel('The code they read out')
  for (let i = 0; i < 4; i++) {
    await box.fill('999999')
    await sheet.getByRole('button', { name: 'Check the code' }).click()
    await expect(sheet.getByRole('alert')).toContainText('That code is not right')
  }
  await box.fill('999999')
  await sheet.getByRole('button', { name: 'Check the code' }).click()
  await expect(sheet.getByRole('alert')).toHaveText('Too many wrong codes, so this code no longer works. Send a new code.')
  await expect(box).toHaveValue('')

  // A code used or past its 10 minutes
  await send.click()
  api.failOnce.set('/verify-code', { status: 400, code: 'CODE_EXPIRED', message: 'This code has expired. Ask for a new one.' })
  await box.fill(MockApi.DELETION_CODE)
  await sheet.getByRole('button', { name: 'Check the code' }).click()
  await expect(sheet.getByRole('alert')).toContainText('This code has run out (codes last 10 minutes, and work once). Send a new code.')

  // 3 codes to a phone in 10 minutes: the 4th waits (Retry-After)
  api.deletionCodesSent.set('9811122233', [Date.now(), Date.now(), Date.now()])
  await send.click()
  await expect(sheet.getByRole('alert')).toHaveText('Too many codes were sent to this number just now. Try again in 7 minutes.')
  api.deletionCodesSent.clear()
  api.smsPaused = true
  await send.click()
  await expect(sheet.getByRole('alert')).toContainText("We can't send codes right now (today's SMS limit was reached).")
  api.smsPaused = false
  // The support code's SMS template not set yet (M1): nothing sent, nothing on the ticket
  api.supportCodeSmsOff = true
  await send.click()
  await expect(sheet.getByRole('alert')).toHaveText("The code SMS isn't set up yet, so a ticket made by hand can't be deleted. Ask them to write 'Delete my Clozest account' in the app (Chat with us), and delete it on that ticket.")
  api.supportCodeSmsOff = false
  api.failOnce.set('/send-code', { status: 409, code: 'CODE_NOT_NEEDED', message: 'No code is needed.' })
  await send.click()
  await expect(sheet.getByRole('alert')).toContainText('so no code is needed')

  // Right code; then the 30 minutes run out before the delete: back to the code step, nothing deleted. A slow send:
  // digits typed while it goes are kept
  api.slow.set('/send-code', 400)
  await send.click()
  await box.fill(MockApi.DELETION_CODE)
  await expect(sheet.getByRole('button', { name: 'Send a new code' })).toBeEnabled()
  await expect(box).toHaveValue(MockApi.DELETION_CODE)
  await sheet.getByRole('button', { name: 'Check the code' }).click()
  await sheet.getByRole('button', { name: 'Check who it is' }).click()
  await sheet.getByRole('button', { name: 'Next' }).click()
  await sheet.getByRole('checkbox').check()
  api.deletionCodeVerified.set(t.id, { userId: 'c1', until: new Date(Date.now() - 1000).toISOString() })
  await sheet.getByRole('button', { name: "Yes, delete Ravi Customer's account" }).click()
  await expect(page.getByRole('dialog', { name: 'First, a code to their phone' })).toContainText(
    "This ticket was made by hand, so first send a code to their account's phone and type in the code they read out to you. Nothing was deleted.",
  )
  await expect(sheet.getByRole('button', { name: 'Send code' })).toBeVisible()
  expect(api.deletionAccounts.get('c1')?.active).not.toBe(false)
})

test('M13: the ticket leads to another account than the code went to (409 ACCOUNT_CHANGED); no account behind a hand-made ticket', async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = handMade(api)
  const sheet = await openSheet(page, t.id)
  await sheet.getByRole('button', { name: 'Send code' }).click()
  api.deletionAccounts.set('c2', { name: 'Ravi Kumar' })
  t.requesterId = 'c2'
  await sheet.getByLabel('The code they read out').fill(MockApi.DELETION_CODE)
  await sheet.getByRole('button', { name: 'Check the code' }).click()
  await expect(sheet.getByRole('alert')).toContainText('This ticket now leads to a different account than the one the code went to. Nothing was deleted. Send a new code.')

  const none = api.addTicket({ subject: 'Delete me', source: 'EMAIL_MANUAL', requesterId: null, requesterEmail: 'x@gmail.com' })
  await openSheet(page, none.id)
  await sheet.getByRole('button', { name: 'Send code' }).click()
  await expect(sheet.getByRole('alert')).toContainText("This ticket doesn't lead to a Clozest account")
})

test("M13: an owner's AutoPay whose cancel Razorpay hasn't confirmed yet reads AutoPay stop pending, never stopped", async ({ page, context, api }) => {
  await asSupport(context, api)
  const salon = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED' }, { approvedBefore: true })
  api.deletionAccounts.set('o1', { name: 'Ramesh', autoPayStopPending: true, shop: { shopId: salon.id, shopCode: Number(salon.shopCode), name: salon.name, type: 'SALON', status: 'APPROVED', autoPay: true, googlePlay: false } })
  const t = api.addTicket({ subject: 'Delete me', source: 'PARTNER', requester: 'Ramesh', requesterId: 'o1' })
  const sheet = await openSheet(page, t.id)
  await sheet.getByRole('button', { name: 'Check who it is' }).click()
  await sheet.getByRole('button', { name: 'Next' }).click()
  await sheet.getByRole('checkbox').check()
  await sheet.getByRole('button', { name: "Yes, delete Ramesh's account" }).click()
  const status = page.getByRole('dialog', { name: 'Account deleted' }).getByRole('status')
  await expect(status).toContainText("AutoPay stop pending: we asked Razorpay to cancel it and it hasn't confirmed yet. It's tried again automatically until Razorpay confirms")
  await expect(status).not.toContainText('AutoPay is stopped')
})

test("M13: an owner's Google Play renewal Google hasn't confirmed stopping reads Google Play stop pending", async ({ page, context, api }) => {
  await asSupport(context, api)
  const salon = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED' }, { approvedBefore: true })
  api.deletionAccounts.set('o1', { name: 'Ramesh', googlePlayStopPending: true, shop: { shopId: salon.id, shopCode: Number(salon.shopCode), name: salon.name, type: 'SALON', status: 'APPROVED', autoPay: false, googlePlay: true } })
  const t = api.addTicket({ subject: 'Delete me', source: 'PARTNER', requester: 'Ramesh', requesterId: 'o1' })
  const sheet = await openSheet(page, t.id)
  await sheet.getByRole('button', { name: 'Check who it is' }).click()
  await sheet.getByRole('button', { name: 'Next' }).click()
  await sheet.getByRole('checkbox').check()
  await sheet.getByRole('button', { name: "Yes, delete Ramesh's account" }).click()
  const status = page.getByRole('dialog', { name: 'Account deleted' }).getByRole('status')
  await expect(status).toContainText("Google Play stop pending: we asked Google to stop the renewal and it hasn't confirmed yet. It's tried again automatically until Google confirms")
  await expect(status).not.toContainText('Google Play is stopped from renewing')
})

test.describe('a 360 px phone with 130% text (Ananya)', () => {
  test.use({ viewport: { width: 360, height: 740 } })

  test('the ticket page and the deletion code sheet never go past 360 px; the reply row wraps; the reply box is one line until used', async ({ page, context, api }) => {
    await asSupport(context, api)
    const t = handMade(api)
    await page.goto(`/tickets/${t.id}`)
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '130%'
    })
    const width = () => page.evaluate(() => document.documentElement.scrollWidth)
    expect(await width()).toBeLessThanOrEqual(360)
    // Closed, the box still names how the reply goes (made by hand, linked to an account: in their app), within 360 px
    const note = page.getByTestId('reply-closed-note')
    await expect(note).toHaveText('Shown in their Clozest app; nothing is emailed.')
    const n = (await note.boundingBox())!
    expect(n.x + n.width).toBeLessThanOrEqual(360)
    // Opened, the reply's buttons wrap rather than widening the page
    await page.locator('#ticket-reply').focus()
    await expect(page.getByRole('button', { name: 'Send & resolve' })).toBeVisible()
    expect(await width()).toBeLessThanOrEqual(360)
    await page.locator('#ticket-reply').blur()
    await page.getByRole('button', { name: 'Delete their account' }).click()
    const sheet = page.getByRole('dialog', { name: 'First, a code to their phone' })
    await expect(sheet).toBeVisible()
    expect(await width()).toBeLessThanOrEqual(360)
    const send = (await sheet.getByRole('button', { name: 'Send code' }).boundingBox())!
    expect(send.x + send.width).toBeLessThanOrEqual(360)
  })
})
