import type { CantFind, SupportTopic, SupportVisit, TicketEvent, TicketMessage, TicketSource } from '../../api/types'
import { timeIst } from '../../lib/time'

/**
 * The conversation on a ticket: the backend gives the newest 100 messages each time the ticket is read, and older ones a
 * page at a time. While the ticket stays open the newest 100 move on, so what they leave behind is kept here.
 */
export interface Kept {
  /** The messages last read with the ticket */
  window: TicketMessage[]
  windowHasOlder: boolean
  /** Messages that were in an earlier reading and are before this one's first */
  left: TicketMessage[]
  /** There are messages before the first of `left` */
  leftHasOlder: boolean
  /** Goes up when over 100 messages came between two readings: what was shown before no longer joins on */
  broken: number
}

export function startKept(window: TicketMessage[], hasOlder: boolean): Kept {
  return { window, windowHasOlder: hasOlder, left: [], leftHasOlder: hasOlder, broken: 0 }
}

/** The ticket was read again. */
export function nextKept(k: Kept, window: TicketMessage[], hasOlder: boolean): Kept {
  // Every message is here: nothing to keep beside it
  if (!hasOlder || window.length === 0) return { ...startKept(window, hasOlder), broken: k.broken }
  const first = window[0].seq
  if (k.window.length > 0 && !k.window.some((m) => m.seq >= first)) return { ...startKept(window, hasOlder), broken: k.broken + 1 }
  const before = k.left.length > 0 ? k.leftHasOlder : k.windowHasOlder
  const left = [...k.left, ...k.window].filter((m) => m.seq < first)
  return { window, windowHasOlder: hasOlder, left, leftHasOlder: left.length > 0 ? before : hasOlder, broken: k.broken }
}

/** Every message to show, oldest first, each once; the newest reading of a message wins. */
export function shownMessages(older: TicketMessage[], k: Kept): TicketMessage[] {
  const bySeq = new Map<number, TicketMessage>()
  const first = k.window[0]?.seq ?? Infinity
  for (const m of [...older, ...k.left]) if (m.seq < first) bySeq.set(m.seq, m)
  for (const m of k.window) bySeq.set(m.seq, m)
  return [...bySeq.values()].sort((a, b) => a.seq - b.seq)
}

/** A line between messages, as the person's chat has it. */
export interface ChatLine {
  key: string
  type: 'NEW_REQUEST' | 'SOLVED' | 'REOPENED'
  /** Who did it: support's name, or null (the person, by writing again) */
  by: string | null
  at: string
}

export type Row = { line: ChatLine } | { message: TicketMessage }

const LINES: Record<string, ChatLine['type']> = { CREATED: 'NEW_REQUEST', RESOLVED: 'SOLVED', REOPENED: 'REOPENED' }

/**
 * The messages with the chat's lines among them, placed as the backend places them in the person's chat
 * (SupportChat.turns): a solve below the answer it came with; a reopen or a new request above the message that made it.
 * @param hasOlder messages before these aren't shown: neither is a line from before them
 * @param newRequest say where this request began (they have others)
 */
export function withLines(messages: TicketMessage[], events: TicketEvent[], hasOlder: boolean, newRequest: boolean): Row[] {
  const from = messages.length > 0 ? Date.parse(messages[0].at) : 0
  const lines = events
    .map((e, i) => ({ key: `${e.event}-${e.at}-${i}`, type: LINES[e.event], by: e.actor, at: e.at }))
    .filter((l) => l.type !== undefined && (l.type !== 'NEW_REQUEST' || newRequest) && (!hasOlder || Date.parse(l.at) >= from))
  const above = new Map<number | null, ChatLine[]>()
  for (const l of lines) {
    const at = Date.parse(l.at)
    const next = messages.find((m) => (l.type === 'SOLVED' ? Date.parse(m.at) > at : Date.parse(m.at) >= at))
    const seq = next?.seq ?? null
    above.set(seq, [...(above.get(seq) ?? []), l])
  }
  const rows: Row[] = []
  for (const message of messages) {
    for (const line of above.get(message.seq) ?? []) rows.push({ line })
    rows.push({ message })
  }
  for (const line of above.get(null) ?? []) rows.push({ line })
  return rows
}

/** The quick choice in the words of the app they tapped it in (the backend titles a message without words by it). */
export function topicText(topic: SupportTopic | null | undefined, source: TicketSource): string | null {
  if (topic === 'BOOKING') return source === 'PARTNER' ? 'A booking' : 'My booking'
  if (topic === 'SALON_PROBLEM') return 'Problem with a salon'
  if (topic === 'MY_SALON') return 'My salon or plan'
  if (topic === 'OTHER') return 'Something else'
  return null
}

/** Where a visit stands, in plain words. */
export const VISIT_STATUS: Record<string, string> = {
  CONFIRMED: 'Booked, not started',
  IN_SERVICE: 'Started, not finished',
  COMPLETED: 'Finished',
  CANCELLED_BY_CUSTOMER: 'Cancelled by the customer',
  CANCELLED_BY_SALON: 'Cancelled by the salon',
  NO_SHOW: "Marked as didn't come",
}

/** The same for one visit: a missed booking whose customer came late was closed, but the salon cancelled nothing. */
export function cantFindText(c: CantFind): string {
  const moved = c.tappedFor && c.movedAt ? ` Tapped it for ${timeIst(c.tappedFor)}, then moved the booking to ${timeIst(c.movedAt)}.` : ''
  // Moved to a later time: nothing was sent for that one
  if (!c.sentAt) return moved ? moved.trim() : "They didn't tap it."
  const seen = c.seenAt ? `The salon had it on a screen at ${timeIst(c.seenAt)}.` : "It wasn't on any screen of the salon."
  const answer = c.answer
    ? `${c.answeredBy ?? 'Somebody'} answered "${c.answer === 'COMING_OUT' ? "I'm coming out" : 'I will call'}"${c.answeredAt ? ` at ${timeIst(c.answeredAt)}` : ''}.`
    : c.nobodyAnswered
      ? 'Nobody answered.'
      : 'No answer yet.'
  return `Sent at ${timeIst(c.sentAt)}. ${seen} ${answer}${moved}`
}

export function visitStatusText(v: Pick<SupportVisit, 'status' | 'cancelReasonCode'>): string {
  if (v.cancelReasonCode === 'CAME_LATE') return 'Came late, added as a walk-in'
  return VISIT_STATUS[v.status] ?? v.status
}

/** "41 min late", "1 h 5 min late": from 5 minutes after the booked time; null when it started by then. */
export function lateText(startsAt: string, startedAt: string): string | null {
  const min = Math.floor((Date.parse(startedAt) - Date.parse(startsAt)) / 60_000)
  if (min < 5) return null
  return min < 60 ? `${min} min late` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''} late`
}

/** The name over support's messages in the person's chat: "Clozest support · Meena" (only the first name). */
export function shownAs(name: string | null): string {
  const first = name?.trim().split(/\s+/)[0]
  return first ? `Clozest support · ${first}` : 'Clozest support'
}

/** 21 → "0:21", 125 → "2:05". */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** 21 → "21 seconds", 125 → "2 minutes 5 seconds" (read out). */
export function lengthWords(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  const m = Math.floor(s / 60)
  const parts = [m > 0 ? `${m} ${m === 1 ? 'minute' : 'minutes'}` : '', s % 60 > 0 || m === 0 ? `${s % 60} ${s % 60 === 1 ? 'second' : 'seconds'}` : '']
  return parts.filter(Boolean).join(' ')
}
