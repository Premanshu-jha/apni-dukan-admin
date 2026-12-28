import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { adminApi, keys, useUnreachedBookings } from '../../api/admin'
import { explain, isApiError, isNetwork } from '../../api/errors'
import type { UnreachedBooking } from '../../api/types'
import { useAdmin } from '../../app/guards'
import { CopyButton } from '../../components/CopyButton'
import { JumpTo } from '../../components/JumpTo'
import { Banner, Button, Card } from '../../components/ui'
import { useFocusAfter } from '../../lib/focusAfter'
import { telUrl } from '../../lib/links'
import { formatPhone } from '../../lib/phone'
import { handlesTickets, isSuperAdmin } from '../../lib/roles'
import { dateTimeIst } from '../../lib/time'
import { UNDO_MS, useUndoable } from '../../lib/undoable'
import { useNow } from '../../lib/useNow'
import { useDue } from '../day/useDue'
import { NobodyAnswers } from './NobodyAnswers'
import { bySalon, howSoon, visitTime, whoComes, whyText } from './words'

type Notice = { tone: 'info' | 'good' | 'bad'; text: string; undo?: string }

/**
 * The very top of the start page: online bookings that reached no phone of their salon, so that our team calls before
 * the customer arrives. Support people and super admins only (nobody else asks for it). Nothing while the list is empty;
 * a list that can't be read says so, so that silence never passes for "nothing to call about". Read every 60 s. The first
 * salon is open, each further one a line that opens on a tap, so that "What is due" stays near (Deepak's S12).
 */
export function UnreachedBookings() {
  const me = useAdmin()
  const may = handlesTickets(me.adminRole, me.designation)
  return may ? <List /> : null
}

