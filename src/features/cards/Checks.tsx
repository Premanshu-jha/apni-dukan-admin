import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { adminApi, keys, useCardChecks } from '../../api/admin'
import { explain, isApiError, isNetwork } from '../../api/errors'
import type { CardPart, LockedCardPicture, StoppedCardSalon, TeamCheck, TeamChecks } from '../../api/types'
import { Photo, ProcedureLink } from '../../components/Photo'
import { Banner, Button, Card, Chip, EmptyState, ErrorState, Loading, Sheet, TextArea } from '../../components/ui'
import { isOldLink, NOT_READ, sawLink, useReadAgain } from '../../lib/pictureAge'
import { dateTimeIst, howLong, longDateIst } from '../../lib/time'
import { Answer } from './TeamCardItem'
import { KIND_WORDS, LOCK_ASK, LOCKED_WHY, PART_WORDS, PROBLEMS, refusalsFor, refusalText, WHY_WORDS } from './words'

type Asking = { check: TeamCheck; yes: boolean } | { lock: TeamCheck } | { allow: StoppedCardSalon } | { unlock: LockedCardPicture } | null

/** "A person must decide": own pictures and words the check left to us, and salons stopped after too many refusals. */
export function Checks() {
  const qc = useQueryClient()
  const list = useCardChecks()
  const [asking, setAsking] = useState<Asking>(null)
  const [notice, setNotice] = useState<{ tone: 'good' | 'warn'; text: string } | null>(null)
  const data = list.data

  const done = (answer: TeamChecks, text: string) => {
    qc.setQueryData(keys.cardChecks, answer)
    setAsking(null)
    setNotice({ tone: 'good', text })
  }
  /** A colleague decided, or the owner chose something else: said, and the list is read again. */
  const over = () => {
    setAsking(null)
    setNotice({ tone: 'warn', text: 'Someone else decided this, or the owner chose something else. The list now shows what is left.' })
    void qc.invalidateQueries({ queryKey: keys.cardChecks })
  }

  const takenOff = () => {
    setAsking(null)
    setNotice({ tone: 'warn', text: 'We took a card with the same picture or words off. Put that back first, from the Taken off tab.' })
    void qc.invalidateQueries({ queryKey: keys.cardChecks })
  }

  if (list.isPending) return <Loading />
  if (!data) return <ErrorState message={explain(list.error)} onRetry={() => void list.refetch()} />
  return (
    <>
      {list.isError && <Banner tone="warn">Couldn't refresh: {explain(list.error)} This may be out of date.</Banner>}
      {notice && (
        <Answer of={notice}>
          <Banner tone={notice.tone}>{notice.text}</Banner>
        </Answer>
      )}
      {!data.on && <Banner tone="warn">Own pictures and words are switched off for now.</Banner>}
      {data.limitReached && <Banner tone="warn">Checks stopped for today.</Banner>}
      {data.problem && <Banner tone="bad">The AI refuses our account: {PROBLEMS[data.problem] ?? data.problem}.</Banner>}
      <p className="text-xs text-muted">
        Checks today: ${data.usdSpentToday.toFixed(2)} of ${data.usdPerDay.toFixed(2)}
      </p>
      {data.checks.length === 0 ? (
        <EmptyState title="Nothing to decide" body="No picture or words are waiting for a person." />
      ) : (
        <ul aria-label="To decide" className="flex flex-col gap-2">
          {data.checks.map((c) => (
            <li key={c.id}>
              <CheckItem check={c} onDecide={(yes) => setAsking({ check: c, yes })} onLock={() => setAsking({ lock: c })} onOver={over} />
            </li>
          ))}
        </ul>
      )}
      {data.stopped.length > 0 && (
        <section aria-labelledby="stopped" className="flex flex-col gap-2">
          <h2 id="stopped" className="font-semibold">
            Salons stopped from adding their own
          </h2>
          {data.stopped.map((s) => (
            <Card key={s.shopId} className="flex flex-col gap-1 text-sm">
              <p className="font-semibold [overflow-wrap:anywhere]">{s.salonName}</p>
              <p className="text-muted">
                Code {s.shopCode} · {s.refusals} refused
              </p>
              {s.locked ? (
                <p className="text-bad">A picture is locked away, so this salon can't be allowed again. Follow the written procedure.</p>
              ) : (
                <Button variant="secondary" className="self-start text-sm" aria-label={`Allow again: ${s.salonName}`} onClick={() => setAsking({ allow: s })}>
                  Allow again
                </Button>
              )}
            </Card>
          ))}
        </section>
      )}
      {data.locked?.length > 0 && <Locked pictures={data.locked} onUnlock={(x) => setAsking({ unlock: x })} />}
      {asking && 'unlock' in asking && <UnlockSheet picture={asking.unlock} onClose={() => setAsking(null)} onDone={done} onGone={over} />}
      {asking && 'lock' in asking && <LockSheet check={asking.lock} onClose={() => setAsking(null)} onDone={done} onOver={over} />}
      {asking && 'allow' in asking && <AllowSheet salon={asking.allow} onClose={() => setAsking(null)} onDone={done} />}
      {asking && 'check' in asking && <DecideSheet check={asking.check} yes={asking.yes} onClose={() => setAsking(null)} onDone={done} onOver={over} onTakenOff={takenOff} />}
    </>
  )
}

const failure = (e: unknown) =>
  isNetwork(e) ? "You're offline or the server can't be reached, so it may or may not have happened. Try again: if it did, you'll be told it is decided already." : explain(e)

function DecideSheet({ check, yes, onClose, onDone, onOver, onTakenOff }: { check: TeamCheck; yes: boolean; onClose: () => void; onDone: (a: TeamChecks, text: string) => void; onOver: () => void; onTakenOff: () => void }) {
  const [ai, setAi] = useState(false)
  const [part, setPart] = useState<CardPart | null>(check.checked.length === 1 ? check.checked[0] : null)
  const [reason, setReason] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  async function decide() {
    if (busy || (!yes && (!part || !reason))) return
    setBusy(true)
    setError(null)
    try {
      if (yes) onDone(await adminApi.cardCheckYes(check.id, ai), `${check.salonName}: it goes on. The owner is told.`)
      else onDone(await adminApi.cardCheckNo(check.id, part!, reason!), `${check.salonName}: refused. The owner is told why.`)
    } catch (e) {
      if (isApiError(e, 'CHECK_OVER') || isApiError(e, 'CHECK_NOT_FOUND')) return onOver()
      // A card with the same was taken off meanwhile: this one has left the list, and that one is put back first
      if (isApiError(e, 'CARD_TAKEN_OFF')) return onTakenOff()
      setError(e)
      setBusy(false)
    }
  }
  return (
    <Sheet open title={yes ? `Let ${check.salonName}'s card go on?` : `Refuse for ${check.salonName}?`} onClose={busy ? () => {} : onClose}>
      <div className="flex flex-col gap-3">
        {yes ? (
          <>
            <p className="text-sm text-muted">It goes to customers and the owner is told. If that turns out wrong, take the card off from the salon's cards.</p>
            {check.checked.includes('PICTURE') && !check.madeWithAi && (
              <label className="flex min-h-11 items-center gap-3 rounded-xl border border-line px-3 text-sm">
                <input type="checkbox" checked={ai} onChange={(e) => setAi(e.target.checked)} />
                Add "Made with AI" to the picture
              </label>
            )}
          </>
        ) : (
          <>
            <p className="text-sm text-muted">The owner is told why. The same picture or words are refused on the salon's other card too.</p>
            {check.checked.length > 1 && (
              <div role="group" aria-label="Which part" className="flex gap-2">
                {check.checked.map((p) => (
                  <Chip
                    key={p}
                    selected={part === p}
                    onClick={() => {
                      setPart(p)
                      setReason(null)
                    }}
                  >
                    {PART_WORDS[p]}
                  </Chip>
                ))}
              </div>
            )}
            {part && (
              <fieldset className="flex flex-col gap-1">
                <legend className="mb-1 text-sm font-medium text-muted">Why can't the {PART_WORDS[part].toLowerCase()} be shown?</legend>
                {refusalsFor(part).map((r) => (
                  <label key={r.code} className="flex min-h-11 items-center gap-3 rounded-xl border border-line px-3 text-sm">
                    <input type="radio" name="refusal" checked={reason === r.code} onChange={() => setReason(r.code)} />
                    {r.text}
                  </label>
                ))}
              </fieldset>
            )}
          </>
        )}
        {error !== null && <Banner tone="bad">{failure(error)}</Banner>}
        <Button busy={busy} disabled={!yes && (!part || !reason)} onClick={() => void decide()}>
          {yes ? 'Yes, let it go on' : 'Refuse it'}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          Not now
        </Button>
      </div>
    </Sheet>
  )
}

function AllowSheet({ salon, onClose, onDone }: { salon: StoppedCardSalon; onClose: () => void; onDone: (a: TeamChecks, text: string) => void }) {
  const qc = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const locked = isApiError(error, 'SALON_LOCKED')
  async function allow() {
    if (busy || locked) return
    setBusy(true)
    setError(null)
    try {
      onDone(await adminApi.allowCardSalon(salon.shopId), `${salon.salonName}: may add its own pictures and words again.`)
    } catch (e) {
      setError(e)
      setBusy(false)
      if (isApiError(e, 'SALON_LOCKED')) void qc.invalidateQueries({ queryKey: keys.cardChecks })
    }
  }
  return (
    <Sheet open title={`Allow ${salon.salonName} again?`} onClose={busy ? () => {} : onClose}>
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted">{salon.refusals} of its pictures or words were refused or taken off. It can add new ones again.</p>
        {error !== null && <Banner tone="bad">{locked ? "A picture of this salon is locked away, so it can't be allowed again." : failure(error)}</Banner>}
        <Button busy={busy} disabled={locked} onClick={() => void allow()}>
          Yes, allow
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          Not now
        </Button>
      </div>
    </Sheet>
  )
}

/** One card's own picture or words to decide. A hidden picture is fetched only when asked for. */
function CheckItem({ check: c, onDecide, onLock, onOver }: { check: TeamCheck; onDecide: (yes: boolean) => void; onLock: () => void; onOver: () => void }) {
  const [shown, setShown] = useState<string | null>(null)
  // Looked at once: "Let it go on" stays open after the picture was closed again
  const [seen, setSeen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  // A hidden one's link came from "Show it"; the others' come with the list, and each read renews them
  const photo = c.hidden ? shown : c.why === 'CHILD_SEEN' || c.why === 'HIDDEN' ? shown && c.photoUrl : c.photoUrl
  useEffect(() => {
    if (c.photoUrl) sawLink(c.photoUrl)
  }, [c.photoUrl])
  const { readAgain, reading, failed } = useReadAgain()
  // "Show it" is gone once the picture is here: the picture gets the focus
  const picture = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (shown) picture.current?.focus()
  }, [shown])
  // One the check saw a child in, or behind a reported card, waits for a tap too, also when the server sends its link
  const young = c.why === 'CHILD_SEEN' || c.why === 'HIDDEN'
  const waits = c.hidden || (young && c.photoUrl !== null)
  const unseen = waits && !seen
  async function show() {
    if (busy) return
    if (!c.hidden) {
      if (c.photoUrl && isOldLink(c.photoUrl) && !(await readAgain())) return
      setSeen(true)
      return setShown(c.photoUrl)
    }
    setBusy(true)
    setError(null)
    try {
      setShown((await adminApi.cardCheckShow(c.id)).photoUrl)
      setSeen(true)
    } catch (e) {
      if (isApiError(e, 'CHECK_OVER') || isApiError(e, 'CHECK_NOT_FOUND')) return onOver()
      setError(e)
    }
    setBusy(false)
  }
  return (
    <Card className="flex flex-col gap-2 text-sm">
      <Link to={`/salon-cards/salon/${encodeURIComponent(c.shopId)}`} className="text-base font-semibold text-link underline [overflow-wrap:anywhere]">
        {c.salonName}
      </Link>
      <p className="text-muted">
        {KIND_WORDS[c.kind]} · Code {c.shopCode} · waiting since {dateTimeIst(c.since)} ({howLong(c.since)})
      </p>
      <p className="font-semibold">{WHY_WORDS[c.why] ?? c.why}</p>
      {c.refused && (
        <p>
          The check said, about the {PART_WORDS[c.refused.part].toLowerCase()}: {refusalText(c.refused.reason).toLowerCase()}.
        </p>
      )}
      <p>Look at: {c.checked.map((p) => PART_WORDS[p].toLowerCase()).join(' and ')}.</p>
      {waits && !shown ? (
        <div className="flex flex-col items-center gap-2 rounded-xl bg-raised p-4 text-center">
          <p>{young ? 'Covered: it was reported, or may show a child.' : 'Nobody has checked this picture. It may be upsetting.'}</p>
          <p className="font-semibold text-warn">If it may show a child in a sexual way, don't open it: lock it, and follow the written procedure.</p>
          <ProcedureLink />
          <Button variant="secondary" className="text-sm" busy={busy || reading} aria-label={`Show the picture: ${c.salonName}`} onClick={() => void show()}>
            Show it
          </Button>
          {error !== null && <Banner tone="bad">{explain(error)}</Banner>}
          {failed && <Banner tone="bad">{NOT_READ}</Banner>}
        </div>
      ) : (
        photo && (
          <div ref={picture} tabIndex={-1} role="group" aria-label="The picture">
            <Photo url={photo} label="Card photo" whole held={c.hidden} onClosed={waits ? () => setShown(null) : undefined} />
          </div>
        )
      )}
      {c.words && (
        <p className="[overflow-wrap:anywhere]">
          <span className="text-muted">Words: </span>
          {c.words}
        </p>
      )}
      {c.madeWithAi && <p className="text-muted">Marked as made with AI.</p>}
      {unseen && <p className="text-muted">Look at the picture before letting it go on.</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" className="text-sm" disabled={unseen} aria-label={`Let it go on: ${c.salonName}`} onClick={() => onDecide(true)}>
          Let it go on
        </Button>
        <Button variant="danger" className="text-sm" aria-label={`Refuse: ${c.salonName}`} onClick={() => onDecide(false)}>
          Refuse
        </Button>
        {(c.hidden || c.photoUrl) && (
          <Button variant="ghost" className="text-sm" aria-label={`Lock it: ${c.salonName}`} onClick={onLock}>
            Lock it
          </Button>
        )}
      </div>
    </Card>
  )
}

function LockSheet({ check, onClose, onDone, onOver }: { check: TeamCheck; onClose: () => void; onDone: (a: TeamChecks, text: string) => void; onOver: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  async function lock() {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      onDone(await adminApi.cardCheckLock(check.id), `${check.salonName}: the picture is locked away. The super admins are told.`)
    } catch (e) {
      if (isApiError(e, 'CHECK_OVER') || isApiError(e, 'CHECK_NOT_FOUND')) return onOver()
      setError(e)
      setBusy(false)
    }
  }
  return (
    <Sheet open title="Lock this picture?" onClose={busy ? () => {} : onClose}>
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted">{LOCK_ASK}</p>
        <ProcedureLink className="self-start" />
        {error !== null && <Banner tone="bad">{failure(error)}</Banner>}
        <Button busy={busy} variant="danger" onClick={() => void lock()}>
          Yes, lock it
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          Not now
        </Button>
      </div>
    </Sheet>
  )
}

const LOCKED_KIND = { CARD: 'A card picture', WORK: 'A work photo', SHOP: 'A photo of the salon', CHAT: 'A picture or file from a chat or email' }
const lockedName = (p: LockedCardPicture) => (p.kind === 'CHAT' ? `Ticket CLZ-${p.ticketNumber}` : p.salonName || `Salon with code ${p.shopCode}`)

/** Locked pictures (super admins): no link and no picture, on purpose. */
function Locked({ pictures, onUnlock }: { pictures: LockedCardPicture[]; onUnlock: (p: LockedCardPicture) => void }) {
  return (
    <section aria-labelledby="locked" className="flex flex-col gap-2">
      <h2 id="locked" className="font-semibold">
        Locked pictures
      </h2>
      <Banner tone="warn">Follow the written procedure first. Don't open, send or delete these pictures.</Banner>
      <ProcedureLink className="self-start" />
      {pictures.map((p) => (
        <Card key={p.pictureId} className="flex flex-col gap-1 text-sm">
          <p className="font-semibold [overflow-wrap:anywhere]">{lockedName(p)}</p>
          {p.kind && <p>{LOCKED_KIND[p.kind]}</p>}
          <p className="text-muted">
            {p.kind === 'CHAT' ? '' : `Code ${p.shopCode} · `}locked {dateTimeIst(p.lockedAt)}
          </p>
          <p>{LOCKED_WHY[p.why] ?? p.why}</p>
          <p className="break-all text-muted">{p.storageKey}</p>
          <Button variant="secondary" className="self-start text-sm" aria-label={`Unlock: ${lockedName(p)}`} onClick={() => onUnlock(p)}>
            Unlock
          </Button>
        </Card>
      ))}
    </section>
  )
}

function UnlockSheet({ picture, onClose, onDone, onGone }: { picture: LockedCardPicture; onClose: () => void; onDone: (a: TeamChecks, text: string) => void; onGone: () => void }) {
  const [why, setWhy] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  async function unlock() {
    if (busy || !why.trim()) return
    setBusy(true)
    setError(null)
    try {
      onDone(await adminApi.unlockCardPicture(picture.pictureId, why.trim()), `${lockedName(picture)}: unlocked.`)
    } catch (e) {
      if (isApiError(e, 'NOT_LOCKED')) return onGone()
      setError(e)
      setBusy(false)
    }
  }
  return (
    <Sheet open title="Unlock this picture?" onClose={busy ? () => {} : onClose}>
      <div className="flex flex-col gap-3">
        {picture.keptUntil && (
          <p className="text-sm text-muted">It doesn't come back: it stays out of use until {longDateIst(picture.keptUntil)}, and then erases itself (when that day is over, within the hour).</p>
        )}
        <TextArea id="unlock-why" label="Why? It is kept." maxLength={500} value={why} onChange={(e) => setWhy(e.target.value)} />
        {error !== null && <Banner tone="bad">{failure(error)}</Banner>}
        <Button busy={busy} disabled={!why.trim()} onClick={() => void unlock()}>
          Unlock it
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          Not now
        </Button>
      </div>
    </Sheet>
  )
}
