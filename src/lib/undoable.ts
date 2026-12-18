import { useEffect, useRef, useState } from 'react'

/** How long an action waits, with Undo, before it is sent. */
export const UNDO_MS = 5000

/**
 * An action sent only after UNDO_MS, with Undo meanwhile: for a one-tap action the backend can't take back (Called
 * them, No answer). One at a time. Leaving the screen sends a waiting one at once (it was meant), never drops it.
 */
export function useUndoable(delay: number = UNDO_MS) {
  const [waiting, setWaiting] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const action = useRef<(() => void) | null>(null)

  function fire() {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const run = action.current
    action.current = null
    setWaiting(null)
    run?.()
  }

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
      timer.current = null
      const run = action.current
      action.current = null
      run?.()
    },
    [],
  )

  return {
    /** The key of the action waiting, or null. */
    waiting,
    /** Waits `delay`, then runs `run`; false (nothing done) while another waits. */
    start(key: string, run: () => void): boolean {
      if (action.current) return false
      action.current = run
      setWaiting(key)
      timer.current = setTimeout(fire, delay)
      return true
    },
    /** Drops the action waiting: nothing is sent. */
    undo(): boolean {
      if (!action.current) return false
      if (timer.current) clearTimeout(timer.current)
      timer.current = null
      action.current = null
      setWaiting(null)
      return true
    },
  }
}
