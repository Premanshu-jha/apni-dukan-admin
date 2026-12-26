import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useCardChecks, useReportedCards, useSalonCards, useTakenOffCards } from '../../api/admin'
import { explain, isApiError } from '../../api/errors'
import { CoverPhotos } from '../../components/Photo'
import { Tabs } from '../../components/Tabs'
import { Banner, Button, EmptyState, ErrorState, Field, Loading, Page } from '../../components/ui'
import { Checks } from './Checks'
import { CardNoticeBar, TeamCardItem, type CardNotice } from './TeamCardItem'
import { openReport } from './words'

/** An older backend has no such call. */
const missing = (e: unknown) => isApiError(e) && e.status === 404
const words = (e: unknown) => (missing(e) ? 'The backend needs its update before this page works.' : explain(e))

type Which = 'reported' | 'decide' | 'off'
const PATHS: Record<Which, string> = { reported: '/salon-cards', decide: '/salon-cards/checks', off: '/salon-cards/taken-off' }

/**
 * /salon-cards, /salon-cards/checks and /salon-cards/taken-off (support people and super admins): what customers told us
 * about, what a person must decide, and what our team took off lately.
 */
export function SalonCards({ which = 'reported' }: { which?: Which }) {
  const navigate = useNavigate()
  const reported = useReportedCards()
  const checks = useCardChecks()
  const count = (n: number | undefined) => (n ? ` (${n})` : '')
  return (
    <Page title="Salon cards" back="/more">
      <Tabs
        label="Which list"
        value={which}
        onChange={(v) => navigate(PATHS[v as Which], { replace: true })}
        options={[
          { value: 'reported', label: `Reported${count(reported.data?.total)}` },
          { value: 'decide', label: `To decide${count(checks.data?.checks.length)}` },
          { value: 'off', label: 'Taken off' },
        ]}
      />
      <FindSalon />
      {which === 'decide' ? <Checks /> : which === 'off' ? <TakenOff /> : <Reported />}
    </Page>
  )
}

/** One salon's cards, by the code it is known by. */
function FindSalon() {
  const navigate = useNavigate()
  const [code, setCode] = useState('')
  return (
    <form
      className="flex items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (code) navigate(`/salon-cards/code/${code}`)
      }}
    >
      <div className="min-w-0 flex-1">
        <Field id="salon-code" label="Find a salon by its code" inputMode="numeric" maxLength={9} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
      </div>
      <Button type="submit" variant="secondary" disabled={!code}>
        Find
      </Button>
    </form>
  )
}

function Reported() {
  const [page, setPage] = useState(1)
  const list = useReportedCards(true, page)
  const [notice, setNotice] = useState<CardNotice | null>(null)
  // The last page emptied (the last card marked fine or taken off): back to the last one there is
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / list.data.perPage)) : null
  if (pages !== null && page > pages) setPage(pages)
  // Another page starts at its top, not at the end where the button was
  const heading = useRef<HTMLParagraphElement>(null)
  const turned = useRef(false)
  const there = list.data !== undefined
  useEffect(() => {
    if (!turned.current || !there) return
    turned.current = false
    heading.current?.focus({ preventScroll: true })
    heading.current?.scrollIntoView?.({ block: 'start' })
  }, [page, there])
  const turn = (to: number) => {
    turned.current = true
    setPage(to)
  }
  if (list.isPending) return <Loading />
  if (!list.data) return <ErrorState message={words(list.error)} onRetry={() => void list.refetch()} />
  return (
    <>
      {list.isError && <Banner tone="warn">Couldn't refresh: {explain(list.error)} This may be out of date.</Banner>}
      {notice && <CardNoticeBar notice={notice} onNotice={setNotice} />}
      <p className="text-sm text-muted">Cards customers told us about. Look, then take off what isn't right to show. What they wrote is in their support chat.</p>
      {list.data.total > 0 && (
        <p ref={heading} tabIndex={-1} className="scroll-mt-20 text-sm font-semibold outline-none!">
          {list.data.total} to look at
        </p>
      )}
      {list.data.cards.length === 0 && page === 1 ? (
        <EmptyState title="Nothing reported" body="No card is waiting for a look." />
      ) : (
        <ul aria-label="Reported cards" className="flex flex-col gap-2">
          {list.data.cards.map((c) => (
            <li key={c.id}>
              <TeamCardItem card={c} onNotice={setNotice} />
            </li>
          ))}
        </ul>
      )}
      {(page > 1 || list.data.total > list.data.perPage) && (
        <nav aria-label="Pages" className="flex items-center justify-between gap-2">
          <Button variant="secondary" disabled={page === 1} onClick={() => turn(page - 1)}>
            Back a page
          </Button>
          <span className="text-sm text-muted">
            Page {page} of {pages}
          </span>
          <Button variant="secondary" disabled={page * list.data.perPage >= list.data.total} onClick={() => turn(page + 1)}>
            Next page
          </Button>
        </nav>
      )}
    </>
  )
}

