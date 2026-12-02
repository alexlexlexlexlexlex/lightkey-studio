/// <reference lib="webworker" />
/**
 * UV unwrapping with xatlas (WebAssembly), off the main thread. Runs in a worker because the xatlas
 * bindings build functions at run time, which the app page's security policy does not allow.
 */
import XAtlas from 'xatlas-web'
import wasmUrl from 'xatlas-web/dist/xatlas-web.wasm?url'

interface XAtlasModule {
  ready: Promise<unknown>
  HEAPU16: Uint16Array
  HEAPU32: Uint32Array
  HEAPF32: Float32Array
  createAtlas: () => void
  createMesh: (vertexCount: number, indexCount: number, normals: boolean, uvs: boolean) => { meshId: number; indexOffset: number; positionOffset: number; normalOffset: number; uvOffset: number }
  addMesh: () => number
  generateAtlas: () => void
  getMeshData: (id: number) => { newVertexCount: number; newIndexCount: number; indexOffset: number; uvOffset: number; originalIndexOffset: number }
  destroyAtlas: () => void
}

let mod: XAtlasModule | null = null
async function xatlas() {
  if (!mod) {
    const m = (XAtlas as unknown as (o: object) => XAtlasModule)({ locateFile: (p: string) => (p.endsWith('.wasm') ? wasmUrl : p) })
    await m.ready
    mod = m
  }
  return mod
}

self.onmessage = async (e: MessageEvent<{ id: number; pos: Float32Array; normal: Float32Array; index: Uint16Array }>) => {
  const { id, pos, normal, index } = e.data
  try {
    const x = await xatlas()
    x.createAtlas()
    const vCount = pos.length / 3
    const info = x.createMesh(vCount, index.length, true, true)
    x.HEAPU16.set(index, info.indexOffset / 2)
    x.HEAPF32.set(pos, info.positionOffset / 4)
    x.HEAPF32.set(normal, info.normalOffset / 4)
    x.HEAPF32.set(new Float32Array(vCount * 2), info.uvOffset / 4)
    const status = x.addMesh()
    if (status !== 0) throw new Error(`xatlas addMesh ${status}`)
    x.generateAtlas()
    const d = x.getMeshData(info.meshId)
    const uv = new Float32Array(x.HEAPF32.buffer, d.uvOffset, d.newVertexCount * 2).slice()
    const idx = new Uint32Array(x.HEAPU32.buffer, d.indexOffset, d.newIndexCount).slice()
    const xref = new Uint32Array(x.HEAPU32.buffer, d.originalIndexOffset, d.newVertexCount).slice()
    x.destroyAtlas()
    // atlas coordinates → 0..1
    let mu = 0
    let mv = 0
    for (let i = 0; i < uv.length; i += 2) {
      mu = Math.max(mu, uv[i])
      mv = Math.max(mv, uv[i + 1])
    }
    const s = Math.max(mu, mv) || 1
    for (let i = 0; i < uv.length; i++) uv[i] /= s
    ;(self as unknown as Worker).postMessage({ id, uv, index: idx, xref }, [uv.buffer, idx.buffer, xref.buffer])
  } catch (err) {
    ;(self as unknown as Worker).postMessage({ id, error: err instanceof Error ? err.message : String(err) })
  }
}
