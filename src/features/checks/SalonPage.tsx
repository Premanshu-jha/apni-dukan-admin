import { useState } from 'react'
import { useParams } from 'react-router'
import { useSalonDecisions, useSalonWomenStaff, useSalonWorkPhotos } from '../../api/admin'
import { isApiError } from '../../api/errors'
import { EmptyState, Page } from '../../components/ui'
import { Capped, Decisions, Loaded, useOutcome } from './common'
import { PhotoItem, PhotoSheet, type Asking } from './Photos'
import { WomenItem, WomenSheet, type WomenAsk } from './Women'

/**
 * What our team sees of one salon's own page: its work photos, its women-staff ticks and everything we decided. The
 * backend sends no more of the page (no public number, no profile texts).
 */
export function SalonPageSection({ shopId }: { shopId: string }) {
  const photos = useSalonWorkPhotos(shopId)
  const women = useSalonWomenStaff(shopId)
  const decisions = useSalonDecisions(shopId)
  const [asking, setAsking] = useState<Asking | null>(null)
  const [womenAsk, setWomenAsk] = useState<WomenAsk | null>(null)
  const outcome = useOutcome(() => {
    setAsking(null)
    setWomenAsk(null)
  })
  return (
    <section aria-labelledby="salon-page" className="flex flex-col gap-2">
      <h2 id="salon-page" className="font-semibold">
        Salon's page
      </h2>
      {outcome.bar}
      <h3 className="text-sm font-semibold">Women staff</h3>
      <Loaded query={women}>{(item) => <WomenItem item={item} salon={false} onAsk={(what) => setWomenAsk({ item, what })} />}</Loaded>
      <h3 className="text-sm font-semibold">Work photos</h3>
      <Loaded query={photos}>
        {(data) =>
          data.photos.length === 0 ? (
            <p className="text-sm text-muted">No work photos.</p>
          ) : (
            <ul aria-label="This salon's work photos" className="flex flex-col gap-2">
              {data.photos.map((p) => (
                <li key={p.id}>
                  {/* A refused one may be put back only from "Taken off", where the backend lists those it can */}
                  <PhotoItem photo={p} off={false} salon={false} onAsk={(what) => setAsking({ photo: p, what })} onOver={outcome.over} />
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <h3 className="text-sm font-semibold">What we decided</h3>
      <Loaded query={decisions}>{(items) => (items.length === 0 ? (
        <p className="text-sm text-muted">Nothing yet.</p>
      ) : (
        <>
          <Decisions items={items} />
          <Capped shown={items.length} which="latest 50" after="Older ones aren't listed." />
        </>
      ))}</Loaded>
      {asking && <PhotoSheet asking={asking} onClose={() => setAsking(null)} onDone={outcome.done} onOver={outcome.over} />}
      {womenAsk && <WomenSheet asking={womenAsk} onClose={() => setWomenAsk(null)} onDone={outcome.done} onOver={outcome.over} />}
    </section>
  )
}

/** /salon-checks/salon/:shopId: for support people, who can't open a business page. */
export function SalonChecksSalon() {
  const { shopId = '' } = useParams()
  const women = useSalonWomenStaff(shopId)
  const name = women.data?.salonName
  return (
    <Page title={name ? `Page: ${name}` : "A salon's page"} back="/salon-checks">
      {isApiError(women.error, 'SALON_NOT_FOUND') ? <EmptyState title="No such salon" body="It may have been removed, or the link is wrong." /> : <SalonPageSection shopId={shopId} />}
    </Page>
  )
}
