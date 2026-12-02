import * as THREE from 'three'
import { useStore, type LibMaterial, type MatRule } from '../store'
import { t } from '../i18n'
import { PRESET_BY_ID, type PresetId } from './materials'
import { applyPreset } from './model'
import { applyMaterialState, materialState, type MaterialJSON } from './nodes'
import { realMaterials } from './display'
import { nodeLabel } from './selection'
import { assetDataUrl, getAsset, referencedAssets, registerAsset } from './assets'
import { downloadBlob, fileBase } from './render'
import { cleanLibrary } from './validate'

/* ---------------- project material library ---------------- */

/** Saves the part's material in the project library and links the part to it. */
export function saveToLibrary(mesh: THREE.Mesh, name: string): LibMaterial {
  const st = useStore.getState()
  const id = crypto.randomUUID().slice(0, 8)
  const mat: MaterialJSON = { ...materialState(mesh), edited: true, name, lib: id }
  const item: LibMaterial = { id, name, mat }
  for (const m of realMaterials(mesh)) {
    m.userData.lib = id
    m.userData.customName = name
  }
  st.set({ matLib: [...st.matLib, item] })
  st.bump()
  return item
}

/** Applies a library material to parts (they stay linked to it). */
export function applyLibMaterial(id: string, meshes: THREE.Mesh[]) {
  const st = useStore.getState()
  const item = st.matLib.find((x) => x.id === id)
  if (!item) return
  for (const mesh of meshes) applyMaterialState(mesh, { ...item.mat, edited: true, name: item.name, lib: id }, true)
  st.bump()
}

/** Overwrites a library material with the part's current material and updates every linked part. */
export function updateLibFromPart(id: string, mesh: THREE.Mesh) {
  const st = useStore.getState()
  const item = st.matLib.find((x) => x.id === id)
  if (!item) return
  const mat: MaterialJSON = { ...materialState(mesh), edited: true, name: item.name, lib: id }
  st.set({ matLib: st.matLib.map((x) => (x.id === id ? { ...x, mat } : x)) })
  const linked = st.parts.map((p) => p.mesh).filter((m) => realMaterials(m)[0].userData.lib === id && m !== mesh)
  applyLibMaterial(id, linked)
  return linked.length
}

export function renameLibMaterial(id: string, name: string) {
  const st = useStore.getState()
  st.set({ matLib: st.matLib.map((x) => (x.id === id ? { ...x, name, mat: { ...x.mat, name } } : x)) })
  for (const p of st.parts) for (const m of realMaterials(p.mesh)) if (m.userData.lib === id) m.userData.customName = name
  st.bump()
}

/** Removes a library material; parts keep their look but are no longer linked. */
export function deleteLibMaterial(id: string) {
  const st = useStore.getState()
  st.set({ matLib: st.matLib.filter((x) => x.id !== id), matRules: st.matRules.filter((r) => r.target !== `lib:${id}`) })
  for (const p of st.parts) for (const m of realMaterials(p.mesh)) if (m.userData.lib === id) delete m.userData.lib
  st.bump()
}

/** Number of parts using a library material. */
export const libUsage = (id: string) =>
  useStore.getState().parts.filter((p) => realMaterials(p.mesh)[0]?.userData.lib === id).length

/** CSS swatch for a saved material. */
export function libSwatch(m: MaterialJSON) {
  const hex = m.color
  const shine = m.metalness > 0.5 || m.roughness < 0.25 ? 'white 70%' : 'white 35%'
  return `radial-gradient(circle at 35% 30%, color-mix(in srgb, ${hex}, ${shine}), ${hex} 55%, color-mix(in srgb, ${hex}, black 55%))`
}

/* ---------------- assignment rules (by part name) ---------------- */

/** `*` and `?` wildcards; without wildcards the pattern only has to appear in the name. Case-insensitive. */
export function matchPattern(pattern: string, name: string) {
  // iterative glob matching, no regular expression: the cost stays proportional to name × pattern
  // whatever the number of `*`, so a pattern received in a file cannot freeze the app
  const p = pattern.trim().toLowerCase().replace(/\*+/g, '*').slice(0, 200)
  if (!p) return false
  const n = name.toLowerCase()
  if (!/[*?]/.test(p)) return n.includes(p)
  let i = 0 // in the name
  let j = 0 // in the pattern
  let star = -1
  let mark = 0
  while (i < n.length) {
    if (j < p.length && (p[j] === '?' || p[j] === n[i])) {
      i++
      j++
    } else if (j < p.length && p[j] === '*') {
      star = j++
      mark = i
    } else if (star >= 0) {
      j = star + 1
      i = ++mark
    } else return false
  }
  while (j < p.length && p[j] === '*') j++
  return j === p.length
}

