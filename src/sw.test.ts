import source from '../public/sw.js?raw'
import routes from './app/App.tsx?raw'

/**
 * public/sw.js, run against a stand-in for the browser's service worker globals: the offline page and the wait for
 * "Reload".
 */
const ORIGIN = 'https://app.test'

type Handler = (event: Record<string, unknown>) => void

function loadWorker() {
  const handlers: Record<string, Handler> = {}
  const stored = new Map<string, Response>()
  const self = {
    addEventListener: (type: string, fn: Handler) => (handlers[type] = fn),
    skipWaiting: vi.fn(),
    location: { origin: ORIGIN },
    registration: { navigationPreload: { enable: vi.fn(async () => {}) }, showNotification: vi.fn(async (_title: string, _options: Record<string, unknown>) => {}) },
    clients: {
      claim: vi.fn(async () => {}),
      matchAll: vi.fn(async (): Promise<unknown[]> => []),
      openWindow: vi.fn(async (_url: string) => null),
    },
  }
  const caches = {
    open: vi.fn(async (_name: string) => ({
      addAll: async (requests: Array<{ url: string }>) => {
        for (const r of requests) stored.set(new URL(r.url).pathname, new Response(`kept ${new URL(r.url).pathname}`))
      },
    })),
    keys: async () => ['offline-v1', 'offline-v2', 'offline-v3', 'offline-v4', 'offline-v5', 'offline-v6', 'offline-v7'],
    delete: vi.fn(async () => true),
    match: async (path: string) => stored.get(path)?.clone(),
  }
  class WorkerRequest {
    url: string
    constructor(url: string) {
      this.url = new URL(url, ORIGIN).href
    }
  }
  const network = vi.fn<(request: unknown) => Promise<Response>>()
  new Function('self', 'caches', 'fetch', 'Request', source)(self, caches, network, WorkerRequest)

  /** Fires an event; resolves with what it passed to waitUntil / respondWith. */
  async function fire(type: string, event: Record<string, unknown> = {}) {
    const waits: Array<Promise<unknown>> = []
    let response: Promise<Response> | undefined
    handlers[type]({ ...event, waitUntil: (p: Promise<unknown>) => waits.push(p), respondWith: (p: Promise<Response>) => (response = p) })
    await Promise.all(waits)
    return { response }
  }
  return { self, caches, network, fire }
}

