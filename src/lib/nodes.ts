import * as THREE from 'three'
import type { PresetId } from './materials'
import { applyPreset, resetMaterial } from './model'
import { realMaterial, realMaterials } from './display'
import { finishMaterials, type MapSlot, type Mapping } from './surface'

/** The imported object inside the normalised root (hierarchy depth is counted from here). */
export const contentOf = (root: THREE.Object3D) => root.children[0] ?? root

export const isHelper = (o: THREE.Object3D) =>
  !!(o.userData.captureHidden || o.userData.sectionHelper || o.userData.displayHelper || o.userData.annotationMarker || o.userData.labelHelper)

/** Duplicated objects (Ctrl+D, patterns) — kept in creation order on the model root. */
export const dupRoots = (root: THREE.Object3D): THREE.Object3D[] => (root.userData.dups ??= [])

/**
 * Deterministic list of the model's own nodes: the imported hierarchy first (so indices saved in
 * projects never move), then duplicates in creation order. Helpers added at runtime are skipped.
 */
export function stableNodes(root: THREE.Object3D) {
  const out: THREE.Object3D[] = []
  const walk = (o: THREE.Object3D, allowDup: boolean) => {
    if (isHelper(o) || (!allowDup && o.userData.dupId)) return
    out.push(o)
    o.children.forEach((c) => walk(c, false))
  }
  walk(contentOf(root), false)
  for (const d of dupRoots(root)) walk(d, true)
  return out
}

const indexCache = new WeakMap<THREE.Object3D, Map<THREE.Object3D, number>>()
const listCache = new WeakMap<THREE.Object3D, THREE.Object3D[]>()
export function invalidateNodes(root: THREE.Object3D) {
  indexCache.delete(root)
  listCache.delete(root)
}
export function nodeAt(root: THREE.Object3D, i: number) {
  let list = listCache.get(root)
  if (!list) listCache.set(root, (list = stableNodes(root)))
  return list[i]
}
export function nodeIndex(root: THREE.Object3D, o: THREE.Object3D) {
  let map = indexCache.get(root)
  if (!map) {
    map = new Map(stableNodes(root).map((n, i) => [n, i]))
    indexCache.set(root, map)
  }
  return map.get(o) ?? -1
}

/** Is the object actually rendered (itself and all its ancestors visible)? */
export function isShown(o: THREE.Object3D | null): boolean {
  for (let n = o; n; n = n.parent) if (!n.visible) return false
  return true
}

/** Model-owned children of a node (no helpers). */
export const nodeChildren = (o: THREE.Object3D) => o.children.filter((c) => !isHelper(c))

/** All part meshes under (and including) a node. */
export function meshesUnder(o: THREE.Object3D, partIds: Set<string>): THREE.Mesh[] {
  const out: THREE.Mesh[] = []
  const walk = (n: THREE.Object3D) => {
    if (isHelper(n)) return
    if (partIds.has(n.uuid)) out.push(n as THREE.Mesh)
    n.children.forEach(walk)
  }
  walk(o)
  return out
}

/* ---------------- transforms (gizmo, duplicates, undo) ---------------- */

export interface TransformJSON {
  p: [number, number, number]
  q: [number, number, number, number]
  s: [number, number, number]
}
export const readTransform = (o: THREE.Object3D): TransformJSON => ({
  p: o.position.toArray() as TransformJSON['p'],
  q: o.quaternion.toArray() as TransformJSON['q'],
  s: o.scale.toArray() as TransformJSON['s'],
})
export function writeTransform(o: THREE.Object3D, t: TransformJSON) {
  o.position.fromArray(t.p)
  o.quaternion.fromArray(t.q)
  o.scale.fromArray(t.s)
}
export const sameTransform = (a: TransformJSON, b: TransformJSON) => {
  const v = [...a.p, ...a.q, ...a.s]
  const w = [...b.p, ...b.q, ...b.s]
  return v.every((x, i) => Math.abs(x - w[i]) < 1e-6)
}
/** Remembers the imported transform of every node (for "reset position" and saving only changes). */
export function rememberOriginalTransforms(o: THREE.Object3D) {
  o.traverse((n) => {
    if (!isHelper(n) && !n.userData.origTransform) n.userData.origTransform = readTransform(n)
  })
}

/* ---------------- material state (projects, variants, undo) ---------------- */

/** Numeric MeshPhysicalMaterial parameters saved with a material (besides roughness / metalness…). */
export const NUM_PARAMS = [
  'clearcoatRoughness',
  'sheen',
  'sheenRoughness',
  'iridescence',
  'anisotropy',
  'anisotropyRotation',
  'thickness',
  'attenuationDistance',
  'emissiveIntensity',
  'opacity',
  'specularIntensity',
  'bumpScale',
] as const
export const COLOR_PARAMS = ['emissive', 'sheenColor', 'attenuationColor', 'specularColor'] as const
type NumParam = (typeof NUM_PARAMS)[number]
type ColorParam = (typeof COLOR_PARAMS)[number]
type Phys = THREE.MeshPhysicalMaterial

