import { useState } from 'react'
import { adminApi, useWomenStaff } from '../../api/admin'
import type { TeamWomen } from '../../api/types'
import { Button, Card, EmptyState, Pill, TextArea } from '../../components/ui'
import { CATEGORY_LABELS } from '../../lib/labels'
import { withinADay } from '../../lib/due'
import { dateIst, dateTimeIst } from '../../lib/time'
import { ActSheet } from './ActSheet'
import { Decisions, DueBy, Loaded, More, SalonLink, useGoTo, useOutcome } from './common'
import { WOMEN_STATE } from './words'

export type WomenAsk = { item: TeamWomen; what: 'hide' | 'back' | 'off' }

/** "Women staff" that is hidden after a complaint, or that we took off. */
export function Women() {
  const list = useWomenStaff()
  const [asking, setAsking] = useState<WomenAsk | null>(null)
  const outcome = useOutcome(() => setAsking(null))
  useGoTo(list.data !== undefined)
  return (
    <>
      {outcome.bar}
      <p className="text-sm text-muted">To hide it after a complaint, open the salon's page (from its ticket, its business page, or by its code above).</p>
      <Loaded query={list}>
        {(items) =>
          items.length === 0 ? (
            <EmptyState title="Nothing to decide" body='No "Women staff" is hidden or taken off.' />
          ) : (
            <>
              <ul aria-label="Women staff" className="flex flex-col gap-2">
                {items.map((w) => (
                  <li key={w.shopId} id={`item-${w.shopId}`} tabIndex={-1} className="scroll-mt-20 outline-none!">
                    <WomenItem item={w} onAsk={(what) => setAsking({ item: w, what })} />
                  </li>
                ))}
              </ul>
            </>
          )
        }
      </Loaded>
      <More query={list} />
      {asking && <WomenSheet asking={asking} onClose={() => setAsking(null)} onDone={outcome.done} onOver={outcome.over} />}
    </>
  )
}

export function WomenItem({ item: w, salon = true, onAsk }: { item: TeamWomen; salon?: boolean; onAsk: (what: WomenAsk['what']) => void }) {
  return (
    <Card className="flex flex-col gap-2 text-sm">
      {salon && <SalonLink shopId={w.shopId} name={w.salonName} />}
      <p className="flex flex-wrap items-center gap-2">
        <Pill tone={w.state === 'ON' ? 'good' : w.state === 'HIDDEN' ? 'warn' : w.state === 'STOPPED' ? 'bad' : 'muted'}>{WOMEN_STATE[w.state] ?? w.state}</Pill>
        {w.state === 'HIDDEN' && w.hiddenAt && <DueBy by={withinADay(w.hiddenAt)} />}
        <span className="text-muted">{CATEGORY_LABELS[w.category]}</span>
      </p>
      {w.women.length > 0 ? (
        <ul aria-label="Ticked">
          {w.women.map((x) => (
            <li key={x.staffId} className="[overflow-wrap:anywhere]">
              {x.name} <span className="text-muted">· said yes {dateIst(x.saidYesAt)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted">Nobody is ticked.</p>
      )}
      {w.complaint && (
        <p className="[overflow-wrap:anywhere]">
          <span className="text-muted">What we were told{w.hiddenAt ? `, hidden ${dateTimeIst(w.hiddenAt)}` : ''}: </span>
          {w.complaint}
        </p>
      )}
      {w.reply && (
        <p className="[overflow-wrap:anywhere]">
          <span className="text-muted">Owner's reply{w.repliedAt ? `, ${dateTimeIst(w.repliedAt)}` : ''}: </span>
          {w.reply}
        </p>
      )}
      <Decisions items={w.decisions} about={false} />
      <div className="flex flex-wrap gap-2">
        {w.state === 'ON' && (
          <Button variant="danger" className="text-sm" aria-label={`Credible complaint, hide it: ${w.salonName}`} onClick={() => onAsk('hide')}>
            Credible complaint: hide it
          </Button>
        )}
        {w.state === 'HIDDEN' && (
          <>
            <Button variant="secondary" className="text-sm" aria-label={`It's true, show it again: ${w.salonName}`} onClick={() => onAsk('back')}>
              It's true: show it again
            </Button>
            <Button variant="danger" className="text-sm" aria-label={`Take it off: ${w.salonName}`} onClick={() => onAsk('off')}>
              Take it off
            </Button>
          </>
        )}
        {w.state === 'STOPPED' && (
          <Button variant="secondary" className="text-sm" aria-label={`Allow again: ${w.salonName}`} onClick={() => onAsk('back')}>
            Allow again
          </Button>
        )}
      </div>
    </Card>
  )
}

export function WomenSheet({ asking: { item, what }, onClose, onDone, onOver }: { asking: WomenAsk; onClose: () => void; onDone: (text: string) => void; onOver: () => void }) {
  const [words, setWords] = useState('')
  const typed = what !== 'back'
  const stopped = item.state === 'STOPPED'
  const title = what === 'hide' ? 'Hide "Women staff"?' : what === 'off' ? 'Take "Women staff" off?' : stopped ? 'Allow "Women staff" again?' : 'Show "Women staff" again?'
  return (
    <ActSheet
      title={title}
      yes={what === 'hide' ? 'Hide it' : what === 'off' ? 'Take it off' : stopped ? 'Yes, allow' : 'Yes, show it'}
      danger={typed}
      disabled={typed && !words.trim()}
      onClose={onClose}
      onOver={onOver}
      run={async () => {
        if (what === 'hide') await adminApi.hideWomenStaff(item.shopId, words.trim())
        else if (what === 'off') await adminApi.takeWomenStaffOff(item.shopId, words.trim())
        else await adminApi.womenStaffBack(item.shopId)
        onDone(`${item.salonName}: ${what === 'hide' ? 'hidden. The owner is told.' : what === 'off' ? 'taken off. The owner is told.' : stopped ? 'the owner may tick it again. He is told.' : 'shown again. The owner is told.'}`)
      }}
    >
      <p className="text-sm text-muted">
        {item.salonName}.{' '}
        {what === 'hide'
          ? "Customers don't see it or filter by it until we decide. The owner is told at once, never who told us."
          : what === 'off'
            ? "The ticks are removed and the owner can't tick again until we allow it."
            : stopped
              ? 'The owner can tick it again.'
              : 'Customers see it again.'}
      </p>
      {typed && (
        <TextArea
          id="women-words"
          label={what === 'hide' ? 'What we were told (our team only; no customer name or number)' : 'Note (our team only)'}
          maxLength={500}
          value={words}
          onChange={(e) => setWords(e.target.value)}
        />
      )}
    </ActSheet>
  )
}
