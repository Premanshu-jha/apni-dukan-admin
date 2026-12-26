import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { keys, useCardChecks, useCheckCounts, useLandlines, usePageWords, usePriceNotes, useReportedCards, useTicketCounts, useTicketList, useWomenStaff, useWorkPhotos } from '../../api/admin'
import { isApiError } from '../../api/errors'
import { dueItems } from './due'

/** The counts tell when something changed; a list itself is read again this often at most, for what a count can't tell. */
const LISTS_MS = 5 * 60_000

/** What the start page needs of a query. */
interface Read {
  isPending: boolean
  isError: boolean
  data: unknown
  error: unknown
  isFetchNextPageError?: boolean
  refetch: () => unknown
}

/** An older backend has no such call: nothing to say about it. */
const older = (q: Read) => isApiError(q.error) && q.error.status === 404

/** Reads a list again when its count changed, so the lists need no quick timer of their own. */
function useAgainWhen(count: number | undefined, key: readonly unknown[]) {
  const qc = useQueryClient()
  const last = useRef(count)
  useEffect(() => {
    if (last.current !== undefined && count !== undefined && count !== last.current && count > 0) void qc.invalidateQueries({ queryKey: key })
    last.current = count ?? last.current
  }, [count, key, qc])
}

const OVERDUE = keys.ticketList('OVERDUE', null)
const DUE_SOON = keys.ticketList('DUE_SOON', null)
const TO_TELL = keys.ticketList('TO_TELL', null)
const PHOTOS = keys.checkList('photos')
const WORDS = keys.checkList('words')
const WOMEN = keys.checkList('women')
const NUMBERS = keys.checkList('numbers')

/**
 * What is due, across tickets and salon checks (super admins). Two small counts are read every 30 seconds; a list only while
 * its count says something is in it, and again when that count changes. `unread`: the names of what couldn't be read, so an
 * empty page never looks like nothing is due.
 */
export function useDue() {
  const ticketCounts = useTicketCounts(true)
  const checkCounts = useCheckCounts()
  const t = ticketCounts.data
  const c = checkCounts.data
  const on = (n: number | undefined) => ({ enabled: (n ?? 0) > 0, every: LISTS_MS })
  const overdue = useTicketList('OVERDUE', null, false, on(t?.overdue))
  const dueSoon = useTicketList('DUE_SOON', null, false, on(t?.dueSoon))
  const toTell = useTicketList('TO_TELL', null, false, on(t?.toTell))
  const photos = useWorkPhotos('photos', on(c?.photos))
  const words = usePageWords(on(c?.words))
  const women = useWomenStaff(on(c?.womenStaff))
  const numbers = useLandlines(on(c?.numbers))
  const notes = usePriceNotes(1, true, LISTS_MS)
  const cards = useReportedCards(true, 1, LISTS_MS)
  const cardChecks = useCardChecks(true, LISTS_MS)
  useAgainWhen(t?.overdue, OVERDUE)
  useAgainWhen(t?.dueSoon, DUE_SOON)
  useAgainWhen(t?.toTell, TO_TELL)
  useAgainWhen(c?.photos, PHOTOS)
  useAgainWhen(c?.words, WORDS)
  useAgainWhen(c?.womenStaff, WOMEN)
  useAgainWhen(c?.numbers, NUMBERS)

  // A list whose count went to 0 is no longer asked for: what it held before isn't due any more
  const shown = <T,>(q: { data: T | undefined }, n: number | undefined) => ((n ?? 0) > 0 ? q.data : undefined)
  const rows = (q: typeof overdue, n: number | undefined) => shown(q, n)?.pages.flat() ?? []
  const items = dueItems({
    tickets: [...rows(overdue, t?.overdue), ...rows(dueSoon, t?.dueSoon), ...rows(toTell, t?.toTell)],
    photos: shown(photos, c?.photos),
    words: shown(words, c?.words),
    women: shown(women, c?.womenStaff),
    numbers: shown(numbers, c?.numbers),
    notes: notes.data?.notes,
  })

  const parts: Array<{ name: string; q: Read; asked: boolean }> = [
    { name: 'Tickets', q: ticketCounts, asked: true },
    { name: 'Overdue tickets', q: overdue, asked: (t?.overdue ?? 0) > 0 },
    { name: 'Tickets due soon', q: dueSoon, asked: (t?.dueSoon ?? 0) > 0 },
    { name: 'Tell them yourself', q: toTell, asked: (t?.toTell ?? 0) > 0 },
    { name: 'Salon checks', q: checkCounts, asked: true },
    { name: 'Photos', q: photos, asked: (c?.photos ?? 0) > 0 },
    { name: 'Words', q: words, asked: (c?.words ?? 0) > 0 },
    { name: 'Women staff', q: women, asked: (c?.womenStaff ?? 0) > 0 },
    { name: 'Numbers', q: numbers, asked: (c?.numbers ?? 0) > 0 },
    { name: 'Price groups', q: notes, asked: true },
    { name: 'Salon cards', q: cards, asked: true },
    { name: 'Cards to decide', q: cardChecks, asked: true },
  ].filter((p) => p.asked && !older(p.q))
  const failed = parts.filter((p) => p.q.isError && !p.q.isFetchNextPageError)
  return {
    items,
    pending: parts.some((p) => p.q.isPending),
    unread: failed.map((p) => p.name),
    /** Something on screen is from before the failure. */
    old: failed.some((p) => p.q.data !== undefined),
    retry: () => failed.forEach((p) => void p.q.refetch()),
    /** Lists longer than the first 50 (tickets come by newest message, so a later page can hold a sooner one). */
    longer: [overdue, dueSoon].some((q, i) => ([t?.overdue, t?.dueSoon][i] ?? 0) > 0 && q.hasNextPage),
    answer: (t?.mineOpen ?? 0) + (t?.unassigned ?? 0),
    paidMore: c?.prices ?? 0,
    cards: (cards.data?.total ?? 0) + (cardChecks.data?.checks.length ?? 0),
  }
}
