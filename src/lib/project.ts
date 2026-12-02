import * as THREE from 'three'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { useStore, viewportApi } from '../store'
import { confirmReplace, replacedNotice, setModelObject } from './actions'
import { createDemoModel, ext, loadHdrFile, loadModelFiles, localizeNames, validateGeometry } from './model'
import { applyMaterialState, contentOf, materialState, stableNodes } from './nodes'
import { applyDoc, captureDoc, currentSettings, SETTINGS_KEYS, type DocJSON, type DupJSON, type NodeJSON, type Settings } from './doc'
import { downloadBlob } from './render'
import { t } from '../i18n'
import { extFor, getAsset, listAssets, onAssetsChange, referencedAssets, registerAsset } from './assets'
import { applyRules } from './library'
import type { Anchor } from '../store'
import { cleanCamera, cleanDoc, cleanSettings } from './validate'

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
      const r = await loadModelFiles(files)
      validateGeometry(r.object, name)
      object = r.object
      if (!json.settings.fileUnit) json.settings.fileUnit = r.unit
      setModelSource({ kind: 'files', files })
    } else {
      object = createDemoModel()
      localizeNames(object)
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

/* ---------------- replacing the scene safely ---------------- */

let lastSaved: string | null = null
const docKey = () => {
  const d = captureDoc(true)
  return JSON.stringify([d.nodes, d.dups, d.settings])
}

/** Would replacing the scene lose work that is not in a saved .lightkey file? */
export function hasUnsavedWork() {
  const st = useStore.getState()
  if (!st.model) return false
  const key = docKey()
  if (key === lastSaved) return false
  if (modelSource.kind === 'files') return true
  const d = captureDoc(true)
  const defaults = useStore.getInitialState()
  const changed = SETTINGS_KEYS.some((k) => JSON.stringify(d.settings![k]) !== JSON.stringify(defaults[k]))
  return d.nodes.length > 0 || d.dups.length > 0 || changed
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
    await applyProject(json, files, hdr)
    if (!hdr) setHdrSource(null)
    lastSaved = docKey()
    replacedNotice(t('Projet ouvert : {name}', { name: file.name }), snap)
  } catch (err) {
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

/** Erases the auto-saved session (used by "Reset the session"). */
export async function clearAutosave() {
  persist = false
  clearTimeout(timer)
  try {
    const d = await db()
    await new Promise<void>((res) => {
      const tx = d.transaction('kv', 'readwrite')
      for (const k of AUTOSAVE_KEYS) tx.objectStore('kv').delete(k)
      tx.oncomplete = () => res()
      tx.onerror = () => res()
    })
  } catch {
    indexedDB.deleteDatabase(DB_NAME)
  }
  indexedDB.deleteDatabase(OLD_DB_NAME)
}

/** Stops the auto-save (the interface crashed: never save a state that cannot be displayed). */
export function suspendAutosave() {
  persist = false
  clearTimeout(timer)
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
  // ask the browser not to purge the saved session (Safari drops site data after 7 days otherwise)
  void navigator.storage?.persist?.().catch(() => {})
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
  if (!state || typeof state !== 'object' || !isOurApp(state.app)) return false
  const sources = await idbGet<{ model: ModelSource; hdr: File | null }>('sources')
  const saved = await idbGet<{ id: string; name: string; type: string; blob: Blob }[]>('assets')
  for (const a of Array.isArray(saved) ? saved : []) {
    if (a && typeof a.id === 'string' && a.blob instanceof Blob && /^image\//.test(String(a.type))) registerAsset(a.id, String(a.name ?? a.id), a.type, a.blob)
  }
  const files = sources?.model?.kind === 'files' && Array.isArray(sources.model.files) ? sources.model.files.filter((f) => f instanceof File) : []
  if (state.model?.kind === 'files' && !files.length) return false
  restoring = true
  try {
    hdrFile = sources?.hdr instanceof File ? sources.hdr : null
    await applyProject(state, files, state.hdr ? hdrFile : null)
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
    replacedNotice(
      t('Révision importée : {kept} élément(s) retrouvé(s), {fresh} nouvelle(s) pièce(s) ({ruled} par règle), {lost} élément(s) disparu(s).', {
        kept,
        fresh: fresh.length,
        ruled,
        lost: old.imported - kept,
      }),
      snap,
    )
  } catch (err) {
    console.error(err)
    st.notify('error', t("Échec de l'import : {e}", { e: err instanceof Error ? err.message : String(err) }))
  } finally {
    useStore.getState().set({ loading: false })
  }
}
