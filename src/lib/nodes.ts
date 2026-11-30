import * as THREE from 'three'
import type { PresetId } from './materials'
import { applyPreset, resetMaterial } from './model'
import { realMaterials } from './display'

/** The imported object inside the normalised root (hierarchy depth is counted from here). */
export const contentOf = (root: THREE.Object3D) => root.children[0] ?? root

const isHelper = (o: THREE.Object3D) =>
  !!(o.userData.captureHidden || o.userData.sectionHelper || o.userData.displayHelper)

/** Deterministic list of the model's own nodes (ignores outlines, section stencils, edge lines). */
export function stableNodes(root: THREE.Object3D) {
  const out: THREE.Object3D[] = []
  const walk = (o: THREE.Object3D) => {
    if (isHelper(o)) return
    out.push(o)
    o.children.forEach(walk)
  }
  walk(contentOf(root))
  return out
}

const indexCache = new WeakMap<THREE.Object3D, Map<THREE.Object3D, number>>()
const listCache = new WeakMap<THREE.Object3D, THREE.Object3D[]>()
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

/* ---------------- material state (projects + variants) ---------------- */

export interface MaterialJSON {
  preset?: PresetId
  edited: boolean
  color: string
  roughness: number
  metalness: number
  transmission?: number
  ior?: number
  clearcoat?: number
}

export function materialState(mesh: THREE.Mesh): MaterialJSON {
  const m = realMaterials(mesh)[0] as THREE.MeshPhysicalMaterial
  return {
    preset: m.userData.presetId as PresetId | undefined,
    edited: !!mesh.userData.edited,
    color: m.color ? `#${m.color.getHexString()}` : '#ffffff',
    roughness: m.roughness ?? 0.5,
    metalness: m.metalness ?? 0,
    transmission: m.transmission,
    ior: m.ior,
    clearcoat: m.clearcoat,
  }
}

/** Restores a material state. `full` = variants: also return to the original material when no preset. */
export function applyMaterialState(mesh: THREE.Mesh, s: MaterialJSON, full = false) {
  if (s.preset) applyPreset(mesh, s.preset)
  else if (full) resetMaterial(mesh)
  if (s.edited || s.preset) {
    for (const mat of realMaterials(mesh) as THREE.MeshPhysicalMaterial[]) {
      if (!mat.isMeshStandardMaterial) continue
      mat.color.set(s.color)
      mat.roughness = s.roughness
      mat.metalness = s.metalness
      if (mat.isMeshPhysicalMaterial) {
        if (s.transmission !== undefined) mat.transmission = s.transmission
        if (s.ior !== undefined) mat.ior = s.ior
        if (s.clearcoat !== undefined) mat.clearcoat = s.clearcoat
      }
    }
  }
  mesh.userData.edited = s.edited
}
