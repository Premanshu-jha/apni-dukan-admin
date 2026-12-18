import { useQueryClient, type InfiniteData } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { adminApi, keys, useCallbacksWaiting } from '../../api/admin'
import { explain, isApiError, isNetwork } from '../../api/errors'
import type { CallbackWaiting } from '../../api/types'
import { useAdmin } from '../../app/guards'
import { Banner, Button, Card, EmptyState, ErrorState, Loading, Page, Pill } from '../../components/ui'
import { WalkInWhatsAppStatus } from '../../components/WalkInWhatsAppStatus'
import { telUrl } from '../../lib/links'
import { isSuperAdmin } from '../../lib/roles'
import { dateTimeIst } from '../../lib/time'
import { useFocusAfter } from '../../lib/focusAfter'
import { UNDO_MS, useUndoable } from '../../lib/undoable'
import { useNow } from '../../lib/useNow'
import { STATUS_LABELS, STATUS_TONES } from './labels'
import { attemptsText } from './shopPlan'

/** Due by now: as the backend said when it listed it, or since (the list is read again every 30 seconds). */
export function callbackOverdue(c: Pick<CallbackWaiting, 'overdue' | 'dueAt'>, now: number): boolean {
  return c.overdue || Date.parse(c.dueAt) <= now
}

/** "Call by Fri 19 Dec, 10:00 AM", or red "Overdue: due …": on the list and on the ticket. */
export function CallbackDue({ dueAt, overdue = false, now }: { dueAt: string; overdue?: boolean; now: number }) {
  return callbackOverdue({ dueAt, overdue }, now) ? <Pill tone="bad">Overdue: due {dateTimeIst(dueAt)}</Pill> : <Pill tone="warn">Call by {dateTimeIst(dueAt)}</Pill>
}

/**
 * "Call-backs waiting (2)" on the tickets list, from GET …/counts (callbacksWaiting, callbacksOverdue: backend PR #152):
 * red when one is overdue. Null while the counts don't have them (an older backend): then callbackCount.
 */
export function callbackCountFromCounts(c: { callbacksWaiting?: number; callbacksOverdue?: number } | undefined): { text: string; overdue: boolean } | null | undefined {
  if (c?.callbacksWaiting === undefined) return undefined
  if (c.callbacksWaiting <= 0) return null
  return { text: `(${c.callbacksWaiting})`, overdue: (c.callbacksOverdue ?? 0) > 0 }
}

/** The same from the call-backs list itself (an older backend): how many (200+ past the first page). */
export function callbackCount(rows: Array<Pick<CallbackWaiting, 'overdue' | 'dueAt'>>, more: boolean, now: number): { text: string; overdue: boolean } | null {
  if (rows.length === 0) return null
  return { text: `(${rows.length}${more ? '+' : ''})`, overdue: rows.some((c) => callbackOverdue(c, now)) }
}

/**
 * /tickets/callbacks (backend #117): Pro salon owners who asked us to call them back and haven't been called yet,
 * oldest due first (200 a page, then Show more call-backs), with their sign-in number and the salon. "Called them" marks one done (POST …/{id}/called), as on
 * the ticket. A support person sees the ones they hold; a super admin all, with who holds each.
 */
