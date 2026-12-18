import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { UNDO_MS, useUndoable } from './undoable'

describe('useUndoable: Called them / No answer wait 5 s with Undo (Ananya)', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('sent once after UNDO_MS; a second tap meanwhile does nothing', () => {
    const run = vi.fn()
    const other = vi.fn()
    const { result } = renderHook(() => useUndoable())
    act(() => void result.current.start('called:a', run))
    expect(result.current.waiting).toBe('called:a')
    // The double tap (on this row or the next): refused while one waits
    let again = true
    act(() => void (again = result.current.start('called:b', other)))
    expect(again).toBe(false)
    act(() => void vi.advanceTimersByTime(UNDO_MS - 1))
    expect(run).not.toHaveBeenCalled()
    act(() => void vi.advanceTimersByTime(1))
    expect(run).toHaveBeenCalledTimes(1)
    expect(other).not.toHaveBeenCalled()
    expect(result.current.waiting).toBeNull()
  })

  it('Undo: nothing is sent; then another can start', () => {
    const run = vi.fn()
    const { result } = renderHook(() => useUndoable())
    act(() => void result.current.start('no-answer:a', run))
    let undone = false
    act(() => void (undone = result.current.undo()))
    expect(undone).toBe(true)
    expect(result.current.waiting).toBeNull()
    act(() => void vi.advanceTimersByTime(UNDO_MS * 2))
    expect(run).not.toHaveBeenCalled()
    expect(result.current.undo()).toBe(false)
    const next = vi.fn()
    act(() => void result.current.start('called:b', next))
    act(() => void vi.advanceTimersByTime(UNDO_MS))
    expect(next).toHaveBeenCalledTimes(1)
  })

  it('leaving the screen sends the waiting one at once, never drops it', () => {
    const run = vi.fn()
    const { result, unmount } = renderHook(() => useUndoable())
    act(() => void result.current.start('called:a', run))
    unmount()
    expect(run).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(UNDO_MS)
    expect(run).toHaveBeenCalledTimes(1)
  })
})
