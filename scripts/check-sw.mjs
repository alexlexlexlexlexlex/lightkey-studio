// CI check: every file the service worker precaches exists in the build (a missing file used to
// make the offline install fail silently).
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const dist = 'dist'
const sw = readFileSync(join(dist, 'sw.js'), 'utf8')
const m = sw.match(/const PRECACHE = (\[[^\n]*\])/)
if (!m) throw new Error('PRECACHE list not found in dist/sw.js')
const list = JSON.parse(m[1])
const missing = list.filter((p) => {
  const path = p.endsWith('/') ? join(dist, p, 'index.html') : join(dist, p)
  return !existsSync(path)
})
if (missing.length) {
  console.error('Precached files missing from the build:', missing)
  process.exit(1)
}
console.log(`sw.js: ${list.length} precached files, all present`)
