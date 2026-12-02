import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ApiError, explain, isApiError } from '../../api/errors'
import { KIRANA_LIST_MAX, kiranaApi, kiranaKeys, useUpiChecks } from '../../api/kirana'
import type { UpiRecheck } from '../../api/types'
import { Banner, Button, Card, Page } from '../../components/ui'
import { telUrl } from '../../lib/links'
import { formatPhone } from '../../lib/phone'
import { dateTimeIst } from '../../lib/time'
import { CapNote, ListState, ShopLink } from './common'

/**
 * /kirana/upi (the field team; a field agent sees only the shops assigned to them): shops whose UPI ID changed after
 * approval, the longest waiting first. Their payouts wait until someone calls the owner, checks the new ID against the
 * one it replaced, and taps "Checked" (sent with the ID checked: a change meanwhile is refused); then what failed to
 * the old ID goes to the new one. If the ID isn't the owner's, nothing is tapped: the owner changes it in their app.
 */
export function UpiChecks() {
  const qc = useQueryClient()
  const list = useUpiChecks()
  const rows = list.data ?? []
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null)

  async function checked(r: UpiRecheck) {
    if (busy || !r.upiId) return
    setBusy(r.shopId)
    setNotice(null)
    try {
      await kiranaApi.upiChecked(r.shopId, r.upiId)
      // Off the list at once (a failed re-read never leaves a done row with its button), then read again
      qc.setQueryData<UpiRecheck[]>(kiranaKeys.upiChecks, (old) => old?.filter((x) => x.shopId !== r.shopId))
      void qc.invalidateQueries({ queryKey: kiranaKeys.upiChecks })
      void qc.invalidateQueries({ queryKey: kiranaKeys.waiting })
      setNotice({ tone: 'good', text: `${r.shopName}: payouts go to ${r.upiId} again.` })
    } catch (e) {
      if (isApiError(e, 'NOTHING_TO_CHECK') || isApiError(e, 'UPI_CHANGED') || isApiError(e, 'NOT_FOUND')) {
        await qc.invalidateQueries({ queryKey: kiranaKeys.upiChecks })
      }
      const now = e instanceof ApiError && e.code === 'UPI_CHANGED' ? String(e.details.upiId ?? '') : ''
      setNotice({ tone: 'bad', text: `${r.shopName}: ${explain(e)}${now ? ` It is now ${now}.` : ''}` })
    } finally {
      setBusy(null)
    }
  }

  return (
    <Page title="UPI IDs to check" back="/kirana">
      <p className="text-sm text-muted">
        These shops changed their UPI ID after approval, so their payouts wait. Call the owner and ask them to read out their new UPI ID. If it matches, tap
        Checked. If it isn't theirs, don't tap anything: ask them to change it in their app (More → UPI ID); payouts stay on hold until the right one is checked.
      </p>
      {notice && <Banner tone={notice.tone}>{notice.text}</Banner>}
      <ListState query={list} empty="No UPI ID to check" count={rows.length}>
        <CapNote shown={rows.length} max={KIRANA_LIST_MAX} what="shops" />
        <ul aria-label="UPI IDs to check" className="flex flex-col gap-2">
          {rows.map((r) => (
            <li key={r.shopId}>
              <Card className="flex flex-col gap-2">
                <ShopLink id={r.shopId} name={r.shopName} />
                {r.upiId ? (
                  <p className="text-sm">
                    New: <span className="font-mono [overflow-wrap:anywhere]">{r.upiId}</span>
                  </p>
                ) : (
                  <p className="text-sm text-warn">No UPI ID set now: nothing to check. Ask the owner to add theirs in their app.</p>
                )}
                {r.previousId && (
                  <p className="text-sm text-muted">
                    Before: <span className="font-mono [overflow-wrap:anywhere]">{r.previousId}</span>
                  </p>
                )}
                <p className="text-sm text-muted">Changed {dateTimeIst(r.changedAt)}</p>
                <div className="flex flex-wrap gap-2">
                  {telUrl(r.ownerPhone) && (
                    <a href={telUrl(r.ownerPhone)!} className="inline-flex min-h-11 items-center rounded-xl border border-line bg-raised px-4 text-sm hover:bg-line">
                      Call the owner · +91 {formatPhone(r.ownerPhone)}
                    </a>
                  )}
                  {r.upiId && (
                    <Button
                      variant="secondary"
                      className="text-sm"
                      disabled={busy !== null}
                      busy={busy === r.shopId}
                      aria-label={`Checked: ${r.upiId} is ${r.shopName}'s owner's UPI ID`}
                      onClick={() => void checked(r)}
                    >
                      Checked
                    </Button>
                  )}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      </ListState>
    </Page>
  )
}
