import { Link, useLocation } from 'react-router'
import { TELL_ME_NEAR_MAX, useTellMeAll } from '../../api/admin'
import { explain } from '../../api/errors'
import type { AdminShop } from '../../api/types'
import { CopyButton } from '../../components/CopyButton'
import { Button, Card } from '../../components/ui'
import { distanceLabel } from '../../lib/links'
import { NEAR_METRES, nearby, newsText, TELL_ME_STATUS } from '../tickets/tellMe'

/**
 * "Asked near here" on a live salon's page (super admins, who see every request): who asked "Tell me when one opens" within
 * 5 km, nearest first, so that the news reaches the right people after Approve (Deepak's S8 and S11). Nobody: one line.
 */
export function AskedNearHere({ shop }: { shop: Pick<AdminShop, 'name' | 'area' | 'latitude' | 'longitude'> }) {
  const q = useTellMeAll()
  const location = useLocation()
  // A server without the list: nothing
  if (!q.data && q.isError && 'status' in q.error && q.error.status === 404) return null
  const near = q.data ? nearby(q.data.requests, shop) : []
  const news = newsText(shop.name, shop.area)
  return (
    <section aria-labelledby="asked-near" className="flex flex-col gap-2">
      <h2 id="asked-near" className="font-semibold">
        Asked near here{near.length > 0 ? ` (${near.length})` : ''}
      </h2>
      <Card className="flex flex-col gap-3 text-sm [overflow-wrap:anywhere]">
        {q.isPending ? (
          <p className="text-muted">Looking who asked for a salon near here…</p>
        ) : !q.data ? (
          <>
            <p className="text-muted">Couldn&apos;t read who asked: {explain(q.error)}</p>
            <Button variant="secondary" busy={q.isFetching} onClick={() => void q.refetch()}>
              Try again
            </Button>
          </>
        ) : near.length === 0 ? (
          <p className="text-muted">Nobody within {NEAR_METRES / 1000} km is waiting for a salon.</p>
        ) : (
          <>
            <p>
              They asked us to tell them when a salon opens near them. First find this salon in the customer app and go as far as Confirm: it may be hidden,
              paused or without a free time. Then write to each one, always with <strong>Send &amp; resolve</strong>, or they are told twice.
            </p>
            <p>"{news}"</p>
            <CopyButton text={news} label="Copy the text" />
            <ul aria-label="Asked near here, nearest first" className="flex flex-col gap-2">
              {near.map(({ request: r, metres }) => (
                <li key={r.id}>
                  <Link
                    to={`/tickets/${encodeURIComponent(r.id)}`}
                    state={{ back: location.pathname }}
                    className="flex min-h-12 items-center justify-between gap-3 rounded-xl border border-line bg-raised px-4 py-2"
                  >
                    <span className="min-w-0">
                      <span className="block font-semibold">
                        {distanceLabel(metres)} · {r.requester}
                      </span>
                      <span className="block text-muted">
                        {r.number} · {TELL_ME_STATUS[r.status].label}
                      </span>
                    </span>
                    <span aria-hidden>›</span>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
        {q.data?.more && <p className="text-muted">Only the oldest {TELL_ME_NEAR_MAX} requests were looked at: the newer ones are on the page Tell me when one opens.</p>}
      </Card>
    </section>
  )
}
