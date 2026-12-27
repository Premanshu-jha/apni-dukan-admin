import type { PhotoBack, PhotoReason, ReviewReason, ShopLevel, ShopPhoto } from '../../api/types'
import { fixReasonsFor, PHOTO_REASONS } from '../../lib/labels'

/** The photos marked to go back, with what is wrong with each (none chosen yet: an empty list). */
export type Marks = Record<string, PhotoReason[]>

/** At most this many reasons a photo (the backend's limit). */
export const PHOTO_REASONS_MAX = 3

/** Inside photos: 1 to 3 (backend PhotoKind); a salon from before the limit keeps more. */
export const INSIDE_MIN = 1
export const INSIDE_MAX = 3

/** "Front photo", "Inside 1, shown first", "Inside 2". */
export function photoLabel(photos: ShopPhoto[], photo: ShopPhoto): string {
  if (photo.kind === 'OWNER') return 'Owner photo'
  if (photo.kind === 'FRONT') return 'Front photo'
  const n = photos.filter((p) => p.kind === 'INSIDE').indexOf(photo) + 1
  return n === 1 ? 'Inside 1, shown first' : `Inside ${n}`
}

/** Marks a photo to go back (what is wrong with it is chosen next), or takes the mark off. */
export function toggleMark(marks: Marks, photo: ShopPhoto): Marks {
  if (marks[photo.id]) return Object.fromEntries(Object.entries(marks).filter(([id]) => id !== photo.id))
  return { ...marks, [photo.id]: [] }
}

/** A reason on or off, in the list's order; a fourth isn't taken. */
export function toggleReason(marks: Marks, photo: ShopPhoto, reason: PhotoReason): Marks {
  const had = marks[photo.id] ?? []
  if (!had.includes(reason) && had.length >= PHOTO_REASONS_MAX) return marks
  const next = had.includes(reason) ? had.filter((r) => r !== reason) : [...had, reason]
  return { ...marks, [photo.id]: PHOTO_REASONS[photo.kind].filter((r) => next.includes(r)) }
}

/** The marks on photos still there (the owner may have taken one again meanwhile), in the page's order. */
export function marked(photos: ShopPhoto[], marks: Marks): PhotoBack[] {
  return photos.filter((p) => marks[p.id]).map((p) => ({ photoId: p.id, reasons: marks[p.id] }))
}

/** Why Approve is off, in words; null when nothing stands in the way. */
export function approveBlocked(photos: ShopPhoto[], marks: Marks, level: ShopLevel | null, superAdmin = true): string | null {
  const back = marked(photos, marks).length
  if (back > 0) return `${back === 1 ? '1 photo goes' : `${back} photos go`} back, so Approve is off.`
  const waiting = photos.filter((p) => p.state === 'SENT_BACK').length
  if (waiting > 0) return `The owner hasn't taken ${waiting === 1 ? '1 photo' : `${waiting} photos`} again yet, so Approve is off.`
  if (level?.requested && isBrandLevel(level.requested) && !level.brand) {
    const fix = superAdmin ? 'link the brand below, or refuse it' : 'a super admin links the brand, or send it back to have the brand name removed'
    return `The owner says this salon is part of a brand: ${fix}. Then approve.`
  }
  return null
}

export function isBrandLevel(level: ShopLevel['now']): boolean {
  return level === 'CITY_BRAND' || level === 'BIG_BRAND'
}

/** The owner's photo waits to be approved: whoever approves compares it with the person on our call or video. */
export function ownerToCheck(photos: ShopPhoto[]): boolean {
  return photos.some((p) => p.kind === 'OWNER' && p.state !== 'OK')
}

/**
 * The other reasons, beside the photos' own: without the photo ones, except for a kind of photo that isn't there at all
 * (there is nothing to mark). Photos and video first on a live re-check, as before.
 */
export function otherReasons(photos: ShopPhoto[]): ReviewReason[] {
  const missing: Partial<Record<ReviewReason, boolean>> = {
    SHOP_FRONT_PHOTO: !photos.some((p) => p.kind === 'FRONT'),
    BOARD_NOT_VISIBLE: false,
    INSIDE_PHOTOS: photos.filter((p) => p.kind === 'INSIDE').length < INSIDE_MIN,
  }
  return fixReasonsFor('SALON').filter((r) => missing[r] ?? true)
}

/** The shop as read after a lost answer already has exactly these photos sent back with these reasons. */
export function sentBackAlready(photos: ShopPhoto[], asked: PhotoBack[]): boolean {
  return asked.every((a) => {
    const now = photos.find((p) => p.id === a.photoId)
    return now?.state === 'SENT_BACK' && now.reasons.length === a.reasons.length && a.reasons.every((r) => now.reasons.includes(r))
  })
}
