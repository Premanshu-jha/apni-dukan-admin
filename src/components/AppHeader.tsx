import { Link, NavLink } from 'react-router'
import { useAdmin } from '../app/guards'
import { tabsFor } from '../lib/roles'
import { Logo } from './Logo'

/**
 * The top bar of the tab screens (the bottom bar's own pages): the logo with ADMIN under it (tapping it opens the first
 * tab), and on the right the person's initial (to More). Inner screens keep Page's own bar with Back.
 */
export function AppHeader() {
  const me = useAdmin()
  // The first character as people see it (Array.from keeps an emoji or a surrogate pair whole)
  const initial = Array.from(me.name?.trim() ?? '')[0]?.toLocaleUpperCase()
  const first = tabsFor(me.adminRole, me.designation)[0].to
  return (
    <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-2 bg-surface px-3 shadow-bar min-[390px]:h-15 min-[390px]:px-4">
      <Link to={first} className="flex min-h-11 min-w-0 flex-col items-start justify-center">
        <Logo name="Clozest Admin" className="h-7 min-[390px]:h-8" />
        <span aria-hidden="true" className="mt-0.5 max-w-full truncate font-display text-[10px] leading-none font-medium tracking-wide text-muted uppercase min-[390px]:text-[11px]">
          Admin
        </span>
      </Link>
      {/* A shortcut to the same place as the More tab, which screen readers already have: hidden from them, out of the
          tab order; ringed while that screen is open */}
      <NavLink to="/more" aria-hidden="true" tabIndex={-1} className="group flex h-11 w-11 shrink-0 items-center justify-center rounded-full">
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand font-semibold text-brand-ink group-aria-[current=page]:ring-2 group-aria-[current=page]:ring-link group-aria-[current=page]:ring-offset-2 group-aria-[current=page]:ring-offset-surface">
          {initial || '◉'}
        </span>
      </NavLink>
    </header>
  )
}
