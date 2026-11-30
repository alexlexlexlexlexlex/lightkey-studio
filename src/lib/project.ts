import * as THREE from 'three'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { useStore, viewportApi } from '../store'
import { setModelObject } from './actions'
import { createDemoModel, ext, loadHdrFile, loadModelFiles } from './model'
import { applyMaterialState, materialState, stableNodes } from './nodes'
import { applyDoc, captureDoc, currentSettings, SETTINGS_KEYS, type DupJSON, type NodeJSON, type Settings } from './doc'
import { downloadBlob } from './render'
import { t } from '../i18n'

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
