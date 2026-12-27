import type { TellMeRequest } from '../../api/types'

export const TELL_ME_STATUS: Record<TellMeRequest['status'], { label: string; tone: 'warn' | 'brand' | 'good' }> = {
  OPEN: { label: 'Wants our answer', tone: 'warn' },
  WAITING: { label: 'Answered, no salon yet', tone: 'brand' },
  RESOLVED: { label: 'Told', tone: 'good' },
}

/**
 * The place in what she wrote ("Location: 28.627, 77.372": the customer app writes it under her words, in her
 * language), the newest one when she asked from several. Null when there is none to read.
 */
export function placeOf(words: string | null): { lat: string; lng: string } | null {
  const found = [...(words ?? '').matchAll(/(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/g)].pop()
  if (!found || Math.abs(Number(found[1])) > 90 || Math.abs(Number(found[2])) > 180) return null
  return { lat: found[1], lng: found[2] }
}

export function mapUrl(place: { lat: string; lng: string }): string {
  return `https://www.google.com/maps/search/?api=1&query=${place.lat},${place.lng}`
}
