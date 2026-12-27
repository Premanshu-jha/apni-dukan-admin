import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { adminApi, keys, useOlderMessages, useTicket, useTicketShopPlan, useTicketStats, useAway, useWhatsAppHealth } from '../../api/admin'
import { ApiError, explain, isApiError, isNetwork } from '../../api/errors'
import type { RequesterShop, SupportVisit, TicketDetail as Detail, WhatsAppDelivery } from '../../api/types'
import { useAdmin } from '../../app/guards'
import { Banner, Button, Card, EmptyState, ErrorState, Loading, Page, Pill, Sheet, TextArea } from '../../components/ui'
import { readsText } from '../../lib/labels'
import { isSuperAdmin } from '../../lib/roles'
import { storage } from '../../lib/storage'
import { dateTimeIst, timeIst } from '../../lib/time'
import { UNDO_MS, useUndoable } from '../../lib/undoable'
import { AttachIconButton, AttachmentPicker, MessageFiles, useAttachments, type ShownFile } from './Attach'
import { callbackDueBy, DELIVERY_LABELS, deliveryProblem, draftKey, EVENT_LABELS, SOURCE_LABELS, STATUS_LABELS, STATUS_TONES } from './labels'
import { Due, ReopenedLine } from './TicketList'
import { lateText, nextKept, shownAs, shownMessages, startKept, topicText, cantFindText, visitStatusText, withLines, type ChatLine } from './thread'
import { clearTicketNotifications } from '../../api/push'
import { screenName } from './screens'
import { CopyButton } from '../../components/CopyButton'
import { FIRST_ANSWER, mapUrl, placeOf, TELL_ME_ABOUT } from './tellMe'
import { WalkInNumberSheet } from './WalkInNumbers'
import { AccountDeletionSheet } from './AccountDeletion'
import { LOCK_ASK } from '../cards/words'
import { ActSheet } from '../checks/ActSheet'
import { ProcedureLink } from '../../components/Photo'
import { planSummary, shopRoleText } from './shopPlan'
import { CallbackDue } from './CallbacksWaiting'

/** The manual acknowledgement's languages, on its Copy buttons. */
const ACK_LANGUAGE_NAMES: Record<string, string> = { en: 'English', hi: 'Hindi', te: 'Telugu', kn: 'Kannada', mr: 'Marathi', ta: 'Tamil' }

/** Longest reply the backend takes (TicketService.REPLY_MAX). */
const REPLY_MAX = 5000
/** Who wrote, in words, when the server says they signed in with a salon's account; and the way to that salon's page. */
function WroteFrom({ shop, number }: { shop: RequesterShop; number: string }) {
  const who = shop.role === 'OWNER' ? 'the owner of' : shop.role === 'HELPER' ? 'a helper at' : 'on the staff of'
  return (
    <div className="flex flex-col gap-1 border-t border-line pt-2 text-sm" data-testid="wrote-from">
      <p className="[overflow-wrap:anywhere]">
        Signed in when they wrote: <strong>{who} {shop.salonName}</strong> (salon {shop.shopCode}).
        {shop.role === 'OWNER' ? '' : " Not the owner: their word isn't enough to take the number off."}
      </p>
      <Link to={`/salon-checks/salon/${encodeURIComponent(shop.shopId)}`} state={{ asker: { number, role: shop.role } }} className="min-h-11 py-2 text-link underline">
        Number and page of salon {shop.shopCode}
      </Link>
    </div>
  )
}