export interface MaterialJSON {
  preset?: PresetId
  edited: boolean
  color: string
  roughness: number
  metalness: number
  transmission?: number
  ior?: number
  clearcoat?: number
  ral?: string
  /** other numeric parameters (null = infinity) */
  p?: Partial<Record<NumParam, number | null>>
  c?: Partial<Record<ColorParam, string>>
  normalScale?: number
  /** user texture maps: image asset id, null = removed, absent = the preset's / file's own */
  maps?: Partial<Record<MapSlot, string | null>>
  mapping?: Mapping
  flakes?: number
  flakeSize?: number
  /** custom material name, and the project-library material it comes from */
  name?: string
  lib?: string
}

type MatValues = Omit<MaterialJSON, 'preset' | 'edited'>

/** Every value of a material (without preset / edited flags). */
function readValues(m: Phys): MatValues {
  const v: MatValues = {
    color: m.color ? `#${m.color.getHexString()}` : '#ffffff',
    roughness: m.roughness ?? 0.5,
    metalness: m.metalness ?? 0,
    transmission: m.transmission,
    ior: m.ior,
    clearcoat: m.clearcoat,
    ral: m.userData.ral as string | undefined,
  }
  if (m.isMeshPhysicalMaterial) {
    v.p = Object.fromEntries(NUM_PARAMS.map((k) => [k, Number.isFinite(m[k]) ? m[k] : null]))
    v.c = Object.fromEntries(COLOR_PARAMS.map((k) => [k, `#${m[k].getHexString()}`]))
    v.normalScale = m.normalScale.x
  }
  if (m.userData.maps && Object.keys(m.userData.maps).length) v.maps = { ...m.userData.maps }
  if (m.userData.mapping) v.mapping = structuredClone(m.userData.mapping)
  if (m.userData.flakes !== undefined) {
    v.flakes = m.userData.flakes
    v.flakeSize = m.userData.flakeSize
  }
  if (m.userData.customName) v.name = m.userData.customName
  if (m.userData.lib) v.lib = m.userData.lib
  return v
}

/** Writes values onto a material. Parameters absent from `v` are left as they are. */
function writeValues(m: Phys, v: MatValues) {
  if (!m.isMeshStandardMaterial) return
  if (v.color) m.color.set(v.color)
  if (v.roughness !== undefined) m.roughness = v.roughness
  if (v.metalness !== undefined) m.metalness = v.metalness
  if (m.isMeshPhysicalMaterial) {
    if (v.transmission !== undefined) m.transmission = v.transmission
    if (v.ior !== undefined) m.ior = v.ior
    if (v.clearcoat !== undefined) m.clearcoat = v.clearcoat
    for (const k of NUM_PARAMS) {
      const x = v.p?.[k]
      if (x !== undefined) m[k] = x === null ? Infinity : x
    }
    for (const k of COLOR_PARAMS) if (v.c?.[k]) m[k].set(v.c[k]!)
    if (v.normalScale !== undefined) m.normalScale.set(v.normalScale, v.normalScale)
  } else if (v.p?.opacity !== undefined && v.p.opacity !== null) m.opacity = v.p.opacity
  if (v.ral) m.userData.ral = v.ral
  else delete m.userData.ral
  m.userData.maps = v.maps ? { ...v.maps } : {}
  if (v.mapping) m.userData.mapping = structuredClone(v.mapping)
  else delete m.userData.mapping
  if (v.flakes !== undefined) {
    m.userData.flakes = v.flakes
    m.userData.flakeSize = v.flakeSize
  }
  if (v.name) m.userData.customName = v.name
  else delete m.userData.customName
  if (v.lib) m.userData.lib = v.lib
  else delete m.userData.lib
}

/** Snapshot of the imported material values, so undo can bring back an edited original material. */
export function rememberOriginalValues(mesh: THREE.Mesh) {
  mesh.userData.origValues = (realMaterials(mesh) as Phys[]).map((m) => readValues(m))
}
export function restoreOriginalValues(mesh: THREE.Mesh) {
  const vals = mesh.userData.origValues as MatValues[] | undefined
  if (!vals) return
  ;(realMaterials(mesh) as Phys[]).forEach((m, i) => {
    const v = vals[i]
    if (!v) return
    writeValues(m, v)
    if (v.flakes === undefined) {
      delete m.userData.flakes
      delete m.userData.flakeSize
    }
  })
  finishMaterials(mesh)
}

export function materialState(mesh: THREE.Mesh): MaterialJSON {
  const m = realMaterials(mesh)[0] as Phys
  return {
    preset: m.userData.presetId as PresetId | undefined,
    edited: !!mesh.userData.edited,
    ...readValues(m),
  }
}

/** Restores a material state. `full`: also return to the original material when there is no preset. */
export function applyMaterialState(mesh: THREE.Mesh, s: MaterialJSON, full = false) {
  if (s.preset) {
    // re-creating a preset is only needed when it changed (keeps undo cheap)
    const cur = realMaterials(mesh)[0]
    if (cur.userData.presetId !== s.preset || Array.isArray(realMaterial(mesh))) applyPreset(mesh, s.preset)
  } else if (full) resetMaterial(mesh)
  if (s.edited || s.preset) {
    const { preset: _p, edited: _e, ...values } = s
    void _p
    void _e
    for (const mat of realMaterials(mesh) as Phys[]) writeValues(mat, values)
  }
  mesh.userData.edited = s.edited
  finishMaterials(mesh)
}
