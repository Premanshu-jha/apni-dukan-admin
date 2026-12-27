import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { adminApi, keys, useAway, useCallbacksWaiting, useTellMe, useTicketCounts, useTicketList, useTicketSearch, useTicketStats, useWhatsAppHealth } from '../../api/admin'
import { explain, isNetwork } from '../../api/errors'
import type { TicketSummary, TicketView } from '../../api/types'
import { useAdmin } from '../../app/guards'
import { Banner, Button, Card, Chip, EmptyState, ErrorState, Field, Loading, Page, Pill } from '../../components/ui'
import { useDebounced } from '../../lib/useDebounced'
import { isSuperAdmin, isSupport } from '../../lib/roles'
import { NotificationsLine } from '../notifications/Notifications'
import { MarkAway } from '../team/MarkAway'
import { UnreachedBookings } from '../unreached/Unreached'
import { dateIst, dateTimeIst, howLong, timeIst } from '../../lib/time'
import { useNow } from '../../lib/useNow'
import { soonestFirst } from '../day/due'
import { callbackCount, callbackCountFromCounts } from './CallbacksWaiting'
import { topicText } from './thread'
import { callbackWaiting, isTicketView, SOURCE_LABELS, STATUS_LABELS, STATUS_TONES, VIEW_LABELS } from './labels'

const VIEWS: TicketView[] = ['OPEN', 'WAITING', 'RESOLVED', 'DUE_SOON', 'OVERDUE', 'TO_TELL']

/**
 * /tickets: a support person's own tickets (waiting on us first, then waiting on them, then resolved). A super
 * admin sees everyone's, can show Unassigned or one person's (?who=), and the counts per person on top.
 * The view, the person and the search are in the address, so Back from a ticket comes back to the same list. A
 * search box finds a ticket by its number, a mobile number or an email (?q=); ?requester= lists one person's tickets
 * ("N other tickets from them"; a support person sees only their own). "New ticket by hand" makes one for a complaint
 * that didn't come in as a ticket (by email, WhatsApp, phone, letter or in person).
 */
