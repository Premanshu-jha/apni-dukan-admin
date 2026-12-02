import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { isApiError, explain } from '../../api/errors'
import { KIRANA_LIST_MAX, kiranaApi, kiranaKeys, useKiranaReviews } from '../../api/kirana'
import type { KiranaReview, KiranaReviewItem } from '../../api/types'
import { Banner, Button, Card, Page, Pill, Sheet } from '../../components/ui'
import { dateTimeIst } from '../../lib/time'
import { CapNote, ListState, rupees } from './common'
import { OTHER_SAYS, REVIEW_KIND_LABELS } from './labels'

/**
 * /kirana/reviews (super admins): barcodes for the team to decide, oldest first. "It's this one" makes that item the
 * barcode's trusted one for every shop. Someone deciding first (409 REVIEW_DONE) re-reads the list and says so.
 */
export function Reviews() {
  const list = useKiranaReviews()
  const qc = useQueryClient()
  const rows = list.data ?? []
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ tone: 'good' | 'bad'; text: string; id?: string } | null>(null)
  // Asked first: one tap changes the barcode for every shop and can't be undone (the list may also move under a finger)
  const [confirming, setConfirming] = useState<{ review: KiranaReview; item: KiranaReviewItem } | null>(null)

  async function decide(r: KiranaReview, item: KiranaReviewItem) {
    if (busy) return
    setBusy(r.id)
    setNotice(null)
    try {
      await kiranaApi.decideReview(r.id, item.id)
      qc.setQueryData<KiranaReview[]>(kiranaKeys.reviews, (old) => old?.filter((x) => x.id !== r.id))
      void qc.invalidateQueries({ queryKey: kiranaKeys.reviews })
      setNotice({ tone: 'good', text: `Decided: barcode ${r.code} is "${item.name}" for every shop from now on.` })
    } catch (e) {
      // Decided or gone meanwhile: the list is read again, and the words say what happened
      if (isApiError(e, 'REVIEW_DONE') || isApiError(e, 'REVIEW_NOT_FOUND')) await qc.invalidateQueries({ queryKey: kiranaKeys.reviews })
      setNotice({ tone: 'bad', text: `Barcode ${r.code}: ${explain(e)}`, id: r.id })
    } finally {
      setBusy(null)
      setConfirming(null)
    }
  }

  return (
    <Page title="Catalogue reviews" back="/kirana">
      <p className="text-sm text-muted">
        Barcodes shops disagree on, oldest first. Choose which item each barcode is: every shop&apos;s scan shows that item from then on.
      </p>
      {notice && <Banner tone={notice.tone}>{notice.text}</Banner>}
      <ListState query={list} empty="Nothing to decide" emptyBody="Barcodes shops disagree on show up here." count={rows.length}>
        <CapNote shown={rows.length} max={KIRANA_LIST_MAX} what="reviews (oldest first)" />
        <ul aria-label="Reviews" className="flex flex-col gap-3">
          {rows.map((r) => (
            <li key={r.id}>
              <Card className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-semibold [overflow-wrap:anywhere]">{r.code}</span>
                  <Pill tone="warn">{REVIEW_KIND_LABELS[r.kind] ?? r.kind}</Pill>
                </div>
                <p className="text-sm text-muted [overflow-wrap:anywhere]">
                  {r.shopName ? `${r.shopName} · ` : ''}
                  {dateTimeIst(r.createdAt)}
                  {r.note ? ` · ${r.note}` : ''}
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Candidate code={r.code} title="The catalogue says now" item={r.item} busy={busy !== null} onPick={(i) => setConfirming({ review: r, item: i })} />
                  <Candidate code={r.code} title={OTHER_SAYS[r.kind] ?? 'The other says'} item={r.other} busy={busy !== null} onPick={(i) => setConfirming({ review: r, item: i })} />
                </div>
              </Card>
            </li>
          ))}
        </ul>
      </ListState>
      {confirming && (
        <Sheet open title={`Barcode ${confirming.review.code} is "${confirming.item.name}"?`} onClose={busy ? () => {} : () => setConfirming(null)}>
          <div className="flex flex-col gap-3">
            <p className="text-sm text-muted [overflow-wrap:anywhere]">
              {[confirming.item.brand, confirming.item.size, confirming.item.mrpPaise !== null ? `MRP ${rupees(confirming.item.mrpPaise)}` : null]
                .filter(Boolean)
                .join(' · ')}
            </p>
            <p className="text-sm">Every shop&apos;s scan of this barcode shows this item from now on. This can&apos;t be undone here.</p>
            <Button busy={busy === confirming.review.id} onClick={() => void decide(confirming.review, confirming.item)}>
              Yes, it&apos;s this one
            </Button>
            <Button variant="secondary" disabled={busy !== null} onClick={() => setConfirming(null)}>
              Back
            </Button>
          </div>
        </Sheet>
      )}
    </Page>
  )
}

function Candidate({
  code,
  title,
  item,
  busy,
  onPick,
}: {
  code: string
  title: string
  item: KiranaReviewItem | null
  busy: boolean
  onPick: (item: KiranaReviewItem) => void
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-1 rounded-xl border border-line bg-raised p-3">
      <h3 className="text-sm font-medium text-muted">{title}</h3>
      {item ? (
        <>
          <p className="font-semibold [overflow-wrap:anywhere]">{item.name}</p>
          <p className="text-sm text-muted [overflow-wrap:anywhere]">
            {[item.brand, item.size, item.mrpPaise !== null ? `MRP ${rupees(item.mrpPaise)}` : null].filter(Boolean).join(' · ') || 'No brand, size or MRP'}
          </p>
          <p className="text-sm">
            {item.shops === 1 ? '1 shop says this' : `${item.shops} shops say this`}
          </p>
          <Button variant="secondary" className="mt-1 text-sm" disabled={busy} aria-label={`It's this one: barcode ${code} is ${item.name}`} onClick={() => onPick(item)}>
            It&apos;s this one
          </Button>
        </>
      ) : (
        <p className="text-sm text-muted">No item (it was removed).</p>
      )}
    </section>
  )
}
