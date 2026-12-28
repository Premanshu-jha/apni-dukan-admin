import { describe, expect, it } from 'vitest'
import { CUSTOMER_SCREENS, PARTNER_SCREENS, screenName } from './screens'

/**
 * Every route of the two apps, as their routers have them (customer src/app/App.tsx; partner src/app/App.tsx and
 * src/app/kiranaRoutes.tsx, 2026-12-14). A new screen there is added here and in screens.ts.
 */
const CUSTOMER_ROUTES = [
  '/signin', '/signin/code', '/signin/recover', '/welcome/agree', '/welcome/name', '/language', '/about', '/contact',
  '/terms', '/privacy', '/welcome/email', '/', '/bookings', '/profile', '/verify-email', '/profile/delete',
  '/salons/:id', '/profile/phone', '/help/requests', '/help/requests/:id', '/salons/:id/book', '/salons/:id/confirm',
  '/places/new', '/places/:id', '/help', '/bookings/:id', '/bookings/:id/move', '/notifications', '/profile/email',
  '/places', '*',
  // Not a route: the key of a "Tell me when one opens" message (customer src/features/chat/tellMe.ts)
  '/salons/tell-me',
]
const PARTNER_ROUTES = [
  '/signin', '/signin/code', '/signin/recover', '/welcome/agree', '/welcome/email', '/welcome/name', '/language',
  '/about', '/contact', '/terms', '/privacy', '/refunds', '/delivery', '/help', '/start', '/handover', '/invites',
  '/profile/delete', '/help/requests', '/help/requests/:id', '/register/ready', '/register', '/register/photos',
  '/register/services', '/register/hours', '/register/review', '/', '/shops/me', '/shop/close', '/shop/handover',
  '/setup/address', '/more', '/salon/day', '/salon/bookings', '/setup', '/notifications', '/profile/email',
  '/profile/phone', '/setup/details', '/setup/photos', '/salon/walk-in', '/salon/time-off', '/salon/info',
  '/subscription', '/salon/share', '/setup/services', '/setup/staff', '/setup/staff/:id', '/setup/rules',
  '/setup/hours', '/salon/ratings', '/salon/offers', '/setup/document', '/team', '/salon/closures',
  '/salon/offers/new', '*',
  // kiranaRoutes.tsx
  '/register/kind', '/register/licences', '/register/upi', '/kirana/counter', '/kirana/bills', '/kirana/products',
  '/kirana/khata', '/kirana/bills/:id', '/kirana/day', '/kirana/products/new', '/kirana/products/:id',
  '/kirana/khata/:id', '/kirana/setup', '/kirana/setup/list', '/kirana/setup/lines', '/kirana/setup/skipped',
  '/kirana/setup/count', '/kirana/setup/photos', '/kirana/team', '/kirana/upi', '/kirana/licences',
]

/** The key an app sends for a route (screenKey): none for the first screen, the help pages or "not found". */
function keyOf(route: string): string | null {
  const key = route.replace(/^\/+/, '')
  if (!key || key === '*' || key === 'help' || key.startsWith('help/')) return null
  return key
}

describe('"Opened from" names', () => {
  it.each([
    ['CUSTOMER', CUSTOMER_ROUTES, CUSTOMER_SCREENS],
    ['PARTNER', PARTNER_ROUTES, PARTNER_SCREENS],
  ] as const)('every %s route has a name, and every name is a route', (_, routes, screens) => {
    const keys = routes.map(keyOf).filter((k): k is string => k !== null)
    expect(keys.filter((k) => !screens[k])).toEqual([])
    expect(Object.keys(screens).filter((k) => !keys.includes(k))).toEqual([])
  })

  it('names the app and the item', () => {
    expect(screenName('CUSTOMER', 'bookings')).toBe('Customer app → My bookings')
    expect(screenName('CUSTOMER', 'bookings/sb7k3q9x')).toBe('Customer app → Booking SB7K3Q9X')
    expect(screenName('CUSTOMER', 'bookings/:id/move')).toBe('Customer app → Moving a booking')
    expect(screenName('PARTNER', 'salon/time-off')).toBe('Partner app → Time off')
    expect(screenName('PARTNER', 'kirana/bills/b12x')).toBe('Partner app → Kirana: a bill (B12X)')
    expect(screenName('PARTNER', 'setup/staff/:id')).toBe('Partner app → Setup: a staff member or helper')
  })

  it('shows a key it does not know as it is', () => {
    expect(screenName('CUSTOMER', 'salon/day')).toBe('salon/day')   // a partner screen, not the customer app's
    expect(screenName('PARTNER', 'something/new')).toBe('something/new')
  })
})
