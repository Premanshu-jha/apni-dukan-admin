import { useQuery, useQueryClient } from '@tanstack/react-query'
import { formatInTimeZone } from 'date-fns-tz'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { adminApi, keys } from '../../api/admin'
import { ApiError, explain, fieldError, isNetwork } from '../../api/errors'
import { useAdmin } from '../../app/guards'
import { Banner, Button, Card, Field, Page, TextArea } from '../../components/ui'
import { storage } from '../../lib/storage'
import { IST } from '../../lib/time'
import { AttachmentPicker, useAttachments } from './Attach'
import { draftKey } from './labels'

/** The longest email text the backend takes (TicketService.EMAIL_TEXT_MAX). */
export const EMAIL_TEXT_MAX = 10_000
const NAME_MAX = 100
const SUBJECT_MAX = 100
/** "Email arrived at": at most this far back (TicketService.ARRIVED_WITHIN), and this far ahead for a fast clock (ARRIVED_SKEW). */
const ARRIVED_WITHIN_MS = 7 * 24 * 60 * 60 * 1000
const ARRIVED_SKEW_MS = 5 * 60 * 1000

/** What the form keeps in this browser until the ticket is made (with its request id, so a retry is the same ticket). */
interface Draft {
  requestId: string
  email: string
  phone: string
  /** "I've confirmed this is the sender's own number" (off unless ticked) */
  phoneConfirmed: boolean
  name: string
  subject: string
  message: string
  /** "Email arrived at" as typed (yyyy-MM-ddTHH:mm, India time) */
  arrivedAt: string
}

function newDraft(): Draft {
  return { requestId: crypto.randomUUID(), email: '', phone: '', phoneConfirmed: false, name: '', subject: '', message: '', arrivedAt: '' }
}

/** The address as the backend checks it (TicketService.emailAddress): one address, no name or brackets around it. */
export function emailProblem(typed: string): string | undefined {
  const e = typed.trim().toLowerCase()
  if (!e) return 'Type the address the email came from.'
  const at = e.indexOf('@')
  const ok = e.length <= 254 && at > 0 && at === e.lastIndexOf('@') && e.indexOf('.', at + 2) > 0 && !e.endsWith('.')
    && [...e].every((c) => c > ' ' && c < '\u007f' && !'<>,;"()'.includes(c))
  return ok ? undefined : 'Type only the address, like name@gmail.com (not their name or two addresses).'
}

/** An Indian mobile as accounts keep it (PhoneNumbers.normalize): 10 digits, or null when it isn't one. */
export function mobileOf(typed: string): string | null {
  let d = typed.replace(/\D/g, '')
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2)
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1)
  return /^[6-9]\d{9}$/.test(d) ? d : null
}

/** "Email arrived at" (yyyy-MM-ddTHH:mm, India time) as an instant; null when it isn't one. */
export function arrivedInstant(typed: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(typed)) return null
  const d = new Date(`${typed}:00+05:30`)
  return Number.isNaN(d.getTime()) ? null : d
}

/** As TicketService.arrivedAt checks it: required, not in the future (a few minutes ahead is fine), at most 7 days back. */
export function arrivedProblem(typed: string, now: number): string | undefined {
  if (!typed) return 'Type when the email arrived: the date and time in the inbox.'
  const d = arrivedInstant(typed)
  if (!d) return 'Type the date and time the email arrived.'
  if (d.getTime() > now + ARRIVED_SKEW_MS) return "That's in the future: type when the email arrived."
  if (d.getTime() < now - ARRIVED_WITHIN_MS) return "That's more than 7 days ago: answer it from the inbox instead."
  return undefined
}

/** The ticket number an email names ("CLZ-1042", "clz 1042", "[CLZ-1042]"), as "CLZ-1042"; null when it names none. */
export function clzNumber(...texts: string[]): string | null {
  for (const t of texts) {
    const m = /(?:^|[^a-z0-9])clz\s*-?\s*(\d{1,9})(?!\d)/i.exec(t)
    if (m) return `CLZ-${Number(m[1])}`
  }
  return null
}

