import type { TellMeRequest } from '../../api/types'

export const TELL_ME_STATUS: Record<TellMeRequest['status'], { label: string; tone: 'warn' | 'brand' | 'good' }> = {
  OPEN: { label: 'Wants our answer', tone: 'warn' },
  WAITING: { label: 'No salon yet', tone: 'brand' },
  RESOLVED: { label: 'Told, or ended by itself', tone: 'good' },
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

/** What the ticket carries that came from the button (`about`, the customer app). */
export const TELL_ME_ABOUT = 'salons/tell-me'

/** "Near": the distance at which the customer app itself says a salon is far. */
export const NEAR_METRES = 5000

/** Straight-line metres between two points. */
export function metresBetween(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const rad = Math.PI / 180
  const h =
    Math.sin(((b.latitude - a.latitude) * rad) / 2) ** 2 +
    Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(((b.longitude - a.longitude) * rad) / 2) ** 2
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h))
}

/** The requests not told yet within 5 km of a salon, nearest first. One without a place can't be placed: it isn't here. */
export function nearby(requests: TellMeRequest[], salon: { latitude: number; longitude: number }): Array<{ request: TellMeRequest; metres: number }> {
  return requests
    .flatMap((request) => {
      const place = request.status === 'RESOLVED' ? null : placeOf(request.words)
      if (!place) return []
      const metres = metresBetween(salon, { latitude: Number(place.lat), longitude: Number(place.lng) })
      return metres <= NEAR_METRES ? [{ request, metres }] : []
    })
    .sort((a, b) => a.metres - b.metres)
}

/** Our first answer while no salon is near them, always the same (Deepak's text). */
export const FIRST_ANSWER = "Thank you, we've noted your area. There is no salon near you on Clozest yet. We'll write to you here when one opens."

/** Our news to them (Deepak's text). */
export function newsText(salon: string, area: string): string {
  return `Good news: ${salon} in ${area} is now on Clozest. Search its name in the app to see its times and book.`
}

/** Asked on, and what became of it. RESOLVED: told, or ended by itself, which the server doesn't tell apart. */
export function sinceText(r: Pick<TellMeRequest, 'status' | 'answeredAt' | 'resolvedAt'>, when: (t: string) => string): string {
  if (r.status === 'RESOLVED') return r.resolvedAt ? `ended ${when(r.resolvedAt)}` : ''
  if (r.answeredAt) return `answered ${when(r.answeredAt)}`
  return r.status === 'WAITING' ? 'nothing to answer yet' : ''
}
