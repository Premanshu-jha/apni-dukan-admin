import { useContext, useEffect, useRef, useState } from 'react'
import { adminApi, useWorkPhotos } from '../../api/admin'
import type { PhotoDecision, TeamPhoto } from '../../api/types'
import { Cover, CoverPhotos, Photo, ProcedureLink } from '../../components/Photo'
import { Banner, Button, Card, Chip, EmptyState, Pill } from '../../components/ui'
import { dateTimeIst } from '../../lib/time'
import { ActSheet, failureText, isOver, Reasons } from './ActSheet'
import { DueBy, Loaded, More, SalonLink, useGoTo, useOutcome } from './common'
import { ToldSheet } from './ToldSheet'
import { LOCK_ASK } from '../cards/words'
import { keptWords, PHOTO_DONE, PHOTO_REFUSALS, REPORT_WORDS, reasonText, TOLD_HOW, WHY_PERSON } from './words'

export type Asking = { photo: TeamPhoto; what: PhotoDecision | 'LOCK' | 'TOLD' | 'TELL' }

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
  useGoTo(list.data !== undefined)
  return (
    <>
      {outcome.bar}
      <Loaded query={list}>
        {(photos) =>
          photos.length === 0 ? (
            <EmptyState title={which === 'photos' ? 'Nothing to decide' : 'Nothing taken off'} body={which === 'photos' ? 'No photo is waiting for us.' : 'No photo was taken off in the last 30 days.'} />
          ) : (
            <>
              <ul aria-label="Work photos" className="flex flex-col gap-2">
                {photos.map((p) => (
                  <li key={p.id} id={`item-${p.id}`} tabIndex={-1} className="scroll-mt-20 outline-none!">
                    <PhotoItem photo={p} off={which === 'taken-off'} onAsk={(what) => setAsking({ photo: p, what })} onOver={outcome.over} />
                  </li>
                ))}
              </ul>
            </>
          )
        }
      </Loaded>
      <More query={list} />
      {asking && <PhotoSheet asking={asking} onClose={() => setAsking(null)} onDone={outcome.done} onOver={outcome.over} />}
    </>
  )
}

