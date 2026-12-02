import { zipSync } from 'fflate'
import { useStore } from '../store'
import { t } from '../i18n'
import { loadDemo, setModelObject } from './actions'
import { applyRules } from './library'
import { ext, loadModelFiles, MODEL_EXT, validateGeometry } from './model'
import {
  currentProjectId,
  flushAutosave,
  isPersistent,
  openProject,
  pauseAutosave,
  resumeAutosave,
  setModelSource,
} from './project'
import { downloadBlob, exportCancelled, renderStill, resetCancel } from './render'
import { view } from './shortcuts'

/**
 * Batch jobs: render a series of models with the current look (environment, lights, background,
 * image style, export framing and engine) and the project's material rules, into one .zip.
 * Example: every product of a folder, same studio, same materials by part name.
 */

export interface BatchOptions {
  /** model files plus their companions (.bin, .mtl, textures) */
  files: File[]
  /** apply the project's material rules to each model */
  rules: boolean
  /** camera: a standard 3/4 view framed on each model, or the current view direction */
  framing: 'threeQuarter' | 'current'
  engine: 'raster' | 'final'
  size: number
}

/** Files to process: one item per model file, the other files are offered to every model. */
export function batchItems(files: File[]) {
  const models = files.filter((f) => MODEL_EXT.includes(ext(f.name)) && ext(f.name) !== 'bin')
  const companions = files.filter((f) => !models.includes(f))
  return models.map((m) => ({ name: m.name, files: [m, ...companions] }))
}

/** Every file of a folder (and its sub-folders), when the browser allows picking folders. */
export async function filesFromFolder(): Promise<File[] | null> {
  const w = window as unknown as { showDirectoryPicker?: (o?: object) => Promise<FileSystemDirectoryHandle> }
  if (!w.showDirectoryPicker) return null
  let dir: FileSystemDirectoryHandle
  try {
    dir = await w.showDirectoryPicker({ mode: 'read' })
  } catch {
    return [] // cancelled
  }
  const out: File[] = []
  const walk = async (d: FileSystemDirectoryHandle, depth: number) => {
    for await (const h of (d as unknown as { values: () => AsyncIterable<FileSystemHandle> }).values()) {
      if (h.kind === 'file') out.push(await (h as FileSystemFileHandle).getFile())
      else if (depth < 3) await walk(h as FileSystemDirectoryHandle, depth + 1)
    }
  }
  await walk(dir, 0)
  return out
}

const safe = (s: string) => s.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}-]+/gu, '_').replace(/^_+|_+$/g, '') || 'modele'

export async function runBatch(o: BatchOptions) {
  const st = useStore.getState()
  const items = batchItems(o.files)
  if (!items.length) {
    st.notify('info', t('Aucun modèle (.step, .iges, .glb, .gltf, .obj) dans la sélection.'))
    return
  }
  // the current project is saved and comes back at the end; the batch itself saves nothing
  if (isPersistent()) await flushAutosave()
  const previous = currentProjectId()
  pauseAutosave()
  const keep = {
    renderEngine: st.renderEngine,
    imageSize: st.imageSize,
    // per-part settings of the current project must not land on other models' parts
    annotations: st.annotations,
    measures: st.measures,
    labels: st.labels,
    flows: st.flows,
    variants: st.variants,
    options: st.options,
    views: st.views,
    meshOps: st.meshOps,
    animation: st.animation,
  }
  useStore.getState().set({
    renderEngine: o.engine,
    imageSize: o.size,
    annotations: [],
    measures: [],
    labels: [],
    flows: [],
    variants: [],
    options: [],
    meshOps: [],
    animation: { ...st.animation, clips: [] },
  })
  resetCancel()
  const out: Record<string, Uint8Array> = {}
  const failed: string[] = []
  const names = new Set<string>()
  try {
    for (const [i, item] of items.entries()) {
      if (exportCancelled()) break
      useStore.getState().set({ exporting: { label: t('Lot : {name}', { name: item.name }), done: i, total: items.length, unit: t('Modèle') } })
      try {
        const { object, name, unit } = await loadModelFiles(item.files, { quality: useStore.getState().ui.cadQuality })
        validateGeometry(object, name)
        useStore.getState().set({ fileUnit: unit, upAxis: 'y' })
        setModelObject(object, name)
        setModelSource({ kind: 'files', files: item.files })
        if (o.rules && useStore.getState().matRules.length) applyRules()
        await new Promise((r) => setTimeout(r, 120)) // let the scene settle (shadows, environment)
        if (o.framing === 'threeQuarter') view('threeQuarter', true)
        else (await import('../store')).viewportApi.frame?.(undefined, true)
        await new Promise((r) => setTimeout(r, 120))
        // the progress dialog belongs to the batch: the final engine reports into it
        useStore.getState().set({ exporting: { label: t('Lot : {name}', { name: item.name }), done: i, total: items.length, unit: t('Modèle') } })
        const r = await renderStill()
        if (!r) throw new Error(t('rendu impossible'))
        let base = safe(item.name)
        while (names.has(base)) base += '_'
        names.add(base)
        out[`${base}.png`] = new Uint8Array(await r.blob.arrayBuffer())
      } catch (err) {
        console.error(err)
        failed.push(item.name)
      }
    }
    const n = Object.keys(out).length
    if (n) {
      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')
      downloadBlob(new Blob([zipSync(out, { level: 0 }) as BlobPart], { type: 'application/zip' }), `lot_${stamp}.zip`)
    }
    useStore
      .getState()
      .notify(failed.length ? 'error' : 'info', t('Lot terminé : {n} image(s)', { n }) + (failed.length ? ' — ' + t('échec : {list}', { list: failed.join(', ') }) : ''))
  } finally {
    useStore.getState().set({ exporting: null, ...keep })
    resumeAutosave()
    // back to the project that was open
    if (previous) await openProject(previous, true)
    else await loadDemo()
  }
}