function TakenOff() {
  const list = useTakenOffCards()
  const [notice, setNotice] = useState<CardNotice | null>(null)
  if (list.isPending) return <Loading />
  if (!list.data) return <ErrorState message={words(list.error)} onRetry={() => void list.refetch()} />
  return (
    <>
      {list.isError && <Banner tone="warn">Couldn't refresh: {explain(list.error)} This may be out of date.</Banner>}
      {notice && <CardNoticeBar notice={notice} onNotice={setNotice} />}
      <p className="text-sm text-muted">Taken off by our team in the last 30 days. Put one back if it was a mistake. Locked pictures aren't here.</p>
      {list.data.length === 0 ? (
        <EmptyState title="Nothing taken off" body="Our team has taken off no card in the last 30 days." />
      ) : (
        <ul aria-label="Taken off cards" className="flex flex-col gap-2">
          {list.data.map((c) => (
            <li key={c.id}>
              <TeamCardItem card={c} onNotice={setNotice} />
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

/** /salon-cards/salon/:shopId and /salon-cards/code/:code: one salon's cards, now and sent in the last 90 days. */
export function OneSalonCards() {
  const { shopId = '', code } = useParams()
  const list = useSalonCards(code ? { code } : { shopId })
  const [notice, setNoticed] = useState<CardNotice | null>(null)
  // A report by email may not be written down yet: here no picture loads before a tap, and after any decision they wait again
  const [opened, setOpened] = useState(false)
  const setNotice = (n: CardNotice | null) => {
    setNoticed(n)
    if (n) setOpened(false)
  }
  const name = list.data?.[0]?.salonName
  return (
    <Page title={name ? `Cards: ${name}` : "A salon's cards"} back="/salon-cards">
      {list.isPending ? (
        <Loading />
      ) : !list.data && isApiError(list.error, 'SALON_NOT_FOUND') ? (
        <EmptyState title="No salon with that code" body={`Nothing was found for code ${code}. Look at the number and try again.`} />
      ) : !list.data ? (
        <ErrorState message={words(list.error)} onRetry={() => void list.refetch()} />
      ) : (
        <>
          {list.isError && <Banner tone="warn">Couldn't refresh: {explain(list.error)} This may be out of date.</Banner>}
          {notice && <CardNoticeBar notice={notice} onNotice={setNotice} />}
          {!opened && !list.data.some(openReport) && list.data.some((c) => c.photoUrl) && (
            <Button variant="secondary" className="text-sm" onClick={() => setOpened(true)}>
              Show this salon's photos
            </Button>
          )}
          {!opened && !list.data.some(openReport) && list.data.some((c) => c.photoUrl) && (
            <Button variant="secondary" className="text-sm" onClick={() => setOpened(true)}>
              Show this salon's photos
            </Button>
          )}
          {list.data.length === 0 ? (
            <EmptyState title="No cards" body="This salon has no card now, and none sent in the last 90 days." />
          ) : (
            <CoverPhotos.Provider value={list.data.some(openReport) ? true : opened ? false : 'wait'}>
              <ul aria-label="This salon's cards" className="flex flex-col gap-2">
                {list.data.map((c) => (
                  <li key={c.id}>
                    <TeamCardItem card={c} onNotice={setNotice} salonLink={false} />
                  </li>
                ))}
              </ul>
            </CoverPhotos.Provider>
          )}
        </>
      )}
    </Page>
  )
}
