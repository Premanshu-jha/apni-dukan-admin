import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { adminApi, keys, useSalonPrices } from '../../api/admin'
import { fieldError, isApiError } from '../../api/errors'
import type { SalonServiceFact, TeamPrice } from '../../api/types'
import { Banner, Button, Field, Spinner } from '../../components/ui'
import { rupees } from '../../lib/salon'
import { dateTimeIst } from '../../lib/time'
import { failureText } from '../checks/ActSheet'
import { readError } from '../checks/common'

/**
 * The prices on the Approve sheet, each with "Ask about this price": the owner gets the question in the app, and only his
 * yes changes the price. For super admins and the field agent checking this salon. `facts` (the shop's own list) shows
 * while the prices are read, or if they can't be.
 */
export function PriceCheck({ shopId, facts }: { shopId: string; facts: SalonServiceFact[] }) {
  const prices = useSalonPrices(shopId)
  const [open, setOpen] = useState<string | null>(null)
  return (
    <>
      <ul aria-label="Prices" className="flex flex-col divide-y divide-line rounded-xl bg-raised px-3 text-sm">
        {prices.data
          ? prices.data.prices.map((p) => (
              <Price key={p.serviceId} shopId={shopId} price={p} open={open === p.serviceId} onOpen={() => setOpen(p.serviceId)} onClose={() => setOpen(null)} />
            ))
          : facts.map((s) => (
              <li key={s.name} className="flex justify-between gap-3 py-2">
                <span className="min-w-0 [overflow-wrap:anywhere]">{s.name}</span>
                <span className="shrink-0 font-semibold">{rupees(s.pricePaise, s.priceIsFrom)}</span>
              </li>
            ))}
      </ul>
      {prices.isPending && <Spinner small label="Getting the prices you can ask about…" />}
      {prices.isError && (
        <Banner tone="warn">
          {prices.data ? "Couldn't refresh the prices" : "Can't ask about a price just now"}: {readError(prices.error)}{' '}
          <button type="button" className="min-h-11 font-semibold underline" onClick={() => void prices.refetch()}>
            Try again
          </button>
        </Banner>
      )}
    </>
  )
}

function Price({ shopId, price: p, open, onOpen, onClose }: { shopId: string; price: TeamPrice; open: boolean; onOpen: () => void; onClose: () => void }) {
  const qc = useQueryClient()
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const sending = useRef(false)
  const input = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (open) input.current?.querySelector('input')?.focus()
  }, [open])
  const amount = Number(typed)
  const paise = amount * 100
  const same = paise === p.pricePaise
  const ok = amount >= 1 && amount <= 100_000 && !same

  async function send() {
    if (!ok || sending.current) return
    sending.current = true
    setBusy(true)
    setError(null)
    try {
      qc.setQueryData(keys.salonPrices(shopId), await adminApi.askPrice(shopId, p.serviceId, paise))
      void qc.invalidateQueries({ queryKey: keys.priceGroup(shopId) })
      setTyped('')
      onClose()
    } catch (e) {
      setError(e)
      // The price or the service changed meanwhile: show it as it is now
      if (fieldError(e, 'pricePaise') || isApiError(e, 'SERVICE_NOT_FOUND')) void qc.invalidateQueries({ queryKey: keys.salonPrices(shopId) })
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  return (
    <li className="flex flex-col gap-1 py-2">
      <div className="flex justify-between gap-3">
        <span className="min-w-0 [overflow-wrap:anywhere]">{p.name}</span>
        <span className="shrink-0 font-semibold">{rupees(p.pricePaise, p.priceIsFrom)}</span>
      </div>
      {p.asked && (
        <p role="status" className="text-warn">
          Asked: change it to {rupees(p.asked.suggestedPaise, false)}? Waiting for the owner ({p.asked.byName ?? 'somebody who left'}, {dateTimeIst(p.asked.at)}).
        </p>
      )}
      {!p.asked && p.lastAnswer && <p className="text-muted">Last time we asked, the owner said {p.lastAnswer === 'YES' ? 'yes' : 'no'}.</p>}
      {open ? (
        <div ref={input} className="flex flex-col gap-2">
          <Field
            id={`ask-${p.serviceId}`}
            label={`What should ${p.name} cost? (₹)`}
            inputMode="numeric"
            maxLength={6}
            autoComplete="off"
            value={typed}
            onChange={(e) => setTyped(e.target.value.replace(/\D/g, ''))}
            // Enter sends the question, never the approval around it
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return
              e.preventDefault()
              void send()
            }}
            hint={same ? 'That is the price now.' : '₹1 to ₹1,00,000, whole rupees.'}
            error={fieldError(error, 'pricePaise')}
          />
          {ok && (
            <p className="text-muted [overflow-wrap:anywhere]">
              The owner reads: "We think {p.name} {rupees(p.pricePaise, false)} is typed wrong. Change it to {rupees(paise, false)}?"
            </p>
          )}
          {error !== null && !fieldError(error, 'pricePaise') && <Banner tone="bad">{failureText(error)}</Banner>}
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" className="text-sm" busy={busy} disabled={!ok} onClick={() => void send()}>
              Send the question
            </Button>
            <Button variant="secondary" className="text-sm" disabled={busy} onClick={onClose}>
              Don't ask
            </Button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="min-h-11 self-start text-link underline"
          aria-label={`${p.asked ? 'Ask a different price' : 'Ask about this price'}: ${p.name}`}
          onClick={() => {
            setError(null)
            setTyped('')
            onOpen()
          }}
        >
          {p.asked ? 'Ask a different price' : 'Ask about this price'}
        </button>
      )}
    </li>
  )
}
