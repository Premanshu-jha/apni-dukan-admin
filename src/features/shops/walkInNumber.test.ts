import { describe, expect, it } from 'vitest'
import { ApiError, explain, phoneError } from '../../api/errors'
import { normalizePhone } from '../../lib/phone'
import { deletedText, heldText, LOYALTY_ONLY_NOTE, lookupErrorText, loyaltyOnly, resultText, runErrorText, salonLabel, shownNumber, WHAT_GOES, WHAT_GOES_EACH, WHAT_STAYS } from './walkInNumber'

const SALON = '#1042 Sharma Hair'

describe('walk-in number delete (M11)', () => {
  it('takes the number as support types or pastes it, as the backend\'s walkInPhone does', () => {
    for (const typed of ['9848099999', '+91 98480 99999', '91-98480-99999', '098480 99999', ' 98480\u00a099999 ']) {
      expect(normalizePhone(typed), typed).toBe('9848099999')
    }
    for (const typed of ['', '12345', '5848099999', '+1 98480 99999', '98480999990']) {
      expect(normalizePhone(typed), typed).toBeNull()
    }
    expect(shownNumber('9848099999')).toBe('+91 98480 99999')
  })

  it('says what was deleted, with the count and the birthday', () => {
    const many = resultText({ walkIns: 4, birthday: true }, '9848099999', SALON, false)
    expect(many.tone).toBe('good')
    expect(many.title).toBe('Deleted +91 98480 99999 at #1042 Sharma Hair')
    expect(many.body).toMatch(/^The number is gone from 4 walk-in visits and their birthday is deleted\./)
    expect(resultText({ walkIns: 1, birthday: false }, '9848099999', SALON, false).body).toMatch(/^The number is gone from 1 walk-in visit\./)
    expect(resultText({ walkIns: 0, birthday: true }, '9848099999', SALON, false).body).toMatch(/^Their birthday is deleted\./)
  })

  it('nothing found is a warning to check the number and the salon, unless an earlier try may have deleted it', () => {
    const none = resultText({ walkIns: 0, birthday: false }, '9848099999', SALON, false)
    expect(none.tone).toBe('warn')
    expect(none.title).toBe("+91 98480 99999 wasn't found at #1042 Sharma Hair")
    expect(none.body).toContain('If loyalty was still kept for it here')
    expect(none.body).not.toContain('nothing was deleted')
    const after = resultText({ walkIns: 0, birthday: false }, '9848099999', SALON, true)
    expect(after.tone).toBe('good')
    expect(after.title).toBe('Nothing left for +91 98480 99999 at #1042 Sharma Hair')
  })

  it('says what goes and what stays before the delete (the backend has no preview)', () => {
    expect(WHAT_GOES).toHaveLength(5)
    expect(WHAT_GOES.join(' ')).toMatch(/loyalty/)
    expect(WHAT_GOES_EACH.join(' ')).toMatch(/loyalty/)
    expect(WHAT_GOES.join(' ')).toMatch(/visits stay/)
    expect(WHAT_STAYS).toMatch(/STOP, that stays/)
  })

  it('explains the delete\'s refusals', () => {
    expect(explain(new ApiError(403, { code: 'SUPPORT_ONLY', message: 'Only support can do this.' }))).toBe(
      "Only support people and super admins can delete a walk-in's number.",
    )
    expect(explain(new ApiError(404, { code: 'SHOP_NOT_FOUND', message: 'No salon has this id.' }))).toMatch(/^This salon isn't there any more\. Nothing was deleted\./)
    expect(phoneError(new ApiError(400, { code: 'INVALID_PHONE', message: 'Enter a 10-digit Indian mobile number' }))).toBe(
      "That isn't a valid mobile number. Check the 10 digits.",
    )
  })

  it('the lookup: what each salon holds, its name as the salon page writes it', () => {
    const h = { shopId: 's1', shopCode: 1042, salonName: 'Sharma Hair', walkIns: 2, birthday: true }
    expect(salonLabel(h.shopCode, h.salonName)).toBe('#1042 Sharma Hair')
    expect(heldText(h)).toBe('2 walk-in visits · birthday saved')
    expect(heldText({ ...h, walkIns: 1, birthday: false })).toBe('1 walk-in visit')
    expect(heldText({ ...h, walkIns: 0 })).toBe('Birthday saved')
    expect(WHAT_GOES_EACH).toHaveLength(WHAT_GOES.length)
  })

  it('a salon holding the number only in Pro loyalty is listed as "Loyalty only", with why deleting there is right (#120)', () => {
    const h = { shopId: 's1', shopCode: 1203, salonName: 'Zed Barbers', walkIns: 0, birthday: false, loyalty: true }
    expect(heldText(h)).toBe('Loyalty only')
    expect(loyaltyOnly(h)).toBe(true)
    expect(LOYALTY_ONLY_NOTE).toMatch(/Deleting here takes that\.$/)
    expect(heldText({ ...h, walkIns: 2, birthday: true })).toBe('2 walk-in visits · birthday saved · loyalty')
    expect(heldText({ ...h, birthday: true })).toBe('Birthday saved · loyalty')
    expect(loyaltyOnly({ ...h, birthday: true })).toBe(false)
    // An older backend (no loyalty field): as before
    expect(heldText({ ...h, walkIns: 1, loyalty: undefined })).toBe('1 walk-in visit')
    expect(loyaltyOnly({ ...h, loyalty: undefined })).toBe(false)
    // Its delete answers {0, false}: the loyalty went, never "nothing left"
    expect(deletedText({ walkIns: 0, birthday: false }, h)).toBe('Deleted: their loyalty here (visits counted toward a reward, rewards not used yet).')
    expect(deletedText({ walkIns: 1, birthday: false }, { ...h, walkIns: 1 })).toBe('Deleted: gone from 1 walk-in visit, loyalty deleted.')
  })

  it("each salon's result on the ticket, and why one didn't go", () => {
    expect(deletedText({ walkIns: 2, birthday: true })).toBe('Deleted: gone from 2 walk-in visits, birthday deleted.')
    expect(deletedText({ walkIns: 0, birthday: true })).toBe('Deleted: birthday deleted.')
    expect(deletedText({ walkIns: 0, birthday: false })).toMatch(/^Nothing left here/)
    expect(runErrorText(new ApiError(404, { code: 'SHOP_NOT_FOUND', message: 'No salon has this id.' }))).toMatch(/isn't there any more/)
  })

  it('the lookup limit says when to try again (Retry-After), busy asks for a short wait', () => {
    expect(lookupErrorText(new ApiError(429, { code: 'TOO_MANY_REQUESTS', message: 'x' }, 1500))).toMatch(/Try again in 25 minutes\.$/)
    expect(lookupErrorText(new ApiError(429, { code: 'TOO_MANY_REQUESTS', message: 'x' }, 30))).toMatch(/Try again in 1 minute\.$/)
    expect(lookupErrorText(new ApiError(503, { code: 'SERVICE_BUSY', message: 'x' }, 5))).toBe("We're having a short problem. Try again in a few seconds.")
    expect(lookupErrorText(ApiError.network())).toBe("You're offline or the server can't be reached. Try again.")
  })
})
