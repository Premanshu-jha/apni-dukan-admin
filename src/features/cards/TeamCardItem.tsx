import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { adminApi } from '../../api/admin'
import { explain, isApiError, isNetwork } from '../../api/errors'
import type { CardOffReason, TeamCard } from '../../api/types'
import { Photo, ProcedureLink } from '../../components/Photo'
import { Banner, Button, Card, Pill, Sheet } from '../../components/ui'
import { dateIst, dateTimeIst } from '../../lib/time'
import { cardWords, coveredCard, designName, KIND_WORDS, LOCK_ASK, OFF_REASONS, offReasons } from './words'

/** What happened to a card just now, said at the top of the list; `undo`: the card to put back. */
export interface CardNotice {
  tone: 'good' | 'warn'
  text: string
  undo?: TeamCard
}

const NETWORK_AGAIN = "You're offline or the server can't be reached, so it may or may not have happened. Try again: doing it twice changes nothing."
const failure = (e: unknown) =>
  isNetwork(e) ? NETWORK_AGAIN : isApiError(e, 'CARD_NOT_FOUND') ? "This card isn't there any more. Close this and look at the list again." : explain(e)

/** The card as the backend has it now (a colleague may have acted since the list was read); null: gone. */
async function fresh(card: TeamCard): Promise<TeamCard | null> {
  return (await adminApi.salonCards(card.shopId)).find((c) => c.id === card.id) ?? null
}

/** Puts a taken-off card back; says so when a colleague already had. */
export async function putBack(card: TeamCard): Promise<CardNotice> {
  const now = await fresh(card)
  if (now && !now.takenOff) return { tone: 'warn', text: `${card.salonName}: already put back by someone else.` }
  await adminApi.putBackCard(card.id)
  return { tone: 'good', text: `${card.salonName}: put back. The owner isn't told; he turns it on again himself.` }
}

export function useCardsChanged() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: ['admin', 'salon-cards'] })
}

/**
 * The answer to what was just done: brought to the screen and given the focus, so it (and Undo) is seen and read out,
 * wherever in a long list the button was. `of` changes with each new answer.
 */
export function Answer({ of, children }: { of: unknown; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.focus({ preventScroll: true })
    ref.current?.scrollIntoView?.({ block: 'center' })
  }, [of])
  return (
    <div ref={ref} tabIndex={-1} className="flex flex-col gap-2">
      {children}
    </div>
  )
}