/** One photo. `off`: in "Taken off" (or refused), where it can only be put back. */
export function PhotoItem({ photo: p, off, salon = true, onAsk, onOver }: { photo: TeamPhoto; off: boolean; salon?: boolean; onAsk: (what: Asking['what']) => void; onOver: () => void }) {
  const [shown, setShown] = useState<string | null>(null)
  // Looked at once: the decisions stay open after the picture was closed again
  const [seen, setSeen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const sending = useRef(false)
  const picture = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (shown) picture.current?.focus()
  }, [shown])
  // Locked away, or kept out of use after we took it off: the server has no picture of it for anybody. An older backend
  // doesn't say which is locked: in "Taken off", one without a link is
  const newer = p.locked !== undefined
  const locked = p.locked ?? (off && !p.covered && p.url === null)
  const kept = !locked && Boolean(p.keptUntil)
  const gone = locked || kept
  const all = useContext(CoverPhotos)
  // Covered until tapped: what the server covers; anything somebody told us of (also by email, phone or chat) and we
  // haven't decided; what may show a child, also after it was taken off; and every photo of a salon's page with a report
  const young = p.reports.some((r) => r.reason === 'UNDER_18') || p.check === 'CHILD_SEEN' || p.refusal === 'UNDER_18'
  const suspect = young || p.reports.length > 0 || p.state === 'HIDDEN' || p.removedByOwner === true || p.refusal === 'SEXUAL'
  const covered = !gone && (p.covered || suspect || all !== false)
  const unseen = covered && !seen
  // A hidden one waits too when whoever told us has deleted their account
  const waiting = !off && !locked && (p.reports.length > 0 || p.check !== null || p.state === 'HIDDEN')
  // Said once it is decided: before that the salon hears nothing anyway
  const untold = p.ownerTold === false && (locked || (p.reports.length === 0 && p.check === null && p.state !== 'ON'))
  const name = `${p.salonName}, ${p.serviceName ?? 'a service no longer offered'}`
  async function show() {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    setError(null)
    try {
      setShown((await adminApi.showWorkPhoto(p.id)).url)
      setSeen(true)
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
        <Pill tone={locked ? 'bad' : p.state === 'ON' ? 'good' : p.state === 'HIDDEN' ? 'warn' : p.state === 'REFUSED' ? 'bad' : 'muted'}>
          {locked ? 'Locked' : { ON: 'On the page', HIDDEN: 'Hidden', REFUSED: 'Taken off', CHECKING: 'Not on the page yet' }[p.state]}
        </Pill>
        {waiting && p.dueBy && <DueBy by={p.dueBy} />}
      </p>
      {p.removedByOwner && <p className="font-semibold">The owner removed it. It is here until we decide.</p>}
      {gone ? (
        <p className="rounded-xl border border-dashed border-line p-4 text-center">{locked ? 'Locked: nobody can open it.' : keptWords(p.keptUntil!)}</p>
      ) : covered && !shown ? (
        <Cover
          focus={seen}
          why={`Covered: ${young ? 'somebody in it may be under 18' : p.reports.length > 0 || p.state === 'HIDDEN' ? 'somebody told us about it' : all === true && !p.covered && !suspect ? 'a photo of this salon is reported' : all === 'wait' && !p.covered && !suspect ? 'not opened yet' : all !== false && !p.covered && !suspect ? "we couldn't check for reports" : 'it may be upsetting'}.`}
          name={`the photo: ${name}`}
          busy={busy}
          onShow={() => void show()}
        >
          {error !== null && <Banner tone="bad">{failureText(error)}</Banner>}
        </Cover>
      ) : (
        <div ref={picture} tabIndex={-1}>
          {/* Tapped already, or nothing to cover */}
          <CoverPhotos.Provider value={false}>
            <Photo url={covered ? shown : p.url} label="Work photo" whole held={covered} onClosed={covered ? () => setShown(null) : undefined} />
          </CoverPhotos.Provider>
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
                · {r.how && r.how !== 'APP' ? TOLD_HOW[r.how] : (r.name ?? 'No name')} · {dateTimeIst(r.at)}
                {r.hid ? ' · hid it' : ''}
                {r.note ? ` · ${r.note}` : ''}
              </span>
              {r.falseBefore && <span className="text-warn"> · an earlier report of theirs was false</span>}
            </li>
          ))}
        </ul>
      )}
      {waiting && p.reports.some((r) => r.reason === 'ME') && (
        <p>Is it really them? Tap "Can't tell: keep it off". It stays off, nothing counts against the salon, and the owner reads that we couldn't be sure.</p>
      )}
      {p.reports.length > 0 && <p className="text-muted">Who told us is for our team only. Never tell the owner.</p>}
      {p.reply && (
        <p className="[overflow-wrap:anywhere]">
          <span className="text-muted">Owner's reply{p.repliedAt ? `, ${dateTimeIst(p.repliedAt)}` : ''}: </span>
          {p.reply}
        </p>
      )}
      {unseen && (waiting || off) && <p className="text-muted">Look at the photo before putting it back or calling the report false.</p>}
      {untold && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-warn/60 p-3">
          <p className="min-w-0 flex-1 text-warn">The salon doesn't know yet.</p>
          <Button variant="secondary" className="text-sm" aria-label={`Tell them: ${name}`} onClick={() => onAsk('TELL')}>
            Tell them
          </Button>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {locked ? (
          <p className="text-muted">Locked away: it can't be put back here.</p>
        ) : off ? (
          <Button variant="secondary" className="text-sm" aria-label={`Put it back: ${name}`} disabled={unseen} onClick={() => onAsk('BACK')}>
            Put it back
          </Button>
        ) : (
          waiting && (
            <>
              <Button variant="secondary" className="text-sm" aria-label={`Put it back: ${name}`} disabled={unseen} onClick={() => onAsk('BACK')}>
                {p.state === 'ON' || p.removedByOwner ? "It's fine" : p.state === 'CHECKING' ? 'Show it on the page' : 'Put it back'}
              </Button>
              <Button variant="danger" className="text-sm" aria-label={`Take it off: ${name}`} onClick={() => onAsk('OFF')}>
                Take it off
              </Button>
              <Button variant="secondary" className="text-sm" aria-label={`Can't tell: ${name}`} onClick={() => onAsk('CANT_TELL')}>
                Can't tell: keep it off
              </Button>
              {p.reports.some((r) => r.userId) && (
                <Button variant="secondary" className="text-sm" aria-label={`The report was false: ${name}`} disabled={unseen} onClick={() => onAsk('FALSE_REPORT')}>
                  The report was false
                </Button>
              )}
            </>
          )
        )}
        {!off && !waiting && p.state === 'ON' && (
          <>
            <Button variant="danger" className="text-sm" aria-label={`Somebody told us: take it down: ${name}`} onClick={() => onAsk('TOLD')}>
              Somebody told us: take it down
            </Button>
            <Button variant="secondary" className="text-sm" aria-label={`Take it off: ${name}`} onClick={() => onAsk('OFF')}>
              Take it off
            </Button>
          </>
        )}
        {!locked && (newer || (!off && p.state !== 'REFUSED')) && (
          <Button variant="ghost" className="text-sm" aria-label={`Lock it: ${name}`} onClick={() => onAsk('LOCK')}>
            Lock it
          </Button>
        )}
      </div>
    </Card>
  )
}

