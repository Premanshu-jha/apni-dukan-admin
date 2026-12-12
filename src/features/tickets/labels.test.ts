import { describe, expect, it } from 'vitest'
import { deliveryProblem } from './labels'

describe('Why a WhatsApp message was not delivered, in words', () => {
  it('says sending kept stopping when WhatsApp never answered (NO_OUTCOME), not that WhatsApp refused it', () => {
    expect(deliveryProblem('NO_OUTCOME')).toBe('Sending kept stopping before WhatsApp answered: tap Try again')
  })

  it('keeps the other codes as they were', () => {
    expect(deliveryProblem('NO_ANSWER')).toBe('WhatsApp was down or busy')
    expect(deliveryProblem('HTTP_503')).toBe('WhatsApp was down or busy')
    expect(deliveryProblem('META_131047')).toBe("WhatsApp's 24-hour window had closed")
    for (const unknown of ['META_131000', 'no_outcome', 'NO_OUTCOME_X', '', null]) expect(deliveryProblem(unknown), String(unknown)).toBe('WhatsApp refused it')
  })
})
