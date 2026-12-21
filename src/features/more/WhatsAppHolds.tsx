import { useQueries, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router'
import { adminApi, keys, useWhatsAppHolds } from '../../api/admin'
import { explain, isApiError } from '../../api/errors'
import type { WhatsAppHold } from '../../api/types'
import { Banner, Button, Card, EmptyState, ErrorState, Loading, Page, Sheet } from '../../components/ui'
import { dateOnly, dateTimeIst, howLong } from '../../lib/time'

/** The words for the backend's refusal of a release (a super admin only). */
export function releaseError(e: unknown): string {
  return isApiError(e, 'SUPER_ADMIN_ONLY') ? 'Only a super admin can release a salon. Ask one to do it.' : explain(e)
}

/** What a release did, in words. */
export function releasedText(name: string, released: number): { tone: 'good' | 'warn'; text: string } {
  return released > 0
    ? { tone: 'good', text: `${name}: ${released === 1 ? '1 thank-you goes' : `${released} thank-yous go`} now.` }
    : { tone: 'warn', text: `${name}: nothing was waiting any more (someone else released it). The list now shows what is left.` }
}

/**
 * /whatsapp/holds (super admins; backend feat/round-2026-12, api.md "The safety brake"): salons where more than 50 new
 * people said yes to WhatsApp thank-yous in one day. Their thank-yous wait here until we look. Release sends them.
 */
export function WhatsAppHolds() {
  const list = useWhatsAppHolds()
  const rows = list.data ?? []
  // The backend gives the salon's id only: its name comes from its own page (a few salons at most)
  const names = useQueries({
    queries: rows.map((h) => ({ queryKey: keys.shop(h.shopId), queryFn: () => adminApi.shop(h.shopId), staleTime: 60_000, retry: false })),
  })
  const nameOf = (i: number) => names[i]?.data?.shop.name ?? 'This salon'
  const [releasing, setReleasing] = useState<{ hold: WhatsAppHold; name: string } | null>(null)
  const [notice, setNotice] = useState<{ tone: 'good' | 'warn'; text: string } | null>(null)
  return (
    <Page title="WhatsApp thank-yous on hold" back="/more">
      <p className="text-sm text-muted">
        When more than 50 new people say yes to WhatsApp at one salon in a day, we hold that salon&apos;s thank-yous until one of us looks. Check the salon is real,
        then Release. Anything not released is dropped after 3 days.
      </p>
      {notice && <Banner tone={notice.tone}>{notice.text}</Banner>}
      {list.isPending ? (
        <Loading />
      ) : list.isError ? (
        <ErrorState message={explain(list.error)} onRetry={() => void list.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState title="Nothing on hold" body="No salon's thank-yous are waiting for us." />
      ) : (
        <>
          <p className="text-sm font-semibold" data-testid="holds-count">
            {rows.length === 1 ? '1 salon on hold' : `${rows.length} salons on hold`}
          </p>
          <ul aria-label="Salons on hold" className="flex flex-col gap-2">
            {rows.map((h, i) => (
              <li key={h.shopId}>
                <Card className="flex flex-col gap-1 text-sm">
                  <Link to={`/shops/${encodeURIComponent(h.shopId)}`} className="text-base font-semibold text-link underline [overflow-wrap:anywhere]">
                    {nameOf(i)}
                  </Link>
                  <p>
                    {h.yeses} new {h.yeses === 1 ? 'yes' : 'yeses'} on {dateOnly(h.day)}
                  </p>
                  <p className="text-muted">
                    On hold since {dateTimeIst(h.heldAt)} ({howLong(h.heldAt)})
                  </p>
                  <Button variant="secondary" className="mt-1 self-start text-sm" aria-label={`Release ${nameOf(i)}`} onClick={() => setReleasing({ hold: h, name: nameOf(i) })}>
                    Release
                  </Button>
                </Card>
              </li>
            ))}
          </ul>
        </>
      )}
      {releasing && (
        <ReleaseSheet
          hold={releasing.hold}
          name={releasing.name}
          onClose={() => setReleasing(null)}
          onDone={(n) => {
            setReleasing(null)
            setNotice(n)
          }}
        />
      )}
    </Page>
  )
}

function ReleaseSheet({ hold, name, onClose, onDone }: { hold: WhatsAppHold; name: string; onClose: () => void; onDone: (n: { tone: 'good' | 'warn'; text: string }) => void }) {
  const qc = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  async function release() {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const { released } = await adminApi.releaseWhatsAppHold(hold.shopId)
      qc.setQueryData<WhatsAppHold[]>(keys.whatsAppHolds, (old) => old?.filter((x) => x.shopId !== hold.shopId))
      void qc.invalidateQueries({ queryKey: keys.whatsAppHolds })
      onDone(releasedText(name, released))
    } catch (e) {
      setError(e)
      setBusy(false)
    }
  }
  return (
    <Sheet open title={`Release ${name}?`} onClose={busy ? () => {} : onClose}>
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted">
          {hold.yeses} new people said yes there on {dateOnly(hold.day)}. Their WhatsApp thank-yous go out now, at the usual hours. Do it only if the salon is real and the
          numbers are its own visitors. It can&apos;t be undone.
        </p>
        {error !== null && <Banner tone="bad">{releaseError(error)}</Banner>}
        <Button busy={busy} onClick={() => void release()}>
          Yes, release
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          Not yet
        </Button>
      </div>
    </Sheet>
  )
}
