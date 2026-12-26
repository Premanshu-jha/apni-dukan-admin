import { describe, expect, it } from 'vitest'
import type { NumberToCall, PriceNote, TeamPhoto, TeamWomen, TeamWords, TicketSummary } from '../../api/types'
import { dueWords, withinADay } from '../../lib/due'
import { dueItems, soonestFirst } from './due'

const ticket = (over: Partial<TicketSummary>) => ({ id: 't1', number: 'CLZ-1', subject: 'Help', status: 'OPEN', dueBy: null, ...over }) as TicketSummary
const photo = (over: Partial<TeamPhoto>) => ({ id: 'p1', salonName: 'Shine', reports: [], dueBy: null, ...over }) as TeamPhoto

describe('what is due', () => {
  it('puts everything in one line, a nude or faked photo on top and then the soonest first, each with the screen where it is done', () => {
    const items = dueItems({
      tickets: [ticket({ dueBy: '2026-12-29T10:00:00Z' })],
      photos: [
        photo({ dueBy: '2026-12-27T10:00:00Z', reports: [{ reason: 'OTHER' }, { reason: 'NUDITY_OR_FAKE' }] as TeamPhoto['reports'] }),
        photo({ id: 'p2' }),
      ],
      words: [{ id: 'w1', salonName: 'Royal', since: '2026-12-26T12:00:00Z' } as TeamWords],
      women: [{ shopId: 's1', salonName: 'Her', state: 'HIDDEN', hiddenAt: '2026-12-26T09:00:00Z', reply: 'She does' } as TeamWomen, { shopId: 's2', salonName: 'Off', state: 'STOPPED', hiddenAt: null } as TeamWomen],
      numbers: [{ shopId: 's3', salonName: 'Line', since: '2026-12-26T11:00:00Z', bookings: 'ON', stopsOn: null } as NumberToCall],
      notes: [{ id: 'n1', salonName: 'Group', at: '2026-12-25T11:00:00Z' } as PriceNote],
    })
    expect(items.map((i) => [i.what, i.who, i.to])).toEqual([
      ['Photo: nudity or a faked picture', 'Shine', '/salon-checks/photos#item-p1'],
      ['Price group: answer the owner', 'Group', '/salon-checks/groups#item-n1'],
      ['Women staff: the owner replied', 'Her', '/salon-checks/women#item-s1'],
      ['Landline to call', 'Line', '/salon-checks/numbers#item-s3'],
      ["Owner's words", 'Royal', '/salon-checks/words#item-w1'],
      ['Ticket CLZ-1', 'Help', '/tickets/t1'],
    ])
  })

  it("shows a ticket once, by the soonest of its promises", () => {
    const t = ticket({ dueBy: '2026-12-30T10:00:00Z', notAcknowledged: true, tellBy: '2026-12-27T10:00:00Z' })
    expect(dueItems({ tickets: [t, t] }).map((i) => i.what)).toEqual(['Tell them yourself CLZ-1'])
    const pro = ticket({ dueBy: '2026-12-30T10:00:00Z', callbackAt: '2026-12-26T10:00:00Z', callbackDueAt: '2026-12-27T04:30:00Z', callbackDoneAt: null })
    expect(dueItems({ tickets: [pro] }).map((i) => i.what)).toEqual(['Call back CLZ-1'])
    // Resolved and told: nothing is due
    expect(dueItems({ tickets: [ticket({ status: 'RESOLVED' })] })).toEqual([])
  })

  it('takes the day online bookings stop when it comes before our own day', () => {
    const n = (stopsOn: string) => dueItems({ numbers: [{ shopId: 's', salonName: 'S', since: '2026-12-26T12:00:00Z', bookings: 'STOP_ON_A_DAY', stopsOn } as NumberToCall] })[0].due
    expect(new Date(n('2026-12-27')).toISOString()).toBe('2026-12-26T18:30:00.000Z')
    expect(new Date(n('2027-01-10')).toISOString()).toBe('2026-12-27T12:00:00.000Z')
  })

  it('orders tickets by their day, those without one last and as they came', () => {
    const list = [ticket({ id: 'a' }), ticket({ id: 'b' }), ticket({ id: 'c', dueBy: '2026-12-29T10:00:00Z' }), ticket({ id: 'd', dueBy: '2026-12-28T10:00:00Z' })]
    expect(soonestFirst(list).map((t) => t.id)).toEqual(['d', 'c', 'a', 'b'])
  })
})

describe('the words of a due time', () => {
  const now = Date.parse('2026-12-26T12:00:00Z')
  const words = (iso: string) => dueWords(Date.parse(iso), now)
  it('says late in words, and how long is left', () => {
    expect(words('2026-12-26T12:00:00Z')).toEqual({ late: true, text: 'Due now' })
    expect(words('2026-12-26T10:00:00Z')).toEqual({ late: true, text: 'Overdue by 2 h' })
    expect(words('2026-12-26T12:59:00Z')).toEqual({ late: false, text: 'Under an hour left' })
    expect(words('2026-12-28T11:00:00Z').text).toBe('47 h left')
    expect(words('2026-12-28T12:00:00Z').text).toBe('2 days left')
  })
  it('gives our team 24 hours, as the backend counts one working day', () => {
    expect(withinADay('2026-12-26T12:00:00Z')).toBe('2026-12-27T12:00:00.000Z')
  })
})
