import * as THREE from 'three'
import { useStore, type CadQuality } from '../store'
import { t } from '../i18n'
import { captureDoc } from './doc'
import { contentOf, stableNodes } from './nodes'
import { countPieces, importedNodes, type MeshOp } from './meshops'
import { rebuildFromDoc, remapSettings } from './project'
import { selectedNodes } from './selection'

/**
 * Mesh tools on the selection. The operation is added to the project's `meshOps` and the model is
 * rebuilt from its source files with every operation replayed: what you see is exactly what will be
 * reloaded later, and Ctrl+Z removes the operation the same way.
 */

/** Imported-node indices of the selection (copies are left out: tools act on the originals). */
function selectedIndices() {
  const st = useStore.getState()
  if (!st.model) return { nodes: [] as number[], copies: 0 }
  const list = importedNodes(contentOf(st.model))
  const index = new Map(list.map((o, i) => [o, i]))
  let copies = 0
  const nodes: number[] = []
  for (const o of selectedNodes()) {
    let dup = false
    for (let n: THREE.Object3D | null = o; n; n = n.parent) if (n.userData.dupId) dup = true
    if (dup) copies++
    else if (index.has(o)) nodes.push(index.get(o)!)
  }
  return { nodes, copies }
}

const isInside = (o: THREE.Object3D, root: THREE.Object3D) => {
  for (let n: THREE.Object3D | null = o.parent; n; n = n.parent) if (n === root) return true
  return false
}

export type ToolOp = { kind: 'smooth'; angle: number } | { kind: 'simplify'; ratio: number } | { kind: 'flip' | 'close' | 'split' | 'unwrap' }

export async function applyMeshTool(op: ToolOp) {
  const st = useStore.getState()
  if (!st.model || st.loading) return
  const { nodes, copies } = selectedIndices()
  if (!nodes.length) {
    st.notify('info', copies ? t('Les outils de maillage s’appliquent aux pièces d’origine, pas aux copies.') : t('Sélectionnez d’abord une ou plusieurs pièces.'))
    return
  }
  const doc = captureDoc(true)
  let full: MeshOp
  let pieces = 1
  if (op.kind === 'split') {
    if (nodes.length !== 1) return st.notify('info', t('Sélectionnez une seule pièce à séparer.'))
    const list = importedNodes(contentOf(st.model))
    const mesh = list[nodes[0]] as THREE.Mesh
    if (!mesh.isMesh) return st.notify('info', t('Sélectionnez une pièce (pas un assemblage) à séparer.'))
    pieces = countPieces(mesh)
    if (pieces < 2) return st.notify('info', t('Cette pièce est d’un seul tenant : rien à séparer.'))
    // the new pieces come right after the part: later node indices move by (pieces - 1)
    let end = nodes[0] + 1
    while (end < list.length && isInside(list[end], mesh)) end++
    const k = pieces - 1
    const total = stableNodes(st.model).length
    const map = new Map<number, number>()
    for (let i = 0; i < total; i++) map.set(i, i < end ? i : i + k)
    doc.nodes = doc.nodes.flatMap((n) => (map.has(n.i) ? [{ ...n, i: map.get(n.i)! }] : []))
    doc.dups = doc.dups.map((d) => ({ ...d, src: map.get(d.src) ?? d.src }))
    doc.settings = remapSettings(doc.settings!, map)
    full = { kind: 'split', node: nodes[0] }
  } else full = { ...op, nodes } as MeshOp
  doc.settings = { ...doc.settings!, meshOps: [...doc.settings!.meshOps, full] }
  await rebuildFromDoc(doc, 'commit')
  const s = useStore.getState()
  // the rebuilt model has new objects: select the same parts again (and the new pieces of a split)
  if (s.model) {
    const list = importedNodes(contentOf(s.model))
    const keep = full.kind === 'split' ? Array.from({ length: pieces }, (_, k) => full.node + k) : nodes
    const ids = keep.flatMap((i) => (list[i] ? [list[i].uuid] : []))
    if (ids.length) s.select(ids)
  }
  const tris = s.parts.reduce((n, p) => n + (p.mesh.geometry.index ? p.mesh.geometry.index.count : p.mesh.geometry.attributes.position.count) / 3, 0)
  s.notify('info', t('Outil appliqué — Ctrl+Z pour revenir en arrière ({n} triangles au total).', { n: Math.round(tris) }))
}

/** Removes every mesh operation (back to the geometry of the source files). */
export async function clearMeshTools() {
  const st = useStore.getState()
  if (!st.model || !st.meshOps.length) return
  const doc = captureDoc(true)
  // splits added nodes: per-node data would land on the wrong parts, so it is reset
  if (st.meshOps.some((o) => o.kind === 'split')) {
    doc.nodes = []
    doc.dups = []
  }
  doc.settings = { ...doc.settings!, meshOps: [] }
  await rebuildFromDoc(doc, 'commit')
}

/** STEP / IGES quality: re-tessellate the model (same structure: everything else is kept). */
export async function setCadQuality(q: CadQuality) {
  const st = useStore.getState()
  st.setUi({ cadQuality: q })
  if (!st.model || st.cadQuality === q) return
  const doc = captureDoc(true)
  doc.settings = { ...doc.settings!, cadQuality: q }
  await rebuildFromDoc(doc, 'commit')
}
