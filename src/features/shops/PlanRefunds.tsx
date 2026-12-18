import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router'
import { adminApi, keys, useSubscriptionRefundsFailing, useSubscriptionsWaiting } from '../../api/admin'
import { explain, fieldError, isApiError } from '../../api/errors'
import type { SubscriptionRefundFailing } from '../../api/types'
import { Banner, Button, Card, EmptyState, ErrorState, Loading, Page, Sheet, TextArea } from '../../components/ui'
import { nextInList, useFocusAfter } from '../../lib/focusAfter'
import { dateTimeIst } from '../../lib/time'
import { cancelsStuckText, partPaidText, PLAN_REFUND_REASONS, PLAN_REFUNDS_MAX, rupeesOf, settledNoteProblem, settleErrorText } from './paymentTools'

/**
 * /payments/refunds (super admins, backend #117 D6): salon plans' refunds that aren't going through (Razorpay failed
 * them, or 3 tries), newest first. Pay one back by hand (Razorpay's dashboard, with the payment id), then "Paid back
 * by hand" with how: it leaves the list and is never tried again.
 */
export function PlanRefunds() {
  const list = useSubscriptionRefundsFailing()
  const rows = list.data ?? []
  const waiting = useSubscriptionsWaiting(true).data
  const cancelsStuck = waiting?.cancelsStuck ?? 0
  // The By hand list's count (backend #155); missing from an older backend: the entry without a number
  const byHand = waiting?.byHand
  const [settling, setSettling] = useState<SubscriptionRefundFailing | null>(null)
  const [notice, setNotice] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null)
  const focusAfter = useFocusAfter()
  return (
    <Page title="Refunds failing (salon plans)" back="/more">
      <p className="text-sm text-muted">
        Refunds of salon plan payments that Razorpay keeps failing, newest first.
        {/* Each row says what to do (todo, backend 36352fb); only without it (an older backend), the general step */}
        {(rows.length === 0 || rows.some((r) => !r.todo)) && (
          <>
            {' '}
            Refund it in Razorpay&apos;s dashboard with the payment id: it leaves this list by itself within about 10 minutes once Razorpay&apos;s refunds cover the
            full amount. Use Paid back by hand only for money returned outside Razorpay.
          </>
        )}
      </p>
      {/* Deepak's 1 (backend #155): the other payment items only a person can finish */}
      <Link
        to="/payments/by-hand"
        className="flex min-h-12 items-center justify-between rounded-xl border border-line bg-surface px-4 font-semibold hover:bg-raised"
      >
        <span>
          By hand
          {byHand !== undefined && <span className={byHand > 0 ? 'text-bad' : 'text-muted'}>{` (${byHand})`}</span>}
        </span>
        <span aria-hidden>›</span>
      </Link>
      {cancelsStuck > 0 && (
        <Banner tone="bad">
          <span className="block font-semibold">{cancelsStuckText(cancelsStuck)}</span>
          <span className="mt-1 block">The server keeps asking Razorpay to cancel. Each such salon&apos;s page says &quot;AutoPay stop pending&quot;.</span>
        </Banner>
      )}
      {notice && (
        <div id="plan-refunds-notice" tabIndex={-1} className="outline-none focus-visible:ring-2 focus-visible:ring-brand rounded-xl">
          <Banner tone={notice.tone}>{notice.text}</Banner>
        </div>
      )}
      {list.isPending ? (
        <Loading />
      ) : list.isError ? (
        <ErrorState message={explain(list.error)} onRetry={() => void list.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState title="No refunds failing" body="Every salon plan refund has gone through." />
      ) : (
        <>
          {rows.length >= PLAN_REFUNDS_MAX && <Banner tone="warn">Only the newest {PLAN_REFUNDS_MAX} are shown. Settle these and the older ones come up.</Banner>}
          <ul id="plan-refunds-list" aria-label="Refunds failing" className="flex flex-col gap-2">
            {rows.map((r) => (
              <li key={r.paymentId}>
                <Card className="flex flex-col gap-1 text-sm">
                  <p className="text-base font-semibold tabular-nums">{rupeesOf(r.amountPaise)}</p>
                  <Link to={`/shops/${encodeURIComponent(r.shopId)}`} className="text-link underline [overflow-wrap:anywhere]">
                    {r.shopName}
                  </Link>
                  <p>{PLAN_REFUND_REASONS[r.reason] ?? r.reason}</p>
                  {partPaidText(r) && <p className="font-semibold text-warn">{partPaidText(r)}</p>}
                  <p className="text-bad">
                    Tried {r.attempts} {r.attempts === 1 ? 'time' : 'times'}, failed {r.failures} {r.failures === 1 ? 'time' : 'times'}
                    {r.lastTriedAt ? ` · last tried ${dateTimeIst(r.lastTriedAt)}` : ''}
                  </p>
                  <p className="text-muted [overflow-wrap:anywhere]">
                    Payment <span className="font-mono">{r.paymentId}</span> · owed since {dateTimeIst(r.createdAt)}
                  </p>
                  {r.todo && <p className="[overflow-wrap:anywhere]">{r.todo}</p>}
                  <Button variant="secondary" className="mt-1 self-start text-sm" data-settle aria-label={`Paid back by hand: ${rupeesOf(r.amountPaise)} to ${r.shopName}`} onClick={() => setSettling(r)}>
                    Paid back by hand
                  </Button>
                </Card>
              </li>
            ))}
          </ul>
        </>
      )}
      {settling && (
        <SettleSheet
          refund={settling}
          onClose={() => setSettling(null)}
          onDone={(n) => {
            // Paid back: on to the next refund (the row that took its place), else the banner; not paid: the banner
            const index = rows.findIndex((x) => x.paymentId === settling.paymentId)
            setSettling(null)
            setNotice(n)
            focusAfter(() => (n.tone === 'good' ? nextInList('plan-refunds-list', 'button[data-settle]', index, 'plan-refunds-notice') : document.getElementById('plan-refunds-notice')))
          }}
        />
      )}
    </Page>
  )
}

