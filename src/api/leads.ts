import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { api } from './client'
import { ApiError } from './errors'
import type { Lead, LeadAreas, LeadAreaStatus, LeadChanges, LeadDistrict, LeadDue, LeadEvent, LeadFunnel, LeadIn, LeadScan, LeadSeen, LeadUsage, PlaceKind } from './types'

const L = '/api/v1/admin/leads'

/** The Leads page's calls (field agents and super admins), as the backend's AdminLeadsController names them. */
export const leadsApi = {
  /** Cities, districts, pincodes and post offices (cities=true: this website knows cities). */
  districts: (q: string, signal?: AbortSignal) => api<LeadDistrict[]>('GET', `${L}/districts?${new URLSearchParams({ q, cities: 'true' })}`, { signal }),
  /** What people call a place ("Yapral"), looked up on Mapbox: one map search; only when our own list has no match. */
  places: (q: string, signal?: AbortSignal) => api<LeadDistrict[]>('GET', `${L}/places?${new URLSearchParams({ q })}`, { signal }),
  areas: (kind: PlaceKind, district: string, state: string) =>
    api<LeadAreas>('GET', `${L}/areas?${new URLSearchParams({ kind, district, state })}`),
  /** Searches one area live on the map (paid Mapbox requests: only on a press, never prefetched). */
  scan: (pincode: string, signal?: AbortSignal) => api<LeadScan>('POST', `${L}/scan/${encodeURIComponent(pincode)}`, { signal }),
  /** Which searched areas changed since each one's time (our own data: no map search). */
  changes: (areas: { pincode: string; since: string }[], signal?: AbortSignal) => api<LeadChanges>('POST', `${L}/changes`, { body: { areas }, signal }),
  /** One searched area's leads and Clozest salons now, for the businesses shown there (no map search). */
  refresh: (pincode: string, shops: LeadSeen[], signal?: AbortSignal) =>
    api<LeadAreaStatus>('POST', `${L}/refresh/${encodeURIComponent(pincode)}`, { body: { shops }, signal }),
  save: (mapboxId: string, body: LeadIn) => api<Lead>('PUT', `${L}/${encodeURIComponent(mapboxId)}`, { body }),
  /**
   * The business asked us to forget its details (DPDP): version is the lead's (null if never saved), pincode only for
   * one never saved. 200 with the lead, now "don't contact"; 409 LEAD_CHANGED (details.lead), 409 LEAD_FORGOTTEN.
   */
  forget: (mapboxId: string, version: number | null, pincode: string | null) =>
    api<Lead>('POST', `${L}/${encodeURIComponent(mapboxId)}/forget`, { body: { version, pincode } }),
  /** A lead's history, newest first, 50 a page from page 0. */
  history: (mapboxId: string, page = 0) =>
    api<LeadEvent[]>('GET', `${L}/${encodeURIComponent(mapboxId)}/history${page ? `?page=${page}` : ''}`),
  /** Follow-ups due, soonest first, 200 a page: the next after the last one's followUpOn and mapboxId. */
  due: (everyone: boolean, after: LeadDue | null = null) => {
    const q = new URLSearchParams()
    if (everyone) q.set('everyone', 'true')
    if (after && after.followUpOn) {
      q.set('afterDate', after.followUpOn)
      q.set('afterId', after.mapboxId)
    }
    const s = q.toString()
    return api<LeadDue[]>('GET', `${L}/due${s ? `?${s}` : ''}`)
  },
  /** The leads given to you that were tried and haven't signed up (saved details: no map search), 300 a page. */
  mine: (everyone: boolean, after: LeadDue | null = null) => {
    const q = new URLSearchParams()
    if (everyone) q.set('everyone', 'true')
    if (after && after.updatedAt) {
      q.set('afterUpdatedAt', after.updatedAt)
      q.set('afterId', after.mapboxId)
    }
    const s = q.toString()
    return api<LeadDue[]>('GET', `${L}/mine${s ? `?${s}` : ''}`)
  },
  funnel: (kind: PlaceKind, district: string, state: string) =>
    api<LeadFunnel>('GET', `${L}/funnel?${new URLSearchParams({ kind, district, state })}`),
  usage: () => api<LeadUsage>('GET', `${L}/usage`),
}

export const leadKeys = {
  all: ['admin', 'leads'] as const,
  districts: (q: string) => ['admin', 'leads', 'districts', q] as const,
  places: (q: string) => ['admin', 'leads', 'places', q] as const,
  areas: (kind: PlaceKind, district: string, state: string) => ['admin', 'leads', 'areas', kind, district, state] as const,
  history: (id: string) => ['admin', 'leads', 'history', id] as const,
  due: (everyone: boolean) => ['admin', 'leads', 'due', everyone] as const,
  mine: (everyone: boolean) => ['admin', 'leads', 'mine', everyone] as const,
  funnel: (kind: PlaceKind, district: string, state: string) => ['admin', 'leads', 'funnel', kind, district, state] as const,
  usage: ['admin', 'leads', 'usage'] as const,
}

/** Districts for what was typed (from 2 characters), kept a while: the list never changes. */
export function useDistricts(q: string) {
  const typed = q.trim()
  return useQuery({
    queryKey: leadKeys.districts(typed.toLowerCase()),
    queryFn: ({ signal }) => leadsApi.districts(typed, signal),
    enabled: typed.length >= 2,
    staleTime: 60 * 60_000,
  })
}

