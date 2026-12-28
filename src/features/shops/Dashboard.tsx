import { Link, useSearchParams } from 'react-router'
import { NotificationsLine } from '../notifications/Notifications'
import { useDashboard, useLicenceAiUsage, useLicencesToFollowUp } from '../../api/admin'
import { dueCountText, useDue } from '../../api/leads'
import { explain, messageOf } from '../../api/errors'
import type { ShopType } from '../../api/types'
import { Tabs } from '../../components/Tabs'
import { useAdmin } from '../../app/guards'
import { WhatIsDue } from '../day/WhatIsDue'
import { UnreachedBookings } from '../unreached/Unreached'
import { Banner, ErrorState, Loading, Page } from '../../components/ui'
import { isSuperAdmin } from '../../lib/roles'
import { GROUP_LABELS, GROUPS, isShopType, licenceAiProblem, licenceAiText, NO_ALERT_RECIPIENTS, SHOP_TYPES, TYPE_LABELS } from '../../lib/labels'
import { firstTab, kiranaOn } from '../../lib/config'
import { useKiranaWaiting } from '../../api/kirana'
import { kiranaScreensFor, waitingOn } from '../kirana/menu'

/** How many licences to follow up the backend lists at most (ShopAdminService.licencesToFollowUp). */
const LICENCES_LISTED = 100

/**
 * The six counts for kirana or salon; each opens its list. The tab is kept in the address (?type=SALON). A field
 * agent's counts are only the businesses assigned to them.
 */