function SettleSheet({ refund, onClose, onDone }: { refund: SubscriptionRefundFailing; onClose: () => void; onDone: (n: { tone: 'good' | 'bad'; text: string }) => void }) {
  const qc = useQueryClient()
  const [note, setNote] = useState('')
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const problem = settledNoteProblem(note)
  const what = `${rupeesOf(refund.amountPaise)} to ${refund.shopName}`

  async function send() {
    if (busy) return
    setTried(true)
    if (problem) return
    setBusy(true)
    setError(null)
    try {
      await adminApi.settleSubscriptionRefund(refund.paymentId, note.trim())
      qc.setQueryData<SubscriptionRefundFailing[]>(keys.subscriptionRefundsFailing, (old) => old?.filter((x) => x.paymentId !== refund.paymentId))
      void qc.invalidateQueries({ queryKey: keys.subscriptionRefundsFailing })
      void qc.invalidateQueries({ queryKey: keys.subscriptionsWaiting })
      onDone({ tone: 'good', text: `Marked paid back by hand: ${what}. It won't be tried again.` })
    } catch (e) {
      if (isApiError(e, 'NOT_FAILING')) {
        void qc.invalidateQueries({ queryKey: keys.subscriptionsWaiting })
        await qc.invalidateQueries({ queryKey: keys.subscriptionRefundsFailing })
        onDone({ tone: 'bad', text: `${what}: this refund isn't waiting any more (it went through, or someone marked it). The list now shows what is left.` })
        return
      }
      setError(e)
      setBusy(false)
    }
  }

  return (
    <Sheet open title={`Paid back ${what}?`} onClose={busy ? () => {} : onClose}>
      <form
        className="flex flex-col gap-3"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          void send()
        }}
      >
        <p className="text-sm text-muted">Only once the money is back with the salon. It leaves this list for everyone, is never tried again, and can&apos;t be undone.</p>
        <TextArea
          id="plan-refund-note"
          autoFocus
          label="How it was paid back"
          maxLength={200}
          value={note}
          onChange={(e) => {
            setNote(e.target.value)
            setError(null)
          }}
          error={(tried && problem) || fieldError(error, 'note') || undefined}
        />
        {error !== null && !fieldError(error, 'note') && <Banner tone="bad">{settleErrorText(error)}</Banner>}
        <Button type="submit" busy={busy}>
          Mark paid back
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          Not yet
        </Button>
      </form>
    </Sheet>
  )
}
