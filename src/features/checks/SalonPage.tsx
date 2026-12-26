import { useState } from 'react'
import { useParams } from 'react-router'
import { useSalonDecisions, useSalonWomenStaff, useSalonWorkPhotos } from '../../api/admin'
import { CoverPhotos } from '../../components/Photo'
import { isApiError } from '../../api/errors'
import { Button, EmptyState, Page } from '../../components/ui'
import { Decisions, Loaded, More, useOutcome } from './common'
import { PageFacts } from './PageFacts'
import { ShopPhotos } from './ShopPhotos'
import { useSalonCover } from './useSalonCover'
import { PhotoItem, PhotoSheet, type Asking } from './Photos'
import { WomenItem, WomenSheet, type WomenAsk } from './Women'

/**
 * What our team sees of one salon's own page: its number for customers and its texts, its women-staff ticks, its work
 * photos and everything we decided.
 */
export function SalonPageSection({ shopId, showStatus = false }: { shopId: string; showStatus?: boolean }) {
  const photos = useSalonWorkPhotos(shopId)
  const reported = useSalonCover(shopId)
  // A report by email may not be written down yet: here no photo loads before a tap
  const [opened, setOpened] = useState(false)
  const cover = reported !== false ? reported : opened ? false : 'wait'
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
      <PageFacts shopId={shopId} showStatus={showStatus} />
      <h3 className="text-sm font-semibold">Women staff</h3>
      <Loaded query={women}>{(item) => <WomenItem item={item} salon={false} onAsk={(what) => setWomenAsk({ item, what })} />}</Loaded>
      <CoverPhotos.Provider value={cover}>
        {cover === 'wait' && (
          <Button variant="secondary" className="text-sm" onClick={() => setOpened(true)}>
            Show this salon's photos
          </Button>
        )}
        <h3 className="text-sm font-semibold">Work photos</h3>
        <Loaded query={photos}>
          {(data) =>
            data.photos.length === 0 ? (
              <p className="text-sm text-muted">No work photos.</p>
            ) : (
              <ul aria-label="This salon's work photos" className="flex flex-col gap-2">
                {data.photos.map((p) => (
                  <li key={p.id} id={`item-${p.id}`} tabIndex={-1} className="scroll-mt-20 outline-none!">
                    {/* A refused one may be put back only from "Taken off", where the backend lists those it can */}
                    <PhotoItem photo={p} off={false} salon={false} onAsk={(what) => setAsking({ photo: p, what })} onOver={outcome.over} />
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
        <ShopPhotos shopId={shopId} salonName={women.data?.salonName ?? 'The salon'} onDone={outcome.done} onOver={outcome.over} />
      </CoverPhotos.Provider>
      <h3 className="text-sm font-semibold">What we decided</h3>
      <Loaded query={decisions}>{(items) => (items.length === 0 ? (
        <p className="text-sm text-muted">Nothing yet.</p>
      ) : (
        <>
          <Decisions items={items} />
        </>
      ))}</Loaded>
      <More query={decisions} />
      {asking && <PhotoSheet asking={asking} onClose={() => setAsking(null)} onDone={(text, item) => {
        if (asking.what === 'LOCK') setOpened(false)
        outcome.done(text, item)
      }} onOver={outcome.over} />}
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
      {isApiError(women.error, 'SALON_NOT_FOUND') ? <EmptyState title="No such salon" body="It may have been removed, or the link is wrong." /> : <SalonPageSection shopId={shopId} showStatus />}
    </Page>
  )
}
