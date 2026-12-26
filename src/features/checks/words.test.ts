import { describe, expect, it } from 'vitest'
import { ApiError } from '../../api/errors'
import { failureText, isOver } from './ActSheet'
import { groupWords, PHOTO_REFUSALS, rangeWords, reasonText, WORDS_REFUSALS } from './words'

const refused = (code: string, status = 409) => new ApiError(status, { code, message: 'x' })

describe('the words of "Salon checks" and price groups', () => {
  it('names the three groups with their sign, and none as none', () => {
    expect([groupWords('POCKET'), groupWords('MID'), groupWords('HIGHER'), groupWords(null)]).toEqual(['₹ Pocket-friendly', '₹₹ Mid-range', '₹₹₹ Higher-priced', 'No price group'])
    expect(rangeWords({ midFromPaise: 20_000, higherFromPaise: 50_000 })).toBe('₹ below ₹200 · ₹₹ from ₹200 · ₹₹₹ from ₹500')
  })

  it('offers only reasons the backend accepts for words; the photo ones add what only a picture can be', () => {
    const words = WORDS_REFUSALS.map((r) => r.code)
    expect(words).toEqual(['SEXUAL', 'HATEFUL', 'VIOLENT', 'CONTACT', 'OTHER_AD', 'PRICE', 'OTHER_SALON', 'UNSURE', 'OTHER'])
    expect(PHOTO_REFUSALS.map((r) => r.code)).toEqual(expect.arrayContaining([...words, 'UNDER_18', 'COPIED', 'MADE_WITH_AI', 'FAMOUS_PERSON', 'QR_CODE', 'TOO_DARK', 'NOT_CLEAR']))
    expect(reasonText('TOO_DARK')).toBe('Too dark')
    expect(reasonText('SOMETHING_NEW')).toBe('SOMETHING_NEW')
  })
})

describe('a decision that could not be made', () => {
  it('knows when somebody else got there first', () => {
    for (const code of ['PHOTO_OVER', 'CHECK_OVER', 'WOMEN_STAFF_OVER', 'NUMBER_CHANGED', 'PRICES_OVER', 'NOTE_OVER']) expect(isOver(refused(code))).toBe(true)
    expect(isOver(refused('VALIDATION_FAILED', 400))).toBe(false)
  })

  it('says offline honestly, since the decision may have gone through', () => {
    expect(failureText(new ApiError(0, { code: 'NETWORK', message: 'x' }))).toContain('may or may not have happened')
    expect(failureText(refused('SUPPORT_ONLY', 403))).toBe('Only support people and super admins can do this.')
  })
})
