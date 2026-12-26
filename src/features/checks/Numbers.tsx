import { useState } from 'react'
import { adminApi, useLandlines } from '../../api/admin'
import type { NumberToCall } from '../../api/types'
import { Button, Card, EmptyState } from '../../components/ui'
import { telUrl } from '../../lib/links'
import { withinADay } from '../../lib/due'
import { dateOnly, dateTimeIst, howLong } from '../../lib/time'
import { ActSheet } from './ActSheet'
import { DueBy, Loaded, More, SalonLink, useGoTo, useOutcome } from './common'

/** Landlines an owner wants customers to call: they can't get a code, so we call once. */
export function Numbers() {
  const list = useLandlines()
  const [asking, setAsking] = useState<{ item: NumberToCall; theirs: boolean } | null>(null)
  const outcome = useOutcome(() => setAsking(null))
  useGoTo(list.data !== undefined)
  return (
    <>
      {outcome.bar}
      <Loaded query={list}>
        {(items) =>
          items.length === 0 ? (
            <EmptyState title="No number to call" body="No landline is waiting for our call." />
          ) : (
            <>
              <p className="text-sm text-muted">Call from 10 AM to 7 PM and ask if it is the salon's number, then say so here. Salons losing online bookings soonest are first.</p>
              <ul aria-label="Numbers to call" className="flex flex-col gap-2">
                {items.map((n) => {
                  // A landline with its STD code starts with 0; a tel link takes it as it is
                  const tel = telUrl(n.number) ?? `tel:${n.number.replace(/[^\d+]/g, '')}`
                  return (
                    <li key={n.shopId} id={`item-${n.shopId}`} tabIndex={-1} className="scroll-mt-20 outline-none!">
                      <Card className="flex flex-col gap-2 text-sm">
                        <SalonLink shopId={n.shopId} name={n.salonName} code={n.shopCode} />
                        {n.bookings === 'STOPPED' && <p className="font-semibold text-bad">No online bookings until we call.</p>}
                        {n.bookings === 'STOP_ON_A_DAY' && n.stopsOn && <p className="font-semibold text-warn">Online bookings stop on {dateOnly(n.stopsOn)} unless we call first.</p>}
                        <p className="flex flex-wrap items-center gap-2 text-muted">
                          <DueBy by={withinADay(n.since)} />
                          <span>
                            Waiting since {dateTimeIst(n.since)} ({howLong(n.since)})
                          </span>
                        </p>
                        {n.couldBeMobile && <p className="font-semibold text-warn">This could be a mobile: ask first who has it.</p>}
                        <a href={tel} className="flex min-h-12 items-center justify-center rounded-xl border border-line bg-raised px-4 text-base font-semibold">
                          Call {n.number}
                        </a>
                        <div className="flex flex-wrap gap-2">
                          <Button variant="secondary" className="text-sm" aria-label={`It's the salon's number: ${n.salonName}`} onClick={() => setAsking({ item: n, theirs: true })}>
                            It's the salon's
                          </Button>
                          <Button variant="danger" className="text-sm" aria-label={`It isn't the salon's number: ${n.salonName}`} onClick={() => setAsking({ item: n, theirs: false })}>
                            It isn't
                          </Button>
                        </div>
                      </Card>
                    </li>
                  )
                })}
              </ul>
            </>
          )
        }
      </Loaded>
      <More query={list} />
      {asking && (
        <ActSheet
          title={asking.theirs ? "It is the salon's number?" : "It isn't the salon's number?"}
          yes={asking.theirs ? "Yes, it's theirs" : "No, it isn't"}
          danger={!asking.theirs}
          onClose={() => setAsking(null)}
          onOver={outcome.over}
          run={async () => {
            await adminApi.landlineCalled(asking.item.shopId, asking.item.number, asking.theirs)
            outcome.done(`${asking.item.salonName}: ${asking.theirs ? 'customers can call it from now on.' : 'the owner is asked to choose the number again.'}`)
          }}
        >
          <p className="text-sm text-muted">
            {asking.item.salonName}, {asking.item.number}. The owner is told.
          </p>
        </ActSheet>
      )}
    </>
  )
}
