import { describe, expect, it } from 'vitest'
import { ApiError } from '../../api/errors'
import type { AccountToDelete } from '../../api/types'
import { GOOGLE_PLAY_STOP_PENDING, AUTOPAY_STOP_PENDING, codeErrorText, codeSentText, DELETE_CODE_SCRIPT, deletedSummary, deletionErrorText, isAppRefusal, kindText, needsCheckAgain, needsCode, shopLine, verifiedLeft, whatHappens, whoName } from './accountDeletion'

const customer: AccountToDelete = { userId: 'u1', kind: 'CUSTOMER', name: 'Ravi Customer', shop: null, deleted: false }
const owner: AccountToDelete = {
  userId: 'u2',
  kind: 'SHOP_OWNER',
  name: 'Sharma',
  shop: { shopId: 's1', shopCode: 1042, name: 'Sharma Hair', type: 'SALON', status: 'APPROVED', autoPay: true, googlePlay: false },
  deleted: false,
}
const err = (status: number, code: string, message = 'x', retryAfter: number | null = null) => new ApiError(status, { code, message }, retryAfter)

describe('M13: delete an account from a ticket (backend #122)', () => {
  it('says who the check found: a customer (helpers and barbers too), or a shop owner with the shop', () => {
    expect(whoName(customer)).toBe('Ravi Customer')
    expect(whoName({ name: null })).toBe('this person')
    expect(whoName({ name: '  ' })).toBe('this person')
    expect(kindText(customer)).toMatch(/^A customer's account\. If they work at a salon as a helper or barber/)
    expect(kindText(owner)).toBe('Owner of #1042 Sharma Hair')
    expect(shopLine(owner.shop!)).toBe('#1042 Sharma Hair · Salon · Live')
  })

  it("an owner: the salon closed first, AutoPay stopped, Google Play stopped when it renews, paid days not refunded", () => {
    const lines = whatHappens(owner)
    expect(lines[0]).toMatch(/^The salon is closed first: it leaves the app, bookings ahead are cancelled/)
    expect(lines).toContain('Its AutoPay is stopped at Razorpay: nothing more is charged.')
    expect(lines).not.toContain('Its Google Play subscription is stopped from renewing.')
    expect(lines).toContain('Days already paid for are not refunded.')
    expect(lines[lines.length - 1]).toMatch(/^Their account is deleted the same way as Delete account in the app/)
    const play = whatHappens({ ...owner, shop: { ...owner.shop!, autoPay: false, googlePlay: true, type: 'KIRANA' } })
    expect(play[0]).toMatch(/^The shop is closed first/)
    expect(play).toContain('It has no AutoPay to stop.')
    expect(play).toContain('Its Google Play subscription is stopped from renewing.')
    // A customer: nothing about a shop or money
    expect(whatHappens(customer)).toHaveLength(1)
  })

  it('the result: what was closed and stopped, or that it was deleted already', () => {
    const done = deletedSummary({ userId: 'u2', shopClosed: 's1', autoPayStopped: true, googlePlayStopped: true, alreadyDeleted: false }, owner)
    expect(done.title).toBe('Account deleted')
    expect(done.lines).toEqual([
      '#1042 Sharma Hair is closed.',
      'AutoPay is stopped at Razorpay: nothing more is charged.',
      'Google Play is stopped from renewing.',
      'Days already paid for are not refunded.',
      "Sharma's account is deleted and signed out everywhere.",
      "You can tell them it's done. If a reply on this ticket can't reach them any more, the ticket says so: close it when you're done.",
    ])
    const c = deletedSummary({ userId: 'u1', shopClosed: null, autoPayStopped: false, googlePlayStopped: false, alreadyDeleted: false }, { ...customer, name: null })
    expect(c.lines[0]).toBe('Their account is deleted and signed out everywhere.')
    expect(c.lines.join(' ')).not.toMatch(/AutoPay|refunded/)
    const again = deletedSummary({ userId: 'u1', shopClosed: null, autoPayStopped: false, googlePlayStopped: false, alreadyDeleted: true }, customer)
    expect(again.title).toBe('This account was already deleted')
    expect(again.lines[0]).toMatch(/Nothing more was done\.$/)
  })

  it('every refusal in plain words, with what to do', () => {
    expect(deletionErrorText(err(403, 'SUPPORT_ONLY'), false)).toBe('Only support people and super admins can delete an account. Ask a super admin.')
    expect(deletionErrorText(err(404, 'NOT_FOUND'), true)).toMatch(/^This ticket isn't yours any more .* Nothing was deleted\./)
    expect(deletionErrorText(err(409, 'REQUEST_NOT_VERIFIED'), false)).toMatch(/Ask them to write to us from the account's email, or on WhatsApp from the account's mobile number/)
    expect(deletionErrorText(err(404, 'ACCOUNT_NOT_FOUND'), false)).toMatch(/^This ticket doesn't lead to a Clozest account/)
    expect(deletionErrorText(err(409, 'TEAM_MEMBER'), false)).toMatch(/A super admin takes them off the team first \(Team page\)/)
    expect(deletionErrorText(err(409, 'ACCOUNT_CHANGED'), true)).toMatch(/Nothing was deleted\. Check again/)
    expect(deletionErrorText(err(400, 'VALIDATION_FAILED'), true)).toMatch(/^The request was missing which account to delete/)
    expect(deletionErrorText(err(429, 'TOO_MANY_REQUESTS', 'x', 1500), false)).toMatch(/30 accounts in the last hour.* Try again in 25 minutes\.$/)
    expect(deletionErrorText(err(429, 'TOO_MANY_REQUESTS', 'x', 20), false)).toMatch(/Try again in 1 minute\.$/)
    expect(deletionErrorText(err(503, 'SERVICE_BUSY', 'x', 5), true)).toBe("We're having a short problem, so nothing was done. Try again in a few seconds: it is safe.")
    expect(deletionErrorText(ApiError.network(), true)).toMatch(/^Not sure it went: .* it is safe, an account is never deleted twice\.$/)
    expect(deletionErrorText(ApiError.network(), false)).toBe("You're offline or the server can't be reached. Try again.")
  })

  it("the app's own refusals (a booking about to start) are shown as the backend sends them", () => {
    const soon = err(409, 'BOOKING_SOON', 'You have a booking starting within the hour or in progress (B-12). Cancel it or wait until it\'s over, then delete your account.')
    expect(isAppRefusal(soon)).toBe(true)
    expect(deletionErrorText(soon, true)).toBe(
      'Not deleted: the app refuses for now. It says: "You have a booking starting within the hour or in progress (B-12). Cancel it or wait until it\'s over, then delete your account." Tell them, and delete it once that is sorted.',
    )
    for (const code of ['TEAM_MEMBER', 'ACCOUNT_CHANGED', 'REQUEST_NOT_VERIFIED']) expect(isAppRefusal(err(409, code)), code).toBe(false)
    expect(isAppRefusal(err(400, 'BOOKING_SOON'))).toBe(false)
    expect(needsCheckAgain(err(409, 'ACCOUNT_CHANGED'))).toBe(true)
    expect(needsCheckAgain(err(409, 'TEAM_MEMBER'))).toBe(false)
  })
})

describe('M13 for a ticket made by hand: a code read back first (backend #126)', () => {
  it('says what to tell them, and how long the code counts', () => {
    expect(codeSentText('ending 45')).toBe("We've sent a code to the number ending 45. Ask them to read it to you.")
    expect(DELETE_CODE_SCRIPT).toBe('This code is to DELETE your Clozest account. Only read it to me if you asked us to delete it.')
    const until = '2026-12-17T07:00:00Z'
    const at = Date.parse(until)
    expect(verifiedLeft(until, at - 30 * 60_000)).toBe('30 minutes left')
    expect(verifiedLeft(until, at - 61_000)).toBe('2 minutes left')
    expect(verifiedLeft(until, at - 1_000)).toBe('1 minute left')
    expect(verifiedLeft(until, at)).toBeNull()
  })

  it("the code step's refusals in plain words", () => {
    expect(codeErrorText(new ApiError(400, { code: 'WRONG_CODE', message: 'x', details: { attemptsLeft: 3 } }), 'verify')).toBe('That code is not right. Ask them to read it again: 3 tries left.')
    // M1 (backend 823f1d6): the support code's SMS template isn't set
    expect(codeErrorText(new ApiError(503, { code: 'SUPPORT_CODE_SMS_OFF', message: 'x', details: {} }), 'send')).toBe(
      "The code SMS isn't set up yet, so a ticket made by hand can't be deleted. Ask them to send 'Delete my Clozest account' on WhatsApp from the account's number, or from its email, and delete it on that ticket.",
    )
    expect(codeErrorText(new ApiError(400, { code: 'WRONG_CODE', message: 'x', details: { attemptsLeft: 1 } }), 'verify')).toMatch(/1 try left\.$/)
    expect(codeErrorText(err(429, 'TOO_MANY_ATTEMPTS'), 'verify')).toBe('Too many wrong codes, so this code no longer works. Send a new code.')
    expect(codeErrorText(err(400, 'CODE_EXPIRED'), 'verify')).toMatch(/run out .* Send a new code\.$/)
    expect(codeErrorText(err(400, 'VALIDATION_FAILED'), 'verify')).toBe('Type the 6 digits of the code they read out.')
    expect(codeErrorText(err(409, 'ACCOUNT_CHANGED'), 'verify')).toMatch(/different account than the one the code went to/)
    expect(codeErrorText(err(409, 'CODE_NOT_NEEDED'), 'send')).toMatch(/no code is needed/)
    expect(codeErrorText(err(404, 'ACCOUNT_NOT_FOUND'), 'send')).toMatch(/^This ticket doesn't lead to a Clozest account/)
    expect(codeErrorText(err(409, 'TEAM_MEMBER'), 'send')).toMatch(/on our team/)
    const soon = err(409, 'BOOKING_SOON', 'You have a booking starting within the hour.')
    expect(codeErrorText(soon, 'send')).toBe('Not deleted: the app refuses for now. It says: "You have a booking starting within the hour." Tell them, and delete it once that is sorted.')
    expect(codeErrorText(err(429, 'TOO_MANY_CODES', 'x', 420), 'send')).toBe('Too many codes were sent to this number just now. Try again in 7 minutes.')
    expect(codeErrorText(err(429, 'TOO_MANY_REQUESTS', 'x', 60), 'send')).toMatch(/30 accounts in the last hour.*1 minute\.$/)
    for (const code of ['SMS_BUDGET', 'SMS_PAUSED']) expect(codeErrorText(err(503, code), 'send'), code).toMatch(/^We can't send codes right now/)
    expect(codeErrorText(err(503, 'SERVICE_BUSY', 'x', 5), 'send')).toBe("We're having a short problem, so nothing was sent. Try again in a few seconds.")
    expect(codeErrorText(ApiError.network(), 'send')).toMatch(/^Not sure the code went/)
  })

  it('CODE_NEEDED from check or delete sends support to the code step', () => {
    expect(needsCode(err(409, 'CODE_NEEDED'))).toBe(true)
    expect(isAppRefusal(err(409, 'CODE_NEEDED'))).toBe(false)
    expect(deletionErrorText(err(409, 'CODE_NEEDED'), false)).toMatch(/^This ticket was made by hand, so first send a code/)
  })

  it('AutoPay stop pending (Razorpay not confirmed yet) is never called stopped', () => {
    const r = deletedSummary({ userId: 'u2', shopClosed: 's1', autoPayStopped: true, autoPayStopPending: true, googlePlayStopped: false, alreadyDeleted: false }, owner)
    expect(r.lines).toContain(AUTOPAY_STOP_PENDING)
    expect(r.lines).not.toContain('AutoPay is stopped at Razorpay: nothing more is charged.')
    expect(AUTOPAY_STOP_PENDING).toMatch(/^AutoPay stop pending: .* tried again automatically/)
    // An older backend (no field): stopped
    const old = deletedSummary({ userId: 'u2', shopClosed: 's1', autoPayStopped: true, googlePlayStopped: false, alreadyDeleted: false }, owner)
    expect(old.lines).toContain('AutoPay is stopped at Razorpay: nothing more is charged.')
  })
})

describe('Google Play stop pending (backend fix/panel2-kiran)', () => {
  it('says pending, never stopped, until Google confirms; an older backend: stopped', async () => {
    const r = deletedSummary({ userId: 'u2', shopClosed: 's1', autoPayStopped: false, googlePlayStopped: true, googlePlayStopPending: true, alreadyDeleted: false }, owner)
    expect(r.lines).toContain(GOOGLE_PLAY_STOP_PENDING)
    expect(r.lines).not.toContain('Google Play is stopped from renewing.')
    const old = deletedSummary({ userId: 'u2', shopClosed: 's1', autoPayStopped: false, googlePlayStopped: true, alreadyDeleted: false }, owner)
    expect(old.lines).toContain('Google Play is stopped from renewing.')
    const { walkInWhatsAppText } = await import('../../components/WalkInWhatsAppStatus')
    expect(walkInWhatsAppText(false).title).toBe('WhatsApp reminders 1 hour before: not live yet')
    expect(walkInWhatsAppText(false).body).toMatch(/^No walk-in gets a reminder from us on WhatsApp yet\. Birthday wishes and come-back messages start separately/)
    expect(walkInWhatsAppText(true).title).toBe('WhatsApp reminders 1 hour before: live')
    expect(walkInWhatsAppText(true).body).toMatch(/start separately, when their messages are set up\.$/)
  })
})
