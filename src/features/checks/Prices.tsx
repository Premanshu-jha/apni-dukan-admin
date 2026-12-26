import { useState } from 'react'
import { adminApi, useCheckCounts, usePaidMore } from '../../api/admin'
import type { PriceCheckStep, PriceSalon } from '../../api/types'
import { Button, Card, EmptyState, Pill, TextArea } from '../../components/ui'
import { rupees } from '../../lib/salon'
import { dateIst, dateTimeIst } from '../../lib/time'
import { ActSheet } from './ActSheet'
import { Decisions, Loaded, More, SalonLink, useOutcome } from './common'
import { PAID_MORE_QUESTION } from './words'

const STEP: Record<PriceCheckStep, { button: string; title: string; body: string; done: string }> = {
  ASKED: {
    button: 'We asked the owner',
    title: 'You asked the owner?',
    body: `Ask first, without saying how many, who or when: "${PAID_MORE_QUESTION}" It stays on this list.`,
    done: 'marked as asked.',
  },
  EXPLAINED: { button: "It's explained", title: "It's explained?", body: "What was answered up to now doesn't count any more.", done: 'explained. It leaves the list.' },
  LATER: { button: 'Look again in 30 days', title: 'Look again in 30 days?', body: 'It leaves the list for 30 days. Nothing happens to the salon.', done: 'we look again in 30 days.' },
}

/** Salons where several customers say they paid more than their booking said. A question, never proof. */
export function Prices() {
  const list = usePaidMore()
  const counts = useCheckCounts()
  const [asking, setAsking] = useState<{ item: PriceSalon; step: PriceCheckStep } | null>(null)
  const outcome = useOutcome(() => setAsking(null))
  return (
    <>
      {outcome.bar}
      <Loaded query={list}>
        {(items) =>
          items.length === 0 ? (
            <EmptyState title="Nothing to ask about" body="No salon has several customers saying they paid more." />
          ) : (
            <>
              <p className="text-sm text-muted">Customers' answers, not proof: ask the owner. Nothing happens to a salon by itself, and nobody is named.</p>
              <More shown={items.length} total={counts.data?.prices} />
              <ul aria-label="Prices to ask about" className="flex flex-col gap-2">
                {items.map((s) => (
                  <li key={s.shopId}>
                    <Card className="flex flex-col gap-2 text-sm">
                      <SalonLink shopId={s.shopId} name={s.salonName} code={s.shopCode} />
                      <p className="text-base font-semibold">
                        {s.yes} of {s.answers} said they paid more, last 30 days
                      </p>
                      <p className="flex flex-wrap items-center gap-2 text-muted">
                        {s.people} different {s.people === 1 ? 'person' : 'people'}
                        {s.askedAt && <Pill tone="muted">Asked {dateIst(s.askedAt)}</Pill>}
                      </p>
                      <ul aria-label="The visits" className="flex flex-col gap-1">
                        {s.visits.map((v) => (
                          <li key={v.bookingId} className="[overflow-wrap:anywhere]">
                            {v.bookingNo} · {dateTimeIst(v.startsAt)} · booked at {rupees(v.pricePaise, false)} · {v.services}
                          </li>
                        ))}
                      </ul>
                      <Decisions items={s.earlier} about={false} />
                      <div className="flex flex-wrap gap-2">
                        {(Object.keys(STEP) as PriceCheckStep[])
                          .filter((step) => step !== 'ASKED' || !s.askedAt)
                          .map((step) => (
                            <Button key={step} variant="secondary" className="text-sm" aria-label={`${STEP[step].button}: ${s.salonName}`} onClick={() => setAsking({ item: s, step })}>
                              {STEP[step].button}
                            </Button>
                          ))}
                      </div>
                    </Card>
                  </li>
                ))}
              </ul>
            </>
          )
        }
      </Loaded>
      {asking && <StepSheet {...asking} onClose={() => setAsking(null)} onDone={outcome.done} onOver={outcome.over} />}
    </>
  )
}

function StepSheet({ item, step, onClose, onDone, onOver }: { item: PriceSalon; step: PriceCheckStep; onClose: () => void; onDone: (text: string) => void; onOver: () => void }) {
  const [note, setNote] = useState('')
  return (
    <ActSheet
      title={STEP[step].title}
      yes="Yes"
      onClose={onClose}
      onOver={onOver}
      run={async () => {
        await adminApi.paidMoreStep(item.shopId, step, note.trim() || undefined)
        onDone(`${item.salonName}: ${STEP[step].done}`)
      }}
    >
      <p className="text-sm text-muted">
        {item.salonName}. {STEP[step].body}
      </p>
      <TextArea id="price-step-note" label="Note (optional, our team only)" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
    </ActSheet>
  )
}
