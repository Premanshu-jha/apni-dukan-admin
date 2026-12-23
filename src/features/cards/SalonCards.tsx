import { useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { useCardChecks, useReportedCards, useSalonCards } from '../../api/admin'
import { explain, isApiError } from '../../api/errors'
import { Tabs } from '../../components/Tabs'
import { Banner, EmptyState, ErrorState, Loading, Page } from '../../components/ui'
import { Checks } from './Checks'
import { CardNoticeBar, TeamCardItem, type CardNotice } from './TeamCardItem'

/** An older backend has no such call. */
const missing = (e: unknown) => isApiError(e) && e.status === 404
const words = (e: unknown) => (missing(e) ? 'The backend needs its update before this page works.' : explain(e))

type Which = 'reported' | 'decide'

/** /salon-cards (support people and super admins): cards customers told us about, and what a person must decide. */
export function SalonCards() {
  const [params, setParams] = useSearchParams()
  const which: Which = params.get('list') === 'decide' ? 'decide' : 'reported'
  const reported = useReportedCards()
  const checks = useCardChecks()
  const count = (n: number | undefined) => (n ? ` (${n})` : '')
  return (
    <Page title="Salon cards" back="/more">
      <Tabs
        label="Which list"
        value={which}
        onChange={(v) => setParams(v === 'decide' ? { list: 'decide' } : {}, { replace: true })}
        options={[
          { value: 'reported', label: `Reported${count(reported.data?.length)}` },
          { value: 'decide', label: `To decide${count(checks.data?.checks.length)}` },
        ]}
      />
      {which === 'decide' ? <Checks /> : <Reported />}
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
