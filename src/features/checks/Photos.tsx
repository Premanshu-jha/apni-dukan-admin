import { useEffect, useRef, useState } from 'react'
import { adminApi, useWorkPhotos } from '../../api/admin'
import type { PhotoDecision, TeamPhoto } from '../../api/types'
import { Photo } from '../../components/Photo'
import { Banner, Button, Card, Chip, EmptyState, Pill } from '../../components/ui'
import { dateTimeIst, howLong } from '../../lib/time'
import { ActSheet, failureText, isOver, Reasons } from './ActSheet'
import { Capped, Loaded, SalonLink, useOutcome } from './common'
import { PHOTO_DONE, PHOTO_REFUSALS, REPORT_WORDS, reasonText, WHY_PERSON } from './words'

export type Asking = { photo: TeamPhoto; what: PhotoDecision | 'LOCK' }

/** Work photos: those customers told us about and those the check left to us, the soonest due first; or "Taken off". */
export function Photos() {
  const [off, setOff] = useState(false)
  return (
    <>
      <div role="group" aria-label="Which photos" className="flex gap-2">
        <Chip selected={!off} onClick={() => setOff(false)}>
          To decide
        </Chip>
        <Chip selected={off} onClick={() => setOff(true)}>
          Taken off, last 30 days
        </Chip>
      </div>
      <PhotoList key={String(off)} which={off ? 'taken-off' : 'photos'} />
    </>
  )
}

function PhotoList({ which }: { which: 'photos' | 'taken-off' }) {
  const list = useWorkPhotos(which)
  const [asking, setAsking] = useState<Asking | null>(null)
  const outcome = useOutcome(() => setAsking(null))
  return (
    <>
      {outcome.bar}
      <Loaded query={list}>
        {({ photos }) =>
          photos.length === 0 ? (
            <EmptyState title={which === 'photos' ? 'Nothing to decide' : 'Nothing taken off'} body={which === 'photos' ? 'No photo is waiting for us.' : 'No photo was taken off in the last 30 days.'} />
          ) : (
            <>
              {which === 'photos' ? (
                <Capped shown={photos.length} which="50 due soonest" />
              ) : (
                <Capped shown={photos.length} which="latest 50 taken off" after="Older ones aren't listed." />
              )}
              <ul aria-label="Work photos" className="flex flex-col gap-2">
                {photos.map((p) => (
                  <li key={p.id}>
                    <PhotoItem photo={p} off={which === 'taken-off'} onAsk={(what) => setAsking({ photo: p, what })} onOver={outcome.over} />
                  </li>
                ))}
              </ul>
            </>
          )
        }
      </Loaded>
      {asking && <PhotoSheet asking={asking} onClose={() => setAsking(null)} onDone={outcome.done} onOver={outcome.over} />}
    </>
  )
}

/** "2 h left", or "Overdue by 1 day". */
function Due({ by }: { by: string }) {
  const left = Date.parse(by) - Date.now()
  if (left <= 0) return <Pill tone="bad">Overdue by {howLong(by)}</Pill>
  const hours = Math.floor(left / 3_600_000)
  return <Pill tone="warn">{hours >= 48 ? `${Math.floor(hours / 24)} days left` : hours >= 1 ? `${hours} h left` : 'Under an hour left'}</Pill>
}

