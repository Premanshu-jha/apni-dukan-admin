import { endPush, keepPushOn, pushIsOn, turnOffPush, turnOnPush } from './push'
import { api } from './client'
import { ApiError } from './errors'

vi.mock('./client', () => ({ API_URL: 'http://api.test', api: vi.fn() }))

// The shape of a server's public key: 65 bytes, the first a 4
const KEY = btoa(String.fromCharCode(4, ...Array.from({ length: 64 }, (_, i) => i))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const called = vi.mocked(api)
let sub: ReturnType<typeof subscription> | null
let permission: NotificationPermission
let answer: NotificationPermission
let waiting: (EventTarget & { state: string; postMessage: (m: unknown) => void }) | null = null
const shown: Array<{ close: () => void; data: unknown }> = []

function subscription(key?: ArrayBuffer) {
  return {
    endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
    options: { applicationServerKey: key ?? null },
    toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'p', auth: 'a' } }),
    unsubscribe: vi.fn(async () => {
      sub = null
      return true
    }),
  }
}
const subscribe = vi.fn(async (o: { applicationServerKey: Uint8Array<ArrayBuffer> }) => (sub = subscription(o.applicationServerKey.buffer)))

beforeEach(() => {
  sub = null
  permission = 'default'
  answer = 'granted'
  shown.length = 0
  localStorage.clear()
  called.mockReset()
  called.mockImplementation(async (method: string) => (method === 'GET' ? { publicKey: KEY } : undefined) as never)
  subscribe.mockClear()
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-19T15:30:00Z') })
  waiting = null
  const reg = { update: async () => {}, installing: null, get waiting() { return waiting }, pushManager: { getSubscription: async () => sub, subscribe }, getNotifications: async () => shown }
  vi.stubGlobal('PushManager', class {})
  vi.stubGlobal('Notification', {
    get permission() {
      return permission
    },
    requestPermission: vi.fn(async () => (permission = answer)),
  })
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => reg, ready: Promise.resolve(reg), register: async () => reg } })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('turning on: the browser asks first, then subscribes with the server\'s key and the backend is told', async () => {
  expect(await turnOnPush('u1')).toBe('on')
  expect(subscribe.mock.calls[0][0]).toMatchObject({ userVisibleOnly: true })
  expect(subscribe.mock.calls[0][0].applicationServerKey).toHaveLength(65)
  expect(called).toHaveBeenLastCalledWith('POST', '/api/v1/admin/push-subscriptions', { body: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'p', auth: 'a' } } })
  expect(await pushIsOn()).toBe(true)
})

it('a newer service worker that waits for "Reload" takes over before subscribing: the old one shows no notifications', async () => {
  const steps: string[] = []
  const next = Object.assign(new EventTarget(), {
    state: 'installed',
    postMessage: (m: unknown) => {
      steps.push(JSON.stringify(m))
      next.state = 'activated'
      next.dispatchEvent(new Event('statechange'))
    },
  })
  waiting = next
  subscribe.mockImplementationOnce(async (o) => {
    steps.push(`subscribe while ${next.state}`)
    return (sub = subscription(o.applicationServerKey.buffer))
  })
  expect(await turnOnPush('u1')).toBe('on')
  expect(steps).toEqual(['{"kind":"skip-waiting"}', 'subscribe while activated'])
})

it('blocked, no answer, and a server without keys leave nothing on', async () => {
  answer = 'denied'
  expect(await turnOnPush('u1')).toBe('blocked')
  answer = 'default'
  expect(await turnOnPush('u1')).toBe('asked')
  expect(called).not.toHaveBeenCalled()
  answer = 'granted'
  called.mockResolvedValue({ publicKey: '' } as never)
  expect(await turnOnPush('u1')).toBe('not-set-up')
  expect(subscribe).not.toHaveBeenCalled()
})

it('refused by the backend: not left on in the browser', async () => {
  called.mockImplementation(async (method: string) => {
    if (method === 'POST') throw new ApiError(429, { code: 'TOO_MANY_REQUESTS', message: 'Too many tries.' })
    return { publicKey: KEY } as never
  })
  await expect(turnOnPush('u1')).rejects.toThrow('Too many tries.')
  expect(await pushIsOn()).toBe(false)
})

it('a subscription made with an old server key is made again', async () => {
  const old = (sub = subscription(new Uint8Array(65).buffer))
  expect(await turnOnPush('u1')).toBe('on')
  expect(old.unsubscribe).toHaveBeenCalled()
  expect(subscribe).toHaveBeenCalledOnce()
})

it('turning off tells the backend and stops the browser, also offline', async () => {
  await turnOnPush('u1')
  called.mockRejectedValue(ApiError.network())
  await turnOffPush()
  expect(called).toHaveBeenLastCalledWith('DELETE', '/api/v1/admin/push-subscriptions', { body: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc' } })
  expect(await pushIsOn()).toBe(false)
})

it('opening the page tells the backend again at most every 6 hours, or at once for another person', async () => {
  await turnOnPush('u1')
  called.mockClear()
  await keepPushOn('u1')
  expect(called).not.toHaveBeenCalled()
  vi.setSystemTime(new Date('2026-12-19T21:31:00Z'))
  await keepPushOn('u1')
  expect(called).toHaveBeenCalledTimes(1)
  await keepPushOn('u2')
  expect(called).toHaveBeenCalledTimes(2)
  called.mockRejectedValue(ApiError.network())
  await expect(keepPushOn('u1')).resolves.toBeUndefined()
})

it('signing out: told with the ended sign-in\'s token, stopped, and what is still shown goes', async () => {
  await turnOnPush('u1')
  const close = vi.fn()
  shown.push({ close, data: { url: '/tickets/t1' } })
  const fetched = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetched)
  await endPush('token-1')
  expect(fetched).toHaveBeenCalledOnce()
  const [url, init] = fetched.mock.calls[0]
  expect(url).toBe('http://api.test/api/v1/admin/push-subscriptions')
  expect(init).toMatchObject({ method: 'DELETE', headers: { Authorization: 'Bearer token-1' }, body: JSON.stringify({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc' }) })
  expect(await pushIsOn()).toBe(false)
  expect(close).toHaveBeenCalled()
})