const ASK: Record<PhotoDecision | 'LOCK', { title: string; body: string; yes: string }> = {
  BACK: { title: 'Put this photo on the page?', body: 'Customers see it. "This is me" and "under 18" can\'t hide it by themselves again.', yes: 'Yes, show it' },
  FALSE_REPORT: { title: 'The report was false?', body: "The photo goes on the page and can't be hidden that way again. That person's next reports come to us first.", yes: 'Yes, it was false' },
  OFF: { title: 'Take this photo off?', body: 'The owner is told, never who told us. The reason counts against the salon.', yes: 'Take it off' },
  CANT_TELL: { title: "Keep it off, because we can't tell?", body: 'It stays off the page, with no mark against the salon.', yes: 'Keep it off' },
  LOCK: { title: 'Lock this photo away?', body: `It comes off the page. ${LOCK_ASK}`, yes: 'Yes, lock it' },
}

/** One the owner took away meanwhile doesn't come back: he removed it. */
const GONE: Record<'BACK' | 'FALSE_REPORT', { title: string; body: string; yes: string }> = {
  BACK: { title: 'This photo is fine?', body: "The owner removed it, so it doesn't come back. Nothing counts against the salon.", yes: "Yes, it's fine" },
  FALSE_REPORT: { title: 'The report was false?', body: "The owner removed the photo, so it doesn't come back. The next reports of whoever told us wrongly come to us first.", yes: 'Yes, it was false' },
}
const GONE_DONE = 'the photo was fine. The owner had removed it, so it is gone.'

type Outcome = { onClose: () => void; onDone: (text: string, item?: string) => void; onOver: () => void }

export function PhotoSheet({ asking: { photo, what }, ...on }: { asking: Asking } & Outcome) {
  if (what === 'TOLD') return <ToldSheet photo={photo} {...on} />
  return what === 'TELL' ? <TellSheet photo={photo} {...on} /> : <DecideSheet photo={photo} what={what} {...on} />
}

function TellSheet({ photo, onClose, onDone, onOver }: { photo: TeamPhoto } & Outcome) {
  return (
    <ActSheet
      title="Tell the salon now?"
      yes="Yes, tell them"
      onClose={onClose}
      onOver={onOver}
      run={async () => {
        await adminApi.tellPhotoOwner(photo.id)
        onDone(`${photo.salonName}: the owner is told.`)
      }}
    >
      <p className="text-sm text-muted">{photo.salonName}. The owner is told about this photo, never who told us.</p>
      <p className="text-sm font-semibold text-warn">If it may show a child in a sexual way, tell the salon nothing until the police agree.</p>
      <ProcedureLink className="self-start" />
    </ActSheet>
  )
}

