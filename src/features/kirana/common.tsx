import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { explain, isNetwork } from '../../api/errors'
import { Banner, Button, EmptyState, ErrorState, Loading } from '../../components/ui'

/** ₹1,23,456.50 (Indian grouping; paise shown when there are any). */
export function rupees(paise: number): string {
  const whole = paise % 100 === 0
  return `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`
}

/** The parts of a TanStack query a kirana list needs (a plain or an infinite one). */
interface ListQuery {
  isPending: boolean
  isError: boolean
  error: unknown
  data: unknown
  isRefetchError: boolean
  refetch: () => unknown
}

/**
 * A list's states, the same everywhere: loading; the full error (only when nothing was read yet) with Try again; empty;
 * else the rows, with a warning above them when reading again failed (the rows shown are kept, and it says so).
 */
export function ListState({
  query,
  empty,
  emptyBody,
  count,
  children,
}: {
  query: ListQuery
  empty: string
  emptyBody?: string
  count: number
  children: ReactNode
}) {
  if (query.isPending) return <Loading />
  if (query.isError && !query.data) return <ErrorState message={explain(query.error)} onRetry={() => void query.refetch()} />
  return (
    <>
      {query.isRefetchError && <StaleNote error={query.error} onRetry={() => void query.refetch()} />}
      {count === 0 ? <EmptyState title={empty} body={emptyBody} /> : children}
    </>
  )
}

/** Reading the list again failed: what is shown stays, and the person is told it may be out of date. */
export function StaleNote({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <Banner tone="warn">
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span>
          {isNetwork(error) ? "You're offline." : `Couldn't refresh the list: ${explain(error)}`} What is shown below was read before and may be
          out of date.
        </span>
        <Button variant="secondary" className="text-sm" onClick={onRetry}>
          Try again
        </Button>
      </span>
    </Banner>
  )
}

/** A list the backend gives at most `max` of, with no paging: says so when it is full, never cuts silently. */
export function CapNote({ shown, max, what }: { shown: number; max: number; what: string }) {
  if (shown < max) return null
  return (
    <p className="text-sm text-warn">
      Showing the first {max} {what}: there may be more. Deal with these and the rest come up here.
    </p>
  )
}

/** "Show more" for a paged list; a failed page keeps the rows shown and says so under the button. */
export function ShowMore({
  query,
  label,
}: {
  query: { hasNextPage: boolean; isFetchingNextPage: boolean; isFetchNextPageError: boolean; error: unknown; fetchNextPage: () => unknown }
  label: string
}) {
  return (
    <>
      {query.hasNextPage && (
        <Button variant="secondary" busy={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
          {label}
        </Button>
      )}
      {query.isFetchNextPageError && (
        <p role="alert" className="text-sm text-bad [overflow-wrap:anywhere]">
          Couldn&apos;t load more: {explain(query.error)} The rows above are kept. Tap {label} to try again.
        </p>
      )}
    </>
  )
}

/** A business's name as a link to its page (the field team's shop page). */
export function ShopLink({ id, name }: { id: string; name: string | null }) {
  return (
    <Link to={`/shops/${id}`} className="min-w-0 font-semibold text-link underline [overflow-wrap:anywhere]">
      {name || 'This shop'}
    </Link>
  )
}
