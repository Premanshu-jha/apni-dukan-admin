import { useQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { adminApi, keys } from '../../api/admin'
import { ApiError, explain, isApiError } from '../../api/errors'
import type { AdminShop, Brand, ShopLevel } from '../../api/types'
import { Banner, Button, Card, Field, Loading, Sheet } from '../../components/ui'
import { CATEGORY_LABELS, STAFF_LABELS } from '../../lib/labels'
import { useDebounced } from '../../lib/useDebounced'
import { isBrandLevel } from './photoChecks'

/** A brand's name: 2 to 60 characters, as the owner's own brand name. */
const BRAND_MAX = 60

/**
 * A salon's kind, people and brand. Customers see price groups now, not levels (the group has its own section); the team
 * still links the branches of one brand: typing a brand's name never makes a salon part of it.
 */
export function BrandSection({
  shop,
  level,
  canAct,
  superAdmin,
  onDone,
  onConflict,
  onRefused,
}: {
  shop: AdminShop
  level: ShopLevel
  canAct: boolean
  /** Only a super admin links branches (backend: 403 SUPER_ADMIN_ONLY); others see them, read-only. */
  superAdmin: boolean
  onDone: (text: string) => void
  onConflict: (e: unknown) => void
  /** The backend refused for want of a super admin: said on the page, which stays when the role is read again (the sheet doesn't) */
  onRefused: (text: string) => void
}) {
  const [linking, setLinking] = useState(false)
  const [refusing, setRefusing] = useState(false)
  const brandAsked = isBrandLevel(level.requested) || isBrandLevel(level.now) || level.brand !== null || level.brandName !== null
  // Taking off a linked brand, or one the salon is shown as; else refusing the one the owner asked for
  const takesOff = level.brand !== null || (isBrandLevel(level.now) && !level.requested)
  return (
    <section aria-labelledby="brand" className="flex flex-col gap-2">
      <h2 id="brand" className="font-semibold">Kind and brand</h2>
      <Card className="flex flex-col gap-3 text-sm">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          <dt className="text-muted">Kind</dt>
          <dd>{shop.category ? CATEGORY_LABELS[shop.category] : 'Not said yet'}</dd>
          <dt className="text-muted">People</dt>
          <dd>{shop.staffCount ? STAFF_LABELS[shop.staffCount] : 'Not said yet'}</dd>
        </dl>
        {brandAsked ? (
          <div className="flex flex-col gap-2 border-t border-line pt-3">
            {level.brandName && (
              <p className="[overflow-wrap:anywhere]">
                The owner wrote: <strong>{level.brandName}</strong>
                {level.branchName && `, branch ${level.branchName}`}
              </p>
            )}
            <p className={`[overflow-wrap:anywhere] ${level.brand ? '' : 'text-warn'}`}>
              {level.brand ? (
                <>
                  Linked to <strong>{level.brand.name}</strong> · {branches(level.brand)}
                </>
              ) : (
                'Not linked to a brand yet'
              )}
            </p>
            {canAct && superAdmin && (
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" className="text-sm" onClick={() => setLinking(true)}>
                  {level.brand ? 'Change the brand' : 'Link the brand'}
                </Button>
                <Button variant="danger" className="text-sm" onClick={() => setRefusing(true)}>
                  {takesOff ? 'Take the brand off' : 'Refuse the brand'}
                </Button>
              </div>
            )}
            <p className="text-muted">Customers see a brand only after you approve it.</p>
          </div>
        ) : (
          <p className="text-muted">Not part of a brand.</p>
        )}
        {!superAdmin && <p className="text-muted">Only a super admin can link and unlink branches.</p>}
      </Card>
      {refusing && (
        <NoBrandSheet
          shop={shop}
          takesOff={takesOff}
          name={level.brand?.name ?? level.brandName}
          onClose={() => setRefusing(false)}
          onDone={(text) => {
            setRefusing(false)
            onDone(text)
          }}
          onConflict={(e) => {
            setRefusing(false)
            onConflict(e)
          }}
          onRefused={(text) => {
            setRefusing(false)
            onRefused(text)
          }}
        />
      )}
      {linking && (
        <LinkBrand
          shop={shop}
          level={level}
          onClose={() => setLinking(false)}
          onDone={(text) => {
            setLinking(false)
            onDone(text)
          }}
          onConflict={(e) => {
            setLinking(false)
            onConflict(e)
          }}
          onRefused={(text) => {
            setLinking(false)
            onRefused(text)
          }}
        />
      )}
    </section>
  )
}

function branches(b: Brand): string {
  return `${b.branches} ${b.branches === 1 ? 'branch' : 'branches'}`
}

interface SheetProps {
  shop: AdminShop
  onClose: () => void
  onDone: (text: string) => void
  /** SHOP_CHANGED or WRONG_STATUS: the page says so and reads the shop again */
  onConflict: (e: unknown) => void
  /** SUPER_ADMIN_ONLY: the page says it (it stays when the role is read again and the page reloads) */
  onRefused: (text: string) => void
}

/** The backend refuses a link from anyone but a super admin: say so plainly, with what to do. */
export function refusal(e: unknown): string {
  return isApiError(e, 'SUPER_ADMIN_ONLY') ? 'Only a super admin can link branches. Ask one to do it.' : explain(e)
}

function isConflict(e: unknown): boolean {
  return isApiError(e, 'SHOP_CHANGED') || isApiError(e, 'WRONG_STATUS')
}

/** Finds the brand by name, or adds it, and links this salon to it. */
function LinkBrand({ shop, level, onClose, onDone, onConflict, onRefused }: SheetProps & { level: ShopLevel }) {
  const [name, setName] = useState(level.brand?.name ?? level.brandName ?? '')
  const q = useDebounced(name.trim().replace(/\s+/g, ' '), 400)
  const long = q.length >= 2
  const found = useQuery({ queryKey: keys.brands(q), queryFn: ({ signal }) => adminApi.brands(q, signal), enabled: long, staleTime: 10_000 })
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)
  const sending = useRef(false)

  async function run(what: string, work: () => Promise<string>) {
    if (sending.current) return
    sending.current = true
    setBusy(what)
    setError(null)
    try {
      onDone(await work())
    } catch (e) {
      if (isConflict(e)) onConflict(e)
      else if (isApiError(e, 'SUPER_ADMIN_ONLY')) onRefused(refusal(e))
      else setError(e)
    } finally {
      sending.current = false
      setBusy(null)
    }
  }
  const link = (b: { id: string; name: string }) =>
    run(b.id, async () => {
      await adminApi.setBrand(shop.id, shop.version, b.id)
      return `Linked to ${b.name}.`
    })
  const add = () =>
    run('add', async () => {
      let id: string
      try {
        id = (await adminApi.addBrand(q)).id
      } catch (e) {
        // Added meanwhile, or written a little differently: that one
        if (!(e instanceof ApiError && e.code === 'BRAND_EXISTS' && typeof e.details.id === 'string')) throw e
        id = e.details.id
      }
      await adminApi.setBrand(shop.id, shop.version, id)
      return `Linked to ${q}.`
    })
  const rows = long ? found.data ?? [] : []
  const same = rows.some((b) => b.name.replace(/\s+/g, '').toLowerCase() === q.replace(/\s+/g, '').toLowerCase())

  return (
    <Sheet open title="Link the brand" onClose={busy ? () => {} : onClose}>
      <div className="flex max-h-[75dvh] flex-col gap-4 overflow-y-auto">
        <p className="text-sm text-muted">
          Link it only if you&apos;re sure it is a branch (their board, bill or website, or a call to the brand). Customers then see it under that brand.
        </p>
        <Field id="brand-name" label="The brand's name" autoComplete="off" maxLength={BRAND_MAX} value={name} onChange={(e) => setName(e.target.value)} hint="Type at least 2 letters." />
        {long && found.isPending && <Loading />}
        {long && found.isError && <Banner tone="bad">{explain(found.error)}</Banner>}
        {rows.length > 0 && (
          <ul aria-label="Brands found" className="flex flex-col gap-2">
            {rows.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-3 rounded-xl border border-line px-3 py-2">
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {b.name} <span className="text-sm text-muted">· {branches(b)}</span>
                </span>
                {level.brand?.id === b.id ? (
                  <span className="shrink-0 text-sm text-good">Linked</span>
                ) : (
                  <Button variant="secondary" className="shrink-0 text-sm" aria-label={`Link to ${b.name}`} busy={busy === b.id} disabled={busy !== null} onClick={() => void link(b)}>
                    Link
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {long && found.data && !same && (
          <Button variant="secondary" className="[overflow-wrap:anywhere]" busy={busy === 'add'} disabled={busy !== null} onClick={() => void add()}>
            Add “{q}” as a new brand and link it
          </Button>
        )}
        {error !== null && <Banner tone="bad">{refusal(error)}</Banner>}
        <Button variant="secondary" disabled={busy !== null} onClick={onClose}>
          Close
        </Button>
      </div>
    </Sheet>
  )
}

/** Refuses the brand asked for, or takes the salon's off (POST …/no-brand). The owner isn't told anything about levels. */
function NoBrandSheet({ shop, takesOff, name, onClose, onDone, onConflict, onRefused }: SheetProps & { takesOff: boolean; name: string | null }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const sending = useRef(false)
  async function go() {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    setError(null)
    try {
      await adminApi.noBrand(shop.id, shop.version)
      onDone(takesOff ? 'The brand is taken off. The owner is told.' : 'The brand is refused. The owner is told.')
    } catch (e) {
      if (isConflict(e)) onConflict(e)
      else if (isApiError(e, 'SUPER_ADMIN_ONLY')) onRefused(refusal(e))
      else setError(e)
    } finally {
      sending.current = false
      setBusy(false)
    }
  }
  return (
    <Sheet open title={takesOff ? 'Take the brand off?' : 'Refuse the brand?'} onClose={busy ? () => {} : onClose}>
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted [overflow-wrap:anywhere]">
          Customers see {shop.name} without a brand name{name ? ` (not as ${name})` : ''}. The owner is told just that, and can write to us if it isn't right.
        </p>
        {error !== null && <Banner tone="bad">{refusal(error)}</Banner>}
        <Button variant="danger" busy={busy} onClick={() => void go()}>
          {takesOff ? 'Yes, take it off' : 'Yes, refuse it'}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          Not now
        </Button>
      </div>
    </Sheet>
  )
}