function List() {
  const me = useAdmin()
  const superAdmin = isSuperAdmin(me.adminRole)
  const qc = useQueryClient()
  const q = useUnreachedBookings(true)
  const now = useNow()
  const [notice, setNotice] = useState<Notice | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const sending = useRef(false)
  // "Called" can't be taken back on the backend, and a row can move under a finger: it waits, with Undo
  const undoable = useUndoable()
  const focusAfter = useFocusAfter()
  // By salon: open or closed by hand. One that was first stays open when a sooner one comes: somebody may be calling it
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const focusNotice = () => focusAfter(() => document.getElementById('unreached-notice'))

  function later(salon: string, name: string, ids: string[]) {
    if (sending.current || !undoable.start(salon, () => void called(salon, name, ids))) return
    setNotice({ tone: 'info', text: `Marking ${name} as called in ${Math.round(UNDO_MS / 1000)} seconds.`, undo: name })
    focusNotice()
  }

  function undo() {
    const name = notice?.undo
    if (!undoable.undo() || !name) return
    setNotice({ tone: 'info', text: `Undone: ${name} is not marked as called.` })
    focusNotice()
  }

  async function called(salon: string, name: string, ids: string[]) {
    sending.current = true
    setBusy(salon)
    try {
      const after = await adminApi.calledUnreached(ids)
      // A read on its way was asked before the tick: it must not bring the lines back
      await qc.cancelQueries({ queryKey: keys.unreached })
      qc.setQueryData(keys.unreached, after)
      setNotice({ tone: 'good', text: `${name}: marked Called by ${me.name ?? 'you'}, ${dateTimeIst(new Date().toISOString())}. It is off everybody's list.` })
    } catch (e) {
      setNotice({
        tone: 'bad',
        text: isNetwork(e)
          ? `Not sure ${name} was marked: you're offline or the server can't be reached. Tap Called again: it is safe.`
          : `${name}: ${explain(e)}`,
      })
      void qc.invalidateQueries({ queryKey: keys.unreached })
    } finally {
      sending.current = false
      setBusy(null)
      focusNotice()
    }
  }

  // A server without it yet: nothing, as before this round
  if (isApiError(q.error) && q.error.status === 404 && !q.data) return null
  const salons = bySalon(q.data?.bookings ?? [])
  const count = q.data?.bookings.length ?? 0
  const first = salons[0]?.[0].salonId
  if (first && !(first in open)) setOpen({ ...open, [first]: true })

  return (
    <>
      {q.isPending && (
        <p role="status" className="text-sm text-muted">
          Checking that new bookings reached the salons…
        </p>
      )}
      {q.isError && (
        <Banner tone="warn">
          <span className="flex flex-col items-start gap-2">
            <span>
              {isNetwork(q.error)
                ? "You're offline: we couldn't check for bookings that reached no salon phone."
                : `Couldn't check for bookings that reached no salon phone: ${explain(q.error)}`}
              {count > 0 ? ' What you see may be out of date.' : ''}
            </span>
            <Button variant="secondary" className="text-sm" busy={q.isFetching} onClick={() => void q.refetch()}>
              Check again
            </Button>
          </span>
        </Banner>
      )}
      {notice && (
        <div id="unreached-notice" tabIndex={-1} className="rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-brand">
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
      {count > 0 && (
        <section aria-labelledby="unreached" className="flex flex-col gap-2 rounded-2xl border-2 border-bad bg-bad/10 p-3">
          <h2 id="unreached" className="font-display text-lg font-bold text-bad">
            Call now: {count === 1 ? '1 booking' : `${count}${q.data?.more ? '+' : ''} bookings`} reached no salon phone
          </h2>
          <p className="font-semibold">
            {salons.length === 1 ? '1 salon' : `${salons.length}${q.data?.more ? '+' : ''} salons`} to call.
          </p>
          {superAdmin && <AlsoLate />}
          {q.data?.notSending && (
            <Banner tone="bad">
              It is our side, not theirs: {q.data.notSending.bookings} bookings at {q.data.notSending.salons} salons reached no phone within an hour.
              {superAdmin
                ? ' Open Claude and say: "Booking alerts reach no salon, look at Railway and Firebase." Keep calling meanwhile.'
                : ' Tell a super admin now. Keep calling meanwhile.'}
            </Banner>
          )}
          <p className="text-sm">
            Tell the salon who is coming and when, and ask them to open the app and switch booking alerts on. Then tap Called. Nobody picks up? Try again in
            10 minutes and leave it here: your phone rings again an hour before the visit.
          </p>
          <ul aria-label="Salons to call, soonest visit first" className="flex flex-col gap-2">
            {salons.map((bookings) => {
              const s = bookings[0]
              return (
                <li key={s.salonId}>
                  <Salon
                    bookings={bookings}
                    open={open[s.salonId] ?? false}
                    onToggle={() => setOpen({ ...open, [s.salonId]: !open[s.salonId] })}
                    onGone={() => {
                      setNotice({ tone: 'info', text: `${s.salonName}: this booking isn't on the list any more. The salon has seen it, somebody tapped Called, or it was cancelled. No number is shown.` })
                      focusNotice()
                    }}
                    now={now}
                    link={superAdmin}
                    busy={busy === s.salonId}
                    disabled={undoable.waiting !== null || busy !== null}
                    onCalled={() => later(s.salonId, s.salonName, bookings.map((b) => b.bookingId))}
                  />
                </li>
              )
            })}
          </ul>
          {q.data?.more && <p className="text-sm">More wait, for later visits. They show here as these are done.</p>}
        </section>
      )}
    </>
  )
}

/** What else is late today, so a full call list doesn't hide it: a way down to "What is due" (super admins' start page). */
function AlsoLate() {
  const now = useNow()
  const late = useDue().items.filter((i) => i.due <= now).length
  return late > 0 ? <JumpTo to="what-is-due">Also late: {late}. See what is due</JumpTo> : null
}

interface SalonProps {
  bookings: UnreachedBooking[]
  open: boolean
  onToggle: () => void
  onGone: () => void
  now: number
  link: boolean
  busy: boolean
  disabled: boolean
  onCalled: () => void
}

function Salon({ bookings, open, onToggle, onGone, now, link, busy, disabled, onCalled }: SalonProps) {
  const s = bookings[0]
  const name = `#${s.shopCode} ${s.salonName}`
  const line = (
    <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-12 w-full items-center justify-between gap-3 text-left text-sm">
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <span className="font-bold text-bad">
          {visitTime(s.startsAt, now)} · {howSoon(s.startsAt, now)}
        </span>
        {!open && (
          <span className="block font-semibold">
            {s.salonName}
            {bookings.length > 1 ? `, ${bookings.length} bookings` : ''}
          </span>
        )}
      </span>
      <span className="shrink-0 text-link underline">{open ? 'Close' : 'Open'}</span>
    </button>
  )
  if (!open) return <div className="rounded-2xl border border-line bg-surface px-4 py-2">{line}</div>
  return (
    <Card className="flex flex-col gap-2 text-sm [overflow-wrap:anywhere]">
      {line}
      <div>
        <p className="text-base font-semibold">
          {link ? (
            <Link to={`/shops/${encodeURIComponent(s.salonId)}`} className="inline-flex min-h-11 items-center text-link underline">
              {name}
            </Link>
          ) : (
            name
          )}
        </p>
        <p className="text-muted">
          {s.area}, {s.city}
        </p>
      </div>
      {s.publicNumber && <PhoneRow label="Number customers see" number={s.publicNumber} salon={s.salonName} />}
      {s.ownerNumber && <PhoneRow label={s.ownerName ? `Owner, ${s.ownerName}` : 'Owner'} number={s.ownerNumber} salon={s.salonName} />}
      {!s.publicNumber && !s.ownerNumber && <p className="text-muted">No number: the owner deleted their account.</p>}
      <ul aria-label={`Bookings at ${s.salonName}`} className="flex flex-col gap-4 border-t border-line pt-2">
        {bookings.map((b) => (
          <li key={b.bookingId} className="flex flex-col gap-0.5">
            <p className="font-semibold">{whoComes(b, now)}</p>
            <p className="text-muted">
              Booking {b.bookingNo}, made {dateTimeIst(b.bookedAt)}
            </p>
            {b.moved && <p className="font-medium text-warn">They knew of this booking, but not that the customer moved it to this time.</p>}
            <p>{whyText(b.why)}</p>
            <NobodyAnswers booking={b} now={now} onGone={onGone} />
          </li>
        ))}
      </ul>
      <Button variant="secondary" busy={busy} disabled={disabled && !busy} aria-label={`Called: ${s.salonName}`} onClick={onCalled}>
        Called
      </Button>
    </Card>
  )
}

/** A number with one tap to call it or copy it. */
function PhoneRow({ label, number, salon }: { label: string; number: string; salon: string }) {
  // A landline with its STD code ("040…") dials as it is written
  const tel = telUrl(number) ?? `tel:${number.replace(/[^\d+]/g, '')}`
  return (
    <div className="flex flex-col gap-1">
      <p>
        {label}: <span className="font-semibold tabular-nums">{formatPhone(number)}</span>
      </p>
      <div className="flex flex-wrap gap-2">
        <a href={tel} aria-label={`Call ${label}, ${salon}`} className="inline-flex min-h-12 flex-1 items-center justify-center rounded-xl border border-line bg-raised px-5 font-semibold">
          Call
        </a>
        <CopyButton text={number} label="Copy" name={`Copy ${label}, ${salon}`} />
      </div>
    </div>
  )
}