describe('service worker', () => {
  it('installs without taking over; only the app\'s "Reload" makes it skip waiting', async () => {
    const { self, fire } = loadWorker()
    await fire('install')
    expect(self.skipWaiting).not.toHaveBeenCalled()
    await fire('message', { data: { kind: 'something else' } })
    expect(self.skipWaiting).not.toHaveBeenCalled()
    await fire('message', { data: { kind: 'skip-waiting' } })
    expect(self.skipWaiting).toHaveBeenCalledOnce()
  })

  it('installing stores the offline page, its CSS, the icon and the logo in the new offline-v7 store', async () => {
    const { caches, fire } = loadWorker()
    await fire('install')
    expect(caches.open).toHaveBeenCalledWith('offline-v7')
    for (const file of ['/offline.html', '/offline.css', '/procedure.html', '/procedure.css', '/icon.svg', '/brand/logo-on-dark.svg']) expect(await caches.match(file), file).toBeDefined()
  })

  it('on activating, drops older offline copies and takes control', async () => {
    const { self, caches, fire } = loadWorker()
    await fire('activate')
    expect(caches.delete).toHaveBeenCalledWith('offline-v1')
    expect(caches.delete).toHaveBeenCalledWith('offline-v2')
    expect(caches.delete).not.toHaveBeenCalledWith('offline-v7')
    expect(caches.delete).toHaveBeenCalledWith('offline-v6')
    expect(caches.delete).toHaveBeenCalledWith('offline-v3')
    expect(caches.delete).toHaveBeenCalledWith('offline-v5')
    expect(caches.delete).toHaveBeenCalledWith('offline-v4')
    expect(self.clients.claim).toHaveBeenCalled()
  })

  it('opening a page without a connection shows the offline page', async () => {
    const { network, fire } = loadWorker()
    await fire('install')
    network.mockRejectedValue(new TypeError('Failed to fetch'))
    const { response } = await fire('fetch', {
      request: { mode: 'navigate', url: `${ORIGIN}/shops` },
      preloadResponse: Promise.resolve(undefined),
    })
    expect(await (await response!).text()).toBe('kept /offline.html')
  })

  it('without a connection the written procedure opens from its copy, with or without ".html", and its CSS too', async () => {
    const { network, fire } = loadWorker()
    await fire('install')
    network.mockRejectedValue(new TypeError('Failed to fetch'))
    for (const path of ['/procedure.html', '/procedure']) {
      const { response } = await fire('fetch', { request: { mode: 'navigate', url: `${ORIGIN}${path}` }, preloadResponse: Promise.resolve(undefined) })
      expect(await (await response!).text(), path).toBe('kept /procedure.html')
    }
    const css = await fire('fetch', { request: { mode: 'no-cors', url: `${ORIGIN}/procedure.css` } })
    expect(await (await css.response!).text()).toBe('kept /procedure.css')
  })

  it('opening a page with a connection gets the page from the network (the preloaded answer first)', async () => {
    const { network, fire } = loadWorker()
    await fire('install')
    const preloaded = await fire('fetch', {
      request: { mode: 'navigate', url: `${ORIGIN}/` },
      preloadResponse: Promise.resolve(new Response('the app, preloaded')),
    })
    expect(await (await preloaded.response!).text()).toBe('the app, preloaded')
    network.mockResolvedValue(new Response('the app'))
    const fetched = await fire('fetch', { request: { mode: 'navigate', url: `${ORIGIN}/` }, preloadResponse: Promise.resolve(undefined) })
    expect(await (await fetched.response!).text()).toBe('the app')
  })

  it('leaves API calls and the app\'s own files to the network; the offline page\'s CSS comes from its copy offline', async () => {
    const { network, fire } = loadWorker()
    await fire('install')
    const api = await fire('fetch', { request: { mode: 'cors', url: 'https://api.example.com/api/v1/admin/me' } })
    expect(api.response).toBeUndefined()
    const asset = await fire('fetch', { request: { mode: 'no-cors', url: `${ORIGIN}/assets/index-abc.js` } })
    expect(asset.response).toBeUndefined()
    network.mockRejectedValue(new TypeError('Failed to fetch'))
    const css = await fire('fetch', { request: { mode: 'no-cors', url: `${ORIGIN}/offline.css` } })
    expect(await (await css.response!).text()).toBe('kept /offline.css')
  })
})

/** An open page: `answers` whether it takes "go there" itself (a page still loading doesn't). */
function openPage({ answers = true, focused = false } = {}) {
  const w = {
    focused,
    visibilityState: focused ? 'visible' : 'hidden',
    postMessage: vi.fn((said: { kind: string }, ports?: MessagePort[]) => {
      if (said.kind === 'open' && answers) ports![0].postMessage(true)
    }),
    navigate: vi.fn(async () => w),
    focus: vi.fn(async () => w),
  }
  return w
}

