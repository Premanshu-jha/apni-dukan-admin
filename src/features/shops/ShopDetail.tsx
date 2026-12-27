import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type ReactNode, useContext } from 'react'
import { Link, useParams } from 'react-router'
import { adminApi, keys, useEarlierTimeline, useShopDetail } from '../../api/admin'
import { useAdmin } from '../../app/guards'
import { isSuperAdmin } from '../../lib/roles'
import { AssignSheet } from './AssignSheet'
import { SubscriptionSection } from './SubscriptionSection'
import { FreeDaysSection } from './FreeDaysSection'
import { AskedNearHere } from './AskedNearHere'
import { WalkInNumberSection } from './WalkInNumberSection'
import { AddressRequestCard, ChangeAddress } from './AddressSection'
import { ADMIN_MESSAGES, explain, isApiError, isNetwork, wrongStatusText } from '../../api/errors'
import type {
  AdminShop,
  Change,
  RegistrationDoc,
  SalonFacts,
  ShopDetail as Detail,
  ShopStatus,
  TimelineEntry,
  TimelineNext,
} from '../../api/types'
import { Cover, CoverPhotos, Photo } from '../../components/Photo'
import { useWhenHidden } from '../../lib/useWhenHidden'
import { Banner, Button, Card, EmptyState, ErrorState, Loading, Page, Pill } from '../../components/ui'
import { CHECKLIST_LABELS, eventLabel, GROUP_LABELS, languageName, STATUS_LABELS, STATUS_TONES, TYPE_LABELS } from '../../lib/labels'
import { directionsUrl, distanceLabel, telUrl } from '../../lib/links'
import { formatPhone } from '../../lib/phone'
import { clean, DECISION_LABELS, decisionsFor, liveRecheck, waitingForVisit, type Decision } from '../../lib/rules'
import { dateIst, dateTimeIst } from '../../lib/time'
import { clock12, rupees } from '../../lib/salon'
import { type Conflict, DecisionSheet, type Draft, EMPTY_DRAFT, NoteSheet } from './DecisionSheet'
import { BrandSection } from './BrandSection'
import { PriceGroupSection } from '../checks/PriceGroupSection'
import { SalonPageSection } from '../checks/SalonPage'
import { useSalonCover } from '../checks/useSalonCover'
import { CameraClaim, PhotoChecks } from './PhotoChecks'
import { approveBlocked, marked, type Marks, otherReasons, sentBackAlready } from './photoChecks'
import { ToldReasons } from './ReasonPicker'

/** The status a decision leads to: after a lost answer, seeing it on a re-read means the decision went through. */
const RESULT: Record<Decision, ShopStatus> = {
  approve: 'APPROVED',
  reject: 'DRAFT',
  suspend: 'SUSPENDED',
  reinstate: 'PENDING_VISIT',
  'ask-to-fix': 'APPROVED',
}

/** The same reasons, whatever their order (the backend keeps each once, in the order sent). */
function sameCodes(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((c) => b.includes(c))
}

/** Approving a live shop's re-check: it was live all along. */
const RECHECKED_TEXT = 'Checked. The business stays live; the owner is told.'

const DONE_TEXT: Record<Decision, string> = {
  approve: 'Approved. The business is live now.',
  reject: 'Sent back to the owner with the reasons you ticked.',
  suspend: 'Suspended. The owner sees your reason.',
  reinstate: 'Reinstated. It now waits for a re-check.',
  'ask-to-fix': 'Sent to the owner. The business stays live and waits here until you approve it.',
}

