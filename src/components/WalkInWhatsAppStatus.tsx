import { useWalkInWhatsAppLive } from '../api/admin'

/** The words for walk-ins' 1-hour WhatsApp reminder being live or not (GET /admin/system/whatsapp). */
export function walkInWhatsAppText(live: boolean): { title: string; body: string } {
  // `live` covers the 1-hour reminder only (Deepak): birthday wishes and come-back messages start on their own
  const later = 'Birthday wishes and come-back messages start separately, when their messages are set up.'
  return live
    ? { title: 'WhatsApp reminders 1 hour before: live', body: `Walk-ins get the salon's reminder on WhatsApp an hour before their visit. ${later}` }
    : { title: 'WhatsApp reminders 1 hour before: not live yet', body: `No walk-in gets a reminder from us on WhatsApp yet. ${later}` }
}

/**
 * Whether reminders to walk-ins really go, where support needs to know it (More, Call-backs waiting, the walk-in
 * number tools). Nothing while it loads or from an older backend.
 */
export function WalkInWhatsAppStatus() {
  const q = useWalkInWhatsAppLive()
  if (!q.data) return null
  const t = walkInWhatsAppText(q.data.live)
  return (
    <p className="text-sm" data-testid="walk-in-whatsapp-status">
      <span className={`font-semibold ${q.data.live ? 'text-good' : 'text-warn'}`}>{t.title}.</span> <span className="text-muted">{t.body}</span>
    </p>
  )
}
