import { howLong } from './time'

const HOUR = 3_600_000

/**
 * Our team's one working day for what a salon or a customer waits for ("We'll look within one working day"): counted as the
 * backend counts it for a reported photo, 24 hours from when it came. Used only where the backend sends the start and no
 * due time of its own.
 */
export const OUR_DAY_MS = 24 * HOUR
export const withinADay = (since: string): string => new Date(Date.parse(since) + OUR_DAY_MS).toISOString()

/** "Overdue by 2 h", "Under an hour left", "19 h left", "3 days left". */
export function dueWords(by: number, now: number): { late: boolean; text: string } {
  const left = by - now
  if (left <= 0) {
    const ago = howLong(new Date(by).toISOString(), now)
    return { late: true, text: ago === 'just now' ? 'Due now' : `Overdue by ${ago}` }
  }
  const hours = Math.floor(left / HOUR)
  return { late: false, text: hours >= 48 ? `${Math.floor(hours / 24)} days left` : hours >= 1 ? `${hours} h left` : 'Under an hour left' }
}
