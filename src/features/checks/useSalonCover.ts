import { useSalonShopPhotos, useSalonWorkPhotos } from '../../api/admin'
import { missing } from './common'

/**
 * Whether every photo on a salon's admin page waits for a tap: while somebody's report on one of its photos is open (also
 * one told by email, phone or chat), one may show a child, or one is locked. Until we know, no photo loads.
 */
export function useSalonCover(shopId: string, enabled = true): boolean | 'checking' | 'unknown' {
  const photos = useSalonWorkPhotos(shopId, enabled)
  const shop = useSalonShopPhotos(shopId, enabled)
  if (!enabled) return false
  if (shop.data?.some((p) => p.locked)) return true
  if (photos.data) return photos.data.photos.some((p) => p.reports.length > 0 || p.state === 'HIDDEN' || p.check === 'CHILD_SEEN' || p.removedByOwner === true || p.locked === true)
  if (photos.isPending) return 'checking'
  return missing(photos.error) ? false : 'unknown' // an older backend has no reports
}
