import * as THREE from 'three'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { useStore, viewportApi } from '../store'
import { setModelObject } from './actions'
import { createDemoModel, ext, loadHdrFile, loadModelFiles } from './model'
import { applyMaterialState, contentOf, materialState, stableNodes } from './nodes'
import { applyDoc, captureDoc, currentSettings, SETTINGS_KEYS, type DocJSON, type DupJSON, type NodeJSON, type Settings } from './doc'
import { downloadBlob } from './render'
import { t } from '../i18n'
import { extFor, getAsset, listAssets, onAssetsChange, referencedAssets, registerAsset } from './assets'
import { applyRules } from './library'
import type { Anchor } from '../store'

/* ---------------- Sources (what is needed to rebuild the scene) ---------------- */

export type ModelSource = { kind: 'demo' } | { kind: 'files'; files: File[] }
let modelSource: ModelSource = { kind: 'demo' }
let hdrFile: File | null = null
/** false in an isolated session (?demo): nothing is read from or written to the browser storage */
let persist = false

export function setModelSource(s: ModelSource) {
  modelSource = s
  if (persist) void idbSet('sources', { model: modelSource, hdr: hdrFile })
}
export function setHdrSource(f: File | null) {
  hdrFile = f
  if (persist) void idbSet('sources', { model: modelSource, hdr: hdrFile })
}

/* ---------------- Serialisation ---------------- */

export interface ProjectJSON {
  app: 'lightkey-studio' | 'lumiere-studio'
  version: 1
  model: { kind: 'demo' } | { kind: 'files'; files: string[] }
  modelName: string
  hdr: string | null
  nodes: NodeJSON[]
  dups?: DupJSON[]
  settings: Settings
  camera: { position: number[]; target: number[]; fov: number } | null
  /** images used by materials and labels (stored in the zip under assets/) */
  assets?: { id: string; name: string; type: string; file: string }[]
}

export function serializeProject(): ProjectJSON {
  const st = useStore.getState()
  const doc = captureDoc(false)
  const settings = currentSettings()
  const ctx = viewportApi.ctx
  return {
    app: 'lightkey-studio',
    version: 1,
    model: modelSource.kind === 'demo' ? { kind: 'demo' } : { kind: 'files', files: modelSource.files.map((f) => f.name) },
    modelName: st.modelName,
    hdr: hdrFile?.name ?? null,
    nodes: doc.nodes,
    dups: doc.dups,
    settings,
    assets: [...referencedAssets({ nodes: doc.nodes, settings })].map((id) => {
      const a = getAsset(id)!
      return { id, name: a.name, type: a.type, file: `assets/${id}${extFor(a)}` }
    }),
    camera: ctx
      ? {
          position: ctx.camera.position.toArray(),
          target: ctx.controls ? ctx.controls.target.toArray() : [0, 0, 0],
          fov: ctx.camera.fov,
        }
      : null,
  }
}

/** Rebuilds a scene from a project description and its source files. */
async function applyProject(json: ProjectJSON, files: File[], hdr: File | null) {
  const st = useStore.getState()
  st.set({ loading: true })
  try {
    let object: THREE.Object3D
    const name = json.modelName
    if (json.model.kind === 'files') {
      const r = await loadModelFiles(files)
      object = r.object
      if (!json.settings.fileUnit) json.settings.fileUnit = r.unit
      setModelSource({ kind: 'files', files })
    } else {
      object = createDemoModel()
      setModelSource({ kind: 'demo' })
    }

    if (hdr) {
      const tex = await loadHdrFile(hdr)
      useStore.getState().customHdr?.dispose()
      useStore.getState().set({ customHdr: tex, customHdrName: hdr.name })
      setHdrSource(hdr)
    }

    if (json.camera) {
      viewportApi.pendingCamera = {
        position: new THREE.Vector3().fromArray(json.camera.position),
        target: new THREE.Vector3().fromArray(json.camera.target),
        fov: json.camera.fov,
      }
    }
    const settings = { ...json.settings }
    if (settings.envId === 'custom' && !hdr) settings.envId = 'studio-light'
    useStore.getState().set(settings)

    setModelObject(object, name)
    applyDoc({ nodes: json.nodes, dups: json.dups ?? [] })
  } finally {
    useStore.getState().set({ loading: false })
  }
}

/* ---------------- .lightkey files (zip: project.json + model files + HDRI) ---------------- */

