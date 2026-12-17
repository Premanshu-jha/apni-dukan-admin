import { useWalkInWhatsAppLive } from '../api/admin'

/** The words for walk-ins' WhatsApp being live or not (GET /admin/system/whatsapp). */
export function walkInWhatsAppText(live: boolean): { title: string; body: string } {
  return live
    ? { title: 'WhatsApp messages: live', body: "Salons' reminders and birthday wishes to walk-ins go out on WhatsApp." }
    : {
        title: 'WhatsApp messages: not live yet',
        body: "Salons' reminders and birthday wishes to walk-ins don't go out yet, so no walk-in has had one from us.",
      }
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
