import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { explain, isApiError } from '../../api/errors'
import { KIRANA_LIST_MAX, kiranaApi, kiranaKeys, usePayouts } from '../../api/kirana'
import type { AdminPayout, PayoutStatus } from '../../api/types'
import { Banner, Button, Card, Chip, Page, Pill } from '../../components/ui'
import { dateTimeIst } from '../../lib/time'
import { CapNote, ListState, rupees } from './common'
import { isPayoutStatus, PAYOUT_LABELS, PAYOUT_STATUSES } from './labels'

/** A failed or reversed payout already sent again (the backend's sentAgain). */
export function sentAgain(p: Pick<AdminPayout, 'sentAgain'>): boolean {
  return p.sentAgain
}

/** Retry is offered on a failed or reversed payout not sent again yet. */
export function mayRetry(p: Pick<AdminPayout, 'status' | 'sentAgain'>): boolean {
  return (p.status === 'FAILED' || p.status === 'REVERSED') && !p.sentAgain
}

/**
 * Before Retry: where the money would go. The same UPI ID as the failed payout: it would fail again, so the owner must
 * change it first; a new ID waiting for the field team's check: paid once it is checked.
 */
export function retryNote(p: Pick<AdminPayout, 'upiId' | 'currentUpiId' | 'upiRecheck'>): { tone: 'warn' | 'muted'; text: string } {
  if (!p.currentUpiId) return { tone: 'warn', text: 'The shop has no UPI ID now: ask the owner to add theirs before sending again.' }
  if (p.currentUpiId === p.upiId) {
    return { tone: 'warn', text: 'Still the same UPI ID as this failed payout: ask the owner to fix it in their app first, or it fails again.' }
  }
  return p.upiRecheck
    ? { tone: 'muted', text: `Would go to ${p.currentUpiId}, once the field team checks it (UPI IDs to check).` }
    : { tone: 'muted', text: `Would go to ${p.currentUpiId}.` }
}

const TONES: Record<PayoutStatus, 'bad' | 'warn' | 'good' | 'muted'> = {
  FAILED: 'bad',
  REVERSED: 'bad',
  SENDING: 'warn',
  SENT: 'muted',
  PROCESSED: 'good',
}

/**
 * /kirana/payouts?status= (super admins): payouts to shops at one status, newest first (Failed by default). Retry on a
 * failed or reversed one puts its earnings into the next payout run (after the owner fixed his UPI ID, say).
 */
export function Payouts() {
  const qc = useQueryClient()
  const [params, setParams] = useSearchParams()
  const asked = params.get('status')
  const status: PayoutStatus = isPayoutStatus(asked) ? asked : 'FAILED'
  const list = usePayouts(status)
  const rows = list.data ?? []
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null)

  async function retry(p: AdminPayout) {
    if (busy) return
    setBusy(p.id)
    setNotice(null)
    try {
      await kiranaApi.retryPayout(p.id)
      // Shown as sent again at once (a failed re-read never leaves Retry on it), then read again
      qc.setQueryData<AdminPayout[]>(kiranaKeys.payoutList(status), (old) => old?.map((x) => (x.id === p.id ? { ...x, sentAgain: true } : x)))
      void qc.invalidateQueries({ queryKey: kiranaKeys.payouts })
      void qc.invalidateQueries({ queryKey: kiranaKeys.waiting })
      setNotice({ tone: 'good', text: `${rupees(p.amountPaise)} goes into the next payout run to the shop's UPI ID.` })
    } catch (e) {
      if (isApiError(e, 'NOT_FAILED') || isApiError(e, 'SENT_AGAIN') || isApiError(e, 'NOT_FOUND')) await qc.invalidateQueries({ queryKey: kiranaKeys.payouts })
      setNotice({ tone: 'bad', text: explain(e) })
    } finally {
      setBusy(null)
    }
  }

  return (
    <Page title="Payouts" back="/kirana">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Which payouts">
        {PAYOUT_STATUSES.map((s) => (
          <Chip key={s} selected={status === s} onClick={() => { setNotice(null); setParams({ status: s }, { replace: true }) }}>
            {PAYOUT_LABELS[s]}
          </Chip>
        ))}
      </div>
      {notice && <Banner tone={notice.tone}>{notice.text}</Banner>}
      <ListState query={list} empty={`No ${PAYOUT_LABELS[status].toLowerCase()} payouts`} count={rows.length}>
        <CapNote shown={rows.length} max={KIRANA_LIST_MAX} what="payouts (newest first)" />
        <ul aria-label="Payouts" className={`flex flex-col gap-2 ${list.isPlaceholderData ? 'opacity-50' : ''}`} aria-busy={list.isPlaceholderData}>
          {rows.map((p) => (
            <li key={p.id}>
              <Card className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold tabular-nums">{rupees(p.amountPaise)}</span>
                  <Pill tone={TONES[p.status] ?? 'muted'}>{PAYOUT_LABELS[p.status] ?? p.status}</Pill>
                  {sentAgain(p) && <Pill tone="muted">Sent again</Pill>}
                </div>
                <Link to={`/shops/${p.shopId}`} className="font-semibold text-link underline [overflow-wrap:anywhere]">
                  {p.shopName}
                </Link>
                <p className="font-mono text-sm [overflow-wrap:anywhere]">{p.upiId}</p>
                {p.failure && <p className="text-sm text-muted [overflow-wrap:anywhere]">{p.failure}</p>}
                <p className="text-sm text-muted">{dateTimeIst(p.updatedAt)}</p>
                {mayRetry(p) && <p className={`text-sm ${retryNote(p).tone === 'warn' ? 'text-warn' : 'text-muted'} [overflow-wrap:anywhere]`}>{retryNote(p).text}</p>}
                {mayRetry(p) && (
                  <Button
                    variant="secondary"
                    className="mt-1 self-start text-sm"
                    disabled={busy !== null || list.isPlaceholderData}
                    busy={busy === p.id}
                    aria-label={`Retry ${p.shopName}'s payout of ${rupees(p.amountPaise)}`}
                    onClick={() => void retry(p)}
                  >
                    Retry
                  </Button>
                )}
              </Card>
            </li>
          ))}
        </ul>
      </ListState>
    </Page>
  )
}
