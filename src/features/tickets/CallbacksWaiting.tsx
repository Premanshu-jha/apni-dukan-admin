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
import { nextInList, useFocusAfter } from '../../lib/focusAfter'
import { useNow } from '../../lib/useNow'
import { STATUS_LABELS, STATUS_TONES } from './labels'
import { attemptsText } from './shopPlan'

/** Due by now: as the backend said when it listed it, or since (the list is read again every 30 seconds). */
export function callbackOverdue(c: Pick<CallbackWaiting, 'overdue' | 'dueAt'>, now: number): boolean {
  return c.overdue || Date.parse(c.dueAt) <= now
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
  const [notice, setNotice] = useState<{ tone: 'good' | 'bad' | 'warn'; text: string } | null>(null)
  const sending = useRef(false)
  const focusAfter = useFocusAfter()
  const rows = list.data?.pages.flat() ?? []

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
      // On to the next one: the row that took its place, else the one before, else the banner
      const index = rows.findIndex((x) => x.ticketId === c.ticketId)
      focusAfter(() => nextInList('callbacks-list', 'button[data-called]', index, 'callbacks-notice'))
    } catch (e) {
      focusAfter(() => document.getElementById('callbacks-notice'))
      if (isApiError(e, 'WRONG_STATUS')) setNotice({ tone: 'warn', text: `Someone already marked ${c.number} as called back. The list now shows what is left.` })
      else if (isApiError(e, 'NOT_FOUND')) setNotice({ tone: 'warn', text: `${c.number} isn't yours any more (it was given to someone else). The list now shows yours.` })
      else if (isNetwork(e)) setNotice({ tone: 'bad', text: `Not sure ${c.number} was marked: you're offline or the server can't be reached. Tap Called them again: it is safe.` })
      else setNotice({ tone: 'bad', text: `${c.number}: ${explain(e)}` })
    } finally {
      sending.current = false
      setBusy(null)
      void qc.invalidateQueries({ queryKey: keys.tickets })
    }
  }

  /** No answer (backend e42a052): a try nobody answered; the row stays, its tries read again. Focus stays on it. */
  async function noAnswer(c: CallbackWaiting) {
    if (sending.current) return
    sending.current = true
    setBusy({ id: c.ticketId, how: 'no-answer' })
    setNotice(null)
    try {
      await adminApi.noAnswer(c.ticketId)
      setNotice({ tone: 'good', text: `Noted: no answer on ${c.number}. It stays here; try again later, then tap Called them.` })
      // The button was off while it went (which drops focus): back on it, the row stays
      focusAfter(() => document.querySelector<HTMLElement>(`button[data-no-answer="${c.ticketId}"]`))
    } catch (e) {
      if (isApiError(e, 'WRONG_STATUS')) setNotice({ tone: 'warn', text: `Someone already marked ${c.number} as called back. The list now shows what is left.` })
      else if (isApiError(e, 'NOT_FOUND')) setNotice({ tone: 'warn', text: `${c.number} isn't yours any more (it was given to someone else). The list now shows yours.` })
      else if (isNetwork(e)) setNotice({ tone: 'bad', text: `Not sure the try on ${c.number} was noted: you're offline or the server can't be reached. Tap No answer again only if it still says the same number of tries.` })
      else setNotice({ tone: 'bad', text: `${c.number}: ${explain(e)}` })
      focusAfter(() => document.getElementById('callbacks-notice'))
    } finally {
      sending.current = false
      setBusy(null)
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
          <Banner tone={notice.tone}>{notice.text}</Banner>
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
                    {callbackOverdue(c, now) ? <Pill tone="bad">Overdue: due {dateTimeIst(c.dueAt)}</Pill> : <Pill tone="warn">Call by {dateTimeIst(c.dueAt)}</Pill>}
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
                      disabled={busy !== null && !(busy.id === c.ticketId && busy.how === 'called')}
                      aria-label={`Called them: ${c.number}`}
                      data-called
                      onClick={() => void called(c)}
                    >
                      Called them
                    </Button>
                    <Button
                      variant="secondary"
                      className="text-sm"
                      busy={busy?.id === c.ticketId && busy.how === 'no-answer'}
                      disabled={busy !== null && !(busy.id === c.ticketId && busy.how === 'no-answer')}
                      aria-label={`No answer: ${c.number}`}
                      data-no-answer={c.ticketId}
                      onClick={() => void noAnswer(c)}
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
