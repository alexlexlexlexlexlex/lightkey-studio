import * as THREE from 'three'
import type { ExplodeSettings } from '../store'
import type { Part } from './model'

/**
 * Exploded view engine. A "unit" is what moves as one block: every mesh (level 0)
 * or the node at hierarchy depth N (a sub-assembly) when the model has one.
 *
 * Offsets are computed in world space from the rest pose, then converted to each unit's
 * parent space, so nested / rotated / scaled CAD hierarchies explode correctly.
 */

interface Unit {
  obj: THREE.Object3D
  rest: THREE.Vector3 // local position at rest
  center: THREE.Vector3 // world-space bbox centre at rest
  toLocal: THREE.Matrix3 // world direction -> parent local direction
}

let units: Unit[] = []
let content: THREE.Object3D | null = null
const restBox = new THREE.Box3()
const restCenter = new THREE.Vector3()

export interface ExplodeUnitData {
  offset: [number, number, number] // manual extra offset (world units, at amount = 1)
  fixed: boolean
}

export function unitData(obj: THREE.Object3D): ExplodeUnitData {
  return (obj.userData.explode ??= { offset: [0, 0, 0], fixed: false })
}

import { contentOf } from './nodes'
export { contentOf }

function depthBelow(obj: THREE.Object3D, top: THREE.Object3D) {
  let d = 0
  let o: THREE.Object3D | null = obj
  while (o && o !== top) {
    d++
    o = o.parent
  }
  return d
}

function unitFor(mesh: THREE.Object3D, top: THREE.Object3D, level: number) {
  if (level <= 0) return mesh
  const chain: THREE.Object3D[] = []
  let o: THREE.Object3D | null = mesh
  while (o && o !== top) {
    chain.unshift(o)
    o = o.parent
  }
  return chain[Math.min(level, chain.length) - 1] ?? mesh
}

/** For the "level" dropdown: how many blocks each hierarchy depth yields. */
export function levelOptions(root: THREE.Object3D, parts: Part[]) {
  const top = contentOf(root)
  const maxDepth = Math.max(0, ...parts.map((p) => depthBelow(p.mesh, top)))
  const out: { level: number; count: number }[] = [{ level: 0, count: parts.length }]
  let prev = -1
  for (let l = 1; l < Math.min(maxDepth, 8); l++) {
    const n = new Set(parts.map((p) => unitFor(p.mesh, top, l))).size
    if (n > 1 && n !== prev && n !== parts.length) out.push({ level: l, count: n })
    prev = n
  }
  return out
}

export function unitOfPart(mesh: THREE.Object3D, level: number) {
  return content ? unitFor(mesh, content, level) : mesh
}

/** Rebuilds units for a model / level. Always resets the previous units to rest first. */
export function buildUnits(root: THREE.Object3D | null, parts: Part[], level: number) {
  resetToRest()
  units = []
  content = root ? contentOf(root) : null
  if (!root || !content) return
  root.updateMatrixWorld(true)
  restBox.setFromObject(root)
  restBox.getCenter(restCenter)

  const seen = new Set<THREE.Object3D>()
  for (const p of parts) {
    const obj = unitFor(p.mesh, content, level)
    if (seen.has(obj)) continue
    seen.add(obj)
    const center = new THREE.Box3().setFromObject(obj).getCenter(new THREE.Vector3())
    const parentWorld = obj.parent ? obj.parent.matrixWorld : new THREE.Matrix4()
    const toLocal = new THREE.Matrix3().setFromMatrix4(parentWorld.clone().invert())
    units.push({ obj, rest: obj.position.clone(), center, toLocal })
  }
}

export function resetToRest() {
  for (const u of units) u.obj.position.copy(u.rest)
}

const tmp = new THREE.Vector3()
export function applyExplode(s: Pick<ExplodeSettings, 'amount' | 'strength' | 'mode'>) {
  if (!units.length) return
  const t = s.amount
  for (const u of units) {
    const data = unitData(u.obj)
    u.obj.position.copy(u.rest)
    if (data.fixed || t === 0) continue
    const c = u.center
    const k = s.strength
    switch (s.mode) {
      case 'y':
        tmp.set(0, (c.y - restBox.min.y) * k, 0)
        break
      case 'x':
        tmp.set((c.x - restCenter.x) * k * 1.5, 0, 0)
        break
      case 'z':
        tmp.set(0, 0, (c.z - restCenter.z) * k * 1.5)
        break
      default:
        tmp.subVectors(c, restCenter).multiplyScalar(k * 1.2)
    }
    tmp.x += data.offset[0]
    tmp.y += data.offset[1]
    tmp.z += data.offset[2]
    tmp.multiplyScalar(t).applyMatrix3(u.toLocal)
    u.obj.position.add(tmp)
  }
  units[0].obj.parent?.updateMatrixWorld(true)
  content?.updateMatrixWorld(true)
}

export const getRestBox = () => restBox
/** Is this object moved by the exploded view (its position is rewritten by applyExplode)? */
export const isExplodeUnit = (o: THREE.Object3D) => units.some((u) => u.obj === o)

/** Per-unit offset at amount = 1, in each unit's parent space (used by the web viewer export). */
export function unitDeltas(s: Pick<ExplodeSettings, 'strength' | 'mode'>) {
  const out: { obj: THREE.Object3D; delta: THREE.Vector3 }[] = []
  for (const u of units) {
    const data = unitData(u.obj)
    if (data.fixed) continue
    const c = u.center
    const k = s.strength
    const d = new THREE.Vector3()
    if (s.mode === 'y') d.set(0, (c.y - restBox.min.y) * k, 0)
    else if (s.mode === 'x') d.set((c.x - restCenter.x) * k * 1.5, 0, 0)
    else if (s.mode === 'z') d.set(0, 0, (c.z - restCenter.z) * k * 1.5)
    else d.subVectors(c, restCenter).multiplyScalar(k * 1.2)
    d.x += data.offset[0]
    d.y += data.offset[1]
    d.z += data.offset[2]
    d.applyMatrix3(u.toLocal)
    if (d.lengthSq() > 0) out.push({ obj: u.obj, delta: d })
  }
  return out
}

/** Runs `fn` with every unit at rest (assembled), then re-applies the current explosion. */
export function atRest<T>(fn: () => T, s: Pick<ExplodeSettings, 'amount' | 'strength' | 'mode'>): T {
  resetToRest()
  content?.updateMatrixWorld(true)
  try {
    return fn()
  } finally {
    applyExplode(s)
  }
}

/**
 * Call after the rest pose changed (gizmo move, undo, duplicate): current positions become the
 * new rest positions and centres / bounding box are measured again. Expects the model at rest.
 */
export function refreshRest() {
  if (!content) return
  const root = content.parent ?? content
  root.updateMatrixWorld(true)
  restBox.setFromObject(root)
  restBox.getCenter(restCenter)
  for (const u of units) {
    u.rest.copy(u.obj.position)
    new THREE.Box3().setFromObject(u.obj).getCenter(u.center)
    const parentWorld = u.obj.parent ? u.obj.parent.matrixWorld : new THREE.Matrix4()
    u.toLocal.setFromMatrix4(parentWorld.clone().invert())
  }
}
