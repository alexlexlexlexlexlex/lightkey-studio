import * as THREE from 'three'
import { mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { isHelper } from './nodes'

/**
 * Mesh tools: operations on the imported geometry. They are recorded in the project
 * (`meshOps`, node indices of the imported hierarchy) and replayed in order every time the model is
 * loaded from its source files, so they survive the auto-save, .lightkey files and undo.
 */

export type MeshOp =
  | { kind: 'smooth'; nodes: number[]; angle: number }
  | { kind: 'flip'; nodes: number[] }
  | { kind: 'simplify'; nodes: number[]; ratio: number }
  | { kind: 'close'; nodes: number[] }
  | { kind: 'split'; node: number }
  | { kind: 'unwrap'; nodes: number[] }

export interface OpResult {
  /** meshes created by the operation (split) */
  created: THREE.Mesh[]
  /** meshes changed */
  changed: number
  /** meshes skipped, with the reason */
  skipped: string[]
}

/** The imported hierarchy in stable order (same indices as `stableNodes`, without copies). */
export function importedNodes(content: THREE.Object3D) {
  const out: THREE.Object3D[] = []
  const walk = (o: THREE.Object3D) => {
    if (isHelper(o) || o.userData.dupId) return
    out.push(o)
    o.children.forEach(walk)
  }
  walk(content)
  return out
}

function meshesOf(content: THREE.Object3D, nodes: number[]) {
  const list = importedNodes(content)
  const set = new Set<THREE.Mesh>()
  for (const i of nodes) {
    const n = list[i]
    n?.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && !isHelper(o) && !o.userData.dupId) set.add(o as THREE.Mesh)
    })
  }
  return [...set]
}

/** Replaces a mesh's geometry (the old one may be shared with copies: never modified in place). */
function setGeometry(mesh: THREE.Mesh, g: THREE.BufferGeometry) {
  g.computeBoundingBox()
  g.computeBoundingSphere()
  mesh.geometry = g
}

const triCount = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.attributes.position.count) / 3

/** Indexed copy with only position + normal (+ uv), vertices welded. */
function welded(g: THREE.BufferGeometry) {
  const c = new THREE.BufferGeometry()
  c.setAttribute('position', g.attributes.position.clone())
  if (g.index) c.setIndex(g.index.clone())
  for (const gr of g.groups) c.addGroup(gr.start, gr.count, gr.materialIndex)
  return mergeVertices(c, 1e-6)
}

/* ---------------- smoothing / flipping ---------------- */

function smooth(mesh: THREE.Mesh, angleDeg: number) {
  const g = toCreasedNormals(mesh.geometry.clone(), THREE.MathUtils.degToRad(angleDeg))
  setGeometry(mesh, g)
}

function flip(mesh: THREE.Mesh) {
  const g = mesh.geometry.clone()
  if (g.index) {
    const a = g.index.array as Uint32Array
    for (let i = 0; i < a.length; i += 3) [a[i + 1], a[i + 2]] = [a[i + 2], a[i + 1]]
    g.index.needsUpdate = true
  } else {
    // swap the 2nd and 3rd vertex of every triangle (all attributes)
    for (const attr of Object.values(g.attributes) as THREE.BufferAttribute[]) {
      const s = attr.itemSize
      const arr = attr.array as Float32Array
      for (let t = 0; t < attr.count; t += 3)
        for (let k = 0; k < s; k++) {
          const i1 = (t + 1) * s + k
          const i2 = (t + 2) * s + k
          ;[arr[i1], arr[i2]] = [arr[i2], arr[i1]]
        }
      attr.needsUpdate = true
    }
  }
  const n = g.attributes.normal as THREE.BufferAttribute | undefined
  if (n) {
    const arr = n.array as Float32Array
    for (let i = 0; i < arr.length; i++) arr[i] = -arr[i]
    n.needsUpdate = true
  }
  setGeometry(mesh, g)
}

