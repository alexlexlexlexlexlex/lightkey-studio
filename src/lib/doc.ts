import * as THREE from 'three'
import { useStore, type State } from '../store'
import { t } from '../i18n'
import { applyExplode, atRest, buildUnits, resetToRest, type ExplodeUnitData } from './explode'
import type { PartSectionMode } from './section'
import type { Part } from './model'
import { realMaterials } from './display'
import { resetMaterial } from './model'
import {
  applyMaterialState,
  contentOf,
  dupRoots,
  invalidateNodes,
  isHelper,
  materialState,
  nodeAt,
  nodeIndex,
  readTransform,
  rememberOriginalTransforms,
  sameTransform,
  rememberOriginalValues,
  restoreOriginalValues,
  stableNodes,
  writeTransform,
  type MaterialJSON,
  type TransformJSON,
} from './nodes'

/**
 * The editable "document": everything the user changes on top of the imported model.
 * Used by .lightkey projects, the auto-save and undo / redo.
 */

export const SETTINGS_KEYS = [
  'envId',
  'envIntensity',
  'envRotation',
  'showEnvBackground',
  'bgColor',
  'bgBlur',
  'groundShadow',
  'toneMapping',
  'explode',
  'section',
  'focal',
  'views',
  'aspect',
  'imageSize',
  'transparentCapture',
  'video',
  'renderStyle',
  'xrayOpacity',
  'lineWidth',
  'fileUnit',
  'upAxis',
  'dims',
  'measures',
  'annotations',
  'annotStyle',
  'scaleFigure',
  'variants',
  'flows',
  'flowCentered',
  'board',
  'labels',
  'matLib',
  'matRules',
  'envLights',
  'lights',
  'imageStyle',
  'stylePresets',
  'dof',
  'lensShift',
  'backplate',
  'groundReflect',
  'final',
  'renderEngine',
  'region',
  'queue',
  'options',
  'studios',
  'animation',
  'photoMatch',
  'meshOps',
  'cadQuality',
] as const satisfies readonly (keyof State)[]

export type Settings = Pick<State, (typeof SETTINGS_KEYS)[number]>

export interface NodeJSON {
  i: number
  explode?: ExplodeUnitData
  sectionMode?: PartSectionMode
  material?: MaterialJSON
  hidden?: boolean
  ghost?: boolean
  name?: string
  t?: TransformJSON
}
export interface DupJSON {
  src: number
  t: TransformJSON
}
export interface DocJSON {
  nodes: NodeJSON[]
  dups: DupJSON[]
  settings?: Settings
}

export const currentSettings = (): Settings => {
  const st = useStore.getState()
  return Object.fromEntries(SETTINGS_KEYS.map((k) => [k, st[k]])) as Settings
}

export function captureDoc(withSettings = true): DocJSON {
  const st = useStore.getState()
  const doc: DocJSON = { nodes: [], dups: [], settings: withSettings ? currentSettings() : undefined }
  const root = st.model
  if (!root) return doc
  const partIds = new Set(st.parts.map((p) => p.id))
  atRest(() => {
    doc.dups = dupRoots(root).map((d) => ({ src: d.userData.dupSrc as number, t: readTransform(d) }))
    stableNodes(root).forEach((o, i) => {
      const n: NodeJSON = { i }
      // default exploded-view data (created on demand by the explode tool) is not a change
      const ex = o.userData.explode as ExplodeUnitData | undefined
      if (ex && (ex.fixed || ex.offset.some((v) => v !== 0))) n.explode = ex
      if (o.userData.sectionMode) n.sectionMode = o.userData.sectionMode
      if (o.userData.hidden) n.hidden = true
      if (o.userData.ghost) n.ghost = true
      if (o.userData.customName) n.name = o.userData.customName
      const t = readTransform(o)
      if (o.userData.origTransform && !o.userData.dupId && !sameTransform(t, o.userData.origTransform)) n.t = t
      if (partIds.has(o.uuid)) {
        const m = materialState(o as THREE.Mesh)
        if (m.preset || m.edited) n.material = m
      }
      if (Object.keys(n).length > 1) doc.nodes.push(n)
    })
  }, st.explode)
  return doc
}

/* ---------------- duplicates ---------------- */

/** Deep copy of a node without runtime helpers; every mesh gets its own material copy. */
function cloneNode(src: THREE.Object3D): THREE.Object3D {
  const make = (o: THREE.Object3D): THREE.Object3D => {
    let c: THREE.Object3D
    const mesh = o as THREE.Mesh
    if (mesh.isMesh) {
      const real = realMaterials(mesh).map((m) => m.clone())
      const m = new THREE.Mesh(mesh.geometry, real.length === 1 ? real[0] : real)
      m.castShadow = m.receiveShadow = true
      m.userData.originalMaterial = m.material
      m.userData.edited = mesh.userData.edited
      rememberOriginalValues(m)
      c = m
    } else c = new THREE.Group()
    c.name = o.name
    c.position.copy(o.position)
    c.quaternion.copy(o.quaternion)
    c.scale.copy(o.scale)
    for (const k of ['explode', 'sectionMode', 'ghost', 'customName']) {
      if (o.userData[k] !== undefined) c.userData[k] = structuredClone(o.userData[k])
    }
    for (const ch of o.children) if (!isHelper(ch)) c.add(make(ch))
    return c
  }
  return make(src)
}