/** The length the backend counts (MessageText.clean). */
function cleanedLength(text: string): number {
  return text.replace(/\r\n?/g, '\n').replace(/[ \t ]+\n/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim().length
}

/**
 * /tickets/new-from-email: "New ticket from an email". An email that came to support@clozest.in (now forwarded to the
 * owner's inbox) becomes a numbered ticket: support copies who sent it, when it arrived, the phone they gave (if any),
 * the subject and the text, and adds its attachments. A phone typed from an email may not be the writer's: only with
 * "I've confirmed this is the sender's own number" is the ticket linked to its account and answered on WhatsApp. An
 * email that names an existing CLZ number can be added to that ticket instead ("Add to CLZ-1042 as their message").
 * What is typed stays in this browser (per person) until the ticket is made, with the form's own id: sending again
 * after a lost answer, a double tap or a reload makes no second ticket.
 */
export function NewFromEmail() {
  const me = useAdmin()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const key = draftKey(me.userId, 'from-email')
  const [draft, setDraft] = useState<Draft>(() => ({ ...newDraft(), ...storage.getJson<Draft>(key) }))
  const files = useAttachments()
  const [busy, setBusy] = useState<'create' | 'add' | null>(null)
  const [error, setError] = useState<unknown>(null)
  // Field messages show once a field was left, or after Create was tapped
  const [touched, setTouched] = useState<Record<string, boolean>>({})
  const [tried, setTried] = useState(false)
  const sending = useRef(false)

  useEffect(() => {
    const typed = draft.email || draft.phone || draft.name || draft.subject || draft.message || draft.arrivedAt
    if (typed) storage.setJson(key, draft)
    else storage.remove(key)
  }, [draft, key])

  const set = (field: 'email' | 'phone' | 'name' | 'subject' | 'message' | 'arrivedAt') => (value: string) => {
    setDraft((d) => ({ ...d, [field]: value, ...(field === 'phone' ? { phoneConfirmed: false } : {}) }))
    setError(null)
  }
  const leave = (field: string) => () => setTouched((t) => ({ ...t, [field]: true }))
  const shown = (field: string) => tried || touched[field]

  const length = cleanedLength(draft.message)
  const phone = draft.phone.trim() ? mobileOf(draft.phone) : null
  const problems = {
    email: emailProblem(draft.email),
    phone: draft.phone.trim() && phone === null ? "That isn't an Indian mobile number: check the 10 digits, or leave it empty." : undefined,
    name: !draft.name.trim() ? 'Type their name, as the email gives it.' : draft.name.trim().length > NAME_MAX ? `At most ${NAME_MAX} characters.` : undefined,
    subject: draft.subject.trim().length > SUBJECT_MAX ? `At most ${SUBJECT_MAX} characters.` : undefined,
    message: length < 2 ? "Paste what the email says." : length > EMAIL_TEXT_MAX ? `At most ${EMAIL_TEXT_MAX.toLocaleString('en-IN')} characters (now ${length.toLocaleString('en-IN')}). Keep the part that matters.` : undefined,
    arrivedAt: arrivedProblem(draft.arrivedAt, Date.now()),
  }
  const filesReady = !files.sending && !files.failed
  const ready = Object.values(problems).every((p) => p === undefined) && filesReady
  // Adding to an existing ticket needs only who sent it, the text and when it arrived
  const addReady = !problems.email && !problems.message && !problems.arrivedAt && filesReady

  // An email that names a ticket ("Re: [CLZ-1042] …"): is it one this person can see?
  const named = clzNumber(draft.subject, draft.message)
  const found = useQuery({
    queryKey: ['admin', 'tickets', 'named', named],
    queryFn: ({ signal }) => adminApi.searchTickets(named, null, signal),
    enabled: named !== null,
    staleTime: 30_000,
    retry: false,
  })
  const existing = named ? found.data?.find((t) => t.number === named) ?? null : null

  async function create() {
    setTried(true)
    if (sending.current || !ready) return
    sending.current = true
    setBusy('create')
    setError(null)
    try {
      const made = await adminApi.ticketFromEmail({
        requestId: draft.requestId,
        email: draft.email.trim(),
        phone: phone,
        phoneConfirmed: phone !== null && draft.phoneConfirmed,
        name: draft.name.trim(),
        subject: draft.subject.trim(),
        message: draft.message,
        arrivedAt: arrivedInstant(draft.arrivedAt)!.toISOString(),
        fileIds: files.fileIds,
      })
      storage.remove(key)
      files.clear()
      void qc.invalidateQueries({ queryKey: keys.tickets })
      qc.setQueryData(keys.ticket(made.ticket.id), made)
      navigate(`/tickets/${encodeURIComponent(made.ticket.id)}`, { replace: true, state: { back: '/tickets', made: made.ticket.number } })
    } catch (e) {
      setError(e)
    } finally {
      sending.current = false
      setBusy(null)
    }
  }

  /** "Add to CLZ-1042 as their message": no new ticket. */
  async function addTo() {
    setTouched((t) => ({ ...t, email: true, message: true, arrivedAt: true }))
    if (sending.current || !existing || !addReady) return
    sending.current = true
    setBusy('add')
    setError(null)
    try {
      const added = await adminApi.addEmailToTicket(existing.id, {
        email: draft.email.trim(),
        message: draft.message,
        arrivedAt: arrivedInstant(draft.arrivedAt)!.toISOString(),
        fileIds: files.fileIds,
      })
      storage.remove(key)
      files.clear()
      void qc.invalidateQueries({ queryKey: keys.tickets })
      qc.setQueryData(keys.ticket(added.ticket.id), added)
      const asNote = added.messages[added.messages.length - 1]?.direction === 'NOTE'
      navigate(`/tickets/${encodeURIComponent(added.ticket.id)}`, {
        replace: true,
        state: { back: '/tickets', added: asNote ? `Added to ${added.ticket.number} as an internal note: it came from another address than the ticket's.` : `Added to ${added.ticket.number} as their message.` },
      })
    } catch (e) {
      setError(e)
    } finally {
      sending.current = false
      setBusy(null)
    }
  }

  // The backend's word on a field wins over the form's own check (they say the same)
  const err = (field: 'email' | 'phone' | 'name' | 'subject' | 'message' | 'arrivedAt') => fieldError(error, field) ?? (shown(field) ? problems[field] : undefined)
  const fileProblem = error instanceof ApiError && ['FILE_NOT_FOUND', 'FILE_ALREADY_SENT', 'UPLOAD_GONE'].includes(error.code)
  const reused = error instanceof ApiError && error.code === 'REQUEST_REUSED'
  const fieldsOnly = error instanceof ApiError && error.code === 'VALIDATION_FAILED' && Object.keys(error.details).every((k) => ['email', 'phone', 'name', 'subject', 'message', 'arrivedAt'].includes(k))
  const nowIst = formatInTimeZone(new Date(), IST, "yyyy-MM-dd'T'HH:mm")

  return (
    <Page
      back="/tickets"
      title="New ticket from an email"
      footer={
        <div className="flex flex-col gap-2">
          {error !== null && !fieldsOnly && (
            <Banner tone="bad">
              {isNetwork(error) ? "You're offline. What you typed is kept here: tap Create ticket again when you're back (it won't make two)." : explain(error)}
              {fileProblem && ' Remove that file and add it again.'}
              {reused && (
                <>
                  {' '}
                  <button
                    type="button"
                    className="min-h-9 font-semibold underline"
                    onClick={() => {
                      setDraft((d) => ({ ...d, requestId: crypto.randomUUID() }))
                      setError(null)
                    }}
                  >
                    Make it a new ticket
                  </button>
                </>
              )}
            </Banner>
          )}
          {tried && !ready && busy === null && (files.sending ? (
            <p className="text-sm text-muted">Create ticket works once the files have finished uploading.</p>
          ) : files.failed ? (
            <p className="text-sm text-bad">A file didn't go up: try it again or remove it.</p>
          ) : (
            <p className="text-sm text-bad">Check the fields marked in red.</p>
          ))}
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" disabled={busy !== null} onClick={() => navigate('/tickets')}>
              Cancel
            </Button>
            <Button className="flex-1" busy={busy === 'create'} disabled={busy === 'add'} onClick={() => void create()}>
              Create ticket
            </Button>
          </div>
        </div>
      }
    >
      <Card className="flex flex-col gap-2 text-sm">
        <p>
          For an email that came to <strong>support@clozest.in</strong>. Copy what it says: it becomes a numbered ticket, given to you, due 15 days after the
          email arrived.
        </p>
        <p className="text-muted">
          Nothing is emailed to them from here. You answer them yourself by email or phone, and keep your answer on the ticket. Only if you confirm the
          mobile number in the email is theirs do replies go to it on WhatsApp (or in their Clozest app, if it is a Clozest account&apos;s).
        </p>
      </Card>
      {existing && (
        <Banner tone="warn">
          <span className="flex flex-col gap-2">
            <span>
              This looks like a reply to{' '}
              <Link className="font-semibold underline" to={`/tickets/${encodeURIComponent(existing.id)}`} state={{ back: '/tickets/new-from-email' }}>
                {existing.number}
              </Link>{' '}
              ({existing.subject}). Add it there instead of making a new ticket. It counts as their message only if it came from the address on that
              ticket; otherwise it is kept as an internal note.
            </span>
            <Button variant="secondary" busy={busy === 'add'} disabled={busy === 'create'} onClick={() => void addTo()}>
              Add to {existing.number} as their message
            </Button>
          </span>
        </Banner>
      )}
      <Field
        id="from-email-email"
        label="Their email address"
        type="email"
        inputMode="email"
        autoComplete="off"
        placeholder="name@gmail.com"
        hint="The address the email came from."
        value={draft.email}
        onChange={(e) => set('email')(e.target.value)}
        onBlur={leave('email')}
        error={err('email')}
      />
      <Field
        id="from-email-arrived"
        label="Email arrived at (India time)"
        type="datetime-local"
        max={nowIst}
        hint="The date and time the inbox shows for it. The 24 hours to acknowledge it and the 15 days to resolve it count from then."
        value={draft.arrivedAt}
        onChange={(e) => set('arrivedAt')(e.target.value)}
        onBlur={leave('arrivedAt')}
        error={err('arrivedAt')}
      />
      <Field
        id="from-email-phone"
        label="Their mobile number (if the email gives one)"
        type="tel"
        inputMode="tel"
        autoComplete="off"
        placeholder="98765 43210"
        hint="Shown on the ticket so you can call them. Leave it empty if the email has none: don't guess."
        value={draft.phone}
        onChange={(e) => set('phone')(e.target.value)}
        onBlur={leave('phone')}
        error={err('phone')}
      />
      {phone !== null && (
        <label htmlFor="from-email-confirmed" className="flex min-h-12 items-start gap-3 rounded-xl border border-line bg-surface p-3 text-sm">
          <input
            id="from-email-confirmed"
            type="checkbox"
            className="mt-0.5 h-5 w-5 shrink-0 accent-brand"
            checked={draft.phoneConfirmed}
            onChange={(e) => setDraft((d) => ({ ...d, phoneConfirmed: e.target.checked }))}
          />
          <span className="flex flex-col gap-1">
            <span className="font-medium">I&apos;ve confirmed this is the sender&apos;s own number</span>
            <span className="text-muted">
              {draft.phoneConfirmed
                ? 'The ticket is linked to the Clozest account with this number (if any), and the acknowledgement and replies go to it on WhatsApp.'
                : "Leave it off unless you've checked (for example on a call). Off: the ticket isn't linked to any account and nothing is sent to this number, until it writes to us on WhatsApp itself."}
            </span>
          </span>
        </label>
      )}
      <Field
        id="from-email-name"
        label="Their name"
        autoComplete="off"
        hint="As the email signs it."
        value={draft.name}
        onChange={(e) => set('name')(e.target.value)}
        onBlur={leave('name')}
        error={err('name')}
      />
      <Field
        id="from-email-subject"
        label="Subject (optional)"
        autoComplete="off"
        hint="The email's subject. Empty: the first words of the email."
        value={draft.subject}
        onChange={(e) => set('subject')(e.target.value)}
        onBlur={leave('subject')}
        error={err('subject')}
      />
      <TextArea
        id="from-email-message"
        label="What the email says"
        rows={8}
        hint={`Paste the email's text (up to ${EMAIL_TEXT_MAX.toLocaleString('en-IN')} characters).`}
        value={draft.message}
        onChange={(e) => set('message')(e.target.value)}
        onBlur={leave('message')}
        error={err('message')}
      />
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium text-muted">The email&apos;s attachments (up to 5)</p>
        <AttachmentPicker a={files} id="from-email-files" disabled={busy !== null} action="Create ticket" />
      </div>
    </Page>
  )
}