export async function saveProjectFile() {
  const st = useStore.getState()
  const json = serializeProject()
  const entries: Record<string, Uint8Array> = { 'project.json': strToU8(JSON.stringify(json, null, 2)) }
  if (modelSource.kind === 'files') {
    for (const f of modelSource.files) entries[`model/${f.name}`] = new Uint8Array(await f.arrayBuffer())
  }
  if (hdrFile) entries[`hdri/${hdrFile.name}`] = new Uint8Array(await hdrFile.arrayBuffer())
  for (const a of json.assets ?? []) entries[a.file] = new Uint8Array(await getAsset(a.id)!.blob.arrayBuffer())
  const zipped = zipSync(entries, { level: 6 })
  const base = (st.modelName || 'projet').replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}-]+/gu, '_').replace(/^_+|_+$/g, '')
  downloadBlob(new Blob([zipped as BlobPart], { type: 'application/zip' }), `${base || 'projet'}.lightkey`)
  st.notify('info', t('Projet enregistré (.lightkey) — modèle, matériaux, vues et réglages inclus.'))
}

export async function openProjectFile(file: File) {
  const st = useStore.getState()
  try {
    const data = unzipSync(new Uint8Array(await file.arrayBuffer()))
    const raw = data['project.json']
    if (!raw) throw new Error('project.json manquant')
    const json = JSON.parse(strFromU8(raw)) as ProjectJSON
    if (!isOurApp(json.app)) throw new Error(t("ce n'est pas un projet Lightkey Studio"))
    const files: File[] = []
    let hdr: File | null = null
    for (const [path, bytes] of Object.entries(data)) {
      const name = path.split('/').pop()!
      if (path.startsWith('model/')) files.push(new File([bytes as BlobPart], name))
      if (path.startsWith('hdri/')) hdr = new File([bytes as BlobPart], name)
    }
    for (const a of json.assets ?? []) {
      const bytes = data[a.file]
      if (bytes) registerAsset(a.id, a.name, a.type, new Blob([bytes as BlobPart], { type: a.type }))
    }
    await applyProject(json, files, hdr)
    if (!hdr) setHdrSource(null)
    st.notify('info', t('Projet ouvert : {name}', { name: file.name }))
  } catch (err) {
    console.error(err)
    st.notify('error', t("Impossible d'ouvrir le projet : {e}", { e: err instanceof Error ? err.message : String(err) }))
  }
}

// `.lumiere` = files saved before the app was renamed
export const isProjectFile = (f: File) => ['lightkey', 'lumiere'].includes(ext(f.name))
const isOurApp = (app: unknown) => app === 'lightkey-studio' || app === 'lumiere-studio'

/* ---------------- Autosave (IndexedDB, survives reloads) ---------------- */

let dbPromise: Promise<IDBDatabase> | null = null
function db() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('lumiere-studio', 1) // historic name, kept so existing auto-saves survive
    req.onupgradeneeded = () => req.result.createObjectStore('kv')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return dbPromise
}
async function idbSet(key: string, value: unknown) {
  try {
    const d = await db()
    await new Promise<void>((res, rej) => {
      const tx = d.transaction('kv', 'readwrite')
      tx.objectStore('kv').put(value, key)
      tx.oncomplete = () => res()
      tx.onerror = () => rej(tx.error)
    })
  } catch (err) {
    console.warn('Autosave indisponible', err)
  }
}
async function idbGet<T>(key: string): Promise<T | undefined> {
  try {
    const d = await db()
    return await new Promise<T | undefined>((res, rej) => {
      const req = d.transaction('kv').objectStore('kv').get(key)
      req.onsuccess = () => res(req.result as T | undefined)
      req.onerror = () => rej(req.error)
    })
  } catch {
    return undefined
  }
}

let timer: ReturnType<typeof setTimeout> | undefined
let restoring = false
export function scheduleAutosave() {
  if (restoring || !persist) return
  clearTimeout(timer)
  timer = setTimeout(() => {
    if (!useStore.getState().model || useStore.getState().exporting) return
    void idbSet('state', serializeProject())
  }, 800)
}

