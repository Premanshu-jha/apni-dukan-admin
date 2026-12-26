// Service worker: shows the team's notifications the backend sends by Web Push (also with the website closed) and opens the
// right page on tap; a small "You're offline" page when the app is opened without a connection; and the written procedure
// for serious photos, which must open then too. Nothing else is cached: the team always works on live data.
// A new version of this file installs and then waits: the app shows "New version available — Reload", and only that
// button switches over (never in the middle of a decision).

// Change the name when offline.html, offline.css, procedure.html, procedure.css, the icon or the logo change, so a new
// version stores them again
const OFFLINE_CACHE = 'offline-v5'
const OFFLINE_PAGE = '/offline.html'
const PROCEDURE_PAGE = '/procedure.html'
const OFFLINE_FILES = [OFFLINE_PAGE, '/offline.css', PROCEDURE_PAGE, '/procedure.css', '/icon.svg', '/brand/logo-on-dark.svg']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(OFFLINE_CACHE).then((cache) => cache.addAll(OFFLINE_FILES.map((f) => new Request(f, { cache: 'reload' })))),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      caches.keys().then((names) => Promise.all(names.filter((n) => n !== OFFLINE_CACHE).map((n) => caches.delete(n)))),
      // Pages load while the worker starts up, not after it
      self.registration.navigationPreload ? self.registration.navigationPreload.enable() : null,
      self.clients.claim(),
    ]),
  )
})

// The app's "Reload" button: this waiting version takes over
self.addEventListener('message', (event) => {
  if (event.data && event.data.kind === 'skip-waiting') self.skipWaiting()
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  // Opening a page: the network as always; without a connection, the offline page
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          return (await event.preloadResponse) || (await fetch(request))
        } catch {
          // The procedure itself (the server answers it without ".html" too), else the offline page, which links to it
          const path = new URL(request.url).pathname
          const kept = path === PROCEDURE_PAGE || path === '/procedure' ? PROCEDURE_PAGE : OFFLINE_PAGE
          return (await caches.match(kept, { cacheName: OFFLINE_CACHE })) || Response.error()
        }
      })(),
    )
    return
  }
  // The offline page's and the procedure's own CSS, icon and logo; everything else (the app, the API) goes to the network untouched
  const url = new URL(request.url)
  if (url.origin === self.location.origin && OFFLINE_FILES.includes(url.pathname)) {
    event.respondWith(fetch(request).catch(() => caches.match(url.pathname, { cacheName: OFFLINE_CACHE })))
  }
})

// ---------- notifications ----------
// The backend's payload: {"type","title","body","url"}. It never holds what someone wrote, a phone number or an email.

// The pages a notification may open; anything else opens the start (src/sw.test.ts checks each is a page of the app)
const PAGES = [
  /^\/tickets$/,
  /^\/tickets\/callbacks$/,
  /^\/tickets\/[0-9A-Za-z-]{1,64}$/,
  /^\/shops$/,
  /^\/shops\/[0-9A-Za-z-]{1,64}$/,
  /^\/payments\/refunds$/,
  /^\/payments\/by-hand$/,
  /^\/salon-cards$/,
  /^\/salon-cards\/checks$/,
  /^\/salon-checks$/,
]

function pageOf(url) {
  return typeof url === 'string' && PAGES.some((p) => p.test(url)) ? url : null
}

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = (event.data && event.data.json()) || {}
  } catch {
    // Not ours to read: only that something came
  }
  const type = typeof data.type === 'string' ? data.type : null
  const page = pageOf(data.url)
  event.waitUntil(
    Promise.all([
      // Open pages read what changed at once
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => windows.forEach((w) => w.postMessage({ kind: 'push', type }))),
      self.registration.showNotification(data.title || 'Clozest Admin', {
        body: data.body || (data.title ? '' : 'Something needs you. Tap to open.'),
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        // One per ticket (or page) and kind: the newer one takes its place, and sounds again. Without a page (a security
        // alert) each stays
        ...(type && page ? { tag: `${type} ${page}`, renotify: true } : {}),
        data: { url: page || '/', type },
      }),
    ]),
  )
})

/** Asks an open page to go there itself, so nothing typed on it is lost; false when it doesn't answer. */
function askToOpen(client, path) {
  return new Promise((resolve) => {
    const channel = new MessageChannel()
    const timer = setTimeout(() => resolve(false), 1000)
    channel.port1.onmessage = () => {
      clearTimeout(timer)
      resolve(true)
    }
    client.postMessage({ kind: 'open', path }, [channel.port2])
  })
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const path = pageOf(event.notification.data && event.notification.data.url) || '/'
  const url = self.location.origin + path
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const open = windows.find((w) => w.focused) || windows.find((w) => w.visibilityState === 'visible') || windows[0]
      if (!open) return self.clients.openWindow(url)
      try {
        const front = await open.focus()
        if (await askToOpen(front, path)) return front
        return await front.navigate(url)
      } catch {
        return self.clients.openWindow(url)
      }
    })(),
  )
})
