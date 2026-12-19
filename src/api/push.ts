import { storage } from '../lib/storage'
import { API_URL, api } from './client'

/**
 * Notifications on this website (Web Push), per browser: what waits for someone on the team, also with the page closed
 * (backend api.md §9). The backend keeps a browser for the sign-in it was turned on in: signed out, nothing more goes to it.
 */
const SUBSCRIPTIONS = '/api/v1/admin/push-subscriptions'
/** When this browser was last told to the backend, and for whom: "<user id> <ms>". */
const TOLD = 'ada.push.told'
/** Told again on opening the page, at most this often (the backend takes 10 an hour from one person). */
const TELL_AGAIN_MS = 6 * 3600_000

export function pushSupported(): boolean {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

export function isIphone(): boolean {
  // An iPad says it is a Mac; only an iPad has a touch screen
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
}

/** Added to the Home Screen (or installed) and opened from there. */
export function isInstalled(): boolean {
  return window.matchMedia?.('(display-mode: standalone)').matches === true || (navigator as Navigator & { standalone?: boolean }).standalone === true
}

/** The key for subscribing; empty while the server isn't set up for it. */
export const pushKey = () => api<{ publicKey: string }>('GET', '/api/v1/admin/push-key')

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const raw = atob((base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'))
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

function sameKey(sub: PushSubscription, key: Uint8Array): boolean {
  const had = sub.options?.applicationServerKey
  if (!had) return true
  const bytes = new Uint8Array(had)
  return bytes.length === key.length && bytes.every((b, i) => b === key[i])
}

async function currentSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null
  const reg = await navigator.serviceWorker.getRegistration()
  return (await reg?.pushManager.getSubscription()) ?? null
}

async function tell(sub: PushSubscription, userId: string) {
  await api<void>('POST', SUBSCRIPTIONS, { body: sub.toJSON() })
  storage.set(TOLD, `${userId} ${Date.now()}`)
}

export async function pushIsOn(): Promise<boolean> {
  return pushSupported() && Notification.permission === 'granted' && (await currentSubscription()) !== null
}

/** This browser was told to the backend and not turned off since (known at once, without asking the browser). */
export function pushWasOn(): boolean {
  return storage.get(TOLD) !== null
}

function reached(worker: ServiceWorker, state: ServiceWorkerState): Promise<void> {
  if (worker.state === state || worker.state === 'activated' || worker.state === 'redundant') return Promise.resolve()
  return new Promise((done) => {
    const look = () => {
      if (worker.state === state || worker.state === 'activated' || worker.state === 'redundant') done()
    }
    worker.addEventListener('statechange', look)
    setTimeout(done, 5000)
  })
}

/**
 * A browser that had this website before keeps its old service worker until "Reload" is tapped, and one from before
 * notifications can't show them: the newest takes over now. It only serves the offline page, so nothing on screen changes.
 */
async function newestWorker(reg: ServiceWorkerRegistration): Promise<void> {
  await reg.update().catch(() => {})
  const next = reg.installing ?? reg.waiting
  if (!next) return
  await reached(next, 'installed')
  next.postMessage({ kind: 'skip-waiting' })
  await reached(next, 'activated')
}

export type TurnedOn = 'on' | 'blocked' | 'asked' | 'not-set-up'

/**
 * Asks the browser (it asks the person once), subscribes and tells the backend. `asked`: they closed the browser's
 * question without an answer. Throws when the network or the backend refused: nothing is left on.
 */
export async function turnOnPush(userId: string): Promise<TurnedOn> {
  // First, straight from the tap: browsers only ask then
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'asked'
  const { publicKey } = await pushKey()
  if (!publicKey) return 'not-set-up'
  const key = keyBytes(publicKey)
  const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register('/sw.js'))
  await navigator.serviceWorker.ready
  await newestWorker(reg)
  let sub = await reg.pushManager.getSubscription()
  // Made with a key the server no longer has: nothing would arrive
  if (sub && !sameKey(sub, key)) {
    await sub.unsubscribe()
    sub = null
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
  try {
    await tell(sub, userId)
  } catch (e) {
    await sub.unsubscribe().catch(() => false)
    throw e
  }
  return 'on'
}

/** Off in this browser. The browser's own side goes even when the backend can't be reached (its next message finds nobody). */
export async function turnOffPush(): Promise<void> {
  const sub = await currentSubscription().catch(() => null)
  storage.remove(TOLD)
  if (!sub) return
  await api<void>('DELETE', SUBSCRIPTIONS, { body: { endpoint: sub.endpoint } }).catch(() => {})
  await sub.unsubscribe().catch(() => false)
}

/**
 * The page was opened with notifications on: the backend is told again now and then (it may have dropped this browser, or
 * it was someone else's). Never throws.
 */
export async function keepPushOn(userId: string): Promise<void> {
  try {
    if (!(await pushIsOn())) return
    const [who, when] = (storage.get(TOLD) ?? '').split(' ')
    if (who === userId && Date.now() - Number(when) < TELL_AGAIN_MS) return
    await tell((await currentSubscription())!, userId)
  } catch {
    /* tried again the next time the page is opened */
  }
}

/**
 * Signing out, or the sign-in ended: this browser stops, and what is still shown goes, so the next person reads none of
 * it. `accessToken`: of the sign-in just ended, to tell the backend with (it also stops by itself once signed out).
 */
export async function endPush(accessToken: string | null): Promise<void> {
  storage.remove(TOLD)
  try {
    const sub = await currentSubscription()
    if (sub) {
      const told = accessToken
        ? fetch(API_URL + SUBSCRIPTIONS, {
            method: 'DELETE',
            keepalive: true,
            headers: { 'Content-Type': 'application/json', 'X-Clozest-Client': 'admin-web', Authorization: `Bearer ${accessToken}` },
            body: JSON.stringify({ endpoint: sub.endpoint }),
            signal: AbortSignal.timeout(2000),
          }).catch(() => {})
        : null
      await sub.unsubscribe()
      await told
    }
    for (const n of await shownNotifications()) n.close()
  } catch {
    /* the backend sends nothing more to a sign-in that ended */
  }
}

async function shownNotifications(): Promise<Notification[]> {
  if (!('serviceWorker' in navigator)) return []
  const reg = await navigator.serviceWorker.getRegistration()
  return (await reg?.getNotifications?.()) ?? []
}

/** The ticket is open: its notifications go from the phone. Never throws. */
export async function clearTicketNotifications(ticketId: string): Promise<void> {
  if (document.visibilityState !== 'visible') return
  try {
    for (const n of await shownNotifications()) {
      if ((n.data as { url?: unknown } | null)?.url === `/tickets/${ticketId}`) n.close()
    }
  } catch {
    /* they stay until tapped */
  }
}
