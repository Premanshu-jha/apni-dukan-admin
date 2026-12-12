import type { AdminRole, Designation, User } from '../api/types'
import type { LineIconName } from '../components/LineIcon'

/** Only people on the Clozest team get past the sign-in. */
export function isTeam(role: AdminRole | null | undefined): boolean {
  return role === 'ADMIN' || role === 'SUPER_ADMIN'
}

export function isSuperAdmin(role: AdminRole | null | undefined): boolean {
  return role === 'SUPER_ADMIN'
}

/** The role the sign-in token's user carries (an older saved session has none: not on the team). */
export function roleOf(user: User | null | undefined): AdminRole {
  return user?.adminRole ?? 'NONE'
}

export interface Tab {
  to: string
  label: string
  icon: LineIconName
}

/** A support person: an ADMIN whose designation is SUPPORT (only tickets, no businesses). */
export function isSupport(role: AdminRole | null | undefined, designation: Designation | null | undefined): boolean {
  return role === 'ADMIN' && designation === 'SUPPORT'
}

/** Who may work on tickets: support people and super admins. */
export function handlesTickets(role: AdminRole | null | undefined, designation: Designation | null | undefined): boolean {
  return isSuperAdmin(role) || isSupport(role, designation)
}

/**
 * The bottom bar. A field agent sees only the businesses assigned to them, and Leads; a support person only their
 * tickets; Tickets (everyone's), Strikes and Team are for super admins, whose Leads is under More (five tabs fit a
 * phone); Test mode is under More.
 */
export function tabsFor(role: AdminRole, designation?: Designation | null): Tab[] {
  if (isSupport(role, designation)) {
    return [
      { to: '/tickets', label: 'Tickets', icon: 'tickets' },
      { to: '/more', label: 'More', icon: 'more' },
    ]
  }
  return [
    { to: '/', label: 'Businesses', icon: 'businesses' },
    ...(isSuperAdmin(role)
      ? ([
          { to: '/tickets', label: 'Tickets', icon: 'tickets' },
          { to: '/support', label: 'Strikes', icon: 'strikes' },
          { to: '/team', label: 'Team', icon: 'team' },
        ] satisfies Tab[])
      : ([{ to: '/leads', label: 'Leads', icon: 'leads' }] satisfies Tab[])),
    { to: '/more', label: 'More', icon: 'more' },
  ]
}
