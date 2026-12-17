import { describe, expect, it } from 'vitest'
import { ApiError } from '../../api/errors'
import type { AccountToDelete } from '../../api/types'
import { deletedSummary, deletionErrorText, isAppRefusal, kindText, needsCheckAgain, shopLine, whatHappens, whoName } from './accountDeletion'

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
