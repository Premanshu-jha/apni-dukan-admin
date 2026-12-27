import type { NumberToCall, PhotoReportReason, PriceNote, TeamPhoto, TeamWomen, TeamWords, TicketSummary } from '../../api/types'
import { withinADay } from '../../lib/due'
import { REPORT_WORDS } from '../checks/words'
import { callbackWaiting } from '../tickets/labels'

/** One thing somebody waits for, with the time it is due and the screen where it is done. */
export interface DueItem {
  key: string
  /** "Photo: nudity or a faked picture", "Ticket CLZ-1042" */
  what: string
  /** The salon or the ticket's subject */
  who: string
  /** Milliseconds */
  due: number
  /** The law's two hours: before everything else, also before what is later still */
  first?: boolean
  to: string
}

export interface DueLists {
  tickets?: TicketSummary[]
  photos?: TeamPhoto[]
  words?: TeamWords[]
  women?: TeamWomen[]
  numbers?: NumberToCall[]
  notes?: PriceNote[]
}

/** The worst first, as the backend orders the reasons. */
const WORST: PhotoReportReason[] = ['NUDITY_OR_FAKE', 'UNDER_18', 'ME', 'NOT_THEIRS', 'OTHER']
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)
const item = (tab: string, id: string) => `/salon-checks/${tab}#item-${encodeURIComponent(id)}`

/**
 * A ticket's soonest promise: to be told by hand within 24 hours, a Pro owner's call-back, or solved within 7 days. Null
 * when nothing of it is due (resolved and told).
 */
export function ticketDue(t: TicketSummary): { what: string; due: number } | null {
  const promises: Array<[string, string | null | undefined]> = [
    ['Tell them yourself', t.notAcknowledged ? t.tellBy : null],
    ['Call back', callbackWaiting(t) ? (t.callbackDueAt ?? t.callbackAt) : null],
    ['Ticket', t.dueBy],
  ]
  const [soonest] = promises.flatMap(([what, by]) => (by ? [{ what, due: Date.parse(by) }] : [])).sort((a, b) => a.due - b.due)
  return soonest ?? null
}

function ofTicket(t: TicketSummary): DueItem | null {
  const soonest = ticketDue(t)
  return soonest && { key: `ticket-${t.id}`, what: `${soonest.what} ${t.number}`, who: t.subject || t.requester, due: soonest.due, to: `/tickets/${encodeURIComponent(t.id)}` }
}

/** Tickets by their soonest promise. The backend sends them by newest message, so this orders what is loaded. */
export function soonestFirst(tickets: TicketSummary[]): TicketSummary[] {
  const by = (t: TicketSummary) => ticketDue(t)?.due ?? Infinity
  return [...tickets].sort((a, b) => (by(a) === by(b) ? 0 : by(a) - by(b)))
}

/** A landline: our one day, or the day the salon's online bookings stop when that is sooner. */
function numberDue(n: NumberToCall): number {
  const day = Date.parse(withinADay(n.since))
  return n.bookings === 'STOP_ON_A_DAY' && n.stopsOn ? Math.min(day, Date.parse(`${n.stopsOn}T00:00:00+05:30`)) : day
}

/** Everything with a due time: nude or faked photos, then the soonest (so what is late longest) first. A ticket on several lists is here once. */
export function dueItems(l: DueLists): DueItem[] {
  const tickets = [...new Map((l.tickets ?? []).map((t) => [t.id, t])).values()].flatMap((t) => ofTicket(t) ?? [])
  const photos = (l.photos ?? []).flatMap((p) => {
    if (!p.dueBy) return []
    const reason = WORST.find((w) => p.reports.some((r) => r.reason === w))
    return { key: `photo-${p.id}`, what: reason ? `Photo: ${lower(REPORT_WORDS[reason])}` : 'Photo to look at', who: p.salonName, due: Date.parse(p.dueBy), to: item('photos', p.id), first: reason === 'NUDITY_OR_FAKE' }
  })
  const words = (l.words ?? []).map((w) => ({ key: `words-${w.id}`, what: "Owner's words", who: w.salonName, due: Date.parse(withinADay(w.since)), to: item('words', w.id) }))
  const women = (l.women ?? []).flatMap((w) =>
    w.state === 'HIDDEN' && w.hiddenAt
      ? { key: `women-${w.shopId}`, what: w.reply ? 'Women staff: the owner replied' : 'Women staff', who: w.salonName, due: Date.parse(withinADay(w.hiddenAt)), to: item('women', w.shopId) }
      : [],
  )
  const numbers = (l.numbers ?? []).map((n) => ({
    key: `number-${n.shopId}`,
    what: n.bookings === 'STOPPED' ? 'Landline to call: no online bookings until then' : 'Landline to call',
    who: n.salonName,
    due: numberDue(n),
    to: item('numbers', n.shopId),
  }))
  const notes = (l.notes ?? []).map((n) => ({ key: `note-${n.id}`, what: 'Price group: answer the owner', who: n.salonName, due: Date.parse(withinADay(n.at)), to: item('groups', n.id) }))
  const all: DueItem[] = [...tickets, ...photos, ...words, ...women, ...numbers, ...notes]
  return all.sort((a, b) => Number(b.first ?? false) - Number(a.first ?? false) || a.due - b.due || a.key.localeCompare(b.key))
}
