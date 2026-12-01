import * as THREE from 'three'
import { useStore } from '../store'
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
} from './model'
import { isProjectFile, openProjectFile, setHdrSource, setModelSource } from './project'
import { selectedMeshes } from './selection'
import { restoreOriginalValues } from './nodes'
import { importLibrary } from './library'
import { t } from '../i18n'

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
  return prepared
}

export function loadDemo() {
  setModelSource({ kind: 'demo' })
  useStore.getState().setExplode({ amount: 0, level: 0 })
  useStore.getState().set({ fileUnit: 'm', upAxis: 'y', annotations: [], measures: [], variants: [], flows: [], flowEditId: null, labels: [], labelEditId: null })
  setModelObject(createDemoModel(), t('Gourde isotherme (démo)'))
}

export async function importFiles(files: File[]) {
  const st = useStore.getState()
  const project = files.find(isProjectFile)
  if (project) return openProjectFile(project)
  const library = files.find((f) => ext(f.name) === 'lkmat')
  if (library) return importLibrary(library)

  const hdr = files.find((f) => HDR_EXT.includes(ext(f.name)))
  const hasModel = files.some((f) => MODEL_EXT.includes(ext(f.name)))
  if (!hdr && !hasModel) {
    st.notify('error', t('Format non pris en charge. Utilisez .glb, .gltf, .obj, une HDRI .hdr/.exr ou un projet .lightkey.'))
    return
  }

  st.set({ loading: true })
  try {
    if (hdr) {
      const tex = await loadHdrFile(hdr)
      st.customHdr?.dispose()
      st.set({ customHdr: tex, customHdrName: hdr.name, envId: 'custom', showEnvBackground: true })
      setHdrSource(hdr)
      if (!hasModel) st.notify('info', t('HDRI chargée : {name}', { name: hdr.name }))
    }
    if (hasModel) {
      const { object, name, unit } = await loadModelFiles(files)
      useStore.getState().setExplode({ amount: 0, level: 0 })
      useStore.getState().set({ fileUnit: unit, upAxis: 'y', annotations: [], measures: [], variants: [], flows: [], flowEditId: null, pendingMeasure: null, labels: [], labelEditId: null })
      setModelObject(object, name)
      setModelSource({ kind: 'files', files })
      useStore.getState().notify('info', t('{name} importé — {n} pièce(s)', { name, n: useStore.getState().parts.length }))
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