/** A "Tell me when one opens" request: what to do on it, and the place on the map while it is still there. */
function TellMeSteps({ messages, status }: { messages: Detail['messages']; status: Detail['ticket']['status'] }) {
  if (!messages.some((m) => m.about === TELL_ME_ABOUT)) return null
  if (status === 'RESOLVED') {
    return (
      <Banner>
        Tell me when one opens: they were told, or it ended by itself. The place is erased, so don&apos;t ask for it or write it here.
      </Banner>
    )
  }
  const place = placeOf(messages.filter((m) => m.direction === 'IN').map((m) => m.body).join('\n'))
  return (
    <Banner>
      <span className="flex flex-col items-start gap-1">
        <span>
          <strong>Tell me when one opens.</strong> A salon opened near them? Look at the map first (the place is erased once they are told), write, then tap{' '}
          <strong>Send &amp; resolve</strong>. &quot;Send reply&quot; leaves them on the list. Don&apos;t write their address in your answer.
        </span>
        {place && (
          <a href={mapUrl(place)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-link underline">
            See the place on the map
          </a>
        )}
        {status === 'OPEN' && (
          <>
            <span>No salon yet? Send reply with: "{FIRST_ANSWER}"</span>
            <CopyButton text={FIRST_ANSWER} label="Copy the first answer" />
          </>
        )}
      </span>
    </Banner>
  )
}

/** Answers that mean the ticket on screen is out of date: read it again. */
const STALE_CODES = ['NEW_MESSAGE', 'NOT_YOURS', 'REQUESTER_GONE', 'TICKET_CHANGED', 'WHATSAPP_OFF', 'NOT_FAILED', 'RECIPIENT_CHANGED', 'WHATSAPP_OPTED_OUT']

/** The length the backend counts (MessageText.clean): spaces before line breaks dropped, at most 2 empty lines. */
function cleanedLength(text: string): number {
  return text.replace(/\r\n?/g, '\n').replace(/[ \t ]+\n/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim().length
}

/** A 404 (or 400 for an address that isn't a ticket id): gone, moved away, or never there. */
function isGone(e: unknown): boolean {
  return e instanceof ApiError && (e.status === 404 || e.status === 400)
}

/**
 * /tickets/:id: who asked (their account, business and latest bookings; the WhatsApp number they wrote from, or the
 * phone an email gave), the conversation, and the reply box, which says how the reply reaches them (the backend's
 * replyVia): on WhatsApp (files as WhatsApp photos, videos and documents), by email, in their app, or not at all from
 * here (BY_HAND: support emails or calls them, and the reply is kept on the ticket). "Send & resolve" also resolves
 * it. A super admin can move it to someone else. What is typed is kept in this browser (per person) until it is sent,
 * so leaving the page or a refusal never loses it.
 */
/** Where the arrow goes: the list (with its view or search) the ticket was opened from, else all tickets. */
function useBackTo(): string {
  const state = useLocation().state as { back?: unknown } | null
  return typeof state?.back === 'string' && (state.back === '/' || state.back.startsWith('/tickets') || state.back.startsWith('/shops/')) ? state.back : '/tickets'
}

export function TicketDetail() {
  const backTo = useBackTo()
  const { id = '' } = useParams()
  const me = useAdmin()
  const ticket = useTicket(id)
  if (ticket.isPending) return <Page back={backTo} title="Ticket"><Loading /></Page>
  // Gone even with an older copy on screen: it was given to someone else (or never existed)
  if (ticket.isError && isGone(ticket.error)) {
    return (
      <Page back={backTo} title="Ticket">
        {isSuperAdmin(me.adminRole) ? (
          <EmptyState title="Ticket not found" body="Check the link, or find it in the tickets list." />
        ) : (
          <EmptyState title="This ticket isn't yours" body="It was given to someone else, or the link is wrong." />
        )}
      </Page>
    )
  }
  if (ticket.isError && !ticket.data) {
    return (
      <Page back={backTo} title="Ticket">
        <ErrorState message={explain(ticket.error)} onRetry={() => void ticket.refetch()} />
      </Page>
    )
  }
  // One per ticket: a Called them still in its 5 s (useUndoable) is sent for its own ticket before another shows
  return <Loaded key={ticket.data!.ticket.id} d={ticket.data!} stale={ticket.isError} refetch={() => void ticket.refetch()} />
}

function Loaded({ d, stale, refetch }: { d: Detail; stale: boolean; refetch: () => void }) {
  const backTo = useBackTo()
  // Just made by hand, or an email just added to it (NewFromEmail): say so once
  const navState = useLocation().state as { made?: unknown; added?: unknown } | null
  const made = navState?.made
  const added = navState?.added
  const me = useAdmin()
  const qc = useQueryClient()
  const superAdmin = isSuperAdmin(me.adminRole)
  const t = d.ticket
  const key = draftKey(me.userId, t.id)
  const [text, setText] = useState(() => storage.get(key) ?? '')
  const files = useAttachments()
  const [busy, setBusy] = useState<'reply' | 'resolve' | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [notice, setNotice] = useState<string | null>(() =>
    typeof made === 'string' ? `Ticket ${made} made. It's yours.` : typeof added === 'string' ? added : null,
  )
  const [acking, setAcking] = useState(false)
  const [copied, setCopied] = useState<{ language: string; ok: boolean } | null>(null)
  // Close without reply: what they had read when the sheet opened (a message arriving meanwhile must stop it)
  const [closing, setClosing] = useState<number | null>(null)
  const [moving, setMoving] = useState(false)
  // "Move to a new ticket": the message (its seq) the sheet asks about
  const [splitting, setSplitting] = useState<number | null>(null)
  // A picture or file to lock away, and those locked from here: an older message kept on screen isn't read again
  const [locking, setLocking] = useState<ShownFile | null>(null)
  const [lockedIds, setLockedIds] = useState<string[]>([])
  const navigate = useNavigate()
  // The newest 100 come with the ticket; "Show older messages" asks for the ones before. What the newest 100 leave
  // behind while the ticket stays open is kept, so nothing goes from the screen
  const [kept, setKept] = useState(() => startKept(d.messages, d.olderMessages ?? false))
  const [olderFrom, setOlderFrom] = useState<number | null>(null)
  if (kept.window !== d.messages) {
    const next = nextKept(kept, d.messages, d.olderMessages ?? false)
    setKept(next)
    if (next.broken !== kept.broken) setOlderFrom(null)
  }
  const older = useOlderMessages(t.id, olderFrom)
  const messages = shownMessages((older.data?.pages ?? []).flatMap((p) => p.messages), kept)
  const hasOlder = older.data ? older.hasNextPage : kept.leftHasOlder
  // The first message of theirs: the ticket began with it, so it stays (the backend's FIRST_MESSAGE)
  const firstIn = messages.find((m) => m.direction === 'IN')?.seq
  // A new request in a chat that had others: the person's chat says where it began
  const rows = withLines(messages, d.events, hasOlder, (t.source === 'CUSTOMER' || t.source === 'PARTNER') && d.earlierTickets > 0)
  const topic = topicText(t.topic, t.source)
  // The visit they picked last, on the messages shown
  const visit = [...messages].reverse().find((m) => m.visit)?.visit ?? null
  // Their chat in the app shows every reply to someone with an account, whatever else it goes by
  const inChat = d.requesterId !== null
  // Opening it marks it read on the backend: the lists read it again when shown, so "New message" goes there too
  const newestSeq = d.messages.length > 0 ? d.messages[d.messages.length - 1].seq : 0
  useEffect(() => {
    void qc.invalidateQueries({ queryKey: keys.tickets, refetchType: 'none' })
    void clearTicketNotifications(t.id)
  }, [qc, t.id, newestSeq])
  const below = useNewBelow(d.lastIncomingSeq)
  const keepPlace = useRef<{ seq: number; top: number } | null>(null)
  const firstShown = messages[0]?.seq
  // Older messages came in above: what was on screen stays where it was, with the focus on it
  useLayoutEffect(() => {
    const was = keepPlace.current
    if (!was || firstShown === undefined || firstShown >= was.seq) return
    keepPlace.current = null
    const el = document.getElementById(messageId(was.seq))
    if (!el) return
    window.scrollBy(0, el.getBoundingClientRect().top - was.top)
    el.focus({ preventScroll: true })
  }, [firstShown])

  function showOlder() {
    if (firstShown === undefined || older.isLoading || older.isFetchingNextPage) return
    keepPlace.current = { seq: firstShown, top: document.getElementById(messageId(firstShown))?.getBoundingClientRect().top ?? 0 }
    if (olderFrom === null) setOlderFrom(firstShown)
    else if (older.data) void older.fetchNextPage()
    else void older.refetch()
  }
  // The last message of theirs this person has seen: one arriving (the 30 s re-read) while they type is read first
  const [seen, setSeen] = useState(d.lastIncomingSeq)
  const unread = d.lastIncomingSeq > seen
  const sending = useRef(false)
  const [reopening, setReopening] = useState(false)
  const [retrying, setRetrying] = useState<string | null>(null)
  // Try again while offline: its own words (not the reply box's "your reply is kept here")
  const [retryOffline, setRetryOffline] = useState(false)
  const [forgetting, setForgetting] = useState(false)
  const [calling, setCalling] = useState<'called' | 'no-answer' | null>(null)
  // Called them / No answer wait 5 s with Undo, as on Call-backs waiting (Deepak): the backend can't take them back
  const undoable = useUndoable()
  const callWaiting = undoable.waiting as 'called' | 'no-answer' | null
  // Support's read-only summary of the person's salon plan (backend e42a052); nothing when they work in no salon
  const shopPlan = useTicketShopPlan(t.id)
  // The number a call-back goes to: their sign-in number, from the Account section
  const signInPhone = d.profile.flatMap((x) => x.lines).find((l) => l.startsWith('Phone: '))?.slice(7) ?? null
  // M11: "Delete a walk-in's number" is open
  const [walkIn, setWalkIn] = useState(false)
  // M13: "Delete their account" is open
  const [deletingAccount, setDeletingAccount] = useState(false)
  // The reply box in use: focused (or typed in, or files added). Until then it is one line, without its notes
  const [composeOpen, setComposeOpen] = useState(false)
  const [optBusy, setOptBusy] = useState(false)
  const health = useWhatsAppHealth()

  /** A WhatsApp message that wasn't delivered (or expired): send it again. */
  async function retry(delivery: WhatsAppDelivery) {
    setRetrying(delivery.id)
    setError(null)
    setNotice(null)
    setRetryOffline(false)
    try {
      took(await adminApi.retryWhatsApp(t.id, delivery.id))
      setNotice('Sending it again on WhatsApp.')
    } catch (e) {
      if (isNetwork(e)) setRetryOffline(true)
      else setError(e)
      if (e instanceof ApiError && STALE_CODES.includes(e.code)) refetch()
    } finally {
      setRetrying(null)
    }
  }

  /** "Don't WhatsApp" on their number, or allowed again. */
  async function setOptOut(optOut: boolean) {
    setOptBusy(true)
    setError(null)
    setNotice(null)
    try {
      took(await adminApi.setWhatsAppOptOut(t.id, optOut))
      setNotice(optOut ? "Marked \"Don't WhatsApp\". Replies go only in their app, or call them." : 'WhatsApp allowed again.')
    } catch (e) {
      setError(e)
    } finally {
      setOptBusy(false)
    }
  }

  /** "I've sent the acknowledgement": they got it from support by hand (email or a call). */
  async function acknowledged() {
    setAcking(true)
    setError(null)
    setNotice(null)
    try {
      took(await adminApi.acknowledgeTicket(t.id))
      setNotice('Marked acknowledged.')
    } catch (e) {
      setError(e)
      if (e instanceof ApiError && STALE_CODES.includes(e.code)) refetch()
    } finally {
      setAcking(false)
    }
  }

  /** Copies one acknowledgement text (by its key: language and email or call) to paste or read out. */
  async function copyAck(language: string, text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied({ language, ok: true })
    } catch {
      setCopied({ language, ok: false })
    }
  }

  /** Closed by mistake: open it again; nobody is emailed. */
  async function reopen() {
    setReopening(true)
    setError(null)
    setNotice(null)
    try {
      took(await adminApi.reopenTicket(t.id, d.version))
      setNotice('Opened again. Nobody was emailed.')
    } catch (e) {
      setError(e)
      if (e instanceof ApiError && STALE_CODES.includes(e.code)) refetch()
    } finally {
      setReopening(false)
    }
  }

  useEffect(() => {
    if (text.trim()) storage.set(key, text)
    else storage.remove(key)
  }, [text, key])

  // Nothing typed or attached yet: there is nothing to have missed, so the latest message counts as seen (a reply of
  // files alone is a reply too: their new message must be read first)
  const composing = text.trim() !== '' || files.items.length > 0
  const replyOpen = composeOpen || composing || unread
  useEffect(() => {
    if (!composing) setSeen(d.lastIncomingSeq)
  }, [d.lastIncomingSeq, composing])

  /**
   * A Pro owner's "Call me back": "Called them" (done), or "No answer" (a try nobody answered: it stays waiting). 409
   * WRONG_STATUS: someone marked it meanwhile.
   */
  function markLater(how: 'called' | 'no-answer') {
    if (calling || undoable.waiting) return
    if (!undoable.start(how, () => void markCalled(how))) return
    setNotice(null)
    setError(null)
    // The line with Undo takes focus: a second tap doesn't land on anything that acts
    requestAnimationFrame(() => document.getElementById('callback-waiting')?.focus())
  }

  function undoCall() {
    const how = callWaiting
    if (!undoable.undo()) return
    setNotice(how === 'called' ? 'Undone: not marked as called back.' : 'Undone: no try noted.')
  }

  async function markCalled(how: 'called' | 'no-answer' = 'called') {
    if (calling) return
    setCalling(how)
    setError(null)
    setNotice(null)
    try {
      took(await (how === 'called' ? adminApi.calledBack(t.id) : adminApi.noAnswer(t.id)))
      setNotice(how === 'called' ? 'Marked as called back.' : "Noted: they didn't answer. The call-back stays waiting: try again later, then tap Called them.")
      void qc.invalidateQueries({ queryKey: keys.callbacks })
    } catch (e) {
      if (isApiError(e, 'WRONG_STATUS')) {
        setNotice('Someone already marked this call-back as done. The ticket now shows it.')
        refetch()
      } else setError(e)
    } finally {
      setCalling(null)
    }
  }

  function took(next: Detail) {
    qc.setQueryData(keys.ticket(t.id), next)
    setSeen(next.lastIncomingSeq)
    void qc.invalidateQueries({ queryKey: keys.tickets })
  }

  async function send(resolve: boolean) {
    if (sending.current || !replyReady || unread) return
    sending.current = true
    setBusy(resolve ? 'resolve' : 'reply')
    setError(null)
    setNotice(null)
    try {
      const withFiles = files.fileIds.length > 0
      took(await adminApi.replyTicket(t.id, seen, text.trim(), resolve, files.fileIds))
      setText('')
      files.clear()
      if (via === 'BY_HAND') {
        setNotice(`${resolve ? 'Kept on the ticket and resolved' : 'Kept on the ticket'}. Now send it to them yourself: ${byHandWays}.`)
        return
      }
      const where =
        via === 'WHATSAPP'
          ? withFiles ? ' and the files on WhatsApp' : ' on WhatsApp'
          : via === 'APP'
            ? ' in their chat in the Clozest app'
            : inChat
              ? ` in their chat in the Clozest app, and by email${withFiles ? ' (the files are in the chat)' : ''}`
              : ' by email'
      setNotice(resolve ? `Sent and resolved. They get your reply${where}.` : `Sent. They get your reply${where}.`)
    } catch (e) {
      setError(e)
      if (e instanceof ApiError && STALE_CODES.includes(e.code)) refetch()
    } finally {
      sending.current = false
      setBusy(null)
    }
  }

  const length = cleanedLength(text)
  const tooLong = length > REPLY_MAX
  // With a file the words may be left out; a file still going up (or failed) holds Send
  const replyReady = !tooLong && !files.sending && !files.failed && (length > 0 || files.fileIds.length > 0)
  // Where a reply goes (an older backend doesn't say: by email when there is an address)
  const via = d.replyVia !== undefined ? d.replyVia : d.requesterEmail !== null ? 'EMAIL' : null
  const canReply = via !== null
  const wa = d.whatsapp ?? null
  const waFailed = wa ? [...wa.other, ...d.messages.flatMap((m) => m.whatsappDeliveries ?? [])].filter((x) => x.status === 'FAILED') : []
  const guestNumber = wa?.phone && d.requesterId === null
  const hasPhone = d.profile.some((s) => s.lines.some((l) => l.startsWith('Phone: ')))
  const fromEmail = t.source === 'EMAIL_MANUAL'
  // While the box is one line, how a reply will reach them when that isn't the usual (the full notes show when open)
  const closedNote =
    via === 'BY_HAND'
      ? 'Nothing is sent from here: you send it yourself.'
      : via === 'APP' && fromEmail
        ? 'Shown in their Clozest app; nothing is emailed.'
        : via === 'WHATSAPP' && wa && !wa.windowOpenUntil
          ? wa.templateReady
            ? `No WhatsApp from them in 24 hours: it sends "We replied to ${t.number}" first.`
            : 'No WhatsApp from them in 24 hours: your reply waits until they write again.'
          : null
  // 24 hours from when it came in (or was opened again); the backend says when (tellBy)
  const ackBy = dateTimeIst(t.tellBy ?? new Date(new Date(t.createdAt).getTime() + 24 * 60 * 60 * 1000).toISOString())
  // An email whose sender isn't proven got our ticket number only: the answer with their words is sent by hand
  const sendByHand = t.source === 'EMAIL' && t.notAcknowledged && (d.manualAck ?? []).length > 0
  // BY_HAND: how support reaches them themselves (the address, and the phone the email gave)
  const byHandWays = [d.requesterEmail ? `email ${d.requesterEmail}` : null, wa?.phone ? `call ${wa.phone}` : null].filter(Boolean).join(' or ') || 'email or call them'

  // Notices and refusals sit right above the buttons that caused them, not out of sight at the top
  const feedback = (
    <>
      {notice && <Banner tone="good">{notice}</Banner>}
      {retryOffline && <Banner tone="bad">You&apos;re offline: tap Try again when you&apos;re back.</Banner>}
      {error !== null && (
        <Banner tone="bad">{isNetwork(error) ? "You're offline. Your reply is kept here: send it again when you're back." : explain(error)}</Banner>
      )}
    </>
  )

  return (
    <Page
      back={backTo}
      title={t.number}
      footer={
        canReply ? (
          // A short phone keeps the reply box compact: tighter gaps, a smaller box, the paperclip beside Send. Until it is
          // used (focused, typed in, files added) the box is one line and its notes are hidden, so the pinned reply and
          // the tab bar don't take half a small screen (Ananya)
          <div
            className="flex flex-col gap-2 short:gap-1.5"
            onFocus={() => setComposeOpen(true)}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setComposeOpen(false)
            }}
          >
            {feedback}
            {unread && (
              <Banner tone="warn">
                They wrote again while you were typing: read it above.{' '}
                <button type="button" className="min-h-9 font-semibold underline" onClick={() => showMessage(d.lastIncomingSeq)}>
                  Show it
                </button>{' '}
                <button type="button" className="min-h-9 font-semibold underline" onClick={() => setSeen(d.lastIncomingSeq)}>
                  I've read it
                </button>
              </Banner>
            )}
            {!unread && below && <NewMessage from={t.requester} onShow={() => showMessage(d.lastIncomingSeq)} />}
            <TextArea
              id="ticket-reply"
              label={`${t.status === 'RESOLVED' ? 'Reply' : 'Your reply'} (${
                via === 'WHATSAPP' ? 'sent on WhatsApp' : via === 'APP' ? 'shown in their app' : via === 'BY_HAND' ? 'kept here: you send it yourself' : inChat ? 'shown in their app and emailed' : 'emailed to them'
              }${t.status === 'RESOLVED' ? '; opens it again' : ''})`}
              rows={replyOpen ? (text.trim() ? 4 : 2) : 1}
              inputClassName="short:max-h-[5.5rem] short:py-1.5"
              value={text}
              onChange={(e) => setText(e.target.value)}
              error={tooLong ? `At most ${REPLY_MAX} characters (now ${length}).` : undefined}
              placeholder={replyOpen ? "Hi, we've checked this and…" : 'Tap to write a reply'}
            />
            {/* Closed: the one delivery note that changes what support should expect, in a short line */}
            {!replyOpen && closedNote && (
              <p className="text-xs text-muted [overflow-wrap:anywhere]" data-testid="reply-closed-note">
                {closedNote}
              </p>
            )}
            {replyOpen && via === 'BY_HAND' && (
              <p className="text-xs text-muted [overflow-wrap:anywhere]">Nothing is sent from here: {byHandWays} yourself, and keep what you told them here.</p>
            )}
            {replyOpen && inChat && (
              <p className="text-xs text-muted [overflow-wrap:anywhere] short:hidden" data-testid="shown-as">
                In their chat it says: <strong className="font-semibold text-ink">{shownAs(me.name)}</strong>
                {via === 'APP' && fromEmail && '. They get a notification; nothing is emailed.'}
              </p>
            )}
            {replyOpen && via === 'WHATSAPP' && wa && (
              <p className="text-xs text-muted">
                {wa.windowOpenUntil
                  ? `Goes on WhatsApp as a normal message (until ${dateTimeIst(wa.windowOpenUntil)}). Photos up to 5 MB and MP4 videos up to 16 MB go as WhatsApp photos and videos, other files (up to 10 MB) as documents; bigger ones as ${d.requesterId ? '"open it in the app"' : 'a link that works for an hour'}.`
                  : wa.templateReady
                    ? `They haven't written on WhatsApp in the last 24 hours, so WhatsApp first sends "We replied to ${t.number}" with a Show reply button; your reply and files follow when they tap it or write.`
                    : "They haven't written on WhatsApp in the last 24 hours and no WhatsApp template is set up, so your reply waits until they write again."}
              </p>
            )}
            {d.requesterId !== null || via === 'WHATSAPP' ? (
              // Kept mounted while the box is one line (its file input is the paperclip's), only out of sight
              <div className={replyOpen ? '' : 'hidden'}>
                <AttachmentPicker a={files} id="reply-files" disabled={busy !== null} iconWhenShort />
              </div>
            ) : !replyOpen ? null : (
              <p className="text-xs text-muted">
                {fromEmail
                  ? "Files can't be sent from here: attach them to your own email to them."
                  : "They wrote by email and have no Clozest app, so files can't reach them: describe it in words."}
              </p>
            )}
            {files.sending && <p className="text-sm text-muted">Send works once the files have finished uploading.</p>}
            {files.failed && <p className="text-sm text-bad">A file didn't go up: try it again or remove it.</p>}
            {/* Wraps rather than widening the page (360 px with large text); shown once the box is in use */}
            <div className={`flex-wrap gap-2 ${replyOpen ? 'flex' : 'hidden'}`}>
              {(d.requesterId !== null || via === 'WHATSAPP') && <AttachIconButton a={files} id="reply-files" disabled={busy !== null} />}
              <Button variant="secondary" className="flex-1 whitespace-nowrap short:px-2" busy={busy === 'reply'} disabled={!replyReady || unread || busy !== null} onClick={() => void send(false)}>
                Send reply
              </Button>
              <Button className="flex-1 whitespace-nowrap short:px-2" busy={busy === 'resolve'} disabled={!replyReady || unread || busy !== null} onClick={() => void send(true)}>
                Send &amp; resolve
              </Button>
            </div>
          </div>
        ) : notice || error !== null || below ? (
          <div className="flex flex-col gap-2">
            {feedback}
            {below && <NewMessage from={t.requester} onShow={() => showMessage(d.lastIncomingSeq)} />}
          </div>
        ) : undefined
      }
    >
      {stale && <Banner tone="warn">Couldn't refresh this ticket just now. What you see may be out of date.</Banner>}
      <TellMeSteps messages={messages} status={t.status} />
      {sendByHand && (
        <section aria-labelledby="send-by-hand" className="flex flex-col gap-3 rounded-2xl border-2 border-bad bg-bad/10 p-4 text-sm">
          <h2 id="send-by-hand" className="text-lg font-semibold text-bad">
            Send this answer by hand
          </h2>
          <p className="font-semibold">Send it by {ackBy}: a complaint must be answered within 24 hours.</p>
          <p className="[overflow-wrap:anywhere]">
            {d.senderVerified
              ? 'Our automatic answer didn\'t reach them.'
              : 'Their address isn\'t proven, so our automatic reply gave the ticket number only, not what they wrote.'}{' '}
            Copy the text, send it from the support mailbox to <strong>{d.requesterEmail ?? 'their address'}</strong>, then tap “I sent it”. A reply typed
            below doesn't count.
            {!d.senderVerified && (
              <>
                {' '}
                <strong>Not proven: this may be somebody else's address. Their words aren't in it.</strong> When they answer yes, send the copy as an ordinary reply,
                but only if their answer has the ticket number in it.
              </>
            )}
          </p>
          {(d.manualAck ?? []).map((a) => {
            const lang = (d.manualAck ?? []).length > 1 ? ` (${ACK_LANGUAGE_NAMES[a.language] ?? a.language})` : ''
            const key = `${a.language}-email`
            return (
              <div key={a.language} className="flex flex-col gap-2 rounded-xl border border-line bg-raised p-3">
                <p className="whitespace-pre-wrap [overflow-wrap:anywhere]" lang={a.language} data-testid={`manual-ack-${a.language}`}>
                  {a.text}
                </p>
                <Button variant="secondary" className="self-start text-sm" onClick={() => void copyAck(key, a.text)}>
                  {copied?.language === key ? (copied.ok ? 'Copied' : "Couldn't copy: select the text and copy it") : `Copy the text${lang}`}
                </Button>
              </div>
            )
          })}
          {error !== null && <Banner tone="bad">{isNetwork(error) ? "You're offline, so it may not be marked. Tap “I sent it” again when you're back." : explain(error)}</Banner>}
          <Button variant="secondary" className="border-2 border-bad font-semibold" busy={acking} onClick={() => void acknowledged()}>
            I sent it
          </Button>
        </section>
      )}
      {!d.senderVerified && (
        <Banner tone="warn">
          We couldn't prove this email came from {d.requesterEmail ?? 'them'}: it may be from someone else. Don't change
          anything for them or share details until you've confirmed who it is.
        </Banner>
      )}
      {via === 'BY_HAND' && (
        <Banner tone="warn">Nothing reaches them from here: answer them yourself ({byHandWays}), then keep your answer on the ticket.</Banner>
      )}
      {d.emailsFailed > 0 && (
        <Banner tone="bad">
          {d.emailsFailed === 1 ? 'One of our emails' : `${d.emailsFailed} of our emails`} to them couldn't be sent. Reach them another way
          {hasPhone ? ' (their phone is below)' : ''}.
        </Banner>
      )}
      {d.emailsWaiting > 0 && <Banner tone="info">An email to them is on its way.</Banner>}
      {wa && health.data?.disconnectedAt && (
        <Banner tone="bad">WhatsApp disconnected: open the WhatsApp Business app on the support phone and reconnect. Replies wait until then.</Banner>
      )}
      {waFailed.length > 0 && (
        <Banner tone="bad">
          {waFailed.length === 1 ? "One WhatsApp message to them wasn't delivered" : `${waFailed.length} WhatsApp messages to them weren't delivered`}. Use
          Try again below {waFailed.length === 1 ? 'it' : 'each'}{wa?.phone ? `, or call ${wa.phone}` : ''}.
        </Banner>
      )}
      {wa?.other
        .filter((x) => x.status === 'FAILED')
        .map((x) => (
          <Delivery key={x.id} x={x} label='"Got it" message' templateReady={wa?.templateReady ?? true} busy={retrying === x.id} onRetry={() => void retry(x)} />
        ))}
      {!canReply &&
        (guestNumber && wa?.optedOut ? (
          <Banner tone="warn">They asked not to get WhatsApp messages from us and have no Clozest app: call them on {wa.phone}.</Banner>
        ) : guestNumber ? (
          <Banner tone="warn">They wrote on WhatsApp, which is switched off on the server, so a reply can't reach them. Call them on {wa?.phone}.</Banner>
        ) : (
          <Banner tone="warn">They deleted their account, so there's no address to reply to. Close the ticket when you're done.</Banner>
        ))}

      <Card className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Pill tone={STATUS_TONES[t.status]}>{STATUS_LABELS[t.status]}</Pill>
          {t.pro && <Pill tone="brand">Pro</Pill>}
          <span className="text-sm text-muted">
            {SOURCE_LABELS[t.source]} · {fromEmail ? `Came in ${dateTimeIst(t.createdAt)}` : dateTimeIst(t.createdAt)}
          </span>
        </div>
        {topic && topic !== t.subject && <p className="text-sm font-semibold text-warn">{topic}</p>}
        <h2 className="text-lg font-semibold [overflow-wrap:anywhere]">{t.subject}</h2>
        {t.reopenedAt && <ReopenedLine reopenedAt={t.reopenedAt} createdAt={t.createdAt} />}
        {t.callbackAt && (
          <CallBack
            askedAt={t.callbackAt}
            dueAt={t.callbackDueAt ?? callbackDueBy(t.callbackAt)}
            doneAt={t.callbackDoneAt ?? null}
            phone={signInPhone}
            busy={calling}
            waiting={callWaiting}
            onCalled={() => markLater('called')}
            onNoAnswer={() => markLater('no-answer')}
            onUndo={undoCall}
          />
        )}
        {(t.dueBy || t.notAcknowledged) && (
          <p className="flex flex-wrap items-center gap-2 text-sm">
            {t.dueBy && <Due dueBy={t.dueBy} now={Date.now()} />}
            {t.notAcknowledged && (
              <Pill tone="warn">
                {sendByHand
                  ? `Not acknowledged: send it by hand by ${ackBy}`
                  : fromEmail && via !== 'WHATSAPP'
                    ? `Not acknowledged: send the acknowledgement by ${ackBy}`
                    : 'Not acknowledged: our "we\'ve got it" didn\'t reach them'}
              </Pill>
            )}
          </p>
        )}
        {!sendByHand && t.notAcknowledged && via === 'BY_HAND' && (d.manualAck ?? []).length > 0 && (
          <div className="flex flex-col gap-2 rounded-xl border border-line bg-raised p-3 text-sm">
            <p className="font-medium">Acknowledgement to send them: by email from the inbox, or for a call or a letter</p>
            {(d.manualAck ?? []).flatMap((a) => {
              const lang = (d.manualAck ?? []).length > 1 ? ` (${ACK_LANGUAGE_NAMES[a.language] ?? a.language})` : ''
              // The call/letter text never says "reply to this email" (an older backend sends none)
              const texts: { key: string; label: string; body: string; testId: string }[] = [
                { key: `${a.language}-email`, label: `Copy for an email${lang}`, body: a.text, testId: `manual-ack-${a.language}` },
                ...(a.callText ? [{ key: `${a.language}-call`, label: `Copy for a call or letter${lang}`, body: a.callText, testId: `manual-ack-call-${a.language}` }] : []),
              ]
              return texts.map((x) => (
                <div key={x.key} className="flex flex-col gap-1">
                  <p className="whitespace-pre-wrap [overflow-wrap:anywhere]" lang={a.language} data-testid={x.testId}>
                    {x.body}
                  </p>
                  <Button variant="secondary" className="self-start text-sm" onClick={() => void copyAck(x.key, x.body)}>
                    {copied?.language === x.key ? (copied.ok ? 'Copied' : "Couldn't copy: select the text and copy it") : x.label}
                  </Button>
                </div>
              ))
            })}
          </div>
        )}
        {/* Only where nothing reaches them from here: elsewhere the backend's own "Got it" clears it */}
        {!sendByHand && t.notAcknowledged && via === 'BY_HAND' && (
          <Button variant="secondary" className="text-sm" busy={acking} onClick={() => void acknowledged()}>
            I&apos;ve sent the acknowledgement
          </Button>
        )}
        <p className="text-sm text-muted">
          With: <span className="text-ink">{t.assigneeName ?? 'Unassigned'}</span>
          {t.assigneeId === me.userId && ' (you)'}
        </p>
        <div className="flex flex-wrap gap-2">
          {superAdmin && (
            <Button variant="secondary" className="flex-1 text-sm" onClick={() => setMoving(true)}>
              Give to someone else
            </Button>
          )}
          {t.status !== 'RESOLVED' ? (
            <Button variant="secondary" className="flex-1 text-sm" onClick={() => setClosing(seen)}>
              Close without reply
            </Button>
          ) : (
            <Button variant="secondary" className="flex-1 text-sm" busy={reopening} onClick={() => void reopen()}>
              Open again (no email)
            </Button>
          )}
        </div>
      </Card>

      {visit && <VisitCard visit={visit} canOpen={superAdmin} />}

      <Card className="flex flex-col gap-2">
        <h2 className="flex flex-wrap items-center gap-2 font-semibold">
          Who asked
          {d.matchedByWhatsApp && <Pill tone="warn">{fromEmail ? 'Matched by the phone number typed in only' : 'Matched by WhatsApp number only'}</Pill>}
        </h2>
        <p className="[overflow-wrap:anywhere]">
          <strong>{t.requester}</strong>
          {d.requesterEmail && <span className="text-muted"> · {d.requesterEmail}</span>}
        </p>
        {wa?.phone && (
          <p className="text-sm">
            {fromEmail ? 'Phone (typed in)' : 'WhatsApp'}:{' '}
            <a className="text-link underline" href={`tel:+${wa.phone.replace(/\D/g, '')}`}>
              {wa.phone}
            </a>
            {fromEmail && d.phoneConfirmed === false ? (
              <span className="text-muted"> · not confirmed as theirs: not linked to any account, and nothing is sent to it until it writes to us on WhatsApp naming {t.number}</span>
            ) : d.requesterId === null && (
              <span className="text-muted"> · no Clozest account uses this number{fromEmail ? '' : ' (the name is the one they set in WhatsApp)'}</span>
            )}
            {wa.optedOut && <span className="text-bad"> · asked not to get WhatsApp messages</span>}
          </p>
        )}
        {wa?.phone && (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" className="flex-1 text-sm" busy={optBusy} onClick={() => void setOptOut(!wa.optedOut)}>
              {wa.optedOut ? 'Allow WhatsApp again' : "Don't WhatsApp them"}
            </Button>
            {d.requesterId === null && (
              <Button variant="secondary" className="flex-1 text-sm" onClick={() => setForgetting(true)}>
                Forget this number
              </Button>
            )}
          </div>
        )}
        {readsText(d.requesterLanguage) && <p className="text-sm">{readsText(d.requesterLanguage)}</p>}
        {d.requesterId === null && d.requesterEmail && !wa?.phone && (
          <p className="text-sm text-muted">
            {fromEmail
              ? "Not matched to a Clozest account (an address typed in is never matched), so there's no profile to show."
              : d.senderVerified ? "No Clozest account uses this email, so there's no profile to show." : 'Not matched to an account: the sender is unproven.'}
          </p>
        )}
        {d.earlierTickets > 0 && d.requesterId && (
          <Link to={`/tickets?requester=${encodeURIComponent(d.requesterId)}`} className="text-sm text-link underline">
            {d.earlierTickets} other {d.earlierTickets === 1 ? 'ticket' : 'tickets'} from them
          </Link>
        )}
        {shopPlan.data && (
          <div className="flex flex-col gap-1 border-t border-line pt-2" data-testid="ticket-shop-plan">
            <h3 className="text-sm font-semibold text-muted">Their salon&apos;s plan</h3>
            <p className="text-sm [overflow-wrap:anywhere]">{shopRoleText(shopPlan.data)}</p>
            <p className="text-sm [overflow-wrap:anywhere]">{planSummary(shopPlan.data)}</p>
            <p className="text-xs text-muted">Read only. Payment questions you can't answer from this: give the ticket to a super admin.</p>
          </div>
        )}
        {d.requesterShop?.shopType === 'SALON' && <WroteFrom shop={d.requesterShop} number={t.number} />}
        {d.profile.map((s) => (
          <div key={s.title} className="flex flex-col gap-1 border-t border-line pt-2">
            <h3 className="text-sm font-semibold text-muted">{s.title}</h3>
            <ul className="flex flex-col gap-0.5 text-sm">
              {s.lines.map((l) => (
                <li key={l} className="[overflow-wrap:anywhere]">
                  {l.startsWith('Phone: ') ? (
                    <>
                      Phone:{' '}
                      <a className="text-link underline" href={`tel:+91${l.slice(7).replace(/\D/g, '')}`}>
                        {l.slice(7)}
                      </a>
                    </>
                  ) : (
                    l
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
        <div className="flex flex-col gap-2 border-t border-line pt-2">
          <p className="text-sm text-muted">Visited a salon as a walk-in and want their number deleted there?</p>
          <Button variant="secondary" className="text-sm" onClick={() => setWalkIn(true)}>
            Delete a walk-in&apos;s number
          </Button>
        </div>
        <div className="flex flex-col gap-2 border-t border-line pt-2">
          <p className="text-sm text-muted">Asked us to delete their whole Clozest account, without the app?</p>
          <Button variant="secondary" className="text-sm" onClick={() => setDeletingAccount(true)}>
            Delete their account
          </Button>
        </div>
      </Card>

      {/* No scroll anchoring: showOlder keeps the place itself, the same in every browser */}
      <section aria-label="Conversation" className="flex flex-col gap-2 [overflow-anchor:none]">
        {hasOlder && (
          <Button variant="secondary" className="text-sm" busy={older.isLoading || older.isFetchingNextPage} onClick={showOlder}>
            Show older messages
          </Button>
        )}
        {(older.isError || older.isFetchNextPageError) && (
          <p role="alert" className="text-sm text-bad">
            Couldn&apos;t load older messages: {explain(older.error)} Tap Show older messages to try again.
          </p>
        )}
        {messages.length > 8 && (
          <button type="button" className="min-h-11 self-center text-sm text-link underline" onClick={() => showMessage(messages[messages.length - 1].seq)}>
            Go to the newest message
          </button>
        )}
        {rows.map((row) => {
          if ('line' in row) return <Line key={row.line.key} line={row.line} number={t.number} />
          const m = row.message
          return (
          <div
            key={m.seq}
            id={messageId(m.seq)}
            tabIndex={-1}
            className={`flex scroll-mt-20 scroll-mb-80 flex-col gap-1 rounded-2xl border p-3 ${
              m.direction === 'OUT' ? 'ml-6 border-brand/40 bg-brand/10' : m.direction === 'NOTE' ? 'mx-3 border-dashed border-warn/50 bg-warn/5' : 'mr-6 border-line bg-surface'
            }`}
          >
            <p className="text-xs text-muted">
              {m.direction === 'NOTE'
                ? `Internal note by ${m.author} (not shown to them)`
                : m.direction === 'OUT' && !m.whatsapp ? `${m.author} (support)` : m.author}{' '}
              · {dateTimeIst(m.at)}
              {m.direction === 'OUT' && !m.whatsapp && inChat && ` · they see "${shownAs(m.author)}"`}
              {m.direction === 'IN' && m.senderVerified === false && ' · sender not proven'}
              {m.whatsapp && m.direction === 'IN' && ' · on WhatsApp'}
            </p>
            {m.visit && m.visit.bookingId !== visit?.bookingId && (
              <p className="text-sm text-muted [overflow-wrap:anywhere]">
                About: {m.visit.salonName}, {dateTimeIst(m.visit.startsAt)}
                {m.visit.bookingNo ? ` · ${m.visit.bookingNo}` : ''}
              </p>
            )}
            {m.about && <p className="text-sm text-muted [overflow-wrap:anywhere]">Opened from: {screenName(m.aboutApp ?? t.source, m.about)}</p>}
            {m.body && <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{m.body}</p>}
            <MessageFiles files={(m.files ?? []).map((f) => (lockedIds.includes(f.id) ? { ...f, removed: true, locked: true, url: null } : f))} covered={m.direction !== 'OUT'} onLock={setLocking} removedNote="removed (6 months after the ticket was resolved or last written on, or their account was deleted)" />
            {m.attachments > 0 && (
              <p className="text-xs text-muted">
                📎 {m.attachments} {(m.files ?? []).length > 0 ? 'more ' : ''}{m.attachments === 1 ? 'file' : 'files'} only in the email: open it in the support Gmail inbox.
              </p>
            )}
            {/* Only their own messages (an account's, or proven), never the first; an older backend: theirs, not the first */}
            {(m.movable ?? (m.direction === 'IN' && m.seq !== firstIn)) && (
              <button
                type="button"
                className="min-h-11 self-start text-sm text-link underline"
                onClick={() => {
                  setError(null)
                  setSplitting(m.seq)
                }}
              >
                Move to a new ticket
              </button>
            )}
            {(m.whatsappDeliveries ?? []).map((x) => (
              <Delivery
                key={x.id}
                x={x}
                label={x.kind === 'FILE' ? `WhatsApp file ${fileName(m.files ?? [], x.fileId)}` : 'WhatsApp'}
                templateReady={wa?.templateReady ?? true}
                busy={retrying === x.id}
                onRetry={() => void retry(x)}
              />
            ))}
          </div>
          )
        })}
      </section>

      <details className="rounded-2xl border border-line bg-surface p-3">
        <summary className="min-h-9 cursor-pointer font-semibold">History</summary>
        <ul className="mt-2 flex flex-col gap-1 text-sm">
          {d.events.map((e, i) => (
            <li key={i} className="[overflow-wrap:anywhere]">
              <span className="text-muted">{dateTimeIst(e.at)}</span> · {EVENT_LABELS[e.event] ?? e.event}
              {e.actor && ` by ${e.actor}`}
              {e.detail && `: ${e.detail}`}
            </li>
          ))}
        </ul>
      </details>

      {closing !== null && (
        <CloseSheet
          d={d}
          seen={closing}
          onClose={() => setClosing(null)}
          onStale={(e) => {
            // It changed meanwhile: the sheet goes, so what changed is in view before choosing again
            setClosing(null)
            setNotice(null)
            setError(e)
            refetch()
          }}
          onDone={(next) => {
            took(next)
            setClosing(null)
            setNotice('Closed. Nobody was emailed.')
          }}
        />
      )}
      {splitting !== null && (
        <SplitSheet
          d={d}
          messages={messages}
          seq={splitting}
          onClose={() => setSplitting(null)}
          onStale={(e) => {
            setSplitting(null)
            setNotice(null)
            setError(e)
            refetch()
          }}
          onDone={(made) => {
            setSplitting(null)
            void qc.invalidateQueries({ queryKey: keys.tickets })
            navigate(`/tickets/${made.ticket.id}`, {
              state: { back: backTo, added: `Moved to the new ticket ${made.ticket.number}. They are told its number.` },
            })
          }}
        />
      )}
      {locking && (
        <ActSheet
          title="Lock this away?"
          yes="Yes, lock it"
          danger
          onClose={() => setLocking(null)}
          onOver={() => {
            setLocking(null)
            setNotice('It was gone already.')
            refetch()
          }}
          run={async () => {
            const next = await adminApi.lockTicketFile(t.id, locking.id)
            setLockedIds((ids) => [...ids, locking.id])
            qc.setQueryData(keys.ticket(t.id), next)
            setLocking(null)
            setNotice('Locked away: nobody can open it any more.')
          }}
        >
          <p className="text-sm text-muted">{LOCK_ASK}</p>
          <p className="text-sm font-semibold">The email itself stays in Gmail. Don't open it.</p>
          <p className="text-sm text-muted">A copy sent on WhatsApp stays on WhatsApp too.</p>
          <ProcedureLink className="self-start" />
        </ActSheet>
      )}
      {forgetting && (
        <ForgetSheet
          d={d}
          onClose={() => setForgetting(false)}
          onDone={(next) => {
            took(next)
            setForgetting(false)
            setNotice('Their number, words and files are removed. The ticket number and dates stay.')
          }}
        />
      )}
      {walkIn && <WalkInNumberSheet prefill={wa?.phone ?? null} onClose={() => setWalkIn(false)} />}
      {deletingAccount && (
        <AccountDeletionSheet
          ticketId={t.id}
          ticketNumber={t.number}
          source={t.source}
          onClose={() => setDeletingAccount(false)}
          onDeleted={() => {
            // The ticket's history (ACCOUNT_DELETED), who asked and how replies reach them changed; the lists too
            refetch()
            void qc.invalidateQueries({ queryKey: keys.tickets })
          }}
        />
      )}
      {moving && (
        <MoveSheet
          d={d}
          onClose={() => setMoving(false)}
          onStale={refetch}
          onDone={(next) => {
            took(next)
            setMoving(false)
            setNotice(`Given to ${next.ticket.assigneeName ?? 'Unassigned'}.`)
          }}
        />
      )}
    </Page>
  )
}

function messageId(seq: number): string {
  return `message-${seq}`
}

/** Brings a message into view and puts the focus on it. */
function showMessage(seq: number) {
  const el = document.getElementById(messageId(seq))
  el?.scrollIntoView({ block: 'center' })
  el?.focus({ preventScroll: true })
}

/** True while a message of theirs that came in after the page opened is out of view. */
function useNewBelow(lastIncomingSeq: number): boolean {
  const [opened] = useState(lastIncomingSeq)
  const [out, setOut] = useState(false)
  useEffect(() => {
    const el = lastIncomingSeq > opened ? document.getElementById(messageId(lastIncomingSeq)) : null
    if (!el || !('IntersectionObserver' in window)) return
    // Once seen it stays seen, also after scrolling away. The pinned reply box covers the bottom of the screen
    const watch = new IntersectionObserver(
      ([e]) => {
        setOut(!e.isIntersecting)
        if (e.isIntersecting) watch.disconnect()
      },
      { rootMargin: '-56px 0px -180px 0px' },
    )
    watch.observe(el)
    return () => watch.disconnect()
  }, [lastIncomingSeq, opened])
  return out
}

function NewMessage({ from, onShow }: { from: string; onShow: () => void }) {
  return (
    <Banner>
      New message from {from}.{' '}
      {/* The pointer doesn't take the focus: the reply box would open or close under the finger, and the tap miss */}
      <button type="button" className="min-h-9 font-semibold text-link underline" onMouseDown={(e) => e.preventDefault()} onClick={onShow}>
        Show it
      </button>
    </Banner>
  )
}

/** A line of the person's chat: where the request began, was solved or opened again. */
function Line({ line, number }: { line: ChatLine; number: string }) {
  const words =
    line.type === 'NEW_REQUEST'
      ? `New request ${number}`
      : line.type === 'SOLVED'
        ? `Solved${line.by ? ` by ${line.by}` : ''}`
        : `Opened again${line.by ? ` by ${line.by}` : ': they wrote again'}`
  return (
    <p className="flex items-center gap-3 py-1 text-center text-xs text-muted" data-testid="chat-line">
      <span aria-hidden className="h-px flex-1 bg-line" />
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {words} · {dateTimeIst(line.at)}
      </span>
      <span aria-hidden className="h-px flex-1 bg-line" />
    </p>
  )
}

/** The visit they picked in the chat: which salon, with whom, and when it really started and finished. */
function VisitCard({ visit: v, canOpen }: { visit: SupportVisit; canOpen: boolean }) {
  const late = v.startedAt ? lateText(v.startsAt, v.startedAt) : null
  const facts: Array<[string, React.ReactNode]> = [
    ['Where it stands', visitStatusText(v)],
    ...(v.barberName ? ([['With', v.barberName]] as Array<[string, React.ReactNode]>) : []),
    ['Booked on', dateTimeIst(v.bookedAt)],
    ...(v.startedAt
      ? ([['Started', <span key="s" className={late ? 'font-semibold text-warn' : undefined}>{timeIst(v.startedAt)}{late && `, ${late}`}</span>]] as Array<[string, React.ReactNode]>)
      : []),
    ...(v.cantFind
      ? ([
          ['“I can\'t find the salon”', cantFindText(v.cantFind)],
          ['Counts as missed', v.cantFind.counted ? 'Yes, now' : 'No'],
        ] as Array<[string, React.ReactNode]>)
      : []),
    ...(v.finishedAt ? ([['Finished', timeIst(v.finishedAt)]] as Array<[string, React.ReactNode]>) : []),
  ]
  return (
    <section aria-label="The visit and the salon" className="flex flex-col gap-2 rounded-2xl border border-line bg-surface p-4">
      <h2 className="font-semibold">The visit and the salon</h2>
      <div className="min-w-0">
        <p className="font-semibold [overflow-wrap:anywhere]">{v.salonName}</p>
        <p className="text-sm text-muted">
          {dateTimeIst(v.startsAt)}
          {v.bookingNo ? ` · ${v.bookingNo}` : ''}
        </p>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        {facts.map(([name, value]) => (
          <div key={name} className="contents">
            <dt className="text-muted">{name}</dt>
            <dd className="min-w-0 [overflow-wrap:anywhere]">{value}</dd>
          </div>
        ))}
      </dl>
      {canOpen && (
        <Link
          to={`/shops/${encodeURIComponent(v.salonId)}`}
          className="inline-flex min-h-12 items-center justify-center rounded-xl border border-line bg-raised px-5 text-sm text-ink hover:bg-line"
        >
          Open salon
        </Link>
      )}
      {/* Support can't open a business page: the salon's own page (women staff, photos) is under Salon checks */}
      {!canOpen && (
        <Link
          to={`/salon-checks/salon/${encodeURIComponent(v.salonId)}`}
          className="inline-flex min-h-12 items-center justify-center rounded-xl border border-line bg-raised px-5 text-sm text-ink hover:bg-line"
        >
          Salon's number and page
        </Link>
      )}
    </section>
  )
}

/** The name of the file a WhatsApp message carried (its position when it has none). */
function fileName(files: { id: string; name: string | null }[], id: string | null): string {
  const i = files.findIndex((f) => f.id === id)
  return i < 0 ? '' : files[i].name ?? `${i + 1}`
}

/**
 * One of our WhatsApp messages: how far it got, why in plain words when it wasn't delivered (the code small after),
 * and Try again when it failed or expired.
 */
function Delivery({ x, label, templateReady, busy, onRetry }: { x: WhatsAppDelivery; label: string; templateReady: boolean; busy: boolean; onRetry: () => void }) {
  const failed = x.status === 'FAILED' || x.status === 'EXPIRED'
  const words = x.status === 'HELD' && !templateReady ? 'waiting until they write again' : DELIVERY_LABELS[x.status] ?? x.status
  return (
    <p className={`flex flex-wrap items-center gap-2 text-xs ${failed ? 'text-bad' : 'text-muted'}`}>
      <span className="[overflow-wrap:anywhere]">
        {label}: {words}
        {x.status === 'FAILED' && `: ${deliveryProblem(x.error)}`}
        {failed && x.error && <span className="ml-1 text-[0.65rem] opacity-70">{x.error}</span>}
      </span>
      {failed && (
        <Button variant="secondary" className="min-h-9 px-3 text-xs" busy={busy} onClick={onRetry}>
          Try again
        </Button>
      )}
    </p>
  )
}

function ForgetSheet({ d, onClose, onDone }: { d: Detail; onClose: () => void; onDone: (next: Detail) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  async function forget() {
    setBusy(true)
    setError(null)
    try {
      onDone(await adminApi.forgetWhatsApp(d.ticket.id))
    } catch (e) {
      setBusy(false)
      setError(e)
    }
  }
  return (
    <Sheet open title={`Forget ${d.whatsapp?.phone ?? 'this number'}?`} onClose={busy ? () => {} : onClose}>
      <div className="flex flex-col gap-4">
        <p className="text-muted">
          Only when they asked us to delete their data. On every ticket from this number, the number, their name and email address, the subject,
          every message (ours too) and the files are removed for good; the ticket numbers and dates stay. A locked copy is kept for a year, as the law
          asks.
        </p>
        {error !== null && <Banner tone="bad">{isNetwork(error) ? "You're offline: nothing was removed." : explain(error)}</Banner>}
        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={onClose} disabled={busy}>
            Keep it
          </Button>
          <Button className="flex-1" busy={busy} onClick={() => void forget()}>
            Forget it
          </Button>
        </div>
      </div>
    </Sheet>
  )
}

/** Where "We moved your message to CLZ-…" reaches them (the new ticket's channel, from the backend's moveVia). */
const TOLD_VIA: Record<string, string> = {
  WHATSAPP: 'on WhatsApp',
  EMAIL: 'by email and in their app',
  APP: 'in their app',
  BY_HAND: 'by nobody from here: it goes to "Tell them yourself" (email or call them)',
}

/** "Move to a new ticket": what happens, then the new ticket opens. */
/** A choice in the Move sheet, as the apps' Help cards: the whole card is the tap, a 24 px ring, 2 px edge when chosen. */
function MoveChoice({ checked, onChange, children }: { checked: boolean; onChange: () => void; children: React.ReactNode }) {
  return (
    <label
      className={`relative flex min-h-14 cursor-pointer items-center gap-3 rounded-2xl border-2 p-3 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand ${
        checked ? 'border-brand bg-brand/10' : 'border-line bg-surface hover:bg-raised'
      }`}
    >
      <input type="radio" name="move-which" checked={checked} onChange={onChange} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
      <span aria-hidden className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${checked ? 'border-brand' : 'border-muted'}`}>
        {checked && <span className="h-3 w-3 rounded-full bg-brand" />}
      </span>
      <span className="min-w-0 flex-1">{children}</span>
    </label>
  )
}

function SplitSheet({ d, messages, seq, onClose, onStale, onDone }: { d: Detail; messages: Detail['messages']; seq: number; onClose: () => void; onStale: (e: unknown) => void; onDone: (made: Detail) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const m = messages.find((x) => x.seq === seq)
  // Their own later messages: "this and their later messages" takes them together to the one new ticket
  const laterOnes = messages.filter((x) => x.seq > seq && (x.movable ?? x.direction === 'IN'))
  const later = laterOnes.length
  const [andLater, setAndLater] = useState(false)
  /** "(and its files)" only when what moves has files: emailed ones (attachments) or ones sent from the app (files). */
  const hasFiles = (x: Detail['messages'][number] | undefined) => (x?.files?.length ?? 0) > 0 || (x?.attachments ?? 0) > 0
  const withFiles = hasFiles(m) || (andLater && laterOnes.some(hasFiles))
  async function move() {
    setBusy(true)
    setError(null)
    try {
      onDone(await adminApi.moveMessage(d.ticket.id, seq, d.version, andLater))
    } catch (e) {
      setBusy(false)
      if (e instanceof ApiError && STALE_CODES.includes(e.code)) onStale(e)
      else setError(e)
    }
  }
  return (
    <Sheet open title="Move this message to a new ticket?" onClose={busy ? () => {} : onClose}>
      <div className="flex flex-col gap-4">
        {m && (
          <blockquote className="line-clamp-4 whitespace-pre-wrap rounded-xl border border-line bg-raised p-3 text-sm [overflow-wrap:anywhere]">
            {m.body || '(a file)'}
          </blockquote>
        )}
        {later > 0 && (
          <fieldset className="flex flex-col gap-2">
            <legend className="sr-only">Which messages</legend>
            <MoveChoice checked={!andLater} onChange={() => setAndLater(false)}>
              Only this message
            </MoveChoice>
            <MoveChoice checked={andLater} onChange={() => setAndLater(true)}>
              This and their {later} later {later === 1 ? 'message' : 'messages'}
            </MoveChoice>
          </fieldset>
        )}
        <p className="text-muted">
          A new ticket for {d.ticket.requester}, with {andLater ? 'these messages' : 'this message'}
          {withFiles ? ` (and ${andLater ? 'their' : 'its'} files)` : ''}, dated when they sent{' '}
          {andLater ? 'the first' : 'it'}. It stays with {d.ticket.assigneeName ?? 'nobody (Unassigned)'}, and {d.ticket.number} keeps the rest. We tell them the new number{' '}
          {TOLD_VIA[m?.moveVia ?? d.replyVia ?? ''] ?? 'in their app, if they have one'}.
        </p>
        {error !== null && <Banner tone="bad">{explain(error)}</Banner>}
        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={onClose} disabled={busy}>
            Keep it here
          </Button>
          <Button className="flex-1" busy={busy} onClick={() => void move()}>
            Move it
          </Button>
        </div>
      </div>
    </Sheet>
  )
}

function CloseSheet({ d, seen, onClose, onStale, onDone }: { d: Detail; seen: number; onClose: () => void; onStale: (e: unknown) => void; onDone: (next: Detail) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  async function close() {
    setBusy(true)
    setError(null)
    try {
      onDone(await adminApi.closeTicket(d.ticket.id, seen, d.version))
    } catch (e) {
      setBusy(false)
      if (e instanceof ApiError && STALE_CODES.includes(e.code)) onStale(e)
      else setError(e)
    }
  }
  return (
    <Sheet open title={`Close ${d.ticket.number} without a reply?`} onClose={busy ? () => {} : onClose}>
      <div className="flex flex-col gap-4">
        <p className="text-muted">It's marked resolved and nobody is emailed. For spam or a mistaken email. If they write again, it opens again.</p>
        {error !== null && <Banner tone="bad">{explain(error)}</Banner>}
        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={onClose} disabled={busy}>
            Keep it open
          </Button>
          <Button className="flex-1" busy={busy} onClick={() => void close()}>
            Close it
          </Button>
        </div>
      </div>
    </Sheet>
  )
}

function MoveSheet({ d, onClose, onStale, onDone }: { d: Detail; onClose: () => void; onStale: () => void; onDone: (next: Detail) => void }) {
  const me = useAdmin()
  const stats = useTicketStats(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)
  const away = useAway(true)
  // Never someone away (the backend refuses: AWAY)
  const awayIds = new Set((away.data ?? []).map((a) => a.userId))
  const people = (stats.data?.people ?? []).filter((p) => p.support && p.userId !== d.ticket.assigneeId && p.userId !== d.requesterId && !awayIds.has(p.userId))
  async function give(to: string | null) {
    setBusy(to ?? 'none')
    setError(null)
    try {
      // The version on screen now (re-read after a refusal, so the next tap works)
      onDone(await adminApi.assignTicket(d.ticket.id, d.version, to))
    } catch (e) {
      setError(e)
      if (e instanceof ApiError && STALE_CODES.includes(e.code)) onStale()
      if (e instanceof ApiError && e.code === 'AWAY') void away.refetch()   // that person drops out of the list
      setBusy(null)
    }
  }
  return (
    <Sheet open title={`Give ${d.ticket.number} to`} onClose={busy ? () => {} : onClose}>
      <div className="flex flex-col gap-2">
        {error !== null && <Banner tone="bad">{explain(error)}</Banner>}
        {stats.isPending && <Loading />}
        {people.map((p) => (
          <Button key={p.userId} variant="secondary" busy={busy === p.userId} disabled={busy !== null} onClick={() => void give(p.userId)}>
            {p.name} · {p.open + p.waiting} not resolved
          </Button>
        ))}
        {d.ticket.assigneeId !== me.userId && d.requesterId !== me.userId && (
          <Button variant="secondary" busy={busy === me.userId} disabled={busy !== null} onClick={() => void give(me.userId)}>
            Me
          </Button>
        )}
        {d.ticket.assigneeId !== null && (
          <Button variant="secondary" busy={busy === 'none'} disabled={busy !== null} onClick={() => void give(null)}>
            Unassigned
          </Button>
        )}
        <Button variant="secondary" onClick={onClose} disabled={busy !== null}>
          Cancel
        </Button>
      </div>
    </Sheet>
  )
}

/** A Pro owner asked us to call them back: when, their number, and "Called them" until it is marked done. */
function CallBack({
  askedAt,
  dueAt,
  doneAt,
  phone,
  busy,
  waiting,
  onCalled,
  onNoAnswer,
  onUndo,
}: {
  askedAt: string
  /** callbackDueAt (backend PR #152), else worked out (callbackDueBy) */
  dueAt: string
  doneAt: string | null
  phone: string | null
  busy: 'called' | 'no-answer' | null
  /** Called them / No answer waiting its 5 s (Undo) */
  waiting: 'called' | 'no-answer' | null
  onCalled: () => void
  onNoAnswer: () => void
  onUndo: () => void
}) {
  if (doneAt) {
    return (
      <p className="text-sm text-muted">
        Asked to be called back {dateTimeIst(askedAt)} · called back {dateTimeIst(doneAt)}
      </p>
    )
  }
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-warn/40 bg-warn/10 p-3 text-sm">
      <p className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-warn">Call-back asked {dateTimeIst(askedAt)}</span>
        {/* As on Call-backs waiting (Ananya) */}
        <CallbackDue dueAt={dueAt} now={Date.now()} />
      </p>
      <p>
        Call them on their sign-in number
        {phone ? (
          <>
            {': '}
            <a className="text-link underline" href={`tel:+91${phone.replace(/\D/g, '')}`}>
              {phone}
            </a>
          </>
        ) : (
          ' (under Who asked)'
        )}
        . Then tap Called them. Nobody picked up? Tap No answer and try again later.
      </p>
      {waiting && (
        <div id="callback-waiting" tabIndex={-1} role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-brand">
          <span>{waiting === 'called' ? `Marking as called back in ${Math.round(UNDO_MS / 1000)} seconds.` : `Noting no answer in ${Math.round(UNDO_MS / 1000)} seconds.`}</span>
          <Button variant="secondary" className="text-sm" onClick={onUndo}>
            Undo
          </Button>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" className="flex-1 text-sm" busy={busy === 'called'} disabled={waiting !== null || busy === 'no-answer'} onClick={onCalled}>
          Called them
        </Button>
        <Button variant="secondary" className="flex-1 text-sm" busy={busy === 'no-answer'} disabled={waiting !== null || busy === 'called'} onClick={onNoAnswer}>
          No answer
        </Button>
      </div>
    </div>
  )
}
