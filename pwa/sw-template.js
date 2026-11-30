/* Lightkey Studio service worker — generated at build time from pwa/sw-template.js.
 * - precaches the app shell, the STEP converter (OpenCascade wasm) and icons, so the app works offline
 * - navigations are network-first (updates arrive as soon as you are online), with an offline fallback
 * - a few CDN assets (outdoor HDRI, Draco decoder) are cached the first time they are used
 */
const VERSION = '__VERSION__'
const PRECACHE = __PRECACHE__
const APP_CACHE = `lightkey-app-${VERSION}`
const RUNTIME_CACHE = 'lightkey-runtime'
const CDN_HOSTS = ['raw.githack.com', 'www.gstatic.com', 'cdn.jsdelivr.net']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(APP_CACHE)
      .then((cache) => cache.addAll(PRECACHE.map((p) => new URL(p, self.registration.scope).href)))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      // also drops caches left by the app's former name
      .then((keys) =>
        Promise.all(keys.filter((k) => (k.startsWith('lightkey-app-') && k !== APP_CACHE) || k.startsWith('lumiere-')).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone()
          caches.open(APP_CACHE).then((c) => c.put(req.url.split('?')[0], copy))
          return res
        })
        .catch(async () => (await caches.match(req, { ignoreSearch: true })) || caches.match(new URL('./app/', self.registration.scope).href)),
    )
    return
  }

  const sameOrigin = url.origin === self.location.origin
  if (!sameOrigin && !CDN_HOSTS.includes(url.hostname)) return

  event.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok && (res.type === 'basic' || res.type === 'cors')) {
            const copy = res.clone()
            caches.open(sameOrigin ? APP_CACHE : RUNTIME_CACHE).then((c) => c.put(req, copy))
          }
          return res
        }),
    ),
  )
})
