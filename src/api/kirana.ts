import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { write } from './admin'
import { api } from './client'
import type {
  AdminPayout,
  CatalogueEdit,
  CatalogueItem,
  CataloguePage,
  FailedRefund,
  FssaiCheck,
  FssaiDecision,
  FssaiView,
  Gs1Page,
  Gs1Status,
  KiranaImportResult,
  KiranaReview,
  KiranaWaiting,
  OpenOrder,
  PayoutStatus,
  ScanStatsDay,
  UpiRecheck,
} from './types'

const K = '/api/v1/admin/kirana'

/**
 * The kirana admin calls, as the backend's KiranaAdminController names them. Who may call: the catalogue, GS1 and
 * scan numbers (CatalogueAdminService, CatalogueService, ScanService: 403 SUPER_ADMIN_ONLY), FSSAI, failed refunds,
 * payouts and cancelling an order (OnlineService: 403 NOT_ALLOWED) are super admins'; open orders and UPI IDs to
 * re-check are the field team's (field agents and super admins; never support people).
 */
export const kiranaApi = {
  /** Open reviews, oldest first; the backend gives at most REVIEWS_MAX, no paging. */
  reviews: () => api<KiranaReview[]>('GET', `${K}/catalogue/reviews`),
  /** 204; 409 REVIEW_DONE, 404 REVIEW_NOT_FOUND, 400 naming itemId. */
  decideReview: (id: string, itemId: string) =>
    write<void>('POST', `${K}/catalogue/reviews/${encodeURIComponent(id)}`, { itemId }),
  /** A distributor's product master (multipart "file", at most IMPORT_MAX_BYTES). Not repeatable: never retried. */
  importMaster: (file: File) => {
    const form = new FormData()
    form.append('file', file)
    return write<KiranaImportResult>('POST', `${K}/catalogue/import`, form)
  },
  gs1: (status: Gs1Status, cursor: string | null, signal?: AbortSignal) => {
    const q = new URLSearchParams({ status })
    if (cursor) q.set('cursor', cursor)
    return api<Gs1Page>('GET', `${K}/gs1?${q}`, { signal })
  },
  scanStats: (days: number) => api<ScanStatsDay[]>('GET', `${K}/scans/stats?days=${days}`),
  catalogue: (q: string, cursor: string | null, signal?: AbortSignal) => {
    const params = new URLSearchParams()
    if (q.trim()) params.set('q', q.trim())
    if (cursor) params.set('cursor', cursor)
    const s = params.toString()
    return api<CataloguePage>('GET', `${K}/catalogue${s ? `?${s}` : ''}`, { signal })
  },
  /** 409 CATALOGUE_CHANGED for a stale version, 404 CATALOGUE_NOT_FOUND, 400 VALIDATION_FAILED naming the field. */
  editCatalogue: (id: string, body: CatalogueEdit) =>
    write<CatalogueItem>('PATCH', `${K}/catalogue/${encodeURIComponent(id)}`, body),
  fssai: (status: FssaiCheck['status']) => api<FssaiCheck[]>('GET', `${K}/fssai?status=${status}`),
  /** 409 NO_FSSAI; 409 FSSAI_CHANGED (details.status) when not as the list showed it; 400 naming validUntil. */
  decideFssai: (shopId: string, body: FssaiDecision) =>
    write<FssaiView>('POST', `${K}/shops/${encodeURIComponent(shopId)}/fssai`, body),
  openOrders: () => api<OpenOrder[]>('GET', `${K}/orders/open`),
  /** Super admins: refunded in full. 409 WRONG_STATUS (details.status) once delivered or cancelled; 404. */
  cancelOrder: (orderId: string, reason: string) =>
    write<void>('POST', `${K}/orders/${encodeURIComponent(orderId)}/cancel`, { reason }),
  upiChecks: () => api<UpiRecheck[]>('GET', `${K}/upi-checks`),
  /**
   * The ID the agent checked with the owner. 409 UPI_CHANGED (details.upiId: the new one) when the shop changed it
   * meanwhile; 404 NOTHING_TO_CHECK when none was waiting (checked already, by them or someone else).
   */
  upiChecked: (shopId: string, upiId: string) =>
    write<void>('POST', `${K}/shops/${encodeURIComponent(shopId)}/upi-check`, { upiId }),
  failedRefunds: () => api<FailedRefund[]>('GET', `${K}/refunds/failed`),
  /** Paid back by hand ({note}: how). 409 NOT_FAILED once settled (by them or another admin), 404, 400 naming note. */
  settleRefund: (id: string, note: string) =>
    write<void>('POST', `${K}/refunds/${encodeURIComponent(id)}/settled`, { note }),
  /** What waits for this person (the badges). */
  waiting: () => api<KiranaWaiting>('GET', `${K}/waiting`),
  payouts: (status: PayoutStatus) => api<AdminPayout[]>('GET', `${K}/payouts?status=${status}`),
  /** 409 NOT_FAILED unless failed or reversed; 409 SENT_AGAIN when it was sent again already. */
  retryPayout: (id: string) => write<void>('POST', `${K}/payouts/${encodeURIComponent(id)}/retry`),
}

