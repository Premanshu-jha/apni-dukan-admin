import type { TicketEvent, TicketMessage } from '../../api/types'
import { cantFindText, clock, lateText, lengthWords, nextKept, shownAs, shownMessages, startKept, topicText, visitStatusText, withLines, type Row } from './thread'

const at = (minute: number) => new Date(Date.UTC(2026, 11, 19, 5, minute)).toISOString()
const msg = (seq: number, minute = seq, direction: TicketMessage['direction'] = 'IN'): TicketMessage => ({
  seq, direction, author: 'Asha', body: `m${seq}`, attachments: 0, senderVerified: true, at: at(minute),
})
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => msg(from + i))
const event = (name: string, minute: number, actor: string | null = null): TicketEvent => ({ event: name, actor, detail: null, at: at(minute) })
const seqs = (m: TicketMessage[]) => m.map((x) => x.seq)
const said = (rows: Row[]) => rows.map((r) => ('line' in r ? r.line.type : r.message.seq))

describe('messages kept while a long ticket stays open', () => {
  it('what the newest 100 leave behind stays, with nothing more to load when all was here', () => {
    const k = nextKept(startKept(range(1, 100), false), range(3, 102), true)
    expect(seqs(shownMessages([], k))).toEqual(seqs(range(1, 102)))
    expect(k.leftHasOlder).toBe(false)
    const later = nextKept(k, range(5, 104), true)
    expect(seqs(shownMessages([], later))).toEqual(seqs(range(1, 104)))
    expect(later.leftHasOlder).toBe(false)
  })

  it('older pages join on without a message missing or twice', () => {
    const k = nextKept(startKept(range(151, 250), true), range(153, 252), true)
    expect(k.leftHasOlder).toBe(true)
    expect(seqs(shownMessages(range(51, 150), k))).toEqual(seqs(range(51, 252)))
    expect(seqs(shownMessages([...range(51, 150), ...range(1, 50)], k))).toEqual(seqs(range(1, 252)))
  })

  it('a message moved to another ticket goes (the newest reading wins)', () => {
    const k = nextKept(startKept(range(1, 5), false), [msg(1), msg(2), msg(5)], false)
    expect(seqs(shownMessages([], k))).toEqual([1, 2, 5])
  })

  it('over 100 new ones since the last reading: starts again instead of hiding a hole', () => {
    const k = nextKept(startKept(range(1, 100), false), range(150, 249), true)
    expect(k.broken).toBe(1)
    expect(seqs(shownMessages([], k))).toEqual(seqs(range(150, 249)))
    expect(k.leftHasOlder).toBe(true)
  })
})

describe("the chat's lines", () => {
  it('a solve stands below its answer, a reopen above the message that made it', () => {
    const messages = [msg(1, 1), msg(2, 5, 'OUT'), msg(3, 9), msg(4, 12, 'OUT')]
    const events = [event('CREATED', 1), event('REPLIED', 3, 'Meena'), event('RESOLVED', 5, 'Meena'), event('REOPENED', 9), event('RESOLVED', 12, 'Meena')]
    expect(said(withLines(messages, events, false, false))).toEqual([1, 2, 'SOLVED', 'REOPENED', 3, 4, 'SOLVED'])
    expect(said(withLines(messages, events, false, true))[0]).toBe('NEW_REQUEST')
  })

  it('lines from before the messages shown wait for the older ones', () => {
    const events = [event('CREATED', 1), event('RESOLVED', 3, 'Meena'), event('REOPENED', 50)]
    expect(said(withLines([msg(50), msg(51)], events, true, true))).toEqual(['REOPENED', 50, 51])
  })
})

it('names the quick choice in the words of the app it was tapped in', () => {
  expect(topicText('BOOKING', 'CUSTOMER')).toBe('My booking')
  expect(topicText('BOOKING', 'PARTNER')).toBe('A booking')
  expect(topicText('SALON_PROBLEM', 'CUSTOMER')).toBe('Problem with a salon')
  expect(topicText('MY_SALON', 'PARTNER')).toBe('My salon or plan')
  expect(topicText(null, 'CUSTOMER')).toBeNull()
  expect(topicText(undefined, 'EMAIL')).toBeNull()
})

