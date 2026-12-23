import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router'
import { adminApi, keys, useCardChecks } from '../../api/admin'
import { explain, isApiError, isNetwork } from '../../api/errors'
import type { CardPart, StoppedCardSalon, TeamCheck, TeamChecks } from '../../api/types'
import { Photo } from '../../components/Photo'
import { Banner, Button, Card, Chip, EmptyState, ErrorState, Loading, Sheet } from '../../components/ui'
import { dateTimeIst, howLong } from '../../lib/time'
import { KIND_WORDS, PART_WORDS, PROBLEMS, refusalsFor, refusalText, WHY_WORDS } from './words'

type Asking = { check: TeamCheck; yes: boolean } | { allow: StoppedCardSalon } | null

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

  if (list.isPending) return <Loading />
  if (!data) return <ErrorState message={explain(list.error)} onRetry={() => void list.refetch()} />
  return (
    <>
      {list.isError && <Banner tone="warn">Couldn't refresh: {explain(list.error)} This may be out of date.</Banner>}
      {notice && <Banner tone={notice.tone}>{notice.text}</Banner>}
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
                {c.photoUrl ? <Photo url={c.photoUrl} label="Card photo" whole /> : c.checked.includes('PICTURE') && <p className="text-bad">There is no link to this picture.</p>}
                {c.words && (
                  <p className="[overflow-wrap:anywhere]">
                    <span className="text-muted">Words: </span>
                    {c.words}
                  </p>
                )}
                {c.madeWithAi && <p className="text-muted">Marked as made with AI.</p>}
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" className="text-sm" aria-label={`Show it: ${c.salonName}`} onClick={() => setAsking({ check: c, yes: true })}>
                    Show it
                  </Button>
                  <Button variant="danger" className="text-sm" aria-label={`Refuse: ${c.salonName}`} onClick={() => setAsking({ check: c, yes: false })}>
                    Refuse
                  </Button>
                </div>
              </Card>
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
              {s.locked && <p className="text-bad">A picture is locked away. Follow the written procedure.</p>}
              <Button variant="secondary" className="self-start text-sm" aria-label={`Allow again: ${s.salonName}`} onClick={() => setAsking({ allow: s })}>
                Allow again
              </Button>
            </Card>
          ))}
        </section>
      )}
      {asking && 'allow' in asking && <AllowSheet salon={asking.allow} onClose={() => setAsking(null)} onDone={done} />}
      {asking && 'check' in asking && <DecideSheet check={asking.check} yes={asking.yes} onClose={() => setAsking(null)} onDone={done} onOver={over} />}
    </>
  )
}

const failure = (e: unknown) =>
  isNetwork(e) ? "You're offline or the server can't be reached, so it may or may not have happened. Try again: if it did, you'll be told it is decided already." : explain(e)

function DecideSheet({ check, yes, onClose, onDone, onOver }: { check: TeamCheck; yes: boolean; onClose: () => void; onDone: (a: TeamChecks, text: string) => void; onOver: () => void }) {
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
      setError(e)
      setBusy(false)
    }
  }
  return (
    <Sheet open title={yes ? `Show ${check.salonName}'s card?` : `Refuse for ${check.salonName}?`} onClose={busy ? () => {} : onClose}>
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
            <p className="text-sm text-muted">The owner is told why. It can't be undone here.</p>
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
          {yes ? 'Yes, show it' : 'Refuse it'}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          Not now
        </Button>
      </div>
    </Sheet>
  )
}

function AllowSheet({ salon, onClose, onDone }: { salon: StoppedCardSalon; onClose: () => void; onDone: (a: TeamChecks, text: string) => void }) {
  // With a locked picture, never one tap: the written procedure first
  const [followed, setFollowed] = useState(!salon.locked)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  async function allow() {
    if (busy || !followed) return
    setBusy(true)
    setError(null)
    try {
      onDone(await adminApi.allowCardSalon(salon.shopId), `${salon.salonName}: may add its own pictures and words again.`)
    } catch (e) {
      setError(e)
      setBusy(false)
    }
  }
  return (
    <Sheet open title={`Allow ${salon.salonName} again?`} onClose={busy ? () => {} : onClose}>
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted">{salon.refusals} of its pictures or words were refused. It can add new ones again.</p>
        {salon.locked && (
          <label className="flex min-h-11 items-center gap-3 rounded-xl border border-bad/40 px-3 text-sm">
            <input type="checkbox" checked={followed} onChange={(e) => setFollowed(e.target.checked)} />
            I followed the written procedure for the locked picture
          </label>
        )}
        {error !== null && <Banner tone="bad">{failure(error)}</Banner>}
        <Button busy={busy} disabled={!followed} onClick={() => void allow()}>
          Yes, allow
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          Not now
        </Button>
      </div>
    </Sheet>
  )
}
