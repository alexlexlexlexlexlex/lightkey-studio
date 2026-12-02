import * as THREE from 'three'
import { askConfirm, useStore } from '../store'
import { PRESET_BY_ID, type PresetId } from './materials'
import {
  applyPreset,
  createDemoModel,
  ext,
  HDR_EXT,
  loadHdrFile,
  loadModelFiles,
  MODEL_EXT,
  prepareModel,
  resetMaterial,
  validateGeometry,
  localizeNames,
} from './model'
import {
  currentProjectId,
  flushAutosave,
  hasUnsavedWork,
  isPersistent,
  isProjectFile,
  MAX_FILE_BYTES,
  openProjectFile,
  rememberPrevious,
  restoreScene,
  setHdrSource,
  setModelSource,
  snapshotScene,
  startNewProject,
  markPristine,
  undoNewProject,
  type SceneSnapshot,
} from './project'
import { focalToFov, viewportApi } from '../store'
import { selectedMeshes } from './selection'
import { restoreOriginalValues } from './nodes'
import { importLibrary } from './library'
import { t } from '../i18n'
import { SETTINGS_KEYS } from './doc'
import { scheduleBVH } from './bvh'

function disposeObject(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh || o.userData.sectionHelper) return
    mesh.geometry?.dispose()
    const mats = new Set<THREE.Material>()
    ;[mesh.material, mesh.userData.originalMaterial].flat().forEach((m) => m && mats.add(m))
    mats.forEach((m) => m.dispose())
  })
}

export function setModelObject(object: THREE.Object3D, name: string) {
  const st = useStore.getState()
  const old = st.model
  // CAD files are often Z-up; three.js is Y-up
  object.rotation.x = st.upAxis === 'z' ? -Math.PI / 2 : 0
  const prepared = prepareModel(object)
  st.setModel(prepared.root, name, prepared.parts)
  if (old) disposeObject(old)
  scheduleBVH(prepared.root) // fast picking on dense parts (built in idle time)
  return prepared
}

/** How to undo a scene replacement. */
export interface Replacement {
  undo: (() => void) | null
  /** the replaced scene kept in memory (sessions without saved projects) */
  snap?: SceneSnapshot | null
  /** the replaced scene is safe in the projects list */
  kept?: boolean
}
export const snapReplacement = (snap: SceneSnapshot | null): Replacement => ({ undo: snap ? () => void restoreScene(snap) : null, snap })

/**
 * Before the scene is replaced (import, project, demo). With saved projects nothing can be lost:
 * the current project is saved and the new scene starts a new project. In a session that is not
 * saved (?demo), asks for confirmation when the scene holds work. False when the user cancels.
 */
export async function confirmReplace(): Promise<Replacement | false> {
  if (isPersistent()) {
    await flushAutosave()
    const prev = currentProjectId()
    startNewProject()
    return { undo: prev ? () => void undoNewProject(prev) : null, kept: !!prev }
  }
  if (hasUnsavedWork()) {
    const ok = await askConfirm({
      title: t('Remplacer la scène actuelle ?'),
      text: t('Elle contient des modifications qui ne sont dans aucun fichier .lightkey. Vous pourrez la rétablir juste après avec « Annuler » dans le message qui s’affichera.'),
      ok: t('Remplacer'),
      danger: true,
    })
    if (!ok) return false
  }
  return snapReplacement(snapshotScene())
}

/** Message after a scene was replaced, with a button to bring the previous one back. */
export function replacedNotice(text: string, r: Replacement | null) {
  const st = useStore.getState()
  let extra = ''
  if (!isPersistent() && new URLSearchParams(location.search).has('demo')) extra = ' ' + t('(Session de démonstration : rien n’est sauvegardé dans le navigateur.)')
  else if (r?.kept) extra = ' ' + t('(Le projet précédent reste dans les projets récents.)')
  if (r && 'snap' in r) rememberPrevious(r.snap ?? null)
  st.notify('info', text + extra, r?.undo ? { label: t('Annuler'), run: r.undo } : undefined)
}

/** Settings of a fresh scene: everything back to the defaults (camera, environment, styles…). */
export function resetSceneSettings() {
  const d = useStore.getInitialState()
  useStore.getState().set({
    // the project library, rules and style presets are the user's tools: they stay
    ...Object.fromEntries(SETTINGS_KEYS.filter((k) => k !== 'matLib' && k !== 'matRules' && k !== 'stylePresets').map((k) => [k, d[k]])),
    interaction: 'select',
    pendingMeasure: null,
    flowEditId: null,
    labelEditId: null,
    highlightFor: null,
    animSelected: null,
    animTime: 0,
    animPlaying: false,
    finalPreview: false,
  })
  viewportApi.pendingCamera = undefined
  // the camera's lens follows (the new model is then framed with it)
  const cam = viewportApi.ctx?.camera
  if (cam) {
    cam.fov = focalToFov(d.focal)
    cam.updateProjectionMatrix()
  }
}

