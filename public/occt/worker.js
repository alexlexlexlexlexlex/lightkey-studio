/* STEP / IGES -> triangulated meshes, off the main thread (occt-import-js, LGPL-2.1) */
importScripts('occt-import-js.js')

let occtPromise = null

onmessage = async (ev) => {
  try {
    occtPromise ??= occtimportjs({ locateFile: (path) => path })
    const occt = await occtPromise
    const { format, buffer, params } = ev.data
    const content = new Uint8Array(buffer)
    const result = format === 'iges' ? occt.ReadIgesFile(content, params) : occt.ReadStepFile(content, params)
    postMessage({ ok: true, result })
  } catch (err) {
    postMessage({ ok: false, error: String(err && err.message ? err.message : err) })
  }
}
