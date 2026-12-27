import { useRef, useState } from 'react'
import { adminApi } from '../../api/admin'
import { explain, isNetwork, phoneError } from '../../api/errors'
import type { AdminShop, WalkInNumberDeleted } from '../../api/types'
import { WalkInWhatsAppStatus } from '../../components/WalkInWhatsAppStatus'
import { Banner, Button, Card, Field, Sheet } from '../../components/ui'
import { normalizePhone } from '../../lib/phone'
import { resultText, shownNumber, WHAT_GOES, WHAT_STAYS } from './walkInNumber'

/**
 * A salon's page, for support (M11): a walk-in asked us to delete their number at this salon. One action in a sheet:
 * type or paste the number, read what goes, confirm with a second step that names the number, see what was deleted.
 * Nothing is kept on this device or written to the console; the number lives only in the open sheet.
 */
export function WalkInNumberSection({ shop }: { shop: AdminShop }) {
  const [open, setOpen] = useState(false)
  return (
    <section aria-labelledby="walk-in-number" className="flex flex-col gap-2">
      <h2 id="walk-in-number" className="font-semibold">Walk-in's number</h2>
      <Card className="flex flex-col gap-3 text-sm">
        <WalkInWhatsAppStatus />
        {shop.status === 'CLOSED' ? (
          <p className="text-muted">This salon is closed: its walk-in numbers were already deleted when it closed.</p>
        ) : (
          <>
            <p className="text-muted">
              A walk-in asked us to delete their mobile number at this salon? Delete it here. Only this salon's records of
              that number go.
            </p>
            <Button variant="secondary" onClick={() => setOpen(true)}>
              Delete a walk-in's number
            </Button>
          </>
        )}
      </Card>
      {open && <DeleteSheet shop={shop} onClose={() => setOpen(false)} />}
    </section>
  )
}

type Step = { at: 'enter' } | { at: 'confirm'; phone: string } | { at: 'done'; phone: string; result: WalkInNumberDeleted }

function DeleteSheet({ shop, onClose }: { shop: AdminShop; onClose: () => void }) {
  const [typed, setTyped] = useState('')
  const [shown, setShown] = useState(false)
  const [step, setStep] = useState<Step>({ at: 'enter' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  /** An earlier try's answer was lost (offline, timeout): it may have deleted already. */
  const [retried, setRetried] = useState(false)
  const sending = useRef(false)
  const normalized = normalizePhone(typed)
  const salon = `#${shop.shopCode} ${shop.name}`

  function next(e: React.FormEvent) {
    e.preventDefault()
    setShown(true)
    if (!normalized) return
    setError(null)
    setStep({ at: 'confirm', phone: normalized })
  }

  async function remove(phone: string) {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    setError(null)
    try {
      const result = await adminApi.deleteWalkInNumber(shop.id, phone)
      setStep({ at: 'done', phone, result })
    } catch (err) {
      if (isNetwork(err)) setRetried(true)
      // The backend's own phone check: back to the number, with why
      if (phoneError(err)) setStep({ at: 'enter' })
      setError(err)
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  const title = step.at === 'done' ? "Walk-in's number" : step.at === 'confirm' ? `Delete ${shownNumber(step.phone)}?` : "Delete a walk-in's number"

  return (
    <Sheet open title={title} onClose={busy ? () => {} : onClose} step={step.at === 'confirm' ? 'confirm' : undefined}>
      {step.at === 'enter' && (
        <form onSubmit={next} noValidate className="flex flex-col gap-4">
          <p className="text-sm text-muted [overflow-wrap:anywhere]">At {salon}.</p>
          <Field
            id="walk-in-phone"
            autoFocus
            label="Walk-in's mobile number"
            type="tel"
            inputMode="tel"
            autoComplete="off"
            placeholder="98480 12345"
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value)
              setError(null)
            }}
            hint="Type or paste it as they gave it: +91, 0 and spaces are fine."
            error={(shown && !normalized ? "That isn't a 10-digit Indian mobile number." : undefined) ?? phoneError(error)}
          />
          <div className="flex flex-col gap-2 text-sm">
            <p className="font-semibold">What goes, at this salon only:</p>
            <ul className="flex list-disc flex-col gap-1 pl-5" aria-label="What goes">
              {WHAT_GOES.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
            <p className="text-muted">{WHAT_STAYS}</p>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" className="flex-1">
              Next
            </Button>
          </div>
        </form>
      )}

      {step.at === 'confirm' && (
        <div className="flex flex-col gap-4">
          <p className="text-sm [overflow-wrap:anywhere]">
            This deletes <span className="font-semibold">{shownNumber(step.phone)}</span> at{' '}
            <span className="font-semibold">{salon}</span>: the number on their walk-in visits, their WhatsApp yes, their
            birthday, come-back reminders, waiting messages and their loyalty there. This can't be undone.
          </p>
          {error !== null && (
            <Banner tone="bad">
              {explain(error)}
              {isNetwork(error) && " We can't tell whether it was deleted; deleting again is safe."}
            </Banner>
          )}
          <div className="flex flex-col gap-2">
            {/* Focus on Back, never on the delete: an Enter left over from the Next can't delete */}
            <Button autoFocus variant="secondary" disabled={busy} onClick={() => setStep({ at: 'enter' })}>
              Back
            </Button>
            <Button variant="danger" busy={busy} onClick={() => void remove(step.phone)}>
              {busy ? 'Deleting…' : `Yes, delete ${shownNumber(step.phone)}`}
            </Button>
          </div>
        </div>
      )}

      {step.at === 'done' && <Done phone={step.phone} result={step.result} salon={salon} retried={retried} onClose={onClose} />}
    </Sheet>
  )
}

function Done({
  phone,
  result,
  salon,
  retried,
  onClose,
}: {
  phone: string
  result: WalkInNumberDeleted
  salon: string
  retried: boolean
  onClose: () => void
}) {
  const text = resultText(result, phone, salon, retried)
  return (
    <div className="flex flex-col gap-4">
      <Banner tone={text.tone}>
        <span className="block font-semibold">{text.title}</span>
        <span className="mt-1 block">{text.body}</span>
      </Banner>
      <Button autoFocus variant="secondary" onClick={onClose}>
        Done
      </Button>
    </div>
  )
}
