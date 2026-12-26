import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useSalonByCode } from '../../api/admin'
import { explain, isApiError } from '../../api/errors'
import { useAdmin } from '../../app/guards'
import { Banner, Button, Card, Field, Loading, Pill } from '../../components/ui'
import { STATUS_LABELS, STATUS_TONES } from '../../lib/labels'
import { isSuperAdmin } from '../../lib/roles'
import { readError } from './common'

const digits = (v: string) => v.replace(/\D/g, '').slice(0, 12)
const LINK = 'inline-flex min-h-12 items-center justify-center rounded-xl border border-line bg-raised px-5 text-sm text-ink hover:bg-line'

/** A salon by the code on its page and poster. The code is in the address (?code=), so a ticket can link to it. */
export function FindSalon() {
  const [params, setParams] = useSearchParams()
  const code = digits(params.get('code') ?? '') || null
  const [typed, setTyped] = useState(code ?? '')
  const found = useSalonByCode(code)
  const superAdmin = isSuperAdmin(useAdmin().adminRole)
  function find(e: FormEvent) {
    e.preventDefault()
    if (!typed) return
    if (typed === code) void found.refetch()
    else setParams({ code: typed }, { replace: true })
  }
  const salon = found.data
  return (
    <div className="flex flex-col gap-2">
      <form onSubmit={find} className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <Field id="salon-code" label="Find a salon by its code" inputMode="numeric" autoComplete="off" value={typed} onChange={(e) => setTyped(digits(e.target.value))} />
        </div>
        <Button type="submit" variant="secondary" disabled={!typed}>
          Find
        </Button>
      </form>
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
