import type { TicketSource } from '../../api/types'

/**
 * "Opened from": the app screen a message was written from (`about`: the screen's path as a key, such as
 * "salon/day" or "bookings/sb12"), in plain English for support. Built from the apps' own routes (customer
 * src/app/App.tsx; partner src/app/App.tsx and src/app/kiranaRoutes.tsx): screens.test.ts lists them and fails when
 * one has no name. The apps never send their first screen or the help pages. ":id" is one item whose code wasn't
 * sent; an item's own short code (a booking's) is shown in capitals. Unknown keys show as they are.
 */
const SHARED: Record<string, string> = {
  signin: 'Sign in',
  'signin/code': 'Sign-in code',
  'signin/recover': 'Recovering the account',
  'welcome/agree': 'Agreeing to the privacy policy',
  'welcome/email': 'Sign-up: email',
  'welcome/name': 'Sign-up: name',
  language: 'Language',
  about: 'About Clozest',
  contact: 'Contact',
  terms: 'Terms',
  privacy: 'Privacy policy',
  notifications: 'Notifications',
  'profile/email': 'Change email',
  'profile/phone': 'Change phone',
  'profile/delete': 'Delete account',
}

export const CUSTOMER_SCREENS: Record<string, string> = {
  ...SHARED,
  bookings: 'My bookings',
  'bookings/:id': 'A booking',
  'bookings/:id/move': 'Moving a booking',
  profile: 'Profile',
  'verify-email': 'Verify email',
  'salons/:id': 'A salon page',
  // Not a screen: what "Tell me when one opens" carries, so that our team can list them
  'salons/tell-me': 'Tell me when one opens',
  'salons/:id/book': 'Booking a salon',
  'salons/:id/confirm': 'Confirming a booking',
  places: 'Saved places',
  'places/new': 'New saved place',
  'places/:id': 'A saved place',
}

export const PARTNER_SCREENS: Record<string, string> = {
  ...SHARED,
  refunds: 'Refund policy',
  delivery: 'Delivery policy',
  start: 'Getting started',
  handover: 'Taking over a shop',
  invites: 'Invitations',
  register: 'Registering the shop',
  'register/kind': 'Registration: what they run',
  'register/ready': 'Registration: ready',
  'register/photos': 'Registration: photos',
  'register/services': 'Registration: services',
  'register/hours': 'Registration: hours',
  'register/review': 'Registration: review',
  'register/licences': 'Registration: licences',
  'register/upi': 'Registration: UPI',
  'shops/me': 'My shop',
  'shop/close': 'Closing the shop',
  'shop/handover': 'Handing over the shop',
  more: 'More',
  subscription: 'Subscription',
  team: 'Team',
  setup: 'Setup',
  'setup/address': 'Setup: address',
  'setup/details': 'Setup: details',
  'setup/photos': 'Setup: photos',
  'setup/services': 'Setup: services and prices',
  'setup/staff': 'Setup: staff and helpers',
  'setup/staff/:id': 'Setup: a staff member or helper',
  'setup/rules': 'Setup: booking rules',
  'setup/hours': 'Setup: opening hours',
  'setup/document': 'Setup: registration certificate',
  'salon/day': "Today's board",
  'salon/bookings': 'Bookings',
  'salon/walk-in': 'Walk-in',
  'salon/time-off': 'Time off',
  'salon/closures': 'Closures',
  'salon/info': 'Salon info',
  'salon/share': 'Share the salon',
  'salon/ratings': 'Ratings',
  'salon/offers': 'Offers',
  'salon/offers/new': 'New offer',
  'kirana/counter': 'Kirana: counter',
  'kirana/day': 'Kirana: the day',
  'kirana/bills': 'Kirana: bills',
  'kirana/bills/:id': 'Kirana: a bill',
  'kirana/products': 'Kirana: products',
  'kirana/products/new': 'Kirana: new product',
  'kirana/products/:id': 'Kirana: a product',
  'kirana/khata': 'Kirana: khata',
  'kirana/khata/:id': "Kirana: a customer's khata",
  'kirana/team': 'Kirana: team',
  'kirana/upi': 'Kirana: UPI',
  'kirana/licences': 'Kirana: licences',
  'kirana/setup': 'Kirana setup',
  'kirana/setup/list': 'Kirana setup: the list',
  'kirana/setup/lines': 'Kirana setup: checking lines',
  'kirana/setup/skipped': 'Kirana setup: skipped lines',
  'kirana/setup/count': 'Kirana setup: counting stock',
  'kirana/setup/photos': 'Kirana setup: photos',
}

const APPS: Partial<Record<TicketSource, { name: string; screens: Record<string, string> }>> = {
  CUSTOMER: { name: 'Customer app', screens: CUSTOMER_SCREENS },
  PARTNER: { name: 'Partner app', screens: PARTNER_SCREENS },
}

/** An item's short code in a key (letters and digits, 4 to 12, with both): the apps keep it, ids become ":id". */
const CODE = /^(?=.*[a-z])(?=.*\d)[a-z0-9]{4,12}$/

/** "Customer app → Booking SB12"; the raw key when it isn't one we know. */
export function screenName(source: TicketSource, key: string): string {
  const app = APPS[source]
  const screens = app?.screens ?? { ...CUSTOMER_SCREENS, ...PARTNER_SCREENS }
  const booking = /^bookings\/([a-z0-9]{4,12})(\/move)?$/.exec(key)
  let name: string | undefined
  if (booking && CODE.test(booking[1])) {
    name = `${booking[2] ? 'Moving booking' : 'Booking'} ${booking[1].toUpperCase()}`
  } else {
    name = screens[key]
    if (!name) {
      // One item's screen with its code ("kirana/bills/b12x"): the screen's name with the code
      const parts = key.split('/')
      const at = parts.findIndex((p) => CODE.test(p))
      const general = at >= 0 ? screens[parts.map((p, i) => (i === at ? ':id' : p)).join('/')] : undefined
      if (general) name = `${general} (${parts[at].toUpperCase()})`
    }
  }
  if (!name) return key
  return app ? `${app.name} → ${name}` : name
}
