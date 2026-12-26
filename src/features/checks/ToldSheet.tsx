import { useRef, useState } from 'react'
import { adminApi } from '../../api/admin'
import type { PhotoReportReason, TeamPhoto, ToldHow } from '../../api/types'
import { Banner, Button, Chip, Field, Sheet } from '../../components/ui'
import { failureText, isOver } from './ActSheet'
import { REPORT_WORDS } from './words'

const HOW: Array<{ how: ToldHow; text: string }> = [
  { how: 'EMAIL', text: 'Email' },
  { how: 'PHONE', text: 'Phone' },
  { how: 'CHAT', text: 'Chat' },
]
/** These take the photo off the page at once; the others wait for our decision. */
const DOWN: PhotoReportReason[] = ['NUDITY_OR_FAKE', 'UNDER_18', 'ME']
const NOTED: PhotoReportReason[] = ['NOT_THEIRS', 'OTHER']

/**
 * Somebody told us about a photo by email, phone or chat, not in the app: one tap on what they said takes it off the page
 * (or only notes it). It then waits for our decision like any other reported photo.
 */
export function ToldSheet({ photo, onClose, onDone, onOver }: { photo: TeamPhoto; onClose: () => void; onDone: (text: string, item?: string) => void; onOver: () => void }) {
  const [how, setHow] = useState<ToldHow>('EMAIL')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState<PhotoReportReason | null>(null)
  const [error, setError] = useState<unknown>(null)
  const sending = useRef(false)
  async function told(reason: PhotoReportReason) {
    if (sending.current) return
    sending.current = true
    setBusy(reason)
    setError(null)
    try {
      await adminApi.workPhotoTold(photo.id, { reason, how, ...(note.trim() ? { note: note.trim() } : {}) })
      onDone(DOWN.includes(reason) ? `${photo.salonName}: the photo is off the page. Now decide about it.` : `${photo.salonName}: noted. The photo stays on the page until you decide.`, photo.id)
    } catch (e) {
      if (isOver(e)) return onOver()
      setError(e)
      sending.current = false
      setBusy(null)
    }
  }
  const buttons = (reasons: PhotoReportReason[], danger: boolean) =>
    reasons.map((r) => (
      <Button key={r} variant={danger ? 'danger' : 'secondary'} busy={busy === r} disabled={busy !== null} onClick={() => void told(r)}>
        {REPORT_WORDS[r]}
      </Button>
    ))
  return (
    <Sheet open title="What did they say?" onClose={busy ? () => {} : onClose}>
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted">
          {photo.salonName} · {photo.serviceName ?? 'a service no longer offered'}. Tap one and the photo goes off the page at once. You can put it back.
        </p>
        {/* Above the reasons: one tap on a reason sends */}
        <div role="group" aria-label="How did they tell us?" className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">They told us by</span>
          {HOW.map((h) => (
            <Chip key={h.how} selected={how === h.how} disabled={busy !== null} onClick={() => setHow(h.how)}>
              {h.text}
            </Chip>
          ))}
        </div>
        <Field id="told-note" label="Ticket number (optional, never a name)" placeholder="CLZ-1042" autoComplete="off" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        {error !== null && <Banner tone="bad">{failureText(error)}</Banner>}
        {buttons(DOWN, true)}
        <p className="text-sm text-muted">These only note it: the photo stays until you decide.</p>
        {buttons(NOTED, false)}
        <Button variant="secondary" disabled={busy !== null} onClick={onClose}>
          Not now
        </Button>
      </div>
    </Sheet>
  )
}
