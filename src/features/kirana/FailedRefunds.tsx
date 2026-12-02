import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { explain, fieldError, isApiError } from '../../api/errors'
import { KIRANA_LIST_MAX, kiranaApi, kiranaKeys, useFailedRefunds } from '../../api/kirana'
import type { FailedRefund } from '../../api/types'
import { Banner, Button, Card, Page, Sheet, TextArea } from '../../components/ui'
import { telUrl } from '../../lib/links'
import { formatPhone } from '../../lib/phone'
import { dateTimeIst } from '../../lib/time'
import { CapNote, ListState, rupees } from './common'
import { REFUND_REASON_LABELS } from './labels'

/** Why "Settled" can't be sent yet: how it was paid back, 2 to 300 letters (KiranaChecks.SETTLE_NOTE). */
export function settleNoteProblem(note: string): string | null {
  const t = note.trim()
  if ((t.match(/\p{L}|\p{Nd}/gu) ?? []).length < 2) return 'Say how it was paid back (e.g. "Paid by UPI to 98480 44004")'
  if ([...t].length > 300) return 'At most 300 letters'
  return null
}

/**
 * /kirana/refunds (super admins): refunds Razorpay refused and not settled yet, newest first, with whose they are
 * (orders, shops, the customer's phone). A super admin pays one back by hand, then marks it settled: it leaves the list
 * (for every admin) and the customer sees the refund as done.
 */
export function FailedRefunds() {
  const list = useFailedRefunds()
  const rows = list.data ?? []
  const [settling, setSettling] = useState<FailedRefund | null>(null)
  const [notice, setNotice] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null)
  return (
    <Page title="Failed refunds" back="/kirana">
      <p className="text-sm text-muted">
        Refunds Razorpay refused, newest first. Call the customer, pay them back by hand (in Razorpay&apos;s dashboard with the payment id, or by UPI), then tap
        Settled and say how.
      </p>
      {notice && <Banner tone={notice.tone}>{notice.text}</Banner>}
      <ListState query={list} empty="No failed refunds" count={rows.length}>
        <CapNote shown={rows.length} max={KIRANA_LIST_MAX} what="refunds (newest first)" />
        <ul aria-label="Failed refunds" className="flex flex-col gap-2">
          {rows.map((r) => (
            <li key={r.id}>
              <Card className="flex flex-col gap-1">
                <p className="font-semibold tabular-nums">{rupees(r.amountPaise)}</p>
                {r.orderNos && <p className="text-sm [overflow-wrap:anywhere]">Order #{r.orderNos.split(', ').join(', #')}</p>}
                {r.shopNames && <p className="text-sm text-muted [overflow-wrap:anywhere]">{r.shopNames}</p>}
                <p className="text-sm">{REFUND_REASON_LABELS[r.reason] ?? r.reason}</p>
                {r.failure && <p className="text-sm text-bad [overflow-wrap:anywhere]">{r.failure}</p>}
                <p className="text-sm text-muted [overflow-wrap:anywhere]">
                  {r.paymentId && (
                    <>
                      Payment <span className="font-mono">{r.paymentId}</span> ·{' '}
                    </>
                  )}
                  {dateTimeIst(r.updatedAt)}
                </p>
                <div className="mt-1 flex flex-wrap gap-2">
                  {telUrl(r.customerPhone) ? (
                    <a href={telUrl(r.customerPhone)!} className="inline-flex min-h-11 items-center rounded-xl border border-line bg-raised px-4 text-sm hover:bg-line">
                      Call the customer · +91 {formatPhone(r.customerPhone)}
                    </a>
                  ) : (
                    <p className="text-sm text-muted">The customer deleted their account: no phone.</p>
                  )}
                  <Button variant="secondary" className="text-sm" onClick={() => setSettling(r)} aria-label={`Settled: ${rupees(r.amountPaise)} refund${r.orderNos ? ` of order #${r.orderNos}` : ''}`}>
                    Settled
                  </Button>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      </ListState>
      {settling && (
        <SettleSheet
          refund={settling}
          onClose={() => setSettling(null)}
          onDone={(n) => {
            setSettling(null)
            setNotice(n)
          }}
        />
      )}
    </Page>
  )
}

function SettleSheet({ refund, onClose, onDone }: { refund: FailedRefund; onClose: () => void; onDone: (n: { tone: 'good' | 'bad'; text: string }) => void }) {
  const qc = useQueryClient()
  const [note, setNote] = useState('')
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const problem = settleNoteProblem(note)
  const what = `${rupees(refund.amountPaise)}${refund.orderNos ? ` (order #${refund.orderNos})` : ''}`

  async function send() {
    if (busy) return
    setTried(true)
    if (problem) return
    setBusy(true)
    setError(null)
    try {
      await kiranaApi.settleRefund(refund.id, note.trim())
      qc.setQueryData<FailedRefund[]>(kiranaKeys.failedRefunds, (old) => old?.filter((x) => x.id !== refund.id))
      void qc.invalidateQueries({ queryKey: kiranaKeys.failedRefunds })
      void qc.invalidateQueries({ queryKey: kiranaKeys.waiting })
      onDone({ tone: 'good', text: `Settled: ${what}. The customer sees the refund as done.` })
    } catch (e) {
      if (isApiError(e, 'NOT_FAILED') || isApiError(e, 'NOT_FOUND')) {
        await qc.invalidateQueries({ queryKey: kiranaKeys.failedRefunds })
        onDone({ tone: 'bad', text: `${what}: ${explain(e)}` })
        return
      }
      setError(e)
      setBusy(false)
    }
  }

  return (
    <Sheet open title={`Settled ${what}?`} onClose={busy ? () => {} : onClose}>
      <form
        className="flex flex-col gap-3"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          void send()
        }}
      >
        <p className="text-sm text-muted">Only once the money is back with the customer. It leaves this list for everyone and can&apos;t be undone.</p>
        <TextArea
          id="settle-note"
          label="How it was paid back"
          maxLength={300}
          value={note}
          onChange={(e) => {
            setNote(e.target.value)
            setError(null)
          }}
          error={(tried && problem) || fieldError(error, 'note') || undefined}
        />
        {error !== null && !fieldError(error, 'note') && <Banner tone="bad">{explain(error)}</Banner>}
        <Button type="submit" busy={busy}>
          Mark settled
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          Not yet
        </Button>
      </form>
    </Sheet>
  )
}
