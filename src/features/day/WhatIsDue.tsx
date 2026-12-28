import { useState } from 'react'
import { Link } from 'react-router'
import { useTellMe } from '../../api/admin'
import { Banner, Button, Loading, Pill } from '../../components/ui'
import { dueWords } from '../../lib/due'
import { useNow } from '../../lib/useNow'
import type { DueItem } from './due'
import { useDue } from './useDue'

/** On screen before "Show all": the start page stays short. */
const FIRST = 5
/** Back from there comes here again. */
const HERE = { back: '/' }

/** The start page's answer to "what is due, soonest first?": tickets and salon checks in one list, late ones first and in red. */
export function WhatIsDue() {
  const d = useDue()
  const now = useNow()
  const [all, setAll] = useState(false)
  const late = d.items.filter((i) => i.due <= now).length
  const later = d.items.length - late
  const tellMe = useTellMe('OPEN').data?.pages[0]?.open ?? 0
  const rest: Array<{ text: string; to: string }> = [
    ...(d.answer ? [{ text: `${d.answer} ${d.answer === 1 ? 'ticket waits' : 'tickets wait'} for our answer`, to: '/tickets' }] : []),
    ...(d.paidMore ? [{ text: `Paid more: ${d.paidMore} ${d.paidMore === 1 ? 'salon' : 'salons'} to ask`, to: '/salon-checks/prices' }] : []),
    ...(d.cards ? [{ text: `Salon cards: ${d.cards} to look at`, to: '/salon-cards' }] : []),
    ...(tellMe ? [{ text: `Tell me when one opens: ${tellMe}`, to: '/tickets/tell-me' }] : []),
  ]
  const nothing = !d.pending && d.unread.length === 0 && d.items.length === 0
  return (
    <section aria-labelledby="what-is-due" className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <h2 id="what-is-due" className="scroll-mt-20 font-semibold outline-none focus-visible:ring-2 focus-visible:ring-brand">
          What is due
        </h2>
        <Link to="/your-day" className="inline-flex min-h-11 items-center text-sm text-link underline">
          Your day, step by step
        </Link>
      </div>
      {d.items.length > 0 && (
        <p className="text-sm">
          {late > 0 && <strong className="text-bad">{late} late</strong>}
          {late > 0 && later > 0 && ' · '}
          {later > 0 && `${later} still in time`}
        </p>
      )}
      {d.unread.length > 0 && (
        <Banner tone="bad">
          <span className="flex flex-col items-start gap-2">
            <span>
              Couldn't read: {d.unread.join(', ')}. {d.old ? 'What you see may be out of date.' : 'Something may be due that you don\'t see here.'}
            </span>
            <Button variant="secondary" className="text-sm" onClick={d.retry}>
              Try again
            </Button>
          </span>
        </Banner>
      )}
      {d.items.length > 0 && (
        <ul aria-label="Due, soonest first" className="flex flex-col gap-2">
          {(all ? d.items : d.items.slice(0, FIRST)).map((i) => (
            <li key={i.key}>
              <Row item={i} now={now} />
            </li>
          ))}
        </ul>
      )}
      {!all && d.items.length > FIRST && (
        <Button variant="secondary" onClick={() => setAll(true)}>
          Show all {d.items.length}
        </Button>
      )}
      {d.longer && (
        <p className="text-sm text-muted">
          More than 50 tickets are due, so not all are here.{' '}
          <Link to="/tickets?view=OVERDUE" className="text-link underline">
            See the tickets
          </Link>
        </p>
      )}
      {d.pending && <Loading label={d.items.length > 0 ? 'Looking for more…' : 'Looking for what is due…'} />}
      {nothing && <p className="rounded-2xl border border-line bg-surface p-4 text-sm">Nothing is due now. Tickets show here in their last 2 days, salon checks as soon as they come in.</p>}
      {rest.length > 0 && (
        <ul aria-label="Waiting, without a due time here" className="flex flex-col text-sm">
          {rest.map((r) => (
            <li key={r.to}>
              <Link to={r.to} state={HERE} className="flex min-h-11 items-center justify-between gap-3 px-1 text-link underline">
                {r.text}
                <span aria-hidden>›</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function Row({ item, now }: { item: DueItem; now: number }) {
  const w = dueWords(item.due, now)
  return (
    <Link to={item.to} state={HERE} className={`flex min-h-16 items-center justify-between gap-3 rounded-2xl border bg-surface px-4 py-2 hover:bg-raised ${w.late ? 'border-bad' : 'border-line'}`}>
      <span className="flex min-w-0 flex-col gap-1">
        <span className="flex flex-wrap items-center gap-2 text-sm">
          <Pill tone={w.late ? 'bad' : 'warn'}>{w.text}</Pill>
          <span className="min-w-0 text-muted [overflow-wrap:anywhere]">{item.what}</span>
        </span>
        <span className="line-clamp-2 font-semibold [overflow-wrap:anywhere]">{item.who}</span>
      </span>
      <span aria-hidden>›</span>
    </Link>
  )
}
