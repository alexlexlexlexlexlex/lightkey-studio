/* Lightkey Studio service worker — generated at build time from pwa/sw-template.js.
 * - precaches the app shell, the STEP converter (OpenCascade wasm) and icons, so the app works offline
 * - navigations are network-first (updates arrive as soon as you are online), with an offline fallback
 * - other same-origin files (outdoor HDRI, AI denoiser weights, landing images) are cached the first
 *   time they are used; the app loads nothing from other sites
 */
const VERSION = '__VERSION__'
const PRECACHE = __PRECACHE__
const APP_CACHE = `lightkey-app-${VERSION}`

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(APP_CACHE)
      // file by file: one unreachable file must not prevent the whole offline install
      .then((cache) =>
        Promise.all(
          PRECACHE.map((p) =>
            cache.add(new URL(p, self.registration.scope).href).catch((err) => console.warn('[sw] not cached', p, err)),
          ),
        ),
      )
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      // also drops caches left by the app's former name
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => (k.startsWith('lightkey-app-') && k !== APP_CACHE) || k.startsWith('lumiere-') || k === 'lightkey-runtime')
            .map((k) => caches.delete(k)),
        ),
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
      // always ask the server (a quick "not modified" when nothing changed): pages are never stale
      fetch(req, { cache: 'no-cache' })
        .then((res) => {
          const copy = res.clone()
          caches.open(APP_CACHE).then((c) => c.put(req.url.split('?')[0], copy))
          return res
        })
        .catch(async () => (await caches.match(req, { ignoreSearch: true })) || caches.match(new URL('./app/', self.registration.scope).href)),
    )
    return
  }

  if (url.origin !== self.location.origin) return

  event.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone()
            caches.open(APP_CACHE).then((c) => c.put(req, copy))
          }
          return res
        }),
    ),
  )
})
