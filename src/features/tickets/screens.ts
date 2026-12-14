import type { TicketSource } from '../../api/types'

/**
 * "Opened from": the app screen a message was written from (`about`, a key such as "bookings/sb12" or "salon/day"),
 * in plain English for support. Unknown keys show as they are. An item's own short code (a booking's) is shown in
 * capitals; ":id" means the screen of one item whose code wasn't sent.
 */
const SCREENS: Record<string, string> = {
  home: 'Home',
  bookings: 'My bookings',
  'bookings/:id': 'A booking',
  places: 'Saved places',
  'places/:id': 'A saved place',
  profile: 'Profile',
  'profile/phone': 'Change phone',
  'profile/email': 'Change email',
  'profile/delete': 'Delete account',
  notifications: 'Messages',
  'verify-email': 'Verify email',
  salons: 'Salons near them',
  'salons/:id': 'A salon page',
  more: 'You (More)',
  subscription: 'Subscription',
  register: 'Registering the salon',
  'salon/day': "Today's board",
  'salon/walk-in': 'Walk-in',
  'salon/services': 'Services and prices',
  'salon/team': 'Barbers and helpers',
  'salon/offers': 'Offers',
  'salon/hours': 'Opening hours',
  'salon/licence': 'Licences',
  share: 'Share the salon',
}

const APPS: Partial<Record<TicketSource, string>> = { CUSTOMER: 'Customer app', PARTNER: 'Partner app' }

/** "Customer app → Booking SB12"; the raw key when it isn't one we know. */
export function screenName(source: TicketSource, key: string): string {
  const app = APPS[source]
  const booking = /^bookings?\/([a-z0-9]{4,12})$/.exec(key)
  const name = booking && /[a-z]/.test(booking[1]) && booking[1] !== 'id' ? `Booking ${booking[1].toUpperCase()}` : SCREENS[key]
  if (!name) return key
  return app ? `${app} → ${name}` : name
}
