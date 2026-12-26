import { useState } from 'react'
import { adminApi } from '../../api/admin'
import { fieldError } from '../../api/errors'
import type { CountedService, PriceGroup, PriceGroupView } from '../../api/types'
import { Button, Field, TextArea } from '../../components/ui'
import { rupees } from '../../lib/salon'
import { dateIst, dateOnly, dateTimeIst } from '../../lib/time'
import { ActSheet, Reasons } from './ActSheet'
import { GROUP_WORDS, groupWords, rangeWords } from './words'

/**
 * A salon's price group as the backend works it out: the group, each service that counts with its price and ranges, where
 * it moves next, what is missing, the owner's note and our open questions. `onAsk`: ask the owner about one price.
 */
export function GroupFacts({ view: v, onAsk }: { view: PriceGroupView; onAsk?: (service: CountedService) => void }) {
  return (
    <div className="flex flex-col gap-2 text-sm">
      <p>
        <span className="text-base font-semibold">{groupWords(v.now)}</span>
        {!v.live && <span className="text-muted"> · what it gets once live</span>}
      </p>
      {v.next && (
        <p>
          Moves to <strong>{groupWords(v.next.group)}</strong> on {dateOnly(v.next.on)}, if the prices stay.
        </p>
      )}
      {v.correctsUntil && <p className="text-muted">Until {dateIst(v.correctsUntil)} the group follows a changed price at once.</p>}
      {v.counted.length > 0 ? (
        <ul aria-label="Services that count" className="flex flex-col gap-2">
          {v.counted.map((s) => (
            <li key={s.serviceId} className="flex flex-col gap-1">
              <div className="flex justify-between gap-3">
                <span className="min-w-0 [overflow-wrap:anywhere]">{s.serviceName}</span>
                <span className="shrink-0 font-semibold">{rupees(s.pricePaise, s.priceIsFrom)}</span>
              </div>
              <p className="text-muted">
                Alone: {groupWords(s.group)} ({rangeWords(s.ranges)})
              </p>
              {v.suggestions.some((q) => q.serviceId === s.serviceId) ? (
                <p className="text-warn">
                  Asked: change it to {rupees(v.suggestions.find((q) => q.serviceId === s.serviceId)!.suggestedPaise, false)}? Waiting for the owner.
                </p>
              ) : (
                onAsk && (
                  <Button variant="secondary" className="self-start text-sm" aria-label={`Ask about this price: ${s.serviceName}`} onClick={() => onAsk(s)}>
                    Ask about this price
                  </Button>
                )
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted">{v.bridalOnly ? 'Only wedding services: customers find it by searching Bridal.' : 'No common service counts yet.'}</p>
      )}
      {(v.fromPrices ?? []).length > 0 && (
        <p className="[overflow-wrap:anywhere]">
          Doesn't count, because the price says "from": {v.fromPrices!.map((s) => `${s.serviceName} ${rupees(s.pricePaise, true)}`).join(', ')}. The owner reads that one fixed price is needed.
        </p>
      )}
      {!v.now && v.missing.length > 0 && <p className="text-muted">Missing: {v.missing.join(', ')}</p>}
      {v.note && (
        <p className="[overflow-wrap:anywhere]">
          <span className="text-muted">The owner told us, {dateTimeIst(v.note.at)}: </span>
          {v.note.words}
          {v.note.answer && (
            <span className="text-muted">
              {' '}
              · {v.note.answer === 'RIGHT' ? 'We said the group is right' : 'We changed it'}
              {v.note.reason ? `: ${v.note.reason}` : ''}
            </span>
          )}
        </p>
      )}
    </div>
  )
}

/** "We think Haircut ₹2,000 is typed wrong. Change it to ₹200?": only the owner's yes changes a price. */
export function AskPriceSheet({
  shopId,
  salonName,
  service,
  onClose,
  onDone,
  onOver,
}: {
  shopId: string
  salonName: string
  service: CountedService
  onClose: () => void
  onDone: (text: string) => void
  onOver: () => void
}) {
  const [typed, setTyped] = useState('')
  const [error, setError] = useState<string>()
  const amount = Number(typed)
  const paise = amount * 100
  const same = paise === service.pricePaise
  const ok = amount >= 1 && amount <= 100_000 && !same
  return (
    <ActSheet
      title="Ask the owner about this price?"
      yes="Send the question"
      disabled={!ok}
      onClose={onClose}
      onOver={onOver}
      run={async () => {
        setError(undefined)
        try {
          await adminApi.suggestPrice(shopId, service.serviceId, paise)
        } catch (e) {
          setError(fieldError(e, 'pricePaise'))
          throw e
        }
        onDone(`${salonName}: the question is sent. The price changes only if the owner says yes.`)
      }}
    >
      <Field
        id="suggested-price"
        label={`What should ${service.serviceName} cost? (₹)`}
        inputMode="numeric"
        maxLength={6}
        value={typed}
        onChange={(e) => setTyped(e.target.value.replace(/\D/g, ''))}
        hint={same ? 'That is the price now.' : '₹1 to ₹1,00,000, whole rupees.'}
        error={error}
      />
      {ok && (
        <p className="rounded-xl bg-raised p-3 text-sm [overflow-wrap:anywhere]">
          The owner reads: "We think {service.serviceName} {rupees(service.pricePaise, false)} is typed wrong. Change it to {rupees(paise, false)}?"
        </p>
      )}
      <p className="text-sm text-muted">Nothing changes unless the owner says yes. A new question about the same service takes the old one's place.</p>
    </ActSheet>
  )
}

/** "The group is right" (answers the owner's note), with a reason he reads. */
export function GroupRightSheet({ noteId, salonName, onClose, onDone, onOver }: { noteId: string; salonName: string; onClose: () => void; onDone: (text: string) => void; onOver: () => void }) {
  const [reason, setReason] = useState('')
  return (
    <ActSheet
      title="The group is right?"
      yes="Send the answer"
      disabled={reason.trim().length < 2}
      onClose={onClose}
      onOver={onOver}
      run={async () => {
        await adminApi.groupIsRight(noteId, reason.trim())
        onDone(`${salonName}: answered. The group stays.`)
      }}
    >
      <TextArea id="right-reason" label="Why? The owner reads this." maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
    </ActSheet>
  )
}

/** Sets the group itself, never a price. Answers a waiting note. */
export function SetGroupSheet({
  shopId,
  salonName,
  now,
  onClose,
  onDone,
  onOver,
}: {
  shopId: string
  salonName: string
  now: PriceGroup | null
  onClose: () => void
  onDone: (text: string) => void
  onOver: () => void
}) {
  const [group, setGroup] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const options = [...Object.entries(GROUP_WORDS), ['NONE', 'No price group']].filter(([code]) => code !== (now ?? 'NONE')).map(([code, text]) => ({ code, text }))
  return (
    <ActSheet
      title="Change the price group?"
      yes="Change the group"
      disabled={!group || reason.trim().length < 2}
      onClose={onClose}
      onOver={onOver}
      run={async () => {
        const to = group === 'NONE' ? null : (group as PriceGroup)
        await adminApi.setPriceGroup(shopId, to, reason.trim())
        onDone(`${salonName}: the group is now ${groupWords(to)}. No price changed.`)
      }}
    >
      <p className="text-sm text-muted">
        {salonName}: now {groupWords(now)}. Prices don't change. When the prices later give another group, the usual 30 days run.
      </p>
      <Reasons legend="New group" options={options} value={group} onChange={setGroup} />
      <TextArea id="set-group-reason" label="Why? The owner may read this." maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
    </ActSheet>
  )
}
