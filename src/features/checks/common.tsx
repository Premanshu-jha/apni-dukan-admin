import { useQueryClient, type UseInfiniteQueryResult, type UseQueryResult } from '@tanstack/react-query'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { keys } from '../../api/admin'
import { explain, isApiError } from '../../api/errors'
import type { Decided } from '../../api/types'
import { useAdmin } from '../../app/guards'
import { Banner, Button, ErrorState, Loading, Pill } from '../../components/ui'
import { dueWords } from '../../lib/due'
import { isSuperAdmin } from '../../lib/roles'
import { dateTimeIst } from '../../lib/time'
import { useNow } from '../../lib/useNow'
import { Answer } from '../cards/TeamCardItem'
import { failureText, OVER_TEXT } from './ActSheet'
import { DECIDED_ABOUT, DECISION_WORDS, reasonText, shopPhotoText, toldText } from './words'

/** An older backend has no such call. */
export const missing = (e: unknown) => isApiError(e) && e.status === 404
export const readError = (e: unknown) => (isApiError(e, 'SALON_NOT_FOUND') ? 'No such salon.' : missing(e) ? 'The backend needs its update before this page works.' : isApiError(e, 'SUPPORT_ONLY') ? failureText(e) : explain(e))

/** Loading, error (with Try again), and "this may be out of date" over what was read before. */
type Read<T> = Pick<UseQueryResult<T>, 'isPending' | 'data' | 'error' | 'isError' | 'refetch'> & { isFetchNextPageError?: boolean }

export function Loaded<T>({ query, children }: { query: Read<T>; children: (data: T) => ReactNode }) {
  if (query.isPending) return <Loading />
  if (query.data === undefined) return <ErrorState message={readError(query.error)} onRetry={() => void query.refetch()} />
  return (
    <>
      {/* A next page that failed is said by its own button, below the list */}
      {query.isError && !query.isFetchNextPageError && <Banner tone="warn">Couldn't refresh: {readError(query.error)} This may be out of date.</Banner>}
      {children(query.data)}
    </>
  )
}

/** "19 h left", or "Overdue by 1 day" in red; it moves on while the page stays open. */
export function DueBy({ by }: { by: string }) {
  const now = useNow()
  const w = dueWords(Date.parse(by), now)
  return <Pill tone={w.late ? 'bad' : 'warn'}>{w.text}</Pill>
}

function goToItem(id: string) {
  const item = document.getElementById(`item-${id}`)
  item?.focus({ preventScroll: true })
  item?.scrollIntoView?.({ block: 'start' })
}

/** From the start page to one item of a list (#item-…): shown and focused once the list is there. */
export function useGoTo(ready: boolean) {
  const { hash, key } = useLocation()
  const been = useRef<string | null>(null)
  useEffect(() => {
    if (!ready || !hash.startsWith('#item-') || been.current === key) return
    been.current = key
    goToItem(decodeURIComponent(hash.slice('#item-'.length)))
  }, [ready, hash, key])
}

export type Notice = { tone: 'good' | 'warn'; text: string; item?: string } | null

/**
 * What happened to a decision just now, and reading everything of "Salon checks" again: after a success for the counts,
 * after "someone else decided" for the list itself.
 */
export function useOutcome(close: () => void) {
  const qc = useQueryClient()
  const [notice, setNotice] = useState<Notice>(null)
  const reread = () => void qc.invalidateQueries({ queryKey: keys.salonChecks })
  return {
    bar: notice && (
      <Answer of={notice}>
        <Banner tone={notice.tone}>
          {notice.text}
          {notice.item && (
            <button type="button" className="mt-1 block min-h-11 font-semibold text-link underline" onClick={() => goToItem(notice.item!)}>
              Decide now
            </button>
          )}
        </Banner>
      </Answer>
    ),
    /** `item`: it still waits for a decision, further down; one tap goes there. */
    done: (text: string, item?: string) => {
      close()
      setNotice({ tone: 'good', text, item })
      reread()
    },
    over: () => {
      close()
      setNotice({ tone: 'warn', text: OVER_TEXT })
      reread()
    },
  }
}

/** The salon's name: a super admin opens its page; support, who can't open businesses, its page's checks. */
export function SalonLink({ shopId, name, code }: { shopId: string; name: string; code?: number }) {
  const superAdmin = isSuperAdmin(useAdmin().adminRole)
  return (
    <p className="min-w-0 [overflow-wrap:anywhere]">
      <Link to={superAdmin ? `/shops/${encodeURIComponent(shopId)}` : `/salon-checks/salon/${encodeURIComponent(shopId)}`} className="text-base font-semibold text-link underline">
        {name}
      </Link>
      {code !== undefined && <span className="text-sm text-muted"> · Code {code}</span>}
    </p>
  )
}

/** "Show more" under a list that came full; a page that failed says why, and the same button asks again. */
export function More({ query }: { query: Pick<UseInfiniteQueryResult, 'hasNextPage' | 'isFetchingNextPage' | 'isFetchNextPageError' | 'fetchNextPage' | 'error'> }) {
  if (!query.hasNextPage) return null
  return (
    <>
      {query.isFetchNextPageError && <Banner tone="bad">{readError(query.error)}</Banner>}
      <Button variant="secondary" busy={query.isFetchingNextPage} onClick={() => void query.fetchNextPage({ cancelRefetch: false })}>
        Show more
      </Button>
    </>
  )
}

/** The backend sends the price group's history 50 at most, without pages. */
export const AT_MOST = 50

/** Says so under a list that came full. `which` follows the order the backend sends that list in. */
export function Capped({ shown, which, after }: { shown: number; which: string; after: string }) {
  if (shown < AT_MOST) return null
  return (
    <p className="text-sm text-muted">
      Showing the {which}. {after}
    </p>
  )
}

/** Our note, or the code the backend keeps in its place, in words. */
function noteText(d: Decided, note: string): string {
  if (d.about === 'SHOP_PHOTO') return shopPhotoText(note)
  if (d.about !== 'PHOTO') return note
  return d.decision === 'OFF' ? reasonText(note) : d.decision === 'TOLD' ? toldText(note) : note
}

export function Decisions({ items, about = true }: { items: Decided[]; about?: boolean }) {
  if (items.length === 0) return null
  return (
    <ul className="flex flex-col gap-1 text-sm text-muted">
      {items.map((d, i) => (
        <li key={`${d.at}-${i}`} className="[overflow-wrap:anywhere]">
          {about && `${DECIDED_ABOUT[d.about] ?? d.about}: `}
          {DECISION_WORDS[d.decision] ?? d.decision} · {d.byName ?? 'somebody who left'} · {dateTimeIst(d.at)}
          {d.note ? ` · ${noteText(d, d.note)}` : ''}
        </li>
      ))}
    </ul>
  )
}