/** One photo. `off`: in "Taken off" (or refused), where it can only be put back. */
export function PhotoItem({ photo: p, off, salon = true, onAsk, onOver }: { photo: TeamPhoto; off: boolean; salon?: boolean; onAsk: (what: Asking['what']) => void; onOver: () => void }) {
  const [shown, setShown] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const sending = useRef(false)
  const picture = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (shown) picture.current?.focus()
  }, [shown])
  const unseen = p.covered && !shown
  const waiting = !off && (p.reports.length > 0 || p.check !== null)
  const name = `${p.salonName}, ${p.serviceName ?? 'a service no longer offered'}`
  async function show() {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    setError(null)
    try {
      setShown((await adminApi.showWorkPhoto(p.id)).url)
    } catch (e) {
      if (isOver(e)) return onOver()
      setError(e)
    }
    sending.current = false
    setBusy(false)
  }
  return (
    <Card className="flex flex-col gap-2 text-sm">
      {salon && <SalonLink shopId={p.shopId} name={p.salonName} code={p.shopCode} />}
      <p className="font-semibold [overflow-wrap:anywhere]">{p.serviceName ?? 'A service no longer offered'}</p>
      <p className="flex flex-wrap gap-2">
        <Pill tone={p.state === 'ON' ? 'good' : p.state === 'HIDDEN' ? 'warn' : p.state === 'REFUSED' ? 'bad' : 'muted'}>
          {{ ON: 'On the page', HIDDEN: 'Hidden', REFUSED: 'Taken off', CHECKING: 'Not on the page yet' }[p.state]}
        </Pill>
        {waiting && p.dueBy && <Due by={p.dueBy} />}
      </p>
      {unseen ? (
        <div className="flex flex-col items-center gap-2 rounded-xl bg-raised p-4 text-center">
          <p>Covered: it may be upsetting.</p>
          <Button variant="secondary" className="text-sm" busy={busy} aria-label={`Show the photo: ${name}`} onClick={() => void show()}>
            Show it
          </Button>
          {error !== null && <Banner tone="bad">{failureText(error)}</Banner>}
        </div>
      ) : (
        <div ref={picture} tabIndex={-1}>
          <Photo url={p.covered ? shown : p.url} label="Work photo" whole />
        </div>
      )}
      {p.check && !off && <p className="font-semibold">{WHY_PERSON[p.check] ?? p.check}</p>}
      {p.refusal && <p>Refused for: {reasonText(p.refusal)}</p>}
      {p.reports.length > 0 && (
        <ul aria-label="Reports" className="flex flex-col gap-1">
          {p.reports.map((r, i) => (
            <li key={`${r.userId}-${i}`} className="[overflow-wrap:anywhere]">
              <span className="font-semibold">{REPORT_WORDS[r.reason] ?? r.reason}</span>
              <span className="text-muted">
                {' '}
                · {r.name ?? 'No name'} · {dateTimeIst(r.at)}
                {r.hid ? ' · hid it' : ''}
              </span>
              {r.falseBefore && <span className="text-warn"> · an earlier report of theirs was false</span>}
            </li>
          ))}
        </ul>
      )}
      {p.reports.length > 0 && <p className="text-muted">Who told us is for our team only. Never tell the owner.</p>}
      {p.reply && (
        <p className="[overflow-wrap:anywhere]">
          <span className="text-muted">Owner's reply{p.repliedAt ? `, ${dateTimeIst(p.repliedAt)}` : ''}: </span>
          {p.reply}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {off ? (
          <Button variant="secondary" className="text-sm" aria-label={`Put it back: ${name}`} disabled={unseen} onClick={() => onAsk('BACK')}>
            Put it back
          </Button>
        ) : (
          waiting && (
            <>
              <Button variant="secondary" className="text-sm" aria-label={`Put it back: ${name}`} disabled={unseen} onClick={() => onAsk('BACK')}>
                {p.state === 'ON' ? "It's fine" : p.state === 'CHECKING' ? 'Show it on the page' : 'Put it back'}
              </Button>
              <Button variant="danger" className="text-sm" aria-label={`Take it off: ${name}`} onClick={() => onAsk('OFF')}>
                Take it off
              </Button>
              <Button variant="secondary" className="text-sm" aria-label={`Can't tell: ${name}`} onClick={() => onAsk('CANT_TELL')}>
                Can't tell: keep it off
              </Button>
              {p.reports.length > 0 && (
                <Button variant="secondary" className="text-sm" aria-label={`The report was false: ${name}`} disabled={unseen} onClick={() => onAsk('FALSE_REPORT')}>
                  The report was false
                </Button>
              )}
            </>
          )
        )}
        {!off && p.state !== 'REFUSED' && (
          <Button variant="ghost" className="text-sm" aria-label={`Lock it: ${name}`} onClick={() => onAsk('LOCK')}>
            Lock it
          </Button>
        )}
      </div>
    </Card>
  )
}

const ASK: Record<Asking['what'], { title: string; body: string; yes: string }> = {
  BACK: { title: 'Put this photo on the page?', body: 'Customers see it. "This is me" and "under 18" can\'t hide it by themselves again.', yes: 'Yes, show it' },
  FALSE_REPORT: { title: 'The report was false?', body: "The photo goes on the page and can't be hidden that way again. That person's next reports come to us first.", yes: 'Yes, it was false' },
  OFF: { title: 'Take this photo off?', body: 'The owner is told, never who told us. The reason counts against the salon.', yes: 'Take it off' },
  CANT_TELL: { title: "Keep it off, because we can't tell?", body: 'It stays off the page, with no mark against the salon.', yes: 'Keep it off' },
  LOCK: { title: 'Lock this photo away?', body: 'Only for a picture nobody may see again, by the written procedure. It comes off, is locked, and the super admins are told.', yes: 'Yes, lock it' },
}

export function PhotoSheet({ asking: { photo, what }, onClose, onDone, onOver }: { asking: Asking; onClose: () => void; onDone: (text: string) => void; onOver: () => void }) {
  const [reason, setReason] = useState<string | null>(null)
  const words = ASK[what]
  return (
    <ActSheet
      title={words.title}
      yes={words.yes}
      danger={what === 'OFF' || what === 'LOCK'}
      disabled={what === 'OFF' && !reason}
      onClose={onClose}
      onOver={onOver}
      run={async () => {
        if (what === 'LOCK') await adminApi.lockWorkPhoto(photo.id)
        else await adminApi.decideWorkPhoto(photo.id, what, what === 'OFF' ? reason! : undefined)
        onDone(`${photo.salonName}: ${what === 'LOCK' ? 'the photo is locked away. The super admins are told.' : PHOTO_DONE[what]}`)
      }}
    >
      <p className="text-sm text-muted">
        {photo.salonName} · {photo.serviceName ?? 'a service no longer offered'}. {words.body}
      </p>
      {what === 'OFF' && <Reasons legend="Why?" options={PHOTO_REFUSALS} value={reason} onChange={setReason} />}
    </ActSheet>
  )
}
