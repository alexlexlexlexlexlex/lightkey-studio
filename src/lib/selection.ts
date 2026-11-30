import * as THREE from 'three'
import { useStore, viewportApi } from '../store'
import { addDuplicate, removeDuplicate, restructure } from './doc'
import { atRest } from './explode'
import { MM_PER_UNIT } from './model'
import {
  applyMaterialState,
  contentOf,
  isShown,
  materialState,
  meshesUnder,
  readTransform,
  stableNodes,
  writeTransform,
  type MaterialJSON,
} from './nodes'
import { realScale } from './overlay'
import { t } from '../i18n'

/* ---------------- lookup ---------------- */

export function findNode(id: string | null | undefined): THREE.Object3D | null {
  const { model } = useStore.getState()
  if (!model || !id) return null
  return model.getObjectByProperty('uuid', id) ?? null
}

export { isShown }

export function nodeLabel(o: THREE.Object3D): string {
  if (o.userData.customName) return o.userData.customName
  const part = useStore.getState().parts.find((p) => p.id === o.uuid)
  return part?.name || o.name || ((o as THREE.Mesh).isMesh ? t('Pièce') : t('Groupe'))
}

export function selectedNodes(): THREE.Object3D[] {
  return useStore
    .getState()
    .selection.map((id) => findNode(id))
    .filter((o): o is THREE.Object3D => !!o)
}

/** Selected nodes without those whose ancestor is also selected. */
export function selectedRoots(): THREE.Object3D[] {
  const nodes = selectedNodes()
  const set = new Set(nodes)
  return nodes.filter((n) => {
    for (let p = n.parent; p; p = p.parent) if (set.has(p)) return false
    return true
  })
}

/** Part meshes covered by the selection (a selected group = all its parts). */
export function selectedMeshes(): THREE.Mesh[] {
  const ids = new Set(useStore.getState().parts.map((p) => p.id))
  const out = new Set<THREE.Mesh>()
  for (const n of selectedNodes()) meshesUnder(n, ids).forEach((m) => out.add(m))
  return [...out]
}

/* ---------------- visibility ---------------- */

export function hideSelection() {
  const nodes = selectedNodes()
  if (!nodes.length) return
  nodes.forEach((n) => (n.userData.hidden = true))
  useStore.getState().select([])
  useStore.getState().bump()
}

export function showAll() {
  const { model } = useStore.getState()
  if (!model) return
  stableNodes(model).forEach((n) => (n.userData.hidden = false))
  useStore.getState().set({ isolated: null })
  useStore.getState().bump()
}

export function toggleIsolate() {
  const st = useStore.getState()
  if (st.isolated) st.set({ isolated: null })
  else if (st.selection.length) st.set({ isolated: [...st.selection] })
  else st.notify('info', t('Sélectionnez une ou plusieurs pièces à isoler.'))
}

export function toggleGhostSelection() {
  const meshes = selectedMeshes()
  if (!meshes.length) return
  const on = !meshes.every((m) => m.userData.ghost)
  meshes.forEach((m) => (m.userData.ghost = on))
  useStore.getState().bump()
}

export function selectAll() {
  const { parts } = useStore.getState()
  useStore.getState().select(parts.filter((p) => isShown(p.mesh)).map((p) => p.id))
}

export function selectParent() {
  const st = useStore.getState()
  const n = findNode(st.selectedId)
  if (!n || !st.model) return
  const top = contentOf(st.model)
  if (!n.parent || n === top || n.parent === top.parent) return
  st.select([n.parent.uuid])
}

/* ---------------- materials clipboard ---------------- */

let clipboard: MaterialJSON | null = null
export function copyMaterial() {
  const m = selectedMeshes()[0]
  if (!m) return
  clipboard = materialState(m)
  useStore.getState().notify('info', t('Matériau copié.'))
}
export function pasteMaterial() {
  if (!clipboard) return useStore.getState().notify('info', t('Copiez d’abord un matériau (Ctrl+Maj+C).'))
  const meshes = selectedMeshes()
  meshes.forEach((m) => applyMaterialState(m, { ...clipboard!, edited: true }, true))
  if (meshes.length) useStore.getState().bump()
}

/* ---------------- transforms, duplicates, patterns ---------------- */

export function resetTransformSelection() {
  const st = useStore.getState()
  const nodes = selectedRoots().filter((n) => n.userData.origTransform)
  if (!nodes.length) return
  atRest(() => {
    nodes.forEach((n) => writeTransform(n, n.userData.origTransform))
    restructure()
  }, st.explode)
  st.bump()
}