export function initAutosave() {
  persist = true
  onAssetsChange(() => void idbSet('assets', listAssets().map((a) => ({ id: a.id, name: a.name, type: a.type, blob: a.blob }))))
  return useStore.subscribe((s, prev) => {
    if (s.matVersion !== prev.matVersion || s.model !== prev.model || SETTINGS_KEYS.some((k) => s[k] !== prev[k])) {
      scheduleAutosave()
    }
  })
}

/** Restores the last session. Returns false when there is nothing (or it fails). */
export async function restoreAutosave(): Promise<boolean> {
  const state = await idbGet<ProjectJSON>('state')
  if (!state || !isOurApp(state.app)) return false
  const sources = await idbGet<{ model: ModelSource; hdr: File | null }>('sources')
  for (const a of (await idbGet<{ id: string; name: string; type: string; blob: Blob }[]>('assets')) ?? []) {
    registerAsset(a.id, a.name, a.type, a.blob)
  }
  if (state.model.kind === 'files' && sources?.model.kind !== 'files') return false
  restoring = true
  try {
    hdrFile = sources?.hdr ?? null
    await applyProject(state, sources?.model.kind === 'files' ? sources.model.files : [], state.hdr ? hdrFile : null)
    return true
  } catch (err) {
    console.warn('Restauration impossible', err)
    return false
  } finally {
    restoring = false
  }
}

/** Re-imports the current model (e.g. after changing its vertical axis), keeping all settings. */
export async function reloadModel(patch: Partial<Settings>) {
  const json = serializeProject()
  json.settings = { ...json.settings, ...patch }
  json.camera = null
  await applyProject(json, modelSource.kind === 'files' ? modelSource.files : [], hdrFile)
}

/* ---------------- Variants: colourways / configurations ---------------- */

export function captureVariant(name: string) {
  const st = useStore.getState()
  if (!st.model) return
  const partIds = new Set(st.parts.map((p) => p.id))
  const nodes = stableNodes(st.model)
    .map((o, i) => ({ o, i }))
    .filter(({ o }) => partIds.has(o.uuid))
    .map(({ o, i }) => ({ i, material: materialState(o as THREE.Mesh), hidden: !!o.userData.hidden }))
  st.set({ variants: [...st.variants, { id: crypto.randomUUID(), name, nodes }] })
}

export function applyVariant(id: string) {
  const st = useStore.getState()
  const v = st.variants.find((x) => x.id === id)
  if (!v || !st.model) return
  const nodes = stableNodes(st.model)
  for (const n of v.nodes) {
    const mesh = nodes[n.i] as THREE.Mesh | undefined
    if (!mesh) continue
    if (n.material) applyMaterialState(mesh, n.material, true)
    mesh.userData.hidden = !!n.hidden
  }
  st.bump()
}

/* ---------------- Revisions: re-import an updated model, keep the work done on it ---------------- */

/** Stable key of every imported node: names along the hierarchy (+ rank among same-named siblings). */
function nodeKeys(root: THREE.Object3D): { keys: string[]; names: string[]; imported: number } {
  const nodes = stableNodes(root)
  const keyOf = new Map<THREE.Object3D, string>()
  const top = contentOf(root)
  keyOf.set(top, '')
  const keys: string[] = []
  const names: string[] = []
  let imported = 0
  for (const o of nodes) {
    if (o.userData.dupId) break
    if (o !== top) {
      const parentKey = keyOf.get(o.parent!) ?? ''
      const same = o.parent!.children.filter((c) => c.name === o.name && !c.userData.dupId)
      keyOf.set(o, `${parentKey}/${o.name}#${same.indexOf(o)}`)
    }
    keys.push(keyOf.get(o)!)
    names.push(o.name)
    imported++
  }
  return { keys, names, imported }
}

/** Number of nodes in a subtree as counted by stableNodes. */
function subtreeSize(o: THREE.Object3D): number {
  let n = 0
  o.traverse((c) => {
    if (!c.userData.labelHelper && !c.userData.sectionHelper && !c.userData.displayHelper && !c.userData.captureHidden && !c.userData.annotationMarker) n++
  })
  return n
}

