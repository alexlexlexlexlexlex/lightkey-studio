import * as THREE from 'three'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { useStore, viewportApi } from '../store'
import { confirmReplace, replacedNotice, setModelObject, snapReplacement } from './actions'
import { createDemoModel, ext, loadHdrFile, loadModelFiles, localizeNames, validateGeometry } from './model'
import { applyMaterialState, contentOf, materialState, stableNodes } from './nodes'
import { applyDoc, captureDoc, currentSettings, SETTINGS_KEYS, type DocJSON, type DupJSON, type NodeJSON, type Settings } from './doc'
import { downloadBlob, renderRatioBlob } from './render'
import { t } from '../i18n'
import { extFor, getAsset, listAssets, onAssetsChange, referencedAssets, registerAsset } from './assets'
import { applyRules } from './library'
import type { Anchor } from '../store'
import { cleanCamera, cleanDoc, cleanSettings } from './validate'
import { replayOps } from './meshops'
import { keepHistoryAcrossModel } from './history'

/* ---------------- Sources (what is needed to rebuild the scene) ---------------- */

export type ModelSource = { kind: 'demo' } | { kind: 'files'; files: File[] }
let modelSource: ModelSource = { kind: 'demo' }
let hdrFile: File | null = null
/** false in an isolated session (?demo): nothing is read from or written to the browser storage */
let persist = false

/** Names of the model's source files (empty for the demo). */
export const sourceNames = () => (modelSource.kind === 'files' ? modelSource.files.map((f) => f.name) : [])

