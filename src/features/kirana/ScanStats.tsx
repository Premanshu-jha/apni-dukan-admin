import { useSearchParams } from 'react-router'
import { useScanStats } from '../../api/kirana'
import { Chip, Page } from '../../components/ui'
import { dateOnly } from '../../lib/time'
import { ListState } from './common'
import { SCAN_DAYS } from './labels'

const DAY_LABELS: Record<(typeof SCAN_DAYS)[number], string> = { 1: 'Today', 7: '7 days', 30: '30 days', 90: '90 days' }

/** "12.5%" for a share from 0 to 1. */
export function percent(share: number): string {
  return `${(Math.round(share * 1000) / 10).toLocaleString('en-IN')}%`
}

/**
 * /kirana/scans?days= (super admins): scanning per day over every shop, newest first, as a table: how many scans no
 * product had, and how the unknown ones were linked (one tap, picked from a few, a new product).
 */
export function ScanStats() {
  const [params, setParams] = useSearchParams()
  const asked = Number(params.get('days'))
  const days = (SCAN_DAYS as readonly number[]).includes(asked) ? asked : 30
  const stats = useScanStats(days)
  const rows = stats.data ?? []

  return (
    <Page title="Scan numbers" back="/kirana">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Days">
        {SCAN_DAYS.map((d) => (
          <Chip key={d} selected={days === d} onClick={() => setParams({ days: String(d) }, { replace: true })}>
            {DAY_LABELS[d]}
          </Chip>
        ))}
      </div>
      <p className="text-sm text-muted">
        Unknown: scans no product had. Then how the shop linked them: one tap (a clear match), picked from a few, or added as a new product.
      </p>
      <ListState query={stats} empty="No scans in these days" count={rows.length}>
        <div className={`overflow-x-auto rounded-2xl border border-line bg-surface ${stats.isPlaceholderData ? 'opacity-50' : ''}`}>
          <table className="w-full min-w-[36rem] text-sm">
            <caption className="sr-only">Scans per day</caption>
            <thead>
              <tr className="text-left text-muted">
                <th scope="col" className="px-3 py-2 font-medium">Day</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Shops</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Scans</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Unknown</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">One tap</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Picked</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">New product</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.day} className="border-t border-line">
                  <th scope="row" className="px-3 py-2 text-left font-normal whitespace-nowrap">{dateOnly(r.day)}</th>
                  <td className="px-3 py-2 text-right tabular-nums">{r.shops.toLocaleString('en-IN')}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.scans.toLocaleString('en-IN')}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {r.unknown.toLocaleString('en-IN')} ({percent(r.unknownRate)})
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.sure.toLocaleString('en-IN')}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.picked.toLocaleString('en-IN')}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.created.toLocaleString('en-IN')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ListState>
    </Page>
  )
}
