import type { TicketSource, TicketStatus, TicketSummary, TicketView } from '../../api/types'

export const STATUS_LABELS: Record<TicketStatus, string> = {
  OPEN: 'Waiting on us',
  WAITING: 'Waiting on them',
  RESOLVED: 'Resolved',
}

export const STATUS_TONES: Record<TicketStatus, 'warn' | 'brand' | 'good'> = {
  OPEN: 'warn',
  WAITING: 'brand',
  RESOLVED: 'good',
}

export const SOURCE_LABELS: Record<TicketSource, string> = {
  EMAIL: 'Email',
  CUSTOMER: 'Customer app',
  PARTNER: 'Partner app',
  WHATSAPP: 'WhatsApp',
  EMAIL_MANUAL: 'Made by hand',
}

export const VIEW_LABELS: Record<TicketView, string> = {
  OPEN: 'Waiting on us',
  WAITING: 'Waiting on them',
  RESOLVED: 'Resolved',
  ACTIVE: 'Not resolved',
  UNASSIGNED: 'Unassigned',
  DUE_SOON: 'Due soon',
  OVERDUE: 'Overdue',
  TO_TELL: 'Tell them yourself',
}

export function isTicketView(v: string | null): v is TicketView {
  return v === 'OPEN' || v === 'WAITING' || v === 'RESOLVED' || v === 'ACTIVE' || v === 'UNASSIGNED' || v === 'DUE_SOON' || v === 'OVERDUE' || v === 'TO_TELL'
}

/** What a history entry says, in words. */
export const EVENT_LABELS: Record<string, string> = {
  CREATED: 'Created',
  ASSIGNED: 'Assigned',
  REASSIGNED: 'Moved',
  UNASSIGNED: 'Unassigned',
  PROFILE_VIEWED: 'Profile viewed',
  REPLIED: 'Replied',
  RESOLVED: 'Resolved',
  REOPENED: 'Opened again',
  EMAIL_FAILED: 'Email not sent',
  EMAIL_SKIPPED: 'No acknowledgement sent',
  WHATSAPP_FAILED: 'WhatsApp message not delivered',
  WHATSAPP_SKIPPED: 'No WhatsApp "Got it" sent',
  WHATSAPP_TEMPLATE: 'WhatsApp template sent',
  WHATSAPP_HELD: 'WhatsApp reply waiting',
  WHATSAPP_RELEASED: 'WhatsApp replies sent',
  WHATSAPP_RETRIED: 'WhatsApp message sent again',
  WHATSAPP_EXPIRED: 'WhatsApp reply expired',
  WHATSAPP_CANCELLED: 'WhatsApp message not sent',
  WHATSAPP_OPTED_OUT: "Don't WhatsApp",
  WHATSAPP_OPTED_IN: 'WhatsApp allowed again',
  FORGOTTEN: 'Number forgotten',
  ACK_BY_HAND: 'Acknowledge it yourself',
  ACK_SENT_BY_HAND: 'Acknowledgement sent',
  EMAIL_ADDED: 'Their email added',
  NOTE_ADDED: 'Internal note',
  MOVED_OUT: 'Message moved to a new ticket',
  TELL_BY_HAND: 'Tell them yourself',
  COPY_SENT: 'Copy sent to them',
  LATE_RETURN: 'Came back late',
  ACK_COVERED: 'Covered by the earlier acknowledgement',
  CALLED_BACK: 'Called them back',
  ACCOUNT_DELETED: 'Account deleted on their request',
}

/**
 * By when to call them back: the next 10 am India time after they asked (asked before 10: that day's), as
 * CallbackService.dueBy. Only a fallback, for a backend without callbackDueAt (backend PR #152 sends the stored one).
 */
export function callbackDueBy(askedAt: string): string {
  const asked = Date.parse(askedAt)
  const IST = 330 * 60_000
  const ist = new Date(asked + IST)
  const ten = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), 10) - IST
  return new Date(asked < ten ? ten : ten + 86_400_000).toISOString()
}

/** A call-back waiting: asked, not marked done. */
export function callbackWaiting(t: Pick<TicketSummary, 'callbackAt' | 'callbackDoneAt'>): boolean {
  return Boolean(t.callbackAt) && !t.callbackDoneAt
}

/**
 * Why a WhatsApp message wasn't delivered, in plain words (the backend's code is shown small after them). Unknown codes:
 * "WhatsApp refused it".
 */
export function deliveryProblem(code: string | null): string {
  const c = code ?? ''
  if (c.startsWith('TEMPLATE_META_132')) return 'Template not approved'
  if (c.startsWith('TEMPLATE_')) return 'The template could not be sent'
  if (c === 'META_131026') return "This number can't get WhatsApp messages: call them"
  if (c === 'META_131047') return "WhatsApp's 24-hour window had closed"
  // Every try was cut off before WhatsApp said yes or no (the backend gave up): nothing was refused
  if (c === 'NO_OUTCOME') return 'Sending kept stopping before WhatsApp answered: tap Try again'
  if (c === 'NO_ANSWER' || /^HTTP_5\d\d$/.test(c) || ['HTTP_429', 'META_130429', 'META_131016', 'META_131056', 'META_80007'].includes(c)) return 'WhatsApp was down or busy'
  if (c === 'HELD_TOO_LONG') return "They didn't write for 7 days"
  if (c === 'RECIPIENT_CHANGED' || c === 'PHONE_CHANGED') return 'That number is no longer theirs'
  if (c === 'OPTED_OUT') return 'They asked not to get WhatsApp messages'
  if (c === 'TOO_LATE') return 'Too late to send'
  if (c === 'FILE_GONE') return 'The file was deleted'
  return 'WhatsApp refused it'
}

/** How far one of our WhatsApp messages got, in words. */
export const DELIVERY_LABELS: Record<string, string> = {
  PENDING: 'sending',
  HELD: 'waiting for them to tap "Show reply" or write',
  EXPIRED: "expired: they didn't write for 7 days",
  SENT: 'sent',
  DELIVERED: 'delivered',
  READ: 'read',
  FAILED: 'not delivered',
  CANCELLED: 'not sent',
}

const DRAFT_PREFIX = 'ada.ticketDraft.'

/** Where a support person's unsent reply is kept while they move around (per person and ticket, this browser). */
export function draftKey(userId: string, ticketId: string): string {
  return `${DRAFT_PREFIX}${userId}.${ticketId}`
}

/** Signing out forgets every unsent reply, so the next person on this browser never sees one. */
export function forgetTicketDrafts() {
  try {
    const keys: string[] = []
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i)
      if (k?.startsWith(DRAFT_PREFIX)) keys.push(k)
    }
    keys.forEach((k) => window.localStorage.removeItem(k))
  } catch {
    /* storage blocked: nothing was kept */
  }
}