export function setModelSource(s: ModelSource) {
  modelSource = s
  sourcesSaved = false
}
export function setHdrSource(f: File | null) {
  hdrFile = f
  sourcesSaved = false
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
/** Checks a project read from a file or the auto-save: unknown or malformed values are dropped. */
function cleanProject(raw: ProjectJSON): ProjectJSON {
  const doc = cleanDoc(raw.nodes, raw.dups)
  const model = raw.model && raw.model.kind === 'files' && Array.isArray(raw.model.files) ? { kind: 'files' as const, files: raw.model.files.filter((f) => typeof f === 'string') } : { kind: 'demo' as const }
  return {
    app: 'lightkey-studio',
    version: 1,
    model,
    modelName: typeof raw.modelName === 'string' ? raw.modelName.replace(/\s*\((démo|demo)\)$/i, '').slice(0, 200) : '',
    hdr: typeof raw.hdr === 'string' ? raw.hdr : null,
    nodes: doc.nodes,
    dups: doc.dups,
    settings: cleanSettings(raw.settings) as Settings,
    camera: cleanCamera(raw.camera),
    assets: Array.isArray(raw.assets)
      ? raw.assets.filter((a) => a && typeof a.id === 'string' && typeof a.name === 'string' && typeof a.type === 'string' && typeof a.file === 'string')
      : [],
  }
}

async function applyProject(raw: ProjectJSON, files: File[], hdr: File | null) {
  const json = cleanProject(raw)
  const st = useStore.getState()
  st.set({ loading: true })
  try {
    let object: THREE.Object3D
    const name = json.modelName
    if (json.model.kind === 'files') {
      const r = await loadModelFiles(files, { quality: json.settings.cadQuality })
      validateGeometry(r.object, name)
      object = r.object
      if (!json.settings.fileUnit) json.settings.fileUnit = r.unit
      setModelSource({ kind: 'files', files })
    } else {
      object = createDemoModel()
      localizeNames(object)
      setModelSource({ kind: 'demo' })
    }
    // mesh tools recorded in the project, replayed on the freshly loaded geometry
    if (json.settings.meshOps?.length) await replayOps(object, json.settings.meshOps)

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

/* ---------------- replacing the scene safely ---------------- */

let lastSaved: string | null = null
const docKey = () => {
  const d = captureDoc(true)
  return JSON.stringify([d.nodes, d.dups, d.settings])
}

/** The demo as it was just loaded (its parts carry their own exploded-view data). */
let pristine: string | null = null
export function markPristine() {
  pristine = docKey()
}
/** Has the demo been changed since it was loaded? */
const demoChanged = () => (pristine === null ? true : docKey() !== pristine)

/** Would replacing the scene lose work that is not in a saved .lightkey file? */
export function hasUnsavedWork() {
  const st = useStore.getState()
  if (!st.model) return false
  const key = docKey()
  if (key === lastSaved) return false
  if (modelSource.kind === 'files') return true
  return demoChanged()
}

export interface SceneSnapshot {
  json: ProjectJSON
  source: ModelSource
  hdr: File | null
}
/** What is needed to bring the current scene back after it has been replaced. */
export function snapshotScene(): SceneSnapshot | null {
  if (!useStore.getState().model) return null
  return { json: serializeProject(), source: modelSource, hdr: hdrFile }
}
/** The scene replaced last (kept until the next replacement, see the Scene tab). */
let previous: SceneSnapshot | null = null
export function rememberPrevious(s: SceneSnapshot | null) {
  previous = s
  useStore.getState().set({ hasPrevious: !!s })
}
export const previousScene = () => previous

export async function restoreScene(s: SceneSnapshot) {
  rememberPrevious(null)
  try {
    await applyProject(s.json, s.source.kind === 'files' ? s.source.files : [], s.hdr)
    if (!s.hdr) setHdrSource(null)
    useStore.getState().notify('info', t('Scène précédente rétablie.'))
  } catch (err) {
    console.error(err)
    useStore.getState().notify('error', t('Impossible de rétablir la scène précédente.'))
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
  lastSaved = docKey()
  st.notify('info', t('Projet enregistré (.lightkey) — modèle, matériaux, vues et réglages inclus.'))
}

export async function openProjectFile(file: File) {
  const st = useStore.getState()
  let rep: Awaited<ReturnType<typeof confirmReplace>> | null = null
  try {
    if (file.size > MAX_FILE_BYTES) throw new Error(t('fichier trop volumineux (plus de {n} Go)', { n: MAX_FILE_BYTES / 1e9 }))
    // refuse archives that would fill the memory once decompressed
    let total = 0
    let count = 0
    let data: Record<string, Uint8Array>
    try {
      data = unzipSync(new Uint8Array(await file.arrayBuffer()), {
        filter: (f) => {
          total += f.originalSize
          count++
          if (count > 5000 || total > MAX_PROJECT_BYTES) throw new Error(t('projet trop volumineux une fois décompressé (plus de {n} Go)', { n: MAX_PROJECT_BYTES / 1e9 }))
          return true
        },
      })
    } catch (e) {
      if (e instanceof Error && /zip|unexpected|invalid/i.test(e.message)) throw new Error(t('fichier .lightkey endommagé ou incomplet'))
      throw e
    }
    const raw = data['project.json']
    if (!raw) throw new Error(t('fichier project.json absent : ce n’est pas un projet Lightkey Studio'))
    let json: ProjectJSON
    try {
      json = JSON.parse(strFromU8(raw)) as ProjectJSON
    } catch {
      throw new Error(t('description du projet illisible'))
    }
    if (!json || !isOurApp(json.app)) throw new Error(t("ce n'est pas un projet Lightkey Studio"))
    const files: File[] = []
    let hdr: File | null = null
    for (const [path, bytes] of Object.entries(data)) {
      const name = path.split('/').pop()!
      if (path.startsWith('model/')) files.push(new File([bytes as BlobPart], name))
      if (path.startsWith('hdri/')) hdr = new File([bytes as BlobPart], name)
    }
    for (const a of Array.isArray(json.assets) ? json.assets : []) {
      if (!a || typeof a.id !== 'string' || typeof a.file !== 'string' || !/^image\//.test(String(a.type))) continue
      const bytes = data[a.file]
      if (bytes) registerAsset(a.id.slice(0, 80), String(a.name ?? a.id).slice(0, 200), a.type, new Blob([bytes as BlobPart], { type: a.type }))
    }
    const snap = await confirmReplace()
    if (snap === false) return
    rep = snap
    await applyProject(json, files, hdr)
    if (!hdr) setHdrSource(null)
    lastSaved = docKey()
    replacedNotice(t('Projet ouvert : {name}', { name: file.name }), snap)
  } catch (err) {
    // the scene was not replaced: go back to the project that was open
    if (rep) rep.undo?.()
    console.error(err)
    st.notify('error', t("Impossible d'ouvrir le projet : {e}", { e: err instanceof Error ? err.message : String(err) }))
  }
}

const MAX_PROJECT_BYTES = 1.5e9
/** Largest file the app accepts (read entirely in memory). */
export const MAX_FILE_BYTES = 1e9

// `.lumiere` = files saved before the app was renamed
export const isProjectFile = (f: File) => ['lightkey', 'lumiere'].includes(ext(f.name))
const isOurApp = (app: unknown) => app === 'lightkey-studio' || app === 'lumiere-studio'

/* ---------------- Autosave (IndexedDB, survives reloads) ---------------- */

const DB_NAME = 'lightkey-studio'
const OLD_DB_NAME = 'lumiere-studio' // the app's former name
const AUTOSAVE_KEYS = ['state', 'sources', 'assets']
let dbPromise: Promise<IDBDatabase> | null = null
const openDb = (name: string, onCreate?: () => void) =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(name, 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore('kv')
      onCreate?.()
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
const readAll = (d: IDBDatabase) =>
  new Promise<Record<string, unknown>>((resolve) => {
    const out: Record<string, unknown> = {}
    const tx = d.transaction('kv')
    for (const k of AUTOSAVE_KEYS) {
      const r = tx.objectStore('kv').get(k)
      r.onsuccess = () => r.result !== undefined && (out[k] = r.result)
    }
    tx.oncomplete = () => resolve(out)
    tx.onerror = () => resolve(out)
  })
function db() {
  dbPromise ??= (async () => {
    let fresh = false
    const d = await openDb(DB_NAME, () => (fresh = true))
    if (fresh) {
      // move an auto-save left under the former name
      try {
        let existed = true
        const old = await openDb(OLD_DB_NAME, () => (existed = false))
        const data = existed ? await readAll(old) : {}
        old.close()
        indexedDB.deleteDatabase(OLD_DB_NAME)
        if (Object.keys(data).length)
          await new Promise<void>((res) => {
            const tx = d.transaction('kv', 'readwrite')
            for (const [k, v] of Object.entries(data)) tx.objectStore('kv').put(v, k)
            tx.oncomplete = () => res()
            tx.onerror = () => res()
          })
      } catch {
        /* nothing to migrate */
      }
    }
    return d
  })()
  return dbPromise
}

/**
 * "Reset the session" after a crash: the project that was open is not reopened at the next start
 * (the home screen shows instead). Nothing is deleted: every project stays in the list.
 */
export async function clearAutosave() {
  persist = false
  clearTimeout(timer)
  await idbDel(['current', ...AUTOSAVE_KEYS])
}

/** Stops the auto-save (the interface crashed: never save a state that cannot be displayed). */
export function suspendAutosave() {
  persist = false
  clearTimeout(timer)
}

/** Pauses / resumes the auto-save (batch jobs load other models temporarily). */
let pausedPersist: boolean | null = null
export function pauseAutosave() {
  clearTimeout(timer)
  pausedPersist = persist
  persist = false
}
export function resumeAutosave() {
  if (pausedPersist !== null) persist = pausedPersist
  pausedPersist = null
}

/** Is the session saved in the browser? (false in an isolated ?demo session) */
export const isPersistent = () => persist

let saveWarned = false
async function idbSet(key: string, value: unknown) {
  try {
    const d = await db()
    await new Promise<void>((res, rej) => {
      const tx = d.transaction('kv', 'readwrite')
      tx.objectStore('kv').put(value, key)
      tx.oncomplete = () => res()
      tx.onerror = () => rej(tx.error)
      tx.onabort = () => rej(tx.error)
    })
  } catch (err) {
    console.warn('Autosave indisponible', err)
    if (!saveWarned) {
      saveWarned = true
      const full = err instanceof DOMException && err.name === 'QuotaExceededError'
      useStore
        .getState()
        .notify(
          'error',
          full
            ? t('Sauvegarde automatique impossible : l’espace de stockage du navigateur est plein. Enregistrez votre projet (.lightkey) pour ne rien perdre.')
            : t('Sauvegarde automatique indisponible dans ce navigateur. Enregistrez votre projet (.lightkey) pour ne rien perdre.'),
        )
    }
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

/* ---------------- Projects: several auto-saved projects in the browser ---------------- */

/**
 * Every project lives in its own slot of the IndexedDB store: `p:<id>:state` (the document),
 * `p:<id>:sources` (model files, HDRI) and `p:<id>:assets` (images), plus one entry in the
 * `projects` list (name, dates, size, thumbnail). `current` remembers the project to reopen.
 * Opening or importing never overwrites another project: a new model starts a new slot.
 */
export interface ProjectMeta {
  id: string
  /** model name */
  name: string
  /** name given by the user, if any */
  title?: string
  created: number
  updated: number
  parts: number
  /** approximate size in the browser storage */
  bytes: number
  demo?: boolean
  thumb?: Blob
  thumbAt?: number
}
type Slot = 'state' | 'sources' | 'assets'
const slotKey = (id: string, k: Slot) => `p:${id}:${k}`

let currentId: string | null = null
/** project being edited (null: not saved yet — e.g. an untouched demo) */
export const currentProjectId = () => currentId
let sourcesSaved = false
let assetsSaved = ''

async function idbDel(keys: string[]) {
  try {
    const d = await db()
    await new Promise<void>((res) => {
      const tx = d.transaction('kv', 'readwrite')
      for (const k of keys) tx.objectStore('kv').delete(k)
      tx.oncomplete = () => res()
      tx.onerror = () => res()
    })
  } catch {
    /* nothing to delete */
  }
}

async function readMetas(): Promise<ProjectMeta[]> {
  const l = await idbGet<ProjectMeta[]>('projects')
  return Array.isArray(l) ? l.filter((m) => m && typeof m.id === 'string') : []
}
async function writeMetas(l: ProjectMeta[]) {
  await idbSet('projects', l)
  useStore.getState().set({ projectsVersion: useStore.getState().projectsVersion + 1 })
}

/** Saved projects, most recent first. */
export async function listProjects(): Promise<ProjectMeta[]> {
  return (await readMetas()).sort((a, b) => b.updated - a.updated)
}

/** Is the current scene worth a slot? (an untouched demo is not) */
const worthKeeping = () => modelSource.kind === 'files' || demoChanged()

async function makeThumb(): Promise<Blob | undefined> {
  try {
    return (await renderRatioBlob(4 / 3, 400, 'image/jpeg', 0.8)) ?? undefined
  } catch {
    return undefined
  }
}

let saving: Promise<void> = Promise.resolve()
/** Writes the current project to its slot (creating the slot when needed). */
function saveNow(withThumb = false) {
  saving = saving.then(() => doSave(withThumb)).catch((err) => console.warn('Autosave', err))
  return saving
}
async function doSave(withThumb: boolean) {
  const st = useStore.getState()
  if (!persist || restoring || !st.model || st.exporting) return
  if (!currentId) {
    if (!worthKeeping()) return
    currentId = crypto.randomUUID().slice(0, 12)
    sourcesSaved = false
    assetsSaved = ''
    await idbSet('current', currentId)
  }
  const id = currentId
  const json = serializeProject()
  await idbSet(slotKey(id, 'state'), json)
  if (!sourcesSaved) {
    await idbSet(slotKey(id, 'sources'), { model: modelSource, hdr: hdrFile })
    sourcesSaved = true
  }
  const assets = (json.assets ?? []).flatMap((a) => {
    const x = getAsset(a.id)
    return x ? [{ id: a.id, name: x.name, type: x.type, blob: x.blob }] : []
  })
  const assetKey = assets.map((a) => a.id).join(',')
  if (assetKey !== assetsSaved) {
    await idbSet(slotKey(id, 'assets'), assets)
    assetsSaved = assetKey
  }
  const metas = await readMetas()
  const m = metas.find((x) => x.id === id)
  const now = Date.now()
  let thumb = m?.thumb
  let thumbAt = m?.thumbAt ?? 0
  if (withThumb || !thumb || now - thumbAt > 30_000) {
    const fresh = await makeThumb()
    if (fresh) {
      thumb = fresh
      thumbAt = now
    }
  }
  const bytes =
    (modelSource.kind === 'files' ? modelSource.files.reduce((n, f) => n + f.size, 0) : 0) +
    (hdrFile?.size ?? 0) +
    assets.reduce((n, a) => n + a.blob.size, 0) +
    (thumb?.size ?? 0)
  const meta: ProjectMeta = {
    ...(m ?? { id, created: now }),
    id,
    name: st.modelName,
    parts: st.parts.length,
    updated: now,
    bytes,
    demo: modelSource.kind === 'demo',
    thumb,
    thumbAt,
  }
  await writeMetas([meta, ...metas.filter((x) => x.id !== id)])
}

let timer: ReturnType<typeof setTimeout> | undefined
let restoring = false
export function scheduleAutosave() {
  if (restoring || !persist) return
  clearTimeout(timer)
  timer = setTimeout(() => void saveNow(), 800)
}

/** Saves the current project right away (before switching to another one). */
export async function flushAutosave(withThumb = true) {
  clearTimeout(timer)
  await saveNow(withThumb)
}

/** The next save goes to a new project slot (the current one stays as it is). */
export function startNewProject() {
  clearTimeout(timer)
  currentId = null
  sourcesSaved = false
  assetsSaved = ''
  void idbDel(['current'])
}

export function initAutosave() {
  persist = true
  // ask the browser not to purge the saved projects (Safari drops site data after 7 days otherwise)
  void navigator.storage?.persist?.().catch(() => {})
  onAssetsChange(() => scheduleAutosave())
  return useStore.subscribe((s, prev) => {
    if (s.matVersion !== prev.matVersion || s.model !== prev.model || SETTINGS_KEYS.some((k) => s[k] !== prev[k])) {
      scheduleAutosave()
    }
  })
}

/** Loads a saved project's slot into the scene. */
async function loadSlot(id: string): Promise<boolean> {
  const state = await idbGet<ProjectJSON>(slotKey(id, 'state'))
  if (!state || typeof state !== 'object' || !isOurApp(state.app)) return false
  const sources = await idbGet<{ model: ModelSource; hdr: File | null }>(slotKey(id, 'sources'))
  const saved = await idbGet<{ id: string; name: string; type: string; blob: Blob }[]>(slotKey(id, 'assets'))
  for (const a of Array.isArray(saved) ? saved : []) {
    if (a && typeof a.id === 'string' && a.blob instanceof Blob && /^image\//.test(String(a.type))) registerAsset(a.id, String(a.name ?? a.id), a.type, a.blob)
  }
  const files = sources?.model?.kind === 'files' && Array.isArray(sources.model.files) ? sources.model.files.filter((f) => f instanceof File) : []
  if (state.model?.kind === 'files' && !files.length) return false
  restoring = true
  try {
    hdrFile = sources?.hdr instanceof File ? sources.hdr : null
    await applyProject(state, files, state.hdr ? hdrFile : null)
    currentId = id
    sourcesSaved = true
    assetsSaved = (Array.isArray(saved) ? saved : []).map((a) => a.id).join(',')
    lastSaved = null
    await idbSet('current', id)
    return true
  } catch (err) {
    console.warn('Ouverture impossible', err)
    return false
  } finally {
    restoring = false
  }
}

/** Opens a saved project (the current one is saved first). */
export async function openProject(id: string, force = false) {
  if (id === currentId && !force) return true
  if (!force) await flushAutosave()
  rememberPrevious(null)
  const ok = await loadSlot(id)
  if (!ok) useStore.getState().notify('error', t('Ce projet ne peut pas être ouvert (fichiers manquants ou endommagés).'))
  return ok
}

/** Undo of "a new model started a new project": back to the previous project, the new one removed. */
export async function undoNewProject(previousId: string | null) {
  const created = currentId
  if (previousId) await openProject(previousId)
  if (created && created !== previousId) await deleteProject(created)
}

export async function deleteProject(id: string) {
  await idbDel([slotKey(id, 'state'), slotKey(id, 'sources'), slotKey(id, 'assets')])
  await writeMetas((await readMetas()).filter((m) => m.id !== id))
  if (id === currentId) {
    // the scene stays on screen; if it is edited again it is saved as a new project
    currentId = null
    sourcesSaved = false
    assetsSaved = ''
    await idbDel(['current'])
  }
}

export async function renameProject(id: string, title: string) {
  await writeMetas((await readMetas()).map((m) => (m.id === id ? { ...m, title: title.trim() || undefined } : m)))
}

export async function duplicateProject(id: string) {
  if (id === currentId) await flushAutosave(false)
  const metas = await readMetas()
  const m = metas.find((x) => x.id === id)
  if (!m) return
  const copy = crypto.randomUUID().slice(0, 12)
  for (const k of ['state', 'sources', 'assets'] as Slot[]) {
    const v = await idbGet(slotKey(id, k))
    if (v !== undefined) await idbSet(slotKey(copy, k), v)
  }
  const now = Date.now()
  await writeMetas([{ ...m, id: copy, title: t('{name} (copie)', { name: m.title || m.name.replace(/\.[^.]+$/, '') }), created: now, updated: now }, ...metas])
}

/** Moves a session saved by an older version (single slot) into the projects list. */
async function migrateLegacy() {
  const state = await idbGet<ProjectJSON>('state')
  if (!state) return
  const id = crypto.randomUUID().slice(0, 12)
  for (const k of ['state', 'sources', 'assets'] as Slot[]) {
    const v = await idbGet(k)
    if (v !== undefined) await idbSet(slotKey(id, k), v)
  }
  const now = Date.now()
  const metas = await readMetas()
  await writeMetas([
    { id, name: typeof state.modelName === 'string' ? state.modelName : t('Projet'), created: now, updated: now, parts: 0, bytes: 0, demo: state.model?.kind !== 'files' },
    ...metas,
  ])
  await idbSet('current', id)
  await idbDel(['state', 'sources', 'assets'])
}

/** Start-up: reopens the project being edited last. Returns false when there is none. */
export async function restoreAutosave(): Promise<boolean> {
  await migrateLegacy()
  const id = await idbGet<string>('current')
  if (typeof id !== 'string') return false
  const ok = await loadSlot(id)
  if (!ok) await idbDel(['current'])
  return ok
}

/**
 * Rebuilds the model from its source files with another document (mesh tools, STEP quality, undo of
 * those): the geometry is reloaded and the recorded mesh operations replayed. The camera stays.
 */
export async function rebuildFromDoc(doc: DocJSON, history: 'commit' | 'silent') {
  const json = serializeProject()
  json.nodes = doc.nodes
  json.dups = doc.dups
  if (doc.settings) json.settings = doc.settings
  keepHistoryAcrossModel(history)
  try {
    await applyProject(json, modelSource.kind === 'files' ? modelSource.files : [], hdrFile)
  } catch (err) {
    console.error(err)
    useStore.getState().notify('error', t('Reconstruction impossible : {e}', { e: err instanceof Error ? err.message : String(err) }))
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

/** Settings with every node index moved by `map` (old index → new index; unmapped items dropped). */
export function remapSettings(settings: Settings, map: Map<number, number>): Settings {
  const remapAnchor = (a: Anchor | null): Anchor | null => {
    if (!a) return null
    const node = map.get(a.node)
    return node === undefined ? null : { ...a, node }
  }
  const remapList = (list: number[]) => list.flatMap((i) => (map.has(i) ? [map.get(i)!] : []))
  const s = { ...settings }
  s.annotations = s.annotations.flatMap((x) => {
    const anchor = remapAnchor(x.anchor)
    return anchor ? [{ ...x, anchor }] : []
  })
  s.measures = s.measures.flatMap((x) => {
    const a = remapAnchor(x.a)
    const b = remapAnchor(x.b)
    return a && b ? [{ ...x, a, b }] : []
  })
  s.flows = s.flows.map((f) => ({ ...f, points: f.points.flatMap((p) => remapAnchor(p) ?? []) }))
  s.labels = s.labels.flatMap((l) => {
    if (!l.anchor) return [l]
    const anchor = remapAnchor(l.anchor)
    return anchor ? [{ ...l, anchor }] : []
  })
  s.options = s.options.map((g) => ({
    ...g,
    targets: remapList(g.targets),
    choices: g.choices.map((c) => (c.nodes ? { ...c, nodes: remapList(c.nodes) } : c)),
  }))
  s.variants = s.variants.map((v) => ({
    ...v,
    nodes: v.nodes.flatMap((n) => (map.has(n.i) ? [{ ...n, i: map.get(n.i)! }] : [])),
  }))
  s.animation = { ...s.animation, clips: s.animation.clips.map((c) => (c.nodes ? { ...c, nodes: remapList(c.nodes) } : c)) }
  return s
}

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

    const { object, name } = await loadModelFiles(files, { quality: st.cadQuality })
    validateGeometry(object, name) // an unreadable revision never replaces the model
    const snap = snapshotScene()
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

    const settings = remapSettings({ ...doc.settings! }, map)
    settings.meshOps = [] // mesh tools refer to the former geometry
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
    replacedNotice(
      t('Révision importée : {kept} élément(s) retrouvé(s), {fresh} nouvelle(s) pièce(s) ({ruled} par règle), {lost} élément(s) disparu(s).', {
        kept,
        fresh: fresh.length,
        ruled,
        lost: old.imported - kept,
      }),
      snapReplacement(snap),
    )
  } catch (err) {
    console.error(err)
    st.notify('error', t("Échec de l'import : {e}", { e: err instanceof Error ? err.message : String(err) }))
  } finally {
    useStore.getState().set({ loading: false })
  }
}
