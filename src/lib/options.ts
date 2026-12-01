import * as THREE from 'three'
import { zipSync } from 'fflate'
import { useStore, viewportApi, type OptionChoice, type OptionGroup, type Studio } from '../store'
import { t } from '../i18n'
import { applyMaterialState, materialState, meshesUnder, nodeAt, nodeIndex } from './nodes'
import { selectedRoots } from './selection'
import { downloadBlob, exportCancelled, fileBase, renderStill, resetCancel } from './render'

/**
 * Configurations: option groups (alternative parts, colourways) and studios (named shots that
 * combine camera, light, background, image style and a configuration).
 */

const uid = () => crypto.randomUUID().slice(0, 8)

/* ---------------- options ---------------- */

/** Selected nodes (top-most) as stable indices. */
export function selectionIndices(): number[] {
  const model = useStore.getState().model
  if (!model) return []
  return selectedRoots()
    .map((o) => nodeIndex(model, o))
    .filter((i) => i >= 0)
}

function partMeshes(indices: number[]) {
  const st = useStore.getState()
  if (!st.model) return []
  const ids = new Set(st.parts.map((p) => p.id))
  const out = new Set<THREE.Mesh>()
  for (const i of indices) {
    const n = nodeAt(st.model, i)
    if (n) meshesUnder(n, ids).forEach((m) => out.add(m))
  }
  return [...out]
}

/** Applies one choice of a group to the scene. */
export function applyChoice(groupId: string, choiceId: string) {
  const st = useStore.getState()
  const g = st.options.find((x) => x.id === groupId)
  const c = g?.choices.find((x) => x.id === choiceId)
  if (!g || !c || !st.model) return
  if (g.kind === 'parts') {
    const shown = new Set(c.nodes ?? [])
    for (const other of g.choices)
      for (const i of other.nodes ?? []) {
        const n = nodeAt(st.model, i)
        if (n) n.userData.hidden = !shown.has(i)
      }
  } else if (c.mat) {
    for (const mesh of partMeshes(g.targets)) applyMaterialState(mesh, { ...c.mat, edited: true }, true)
  }
  useStore.getState().set({ options: useStore.getState().options.map((x) => (x.id === groupId ? { ...x, current: choiceId } : x)) })
  useStore.getState().bump()
}

export function addPartsGroup(name: string): OptionGroup | null {
  const nodes = selectionIndices()
  if (!nodes.length) return null
  const choice: OptionChoice = { id: uid(), name: t('Choix {n}', { n: 1 }), nodes }
  const g: OptionGroup = { id: uid(), name, kind: 'parts', targets: [], choices: [choice], current: choice.id }
  useStore.getState().set({ options: [...useStore.getState().options, g] })
  return g
}

export function addMaterialGroup(name: string): OptionGroup | null {
  const targets = selectionIndices()
  const meshes = partMeshes(targets)
  if (!meshes.length) return null
  const choice: OptionChoice = { id: uid(), name: t('Coloris {n}', { n: 1 }), mat: materialState(meshes[0]) }
  const g: OptionGroup = { id: uid(), name, kind: 'material', targets, choices: [choice], current: choice.id }
  useStore.getState().set({ options: [...useStore.getState().options, g] })
  return g
}

/** Adds a choice: the current selection (parts) or the targets' current finish (material). */
export function addChoice(groupId: string): boolean {
  const st = useStore.getState()
  const g = st.options.find((x) => x.id === groupId)
  if (!g) return false
  let choice: OptionChoice
  if (g.kind === 'parts') {
    const nodes = selectionIndices()
    if (!nodes.length) return false
    choice = { id: uid(), name: t('Choix {n}', { n: g.choices.length + 1 }), nodes }
  } else {
    const mesh = partMeshes(g.targets)[0]
    if (!mesh) return false
    choice = { id: uid(), name: t('Coloris {n}', { n: g.choices.length + 1 }), mat: materialState(mesh) }
  }
  st.set({ options: st.options.map((x) => (x.id === groupId ? { ...x, choices: [...x.choices, choice], current: choice.id } : x)) })
  if (g.kind === 'parts') applyChoice(groupId, choice.id)
  return true
}