/* ---------------- simplification (meshoptimizer, WebAssembly) ---------------- */

async function simplify(mesh: THREE.Mesh, ratio: number) {
  const { MeshoptSimplifier } = await import('three/examples/jsm/libs/meshopt_simplifier.module.js')
  await MeshoptSimplifier.ready
  const src = welded(mesh.geometry)
  const pos = src.attributes.position.array as Float32Array
  const groups = src.groups.length ? src.groups : [{ start: 0, count: src.index!.count, materialIndex: 0 }]
  const out: number[] = []
  const newGroups: { start: number; count: number; materialIndex: number }[] = []
  for (const gr of groups) {
    const idx = new Uint32Array((src.index!.array as ArrayLike<number> & { subarray: (a: number, b: number) => ArrayLike<number> }).subarray(gr.start, gr.start + gr.count) as ArrayLike<number>)
    const target = Math.max(3, Math.floor((idx.length * ratio) / 3) * 3)
    const [res] = MeshoptSimplifier.simplify(idx, pos, 3, target, 0.02, ['LockBorder'])
    newGroups.push({ start: out.length, count: res.length, materialIndex: gr.materialIndex ?? 0 })
    for (let i = 0; i < res.length; i++) out.push(res[i])
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', src.attributes.position)
  g.setIndex(out)
  if (mesh.geometry.groups.length) for (const gr of newGroups) g.addGroup(gr.start, gr.count, gr.materialIndex)
  setGeometry(mesh, toCreasedNormals(g, THREE.MathUtils.degToRad(35)))
}

/* ---------------- closing holes ---------------- */

/** Fills open boundaries (holes) with triangles, each loop triangulated on its best-fit plane. */
function closeHoles(mesh: THREE.Mesh) {
  const g = welded(mesh.geometry)
  const idx = Array.from(g.index!.array as ArrayLike<number>)
  const pos = g.attributes.position as THREE.BufferAttribute
  // boundary edges = edges used by one triangle only (directed a→b)
  const count = new Map<string, number>()
  const key = (a: number, b: number) => (a < b ? `${a}_${b}` : `${b}_${a}`)
  for (let t = 0; t < idx.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const kk = key(idx[t + k], idx[t + ((k + 1) % 3)])
      count.set(kk, (count.get(kk) ?? 0) + 1)
    }
  const next = new Map<number, number>()
  for (let t = 0; t < idx.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const a = idx[t + k]
      const b = idx[t + ((k + 1) % 3)]
      // the fill must run the other way round: b → a
      if (count.get(key(a, b)) === 1) next.set(b, a)
    }
  const added: number[] = []
  let loops = 0
  const seen = new Set<number>()
  for (const start of next.keys()) {
    if (seen.has(start)) continue
    const loop: number[] = []
    let v = start
    while (!seen.has(v) && next.has(v) && loop.length < 100000) {
      seen.add(v)
      loop.push(v)
      v = next.get(v)!
    }
    if (v !== start || loop.length < 3) continue
    // best-fit plane (Newell normal), 2D projection, ear clipping
    const P = loop.map((i) => new THREE.Vector3().fromBufferAttribute(pos, i))
    const n = new THREE.Vector3()
    for (let i = 0; i < P.length; i++) {
      const a = P[i]
      const b = P[(i + 1) % P.length]
      n.x += (a.y - b.y) * (a.z + b.z)
      n.y += (a.z - b.z) * (a.x + b.x)
      n.z += (a.x - b.x) * (a.y + b.y)
    }
    if (n.lengthSq() < 1e-20) continue
    n.normalize()
    const u = new THREE.Vector3().crossVectors(Math.abs(n.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0), n).normalize()
    const w = new THREE.Vector3().crossVectors(n, u)
    const pts = P.map((p) => new THREE.Vector2(p.dot(u), p.dot(w)))
    const faces = THREE.ShapeUtils.triangulateShape(pts, [])
    const ccw = !THREE.ShapeUtils.isClockWise(pts)
    for (const f of faces) {
      const [a, b, c] = f.map((i) => loop[i])
      if (ccw) added.push(a, b, c)
      else added.push(a, c, b)
    }
    loops++
  }
  if (!loops) return 0
  const all = idx.concat(added)
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', pos)
  out.setIndex(all)
  const groups = g.groups
  if (groups.length) {
    for (const gr of groups) out.addGroup(gr.start, gr.count, gr.materialIndex)
    out.addGroup(idx.length, added.length, groups[groups.length - 1].materialIndex ?? 0)
  }
  setGeometry(mesh, toCreasedNormals(out, THREE.MathUtils.degToRad(35)))
  return loops
}

/* ---------------- split into separate parts ---------------- */

/** Connected components of the triangles (welded vertices). */
function components(g: THREE.BufferGeometry) {
  const idx = g.index!.array as ArrayLike<number>
  const parent = new Int32Array(g.attributes.position.count).map((_, i) => i)
  const find = (x: number): number => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]]
    return x
  }
  for (let t = 0; t < idx.length; t += 3) {
    const a = find(idx[t])
    parent[find(idx[t + 1])] = a
    parent[find(idx[t + 2])] = a
  }
  const byRoot = new Map<number, number[]>()
  for (let t = 0; t < idx.length; t += 3) {
    const r = find(idx[t])
    let l = byRoot.get(r)
    if (!l) byRoot.set(r, (l = []))
    l.push(t)
  }
  return [...byRoot.values()]
}