/** Rows a capped list gives at most (OnlineService.LIST_MAX, CatalogueAdminService.REVIEWS_MAX): no paging. */
export const KIRANA_LIST_MAX = 100
/** Rows per page of the catalogue and GS1 lookups (KiranaChecks.PAGE, CatalogueAdminService.GS1_PAGE). */
export const KIRANA_PAGE = 50
/** Bytes one import may have (CatalogueAdminService.IMPORT_MAX_BYTES): checked here before sending. */
export const IMPORT_MAX_BYTES = 2 * 1024 * 1024
/** Bad rows an import lists at most (the rest are only counted in problemCount). */
export const IMPORT_PROBLEMS_MAX = 200

export const kiranaKeys = {
  all: ['admin', 'kirana'] as const,
  reviews: ['admin', 'kirana', 'reviews'] as const,
  gs1: (status: Gs1Status) => ['admin', 'kirana', 'gs1', status] as const,
  scanStats: (days: number) => ['admin', 'kirana', 'scans', days] as const,
  catalogue: ['admin', 'kirana', 'catalogue'] as const,
  catalogueList: (q: string) => ['admin', 'kirana', 'catalogue', q.trim().toLowerCase()] as const,
  fssai: ['admin', 'kirana', 'fssai'] as const,
  fssaiList: (status: FssaiCheck['status']) => ['admin', 'kirana', 'fssai', status] as const,
  openOrders: ['admin', 'kirana', 'orders', 'open'] as const,
  upiChecks: ['admin', 'kirana', 'upi-checks'] as const,
  failedRefunds: ['admin', 'kirana', 'refunds', 'failed'] as const,
  payouts: ['admin', 'kirana', 'payouts'] as const,
  payoutList: (status: PayoutStatus) => ['admin', 'kirana', 'payouts', status] as const,
  waiting: ['admin', 'kirana', 'waiting'] as const,
}

/** Lists the team works through: read again every minute while in front, so what someone else did shows. */
const KIRANA_REFRESH_MS = 60_000

export function useKiranaReviews() {
  return useQuery({ queryKey: kiranaKeys.reviews, queryFn: kiranaApi.reviews, staleTime: 10_000, refetchInterval: KIRANA_REFRESH_MS })
}

/** GS1 lookups at one status, 50 a page ("Show more" asks for the next with the page's cursor). */
export function useGs1(status: Gs1Status) {
  return useInfiniteQuery({
    queryKey: kiranaKeys.gs1(status),
    queryFn: ({ pageParam, signal }) => kiranaApi.gs1(status, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last: Gs1Page) => last.next ?? undefined,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  })
}

export function useScanStats(days: number) {
  return useQuery({
    queryKey: kiranaKeys.scanStats(days),
    queryFn: () => kiranaApi.scanStats(days),
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
  })
}

/** The shared catalogue by name (or a name's words or a barcode's start), 50 a page. */
export function useCatalogue(q: string) {
  return useInfiniteQuery({
    queryKey: kiranaKeys.catalogueList(q),
    queryFn: ({ pageParam, signal }) => kiranaApi.catalogue(q, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last: CataloguePage) => last.next ?? undefined,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  })
}

export function useFssaiChecks(status: FssaiCheck['status']) {
  return useQuery({ queryKey: kiranaKeys.fssaiList(status), queryFn: () => kiranaApi.fssai(status), staleTime: 10_000, refetchInterval: KIRANA_REFRESH_MS })
}

export function useOpenOrders() {
  return useQuery({ queryKey: kiranaKeys.openOrders, queryFn: kiranaApi.openOrders, staleTime: 10_000, refetchInterval: KIRANA_REFRESH_MS })
}

export function useUpiChecks() {
  return useQuery({ queryKey: kiranaKeys.upiChecks, queryFn: kiranaApi.upiChecks, staleTime: 10_000, refetchInterval: KIRANA_REFRESH_MS })
}

export function useFailedRefunds() {
  return useQuery({ queryKey: kiranaKeys.failedRefunds, queryFn: kiranaApi.failedRefunds, staleTime: 10_000, refetchInterval: KIRANA_REFRESH_MS })
}

export function usePayouts(status: PayoutStatus) {
  return useQuery({
    queryKey: kiranaKeys.payoutList(status),
    queryFn: () => kiranaApi.payouts(status),
    staleTime: 10_000,
    refetchInterval: KIRANA_REFRESH_MS,
    placeholderData: keepPreviousData,
  })
}

/** The badges: what waits on the kirana screens, read every minute (one small request; every write moves it too). */
export function useKiranaWaiting(enabled: boolean) {
  return useQuery({
    queryKey: kiranaKeys.waiting,
    queryFn: kiranaApi.waiting,
    enabled,
    staleTime: 10_000,
    refetchInterval: KIRANA_REFRESH_MS,
  })
}
