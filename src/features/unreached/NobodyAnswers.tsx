import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { adminApi, keys } from '../../api/admin'
import { isApiError } from '../../api/errors'
import type { CustomerNumber, UnreachedBooking } from '../../api/types'
import { CopyButton } from '../../components/CopyButton'
import { Button } from '../../components/ui'
import { useFocusAfter } from '../../lib/focusAfter'
import { telUrl } from '../../lib/links'
import { formatPhone } from '../../lib/phone'
import { NUMBER_FROM_MS, numberProblem, tellCustomer, visitTime } from './words'

/**
 * "Nobody answers": the customer's number, so that our team can tell them not to set out. Asked for only on a tap (each
 * look is logged and counted), grey until 3 hours before the visit, and kept nowhere but on this screen: it goes with the
 * card, the page or "Hide the number".
 */
export function NobodyAnswers({ booking: b, now, onGone }: { booking: UnreachedBooking; now: number; onGone: () => void }) {
  const qc = useQueryClient()
  const [customer, setCustomer] = useState<CustomerNumber | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const asking = useRef(false)
  const focusAfter = useFocusAfter()
  const from = Date.parse(b.startsAt) - NUMBER_FROM_MS
  const early = now < from
  const id = `nobody-${b.bookingId}`

  async function ask() {
    if (asking.current) return
    asking.current = true
    setBusy(true)
    setProblem(null)
    try {
      setCustomer(await adminApi.unreachedCustomer(b.bookingId))
      focusAfter(() => document.getElementById(id))
    } catch (e) {
      if (isApiError(e, 'NOT_WAITING')) {
        onGone()
        void qc.invalidateQueries({ queryKey: keys.unreached })
      } else setProblem(numberProblem(e, Date.now()))
    } finally {
      asking.current = false
      setBusy(false)
    }
  }

  if (customer) {
    const name = customer.name ?? 'The customer'
    return (
      <div id={id} tabIndex={-1} role="group" aria-label={`Customer of booking ${b.bookingNo}`} className="flex flex-col gap-2 rounded-xl border border-line bg-raised p-3 outline-none focus-visible:ring-2 focus-visible:ring-brand">
        <p>
          {name}: <span className="font-semibold tabular-nums">{formatPhone(customer.phone)}</span>
        </p>
        <div className="flex flex-wrap gap-2">
          <a href={telUrl(customer.phone) ?? `tel:${customer.phone}`} aria-label={`Call the customer, booking ${b.bookingNo}`} className="inline-flex min-h-12 flex-1 items-center justify-center rounded-xl border border-line bg-surface px-5 font-semibold">
            Call
          </a>
          <CopyButton text={customer.phone} label="Copy" name={`Copy the customer's number, booking ${b.bookingNo}`} />
        </div>
        <p>Say: "{tellCustomer(b.startsAt, now)}"</p>
        {Date.parse(b.startsAt) > now && <p>It is true if they cancel before the salon sees the booking. Did they get a strike all the same? Take it off under Strikes.</p>}
        <p>On the way already? "If it is closed, tap 'I can't find the salon'. I'm still calling them."</p>
        <p className="font-medium text-warn">Don't tap Called: it is only for a salon you have spoken to. Tapped before the visit, a missed booking counts against the customer.</p>
        <Button
          variant="ghost"
          className="self-start border border-line text-sm"
          onClick={() => {
            setCustomer(null)
            focusAfter(() => document.getElementById(id))
          }}
        >
          Hide the number
        </Button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-1">
      <Button id={id} variant="secondary" className="self-start text-sm" busy={busy} disabled={early} aria-label={`Nobody answers: booking ${b.bookingNo}`} aria-describedby={`${id}-why`} onClick={() => void ask()}>
        Nobody answers
      </Button>
      <p id={`${id}-why`} className="text-muted">
        {early
          ? `From ${visitTime(new Date(from).toISOString(), now).replace(/^To/, 'to')} this shows the customer's number, so you can tell them not to set out. Until then, call the salon again.`
          : "Shows the customer's number, so you can tell them not to set out. Each look is logged."}
      </p>
      {problem && (
        <p role="alert" className="text-bad">
          {problem}
        </p>
      )}
    </div>
  )
}