function split(mesh: THREE.Mesh): THREE.Mesh[] {
  const src = mesh.geometry
  const g = welded(src)
  const comps = components(g)
  if (comps.length < 2) return []
  const idx = g.index!.array as ArrayLike<number>
  const triMat = (t: number) => {
    for (const gr of g.groups) if (t >= gr.start && t < gr.start + gr.count) return gr.materialIndex ?? 0
    return 0
  }
  // biggest piece first: it stays the original part
  comps.sort((a, b) => b.length - a.length)
  const pieces = comps.map((tris) => {
    const out = new THREE.BufferGeometry()
    const remap = new Map<number, number>()
    const positions: number[] = []
    const index: number[] = []
    // keep per-material groups
    const byMat = new Map<number, number[]>()
    for (const t of tris) {
      const m = triMat(t)
      let l = byMat.get(m)
      if (!l) byMat.set(m, (l = []))
      l.push(t)
    }
    for (const [m, list] of byMat) {
      const start = index.length
      for (const t of list)
        for (let k = 0; k < 3; k++) {
          const v = idx[t + k]
          let j = remap.get(v)
          if (j === undefined) {
            j = positions.length / 3
            remap.set(v, j)
            positions.push(g.attributes.position.getX(v), g.attributes.position.getY(v), g.attributes.position.getZ(v))
          }
          index.push(j)
        }
      if (g.groups.length) out.addGroup(start, index.length - start, m)
    }
    out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    out.setIndex(index)
    return toCreasedNormals(out, THREE.MathUtils.degToRad(35))
  })
  setGeometry(mesh, pieces[0])
  const parent = mesh.parent!
  const at = parent.children.indexOf(mesh)
  const created: THREE.Mesh[] = []
  pieces.slice(1).forEach((geo, k) => {
    geo.computeBoundingBox()
    geo.computeBoundingSphere()
    const m = new THREE.Mesh(geo, Array.isArray(mesh.material) ? mesh.material.map((x) => x.clone()) : mesh.material.clone())
    m.name = `${mesh.name || 'Part'} ${k + 2}`
    m.position.copy(mesh.position)
    m.quaternion.copy(mesh.quaternion)
    m.scale.copy(mesh.scale)
    m.castShadow = m.receiveShadow = true
    // right after the original part: the hierarchy order (node indices) stays predictable
    m.parent = parent
    parent.children.splice(at + 1 + k, 0, m)
    m.dispatchEvent({ type: 'added' })
    created.push(m)
  })
  return created
}

