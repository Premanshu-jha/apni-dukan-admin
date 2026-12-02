import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ApiError, explain, isApiError } from '../../api/errors'
import { KIRANA_LIST_MAX, kiranaApi, kiranaKeys, useOpenOrders } from '../../api/kirana'
import type { OpenOrder } from '../../api/types'
import { useAdmin } from '../../app/guards'
import { Banner, Button, Card, Page, Pill, Sheet, TextArea } from '../../components/ui'
import { telUrl } from '../../lib/links'
import { formatPhone } from '../../lib/phone'
import { dateTimeIst, howLong } from '../../lib/time'
import { useNow } from '../../lib/useNow'
import { CapNote, ListState, ShopLink } from './common'
import { CLOSED_ORDER_LABELS, ORDER_STATUS_LABELS } from './labels'
import { canCancelOrders } from './menu'

/** Why the cancel can't be sent yet: the customer is told the reason, 2 to 200 letters (KiranaChecks.VOID_REASON). */
export function cancelReasonProblem(reason: string): string | null {
  const t = reason.trim()
  if ((t.match(/\p{L}|\p{Nd}/gu) ?? []).length < 2) return 'Say why (the customer is told)'
  if ([...t].length > 200) return 'At most 200 letters'
  return null
}

/** 409 WRONG_STATUS on a cancel: the order closed meanwhile (details.status says how). */
export function closedMeanwhile(e: unknown): string | null {
  if (!(e instanceof ApiError) || e.code !== 'WRONG_STATUS') return null
  const status = String(e.details.status ?? '')
  // Cancelled: maybe by this admin's own earlier tap whose answer was lost, so it isn't "nothing was cancelled"
  if (status === 'CANCELLED') {
    return 'This order is cancelled already (by an earlier tap of yours or by someone else): it was refunded in full. The list now shows what is left.'
  }
  const now = CLOSED_ORDER_LABELS[status]
  return `This order isn't open any more${now ? ` (it was ${now} meanwhile)` : ''}: nothing was cancelled. The list now shows what is left.`
}

/**
 * /kirana/orders (the field team): paid orders still open 2 hours after they were placed, oldest first, to call the
 * shop about. A super admin can cancel one no one can finish (refunded in full), with the reason, behind a confirm
 * sheet; a field agent doesn't see Cancel (the backend refuses them).
 */
export function OpenOrders() {
  const me = useAdmin()
  const list = useOpenOrders()
  const now = useNow(60_000)
  const rows = list.data ?? []
  const [cancelling, setCancelling] = useState<OpenOrder | null>(null)
  const [notice, setNotice] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null)
  const mayCancel = canCancelOrders(me.adminRole)

  return (
    <Page title="Open orders" back="/kirana">
      <p className="text-sm text-muted">Paid orders still open 2 hours after they were placed, oldest first. Call the shop to finish them.</p>
      {notice && <Banner tone={notice.tone}>{notice.text}</Banner>}
      <ListState query={list} empty="No order is stuck" emptyBody="Paid orders still open after 2 hours show up here." count={rows.length}>
        <CapNote shown={rows.length} max={KIRANA_LIST_MAX} what="orders (oldest first)" />
        <ul aria-label="Open orders" className="flex flex-col gap-2">
          {rows.map((o) => (
            <li key={o.id}>
              <Card className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold tabular-nums">Order #{o.orderNo}</span>
                  <Pill tone="warn">{ORDER_STATUS_LABELS[o.status] ?? o.status}</Pill>
                </div>
                <ShopLink id={o.shopId} name={o.shopName} />
                <p className="text-sm text-muted">
                  Placed {dateTimeIst(o.placedAt)} ({howLong(o.placedAt, now)} ago)
                </p>
                <div className="flex flex-wrap gap-2">
                  {telUrl(o.shopPhone) && (
                    <a href={telUrl(o.shopPhone)!} className="inline-flex min-h-11 items-center rounded-xl border border-line bg-raised px-4 text-sm hover:bg-line">
                      Call the shop · +91 {formatPhone(o.shopPhone)}
                    </a>
                  )}
                  {mayCancel && (
                    <Button variant="danger" className="text-sm" onClick={() => { setNotice(null); setCancelling(o) }}>
                      Cancel and refund
                    </Button>
                  )}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      </ListState>
      {cancelling && (
        <CancelSheet
          order={cancelling}
          onClose={() => setCancelling(null)}
          onDone={(n) => {
            setCancelling(null)
            setNotice(n)
          }}
        />
      )}
    </Page>
  )
}

function CancelSheet({ order, onClose, onDone }: { order: OpenOrder; onClose: () => void; onDone: (n: { tone: 'good' | 'bad'; text: string }) => void }) {
  const qc = useQueryClient()
  const [reason, setReason] = useState('')
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const problem = cancelReasonProblem(reason)

  async function send() {
    if (busy) return
    setTried(true)
    if (problem) return
    setBusy(true)
    setError(null)
    try {
      await kiranaApi.cancelOrder(order.id, reason.trim())
      qc.setQueryData<OpenOrder[]>(kiranaKeys.openOrders, (old) => old?.filter((x) => x.id !== order.id))
      void qc.invalidateQueries({ queryKey: kiranaKeys.openOrders })
      void qc.invalidateQueries({ queryKey: kiranaKeys.waiting })
      onDone({ tone: 'good', text: `Order #${order.orderNo} cancelled. The customer is refunded in full and told why.` })
    } catch (e) {
      const closed = closedMeanwhile(e)
      if (closed || (e instanceof ApiError && e.status === 404 && !isApiError(e, 'NOT_ALLOWED'))) {
        await qc.invalidateQueries({ queryKey: kiranaKeys.openOrders })
        onDone({ tone: 'bad', text: `Order #${order.orderNo}: ${closed ?? 'This order is no longer there. The list now shows what is left.'}` })
        return
      }
      setError(e)
      setBusy(false)
    }
  }

  return (
    <Sheet open title={`Cancel order #${order.orderNo}?`} onClose={busy ? () => {} : onClose}>
      <form
        className="flex flex-col gap-3"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          void send()
        }}
      >
        <p className="text-sm text-muted [overflow-wrap:anywhere]">
          {order.shopName}&apos;s order. The customer is refunded in full and every shop&apos;s stock goes back. This can&apos;t be undone.
        </p>
        <TextArea
          id="cancel-reason"
          label="Why (the customer is told)"
          maxLength={200}
          value={reason}
          onChange={(e) => {
            setReason(e.target.value)
            setError(null)
          }}
          error={(tried && problem) || undefined}
        />
        {error !== null && <Banner tone="bad">{explain(error)}</Banner>}
        <Button type="submit" variant="danger" busy={busy}>
          Cancel the order and refund
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          Keep the order
        </Button>
      </form>
    </Sheet>
  )
}
