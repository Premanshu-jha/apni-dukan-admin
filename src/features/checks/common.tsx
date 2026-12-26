import { useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { keys } from '../../api/admin'
import { explain, isApiError } from '../../api/errors'
import type { Decided } from '../../api/types'
import { useAdmin } from '../../app/guards'
import { Banner, ErrorState, Loading } from '../../components/ui'
import { isSuperAdmin } from '../../lib/roles'
import { dateTimeIst } from '../../lib/time'
import { Answer } from '../cards/TeamCardItem'
import { failureText, OVER_TEXT } from './ActSheet'
import { DECIDED_ABOUT, DECISION_WORDS, reasonText } from './words'

/** An older backend has no such call. */
export const missing = (e: unknown) => isApiError(e) && e.status === 404
export const readError = (e: unknown) => (missing(e) ? 'The backend needs its update before this page works.' : isApiError(e, 'SUPPORT_ONLY') ? failureText(e) : explain(e))

/** Loading, error (with Try again), and "this may be out of date" over what was read before. */
export function Loaded<T>({ query, children }: { query: UseQueryResult<T>; children: (data: T) => ReactNode }) {
  if (query.isPending) return <Loading />
  if (query.data === undefined) return <ErrorState message={readError(query.error)} onRetry={() => void query.refetch()} />
  return (
    <>
      {query.isError && <Banner tone="warn">Couldn't refresh: {readError(query.error)} This may be out of date.</Banner>}
      {children(query.data)}
    </>
  )
}

export type Notice = { tone: 'good' | 'warn'; text: string } | null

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
        <Banner tone={notice.tone}>{notice.text}</Banner>
      </Answer>
    ),
    done: (text: string) => {
      close()
      setNotice({ tone: 'good', text })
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

/** The backend sends at most 50 of a list, without pages yet. */
export const AT_MOST = 50

/** Says so under a list that came full. `which` follows the order the backend sends that list in. */
export function Capped({ shown, which, after = 'More appear as you decide these.' }: { shown: number; which: string; after?: string }) {
  if (shown < AT_MOST) return null
  return (
    <p className="text-sm text-muted">
      Showing the {which}. {after}
    </p>
  )
}

export function Decisions({ items, about = true }: { items: Decided[]; about?: boolean }) {
  if (items.length === 0) return null
  return (
    <ul className="flex flex-col gap-1 text-sm text-muted">
      {items.map((d, i) => (
        <li key={`${d.at}-${i}`} className="[overflow-wrap:anywhere]">
          {about && `${DECIDED_ABOUT[d.about] ?? d.about}: `}
          {DECISION_WORDS[d.decision] ?? d.decision} · {d.byName ?? 'somebody who left'} · {dateTimeIst(d.at)}
          {d.note ? ` · ${d.about === 'PHOTO' && d.decision === 'OFF' ? reasonText(d.note) : d.note}` : ''}
        </li>
      ))}
    </ul>
  )
}