function partsFor(o: THREE.Object3D, label: (m: THREE.Mesh) => string): Part[] {
  const out: Part[] = []
  o.traverse((n) => {
    if ((n as THREE.Mesh).isMesh && !isHelper(n)) out.push({ id: n.uuid, name: label(n as THREE.Mesh), mesh: n as THREE.Mesh })
  })
  return out
}

let dupCounter = 0
/** Adds a copy of `src` next to it. Does not rebuild the exploded view (call `restructure`). */
export function addDuplicate(src: THREE.Object3D, tf?: TransformJSON): THREE.Object3D | null {
  const st = useStore.getState()
  const root = st.model
  if (!root || !src.parent) return null
  const srcIndex = nodeIndex(root, src)
  const copy = cloneNode(src)
  if (tf) writeTransform(copy, tf)
  copy.userData.dupId = `d${Date.now().toString(36)}${dupCounter++}`
  copy.userData.dupSrc = srcIndex
  src.parent.add(copy)
  dupRoots(root).push(copy)
  rememberOriginalTransforms(copy)
  invalidateNodes(root)
  const nameOf = new Map(st.parts.map((p) => [p.mesh, p.name]))
  // mirror names of the source meshes
  const srcMeshes: THREE.Mesh[] = []
  src.traverse((n) => (n as THREE.Mesh).isMesh && !isHelper(n) && srcMeshes.push(n as THREE.Mesh))
  let k = 0
  const added = partsFor(copy, () => t('{name} (copie)', { name: nameOf.get(srcMeshes[k++]) ?? src.name ?? t('Pièce') }))
  st.set({ parts: [...useStore.getState().parts, ...added] })
  return copy
}

export function removeDuplicate(d: THREE.Object3D) {
  const st = useStore.getState()
  const root = st.model
  if (!root || !d.userData.dupId) return
  const gone = new Set<string>()
  d.traverse((n) => {
    gone.add(n.uuid)
    const m = n as THREE.Mesh
    if (m.isMesh) [m.material, m.userData.real].flat().forEach((x) => x && (x as THREE.Material).dispose?.())
  })
  d.parent?.remove(d)
  root.userData.dups = dupRoots(root).filter((x) => x !== d)
  invalidateNodes(root)
  useStore.getState().set({
    parts: useStore.getState().parts.filter((p) => !gone.has(p.id)),
    selection: useStore.getState().selection.filter((id) => !gone.has(id)),
    selectedId: gone.has(useStore.getState().selectedId ?? '') ? null : useStore.getState().selectedId,
  })
}

/** Rebuild exploded-view units after a structural change (model must be at rest). */
export function restructure() {
  const st = useStore.getState()
  buildUnits(st.model, st.parts, st.explode.level)
  applyExplode(st.explode)
}

/* ---------------- apply ---------------- */

/** Applies a document onto the loaded model (undo / redo, project load, auto-save restore). */
export function applyDoc(doc: DocJSON, opts: { settings?: boolean } = {}) {
  const st = useStore.getState()
  const root = st.model
  if (!root) return
  resetToRest()

  // duplicates: rebuild the list exactly (indices of later nodes depend on it)
  const cur = dupRoots(root)
  const same =
    cur.length === doc.dups.length && cur.every((d, i) => d.userData.dupSrc === doc.dups[i].src)
  if (!same) {
    for (const d of [...cur].reverse()) removeDuplicate(d)
    for (const d of doc.dups) {
      const src = nodeAt(root, d.src)
      if (src) addDuplicate(src, d.t)
    }
  }

  const byIndex = new Map(doc.nodes.map((n) => [n.i, n]))
  const parts = useStore.getState().parts
  const partIds = new Set(parts.map((p) => p.id))
  const partOf = new Map(parts.map((p) => [p.id, p]))
  stableNodes(root).forEach((o, i) => {
    const n = byIndex.get(i)
    // transforms
    if (o.userData.dupId) {
      const d = doc.dups[dupRoots(root).indexOf(o)]
      if (d) writeTransform(o, d.t)
    } else if (o.userData.origTransform) writeTransform(o, n?.t ?? o.userData.origTransform)
    // per-node data
    if (n?.explode) o.userData.explode = structuredClone(n.explode)
    else if (!o.userData.dupId) delete o.userData.explode
    if (n?.sectionMode) o.userData.sectionMode = n.sectionMode
    else delete o.userData.sectionMode
    o.userData.hidden = !!n?.hidden
    o.userData.ghost = !!n?.ghost
    if (n?.name) o.userData.customName = n.name
    else delete o.userData.customName
    if (partIds.has(o.uuid)) {
      const mesh = o as THREE.Mesh
      if (n?.material) applyMaterialState(mesh, n.material, true)
      else {
        // no entry = original material with its original values
        resetMaterial(mesh)
        if (mesh.userData.edited) restoreOriginalValues(mesh)
        mesh.userData.edited = false
      }
      const p = partOf.get(o.uuid)
      if (p && n?.name) p.name = n.name
    }
  })
  contentOf(root).updateMatrixWorld(true)
  if (opts.settings && doc.settings) useStore.getState().set(doc.settings)
  restructure()
  useStore.getState().bump()
}
