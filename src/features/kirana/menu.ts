import type { AdminRole, Designation, KiranaWaiting } from '../../api/types'
import { isSuperAdmin, isSupport, isTeam } from '../../lib/roles'

export interface KiranaScreen {
  to: string
  label: string
  /** One line under the label on the Kirana page. */
  about: string
  icon: string
  /** Only super admins may (the backend answers 403 to anyone else). */
  superAdminOnly: boolean
}

/** Every kirana admin screen, in the order the Kirana page lists them. */
export const KIRANA_SCREENS: KiranaScreen[] = [
  { to: '/kirana/orders', label: 'Open orders', about: 'Paid orders still open 2 hours after they were placed', icon: '⏱', superAdminOnly: false },
  { to: '/kirana/upi', label: 'UPI IDs to check', about: 'Shops that changed their UPI ID after approval', icon: '✓', superAdminOnly: false },
  { to: '/kirana/fssai', label: 'FSSAI certificates', about: 'Certificates the AI couldn’t decide, and those refused', icon: '▣', superAdminOnly: true },
  { to: '/kirana/reviews', label: 'Catalogue reviews', about: 'Barcodes shops disagree on', icon: '⚖', superAdminOnly: true },
  { to: '/kirana/catalogue', label: 'Catalogue', about: 'Find and correct the shared catalogue', icon: '▤', superAdminOnly: true },
  { to: '/kirana/import', label: 'Import a product master', about: 'A distributor’s CSV of barcodes', icon: '⇪', superAdminOnly: true },
  { to: '/kirana/gs1', label: 'GS1 lookups', about: 'Barcodes GS1 doesn’t know, pictures refused', icon: '⌕', superAdminOnly: true },
  { to: '/kirana/scans', label: 'Scan numbers', about: 'Scans per day over every shop', icon: '▥', superAdminOnly: true },
  { to: '/kirana/refunds', label: 'Failed refunds', about: 'Refunds Razorpay refused: settle by hand', icon: '↺', superAdminOnly: true },
  { to: '/kirana/payouts', label: 'Payouts', about: 'Payouts to shops by status; send a failed one again', icon: '₹', superAdminOnly: true },
]

/**
 * The kirana screens this person may open: none while kirana is switched off (VITE_KIRANA_ENABLED) or for a support
 * person (the backend's onTeam() is false for them); a field agent only the field team's (open orders, UPI IDs);
 * a super admin every one. More shows its "Kirana" entry only when this isn't empty, and the routes let in only these.
 */
export function kiranaScreensFor(kirana: boolean, role: AdminRole, designation: Designation | null | undefined): KiranaScreen[] {
  // An ADMIN whose designation is null isn't on the field team for the backend (TeamRole.NONE): nothing to open. An older
  // backend sends none at all (undefined): a field agent, as before
  if (!kirana || !isTeam(role) || isSupport(role, designation) || (!isSuperAdmin(role) && designation === null)) return []
  return isSuperAdmin(role) ? KIRANA_SCREENS : KIRANA_SCREENS.filter((s) => !s.superAdminOnly)
}

/** Whether this person may open this address: the Kirana page (any screen allowed) or one of their screens. */
export function mayOpenKirana(path: string, kirana: boolean, role: AdminRole, designation: Designation | null | undefined): boolean {
  const screens = kiranaScreensFor(kirana, role, designation)
  if (path.replace(/\/$/, '') === '/kirana') return screens.length > 0
  return screens.some((s) => s.to === path.replace(/\/$/, ''))
}

/** Only a super admin cancels a paid order (OnlineService.cancelOrder); the field team only sees and calls. */
export function canCancelOrders(role: AdminRole): boolean {
  return isSuperAdmin(role)
}

/** How many wait on this screen (the badge on its row), or null for a screen with no count. */
export function waitingOn(to: string, w: KiranaWaiting | undefined): number | null {
  if (!w) return null
  switch (to) {
    case '/kirana/orders':
      return w.openOrders
    case '/kirana/upi':
      return w.upiChecks
    case '/kirana/fssai':
      return w.fssaiToCheck
    case '/kirana/refunds':
      return w.failedRefunds
    case '/kirana/payouts':
      return w.failedPayouts
    default:
      return null
  }
}

/** Everything waiting on this person's kirana screens (the badge on More and on the Kirana entry). */
export function waitingTotal(screens: KiranaScreen[], w: KiranaWaiting | undefined): number {
  return screens.reduce((n, s) => n + (waitingOn(s.to, w) ?? 0), 0)
}

/** "99+" past 99, as the Tickets badge. */
export function badgeText(n: number): string {
  return n > 99 ? '99+' : String(n)
}