export async function importRevision(files: File[]) {
  const st = useStore.getState()
  if (!st.model) return
  st.set({ loading: true })
  try {
    const oldRoot = st.model
    const old = nodeKeys(oldRoot)
    const doc = captureDoc(true)
    const oldDupSizes = ((oldRoot.userData.dups as THREE.Object3D[] | undefined) ?? []).map(subtreeSize)

    const { object, name } = await loadModelFiles(files)
    setModelObject(object, name)
    setModelSource({ kind: 'files', files })
    const root = useStore.getState().model!
    const now = nodeKeys(root)

    // old index → new index: same path first, then same (unique) name
    const byKey = new Map(now.keys.map((k, i) => [k, i]))
    const count = (list: string[]) => list.reduce((m, n) => m.set(n, (m.get(n) ?? 0) + 1), new Map<string, number>())
    const oldNameCount = count(old.names)
    const newNameCount = count(now.names)
    const byName = new Map(now.names.map((n, i) => [n, i]))
    const map = new Map<number, number>()
    old.keys.forEach((k, i) => {
      const j = byKey.get(k)
      if (j !== undefined) map.set(i, j)
      else if (old.names[i] && oldNameCount.get(old.names[i]) === 1 && newNameCount.get(old.names[i]) === 1) map.set(i, byName.get(old.names[i])!)
    })

    // copies: keep those whose source still exists, remap their subtree when it has the same shape
    const dups: DupJSON[] = []
    let oldStart = old.imported
    let newStart = now.imported
    doc.dups.forEach((d, k) => {
      const size = oldDupSizes[k] ?? 0
      const src = map.get(d.src)
      if (src !== undefined) {
        dups.push({ src, t: d.t })
        const srcNode = stableNodes(root)[src]
        const newSize = srcNode ? subtreeSize(srcNode) : -1
        if (newSize === size) for (let i = 0; i < size; i++) map.set(oldStart + i, newStart + i)
        newStart += Math.max(0, newSize)
      }
      oldStart += size
    })

    const remapAnchor = (a: Anchor | null): Anchor | null => {
      if (!a) return null
      const node = map.get(a.node)
      return node === undefined ? null : { ...a, node }
    }
    const settings = { ...doc.settings! }
    settings.annotations = settings.annotations.flatMap((x) => {
      const anchor = remapAnchor(x.anchor)
      return anchor ? [{ ...x, anchor }] : []
    })
    settings.measures = settings.measures.flatMap((x) => {
      const a = remapAnchor(x.a)
      const b = remapAnchor(x.b)
      return a && b ? [{ ...x, a, b }] : []
    })
    settings.flows = settings.flows.map((f) => ({ ...f, points: f.points.flatMap((p) => remapAnchor(p) ?? []) }))
    settings.labels = settings.labels.flatMap((l) => {
      if (!l.anchor) return [l]
      const anchor = remapAnchor(l.anchor)
      return anchor ? [{ ...l, anchor }] : []
    })
    const remapList = (list: number[]) => list.flatMap((i) => (map.has(i) ? [map.get(i)!] : []))
    settings.options = settings.options.map((g) => ({
      ...g,
      targets: remapList(g.targets),
      choices: g.choices.map((c) => (c.nodes ? { ...c, nodes: remapList(c.nodes) } : c)),
    }))
    settings.variants = settings.variants.map((v) => ({
      ...v,
      nodes: v.nodes.flatMap((n) => (map.has(n.i) ? [{ ...n, i: map.get(n.i)! }] : [])),
    }))
    const next: DocJSON = {
      nodes: doc.nodes.flatMap((n) => (map.has(n.i) ? [{ ...n, i: map.get(n.i)! }] : [])),
      dups,
      settings,
    }
    applyDoc(next, { settings: true })

    // new parts: material rules
    const matched = new Set(map.values())
    const nodes = stableNodes(root)
    const partIds = new Set(useStore.getState().parts.map((p) => p.id))
    const fresh = nodes.filter((o, i) => i < now.imported && !matched.has(i) && partIds.has(o.uuid)) as THREE.Mesh[]
    const ruled = fresh.length ? applyRules(fresh) : 0
    const kept = [...map.keys()].filter((i) => i < old.imported).length
    useStore.getState().notify(
      'info',
      t('Révision importée : {kept} élément(s) retrouvé(s), {fresh} nouvelle(s) pièce(s) ({ruled} par règle), {lost} élément(s) disparu(s).', {
        kept,
        fresh: fresh.length,
        ruled,
        lost: old.imported - kept,
      }),
    )
  } catch (err) {
    console.error(err)
    st.notify('error', t("Échec de l'import : {e}", { e: err instanceof Error ? err.message : String(err) }))
  } finally {
    useStore.getState().set({ loading: false })
  }
}
