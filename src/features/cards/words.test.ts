import { describe, expect, it } from 'vitest'
import type { TeamCard } from '../../api/types'
import { cardWords, designName, KIND_WORDS, offReasons, refusalsFor, refusalText } from './words'

const card: TeamCard = {
  id: 'c1', shopId: 's1', salonName: 'Shine', shopCode: 1042, kind: 'NEXT_VISIT', design: 2, line: 'CHAIR', words: null,
  photoUrl: null, madeWithAi: false, link: null, current: true, on: true, createdAt: '2026-12-20T10:00:00Z', takenOff: null, reports: 0, lastReportAt: null,
}

describe('salon card words', () => {
  it('offers only the take-off reasons that fit the card', () => {
    expect(offReasons(card)).toEqual(['RULES'])
    expect(offReasons({ ...card, words: 'Hi', photoUrl: 'https://photos.test/a.png' })).toEqual(['PICTURE', 'WORDS', 'RULES'])
  })

  it('shows the own words before the ready line, and a code it does not know as it is', () => {
    expect(cardWords(card)?.text).toBe('Your chair is waiting.')
    expect(cardWords({ ...card, words: 'New chairs' })?.label).toBe("Owner's words")
    expect(cardWords({ ...card, line: null })).toBeNull()
    expect(designName(0)).toBe("Owner's own picture")
    expect(designName(12)).toBe('Design 12')
    expect(refusalText('NEW_CODE')).toBe('NEW_CODE')
  })

  it('names the ad to new people, its two designs and its lines', () => {
    expect(KIND_WORDS.NEW_PEOPLE).toBe('Ad to new people')
    expect([designName(20), designName(21)]).toEqual(['My salon', 'Our prices'])
    expect(cardWords({ ...card, kind: 'NEW_PEOPLE', line: 'NEW_HERE' })?.text).toBe('New here? Come and see us.')
  })

  it('has no picture-only reason for words', () => {
    expect(refusalsFor('WORDS').map((r) => r.code)).not.toContain('QR_CODE')
    expect(refusalsFor('PICTURE').map((r) => r.code)).toContain('QR_CODE')
  })
})