export function CallbacksWaiting() {
  const me = useAdmin()
  const superAdmin = isSuperAdmin(me.adminRole)
  const qc = useQueryClient()
  const list = useCallbacksWaiting()
  const now = useNow(60_000)
  // Which row's call is on its way, and which button: Called them or No answer
  const [busy, setBusy] = useState<{ id: string; how: 'called' | 'no-answer' } | null>(null)
  const [notice, setNotice] = useState<{ tone: 'info' | 'good' | 'bad' | 'warn'; text: string; undo?: { number: string; how: 'called' | 'no-answer' } } | null>(null)
  const sending = useRef(false)
  const focusAfter = useFocusAfter()
  const rows = list.data?.pages.flat() ?? []

  // Called them and No answer can't be taken back on the backend: each waits UNDO_MS with Undo in the notice, which
  // takes focus (Ananya: a second tap no longer lands on the next row's Called them as the row leaves)
  const undoable = useUndoable()
  const seconds = Math.round(UNDO_MS / 1000)
  const focusNotice = () => focusAfter(() => document.getElementById('callbacks-notice'))

  function later(c: CallbackWaiting, how: 'called' | 'no-answer') {
    if (sending.current || undoable.waiting) return
    const started = undoable.start(`${how}:${c.ticketId}`, () => void (how === 'called' ? called(c) : noAnswer(c)))
    if (!started) return
    setNotice({
      tone: 'info',
      text: how === 'called' ? `Marking ${c.number} as called back in ${seconds} seconds.` : `Noting no answer on ${c.number} in ${seconds} seconds.`,
      undo: { number: c.number, how },
    })
    focusNotice()
  }

  function undo() {
    const was = notice?.undo
    if (!undoable.undo() || !was) return
    setNotice({ tone: 'info', text: was.how === 'called' ? `Undone: ${was.number} is not marked as called back.` : `Undone: no try noted on ${was.number}.` })
    focusNotice()
  }

  async function called(c: CallbackWaiting) {
    if (sending.current) return
    sending.current = true
    setBusy({ id: c.ticketId, how: 'called' })
    setNotice(null)
    try {
      await adminApi.calledBack(c.ticketId)
      qc.setQueryData<InfiniteData<CallbackWaiting[]>>(keys.callbacks, (old) =>
        old ? { ...old, pages: old.pages.map((page) => page.filter((x) => x.ticketId !== c.ticketId)) } : old,
      )
      setNotice({ tone: 'good', text: `Marked ${c.number} as called back.` })
    } catch (e) {
      if (isApiError(e, 'WRONG_STATUS')) setNotice({ tone: 'warn', text: `Someone already marked ${c.number} as called back. The list now shows what is left.` })
      else if (isApiError(e, 'NOT_FOUND')) setNotice({ tone: 'warn', text: `${c.number} isn't yours any more (it was given to someone else). The list now shows yours.` })
      else if (isNetwork(e)) setNotice({ tone: 'bad', text: `Not sure ${c.number} was marked: you're offline or the server can't be reached. Tap Called them again: it is safe.` })
      else setNotice({ tone: 'bad', text: `${c.number}: ${explain(e)}` })
    } finally {
      sending.current = false
      setBusy(null)
      // The notice, not the next row's button: it slides under the finger as this row leaves (Ananya)
      focusNotice()
      void qc.invalidateQueries({ queryKey: keys.tickets })
    }
  }

  /** No answer (backend e42a052): a try nobody answered; the row stays, its tries read again. */
  async function noAnswer(c: CallbackWaiting) {
    if (sending.current) return
    sending.current = true
    setBusy({ id: c.ticketId, how: 'no-answer' })
    setNotice(null)
    try {
      await adminApi.noAnswer(c.ticketId)
      setNotice({ tone: 'good', text: `Noted: no answer on ${c.number}. It stays here; try again later, then tap Called them.` })
    } catch (e) {
      if (isApiError(e, 'WRONG_STATUS')) setNotice({ tone: 'warn', text: `Someone already marked ${c.number} as called back. The list now shows what is left.` })
      else if (isApiError(e, 'NOT_FOUND')) setNotice({ tone: 'warn', text: `${c.number} isn't yours any more (it was given to someone else). The list now shows yours.` })
      else if (isNetwork(e)) setNotice({ tone: 'bad', text: `Not sure the try on ${c.number} was noted: you're offline or the server can't be reached. Tap No answer again only if it still says the same number of tries.` })
      else setNotice({ tone: 'bad', text: `${c.number}: ${explain(e)}` })
    } finally {
      sending.current = false
      setBusy(null)
      focusNotice()
      void qc.invalidateQueries({ queryKey: keys.tickets })
    }
  }

  return (
    <Page title="Call-backs waiting" back="/tickets">
      <p className="text-sm text-muted">
        Pro salon owners who asked us to call them back. Call each on their sign-in number, then tap Called them (nobody picked up: No answer, and try again later). Each is due by 10 am the morning after
        they asked; the one due first is at the top.
      </p>
      <WalkInWhatsAppStatus />
      {notice && (
        <div id="callbacks-notice" tabIndex={-1} className="outline-none focus-visible:ring-2 focus-visible:ring-brand rounded-xl">
          <Banner tone={notice.tone}>
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span>{notice.text}</span>
              {notice.undo && undoable.waiting && (
                <Button variant="secondary" className="text-sm" onClick={undo}>
                  Undo
                </Button>
              )}
            </span>
          </Banner>
        </div>
      )}
      {list.isPending ? (
        <Loading />
      ) : list.isError && !list.data ? (
        <ErrorState message={explain(list.error)} onRetry={() => void list.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState title="No call-backs waiting" body="When a Pro salon owner taps Call me back in the app, it shows here and on their ticket." />
      ) : (
        <>
          <ul id="callbacks-list" aria-label="Call-backs waiting" className="flex flex-col gap-2">
            {rows.map((c) => (
              <li key={c.ticketId}>
                <Card className="flex flex-col gap-1 text-sm">
                  <p className="flex flex-wrap items-center gap-2">
                    <Link to={`/tickets/${encodeURIComponent(c.ticketId)}`} className="inline-flex min-h-12 min-w-12 items-center font-semibold text-link underline tabular-nums">
                      {c.number}
                    </Link>
                    <Pill tone={STATUS_TONES[c.status]}>{STATUS_LABELS[c.status]}</Pill>
                    <CallbackDue dueAt={c.dueAt} overdue={c.overdue} now={now} />
                  </p>
                  <p className="font-semibold [overflow-wrap:anywhere]">{c.requester}</p>
                  <p className="[overflow-wrap:anywhere]">{c.salonName ?? 'No salon now (they no longer own one)'}</p>
                  {telUrl(c.phone) ? (
                    <p>
                      Sign-in number:{' '}
                      <a className="text-link underline" href={telUrl(c.phone)!}>
                        {c.phone}
                      </a>
                    </p>
                  ) : (
                    <p className="text-muted">No number: their account was deleted.</p>
                  )}
                  <p className="text-muted">
                    Asked {dateTimeIst(c.askedAt)}
                    {superAdmin && ` · With ${c.assigneeName ?? 'nobody (Unassigned)'}`}
                  </p>
                  {attemptsText(c.attempts, c.lastAttemptAt, now) && <p className="font-medium text-warn">{attemptsText(c.attempts, c.lastAttemptAt, now)}</p>}
                  <div className="mt-1 flex flex-wrap gap-2">
                    <Button
                      variant="secondary"
                      className="text-sm"
                      busy={busy?.id === c.ticketId && busy.how === 'called'}
                      disabled={undoable.waiting !== null || (busy !== null && !(busy.id === c.ticketId && busy.how === 'called'))}
                      aria-label={`Called them: ${c.number}`}
                      data-called
                      onClick={() => later(c, 'called')}
                    >
                      Called them
                    </Button>
                    <Button
                      variant="secondary"
                      className="text-sm"
                      busy={busy?.id === c.ticketId && busy.how === 'no-answer'}
                      disabled={undoable.waiting !== null || (busy !== null && !(busy.id === c.ticketId && busy.how === 'no-answer'))}
                      aria-label={`No answer: ${c.number}`}
                      data-no-answer={c.ticketId}
                      onClick={() => later(c, 'no-answer')}
                    >
                      No answer
                    </Button>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
          {list.hasNextPage && (
            <Button variant="secondary" busy={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
              Show more call-backs
            </Button>
          )}
          {list.isFetchNextPageError && (
            <p role="alert" className="text-sm text-bad">
              Couldn&apos;t load more call-backs: {explain(list.error)}. Tap Show more call-backs to try again.
            </p>
          )}
        </>
      )}
    </Page>
  )
}