describe('notifications', () => {
  const push = (data: unknown) => ({ data: { json: () => (typeof data === 'string' ? JSON.parse(data) : data) } })
  const tap = (url: unknown) => ({ notification: { close: vi.fn(), data: { url } } })
  const ticket = { type: 'TEAM_TICKET', title: 'Asha wrote in ticket CLZ-1042', body: 'Tap to open it.', url: '/tickets/7d7d0d0e-1111-4222-8333-444455556666' }

  it('shows what the backend sent, one per ticket (the newer takes its place and sounds again), and tells open pages', async () => {
    const { self, fire } = loadWorker()
    const page = openPage()
    self.clients.matchAll.mockResolvedValue([page])
    await fire('push', push(ticket))
    const [title, options] = self.registration.showNotification.mock.calls[0]
    expect(title).toBe('Asha wrote in ticket CLZ-1042')
    expect(options).toMatchObject({ body: 'Tap to open it.', tag: `TEAM_TICKET ${ticket.url}`, renotify: true, data: { url: ticket.url, type: 'TEAM_TICKET' } })
    expect(page.postMessage).toHaveBeenCalledWith({ kind: 'push', type: 'TEAM_TICKET' })
  })

  it('a security alert has no page: each stays, and a tap opens the start', async () => {
    const { self, fire } = loadWorker()
    await fire('push', push({ type: 'TEAM_SECURITY', title: 'Security alert', body: 'A copied sign-in was used.', url: null }))
    const [, options] = self.registration.showNotification.mock.calls[0]
    expect(options).not.toHaveProperty('tag')
    expect(options.data).toEqual({ url: '/', type: 'TEAM_SECURITY' })
  })

  it('something unreadable still shows a notification (browsers ask for one), never its raw text', async () => {
    const { self, fire } = loadWorker()
    await fire('push', push('not json: call 98480 12345'))
    expect(self.registration.showNotification.mock.calls[0]).toEqual(['Clozest Admin', expect.objectContaining({ body: 'Something needs you. Tap to open.' })])
    await fire('push', { data: null })
    expect(self.registration.showNotification).toHaveBeenCalledTimes(2)
  })

  it('a tap with the website closed opens the page', async () => {
    const { self, fire } = loadWorker()
    for (const url of [ticket.url, '/tickets', '/tickets/callbacks', '/shops', '/shops/ab-1', '/payments/refunds', '/payments/by-hand', '/salon-cards', '/salon-cards/checks', '/salon-checks']) {
      await fire('notificationclick', tap(url))
      expect(self.clients.openWindow).toHaveBeenLastCalledWith(ORIGIN + url)
    }
  })

  it('never opens another website or a page that is not for a notification', async () => {
    const { self, fire } = loadWorker()
    for (const url of ['https://evil.example/tickets', '//evil.example', '/tickets/../team', '/tickets/a?next=//x', '/team', 'javascript:alert(1)', null, undefined, 5]) {
      await fire('notificationclick', tap(url))
      expect(self.clients.openWindow, String(url)).toHaveBeenLastCalledWith(`${ORIGIN}/`)
    }
  })

  it('a tap with the website open: the page in front goes there itself, without loading again', async () => {
    const { self, fire } = loadWorker()
    const behind = openPage()
    const front = openPage({ focused: true })
    self.clients.matchAll.mockResolvedValue([behind, front])
    await fire('notificationclick', tap(ticket.url))
    expect(front.focus).toHaveBeenCalled()
    expect(front.postMessage).toHaveBeenCalledWith({ kind: 'open', path: ticket.url }, expect.anything())
    expect(front.navigate).not.toHaveBeenCalled()
    expect(behind.focus).not.toHaveBeenCalled()
    expect(self.clients.openWindow).not.toHaveBeenCalled()
  })

  it('a page that does not answer is loaded there', async () => {
    const { self, fire } = loadWorker()
    const page = openPage({ answers: false })
    self.clients.matchAll.mockResolvedValue([page])
    await fire('notificationclick', tap('/tickets'))
    expect(page.navigate).toHaveBeenCalledWith(`${ORIGIN}/tickets`)
  })

  it('every page a notification opens is a page of the app', () => {
    for (const path of ['/tickets', '/tickets/callbacks', '/tickets/:id', '/shops', '/shops/:id', '/payments/refunds', '/payments/by-hand']) {
      expect(routes, path).toContain(`path="${path}"`)
    }
  })
})