/** One shop for the field visit: what changed, photos, details, directions, call, decisions and the timeline. */
export function ShopDetail() {
  const { id = '' } = useParams()
  const qc = useQueryClient()
  const superAdmin = isSuperAdmin(useAdmin().adminRole)
  const detail = useShopDetail(id)
  const [open, setOpen] = useState<{ decision: Decision; version: number } | 'note' | 'assign' | null>(null)
  const [drafts, setDrafts] = useState<Partial<Record<Decision, Draft>>>({})
  const [notice, setNotice] = useState<string | null>(null)
  /** The salon whose AutoPay was stopped here on this visit: free days may still be to give */
  const [autoPayStopped, setAutoPayStopped] = useState<string | null>(null)
  /**
   * After a 409 the page on screen is out of date: its words, and the decision buttons stay off until a reload
   * succeeds. A failed reload keeps it (with why).
   */
  const [stale, setStale] = useState<{ text: string; reloadError: string | null } | null>(null)
  const [warning, setWarning] = useState<string | null>(null)
  const [reloading, setReloading] = useState(false)
  // A salon's photos marked to go back, with what is wrong with each; kept through a reload
  const [marks, setMarks] = useState<Marks>({})

  // Only super admins can read who reported what; a field agent's photos are covered only when sent back as not allowed
  const cover = useSalonCover(id, superAdmin && detail.data?.shop.type === 'SALON')

  if (detail.isPending) return <Page title="Business" back><Loading /></Page>
  if (detail.isError && !detail.data) {
    return (
      <Page title="Business" back="/">
        {isApiError(detail.error, 'NOT_FOUND') ? (
          <EmptyState title="No such business" body="It may have been removed, or the link is wrong." />
        ) : (
          <ErrorState message={explain(detail.error)} onRetry={() => void detail.refetch()} />
        )}
      </Page>
    )
  }

  const data = detail.data
  const shop = data.shop
  const backTo = shop.group ? `/shops?type=${shop.type}&group=${shop.group}` : `/?type=${shop.type}`
  const tel = telUrl(shop.ownerPhone)
  // A salon's photos are checked one by one (an older backend sends none; a kirana's stay as they were)
  const photos = shop.type === 'SALON' ? data.photos : undefined
  const back = photos ? marked(photos, marks) : []

  /** Everything that shows this shop: its page, the lists and the counts. */
  function refreshAll() {
    void qc.invalidateQueries({ queryKey: keys.shop(id) })
    void qc.invalidateQueries({ queryKey: keys.shops })
    void qc.invalidateQueries({ queryKey: keys.dashboard })
  }

  /** Reads the shop again; true when it worked (the stale banner goes and the buttons come back). */
  async function reload(): Promise<boolean> {
    setReloading(true)
    const r = await detail.refetch()
    setReloading(false)
    if (r.isError) {
      setStale((st) => st && { ...st, reloadError: explain(r.error) })
      return false
    }
    setStale(null)
    return true
  }

  function decided(decision: Decision, updated: AdminShop, wasLive = false) {
    qc.setQueryData<Detail>(keys.shop(id), (old) => (old ? { ...old, shop: updated } : old))
    setDrafts((d) => ({ ...d, [decision]: undefined }))
    setMarks({})
    setOpen(null)
    setStale(null)
    setWarning(null)
    setNotice(decision === 'approve' && wasLive ? RECHECKED_TEXT : DONE_TEXT[decision])
    refreshAll()
  }

  async function conflicted(c: Conflict, error: unknown) {
    setOpen(null)
    setNotice(null)
    setWarning(null)
    // The dashboard and lists are out of date too, whoever changed the shop.
    void qc.invalidateQueries({ queryKey: keys.shops })
    void qc.invalidateQueries({ queryKey: keys.dashboard })
    if (c === 'SHOP_CHANGED') {
      // The page re-reads in the background, but the admin must look again before deciding: the buttons come back
      // only after Reload works.
      setStale({ text: ADMIN_MESSAGES.SHOP_CHANGED, reloadError: null })
      void qc.invalidateQueries({ queryKey: keys.shop(id) })
      return
    }
    // Someone else decided: show the shop as it is now straight away.
    const text = wrongStatusText(error)
    setStale({ text, reloadError: null })
    if (await reload()) setWarning(text)
  }

  /**
   * The decision's answer was lost (weak network, timeout): read the shop again. If it already shows the decision,
   * it went through; otherwise the form stays and says the phone is offline.
   */
  async function uncertain(decision: Decision): Promise<boolean> {
    try {
      const now = await adminApi.shop(id)
      // A live re-check stays APPROVED: approved only once nothing waits any more
      if (now.shop.status !== RESULT[decision] || (decision === 'approve' && waitingForVisit(now.shop))) return false
      // Asked for a fix: still waiting, with these reasons and this note for the owner (an earlier ask isn't proof;
      // no note is null, so ticks alone must match too)
      if (decision === 'ask-to-fix') {
        const draft = drafts['ask-to-fix']
        const sameNote = (now.shop.statusReason ?? '') === clean(draft?.reason ?? '')
        const codes = draft?.reasonCodes ?? []
        const told = now.shop.statusReasonCodes ?? []
        // With photos sent back the general code of each is told too (for older apps): the photos themselves are the proof
        const same = back.length > 0 ? sentBackAlready(now.photos ?? [], back) && codes.every((c) => told.includes(c)) : sameCodes(told, codes)
        if (!(waitingForVisit(now.shop) && sameNote && same)) return false
      }
      qc.setQueryData<Detail>(keys.shop(id), now)
      decided(decision, now.shop, liveRecheck(shop))
      return true
    } catch {
      return false
    }
  }

  /** The brand was set: the page is read again (its version moved on). */
  function changed(text: string) {
    setStale(null)
    setWarning(null)
    setNotice(text)
    refreshAll()
  }

  /** The address request was declined, or the address changed here: the page, lists and counts read again. */
  function addressDone(updated: AdminShop, text: string) {
    // The request was answered either way: its card and the Approve sheet's words about it go at once
    qc.setQueryData<Detail>(keys.shop(id), (old) => (old ? { ...old, shop: updated, addressRequest: null } : old))
    setStale(null)
    setWarning(null)
    setNotice(text)
    refreshAll()
  }

  function addressConflict(e: unknown) {
    if (isApiError(e, 'NO_ADDRESS_REQUEST')) {
      setNotice(null)
      setStale({ text: 'The owner took the request back, or someone decided on it meanwhile. Reload to see it as it is.', reloadError: null })
      void qc.invalidateQueries({ queryKey: keys.shop(id) })
      return
    }
    void conflicted(isApiError(e, 'SHOP_CHANGED') ? 'SHOP_CHANGED' : 'WRONG_STATUS', e)
  }

  const waiting = waitingForVisit(shop)
  const canChange = stale === null && shop.status !== 'CLOSED'
  const decisions = decisionsFor(shop.status, superAdmin, waiting)
  const blocked = photos && decisions.includes('approve') ? approveBlocked(photos, marks, data.level ?? null, superAdmin) : null
  const canMark = canChange && (decisions.includes('reject') || decisions.includes('ask-to-fix'))
  const current = open !== null && open !== 'note' && open !== 'assign' ? open : null

  return (
    <CoverPhotos.Provider value={cover}>
    <Page
      title={`#${shop.shopCode} ${shop.name}`}
      back={backTo}
      footer={
        <div className="flex flex-wrap gap-2">
          {blocked && <p className="w-full text-sm text-warn">{blocked}</p>}
          {decisions.map((d) => (
            <Button
              key={d}
              // Photos marked: sending back is what comes next, so it is the one main button
              variant={d === 'approve' || d === 'reinstate' ? 'primary' : d === 'reject' || d === 'ask-to-fix' ? (back.length > 0 ? 'primary' : 'secondary') : 'danger'}
              className="flex-1 whitespace-nowrap"
              disabled={stale !== null || (d === 'approve' && blocked !== null)}
              onClick={() => {
                setNotice(null)
                setWarning(null)
                setOpen({ decision: d, version: shop.version })
              }}
            >
              {DECISION_LABELS[d]}
            </Button>
          ))}
          <Button variant="ghost" className="flex-1 border border-line" onClick={() => setOpen('note')}>
            Add note
          </Button>
        </div>
      }
    >
      {stale && (
        <div role="alert" className="flex flex-col gap-3 rounded-xl border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">
          <p>{stale.text}</p>
          {stale.reloadError && <p>Couldn't reload: {stale.reloadError}</p>}
          <Button variant="secondary" busy={reloading} onClick={() => void reload()}>
            Reload
          </Button>
        </div>
      )}
      {warning && <Banner tone="warn">{warning}</Banner>}
      {notice && <Banner tone="good">{notice}</Banner>}
      {detail.isError && <Banner tone="warn">Couldn't refresh: {explain(detail.error)}</Banner>}

      <div className="flex flex-wrap items-center gap-2">
        <Pill tone={STATUS_TONES[shop.status] ?? 'warn'}>{STATUS_LABELS[shop.status] ?? shop.status}</Pill>
        {/* Its list, when that says more than the status beside it */}
        {shop.group && GROUP_LABELS[shop.group] !== STATUS_LABELS[shop.status] && <Pill tone="muted">{GROUP_LABELS[shop.group]}</Pill>}
        <Pill tone="muted">{TYPE_LABELS[shop.type]}</Pill>
      </div>
      {superAdmin && shop.assignedTo !== undefined && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-sm">
          <p className="min-w-0 [overflow-wrap:anywhere]">
            {shop.assignedTo ? (
              <>
                Check by <span className="font-semibold">{shop.assignedTo.name || 'a field agent with no name yet'}</span>
              </>
            ) : waiting ? (
              <span className="text-warn">Unassigned: nobody on our team covers {shop.pincode}</span>
            ) : (
              <span className="text-muted">No field agent</span>
            )}
          </p>
          {waiting && (
            <Button variant="secondary" className="shrink-0 text-sm" disabled={stale !== null} onClick={() => setOpen('assign')}>
              {shop.assignedTo ? 'Reassign' : 'Assign'}
            </Button>
          )}
        </div>
      )}
      {liveRecheck(shop) && (
        <Banner tone="info">
          Live while you re-check it: customers can book. Approve when the changes below are right, or ask the owner to
          fix something (it stays live and waits here).{superAdmin ? ' Suspend only for something serious.' : ''}
        </Banner>
      )}
      {(shop.statusReason || (shop.statusReasonCodes ?? []).length > 0) && (
        <div className="flex min-w-0 flex-col gap-1 text-sm text-muted [overflow-wrap:anywhere]">
          <p>The owner was told:</p>
          <ToldReasons codes={shop.statusReasonCodes ?? []} note={shop.statusReason} />
        </div>
      )}

      {data.addressRequest && (
        <AddressRequestCard
          shop={shop}
          request={data.addressRequest}
          waiting={waiting}
          canAct={canChange}
          onDone={addressDone}
          onConflict={addressConflict}
        />
      )}

      {data.changes.length > 0 && <WhatChanged detail={data} />}

      {photos ? (
        <PhotoChecks photos={photos} marks={marks} onMarks={canMark ? setMarks : undefined} />
      ) : (
        <section aria-labelledby="photos" className="flex flex-col gap-2">
          <h2 id="photos" className="font-semibold">Photos</h2>
          <div className="grid grid-cols-2 gap-2">
            <Photo url={shop.shopPhotoUrl} label="Front photo" />
            <Photo url={shop.ownerPhotoUrl} label="Owner photo" />
          </div>
        </section>
      )}

      {shop.type === 'SALON' && <SalonVideo url={data.videoUrl ?? null} fromCamera={data.videoUrl ? data.videoFromCamera : undefined} />}

      {shop.type === 'SALON' && data.level && (
        <BrandSection shop={shop} level={data.level} canAct={canChange} superAdmin={superAdmin} onRefused={setWarning} onDone={changed} onConflict={(e) => void conflicted(isApiError(e, 'SHOP_CHANGED') ? 'SHOP_CHANGED' : 'WRONG_STATUS', e)} />
      )}

      {shop.type === 'SALON' && <SubscriptionSection shopId={shop.id} superAdmin={superAdmin} onAutoPayStopped={() => setAutoPayStopped(shop.id)} />}

      {shop.type === 'SALON' && superAdmin && <FreeDaysSection shopId={shop.id} salon={`#${shop.shopCode} ${shop.name}, ${shop.area}`} autoPayStopped={autoPayStopped === shop.id} />}

      {shop.type === 'SALON' && superAdmin && shop.status === 'APPROVED' && <AskedNearHere shop={shop} />}

      {shop.type === 'SALON' && superAdmin && (
        <Link to={`/salon-cards/salon/${encodeURIComponent(shop.id)}`} className="min-h-11 self-start py-2 text-link underline">
          This salon's cards
        </Link>
      )}

      {/* Nobody is asked for one any more: only a licence sent before, until it is deleted */}
      {shop.type === 'SALON' && data.registrationDoc && (
        <RegistrationDocument
          doc={data.registrationDoc}
          shopId={shop.id}
          version={shop.version}
          canAct={!stale && shop.status !== 'CLOSED'}
          onDone={(text) => {
            setNotice(text)
            void qc.invalidateQueries({ queryKey: keys.shop(shop.id) })
          }}
        />
      )}

      <div className="grid grid-cols-2 gap-2">
        <a
          href={directionsUrl(shop.latitude, shop.longitude)}
          target="_blank"
          rel="noopener noreferrer"
          className="flex min-h-12 items-center justify-center rounded-xl bg-raised border border-line px-4 font-semibold"
        >
          Navigate
        </a>
        {tel ? (
          <a href={tel} className="flex min-h-12 items-center justify-center rounded-xl bg-raised border border-line px-4 font-semibold">
            Call owner
          </a>
        ) : (
          <span className="flex min-h-12 items-center justify-center rounded-xl border border-dashed border-line px-4 text-sm text-muted">
            No phone number
          </span>
        )}
      </div>

      <section aria-labelledby="details" className="flex flex-col gap-2">
        <h2 id="details" className="font-semibold">Details</h2>
        <Card>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <Row label="Owner">{shop.ownerName}</Row>
            <Row label="Phone">{shop.ownerPhone ? `+91 ${formatPhone(shop.ownerPhone)}` : '—'}</Row>
            {languageName(shop.ownerLanguage) && <Row label="Reads">{languageName(shop.ownerLanguage)}</Row>}
            <Row label="Address">{shop.addressLine}</Row>
            <Row label="Area">{shop.area}</Row>
            <Row label="City">{shop.city}</Row>
            <Row label="Pincode">{shop.pincode}</Row>
            {/* A salon has none now (its trade licence counts): the rows only for a kirana */}
            {shop.type !== 'SALON' && <Row label="GSTIN">{shop.gstin || '—'}</Row>}
            {shop.type !== 'SALON' && <Row label="Udyam">{shop.udyamNumber || '—'}</Row>}
            <Row label="Registered">{dateIst(shop.createdAt)}</Row>
            {data.salon && data.salon.serviceList === undefined && <Row label="Staff">{String(data.salon.barbers)}</Row>}
            {data.salon && data.salon.serviceList === undefined && <Row label="Services">{String(data.salon.services)}</Row>}
          </dl>
        </Card>
        <ChangeAddress shop={shop} request={data.addressRequest ?? null} canAct={canChange} onDone={addressDone} onConflict={addressConflict} />
      </section>

      {data.salon && <SalonSetup facts={data.salon} checkPrices={waiting && !liveRecheck(shop)} />}

      {/* The backend answers price groups to super admins only, and salons' pages to super admins and support */}
      {shop.type === 'SALON' && superAdmin && <PriceGroupSection shopId={shop.id} />}
      {shop.type === 'SALON' && superAdmin && <SalonPageSection shopId={shop.id} />}

      {/* M11: a field agent is refused (403 SUPPORT_ONLY) and a support person can't open a business page, so super admins only */}
      {shop.type === 'SALON' && superAdmin && <WalkInNumberSection shop={shop} />}

      <Timeline id={id} first={data.timeline} next={data.timelineNext} />

      {current && (
        <DecisionSheet
          shop={shop}
          decision={current.decision}
          version={current.version}
          draft={drafts[current.decision] ?? EMPTY_DRAFT}
          prices={shop.type === 'SALON' && !liveRecheck(shop) ? data.salon?.serviceList : undefined}
          check={photos ? { photos, back, others: otherReasons(photos) } : undefined}
          extra={
            current.decision === 'approve' && data.addressRequest
              ? `The owner's new address (${data.addressRequest.addressLine}, ${data.addressRequest.area}) becomes the business's address and the owner is told. To approve the rest without it, decline it first.`
              : undefined
          }
          onDraft={(d) => setDrafts((all) => ({ ...all, [current.decision]: d }))}
          onClose={() => setOpen(null)}
          onDone={(s) => decided(current.decision, s, liveRecheck(shop))}
          onConflict={(c, e) => void conflicted(c, e)}
          onUncertain={() => uncertain(current.decision)}
        />
      )}
      {open === 'assign' && (
        <AssignSheet
          shop={shop}
          onClose={() => setOpen(null)}
          onDone={(name) => {
            setOpen(null)
            setNotice(`Assigned to ${name}. They got a message.`)
            refreshAll()
            void qc.invalidateQueries({ queryKey: keys.team })   // the waiting counts
          }}
          onRefused={(e) => {
            refreshAll()
            if (isApiError(e, 'WRONG_STATUS')) {
              // Decided meanwhile: nothing to assign any more; the page re-reads and says what it is now
              setOpen(null)
              setWarning(wrongStatusText(e))
            }
          }}
        />
      )}
      {open === 'note' && (
        <NoteSheet
          shop={shop}
          onClose={() => setOpen(null)}
          onDone={() => {
            setOpen(null)
            setNotice('Note added.')
            void qc.invalidateQueries({ queryKey: keys.shop(id) })
          }}
        />
      )}
    </Page>
    </CoverPhotos.Provider>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0 [overflow-wrap:anywhere]">{children}</dd>
    </>
  )
}

/**
 * The timeline: the shop page's first 50 entries, then "Show earlier entries" for 50 more at a time
 * (GET /admin/shops/{id}/timeline from `timelineNext`). As the shop list's "Show more shops": an offline tap or a
 * failed page keeps what is shown and says so; focus moves to the first new entry; `aria-busy` while loading.
 */
function Timeline({ id, first, next }: { id: string; first: TimelineEntry[]; next: TimelineNext | null }) {
  const [shown, setShown] = useState(false)
  // How many pages of earlier entries the admin asked for (each tap one more)
  const [wanted, setWanted] = useState(0)
  const earlier = useEarlierTimeline(id, next, shown)
  const listRef = useRef<HTMLOListElement | null>(null)
  // Index of the first entry the next page brings (set when "Show earlier entries" is tapped)
  const focusIndex = useRef<number | null>(null)
  const failed = earlier.isFetchNextPageError || (earlier.isError && !earlier.data)
  const pages = earlier.data?.pages.length ?? 0
  /*
   * A note or decision pushes the first 50 down, so `timelineNext` changes and the earlier entries start again under
   * a new key. Until that key has as many pages as the admin had loaded (or there are no more), the timeline as it
   * was stays on screen (first 50 and earlier pages together: one consistent list, nothing missing or twice), so
   * neither the entries nor the scroll position jump. Catch-up pages are asked one after the other below.
   */
  const catchingUp = shown && next !== null && !failed && pages < wanted && (pages === 0 || earlier.hasNextPage)
  const fresh = [...newestFirst(first), ...newestFirst(earlier.data?.pages.flatMap((p) => p.items) ?? [])]
  const lastShown = useRef<TimelineEntry[]>(fresh)
  const entries = catchingUp && lastShown.current.length > fresh.length ? lastShown.current : fresh
  lastShown.current = entries
  const loaded = entries.length
  const [offlineAt, setOfflineAt] = useState<number | null>(null)
  const offlineTap = offlineAt !== null && offlineAt === loaded
  const loading = earlier.isFetchingNextPage || (shown && earlier.isPending && earlier.fetchStatus === 'fetching')
  // Not yet asked, loading, more to come, or the first earlier page failed (tapping again retries it)
  const more = next !== null && (!shown || earlier.isPending || earlier.hasNextPage || (earlier.isError && !earlier.data))

  // Catch up after the key changed: the next page, until there are as many as before
  const { hasNextPage, isFetching, fetchNextPage } = earlier
  useEffect(() => {
    if (pages > 0 && pages < wanted && hasNextPage && !isFetching && !failed) void fetchNextPage()
  }, [pages, wanted, hasNextPage, isFetching, failed, fetchNextPage])

  useEffect(() => {
    if (focusIndex.current === null || loading || catchingUp) return
    if (loaded > focusIndex.current) listRef.current?.querySelector<HTMLElement>(`[data-index="${focusIndex.current}"]`)?.focus()
    focusIndex.current = null
  }, [loaded, loading, catchingUp])

  function showEarlier() {
    if (loading || catchingUp) return
    if (!navigator.onLine) {
      setOfflineAt(loaded)
      return
    }
    setOfflineAt(null)
    focusIndex.current = loaded
    setWanted(pages + 1)
    if (!shown) setShown(true)
    else if (earlier.isError && !earlier.data) void earlier.refetch()
    else void earlier.fetchNextPage()
  }

  return (
    <section aria-labelledby="timeline" className="flex flex-col gap-2">
      <h2 id="timeline" className="font-semibold">Timeline</h2>
      {entries.length === 0 ? (
        <p className="text-sm text-muted">Nothing yet.</p>
      ) : (
        <ol ref={listRef} className="flex flex-col gap-2" aria-label="Timeline, newest first" aria-busy={loading}>
          {entries.map((e, i) => (
            // Drawn only near the screen (the browser skips entries far off it but keeps them in the page)
            <li
              key={`${e.at}-${i}`}
              data-index={i}
              tabIndex={-1}
              className="[content-visibility:auto] [contain-intrinsic-size:auto_96px] focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <TimelineItem entry={e} />
            </li>
          ))}
        </ol>
      )}
      {(failed || offlineTap) && (
        <p role="alert" className="text-sm text-bad">
          {offlineTap || isNetwork(earlier.error)
            ? "You're offline or the server can't be reached. Connect and tap Show earlier entries again."
            : "Couldn't load earlier entries. Tap Show earlier entries to try again."}
        </p>
      )}
      {more && (
        // aria-busy, not disabled: a disabled button would drop the keyboard focus while it loads
        <Button variant="secondary" aria-busy={loading} onClick={showEarlier}>
          {loading ? 'Loading earlier entries…' : 'Show earlier entries'}
        </Button>
      )}
    </section>
  )
}

/** Newest first (the backend sends it so; sorted again in case). */
function newestFirst(entries: TimelineEntry[]): TimelineEntry[] {
  return [...entries].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
}

/** Since the last approved version: old → new for each field, how far the pin moved, old and new photos. */
function WhatChanged({ detail }: { detail: Detail }) {
  const { shop } = detail
  return (
    <section aria-labelledby="changed" className="flex flex-col gap-2 rounded-2xl border border-warn/40 bg-warn/5 p-4">
      <h2 id="changed" className="font-semibold text-warn">What changed</h2>
      <p className="text-sm text-muted">Since it was last approved. Check these before you approve.</p>
      <ul className="flex flex-col gap-3">
        {detail.changes.map((c) => (
          <li key={c.field}>
            <ChangeRow change={c} detail={detail} shop={shop} />
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * The salon video for the field team (customers never see it): play it before the visit. Its link lasts at least 15
 * more minutes and the page reads a fresh one every 4 minutes, but the player keeps the address it loaded (changing it
 * would stop a video being watched): a newer link is taken only before it was played or loaded, or after it failed. One that can't
 * play here (a phone's codec the browser lacks) can still be opened on its own.
 */
function SalonVideo({ url, fromCamera }: { url: string | null; fromCamera?: boolean | null }) {
  const [src, setSrc] = useState(url)
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  // Covered like the photos: the video isn't asked for before a tap, and goes again with the page out of sight
  const cover = useContext(CoverPhotos)
  const [tapped, setTapped] = useState(false)
  useWhenHidden(() => {
    setTapped(false)
    setLoaded(false)
  })

  useEffect(() => {
    if (!url || url === src) return
    if (!loaded || failed) {
      setSrc(url)
      setLoaded(false)
      setFailed(false)
    }
  }, [url, src, loaded, failed])

  return (
    <section aria-labelledby="salon-video" className="flex flex-col gap-2">
      <h2 id="salon-video" className="font-semibold">Salon video</h2>
      <p className="text-sm text-muted">Only our team sees it, never customers.</p>
      {!src ? (
        <div className="flex aspect-video items-center justify-center rounded-xl border border-dashed border-line p-2 text-center text-sm text-muted">
          No video yet
        </div>
      ) : cover === 'checking' ? (
        <div className="flex aspect-video items-center justify-center rounded-xl bg-raised p-2 text-center text-sm text-muted">Checking for reports…</div>
      ) : cover !== false && !tapped ? (
        <Cover why="Covered: a photo here was reported, or may show a child." name="the salon video" onShow={() => setTapped(true)} />
      ) : failed ? (
        <div className="flex flex-col gap-2 rounded-xl border border-line p-3 text-sm">
          <p>This video can't play here.</p>
          <a href={src} target="_blank" rel="noopener noreferrer" className="font-semibold text-link underline">
            Open video
          </a>
        </div>
      ) : (
        <video
          src={src}
          controls
          playsInline
          // Nothing of it is asked for before Play is tapped; from then on it keeps this link
          preload="none"
          onPlay={() => setLoaded(true)}
          aria-label="Salon video"
          className="aspect-video w-full rounded-xl bg-black"
          onLoadedMetadata={() => setLoaded(true)}
          onError={() => setFailed(true)}
        />
      )}
      <CameraClaim fromCamera={fromCamera} />
    </section>
  )
}

/**
 * A trade licence a salon sent before we stopped asking for one (round 2026-12): nobody checks it and it gives no badge. It
 * can be opened, or taken off with the reason the owner is told, until the stored ones are deleted.
 */
function RegistrationDocument({ doc, shopId, version, canAct, onDone }: { doc: RegistrationDoc; shopId: string; version: number; canAct: boolean; onDone: (text: string) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [removing, setRemoving] = useState(false)
  const [reason, setReason] = useState('')
  async function remove() {
    setBusy(true)
    setError(null)
    try {
      await adminApi.removeDocument(shopId, version, reason.trim())
      onDone('Trade licence removed. The owner was told why.')
    } catch (e) {
      setError(explain(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section aria-labelledby="reg-doc" className="flex flex-col gap-2">
      <h2 id="reg-doc" className="font-semibold">Trade licence</h2>
      <Card className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <span className="min-w-0 text-sm [overflow-wrap:anywhere]">{doc.label}</span>
          {doc.url ? (
            <a href={doc.url} target="_blank" rel="noopener noreferrer" className="shrink-0 font-semibold text-link underline">
              Open
            </a>
          ) : (
            <span className="shrink-0 text-sm text-muted">File gone</span>
          )}
        </div>
        <p className="text-sm text-muted">Sent when we still asked for one. Salons don&apos;t need it any more: nothing to check, and customers see no badge.</p>
        {canAct && !removing && (
          <Button variant="secondary" className="self-start" onClick={() => setRemoving(true)}>
            Remove
          </Button>
        )}
        {removing && (
          <div className="flex flex-col gap-2">
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium text-muted">Why (the owner is told)</span>
              <textarea
                value={reason}
                maxLength={200}
                rows={2}
                onChange={(e) => setReason(e.target.value)}
                className="rounded-xl border border-edge bg-surface p-3 text-base text-ink focus:border-brand focus:outline-none"
              />
            </label>
            <Button variant="danger" busy={busy} disabled={reason.trim().length < 2} onClick={() => void remove()}>
              Remove the trade licence
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => setRemoving(false)}>
              Keep it
            </Button>
          </div>
        )}
        {error && <Banner tone="bad">{error}</Banner>}
      </Card>
    </section>
  )
}

/** What the salon offers, when it is open and what customers think: checked on the visit. */
function SalonSetup({ facts, checkPrices }: { facts: SalonFacts; checkPrices: boolean }) {
  const hours = facts.hours ?? []
  const services = facts.serviceList ?? []
  return (
    <section aria-labelledby="salon-setup" className="flex flex-col gap-2">
      <h2 id="salon-setup" className="font-semibold">Salon</h2>
      <Card className="flex flex-col gap-3 text-sm">
        <p>
          {facts.barbers} staff{facts.barbers === 1 ? ' member' : ''} · {facts.services} service{facts.services === 1 ? '' : 's'}
          {facts.ratings !== undefined &&
            ` · ${facts.ratings ? `${facts.ratingAverage?.toFixed(1) ?? '–'} ★ from ${facts.ratings} rating${facts.ratings === 1 ? '' : 's'}` : 'no ratings yet'}`}
        </p>
        {facts.hours !== undefined && (
          <div>
            <p className="font-medium">Opening hours</p>
            {hours.length === 0 ? (
              <p className="text-muted">Not set</p>
            ) : (
              <dl className="grid grid-cols-[3rem_1fr] gap-y-0.5">
                {[1, 2, 3, 4, 5, 6, 7].map((d) => {
                  const h = hours.find((x) => x.weekday === d)
                  return (
                    <div key={d} className="contents">
                      <dt className="text-muted">{WEEKDAY[d - 1]}</dt>
                      <dd>{h ? `${clock12(h.open)} – ${clock12(h.close)}` : 'Closed'}</dd>
                    </div>
                  )
                })}
              </dl>
            )}
          </div>
        )}
        {services.length > 0 && (
          <div>
            <p className="font-medium">Services and prices</p>
            {checkPrices && <p className="text-warn">Check these prices before you approve: a typing mistake shows the salon in the wrong price group.</p>}
            <ul className="flex flex-col gap-0.5">
              {services.map((s) => (
                <li key={s.name} className="flex justify-between gap-3">
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    {s.name} <span className="text-muted">· {s.durationMinutes} min</span>
                  </span>
                  <span className="shrink-0">{rupees(s.pricePaise, s.priceIsFrom)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>
    </section>
  )
}

const WEEKDAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

function ChangeRow({ change, detail, shop }: { change: Change; detail: Detail; shop: AdminShop }) {
  if (change.field === 'shopVideo') {
    return (
      <div className="text-sm">
        <p className="font-medium">{change.label}</p>
        <p>The owner sent a new video. Watch it below.</p>
      </div>
    )
  }
  if (change.field === 'registrationDoc') {
    return (
      <div className="text-sm">
        <p className="font-medium">{change.label}</p>
        <p>
          {change.before === null
            ? `The owner added a ${change.after ?? 'document'}.`
            : change.after === change.before
              ? `The owner sent a new ${change.after}. Open it below.`
              : `Was ${change.before}, now ${change.after ?? 'none'}. Open it below.`}
        </p>
      </div>
    )
  }
  if (change.field === 'ownerPhoto' || change.field === 'shopPhoto') {
    const owner = change.field === 'ownerPhoto'
    const what = owner ? 'owner photo' : 'front photo'
    return (
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium">{change.label}</p>
        <div className="grid grid-cols-2 gap-2">
          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted">Before</span>
            <Photo url={owner ? detail.previousOwnerPhotoUrl : detail.previousShopPhotoUrl} label={`Old ${what}`} />
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted">Now</span>
            <Photo url={owner ? shop.ownerPhotoUrl : shop.shopPhotoUrl} label={`New ${what}`} />
          </div>
        </div>
      </div>
    )
  }
  if (change.field === 'location') {
    return (
      <div className="text-sm">
        <p className="font-medium">{change.label}</p>
        <p>{detail.pinMovedMetres !== null ? `Pin moved ${distanceLabel(detail.pinMovedMetres)}` : 'Pin moved'}</p>
        {(change.before || change.after) && (
          <p className="text-muted">
            {change.before ?? '—'} → {change.after ?? '—'}
          </p>
        )}
      </div>
    )
  }
  return (
    <div className="min-w-0 text-sm [overflow-wrap:anywhere]">
      <p className="font-medium">{change.label}</p>
      <p>
        <span className="text-muted line-through">{change.before || '(empty)'}</span>
        <span aria-hidden> → </span>
        <span className="sr-only"> changed to </span>
        <span className="text-ink">{change.after || '(empty)'}</span>
      </p>
    </div>
  )
}

function TimelineItem({ entry }: { entry: TimelineEntry }) {
  return (
    <Card className="flex min-w-0 flex-col gap-2 text-sm [overflow-wrap:anywhere]">
      <div className="flex items-start justify-between gap-2">
        <p className="font-semibold">{eventLabel(entry)}</p>
        <time dateTime={entry.at} className="shrink-0 text-xs text-muted">
          {dateTimeIst(entry.at)}
        </time>
      </div>
      {entry.checklist.length > 0 && (
        <ul className="flex flex-wrap gap-1" aria-label="Checklist">
          {entry.checklist.map((c) => (
            <li key={c}>
              <Pill tone="warn">{CHECKLIST_LABELS[c] ?? c}</Pill>
            </li>
          ))}
        </ul>
      )}
      {entry.ownerChecked && <p>Owner&apos;s photo checked: the same person as on our call or video.</p>}
      {(entry.reasonCodes ?? []).length > 0 ? (
        <div className="flex flex-col gap-1">
          <p className="text-muted">Owner was told:</p>
          <ToldReasons codes={entry.reasonCodes} note={entry.reason} />
        </div>
      ) : (
        entry.reason && (
          <p>
            <span className="text-muted">{entry.event === 'CLOSED' ? "Owner's reason: " : 'Owner was told: '}</span>"{entry.reason}"
          </p>
        )
      )}
      {entry.note && (
        <div className="rounded-xl border border-dashed border-brand/50 bg-brand/5 px-3 py-2">
          <p className="mb-1 text-xs font-semibold text-link">Only admins see this</p>
          <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{entry.note}</p>
        </div>
      )}
    </Card>
  )
}
