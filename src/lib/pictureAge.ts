import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'

/**
 * A picture's link works 10 to 15 minutes and the browser keeps no copy, so a page older than 10 minutes is read again before a
 * picture opens. A page's age is how long ago its link first came to us: a newer read brings a newer link.
 */
export const OLD_AFTER_MS = 10 * 60_000
export const NOT_READ = "Couldn't read the page again, so the picture wasn't opened. Check your internet and tap again."

const firstSeen = new Map<string, number>()

export function sawLink(url: string) {
  if (!firstSeen.has(url)) firstSeen.set(url, Date.now())
}

export function isOldLink(url: string): boolean {
  return Date.now() - (firstSeen.get(url) ?? Date.now()) > OLD_AFTER_MS
}

export function useReadAgain() {
  const qc = useQueryClient()
  const busy = useRef(false)
  const [reading, setReading] = useState(false)
  const [failed, setFailed] = useState(false)
  /** Reads what is on screen again. False: it couldn't be read (said by `failed`), or is being read already. */
  async function readAgain(): Promise<boolean> {
    if (busy.current) return false
    busy.current = true
    setReading(true)
    setFailed(false)
    try {
      await qc.refetchQueries({ type: 'active' })
      // A part that was read before and can't be now; one that never could (an older server lacks it) holds nothing up
      const notRead = qc.getQueryCache().findAll({ type: 'active' }).some((q) => q.state.status === 'error' && q.state.data !== undefined)
      setFailed(notRead)
      // The newer links are on screen before anything opens
      await new Promise((done) => setTimeout(done, 0))
      return !notRead
    } finally {
      busy.current = false
      setReading(false)
    }
  }
  return { readAgain, reading, failed }
}