function DecideSheet({ photo, what, onClose, onDone, onOver }: { photo: TeamPhoto; what: PhotoDecision | 'LOCK' } & Outcome) {
  const [reason, setReason] = useState<string | null>(null)
  const [liars, setLiars] = useState<string[]>([])
  const [later, setLater] = useState(false)
  // With several people in the app the server asks whose were false: only theirs count so. One we wrote down has no name
  const named = photo.reports.flatMap((r) => (r.userId ? [{ ...r, userId: r.userId }] : []))
  const whose = what === 'FALSE_REPORT' && named.length > 1
  const gone = photo.removedByOwner && (what === 'BACK' || what === 'FALSE_REPORT')
  const words = gone ? { ...ASK[what], ...GONE[what as 'BACK' | 'FALSE_REPORT'] } : ASK[what]
  // Nude, faked or under 18: the salon doesn't hear by itself; we choose when (an older backend always tells at once)
  const serious = photo.check === 'CHILD_SEEN' || photo.reports.some((r) => r.reason === 'NUDITY_OR_FAKE' || r.reason === 'UNDER_18') || reason === 'UNDER_18' || reason === 'SEXUAL'
  const choose = (what === 'OFF' || what === 'CANT_TELL') && photo.ownerTold !== undefined && serious
  const notYet = choose && later
  return (
    <ActSheet
      title={words.title}
      yes={words.yes}
      danger={what === 'OFF' || what === 'LOCK'}
      disabled={(what === 'OFF' && !reason) || (whose && liars.length === 0)}
      onClose={onClose}
      onOver={onOver}
      run={async () => {
        if (what === 'LOCK') await adminApi.lockWorkPhoto(photo.id)
        else {
          await adminApi.decideWorkPhoto(photo.id, what, {
            ...(what === 'OFF' ? { reason: reason! } : {}),
            ...(whose ? { falseReportsOf: liars } : {}),
            // What this screen showed: a colleague's decision since then isn't overwritten
            ...(photo.version !== undefined ? { version: photo.version } : {}),
            ...(notYet ? { tellOwner: false } : {}),
          })
        }
        const done = what === 'LOCK' ? 'the photo is locked away. The super admins are told.' : gone ? GONE_DONE : PHOTO_DONE[what]
        onDone(`${photo.salonName}: ${notYet ? `${what === 'OFF' ? 'the photo is taken off.' : 'the photo stays off.'} The salon doesn't know yet: tell them from the photo, in "Taken off" or on the salon's page.` : done}`)
      }}
    >
      <p className="text-sm text-muted">
        {photo.salonName} · {photo.serviceName ?? 'a service no longer offered'}. {choose ? words.body.replace('The owner is told, never who told us. ', '') : words.body}
      </p>
      {what === 'LOCK' && <ProcedureLink className="self-start" />}
      {what === 'OFF' && <Reasons legend="Why?" options={PHOTO_REFUSALS} value={reason} onChange={setReason} />}
      {choose && (
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-sm font-medium text-muted">The salon (never who told us)</legend>
          {[false, true].map((v) => (
            <label key={String(v)} className="flex min-h-11 items-center gap-3 rounded-xl border border-line px-3 text-sm">
              <input type="radio" name="tell" checked={later === v} onChange={() => setLater(v)} />
              {v ? 'Not yet' : 'Tell the salon now'}
            </label>
          ))}
        </fieldset>
      )}
      {whose && (
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-sm font-medium text-muted">Whose report was false? Only theirs counts so.</legend>
          {named.map((r) => (
            <label key={r.userId} className="flex min-h-11 items-center gap-3 rounded-xl border border-line px-3 text-sm">
              <input type="checkbox" checked={liars.includes(r.userId)} onChange={(e) => setLiars((now) => (e.target.checked ? [...now, r.userId] : now.filter((id) => id !== r.userId)))} />
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {r.name ?? 'No name'}: {REPORT_WORDS[r.reason] ?? r.reason}, {dateTimeIst(r.at)}
              </span>
            </label>
          ))}
        </fieldset>
      )}
    </ActSheet>
  )
}
