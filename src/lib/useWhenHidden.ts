import { useEffect, useRef } from 'react'

/** Calls `drop` when the page goes out of sight (another tab or app, the phone locked, the page left). */
export function useWhenHidden(drop: () => void) {
  const latest = useRef(drop)
  useEffect(() => {
    latest.current = drop
  })
  useEffect(() => {
    const changed = () => {
      if (document.visibilityState === 'hidden') latest.current()
    }
    const left = () => latest.current()
    document.addEventListener('visibilitychange', changed)
    window.addEventListener('pagehide', left)
    return () => {
      document.removeEventListener('visibilitychange', changed)
      window.removeEventListener('pagehide', left)
    }
  }, [])
}
