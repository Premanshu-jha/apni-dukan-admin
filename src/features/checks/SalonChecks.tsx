import { Navigate, useLocation, useNavigate, useParams } from 'react-router'
import { useCheckCounts, usePriceNotes } from '../../api/admin'
import { useAdmin } from '../../app/guards'
import { Tabs } from '../../components/Tabs'
import { Page } from '../../components/ui'
import { isSuperAdmin } from '../../lib/roles'
import { FindSalon } from './FindSalon'
import { Numbers } from './Numbers'
import { Photos } from './Photos'
import { PriceGroups } from './PriceGroups'
import { Prices } from './Prices'
import { Women } from './Women'
import { Words } from './Words'

type Which = 'photos' | 'words' | 'women' | 'numbers' | 'prices' | 'groups'

/** What waits in "Salon checks", price group notes included for super admins; undefined until read. */
export function useChecksWaiting(mine: boolean, superAdmin: boolean, countsEvery?: number, notesEvery?: number) {
  const counts = useCheckCounts(mine, countsEvery)
  const notes = usePriceNotes(1, mine && superAdmin, notesEvery)
  const c = counts.data
  const total = c ? c.photos + c.words + c.womenStaff + c.numbers + c.prices + (notes.data?.total ?? 0) : undefined
  return { counts, notes: notes.data?.total, total }
}

/**
 * /salon-checks/:tab (support people and super admins; price groups: super admins only): what waits for a person about
 * salons' pages, prices and photos.
 */
export function SalonChecks() {
  const { tab = 'photos' } = useParams()
  const navigate = useNavigate()
  // From the start page, Back goes there again
  const from = useLocation().state as { back?: unknown } | null
  const superAdmin = isSuperAdmin(useAdmin().adminRole)
  const { counts, notes } = useChecksWaiting(true, superAdmin)
  const c = counts.data
  const count = (n: number | undefined) => (n ? ` (${n})` : '')
  const tabs: Array<{ value: Which; label: string }> = [
    { value: 'photos', label: `Photos${count(c?.photos)}` },
    { value: 'words', label: `Words${count(c?.words)}` },
    { value: 'women', label: `Women staff${count(c?.womenStaff)}` },
    { value: 'numbers', label: `Numbers${count(c?.numbers)}` },
    { value: 'prices', label: `Paid more${count(c?.prices)}` },
    ...(superAdmin ? [{ value: 'groups' as const, label: `Price group${count(notes)}` }] : []),
  ]
  if (!tabs.some((t) => t.value === tab)) return <Navigate to="/salon-checks" replace />
  return (
    <Page title="Salon checks" back={from?.back === '/' ? '/' : '/more'}>
      <FindSalon />
      <Tabs label="Which list" columns={3} value={tab as Which} onChange={(v) => navigate(`/salon-checks/${v}`, { replace: true, state: from })} options={tabs} />
      {tab === 'photos' && <Photos />}
      {tab === 'words' && <Words />}
      {tab === 'women' && <Women />}
      {tab === 'numbers' && <Numbers />}
      {tab === 'prices' && <Prices />}
      {tab === 'groups' && <PriceGroups />}
    </Page>
  )
}
