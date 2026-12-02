/** The Cloudflare Turnstile site key (public). Empty = no robot check (a local backend without a secret). */
export const TURNSTILE_SITE_KEY = (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined) || ''

/**
 * Kirana is switched on (VITE_KIRANA_ENABLED=true): Businesses opens on the Kirana tab and the kirana screens (catalogue
 * reviews, FSSAI, orders, payouts) show in More. Off by default on main, like the partner and customer apps.
 */
export const kiranaOn = (import.meta.env.VITE_KIRANA_ENABLED as string | undefined) === 'true'

/** The tab Businesses opens on: Salon while kirana is switched off (Kirana would show only zeros). */
export function firstTab(kirana: boolean): 'KIRANA' | 'SALON' {
  return kirana ? 'KIRANA' : 'SALON'
}