/** CSS swatch of a choice (material: its colour; parts: neutral). */
export function choiceSwatch(c: OptionChoice) {
  if (!c.mat) return undefined
  const hex = c.mat.color
  return `radial-gradient(circle at 35% 30%, color-mix(in srgb, ${hex}, white 45%), ${hex} 55%, color-mix(in srgb, ${hex}, black 45%))`
}

/* ---------------- studios ---------------- */

/** Settings a studio remembers besides the camera and the configuration. */
export const STUDIO_KEYS = [
  'envId',
  'envIntensity',
  'envRotation',
  'envLights',
  'lights',
  'showEnvBackground',
  'bgColor',
  'bgBlur',
  'backplate',
  'groundShadow',
  'groundReflect',
  'toneMapping',
  'imageStyle',
  'dof',
  'lensShift',
  'focal',
  'aspect',
  'renderStyle',
] as const

export function captureStudio(name: string): Studio | null {
  const st = useStore.getState()
  const ctx = viewportApi.ctx
  if (!ctx) return null
  const look = Object.fromEntries(STUDIO_KEYS.map((k) => [k, structuredClone(st[k])]))
  const choices = Object.fromEntries(st.options.filter((g) => g.current).map((g) => [g.id, g.current!]))
  const studio: Studio = {
    id: uid(),
    name,
    camera: {
      position: ctx.camera.position.toArray() as Studio['camera']['position'],
      target: (ctx.controls?.target.toArray() ?? [0, 0, 0]) as Studio['camera']['target'],
      fov: ctx.camera.fov,
    },
    look,
    choices,
  }
  st.set({ studios: [...st.studios, studio] })
  return studio
}

/** Applies a studio's look and configuration, without moving the camera (animation). */
export function applyStudioLook(id: string) {
  const st = useStore.getState()
  const s = st.studios.find((x) => x.id === id)
  if (!s) return
  st.set(s.look as never)
  for (const [g, c] of Object.entries(s.choices)) applyChoice(g, c)
}

export async function applyStudio(id: string, instant = false) {
  const st = useStore.getState()
  const s = st.studios.find((x) => x.id === id)
  if (!s) return
  st.set(s.look as never)
  for (const [g, c] of Object.entries(s.choices)) applyChoice(g, c)
  // focal changes dolly the camera: set the camera after React applied the focal
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
  viewportApi.goTo?.(new THREE.Vector3(...s.camera.position), new THREE.Vector3(...s.camera.target), s.camera.fov, instant)
}

/** Renders every studio with the current engine and downloads a zip. */
export async function renderAllStudios() {
  const st = useStore.getState()
  if (!st.studios.length) return
  resetCancel()
  const files: Record<string, Uint8Array> = {}
  const used = new Set<string>()
  try {
    for (const [i, s] of st.studios.entries()) {
      if (exportCancelled()) break
      useStore.getState().set({ exporting: { label: t('Studios'), done: i, total: st.studios.length } })
      await applyStudio(s.id, true)
      await new Promise((r) => setTimeout(r, 250)) // environment regeneration
      const r = await renderStill()
      if (!r) continue
      let name = `${String(i + 1).padStart(2, '0')}_${s.name.replace(/[^\p{L}\p{N}-]+/gu, '_')}`
      while (used.has(name)) name += '_'
      used.add(name)
      files[`${name}.png`] = new Uint8Array(await r.blob.arrayBuffer())
    }
    const n = Object.keys(files).length
    if (n) downloadBlob(new Blob([zipSync(files, { level: 0 }) as BlobPart], { type: 'application/zip' }), `${fileBase()}_${t('studios')}.zip`)
    st.notify('info', t('{n} studio(s) rendu(s).', { n }))
  } finally {
    useStore.getState().set({ exporting: null })
  }
}
