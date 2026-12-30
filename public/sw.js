/* Harder Everyday — minimal offline shell. Network-first so new builds always win;
   the cached copy is only used when the network is unavailable. Supabase
   (cross-origin) traffic is never cached. */
const CACHE = 'he-shell-v2'
/** A build's scripts and styles. They never change: the next build's have other names. */
const ASSETS = '/assets/'
/** A page that takes longer than this comes from the last visit instead. The new one is there the next time. */
const SLOW_MS = 3000

/** Keep the page with every file it needs, so it opens without a network even after a single visit, and drop the last build's. */
async function savePage(res) {
  const cache = await caches.open(CACHE)
  const html = await res.clone().text()
  if (html === (await (await cache.match('/'))?.text())) return
  const files = [...new Set(html.match(/\/assets\/[^"']+/g))]
  const kept = (await cache.keys()).filter((req) => new URL(req.url).pathname.startsWith(ASSETS))
  // The page goes in last: one without its files would be blank.
  await cache.addAll(files)
  await cache.put('/', res)
  await Promise.all(kept.filter((req) => !files.includes(new URL(req.url).pathname)).map((req) => cache.delete(req)))
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    Promise.all([
      fetch('/', { cache: 'no-cache' }).then(savePage),
      caches.open(CACHE).then((c) => c.addAll(['/manifest.json', '/favicon.svg'])),
    ]),
  )
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))),
  )
  self.clients.claim()
})

/** Hosts can answer with the page for a file that isn't there. */
const isHtml = (res) => !!res.headers.get('content-type')?.includes('text/html')

/** The page as it is online, or as it was on the last visit when that fails or takes too long. */
function answerPage(event) {
  const online = fetch(event.request)
  // It is still kept when it comes in too late for this time.
  event.waitUntil(
    online.then((res) => (res.status === 200 && isHtml(res) ? savePage(res.clone()) : undefined)).catch(() => undefined),
  )
  const kept = () => caches.match('/')
  return new Promise((resolve, reject) => {
    const timer = setTimeout(async () => {
      const page = await kept().catch(() => undefined)
      if (page) resolve(page)
    }, SLOW_MS)
    online.then(resolve, async (err) => {
      const page = await kept().catch(() => undefined)
      if (page) resolve(page)
      else reject(err)
    }).finally(() => clearTimeout(timer))
  })
}

self.addEventListener('fetch', (event) => {
  const req = event.request
  const { origin, pathname } = new URL(req.url)
  if (req.method !== 'GET' || origin !== self.location.origin) return
  if (req.mode === 'navigate') return event.respondWith(answerPage(event))
  const answer = async () => {
    const kept = pathname.startsWith(ASSETS) && (await caches.match(req))
    if (kept) return kept
    try {
      const res = await fetch(req)
      if (res.status === 200 && !isHtml(res)) {
        const copy = res.clone()
        event.waitUntil(caches.open(CACHE).then((c) => c.put(req, copy)))
      }
      return res
    } catch (err) {
      const hit = await caches.match(req)
      if (hit) return hit
      throw err
    }
  }
  event.respondWith(answer())
})

/* Phone notifications, sent by supabase/functions/send-push. */
self.addEventListener('push', (event) => {
  const { title, body, url, tag } = event.data ? event.data.json() : {}
  event.waitUntil(
    self.registration.showNotification(title || 'Harder Everyday', {
      body,
      // A newer one of the same kind takes the place of the last, and still makes a sound.
      tag: tag || 'he',
      renotify: true,
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png',
      data: { url: url || '/' },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL(event.notification.data?.url || '/', self.location.origin).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then(async (windows) => {
      const [open] = windows
      if (!open) return self.clients.openWindow(url)
      await open.focus().catch(() => undefined)
      // The address says which page, not which day: the app goes to today for this.
      open.postMessage({ opened: url })
      // A window this worker doesn't control yet can't be sent to another page.
      return open.navigate(url).catch(() => self.clients.openWindow(url))
    }),
  )
})