/** One card: the picture and the words (not drawn as the apps draw it), with what can be done to it. */
export function TeamCardItem({ card, onNotice, salonLink = true }: { card: TeamCard; onNotice: (n: CardNotice | null) => void; salonLink?: boolean }) {
  const changed = useCardsChanged()
  const [sheet, setSheet] = useState<'off' | 'back' | 'ai' | 'lock' | null>(null)
  const words = cardWords(card)
  const done = (n: CardNotice) => {
    setSheet(null)
    onNotice(n)
    void changed()
  }
  const name = `${card.salonName}, ${KIND_WORDS[card.kind].toLowerCase()}`
  // Taken off for its own picture: kept out of use, with no link; it can still be locked
  const kept = card.design === 0 && card.takenOff?.reason === 'PICTURE'
  const reportedAgain = Boolean(card.fineAt && card.lastReportAt && Date.parse(card.lastReportAt) > Date.parse(card.fineAt))
  // "It's fine" needs a report nobody has answered; an older backend has no such call (no `fineAt`)
  // A hidden card waits for our word even when nobody's report is left
  const hidden = Boolean(card.hiddenAt) && !card.takenOff
  const canSayFine = card.fineAt !== undefined && !card.takenOff && (hidden || (card.lastReportAt !== null && (card.fineAt === null || reportedAgain)))
  const [saying, setSaying] = useState(false)
  const [fineError, setFineError] = useState<unknown>(null)
  async function fine() {
    if (saying) return
    setSaying(true)
    setFineError(null)
    try {
      const now = await adminApi.cardFine(card.id, card.lastReportAt)
      const newer = now.lastReportAt !== null && (card.lastReportAt === null || Date.parse(now.lastReportAt) > Date.parse(card.lastReportAt))
      done(
        newer
          ? { tone: 'warn', text: `${card.salonName}: someone reported it again while you were looking, so it stays. Look once more.` }
          : { tone: 'good', text: `${card.salonName}: marked fine. It comes back if someone reports it again. Nobody is told.` },
      )
    } catch (e) {
      setFineError(e)
    }
    setSaying(false)
  }
  return (
    <Card className="flex flex-col gap-2 text-sm">
      {salonLink ? (
        <Link to={`/salon-cards/salon/${encodeURIComponent(card.shopId)}`} className="text-base font-semibold text-link underline [overflow-wrap:anywhere]">
          {card.salonName}
        </Link>
      ) : (
        <p className="text-base font-semibold [overflow-wrap:anywhere]">{KIND_WORDS[card.kind]}</p>
      )}
      <p className="text-muted">
        {salonLink ? `${KIND_WORDS[card.kind]} · ` : ''}Code {card.shopCode} · {designName(card.design)} · chosen {dateTimeIst(card.createdAt)}
      </p>
      <p className="flex flex-wrap gap-2">
        {card.takenOff ? <Pill tone="bad">Taken off</Pill> : hidden ? <Pill tone="warn">Hidden</Pill> : card.current ? <Pill tone={card.on ? 'good' : 'muted'}>{card.on ? 'On' : 'Stopped by owner'}</Pill> : <Pill tone="muted">Earlier card</Pill>}
        {card.reports > 0 && <Pill tone="warn">{card.reports === 1 ? '1 report' : `${card.reports} reports`}</Pill>}
        {card.madeWithAi && <Pill tone="muted">Made with AI</Pill>}
      </p>
      {hidden && <p className="font-semibold">{card.reports === 0 && !card.lastReportAt ? "Hidden. Nobody's report is left." : 'Hidden from everybody until you decide'}</p>}
      {card.lastReportAt && <p className="text-muted">Last told {dateTimeIst(card.lastReportAt)}</p>}
      {reportedAgain && <p className="font-semibold">Reported again. We looked at it on {dateIst(card.fineAt!)}.</p>}
      {card.fineAt && !reportedAgain && card.reports > 0 && <p className="text-muted">We looked on {dateIst(card.fineAt)}: it's fine.</p>}
      {card.takenOff && (
        <p>
          Taken off {dateTimeIst(card.takenOff.at)}: {OFF_REASONS[card.takenOff.reason] ?? card.takenOff.reason}
        </p>
      )}
      {card.photoUrl ? <Photo url={card.photoUrl} label="Card photo" whole covered={coveredCard(card)} /> : <p className="text-muted">{card.design !== 0 ? 'No photo: the design is a drawing.' : kept ? 'Kept out of use: no picture to show. "Put back" works without seeing it.' : 'No picture to show: it is gone or locked away.'}</p>}
      {words ? (
        <p className="[overflow-wrap:anywhere]">
          <span className="text-muted">{words.label}: </span>
          {words.text}
        </p>
      ) : (
        <p className="text-muted">No words.</p>
      )}
      {fineError !== null && <Banner tone="bad">{failure(fineError)}</Banner>}
      {canSayFine && <p className="text-muted">It's fine counts for this card. His other cards stay hidden if they carry something you haven't seen here.</p>}
      <div className="flex flex-wrap gap-2">
        {canSayFine && (
          <Button variant="secondary" className="text-sm" busy={saying} aria-label={`It's fine: ${name}`} onClick={() => void fine()}>
            It's fine
          </Button>
        )}
        {card.takenOff ? (
          <Button variant="secondary" className="text-sm" aria-label={`Put back: ${name}`} onClick={() => setSheet('back')}>
            Put back
          </Button>
        ) : (
          <Button variant="danger" className="text-sm" aria-label={`Take off: ${name}`} onClick={() => setSheet('off')}>
            Take off
          </Button>
        )}
        {card.design === 0 && (card.photoUrl || kept) && (
          <Button variant="danger" className="text-sm" aria-label={`Lock it: ${name}`} onClick={() => setSheet('lock')}>
            Lock it
          </Button>
        )}
        {card.photoUrl && !card.madeWithAi && (
          <Button variant="secondary" className="text-sm" aria-label={`Mark as made with AI: ${name}`} onClick={() => setSheet('ai')}>
            Mark as made with AI
          </Button>
        )}
      </div>
      {sheet === 'lock' && (
        <ConfirmSheet
          title="Lock this picture?"
          body={`${LOCK_ASK} Every card with it is taken off.`}
          yes="Yes, lock it"
          procedure
          run={async () => {
            await adminApi.lockCard(card.id)
            return { tone: 'good', text: `${card.salonName}: the picture is locked away. The super admins are told.` }
          }}
          onClose={() => setSheet(null)}
          onDone={done}
        />
      )}
      {sheet === 'off' && <TakeOffSheet card={card} onClose={() => setSheet(null)} onDone={done} />}
      {sheet === 'back' && (
        <ConfirmSheet
          title="Put this card back?"
          body="It can go out again, with every card that was taken off with it. The owner isn't told; he turns it on again himself."
          yes="Yes, put it back"
          run={() => putBack(card)}
          onClose={() => setSheet(null)}
          onDone={done}
        />
      )}
      {sheet === 'ai' && (
        <ConfirmSheet
          title="Mark as made with AI?"
          body={'Every card of this salon with this photo will say "Made with AI", also in messages already sent. It can\'t be undone here.'}
          yes="Yes, mark it"
          run={async () => {
            await adminApi.cardMadeWithAi(card.id)
            return { tone: 'good', text: `${card.salonName}: the photo now says "Made with AI".` }
          }}
          onClose={() => setSheet(null)}
          onDone={done}
        />
      )}
    </Card>
  )
}

function TakeOffSheet({ card, onClose, onDone }: { card: TeamCard; onClose: () => void; onDone: (n: CardNotice) => void }) {
  const [reason, setReason] = useState<CardOffReason | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const already = (c: TeamCard): CardNotice => ({
    tone: 'warn',
    text: `${card.salonName}: someone else had already taken this card off (${OFF_REASONS[c.takenOff!.reason] ?? c.takenOff!.reason}).`,
  })
  async function takeOff() {
    if (busy || !reason) return
    setBusy(true)
    setError(null)
    try {
      const now = await fresh(card)
      if (now?.takenOff) return onDone(already(now))
      const off = await adminApi.takeOffCard(card.id, reason)
      // Taken off between the look and the call: the backend keeps the first reason
      if (off.takenOff && off.takenOff.reason !== reason) return onDone(already(off))
      onDone({ tone: 'good', text: `${card.salonName}: card taken off.${card.current ? ' The owner is told why.' : ''}`, undo: off })
    } catch (e) {
      setError(e)
      setBusy(false)
    }
  }
  return (
    <Sheet open title={`Take off ${card.salonName}'s card?`} onClose={busy ? () => {} : onClose}>
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted">
          It stops at once everywhere, also in messages already sent. Every card of this salon with the same picture or words goes too (for "against our
          rules": only this one).
        </p>
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-sm font-medium text-muted">Why? The owner is told.</legend>
          {offReasons(card).map((r) => (
            <label key={r} className="flex min-h-11 items-center gap-3 rounded-xl border border-line px-3 text-sm">
              <input type="radio" name="off-reason" checked={reason === r} onChange={() => setReason(r)} />
              {OFF_REASONS[r]}
            </label>
          ))}
        </fieldset>
        {error !== null && <Banner tone="bad">{failure(error)}</Banner>}
        <Button busy={busy} disabled={!reason} onClick={() => void takeOff()}>
          Take it off
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          Keep it
        </Button>
      </div>
    </Sheet>
  )
}

export function ConfirmSheet({ title, body, yes, procedure = false, run, onClose, onDone }: { title: string; body: string; yes: string; procedure?: boolean; run: () => Promise<CardNotice>; onClose: () => void; onDone: (n: CardNotice) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  async function go() {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      onDone(await run())
    } catch (e) {
      setError(e)
      setBusy(false)
    }
  }
  return (
    <Sheet open title={title} onClose={busy ? () => {} : onClose}>
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted">{body}</p>
        {procedure && <ProcedureLink className="self-start" />}
        {error !== null && <Banner tone="bad">{failure(error)}</Banner>}
        <Button busy={busy} onClick={() => void go()}>
          {yes}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          Not now
        </Button>
      </div>
    </Sheet>
  )
}

/** The line at the top after an action, with Undo after a take-off (kept until the page is left or another action). */
export function CardNoticeBar({ notice, onNotice }: { notice: CardNotice; onNotice: (n: CardNotice | null) => void }) {
  const changed = useCardsChanged()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  async function undo() {
    if (busy || !notice.undo) return
    setBusy(true)
    setError(null)
    try {
      onNotice(await putBack(notice.undo))
      void changed()
    } catch (e) {
      setError(e)
    }
    setBusy(false)
  }
  return (
    <Answer of={notice}>
      <Banner tone={notice.tone}>
        <span className="flex flex-wrap items-center justify-between gap-2">
          <span>{notice.text}</span>
          {notice.undo && (
            <Button variant="secondary" className="text-sm" busy={busy} onClick={() => void undo()}>
              Undo
            </Button>
          )}
        </span>
      </Banner>
      {error !== null && <Banner tone="bad">{failure(error)}</Banner>}
    </Answer>
  )
}
