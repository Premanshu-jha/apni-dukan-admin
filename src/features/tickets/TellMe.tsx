import { Link, useLocation, useSearchParams } from 'react-router'
import { useTellMe } from '../../api/admin'
import { explain, isNetwork } from '../../api/errors'
import type { TellMeRequest } from '../../api/types'
import { useAdmin } from '../../app/guards'
import { CopyButton } from '../../components/CopyButton'
import { Banner, Button, Card, Chip, EmptyState, ErrorState, Loading, Page, Pill } from '../../components/ui'
import { isSuperAdmin } from '../../lib/roles'
import { dateTimeIst, howLong } from '../../lib/time'
import { useNow } from '../../lib/useNow'
import { FIRST_ANSWER, mapUrl, placeOf, sinceText, TELL_ME_STATUS } from './tellMe'

/**
 * /tickets/tell-me: the people with no salon near them who asked to hear from us, oldest first, 50 a page (contract 7).
 * A row opens its chat (the ticket), where our team answers. A support person sees their own; a super admin all.
 */
export function TellMe() {
  const superAdmin = isSuperAdmin(useAdmin().adminRole)
  const [params, setParams] = useSearchParams()
  const view = params.get('view') === 'ALL' ? 'ALL' : 'OPEN'
  const list = useTellMe(view)
  const now = useNow(60_000)
  // Once each, should one move between two reads of the pages
  const rows = [...new Map((list.data?.pages.flatMap((p) => p.requests) ?? []).map((r) => [r.id, r])).values()]
  const open = list.data?.pages[0]?.open

  return (
    <Page title="Tell me when one opens" back="/tickets">
      <div className="flex flex-col gap-2 text-sm text-muted">
        <p>
          People with no salon near them who asked to hear from us, oldest first. Answer only those that say "Wants our answer": twice a week is enough. "No
          salon yet" needs nothing until one opens.
        </p>
        <div className="flex flex-col items-start gap-2 rounded-xl border border-line bg-surface p-3 text-ink">
          <p>First answer, with Send reply: "{FIRST_ANSWER}"</p>
          <CopyButton text={FIRST_ANSWER} label="Copy the first answer" />
        </div>
        <p>
          <strong className="text-ink">The news about a salon: always Send &amp; resolve.</strong> Resolve only when you have told them. Look at the map before:
          the place is erased once they are told.{superAdmin ? ' A live salon\'s page lists who asked within 5 km ("Asked near here").' : ''}
        </p>
        <p>Same name and same place twice? Write on one, and close the other without a reply.</p>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Which requests">
        <Chip selected={view === 'OPEN'} onClick={() => setParams({}, { replace: true })}>
          Not told yet{open ? ` (${open})` : ''}
        </Chip>
        <Chip selected={view === 'ALL'} onClick={() => setParams({ view: 'ALL' }, { replace: true })}>
          All
        </Chip>
      </div>
      {list.isPending ? (
        <Loading />
      ) : list.isError && !list.data ? (
        <ErrorState message={explain(list.error)} onRetry={() => void list.refetch()} />
      ) : (
        <>
          {list.isError && !list.isFetchNextPageError && (
            <Banner tone="warn">{isNetwork(list.error) ? "You're offline: this list may be out of date." : explain(list.error)}</Banner>
          )}
          {rows.length === 0 ? (
            <EmptyState
              title={view === 'OPEN' ? 'Nobody is waiting to be told' : 'No requests yet'}
              body={`A customer's "Tell me when one opens" shows here${superAdmin ? '' : ' when it is yours'}.`}
            />
          ) : (
            <ul aria-label="Requests, oldest first" className="flex flex-col gap-2">
              {rows.map((r) => (
                <li key={r.id}>
                  <Request r={r} now={now} showAssignee={superAdmin} />
                </li>
              ))}
            </ul>
          )}
          {list.hasNextPage && (
            <Button variant="secondary" busy={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
              Show more requests
            </Button>
          )}
          {list.isFetchNextPageError && (
            <p role="alert" className="text-sm text-bad">
              Couldn&apos;t load more requests: {explain(list.error)} Tap Show more requests to try again.
            </p>
          )}
        </>
      )}
    </Page>
  )
}

function Request({ r, now, showAssignee }: { r: TellMeRequest; now: number; showAssignee: boolean }) {
  const location = useLocation()
  const place = placeOf(r.words)
  const status = TELL_ME_STATUS[r.status]
  const ago = howLong(r.askedAt, now)
  const since = sinceText(r, dateTimeIst)
  return (
    <Card className="flex flex-col gap-1 text-sm">
      <p className="flex flex-wrap items-center gap-2">
        <span className="font-semibold tabular-nums">{r.number}</span>
        <Pill tone={status.tone}>{status.label}</Pill>
      </p>
      <p className="font-semibold [overflow-wrap:anywhere]">{r.requester}</p>
      {r.words ? (
        r.words === '-' ? (
          <p className="text-muted">What they wrote is erased.</p>
        ) : (
          <p className="whitespace-pre-line [overflow-wrap:anywhere]">{r.words}</p>
        )
      ) : (
        <p className="text-muted">Their account was deleted: their words and place are gone.</p>
      )}
      {place && (
        <a href={mapUrl(place)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center self-start text-link underline">
          See the place on the map
        </a>
      )}
      <p className="text-muted">
        Asked {dateTimeIst(r.askedAt)} ({ago === 'just now' ? ago : `${ago} ago`})
        {since && ` · ${since}`}
        {showAssignee && ` · ${r.assigneeName ?? 'Unassigned'}`}
      </p>
      <Link
        to={`/tickets/${encodeURIComponent(r.id)}`}
        state={{ back: location.pathname + location.search }}
        aria-label={`Open the chat ${r.number}`}
        className="mt-1 inline-flex min-h-12 items-center justify-center rounded-xl border border-line bg-raised px-5 font-semibold"
      >
        Open the chat
      </Link>
    </Card>
  )
}