export function TicketList() {
  const me = useAdmin()
  const superAdmin = isSuperAdmin(me.adminRole)
  const [params, setParams] = useSearchParams()
  const asked = params.get('view')
  const view: TicketView = isTicketView(asked) && (asked !== 'UNASSIGNED' || superAdmin) ? asked : 'OPEN'
  const who = superAdmin ? params.get('who') : null
  // "Pro only" (?pro=true): tickets from Pro salons (priority support)
  const pro = params.get('pro') === 'true'
  const list = useTicketList(view, view === 'UNASSIGNED' ? null : who, pro)
  const stats = useTicketStats(superAdmin)
  const counts = useTicketCounts(true)
  // The count by Call-backs waiting: from the counts (backend PR #152). Only when the counts don't carry it (an older
  // backend), the call-backs list itself, as that view reads it
  const fromCounts = callbackCountFromCounts(counts.data)
  const callbacks = useCallbacksWaiting(counts.isSuccess && fromCounts === undefined)
  const now = useNow(60_000)
  const tellMeOpen = useTellMe('OPEN').data?.pages[0]?.open ?? 0
  const waitingCallbacks = fromCounts !== undefined ? fromCounts : callbacks.data ? callbackCount(callbacks.data.pages.flat(), callbacks.hasNextPage, now) : null
  // In the backend's order: Pro salons' tickets first on every page (priority support), then newest activity. Where it is
  // about the promised day, by that day: of what is loaded, since the backend has no such order
  const byDue = view === 'OVERDUE' || view === 'DUE_SOON'
  const rows = byDue ? soonestFirst(list.data?.pages.flat() ?? []) : (list.data?.pages.flat() ?? [])
  const whoName = who ? stats.data?.people.find((p) => p.userId === who)?.name ?? 'One person' : null
  const requester = params.get('requester')
  const [text, setText] = useState(params.get('q') ?? '')
  const typed = useDebounced(text.trim(), 400)
  // Only what the backend can find: a ticket number, a full mobile number, an email (not a half-typed number or a name)
  const findable = isFindable(typed)
  const q = findable ? typed : ''
  const searching = q.length > 0 || requester !== null
  const found = useTicketSearch(q, requester)
  // Every page read, a ticket once (one that moved up between pages isn't shown twice)
  const results = [...new Map((found.data?.pages.flat() ?? []).map((x) => [x.id, x])).values()]

  // The search is in the address (replacing it): Back from a ticket comes back to the same results. Only a change of
  // what was typed writes it; the address changing by itself (the Tickets tab, a link) empties or fills the box.
  const written = useRef(params.get('q') ?? '')
  const inAddress = params.get('q') ?? ''
  useEffect(() => {
    if (typed === written.current) return
    written.current = typed
    setParams((now) => {
      const p = new URLSearchParams(now)
      if (typed) {
        p.set('q', typed)
        p.delete('requester')   // a new search leaves "one person's tickets"
      } else p.delete('q')
      return p
    }, { replace: true })
  }, [typed, setParams])
  useEffect(() => {
    if (inAddress === written.current) return
    written.current = inAddress
    setText(inAddress)
  }, [inAddress])

  function go(next: { view?: TicketView; who?: string | null; pro?: boolean }) {
    const p = new URLSearchParams(params)
    if (next.view) p.set('view', next.view)
    if (next.pro !== undefined) {
      if (next.pro) p.set('pro', 'true')
      else p.delete('pro')
    }
    if (next.who !== undefined) {
      if (next.who) p.set('who', next.who)
      else p.delete('who')
    }
    setParams(p, { replace: true })
  }

  return (
    <Page title={superAdmin ? 'Support tickets' : 'My tickets'}>
      {/* A support person's start page; a super admin's is Businesses, which has it */}
      {isSupport(me.adminRole, me.designation) && <UnreachedBookings />}
      <NotificationsLine />
      {isSupport(me.adminRole, me.designation) && <SelfAway />}
      <WhatsAppStatus superAdmin={superAdmin} />
      <Link
        to="/tickets/new-from-email"
        className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-line bg-raised px-5 text-base text-ink hover:bg-line"
      >
        ✍️ New ticket by hand
      </Link>
      <form role="search" onSubmit={(e) => e.preventDefault()}>
        <Field
          id="ticket-search"
          label="Find a ticket"
          placeholder="CLZ-1042, a mobile number or an email"
          autoComplete="off"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {typed && !findable && (
          <p className="pt-1 text-sm text-muted">
            Type a ticket number (CLZ-1042), a full 10-digit mobile number or an email. Names can't be searched.
          </p>
        )}
      </form>
      {searching ? (
        <section aria-label="Search results" className="flex flex-col gap-2">
          {requester && (
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <span className="[overflow-wrap:anywhere]">
                Every ticket from {results[0]?.requester ?? 'this person'}
                {superAdmin ? '' : ' that is yours'}.
              </span>
              <button type="button" className="min-h-9 text-link underline" onClick={() => {
                const p = new URLSearchParams(params)
                p.delete('requester')
                setParams(p, { replace: true })
              }}>
                Back to the list
              </button>
            </p>
          )}
          {found.isPending ? (
            <Loading />
          ) : found.isError && !found.data ? (
            <Banner tone="bad">{explain(found.error)}</Banner>
          ) : results.length === 0 ? (
            <EmptyState title="No tickets found" body={superAdmin ? 'Check the number, mobile or email.' : 'Only your own tickets are searched.'} />
          ) : (
            <>
              <ul className={`flex flex-col gap-2 ${found.isPlaceholderData ? 'opacity-50' : ''}`}>
                {results.map((t) => (
                  <li key={t.id}>
                    <Row t={t} now={now} showAssignee={superAdmin} />
                  </li>
                ))}
              </ul>
              {found.hasNextPage && (
                <Button variant="secondary" busy={found.isFetchingNextPage} onClick={() => void found.fetchNextPage()}>
                  Show more tickets
                </Button>
              )}
              {found.isFetchNextPageError && (
                <p role="alert" className="text-sm text-bad">Couldn&apos;t load more tickets: {explain(found.error)}. Tap Show more tickets to try again.</p>
              )}
            </>
          )}
        </section>
      ) : (
      <>
      {superAdmin && stats.data && (
        <Card className="flex flex-col gap-2">
          <h2 className="font-semibold">By person</h2>
          {stats.data.people.length === 0 ? (
            <p className="text-sm text-muted">Nobody is in support yet. Add a support person on the Team page; until then tickets wait in Unassigned.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted">
                  <th className="py-1 font-medium">Person</th>
                  <th className="py-1 text-right font-medium">Waiting on us</th>
                  <th className="py-1 text-right font-medium">Waiting on them</th>
                  <th className="py-1 text-right font-medium">Resolved</th>
                </tr>
              </thead>
              <tbody>
                {stats.data.people.map((p) => (
                  <tr key={p.userId} className="border-t border-line">
                    <td className="py-1">
                      <button type="button" className="min-h-9 text-left text-link underline [overflow-wrap:anywhere]" onClick={() => go({ who: p.userId, view: view === 'UNASSIGNED' ? 'OPEN' : view })}>
                        {p.name}
                      </button>
                      {!p.support && <span className="text-xs text-muted"> (super admin)</span>}
                    </td>
                    <td className="py-1 text-right tabular-nums">{p.open}</td>
                    <td className="py-1 text-right tabular-nums">{p.waiting}</td>
                    <td className="py-1 text-right tabular-nums">{p.resolved}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {stats.data.unassigned > 0 && (
            <Button variant="secondary" className="text-sm" onClick={() => go({ view: 'UNASSIGNED', who: null })}>
              {stats.data.unassigned} unassigned: show them
            </Button>
          )}
        </Card>
      )}

      <div className="flex flex-wrap gap-2" role="group" aria-label="Which tickets">
        {[...VIEWS, ...(superAdmin ? (['UNASSIGNED'] as TicketView[]) : [])].map((v) => (
          <Chip key={v} selected={view === v} onClick={() => go({ view: v })}>
            {VIEW_LABELS[v]}
            {v === 'DUE_SOON' && (counts.data?.dueSoon ?? 0) > 0 && ` (${counts.data?.dueSoon})`}
            {v === 'OVERDUE' && (counts.data?.overdue ?? 0) > 0 && ` (${counts.data?.overdue})`}
            {v === 'TO_TELL' && (counts.data?.toTell ?? 0) > 0 && (
              // Past their 24 hours: red, with how many
              <span className={(counts.data?.toTellLate ?? 0) > 0 ? 'font-semibold text-bad' : undefined}>
                {` (${counts.data?.toTell}${(counts.data?.toTellLate ?? 0) > 0 ? ` · ${counts.data?.toTellLate} late` : ''})`}
              </span>
            )}
          </Chip>
        ))}
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Which salons">
        <Chip selected={pro} onClick={() => go({ pro: !pro })}>
          Pro only
        </Chip>
        <Link to="/tickets/callbacks" className="inline-flex min-h-11 items-center rounded-full border border-line px-4 text-sm text-link underline">
          Call-backs waiting
          {waitingCallbacks && (
            <>
              {' '}
              <span className={waitingCallbacks.overdue ? 'font-semibold text-bad' : undefined}>{waitingCallbacks.text}</span>
            </>
          )}
          {' ›'}
        </Link>
        <Link to="/tickets/tell-me" className="inline-flex min-h-11 items-center rounded-full border border-line px-4 text-sm text-link underline">
          Tell me when one opens{tellMeOpen > 0 ? ` (${tellMeOpen})` : ''}
          {' ›'}
        </Link>
      </div>
      {superAdmin && who && view !== 'UNASSIGNED' && (
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <span>
            Showing <strong>{whoName}</strong>'s tickets.
          </span>
          <button type="button" className="min-h-9 text-link underline" onClick={() => go({ who: null })}>
            Show everyone's
          </button>
        </p>
      )}

      {list.isPending ? (
        <Loading />
      ) : list.isError && !list.data ? (
        <ErrorState message={explain(list.error)} onRetry={() => void list.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          title={pro ? 'No Pro tickets here' : view === 'OPEN' ? 'Nothing waiting on you' : view === 'OVERDUE' ? 'Nothing overdue' : `No tickets here`}
          body={
            pro
              ? 'Tickets from salons on the Pro plan show here. Tap Pro only again to see every ticket.'
              : view === 'OPEN'
              ? 'New questions from customers and salons show up here.'
              : view === 'DUE_SOON' || view === 'OVERDUE'
                ? 'Every ticket shows the day we promised to solve it by (Due by). It counts from the day it came in, or was opened again by them. A Pro owner’s call-back counts by its own Call by time.'
                : view === 'TO_TELL'
                  ? "Tickets whose acknowledgement, or a \"we moved your message\", couldn't reach them from here. Tell them by email or a call, then mark it sent on the ticket."
                  : undefined
          }
        />
      ) : (
        <>
          {list.isError && <Banner tone="warn">{isNetwork(list.error) ? "You're offline: this list may be out of date." : explain(list.error)}</Banner>}
          {byDue && <p className="text-sm text-muted">Soonest first{list.hasNextPage ? ', of the ones loaded: more are below' : ''}.</p>}
          {/* The old view's rows while the new one loads: dimmed, so nobody taps them for the new one */}
          <ul className={`flex flex-col gap-2 ${list.isPlaceholderData ? 'opacity-50' : ''}`} aria-busy={list.isPlaceholderData}>
            {rows.map((t) => (
              <li key={t.id}>
                <Row t={t} now={now} showAssignee={superAdmin} />
              </li>
            ))}
          </ul>
          {list.hasNextPage && (
            <Button variant="secondary" busy={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
              Show more tickets
            </Button>
          )}
        </>
      )}
      </>
      )}
    </Page>
  )
}

/** What the search can find: a ticket number (4+ digits, or "CLZ" and digits), a full mobile number, an email. */
export function isFindable(text: string): boolean {
  if (text.includes('@')) return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(text)
  if (/clz\s*-?\s*\d/i.test(text)) return true
  const digits = text.replace(/\D/g, '')
  if (/^[\d\s+()-]+$/.test(text)) return /^\d{4,9}$/.test(text.trim()) || digits.length >= 10
  return false
}

function Row({ t, now, showAssignee }: { t: TicketSummary; now: number; showAssignee: boolean }) {
  const location = useLocation()
  const me = useAdmin()
  const topic = topicText(t.topic, t.source)
  return (
    <Link to={`/tickets/${t.id}`} state={{ back: location.pathname + location.search }} className="flex flex-col gap-1 rounded-2xl border border-line bg-surface p-4 hover:bg-raised">
      <span className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold tabular-nums">{t.number}</span>
        <Pill tone={STATUS_TONES[t.status]}>{STATUS_LABELS[t.status]}</Pill>
        {t.pro && <Pill tone="brand">Pro</Pill>}
        <span className="text-muted">{SOURCE_LABELS[t.source]}</span>
        {callbackWaiting(t) && <Pill tone="warn">Call-back asked {dateTimeIst(t.callbackAt!)}</Pill>}
        {t.dueBy && <Due dueBy={t.dueBy} now={now} />}
        {t.notAcknowledged && <Pill tone="warn">Not acknowledged</Pill>}
        {t.notAcknowledged && t.tellBy && <TellBy tellBy={t.tellBy} now={now} />}
        {t.unread && (
          <span className="inline-flex items-center gap-1 font-semibold text-accent">
            <span aria-hidden className="h-2.5 w-2.5 rounded-full bg-accent" />
            New message
          </span>
        )}
      </span>
      {topic && topic !== t.subject && <span className="text-sm font-semibold text-warn">{topic}</span>}
      <span className={`[overflow-wrap:anywhere] ${t.unread ? 'font-bold' : 'font-semibold'}`}>{t.subject}</span>
      {/* The newest message (theirs, or ours): a message added to an open ticket shows here, not only its old subject */}
      {t.preview && (
        <span className="line-clamp-2 text-sm [overflow-wrap:anywhere]">
          <span className="text-muted">
            {t.previewFrom === 'OUT'
              ? t.previewById && t.previewById === me.userId ? 'You: ' : `${t.previewBy ?? 'Support'}: `
              : t.previewFrom === 'NOTE' ? 'Note: ' : 'They wrote: '}
          </span>
          {t.preview}
        </span>
      )}
      {/* A message of files alone has no words to show */}
      {t.preview === '' && t.previewFrom === 'IN' && <span className="text-sm text-muted">They sent a voice message, photo or file</span>}
      <span className="text-sm text-muted [overflow-wrap:anywhere]">
        {t.requester}
        {t.requesterPhone && t.requesterPhone !== t.requester && ` · ${t.requesterPhone}`} · {howLong(t.lastMessageAt, now) === 'just now' ? 'just now' : `${howLong(t.lastMessageAt, now)} ago`}
        {showAssignee && ` · ${t.assigneeName ?? 'Unassigned'}`}
      </span>
      {t.reopenedAt && <ReopenedLine reopenedAt={t.reopenedAt} createdAt={t.createdAt} />}
    </Link>
  )
}

/**
 * A support person's own away switch (leave, sick), on their tickets page: away, a line saying so with "I'm back";
 * otherwise a small "Going on leave?" that asks first.
 */
function SelfAway() {
  const me = useAdmin()
  const qc = useQueryClient()
  const away = useAway(true)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null)
  const since = away.data?.find((a) => a.userId === me.userId)?.since
  async function back() {
    if (busy) return
    setBusy(true)
    try {
      await adminApi.setAway(me.userId, false)
      await qc.invalidateQueries({ queryKey: ['admin', 'tickets'] })
      setNotice({ tone: 'good', text: 'Welcome back: new tickets come to you again.' })
    } catch (e) {
      setNotice({ tone: 'bad', text: explain(e) })
    } finally {
      setBusy(false)
    }
  }
  if (away.isPending) return null
  if (away.isError && !away.data) return <p className="text-sm text-warn">Couldn't check whether you're marked away.</p>
  return (
    <>
      {notice && <Banner tone={notice.tone}>{notice.text}</Banner>}
      {since ? (
        <Banner tone="warn">
          <span className="flex flex-wrap items-center justify-between gap-2">
            <span>You're marked away: no new tickets come to you.</span>
            <Button variant="secondary" className="text-sm" busy={busy} onClick={() => void back()}>
              I'm back
            </Button>
          </span>
        </Banner>
      ) : (
        <button type="button" className="self-start text-sm text-link underline" onClick={() => setAsking(true)}>
          Going on leave? Mark yourself away
        </button>
      )}
      {asking && (
        <MarkAway
          member={{ userId: me.userId, name: me.name ?? '', phone: me.phone ?? '' }}
          self
          onClose={() => setAsking(false)}
          onDone={(text) => {
            setAsking(false)
            setNotice({ tone: 'good', text })
          }}
        />
      )}
    </>
  )
}

/** "Opened again 3 Dec · first came in 20 Nov": a reopened ticket's Due by counts from the reopen (theirs, not ours). */
export function ReopenedLine({ reopenedAt, createdAt }: { reopenedAt: string; createdAt: string }) {
  // Both on the same day: the times say which came first
  const sameDay = dateIst(reopenedAt) === dateIst(createdAt)
  const when = (at: string) => (sameDay ? `${dateIst(at)}, ${timeIst(at)}` : dateIst(at))
  return (
    <span className="text-sm text-muted">
      Opened again {when(reopenedAt)} · first came in {when(createdAt)}
    </span>
  )
}

/** "Tell them yourself": by when the acknowledgement must go (24 hours); red once that has passed. */
export function TellBy({ tellBy, now }: { tellBy: string; now: number }) {
  const late = new Date(tellBy).getTime() < now
  const today = dateIst(tellBy) === dateIst(new Date(now).toISOString())
  const when = today ? timeIst(tellBy) : dateTimeIst(tellBy)
  return <Pill tone={late ? 'bad' : 'warn'}>{late ? `Should have been told by ${when}` : `Tell them by ${when}`}</Pill>
}

/** Due by (the grievance promise, the day as the backend counts it): overdue in red, due soon in amber. */
export function Due({ dueBy, now }: { dueBy: string; now: number }) {
  const left = new Date(dueBy).getTime() - now
  if (left < 0) return <Pill tone="bad">Overdue since {dateTimeIst(dueBy)}</Pill>
  // As the backend's Due soon (its last 2 days)
  if (left <= 2 * 24 * 3600_000) return <Pill tone="warn">Due by {dateTimeIst(dueBy)}</Pill>
  return <span className="text-muted">Due by {dateTimeIst(dueBy)}</span>
}

/**
 * WhatsApp's link: a red banner when Meta disconnected the support number (the Business app wasn't opened for 13 days,
 * or the provider removed it); for super admins, the WhatsApp events given up on, with Queue again.
 */
function WhatsAppStatus({ superAdmin }: { superAdmin: boolean }) {
  const health = useWhatsAppHealth()
  const qc = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const h = health.data
  if (!h?.enabled) return superAdmin && note ? <Banner tone="info">{note}</Banner> : null
  async function requeue() {
    setBusy(true)
    setNote(null)
    try {
      const r = await adminApi.requeueWhatsApp()
      setNote(`${r.requeued} queued again.`)
      void qc.invalidateQueries({ queryKey: keys.whatsAppHealth })
    } catch (e) {
      setNote(isNetwork(e) ? "You're offline: try again when you're back." : explain(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      {h.disconnectedAt && (
        <Banner tone="bad">
          WhatsApp disconnected ({dateTimeIst(h.disconnectedAt)}): open the WhatsApp Business app on the support phone and reconnect. Until then
          replies on WhatsApp don't go out.
        </Banner>
      )}
      {superAdmin && h.failedEvents > 0 && (
        <Banner tone="warn">
          {h.failedEvents === 1 ? "1 WhatsApp message couldn't" : `${h.failedEvents} WhatsApp messages couldn't`} be read (kept 8 days).{' '}
          <Button variant="secondary" className="min-h-9 px-3 text-xs" busy={busy} onClick={() => void requeue()}>
            Queue again
          </Button>
        </Banner>
      )}
      {superAdmin && note && <Banner tone="info">{note}</Banner>}
    </>
  )
}
