// Runtime files copied from node_modules into public/ (not committed, see .gitignore):
// the STEP / IGES converter (OpenCascade, LGPL-2.1).
import { copyFileSync, mkdirSync } from 'node:fs'

const copy = (from, to, files) => {
  mkdirSync(to, { recursive: true })
  for (const f of files) copyFileSync(`${from}/${f}`, `${to}/${f}`)
}
copy('node_modules/occt-import-js/dist', 'public/occt', ['occt-import-js.js', 'occt-import-js.wasm', 'license.occt-import-js.txt', 'license.occt.txt'])
