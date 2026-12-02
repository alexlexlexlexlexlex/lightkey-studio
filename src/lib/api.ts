import { useStore, type State } from '../store'
import { importFiles } from './actions'
import { PRESET_BY_ID, type PresetId } from './materials'
import { applyPreset } from './model'
import { matchPattern } from './library'
import { listProjects, openProject } from './project'
import { downloadBlob, renderStill } from './render'
import { commands } from './commands'
import { runBatch, type BatchOptions } from './batch'
import { applyMeshTool, type ToolOp } from './meshtools'

/**
 * Scripting API, for automation from the browser's developer console (F12 → Console), where the
 * page's security policy does not apply. Documented in docs/SCRIPTING.md.
 *
 *   await lightkey.render({ engine: 'final', size: 2560 })      // → PNG Blob
 *   lightkey.select('vis*'); lightkey.applyMaterial('rubber')
 *   lightkey.run('export-pdf')
 */
const api = {
  version: __APP_VERSION__,
  /** current state (read-only snapshot of the store) */
  state: (): State => useStore.getState(),
  /** changes settings, e.g. lightkey.set({ envId: 'studio-dark', imageSize: 2560 }) */
  set: (partial: Partial<State>) => useStore.getState().set(partial),
  /** names of the parts */
  parts: () => useStore.getState().parts.map((p) => p.name),
  /** selects the parts whose name matches a pattern (* and ? wildcards); returns how many */
  select(pattern: string) {
    const st = useStore.getState()
    const ids = st.parts.filter((p) => matchPattern(pattern, p.name)).map((p) => p.id)
    st.select(ids)
    return ids.length
  },
  /** applies a material preset to the selection (or to the parts matching `pattern`) */
  applyMaterial(preset: PresetId, pattern?: string) {
    if (!PRESET_BY_ID[preset]) throw new Error(`unknown preset "${preset}" — see lightkey.presets()`)
    const st = useStore.getState()
    const targets = pattern ? st.parts.filter((p) => matchPattern(pattern, p.name)) : st.parts.filter((p) => st.selection.includes(p.id))
    for (const p of targets) {
      applyPreset(p.mesh, preset)
      p.mesh.userData.edited = false
    }
    st.bump()
    return targets.length
  },
  presets: () => Object.keys(PRESET_BY_ID),
  /** opens model / project files (File objects, e.g. from an <input type=file>) */
  open: (files: File[]) => importFiles(files),
  projects: () => listProjects(),
  openProject: (id: string) => openProject(id),
  /** renders the current view: { engine: 'raster' | 'final', size } → PNG Blob */
  async render(o: { engine?: 'raster' | 'final'; size?: number } = {}) {
    const st = useStore.getState()
    const keep = { renderEngine: st.renderEngine, imageSize: st.imageSize }
    st.set({ renderEngine: o.engine ?? st.renderEngine, imageSize: o.size ?? st.imageSize })
    try {
      return (await renderStill())?.blob ?? null
    } finally {
      useStore.getState().set(keep)
    }
  },
  download: (blob: Blob, name: string) => downloadBlob(blob, name),
  /** renders several models in one go (see the "Batch job" dialog) */
  batch: (o: BatchOptions) => runBatch(o),
  /** mesh tool on the selection: { kind: 'smooth', angle } | { kind: 'simplify', ratio } | { kind: 'flip' | 'close' | 'split' | 'unwrap' } */
  meshTool: (op: ToolOp) => applyMeshTool(op),
  /** every command of the palette: [{ id, label, group }] */
  commands: async () => (await commands()).map(({ id, label, group }) => ({ id, label, group })),
  /** runs a command by id, e.g. lightkey.run('export-pdf') */
  async run(id: string) {
    const c = (await commands()).find((x) => x.id === id)
    if (!c) throw new Error(`unknown command "${id}" — see await lightkey.commands()`)
    return c.run()
  },
}

export function installApi() {
  ;(window as unknown as { lightkey: typeof api }).lightkey = api
}