/** Names a rule is tested against: the part and every group above it. */
function namesOf(mesh: THREE.Object3D) {
  const model = useStore.getState().model
  const out: string[] = []
  for (let n: THREE.Object3D | null = mesh; n && n !== model; n = n.parent) out.push(n === mesh ? nodeLabel(n) : n.userData.customName || n.name)
  return out.filter(Boolean)
}

export function targetLabel(target: string) {
  const [kind, id] = target.split(':')
  if (kind === 'preset') return PRESET_BY_ID[id as PresetId] ? t(PRESET_BY_ID[id as PresetId].name) : '?'
  return useStore.getState().matLib.find((x) => x.id === id)?.name ?? '?'
}

function applyTarget(target: string, mesh: THREE.Mesh) {
  const [kind, id] = target.split(':')
  if (kind === 'preset' && PRESET_BY_ID[id as PresetId]) {
    applyPreset(mesh, id as PresetId)
    mesh.userData.edited = false
    return true
  }
  const item = useStore.getState().matLib.find((x) => x.id === id)
  if (kind === 'lib' && item) {
    applyMaterialState(mesh, { ...item.mat, edited: true, name: item.name, lib: id }, true)
    return true
  }
  return false
}

/** Applies the rules (first matching rule wins). Returns the number of parts changed. */
export function applyRules(meshes?: THREE.Mesh[], rules: MatRule[] = useStore.getState().matRules) {
  const st = useStore.getState()
  const list = meshes ?? st.parts.map((p) => p.mesh)
  let n = 0
  for (const mesh of list) {
    const names = namesOf(mesh)
    const rule = rules.find((r) => names.some((name) => matchPattern(r.pattern, name)))
    if (rule && applyTarget(rule.target, mesh)) n++
  }
  st.bump()
  return n
}

/** Parts a pattern currently matches (shown next to each rule). */
export const ruleMatches = (pattern: string) =>
  useStore.getState().parts.filter((p) => namesOf(p.mesh).some((name) => matchPattern(pattern, name))).length

/* ---------------- import / export (.lkmat) ---------------- */

interface LibraryFile {
  app: 'lightkey-studio'
  kind: 'materials'
  version: 1
  materials: LibMaterial[]
  rules: MatRule[]
  assets: { id: string; name: string; type: string; data: string }[]
}

export async function exportLibrary() {
  const st = useStore.getState()
  const ids = referencedAssets(st.matLib)
  const assets = []
  for (const id of ids) {
    const a = getAsset(id)
    if (a) assets.push({ id, name: a.name, type: a.type, data: await assetDataUrl(a) })
  }
  const file: LibraryFile = { app: 'lightkey-studio', kind: 'materials', version: 1, materials: st.matLib, rules: st.matRules, assets }
  downloadBlob(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }), `${fileBase()}_${t('materiaux')}.lkmat`)
}

function dataUrlToBlob(d: string) {
  const [head, b64] = d.split(',')
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Blob([bytes], { type: head.match(/data:([^;]+)/)?.[1] ?? '' })
}

export async function importLibrary(f: File) {
  const st = useStore.getState()
  try {
    if (f.size > 200e6) throw new Error(t('fichier trop volumineux'))
    let json: LibraryFile
    try {
      json = JSON.parse(await f.text()) as LibraryFile
    } catch {
      throw new Error(t('contenu illisible (JSON attendu)'))
    }
    if (!json || json.app !== 'lightkey-studio' || json.kind !== 'materials') throw new Error(t("ce n'est pas une bibliothèque Lightkey Studio"))
    for (const a of Array.isArray(json.assets) ? json.assets : []) {
      if (!a || typeof a.id !== 'string' || typeof a.data !== 'string' || !/^data:image\/(png|jpeg|webp|svg\+xml);base64,/.test(a.data)) continue
      try {
        registerAsset(a.id, String(a.name ?? a.id).slice(0, 200), a.data.slice(5, a.data.indexOf(';')), dataUrlToBlob(a.data))
      } catch {
        /* skip a broken image */
      }
    }
    const clean = cleanLibrary(json.materials, json.rules)
    const have = new Set(st.matLib.map((x) => x.id))
    const haveRules = new Set(st.matRules.map((x) => x.id))
    const materials = clean.materials.filter((x) => x.id && !have.has(x.id))
    const rules = clean.rules.filter((x) => x.id && !haveRules.has(x.id))
    useStore.getState().set({ matLib: [...st.matLib, ...materials], matRules: [...st.matRules, ...rules] })
    st.notify('info', t('{n} matériau(x) et {r} règle(s) importés.', { n: materials.length, r: rules.length }))
  } catch (err) {
    st.notify('error', t("Impossible d'importer la bibliothèque : {e}", { e: err instanceof Error ? err.message : String(err) }))
  }
}