export function Dashboard() {
  const superAdmin = isSuperAdmin(useAdmin().adminRole)
  const [params, setParams] = useSearchParams()
  const raw = params.get('type')
  // Salon first: it is live; kirana opens on its tab only once kirana is switched on (VITE_KIRANA_ENABLED)
  const type: ShopType = isShopType(raw) ? raw : firstTab(kiranaOn)
  const board = useDashboard()
  // Only businesses that still need a licence are followed up (salons don't, round 2026-12): shown on their own tab, while
  // there are any
  const licences = useLicencesToFollowUp(superAdmin)
  const toFollowUp = (licences.data ?? []).filter((s) => s.type === type)
  // Super admins, on both tabs: a stop is said wherever they land
  const ai = useLicenceAiUsage(superAdmin)
  const aiProblem = ai.data ? licenceAiProblem(ai.data) : null

  return (
    <Page title="Businesses">
      <UnreachedBookings />
      {!superAdmin && <p className="text-sm text-muted">Only the businesses assigned to you (by the pincodes you cover).</p>}
      <NotificationsLine />
      {superAdmin && <WhatIsDue />}
      <LeadsDue />
      <KiranaWaitingNote />
      <Tabs
        label="Business type"
        value={type}
        options={SHOP_TYPES.map((t) => ({ value: t, label: TYPE_LABELS[t] }))}
        onChange={(t) => setParams({ type: t }, { replace: true })}
      />
      {board.isPending ? (
        <Loading />
      ) : board.isError && !board.data ? (
        <ErrorState message={explain(board.error)} onRetry={() => void board.refetch()} />
      ) : (
        <>
          {board.isError && <Banner tone="warn">Couldn't refresh the counts: {explain(board.error)}</Banner>}
          <ul className="flex flex-col gap-2" aria-label={`${TYPE_LABELS[type]} businesses by group`}>
            {GROUPS.map((g) => {
              const count = board.data[type]?.[g] ?? 0
              return (
                <li key={g}>
                  <Link
                    to={`/shops?type=${type}&group=${g}`}
                    aria-label={`${GROUP_LABELS[g]}: ${count}`}
                    className="flex min-h-16 items-center justify-between rounded-2xl border border-line bg-surface px-4 hover:bg-raised"
                  >
                    <span className="font-medium">{GROUP_LABELS[g]}</span>
                    <span className={`text-2xl font-bold ${count > 0 && (g === 'FIRST_VISIT' || g === 'RECHECK') ? 'text-link' : 'text-ink'}`}>
                      {count}
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
          {superAdmin && ((type === 'SALON' && (ai.isError || (ai.data?.reads ?? 0) > 0)) || aiProblem || ai.data?.alertRecipients === 0) && (
            <section aria-labelledby="licence-ai" className="flex flex-col gap-2">
              <h2 id="licence-ai" className="font-semibold">
                Licence checks (AI)
              </h2>
              {aiProblem && (
                <Banner tone="bad">
                  {aiProblem.text}
                  {aiProblem.link && (
                    <>
                      {' '}
                      <a href={aiProblem.link.href} target="_blank" rel="noreferrer" className="font-semibold underline">
                        {aiProblem.link.label}
                      </a>
                    </>
                  )}
                </Banner>
              )}
              {ai.data && ai.data.alertRecipients === 0 && <Banner tone="warn">{NO_ALERT_RECIPIENTS}</Banner>}
              {type === 'SALON' &&
                (ai.isError && !ai.data ? (
                  <ErrorState message={`Couldn't read what the licence checks cost: ${explain(ai.error)}`} onRetry={() => void ai.refetch()} />
                ) : ai.data ? (
                  <>
                    {ai.isError && <Banner tone="warn">Couldn't refresh this: {explain(ai.error)}</Banner>}
                    <p className="text-sm">{licenceAiText(ai.data)}</p>
                    <p className="text-sm text-muted">
                      Counted by Clozest from each check; the Claude Console's Billing page has the official balance. Super admins get an email at 80% and 100%, and when the checks stop.
                    </p>
                  </>
                ) : null)}
            </section>
          )}
          {superAdmin && type === 'KIRANA' && licences.isError && !licences.data && (
            <section aria-labelledby="licences" className="flex flex-col gap-2">
              <h2 id="licences" className="font-semibold">
                Trade licences to follow up
              </h2>
              <ErrorState message={messageOf(licences.error)} onRetry={() => void licences.refetch()} />
            </section>
          )}
          {superAdmin && licences.data && toFollowUp.length > 0 && (
            <section aria-labelledby="licences" className="flex flex-col gap-2">
              <h2 id="licences" className="font-semibold">
                Trade licences to follow up: {licences.data.length >= LICENCES_LISTED ? `${LICENCES_LISTED}+` : toFollowUp.length}
              </h2>
              {licences.data.length >= LICENCES_LISTED && (
                <p className="text-sm text-muted">
                  The {LICENCES_LISTED} waiting longest are shown. More appear here as these are dealt with.
                </p>
              )}
              <ul className="flex flex-col gap-2">
                {toFollowUp.map((s) => (
                  <li key={s.id}>
                    <Link to={`/shops/${s.id}`} className="flex flex-col rounded-2xl border border-line bg-surface p-3 hover:bg-raised">
                      <span className="font-medium [overflow-wrap:anywhere]">
                        #{s.shopCode} {s.name}
                      </span>
                      <span className="text-sm text-muted">
                        {s.area}, {s.city}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </Page>
  )
}

/** Leads follow-ups due today or earlier (the signed-in person's), one tap away; and the way to find new salons. */
function LeadsDue() {
  const due = useDue(false)
  const n = due.data?.pages.flat().length ?? 0
  const count = dueCountText(n, due.hasNextPage)
  return (
    <Link
      to={n ? '/leads?view=due' : '/leads'}
      className="flex min-h-14 items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-4 hover:bg-raised"
    >
      <span className="min-w-0">
        <span className="font-semibold">{n ? `Leads: ${count} follow-up${n === 1 ? '' : 's'} due` : 'Leads: find salons on the map'}</span>
        <span className="block text-sm text-muted">{n ? 'Salons to call back today or earlier' : 'Search an area for salons and parlours to sign up'}</span>
      </span>
      <span aria-hidden>›</span>
    </Link>
  )
}

/**
 * Kirana work waiting for this person, on the screen they open first: paid orders stuck for 2 hours and UPI IDs to
 * check come first (customers and shop payouts wait on them); each is one tap to its screen. Nothing while none wait.
 */
function KiranaWaitingNote() {
  const me = useAdmin()
  const screens = kiranaScreensFor(kiranaOn, me.adminRole, me.designation)
  const waiting = useKiranaWaiting(screens.length > 0)
  const items = screens
    .map((s) => ({ s, n: waitingOn(s.to, waiting.data) ?? 0 }))
    .filter((x) => x.n > 0)
  if (items.length === 0) return null
  return (
    <Banner tone="warn">
      <span className="font-semibold">Kirana waiting: </span>
      {items.map((x, i) => (
        <span key={x.s.to}>
          {i > 0 && ' · '}
          <Link to={x.s.to} className="font-semibold text-link underline">
            {x.n} {x.s.label.toLowerCase()}
          </Link>
        </span>
      ))}
    </Banner>
  )
}
