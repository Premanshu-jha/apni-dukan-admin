import { useEffect } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'
import { useCardChecks, useReportedCards, useTicketCounts } from '../api/admin'
import { useKiranaWaiting } from '../api/kirana'
import { AppHeader } from '../components/AppHeader'
import { LineIcon } from '../components/LineIcon'
import { InTabShell } from '../components/tabShell'
import { PushMessages } from '../features/notifications/PushMessages'
import { useChecksWaiting } from '../features/checks/SalonChecks'
import { badgeText, kiranaScreensFor, waitingTotal } from '../features/kirana/menu'
import { kiranaOn } from '../lib/config'
import { handlesTickets, isSuperAdmin, tabsFor } from '../lib/roles'
import { useAdmin } from './guards'

/** The page's own title (index.html). */
const TITLE = 'Clozest Admin'

/** How often the bar itself asks what waits on More: the salon checks' count, and the lists that have no count of their own. */
const BAR_COUNTS_MS = 60_000
const BAR_LISTS_MS = 5 * 60_000

/**
 * The signed-in app: the top bar on the tab screens, the screen, and the bottom bar with the active tab underlined (Team
 * and Test mode only for the super admin; a support person has Tickets and More). Tickets shows how many of mine wait
 * on us (plus Unassigned for super admins).
 */
export function Shell() {
  const me = useAdmin()
  const { pathname } = useLocation()
  const tabs = tabsFor(me.adminRole, me.designation)
  // The top bar only on a tab's own page; inner screens (a business, a ticket) keep Page's bar with Back
  const onTab = tabs.some((t) => t.to === pathname)
  const counts = useTicketCounts(handlesTickets(me.adminRole, me.designation))
  const waiting = (counts.data?.mineOpen ?? 0) + (counts.data?.unassigned ?? 0)
  // The same number on the browser's tab, for whoever has another one in front: "(2) Clozest Admin"
  useEffect(() => {
    document.title = waiting > 0 ? `(${waiting > 99 ? '99+' : waiting}) ${TITLE}` : TITLE
    return () => {
      document.title = TITLE
    }
  }, [waiting])
  // Kirana work waiting (open orders, UPI IDs, ...): on More, where the Kirana screens are
  const kiranaScreens = kiranaScreensFor(kiranaOn, me.adminRole, me.designation)
  const kirana = useKiranaWaiting(kiranaScreens.length > 0)
  const kiranaWaiting = waitingTotal(kiranaScreens, kirana.data)
  // Salon checks and salon cards waiting: on More too. The bar is on every screen, so it asks seldom; the start page, More
  // and the lists read the same numbers more often, and a notification at once
  const checksMine = handlesTickets(me.adminRole, me.designation)
  const checks = useChecksWaiting(checksMine, isSuperAdmin(me.adminRole), BAR_COUNTS_MS, BAR_LISTS_MS).total ?? 0
  const cards = (useReportedCards(checksMine, 1, BAR_LISTS_MS).data?.total ?? 0) + (useCardChecks(checksMine, BAR_LISTS_MS).data?.checks.length ?? 0)
  const more = kiranaWaiting + checks + cards
  return (
    // --tabbar-h: the bottom bar's height (56px tabs, the phone's safe area), so a screen's pinned footer (Page's
    // footer) sits above the bar instead of under it; --footer-pb: that footer's bottom padding (the bar already keeps
    // clear of the safe area)
    <div className="mx-auto flex min-h-dvh max-w-lg flex-col [--tabbar-h:calc(3.5rem_+_env(safe-area-inset-bottom))] [--footer-pb:0.75rem] short:[--footer-pb:0.5rem] md:max-w-2xl">
      <PushMessages />
      {onTab && <AppHeader />}
      <div className="flex flex-1 flex-col">
        <InTabShell value={onTab}>
          <Outlet />
        </InTabShell>
      </div>
      <nav
        aria-label="Main"
        className="sticky bottom-0 z-20 grid bg-surface pb-[env(safe-area-inset-bottom)] shadow-bar-up"
        style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
      >
        {tabs.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            end={t.to === '/'}
            className={({ isActive }) =>
              `flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs ${isActive ? 'font-semibold text-link' : 'text-muted'}`
            }
          >
            {({ isActive }) => (
              <>
                <span className="relative">
                  <LineIcon name={t.icon} />
                  {t.to === '/tickets' && waiting > 0 && (
                    <span aria-hidden className="absolute -right-3 -top-1 min-w-4 rounded-full bg-bad px-1 text-center text-[10px] font-bold leading-4 text-bg">
                      {waiting > 99 ? '99+' : waiting}
                    </span>
                  )}
                  {t.to === '/more' && more > 0 && (
                    <span aria-hidden className="absolute -right-3 -top-1 min-w-4 rounded-full bg-bad px-1 text-center text-[10px] font-bold leading-4 text-bg">
                      {badgeText(more)}
                    </span>
                  )}
                </span>
                <span className="flex flex-col items-center gap-0.5">
                  {t.label}
                  <span aria-hidden className={`h-[3px] w-full rounded-full ${isActive ? 'bg-link' : 'bg-transparent'}`} />
                </span>
                {t.to === '/tickets' && waiting > 0 && <span className="sr-only">, {waiting} to look at (yours open and unassigned)</span>}
                {t.to === '/more' && checks > 0 && <span className="sr-only">, {checks} salon {checks === 1 ? 'check' : 'checks'} waiting</span>}
                {t.to === '/more' && cards > 0 && <span className="sr-only">, {cards} salon {cards === 1 ? 'card' : 'cards'} waiting</span>}
                {t.to === '/more' && kiranaWaiting > 0 && <span className="sr-only">, {kiranaWaiting} kirana things waiting</span>}
              </>
            )}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}

/** Sign-in and full-screen steps: no bottom bar. */
export function Bare() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-lg flex-col">
      <Outlet />
    </div>
  )
}
