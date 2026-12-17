import { describe, expect, it } from 'vitest'
import type { TicketSummary } from '../../api/types'
import { callbackWaiting, deliveryProblem, EVENT_LABELS, proFirst } from './labels'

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

describe('Pro priority support', () => {
  const t = (id: string, pro: boolean) => ({ id, pro }) as TicketSummary
  it('Pro tickets first, each group in the order received', () => {
    expect(proFirst([t('a', false), t('b', true), t('c', false), t('d', true)]).map((x) => x.id)).toEqual(['b', 'd', 'a', 'c'])
    expect(proFirst([])).toEqual([])
  })
  it('a call-back waits until it is marked done; the history names it', () => {
    expect(callbackWaiting({ callbackAt: '2026-12-17T05:00:00Z', callbackDoneAt: null })).toBe(true)
    expect(callbackWaiting({ callbackAt: '2026-12-17T05:00:00Z', callbackDoneAt: '2026-12-17T06:00:00Z' })).toBe(false)
    expect(callbackWaiting({ callbackAt: null })).toBe(false)
    expect(EVENT_LABELS.CALLED_BACK).toBe('Called them back')
  })
})