it('says how late a visit started, from 5 minutes on', () => {
  expect(lateText('2026-12-12T12:00:00Z', '2026-12-12T12:04:59Z')).toBeNull()
  expect(lateText('2026-12-12T12:00:00Z', '2026-12-12T11:50:00Z')).toBeNull()
  expect(lateText('2026-12-12T12:00:00Z', '2026-12-12T12:41:10Z')).toBe('41 min late')
  expect(lateText('2026-12-12T12:00:00Z', '2026-12-12T13:00:00Z')).toBe('1 h late')
  expect(lateText('2026-12-12T12:00:00Z', '2026-12-12T13:05:00Z')).toBe('1 h 5 min late')
})

it('shows only the first name to the person', () => {
  expect(shownAs('Meena Rao')).toBe('Clozest support · Meena')
  expect(shownAs('  లక్ష్మీ ప్రసన్న ')).toBe('Clozest support · లక్ష్మీ')
  expect(shownAs(null)).toBe('Clozest support')
  expect(shownAs(' ')).toBe('Clozest support')
})

it('writes lengths', () => {
  expect([clock(0), clock(21), clock(125), clock(180)]).toEqual(['0:00', '0:21', '2:05', '3:00'])
  expect([lengthWords(1), lengthWords(21), lengthWords(60), lengthWords(125)]).toEqual(['1 second', '21 seconds', '1 minute', '2 minutes 5 seconds'])
})

test('where a visit stands: a late customer added as a walk-in "came late"; the salon cancelled nothing', () => {
  expect(visitStatusText({ status: 'CANCELLED_BY_SALON', cancelReasonCode: 'CAME_LATE' })).toBe('Came late, added as a walk-in')
  // Another code, one this website doesn't know, none, and an older backend: by its status, as before
  for (const cancelReasonCode of ['NO_SHOW_UNDONE', 'SOMETHING_NEW', null, undefined]) expect(visitStatusText({ status: 'CANCELLED_BY_SALON', cancelReasonCode })).toBe('Cancelled by the salon')
  expect(visitStatusText({ status: 'COMPLETED' })).toBe('Finished')
  expect(visitStatusText({ status: 'A_NEW_ONE' })).toBe('A_NEW_ONE')
})

describe('"I can\'t find the salon" on a booking', () => {
  const c = { sentAt: null, seenAt: null, answer: null, answeredAt: null, answeredBy: null, nobodyAnswered: false, counted: true } as const
  it('says what was sent, seen and answered, so it is not one word against another', () => {
    expect(cantFindText(c)).toBe("They didn't tap it.")
    const sent = { ...c, sentAt: '2026-12-26T10:30:00Z' }
    expect(cantFindText({ ...sent, nobodyAnswered: true })).toBe("Sent at 4:00 PM. It wasn't on any screen of the salon. Nobody answered.")
    expect(cantFindText({ ...sent, seenAt: '2026-12-26T10:31:00Z' })).toBe('Sent at 4:00 PM. The salon had it on a screen at 4:01 PM. No answer yet.')
    expect(cantFindText({ ...sent, seenAt: '2026-12-26T10:31:00Z', answer: 'COMING_OUT', answeredBy: 'Ravi', answeredAt: '2026-12-26T10:32:00Z' })).toContain('Ravi answered "I\'m coming out" at 4:02 PM.')
    // Moved to a later time after tapping: both times are said, also when nothing was sent for the new one
    const moved = { tappedFor: '2026-12-26T10:30:00Z', movedAt: '2026-12-26T11:10:00Z' }
    expect(cantFindText({ ...c, ...moved })).toBe('Tapped it for 4:00 PM, then moved the booking to 4:40 PM.')
    expect(cantFindText({ ...sent, nobodyAnswered: true, ...moved })).toContain('Nobody answered. Tapped it for 4:00 PM')
  })
})
