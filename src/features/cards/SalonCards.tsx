import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useCardChecks, useReportedCards, useSalonCards, useTakenOffCards } from '../../api/admin'
import { explain, isApiError } from '../../api/errors'
import { Tabs } from '../../components/Tabs'
import { Banner, EmptyState, ErrorState, Loading, Page } from '../../components/ui'
import { Checks } from './Checks'
import { CardNoticeBar, TeamCardItem, type CardNotice } from './TeamCardItem'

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
          { value: 'reported', label: `Reported${count(reported.data?.length)}` },
          { value: 'decide', label: `To decide${count(checks.data?.checks.length)}` },
          { value: 'off', label: 'Taken off' },
        ]}
      />
      {which === 'decide' ? <Checks /> : which === 'off' ? <TakenOff /> : <Reported />}
    </Page>
  )
}

function Reported() {
  const list = useReportedCards()
  const [notice, setNotice] = useState<CardNotice | null>(null)
  if (list.isPending) return <Loading />
  if (!list.data) return <ErrorState message={words(list.error)} onRetry={() => void list.refetch()} />
  return (
    <>
      {list.isError && <Banner tone="warn">Couldn't refresh: {explain(list.error)} This may be out of date.</Banner>}
      {notice && <CardNoticeBar notice={notice} onNotice={setNotice} />}
      <p className="text-sm text-muted">Cards customers told us about. Look, then take off what isn't right to show. What they wrote is in their support chat.</p>
      {list.data.length === 0 ? (
        <EmptyState title="Nothing reported" body="No card customers told us about is showing." />
      ) : (
        <ul aria-label="Reported cards" className="flex flex-col gap-2">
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

/** /salon-cards/salon/:shopId: one salon's cards, now and sent in the last 90 days. */
export function OneSalonCards() {
  const { shopId = '' } = useParams()
  const list = useSalonCards(shopId)
  const [notice, setNotice] = useState<CardNotice | null>(null)
  const name = list.data?.[0]?.salonName
  return (
    <Page title={name ? `Cards: ${name}` : "A salon's cards"} back="/salon-cards">
      {list.isPending ? (
        <Loading />
      ) : !list.data ? (
        <ErrorState message={words(list.error)} onRetry={() => void list.refetch()} />
      ) : (
        <>
          {list.isError && <Banner tone="warn">Couldn't refresh: {explain(list.error)} This may be out of date.</Banner>}
          {notice && <CardNoticeBar notice={notice} onNotice={setNotice} />}
          {list.data.length === 0 ? (
            <EmptyState title="No cards" body="This salon has no card now, and none sent in the last 90 days." />
          ) : (
            <ul aria-label="This salon's cards" className="flex flex-col gap-2">
              {list.data.map((c) => (
                <li key={c.id}>
                  <TeamCardItem card={c} onNotice={setNotice} salonLink={false} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Page>
  )
}