export async function loadDemo(opts: { ask?: boolean } = {}) {
  let snap: Replacement | null = null
  if (opts.ask) {
    const r = await confirmReplace()
    if (r === false) return
    snap = r
  }
  setModelSource({ kind: 'demo' })
  setHdrSource(null)
  resetSceneSettings()
  const demo = createDemoModel()
  localizeNames(demo)
  setModelObject(demo, t('Gourde isotherme'))
  markPristine()
  if (opts.ask) replacedNotice(t('Démo chargée.'), snap)
}

const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'ktx2']

export async function importFiles(files: File[]) {
  const st = useStore.getState()
  const project = files.find(isProjectFile)
  if (project) return openProjectFile(project)
  const library = files.find((f) => ext(f.name) === 'lkmat')
  if (library) return importLibrary(library)

  const big = files.find((f) => f.size > MAX_FILE_BYTES)
  if (big) {
    st.notify('error', t('{name} est trop volumineux (plus de {n} Go) pour être ouvert dans le navigateur.', { name: big.name, n: MAX_FILE_BYTES / 1e9 }))
    return
  }
  const hdr = files.find((f) => HDR_EXT.includes(ext(f.name)))
  const hasModel = files.some((f) => MODEL_EXT.includes(ext(f.name)))
  if (!hdr && !hasModel) {
    if (files.every((f) => IMAGE_EXT.includes(ext(f.name))))
      st.notify('info', t('Les images servent de textures, d’étiquettes ou de fond : ajoutez-les depuis le panneau Matériau (textures), Annoter (étiquettes) ou Lumière (fond / photo).'))
    else
      st.notify('error', t('Format non pris en charge. Utilisez un modèle .step/.stp, .iges/.igs, .glb, .gltf ou .obj, une HDRI .hdr/.exr, un projet .lightkey ou une bibliothèque .lkmat.'))
    return
  }

  st.set({ loading: true })
  try {
    const applyHdr = async (f: File) => {
      const tex = await loadHdrFile(f)
      useStore.getState().customHdr?.dispose()
      useStore.getState().set({ customHdr: tex, customHdrName: f.name, envId: 'custom', showEnvBackground: true })
      setHdrSource(f)
    }
    if (hdr && !hasModel) {
      await applyHdr(hdr)
      st.notify('info', t('HDRI chargée : {name}', { name: hdr.name }))
    }
    if (hasModel) {
      // read and check the file first: an unreadable file never replaces the current scene
      const quality = useStore.getState().ui.cadQuality ?? 'normal'
      const { object, name, unit } = await loadModelFiles(files, { quality })
      const removed = validateGeometry(object, name)
      useStore.getState().set({ loading: false })
      const snap = await confirmReplace()
      if (snap === false) return
      useStore.getState().set({ loading: true })
      resetSceneSettings()
      useStore.getState().set({ fileUnit: unit, upAxis: 'y', cadQuality: quality })
      setModelObject(object, name)
      setModelSource({ kind: 'files', files })
      // an HDRI dropped with the model applies only once the scene has been replaced
      if (hdr) await applyHdr(hdr)
      let msg = t('{name} importé — {n} pièce(s)', { name, n: useStore.getState().parts.length })
      if (removed) msg += ' ' + t('({n} élément(s) sans géométrie valide ignoré(s))', { n: removed })
      replacedNotice(msg, snap)
    }
  } catch (err) {
    console.error(err)
    st.notify('error', t("Échec de l'import : {e}", { e: err instanceof Error ? err.message : String(err) }))
  } finally {
    useStore.getState().set({ loading: false })
  }
}

export function applyPresetToPart(partId: string, presetId: PresetId) {
  const st = useStore.getState()
  const part = st.parts.find((p) => p.id === partId)
  if (!part) return
  applyPreset(part.mesh, presetId)
  part.mesh.userData.edited = false
  st.bump()
}

export function applyPresetToSelection(presetId: PresetId) {
  const st = useStore.getState()
  const meshes = selectedMeshes()
  if (!meshes.length) {
    st.notify('info', t('Sélectionnez une ou plusieurs pièces (clic, Ctrl+clic) ou glissez « {name} » dessus.', { name: t(PRESET_BY_ID[presetId].name) }))
    return
  }
  meshes.forEach((m) => {
    applyPreset(m, presetId)
    m.userData.edited = false
  })
  st.bump()
}

export function applyPresetToAll(presetId: PresetId) {
  const st = useStore.getState()
  st.parts.forEach((p) => {
    applyPreset(p.mesh, presetId)
    p.mesh.userData.edited = false
  })
  st.bump()
}

export function resetPart(partId: string) {
  const st = useStore.getState()
  const part = st.parts.find((p) => p.id === partId)
  if (!part) return
  resetMaterial(part.mesh)
  if (part.mesh.userData.edited) restoreOriginalValues(part.mesh)
  part.mesh.userData.edited = false
  st.bump()
}

/** Interface language changed: the demo model's names follow it. */
export function relocalizeDemo() {
  const st = useStore.getState()
  if (!st.model) return
  let demo = false
  st.model.traverse((o) => o.userData.demo && (demo = true))
  if (!demo) return
  localizeNames(st.model)
  st.set({
    modelName: t('Gourde isotherme'),
    parts: st.parts.map((p) => (typeof p.mesh.userData.i18n === 'string' && !p.mesh.userData.customName ? { ...p, name: t(p.mesh.userData.i18n) } : p)),
  })
  st.bump()
}
