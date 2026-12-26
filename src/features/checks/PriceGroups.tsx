import { useEffect, useRef, useState } from 'react'
import { usePriceNotes } from '../../api/admin'
import type { CountedService, PriceNote } from '../../api/types'
import { Button, Card, EmptyState } from '../../components/ui'
import { withinADay } from '../../lib/due'
import { dateTimeIst, howLong } from '../../lib/time'
import { DueBy, Loaded, SalonLink, useGoTo, useOutcome } from './common'
import { AskPriceSheet, GroupFacts, GroupRightSheet, SetGroupSheet } from './GroupFacts'

const PER_PAGE = 20

type Asking = { note: PriceNote } & ({ what: 'right' } | { what: 'set' } | { what: 'price'; service: CountedService })

/** Owners who said their price group is wrong (super admins), the longest waiting first, 20 a page. */
export function PriceGroups() {
  const [page, setPage] = useState(1)
  const list = usePriceNotes(page)
  const [asking, setAsking] = useState<Asking | null>(null)
  const outcome = useOutcome(() => setAsking(null))
  useGoTo(list.data !== undefined)
  // The last page emptied (the last note answered): back to the last one there is
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / PER_PAGE)) : null
  if (pages !== null && page > pages) setPage(pages)
  // Another page starts at its top, not at the end where the button was
  const heading = useRef<HTMLParagraphElement>(null)
  const turned = useRef(false)
  useEffect(() => {
    if (!turned.current) return
    turned.current = false
    heading.current?.focus({ preventScroll: true })
    heading.current?.scrollIntoView?.({ block: 'start' })
  }, [page])
  const turn = (to: number) => {
    turned.current = true
    setPage(to)
  }
  const close = () => setAsking(null)
  return (
    <>
      {outcome.bar}
      <Loaded query={list}>
        {({ notes, total }) =>
          total === 0 ? (
            <EmptyState title="Nothing to decide" body="No owner is waiting for us about a price group." />
          ) : (
            <>
              <p ref={heading} tabIndex={-1} className="scroll-mt-20 text-sm font-semibold outline-none!">
                {total} waiting
              </p>
              <ul aria-label="Price group notes" className="flex flex-col gap-2">
                {notes.map((n) => (
                  <li key={n.id} id={`item-${n.id}`} tabIndex={-1} className="scroll-mt-20 outline-none!">
                    <Card className="flex flex-col gap-2 text-sm">
                      <SalonLink shopId={n.shopId} name={n.salonName} />
                      <p className="flex flex-wrap items-center gap-2 text-muted">
                        <DueBy by={withinADay(n.at)} />
                        <span>
                          Waiting since {dateTimeIst(n.at)} ({howLong(n.at)})
                        </span>
                      </p>
                      <p className="rounded-xl bg-raised p-3 text-base [overflow-wrap:anywhere]">{n.words}</p>
                      {/* The note is shown above */}
                      <GroupFacts view={{ ...n.priceGroup, note: null }} onAsk={(service) => setAsking({ note: n, what: 'price', service })} />
                      <div className="flex flex-wrap gap-2">
                        <Button variant="secondary" className="text-sm" aria-label={`The group is right: ${n.salonName}`} onClick={() => setAsking({ note: n, what: 'right' })}>
                          The group is right
                        </Button>
                        <Button variant="secondary" className="text-sm" aria-label={`Change the group: ${n.salonName}`} onClick={() => setAsking({ note: n, what: 'set' })}>
                          Change the group
                        </Button>
                      </div>
                    </Card>
                  </li>
                ))}
              </ul>
              {(page > 1 || total > PER_PAGE) && (
                <nav aria-label="Pages" className="flex items-center justify-between gap-2">
                  <Button variant="secondary" disabled={page === 1} onClick={() => turn(page - 1)}>
                    Back a page
                  </Button>
                  <span className="text-sm text-muted">
                    Page {page} of {pages}
                  </span>
                  <Button variant="secondary" disabled={page * PER_PAGE >= total} onClick={() => turn(page + 1)}>
                    Next page
                  </Button>
                </nav>
              )}
            </>
          )
        }
      </Loaded>
      {asking?.what === 'right' && <GroupRightSheet noteId={asking.note.id} salonName={asking.note.salonName} onClose={close} onDone={outcome.done} onOver={outcome.over} />}
      {asking?.what === 'set' && (
        <SetGroupSheet shopId={asking.note.shopId} salonName={asking.note.salonName} now={asking.note.priceGroup.now} onClose={close} onDone={outcome.done} onOver={outcome.over} />
      )}
      {asking?.what === 'price' && (
        <AskPriceSheet shopId={asking.note.shopId} salonName={asking.note.salonName} service={asking.service} onClose={close} onDone={outcome.done} onOver={outcome.over} />
      )}
    </>
  )
}
