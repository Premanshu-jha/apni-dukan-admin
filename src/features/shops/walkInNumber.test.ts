import { describe, expect, it } from 'vitest'
import { ApiError, explain, phoneError } from '../../api/errors'
import { normalizePhone } from '../../lib/phone'
import { resultText, shownNumber, WHAT_GOES, WHAT_STAYS } from './walkInNumber'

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
    expect(none.body).toContain('nothing was deleted')
    const after = resultText({ walkIns: 0, birthday: false }, '9848099999', SALON, true)
    expect(after.tone).toBe('good')
    expect(after.title).toBe('Nothing left for +91 98480 99999 at #1042 Sharma Hair')
  })

  it('says what goes and what stays before the delete (the backend has no preview)', () => {
    expect(WHAT_GOES).toHaveLength(4)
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
})
