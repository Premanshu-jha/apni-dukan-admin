import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useSalonByCode, useShopList } from '../../api/admin'
import { explain, isApiError } from '../../api/errors'
import { useAdmin } from '../../app/guards'
import { Banner, Button, Card, ErrorState, Field, Loading, Pill } from '../../components/ui'
import { GROUP_LABELS, GROUPS, STATUS_LABELS, STATUS_TONES } from '../../lib/labels'
import { isSuperAdmin } from '../../lib/roles'
import { searchable } from '../../lib/rules'
import { readError } from './common'

const digits = (v: string) => v.replace(/\D/g, '').slice(0, 12)
const LINK = 'inline-flex min-h-12 items-center justify-center rounded-xl border border-line bg-raised px-5 text-sm text-ink hover:bg-line'

/**
 * A salon by the code on its page and poster, or (super admins) by its name: customers and emails never know the code. What
 * was looked for is in the address (?code=, ?name=), so a ticket can link to it. The backend has no search by name that a
 * support person may use.
 */
export function FindSalon() {
  const [params, setParams] = useSearchParams()
  const code = digits(params.get('code') ?? '') || null
  const superAdmin = isSuperAdmin(useAdmin().adminRole)
  const name = superAdmin && !code ? searchable(params.get('name') ?? '').q || null : null
  const [typed, setTyped] = useState(code ?? name ?? '')
  const found = useSalonByCode(code)
  const isName = superAdmin && /\D/.test(typed.trim())
  const tooShort = isName && searchable(typed).tooShort
  function find(e: FormEvent) {
    e.preventDefault()
    if (!typed.trim() || tooShort) return
    if (typed === code) void found.refetch()
    else setParams(isName ? { name: typed.trim() } : { code: typed.trim() }, { replace: true })
  }
  const salon = found.data
  return (
    <div className="flex flex-col gap-2">
      <form onSubmit={find} className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <Field
            id="salon-code"
            label={superAdmin ? 'Find a salon by its code or name' : 'Find a salon by its code'}
            inputMode={superAdmin ? 'text' : 'numeric'}
            autoComplete="off"
            maxLength={100}
            value={typed}
            onChange={(e) => setTyped(superAdmin ? e.target.value : digits(e.target.value))}
          />
        </div>
        <Button type="submit" variant="secondary" disabled={!typed.trim() || tooShort}>
          Find
        </Button>
      </form>
      {tooShort && <p className="text-sm text-muted">Type at least 3 letters of the name.</p>}
      {name && <ByName key={name} name={name} />}
      {code && found.isFetching && !salon && <Loading />}
      {code && found.isError && !found.isFetching && (
        <Banner tone="warn">{isApiError(found.error, 'SALON_NOT_FOUND') ? `No salon with code ${code}.` : isApiError(found.error, 'VALIDATION_FAILED') ? explain(found.error) : readError(found.error)}</Banner>
      )}
      {code && salon && (
        <section aria-label="Salon found">
          <Card className="flex flex-col gap-2 text-sm">
            <p className="text-base font-semibold [overflow-wrap:anywhere]">
              {salon.salonName} <span className="text-sm font-normal text-muted">· Code {salon.shopCode}</span>
            </p>
            <p className="flex flex-wrap items-center gap-2">
              <Pill tone={STATUS_TONES[salon.status] ?? 'muted'}>{STATUS_LABELS[salon.status] ?? salon.status}</Pill>
              <span className="text-muted [overflow-wrap:anywhere]">
                {salon.area}, {salon.city}
              </span>
            </p>
            <Link to={`/salon-checks/salon/${encodeURIComponent(salon.shopId)}`} className={LINK}>
              Number and page
            </Link>
            {superAdmin && (
              <Link to={`/shops/${encodeURIComponent(salon.shopId)}`} className={LINK}>
                Open the business
              </Link>
            )}
          </Card>
        </section>
      )}
    </div>
  )
}

/** Live salons by name (the business search); the lists of those that aren't live are one tap away. */
function ByName({ name }: { name: string }) {
  const list = useShopList('SALON', 'LIVE', name)
  if (list.isPending) return <Loading />
  if (!list.data) return <ErrorState message={explain(list.error)} onRetry={() => void list.refetch()} />
  const salons = list.data.pages.flat()
  return (
    <section aria-label="Salons found" className="flex flex-col gap-2 text-sm">
      {list.isError && !list.isFetchNextPageError && <Banner tone="warn">Couldn't refresh: {explain(list.error)}</Banner>}
      {salons.length === 0 ? (
        <p>No live salon matches "{name}".</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {salons.map((s) => (
            <li key={s.id}>
              <Link to={`/salon-checks/salon/${encodeURIComponent(s.id)}`} className="flex min-h-14 flex-col justify-center rounded-2xl border border-line bg-surface px-4 py-2 hover:bg-raised">
                <span className="text-base font-semibold [overflow-wrap:anywhere]">{s.name}</span>
                <span className="text-muted [overflow-wrap:anywhere]">
                  Code {s.shopCode} · {s.area}, {s.city}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {list.isFetchNextPageError && <Banner tone="bad">{explain(list.error)}</Banner>}
      {list.hasNextPage && (
        <Button variant="secondary" busy={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
          Show more
        </Button>
      )}
      <p className="flex flex-wrap items-center gap-x-3 text-muted">
        Not live? Look in:
        {GROUPS.filter((g) => g !== 'LIVE').map((g) => (
          <Link key={g} to={`/shops?${new URLSearchParams({ type: 'SALON', group: g, q: name })}`} className="inline-flex min-h-11 items-center text-link underline">
            {GROUP_LABELS[g]}
          </Link>
        ))}
      </p>
    </section>
  )
}