/* ---------------- UV unwrap (xatlas, in a worker) ---------------- */

let unwrapWorker: Worker | null = null
let unwrapSeq = 0
function unwrapCall(data: { pos: Float32Array; normal: Float32Array; index: Uint16Array }) {
  unwrapWorker ??= new Worker(new URL('./unwrap.worker.ts', import.meta.url), { type: 'module' })
  const id = ++unwrapSeq
  const w = unwrapWorker
  return new Promise<{ uv: Float32Array; index: Uint32Array; xref: Uint32Array }>((resolve, reject) => {
    const onMsg = (e: MessageEvent) => {
      if (e.data?.id !== id) return
      w.removeEventListener('message', onMsg)
      if (e.data.error) reject(new Error(e.data.error))
      else resolve(e.data)
    }
    w.addEventListener('message', onMsg)
    w.postMessage({ id, ...data }, [data.pos.buffer, data.normal.buffer, data.index.buffer])
  })
}

async function unwrap(mesh: THREE.Mesh) {
  const g = welded(mesh.geometry)
  g.computeVertexNormals()
  const n = g.attributes.position.count
  if (n >= 65535) throw new Error('dense')
  const r = await unwrapCall({
    pos: new Float32Array(g.attributes.position.array as Float32Array),
    normal: new Float32Array(g.attributes.normal.array as Float32Array),
    index: new Uint16Array(g.index!.array as ArrayLike<number>),
  })
  // vertices are duplicated along the seams: xref = original vertex of each new vertex
  const out = new THREE.BufferGeometry()
  const P = new Float32Array(r.xref.length * 3)
  const p = g.attributes.position.array as Float32Array
  for (let i = 0; i < r.xref.length; i++) P.set(p.subarray(r.xref[i] * 3, r.xref[i] * 3 + 3), i * 3)
  out.setAttribute('position', new THREE.BufferAttribute(P, 3))
  out.setAttribute('uv', new THREE.BufferAttribute(r.uv, 2))
  out.setIndex(new THREE.BufferAttribute(r.index, 1))
  for (const gr of g.groups) out.addGroup(gr.start, gr.count, gr.materialIndex)
  out.computeVertexNormals()
  const creased = toCreasedNormals(out, THREE.MathUtils.degToRad(35))
  setGeometry(mesh, creased)
}

/** Number of separate pieces of a mesh (what "split" would create). */
export function countPieces(mesh: THREE.Mesh) {
  return components(welded(mesh.geometry)).length
}

/* ---------------- run ---------------- */

/** Applies one operation to the imported hierarchy `content`. */
export async function runOp(content: THREE.Object3D, op: MeshOp): Promise<OpResult> {
  const res: OpResult = { created: [], changed: 0, skipped: [] }
  if (op.kind === 'split') {
    const node = importedNodes(content)[op.node] as THREE.Mesh | undefined
    if (!node?.isMesh) return res
    res.created = split(node)
    res.changed = res.created.length ? 1 : 0
    return res
  }
  for (const mesh of meshesOf(content, op.nodes)) {
    try {
      if (op.kind === 'smooth') smooth(mesh, op.angle)
      else if (op.kind === 'flip') flip(mesh)
      else if (op.kind === 'simplify') {
        if (triCount(mesh.geometry) < 64) continue
        await simplify(mesh, op.ratio)
      } else if (op.kind === 'close') {
        if (!closeHoles(mesh)) continue
      } else if (op.kind === 'unwrap') await unwrap(mesh)
      res.changed++
    } catch (err) {
      res.skipped.push(`${mesh.name || '?'}${err instanceof Error && err.message === 'dense' ? ' (>65 000)' : ''}`)
    }
  }
  return res
}

/** Replays recorded operations on a freshly loaded model (before it is prepared). */
export async function replayOps(content: THREE.Object3D, ops: MeshOp[]) {
  for (const op of ops) await runOp(content, op)
}
