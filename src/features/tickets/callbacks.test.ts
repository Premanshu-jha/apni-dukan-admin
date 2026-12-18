import { describe, expect, it } from 'vitest'
import { callbackCount, callbackCountFromCounts } from './CallbacksWaiting'
import { callbackDueBy } from './labels'

describe('a call-back is due by the next 10 am India time after it was asked (CallbackService.dueBy)', () => {
  it('before 10: that day; at or after 10: the next day', () => {
    expect(callbackDueBy('2026-12-18T04:29:59Z')).toBe('2026-12-18T04:30:00.000Z') // 9:59:59 IST
    expect(callbackDueBy('2026-12-18T04:30:00Z')).toBe('2026-12-19T04:30:00.000Z') // 10:00 IST exactly
    expect(callbackDueBy('2026-12-18T15:00:00Z')).toBe('2026-12-19T04:30:00.000Z') // 8:30 pm IST
    expect(callbackDueBy('2026-12-18T19:00:00Z')).toBe('2026-12-19T04:30:00.000Z') // 0:30 am IST on the 19th
    expect(callbackDueBy('2026-12-31T18:00:00Z')).toBe('2027-01-01T04:30:00.000Z') // 11:30 pm IST, year end
  })
})

describe('"Call-backs waiting (2)" on the tickets list', () => {
  const now = Date.parse('2026-12-18T06:00:00Z')
  it('none: no count; some: how many; red when one is overdue (by the backend or since)', () => {
    expect(callbackCount([], false, now)).toBeNull()
    const soon = { overdue: false, dueAt: '2026-12-19T04:30:00Z' }
    expect(callbackCount([soon, soon], false, now)).toEqual({ text: '(2)', overdue: false })
    expect(callbackCount([soon, { overdue: true, dueAt: '2026-12-18T04:30:00Z' }], false, now)).toEqual({ text: '(2)', overdue: true })
    expect(callbackCount([soon, { overdue: false, dueAt: '2026-12-18T05:00:00Z' }], false, now)?.overdue).toBe(true)
  })
  it('a full first page with more to load: "(200+)"', () => {
    expect(callbackCount(Array.from({ length: 200 }, () => ({ overdue: false, dueAt: '2026-12-19T04:30:00Z' })), true, now)?.text).toBe('(200+)')
  })
})

describe('the count from GET …/counts (callbacksWaiting, callbacksOverdue: backend PR #152)', () => {
  it('missing: undefined (use the list); none: no count; some: red when one is overdue', () => {
    expect(callbackCountFromCounts(undefined)).toBeUndefined()
    expect(callbackCountFromCounts({})).toBeUndefined()
    expect(callbackCountFromCounts({ callbacksWaiting: 0, callbacksOverdue: 0 })).toBeNull()
    expect(callbackCountFromCounts({ callbacksWaiting: 3, callbacksOverdue: 0 })).toEqual({ text: '(3)', overdue: false })
    expect(callbackCountFromCounts({ callbacksWaiting: 3, callbacksOverdue: 1 })).toEqual({ text: '(3)', overdue: true })
    expect(callbackCountFromCounts({ callbacksWaiting: 250 })).toEqual({ text: '(250)', overdue: false })
  })
})