export function duplicateSelection() {
  const st = useStore.getState()
  const roots = selectedRoots()
  if (!roots.length) return
  const copies: THREE.Object3D[] = []
  atRest(() => {
    for (const r of roots) {
      const c = addDuplicate(r, readTransform(r))
      if (c) copies.push(c)
    }
    restructure()
  }, st.explode)
  // select the copies and pick up the move tool so they can be placed right away
  useStore.getState().select(copies.map((c) => c.uuid))
  useStore.getState().set({ gizmo: 'translate' })
  useStore.getState().bump()
  useStore.getState().notify('info', t('{n} copie(s) créée(s) — déplacez-la avec le manipulateur.', { n: copies.length }))
}

export function deleteSelection() {
  const roots = selectedRoots()
  const dups = roots.filter((r) => r.userData.dupId)
  if (!dups.length) {
    if (roots.length) useStore.getState().notify('info', t('Seules les copies peuvent être supprimées. Masquez les pièces du fichier (H).'))
    return
  }
  const st = useStore.getState()
  atRest(() => {
    dups.forEach(removeDuplicate)
    restructure()
  }, st.explode)
  useStore.getState().select([])
  useStore.getState().bump()
}

export interface PatternOptions {
  kind: 'linear' | 'circular'
  count: number // total number of instances including the original
  axis: 'x' | 'y' | 'z'
  step: number // mm (linear)
  angle: number // degrees, total sweep (circular)
}

/** Linear or circular array of the selection. Circular arrays turn around the model centre. */
export function patternSelection(o: PatternOptions) {
  const st = useStore.getState()
  const roots = selectedRoots()
  if (!roots.length || !st.model || o.count < 2) return
  const axisV = new THREE.Vector3().setComponent(o.axis === 'x' ? 0 : o.axis === 'y' ? 1 : 2, 1)
  const created: THREE.Object3D[] = []
  atRest(() => {
    const model = st.model!
    model.updateMatrixWorld(true)
    const pivot = new THREE.Box3().setFromObject(contentOf(model)).getCenter(new THREE.Vector3())
    const full = Math.abs(o.angle) >= 359.9
    for (const r of roots) {
      const parent = r.parent!
      parent.updateMatrixWorld(true)
      r.updateMatrixWorld(true)
      const parentInv = parent.matrixWorld.clone().invert()
      for (let k = 1; k < o.count; k++) {
        const world = r.matrixWorld.clone()
        if (o.kind === 'linear') {
          const d = axisV.clone().multiplyScalar(o.step * k * realScale())
          world.premultiply(new THREE.Matrix4().makeTranslation(d.x, d.y, d.z))
        } else {
          const a = THREE.MathUtils.degToRad(o.angle) * (full ? k / o.count : k / (o.count - 1))
          const rot = new THREE.Matrix4()
            .makeTranslation(pivot.x, pivot.y, pivot.z)
            .multiply(new THREE.Matrix4().makeRotationAxis(axisV, a))
            .multiply(new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z))
          world.premultiply(rot)
        }
        const local = parentInv.clone().multiply(world)
        const p = new THREE.Vector3()
        const q = new THREE.Quaternion()
        const s = new THREE.Vector3()
        local.decompose(p, q, s)
        const c = addDuplicate(r, { p: p.toArray() as [number, number, number], q: q.toArray() as [number, number, number, number], s: s.toArray() as [number, number, number] })
        if (c) created.push(c)
      }
    }
    restructure()
  }, st.explode)
  useStore.getState().set({ patternFor: null })
  useStore.getState().bump()
  useStore.getState().notify('info', t('Réseau créé : {n} copie(s).', { n: created.length }))
}

/** Snap step for the move tool, in the parent's local units. */
export const translationSnap = () => {
  const st = useStore.getState()
  return st.snap ? st.snapMove / MM_PER_UNIT[st.fileUnit] : null
}

/* ---------------- camera ---------------- */

export function frameSelection() {
  const nodes = selectedNodes()
  const ctx = viewportApi.ctx
  if (!nodes.length || !ctx) return viewportApi.frame?.()
  const box = new THREE.Box3()
  nodes.forEach((n) => box.expandByObject(n))
  const sphere = box.getBoundingSphere(new THREE.Sphere())
  const dir = ctx.camera.position.clone().sub(ctx.controls?.target ?? new THREE.Vector3()).normalize()
  const half = THREE.MathUtils.degToRad(ctx.camera.fov) / 2
  const dist = (sphere.radius / Math.sin(Math.min(half, Math.atan(Math.tan(half) * ctx.camera.aspect)))) * 1.15
  viewportApi.goTo?.(sphere.center.clone().addScaledVector(dir, dist), sphere.center)
}