/**
 * Mapbox's places for a name our list doesn't have ("Yapral"): only once that search came back empty, from 3 letters,
 * kept for the session (each look-up is a paid map search).
 */
export function usePlaces(q: string, enabled: boolean) {
  const typed = q.trim()
  return useQuery({
    queryKey: leadKeys.places(typed.toLowerCase()),
    queryFn: ({ signal }) => leadsApi.places(typed, signal),
    enabled: enabled && typed.length >= 3 && /\p{L}/u.test(typed),
    staleTime: Infinity,
    gcTime: 60 * 60_000,
    retry: false,
  })
}

export function useAreas(kind: PlaceKind, district: string, state: string) {
  return useQuery({ queryKey: leadKeys.areas(kind, district, state), queryFn: () => leadsApi.areas(kind, district, state), staleTime: 60_000 })
}

/** Changes per page of a lead's history (LeadService.HISTORY_PAGE). */
export const HISTORY_PAGE = 50

/** A lead's history, 50 a page, newest first: older changes with "Show older changes". */
export function useLeadHistory(mapboxId: string, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: leadKeys.history(mapboxId),
    queryFn: ({ pageParam }) => leadsApi.history(mapboxId, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last: LeadEvent[], all) => (last.length < HISTORY_PAGE ? undefined : all.length),
    enabled,
  })
}

/** Follow-ups due; refreshed every 5 minutes while in front (someone may add one for you). */
/** Follow-ups per page, and My leads per page (LeadService.DUE_PAGE, MINE_PAGE); a shorter page is the last. */
export const DUE_PAGE = 200
export const MINE_PAGE = 300

/** Follow-ups due, page by page: every one can be reached ("Show more"); the count says "200+" while more may come. */
export function useDue(everyone: boolean) {
  return useInfiniteQuery({
    queryKey: leadKeys.due(everyone),
    queryFn: ({ pageParam }) => leadsApi.due(everyone, pageParam),
    initialPageParam: null as LeadDue | null,
    getNextPageParam: (last: LeadDue[]) => (last.length < DUE_PAGE ? undefined : last[last.length - 1]),
    staleTime: 30_000,
    refetchInterval: 5 * 60_000,
  })
}

export function useMine(everyone: boolean, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: leadKeys.mine(everyone),
    queryFn: ({ pageParam }) => leadsApi.mine(everyone, pageParam),
    initialPageParam: null as LeadDue | null,
    getNextPageParam: (last: LeadDue[]) => (last.length < MINE_PAGE ? undefined : last[last.length - 1]),
    enabled,
    staleTime: 30_000,
  })
}

/** "Follow-ups: 12", or "200+" while a next page may hold more. */
export function dueCountText(n: number, more: boolean): string {
  return more ? `${n}+` : String(n)
}

export function useFunnel(kind: PlaceKind, district: string, state: string, enabled: boolean) {
  return useQuery({ queryKey: leadKeys.funnel(kind, district, state), queryFn: () => leadsApi.funnel(kind, district, state), enabled, staleTime: 60_000 })
}

export function useUsage() {
  return useQuery({ queryKey: leadKeys.usage, queryFn: leadsApi.usage, staleTime: 60_000 })
}

/** What to tell the person when a scan fails, by the backend's code; `stop`: no point scanning the other areas. */
export function scanProblem(e: unknown): { message: string; stop: boolean; retryAfter?: number } {
  if (e instanceof ApiError) {
    switch (e.code) {
      case 'MAPBOX_OFF':
        return { message: "Searching the map isn't set up yet. Ask a super admin to add the map key on the server.", stop: true }
      case 'MAPBOX_REFUSED':
        return { message: "The map service refused our key. Ask a super admin to check the map key on the server.", stop: true }
      case 'MAPBOX_UNAVAILABLE':
        return { message: "The map isn't answering right now. This area is tried again in a minute.", stop: false, retryAfter: e.retryAfterSeconds ?? 60 }
      case 'MAPBOX_CAP_REACHED':
        return { message: "This month's map searches are used up. They start again on the 1st, or a super admin can raise the monthly limit on the server.", stop: true }
      case 'TOO_MANY_REQUESTS': {
        const minutes = e.retryAfterSeconds ? Math.max(1, Math.ceil(e.retryAfterSeconds / 60)) : null
        return { message: `You have searched many areas this hour. ${minutes ? `Search again in ${minutes} minute${minutes === 1 ? '' : 's'}.` : 'Wait a while, then search again.'}`, stop: true }
      }
      case 'SCAN_BUSY':
        return { message: 'Many areas are being searched right now.', stop: false, retryAfter: e.retryAfterSeconds ?? 5 }
      case 'AREA_NOT_ON_MAP':
        return { message: "This pincode isn't on the map, so it can't be searched.", stop: false }
      case 'AREA_NOT_FOUND':
        return { message: "This pincode isn't in India Post's list.", stop: false }
    }
    if (e.status === 401) return { message: 'You were signed out. Sign in again to search.', stop: true }
    if (e.status === 404 || e.status === 403) return { message: "You can't search leads any more. Reload the page.", stop: true }
  }
  return { message: "Couldn't search this area (no connection?). Try it again.", stop: false }
}
