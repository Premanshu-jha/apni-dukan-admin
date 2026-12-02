import { Link, useSearchParams } from 'react-router'
import { useGs1 } from '../../api/kirana'
import type { Gs1Status } from '../../api/types'
import { Banner, Card, Chip, Page, Pill } from '../../components/ui'
import { dateTimeIst } from '../../lib/time'
import { ListState, ShowMore } from './common'
import { GS1_LABELS, GS1_STATUSES, isGs1Status } from './labels'

/** What each status means for the shops, and what the team can do about it (the next step, above the list). */
const NEXT_STEP: Record<Gs1Status, string> = {
  REFUSED: 'GS1 answered, but its product didn’t match ours (brand, name or size) or its picture failed the check, so nothing was taken: the shops keep their own name and picture. If the catalogue item itself is wrong, correct it.',
  NOT_FOUND: 'GS1 doesn’t know these (often local brands); each is looked up again a month later. The shops’ own names and pictures stay; correct the catalogue item if its name is wrong.',
  WAITING: 'Waiting for GS1’s answer: nothing to do.',
  FOUND: 'GS1’s official names and pictures are in the catalogue: nothing to do.',
}

const EMPTY: Record<Gs1Status, string> = {
  REFUSED: 'Nothing refused',
  NOT_FOUND: 'Nothing GS1 couldn’t find',
  WAITING: 'Nothing waiting',
  FOUND: 'Nothing found yet',
}

/**
 * /kirana/gs1?status= (super admins): GS1 DataKart lookups at one status, newest change first, 50 a page ("Show more
 * lookups"), with how many stand at each status on the chips. Refused (the default, as the backend's) first.
 */
export function Gs1() {
  const [params, setParams] = useSearchParams()
  const asked = params.get('status')
  const status: Gs1Status = isGs1Status(asked) ? asked : 'REFUSED'
  const list = useGs1(status)
  const pages = list.data?.pages ?? []
  const rows = pages.flatMap((p) => p.items)
  // The counts of the newest page read (all lookups, not just this page)
  const counts = pages[pages.length - 1]?.counts

  return (
    <Page title="GS1 lookups" back="/kirana">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Which lookups">
        {GS1_STATUSES.map((s) => (
          <Chip key={s} selected={status === s} onClick={() => setParams({ status: s }, { replace: true })}>
            {GS1_LABELS[s]}
            {counts ? ` (${counts[s] ?? 0})` : ''}
          </Chip>
        ))}
      </div>
      {list.data && !pages[0]?.switchedOn && (
        <Banner tone="warn">GS1 DataKart isn&apos;t set up on the server yet, so lookups only wait. A super admin adds its settings on Railway.</Banner>
      )}
      <p className="text-sm text-muted">{NEXT_STEP[status]}</p>
      <ListState query={list} empty={EMPTY[status]} count={rows.length}>
        <ul aria-label="Lookups" className={`flex flex-col gap-2 ${list.isPlaceholderData ? 'opacity-50' : ''}`} aria-busy={list.isPlaceholderData}>
          {rows.map((r) => (
            <li key={r.id}>
              <Card className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-semibold [overflow-wrap:anywhere]">{r.code ?? 'No barcode'}</span>
                  <Pill tone="muted">{r.kind === 'CODE' ? 'Barcode picture' : 'Product without a barcode'}</Pill>
                </div>
                {(r.itemName || r.productName) && (
                  <p className="font-semibold [overflow-wrap:anywhere]">{r.itemName ?? r.productName}</p>
                )}
                {r.note && <p className="text-sm [overflow-wrap:anywhere]">{r.note}</p>}
                <p className="text-sm text-muted [overflow-wrap:anywhere]">
                  {r.shopName ? `${r.shopName} · ` : ''}
                  {r.tries === 1 ? '1 try' : `${r.tries} tries`} · {dateTimeIst(r.updatedAt)}
                </p>
                {r.code && (status === 'REFUSED' || status === 'NOT_FOUND') && (
                  <Link to={`/kirana/catalogue?q=${encodeURIComponent(r.code)}`} className="inline-flex min-h-11 items-center self-start text-sm font-semibold text-link underline">
                    Find it in the catalogue
                  </Link>
                )}
              </Card>
            </li>
          ))}
        </ul>
        <ShowMore query={list} label="Show more lookups" />
      </ListState>
    </Page>
  )
}
