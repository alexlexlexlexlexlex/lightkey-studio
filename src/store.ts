import * as THREE from 'three'
import { create } from 'zustand'
import type { FileUnit, Part } from './lib/model'
import type { RenderStyle } from './lib/display'
import type { MaterialJSON } from './lib/nodes'
import type { MeshOp } from './lib/meshops'
import { detectLang, setLangValue, type Lang } from './i18n'

export type EnvId = 'studio-light' | 'studio-dark' | 'studio-soft' | 'studio-packshot' | 'studio-packshot-dark' | 'studio-jewel' | 'window' | 'outdoor' | 'custom'
export type ToneMap = 'aces' | 'agx' | 'neutral'
export type RightTab = 'scene' | 'material' | 'tech' | 'annotate' | 'camera' | 'light' | 'export'
export type ExplodeMode = 'y' | 'radial' | 'x' | 'z'
export type SectionAxis = 'x' | 'y' | 'z'
export type SectionFill = 'part' | 'hatch' | 'solid'
export type Aspect = 'view' | 'photo' | '16:9' | '4:3' | '1:1' | '4:5' | '9:16' | 'a4'
export type VideoFormat = 'mp4' | 'webm' | 'png'
/** Tessellation quality of STEP / IGES files (finer = smoother curves, heavier model). */
export type CadQuality = 'coarse' | 'normal' | 'fine' | 'ultra'

export const ASPECTS: { id: Aspect; label: string; ratio: number | null }[] = [
  { id: 'view', label: 'Vue', ratio: null },
  { id: 'photo', label: 'Photo', ratio: null },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:5', label: '4:5', ratio: 4 / 5 },
  { id: '9:16', label: '9:16', ratio: 9 / 16 },
  { id: 'a4', label: 'A4', ratio: 1 / Math.SQRT2 },
]

export interface CameraView {
  id: string
  name: string
  position: [number, number, number]
  target: [number, number, number]
  fov: number
  /** image style, depth of field and lens shift of the view (applied when it is recalled) */
  style?: ImageStyle
  dof?: DofSettings
  shift?: { x: number; y: number }
}

/** Light source painted into the environment (soft box, strip, ring…) — the "HDRI editor". */
export type LightShape = 'rect' | 'circle' | 'ring'
export interface EnvLight {
  id: string
  name: string
  shape: LightShape
  color: string
  intensity: number
  width: number
  height: number
  azimuth: number // degrees, 0 = in front (+Z), 90 = right (+X)
  elevation: number // degrees above the horizon
  on: boolean
}
/** Physical light in the scene, placed around the model. */
export type LightType = 'spot' | 'point' | 'area'
export interface SceneLight {
  id: string
  name: string
  type: LightType
  color: string
  intensity: number
  azimuth: number
  elevation: number
  distance: number // × model radius
  size: number // area light width (× model radius) / spot radius of the source
  angle: number // spot cone, degrees
  softness: number // spot penumbra 0..1
  shadow: boolean
  on: boolean
}
/**
 * Configuration option: a group of mutually exclusive choices.
 * - 'parts': each choice shows its nodes and hides the nodes of the other choices (lengths, accessories…)
 * - 'material': each choice is a finish applied to the group's target nodes (colourways)
 */
export interface OptionChoice {
  id: string
  name: string
  nodes?: number[]
  mat?: MaterialJSON
}
export interface OptionGroup {
  id: string
  name: string
  kind: 'parts' | 'material'
  targets: number[]
  choices: OptionChoice[]
  current: string | null
}
/** Studio: a named shot — camera, light, background, image style and configuration. */
export interface Studio {
  id: string
  name: string
  camera: { position: [number, number, number]; target: [number, number, number]; fov: number }
  look: Record<string, unknown>
  choices: Record<string, string>
}

/** Animation clip on the timeline (applied on top of the edit state, never changing it). */
export type Ease = 'linear' | 'ease' | 'in' | 'out' | 'bounce' | 'hold'
export type ClipKind = 'move' | 'rotate' | 'fade' | 'explode' | 'section' | 'orbit' | 'dolly' | 'view' | 'focus' | 'light' | 'studio'
export interface AnimClip {
  id: string
  kind: ClipKind
  start: number // s
  duration: number // s
  ease: Ease
  nodes?: number[] // move / rotate / fade
  vec?: [number, number, number] // move: mm along world axes
  reverse?: boolean // move: come from the offset back to the part's place (drops, assembly)
  axis?: 'x' | 'y' | 'z' // rotate
  angle?: number // rotate / orbit / light: degrees
  from?: number // explode / section / dolly / focus / fade
  to?: number
  viewId?: string // view: saved view or studio id
  studioId?: string // studio switch
  label?: string
}
export interface AnimationSettings {
  duration: number
  clips: AnimClip[]
}

/** Integration of the product into a photo (perspective match, placement, light, shadows). */
export type Pt = [number, number]
export interface PhotoMatch {
  /** two segments along each of two horizontal, perpendicular directions of the photo (frame fractions) */
  lines: { x: [Pt, Pt][]; z: [Pt, Pt][] }
  /** where the product stands in the photo (frame fractions) */
  origin: Pt
  /** camera distance to that point, world units (= apparent size) */
  distance: number
  /** product rotation around the vertical, degrees */
  rotation: number
  /** focal length read from the photo (35 mm equivalent), if any */
  exifFocal: number | null
  shadowOpacity: number
  shadowColor: string
  shadowSoftness: number
  /** the photo also lights the product and shows in its reflections */
  envFromPhoto: boolean
}
export const DEFAULT_PHOTO_MATCH: PhotoMatch = {
  lines: {
    x: [
      [[0.15, 0.7], [0.45, 0.62]],
      [[0.15, 0.9], [0.45, 0.78]],
    ],
    z: [
      [[0.85, 0.7], [0.55, 0.62]],
      [[0.85, 0.9], [0.55, 0.78]],
    ],
  },
  origin: [0.5, 0.75],
  distance: 0,
  rotation: 0,
  exifFocal: null,
  shadowOpacity: 0.55,
  shadowColor: '#1a1410',
  shadowSoftness: 0.5,
  envFromPhoto: true,
}

/** Post-processing "image style". */
export interface ImageStyle {
  exposure: number // EV
  contrast: number // -1..1
  saturation: number // -1..1
  temperature: number // -1 (cool) .. 1 (warm)
  tint: number // -1 (green) .. 1 (magenta)
  vignette: number // 0..1
  bloom: number // 0..1
  chromatic: number // 0..1
}
export interface DofSettings {
  enabled: boolean
  focus: number // distance from the camera, world units
  fStop: number
}
/** Final-quality (path-traced) rendering. */
export interface FinalSettings {
  samples: number
  bounces: number
  transmissive: number // extra bounces through glass
  glossyFilter: number // 0 = exact caustics (noisier) .. 1 = smooth
  timeLimit: number // seconds, 0 = no limit
  denoise: number // 0..1
  floor: 'auto' | 'sweep' | 'none'
  /** expose so the backdrop reads pure white (high-key packshots) */
  autoWhite?: boolean
  /** AI denoiser (Open Image Denoise on WebGPU); undefined = on */
  aiDenoise?: boolean
}
export const DEFAULT_FINAL: FinalSettings = { aiDenoise: true, samples: 64, bounces: 6, transmissive: 8, glossyFilter: 0.3, timeLimit: 0, denoise: 0.5, floor: 'auto' }
/** Render queue: every combination of views × variants × environments. */
export interface QueueSettings {
  views: string[] // saved view ids, 'current' = the current camera
  variants: string[] // variant ids, 'current' = the current materials
  envs: string[] // environment ids, 'current' = the current one
  engine: 'raster' | 'final'
  template: string
}
export const DEFAULT_STYLE: ImageStyle = { exposure: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0, vignette: 0, bloom: 0, chromatic: 0 }

export interface ExplodeSettings {
  amount: number // 0..1, what the animation drives
  strength: number // spacing multiplier
  mode: ExplodeMode
  level: number // 0 = every mesh, n = hierarchy depth n
}

export interface SectionSettings {
  enabled: boolean
  axis: SectionAxis
  position: number // 0..1 across the model's rest bounding box
  flip: boolean
  fill: SectionFill
  fillColor: string
}

export interface VideoSettings {
  duration: number
  fps: number
  quality: number // short edge in px
  format: VideoFormat
  rotate: boolean
  degrees: number
  lightFollowsCamera: boolean
  explode: 'none' | 'out' | 'outback'
  sectionSweep: boolean
  /** 'turntable' = rotation / explode presets above, 'timeline' = the animation timeline */
  source?: 'turntable' | 'timeline'
  /** motion blur: sub-frames averaged per frame (0 = off) */
  motionBlur?: number
}

export const ENVIRONMENTS: { id: Exclude<EnvId, 'custom'>; name: string; hint: string; preview: string }[] = [
  {
    id: 'studio-light',
    name: 'Studio clair',
    hint: 'Softbox zénithale, bandes latérales',
    preview: 'radial-gradient(ellipse at 50% 0%, #ffffff 0 18%, #d4d4d8 45%, #a1a1aa 100%)',
  },
  {
    id: 'studio-dark',
    name: 'Studio sombre',
    hint: 'Fond noir, éclairage en strip',
    preview:
      'linear-gradient(90deg, transparent 0 12%, rgba(255,255,255,.85) 13% 16%, transparent 17% 83%, rgba(255,255,255,.85) 84% 87%, transparent 88%), radial-gradient(ellipse at 50% 0%, #52525b 0 15%, #09090b 60%)',
  },
  {
    id: 'studio-soft',
    name: 'Studio doux',
    hint: 'Très diffus : plastiques, objets blancs',
    preview: 'radial-gradient(ellipse at 50% 10%, #ffffff 0 35%, #e4e4e7 65%, #c4c4c8 100%)',
  },
  {
    id: 'studio-packshot',
    name: 'Packshot',
    hint: 'Grandes boîtes douces et contre-jours : reflets en dégradé, contours nets',
    preview:
      'linear-gradient(90deg, #9a9aa0 0 8%, #fff 10% 16%, #c9c9cf 22% 78%, #fff 84% 90%, #9a9aa0 92%), radial-gradient(ellipse at 50% 0%, #fff 0 30%, transparent 60%)',
  },
  {
    id: 'studio-packshot-dark',
    name: 'Packshot sombre',
    hint: 'Pièce noire, contre-jours marqués : silhouettes dessinées par la lumière',
    preview: 'linear-gradient(90deg, #000 0 8%, #e5e5e5 10% 13%, #0a0a0a 18% 82%, #e5e5e5 87% 90%, #000 92%), radial-gradient(ellipse at 50% 0%, #6b6b70 0 25%, #000 60%)',
  },
  {
    id: 'studio-jewel',
    name: 'Bijouterie',
    hint: 'Fond noir, nombreux reflets fins : métaux, chromes',
    preview:
      'linear-gradient(90deg, transparent 0 6%, #fff 7% 8%, transparent 9% 30%, #fff 31% 32%, transparent 33% 67%, #fff 68% 69%, transparent 70% 91%, #fff 92% 93%, transparent 94%), #050506',
  },
  {
    id: 'window',
    name: 'Fenêtre (intérieur)',
    hint: 'Lumière latérale chaude, ambiance de pièce',
    preview: 'linear-gradient(90deg, #fff7e6 0 22%, #c9b59a 30%, #6b5d50 70%, #3b342e 100%)',
  },
  {
    id: 'outdoor',
    name: 'Extérieur',
    hint: 'HDRI parc ensoleillé',
    preview: 'linear-gradient(180deg, #7dd3fc 0%, #bae6fd 45%, #a3b18a 55%, #4d6b3c 100%)',
  },
]

/** A point glued to a part: stable node index + local coordinates (follows the exploded view). */
export interface Anchor {
  node: number
  p: [number, number, number]
  n: [number, number, number]
}
export interface Annotation {
  id: string
  anchor: Anchor
  text: string
}
export interface Measure {
  id: string
  a: Anchor
  b: Anchor
}
export interface AnnotationStyle {
  mode: 'labels' | 'numbers'
  legend: boolean
  legendPos: 'bl' | 'br' | 'tl' | 'tr'
  theme: 'dark' | 'light'
  size: number
}
export interface DimSettings {
  show: boolean
  height: boolean
  width: boolean
  depth: boolean
  unit: 'mm' | 'cm' | 'm'
}
export interface ScaleFigureSettings {
  show: boolean
  height: number // mm
  side: 'left' | 'right'
}
export interface Variant {
  id: string
  name: string
  nodes: { i: number; material?: MaterialJSON; hidden?: boolean }[]
}
export interface Flow {
  id: string
  name: string
  points: Anchor[]
  color: string
  speed: number
  diameter: number // mm
  through: boolean // drawn on top of the parts
  drip: boolean
}
export interface BoardSettings {
  title: string
  subtitle: string
  author: string
  exploded: boolean
  section: boolean
  mainView: string // '' = current view, else a saved view id
}
/** A logo / label projected onto a part (decal). */
export interface Label {
  id: string
  name: string
  asset: string // image asset id
  anchor: Anchor | null // null until placed
  size: number // width in mm
  rotation: number // degrees
  opacity: number
  roughness: number
}
/** A material saved in the project library (reusable on many parts). */
export interface LibMaterial {
  id: string
  name: string
  mat: MaterialJSON
}
/** Automatic assignment: parts whose name matches `pattern` get `target` ('preset:<id>' or 'lib:<id>'). */
export interface MatRule {
  id: string
  pattern: string
  target: string
}
export type Interaction = 'select' | 'annotate' | 'measure' | 'flow' | 'label' | 'highlight' | 'focus' | 'region' | 'vanish' | 'shadowdir' | 'pickcolor'
export type GizmoMode = 'none' | 'translate' | 'rotate'

/** Workspace preferences (per browser, not saved in projects). */
export interface UiPrefs {
  leftWidth: number
  rightWidth: number
  leftOpen: boolean
  rightOpen: boolean
  theme: 'dark' | 'light'
  hud: boolean
  lang: Lang
  /** shortcuts made of a single character key (letters, digits, ?) */
  singleKeys: boolean
  /** STEP quality used for new imports (the last one chosen) */
  cadQuality: CadQuality
  /** mini-game in the progress window of long exports */
  exportGame: boolean
}
const UI_KEY = 'lightkey-ui'
export const DEFAULT_UI: UiPrefs = { leftWidth: 288, rightWidth: 352, leftOpen: true, rightOpen: true, theme: 'dark', hud: false, lang: 'fr', singleKeys: true, cadQuality: 'normal', exportGame: true }
function loadUi(): UiPrefs {
  let ui: UiPrefs
  try {
    ui = { ...DEFAULT_UI, lang: detectLang(), ...JSON.parse(localStorage.getItem(UI_KEY) ?? '{}') }
  } catch {
    ui = { ...DEFAULT_UI, lang: detectLang() }
  }
  setLangValue(ui.lang)
  return ui
}
export function saveUi(ui: UiPrefs) {
  try {
    localStorage.setItem(UI_KEY, JSON.stringify(ui))
  } catch {
    /* private mode */
  }
}

export interface ExportProgress {
  label: string
  done: number
  total: number
  /** what is counted ("Image" by default, "Échantillon" for the path tracer) */
  unit?: string
}

export interface State {
  model: THREE.Object3D | null
  modelName: string
  parts: Part[]
  triangles: number
  /** primary selected node (mesh or group uuid) */
  selectedId: string | null
  /** all selected nodes (meshes or groups) */
  selection: string[]
  /** nodes shown alone (isolate), null = everything */
  isolated: string[] | null
  gizmo: GizmoMode
  gizmoSpace: 'world' | 'local'
  snap: boolean
  snapMove: number // mm
  snapAngle: number // degrees
  ui: UiPrefs
  contextMenu: { x: number; y: number; nodeId: string | null } | null
  showShortcuts: boolean
  patternFor: string | null
  history: { canUndo: boolean; canRedo: boolean }
  hoveredId: string | null
  dropTargetId: string | null
  /** bumped after a material / per-part setting is mutated so panels re-read it */
  matVersion: number
  loading: boolean
  rightTab: RightTab
  toast: { kind: 'info' | 'error'; text: string; action?: { label: string; run: () => void } } | null
  /** confirmation asked to the user (see askConfirm) */
  confirm: { title: string; text: string; ok: string; cancel?: string; danger?: boolean; resolve: (ok: boolean) => void } | null
  /** text asked to the user (see askText) */
  textPrompt: { title: string; value: string; ok: string; resolve: (v: string | null) => void } | null
  /** the WebGL context is lost (sleep, driver reset): the viewport waits for it to come back */
  gpuLost: boolean
  /** an environment (HDRI) is downloading */
  envLoading: boolean
  /** a replaced scene can be brought back (import / project / demo) */
  hasPrevious: boolean
  /** home screen (recent projects) shown */
  homeOpen: boolean
  /** command palette (Ctrl+K) / batch dialog shown */
  paletteOpen: boolean
  batchOpen: boolean
  /** bumped when the saved projects list changes */
  projectsVersion: number

  envId: EnvId
  customHdr: THREE.Texture | null
  customHdrName: string
  envIntensity: number
  envRotation: number // degrees
  showEnvBackground: boolean
  bgColor: string
  bgBlur: number
  groundShadow: boolean
  toneMapping: ToneMap

  explode: ExplodeSettings
  section: SectionSettings
  renderStyle: RenderStyle
  xrayOpacity: number
  lineWidth: number

  fileUnit: FileUnit
  upAxis: 'y' | 'z'
  dims: DimSettings
  measures: Measure[]
  annotations: Annotation[]
  annotStyle: AnnotationStyle
  scaleFigure: ScaleFigureSettings
  interaction: Interaction
  pendingMeasure: Anchor | null
  variants: Variant[]
  flows: Flow[]
  flowEditId: string | null
  flowCentered: boolean
  board: BoardSettings
  labels: Label[]
  labelEditId: string | null
  matLib: LibMaterial[]
  matRules: MatRule[]
  /** bumped when an image asset finishes loading */
  assetVersion: number
  /** bumped after a GPU reset so the environment maps are rebuilt */
  gpuEpoch: number

  envLights: EnvLight[]
  lights: SceneLight[]
  /** light being placed by "click a highlight" */
  highlightFor: { kind: 'env' | 'light'; id: string } | null
  imageStyle: ImageStyle
  stylePresets: { id: string; name: string; style: ImageStyle }[]
  dof: DofSettings
  lensShift: { x: number; y: number }
  /** photo behind the product (asset id), used instead of the colour when `on` */
  backplate: { asset: string | null; on: boolean }
  groundReflect: { on: boolean; strength: number; blur: number }

  final: FinalSettings
  /** engine used by "Export image" */
  renderEngine: 'raster' | 'final'
  /** live path-traced preview in the viewport */
  finalPreview: boolean
  /** progress of the live preview (samples) */
  finalStatus: { samples: number; target: number } | null
  /** part of the export frame to render (fractions of the frame), null = all */
  region: { x: number; y: number; w: number; h: number } | null
  queue: QueueSettings
  options: OptionGroup[]
  studios: Studio[]
  photoMatch: PhotoMatch
  animation: AnimationSettings
  /** mesh tools applied to the imported geometry, replayed at every load */
  meshOps: MeshOp[]
  cadQuality: CadQuality
  /** timeline panel open (not saved) */
  timelineOpen: boolean
  animTime: number
  animPlaying: boolean
  animSelected: string | null

  focal: number // mm (35 mm equivalent)
  views: CameraView[]

  aspect: Aspect
  imageSize: number // long edge in px
  transparentCapture: boolean
  video: VideoSettings
  exporting: ExportProgress | null
  viewportSize: { w: number; h: number }

  set: (partial: Partial<State>) => void
  setExplode: (p: Partial<ExplodeSettings>) => void
  setSection: (p: Partial<SectionSettings>) => void
  setVideo: (p: Partial<VideoSettings>) => void
  setUi: (p: Partial<UiPrefs>) => void
  select: (ids: string[], primary?: string | null) => void
  setModel: (model: THREE.Object3D, name: string, parts: Part[]) => void
  bump: () => void
  notify: (kind: 'info' | 'error', text: string, action?: { label: string; run: () => void }) => void
}

let toastTimer: ReturnType<typeof setTimeout> | undefined
let toastAt = 0

export const DEFAULT_EXPLODE: ExplodeSettings = { amount: 0, strength: 1, mode: 'y', level: 0 }
export const DEFAULT_SECTION: SectionSettings = {
  enabled: false,
  axis: 'z',
  position: 0.5,
  flip: false,
  fill: 'part',
  fillColor: '#e11d48',
}
export const DEFAULT_VIDEO: VideoSettings = {
  duration: 8,
  fps: 30,
  quality: 1080,
  format: 'mp4',
  rotate: true,
  degrees: 360,
  lightFollowsCamera: true,
  explode: 'outback',
  sectionSweep: false,
}

export const useStore = create<State>((set) => ({
  model: null,
  modelName: '',
  parts: [],
  triangles: 0,
  selectedId: null,
  selection: [],
  isolated: null,
  gizmo: 'none',
  gizmoSpace: 'world',
  snap: false,
  snapMove: 10,
  snapAngle: 15,
  ui: loadUi(),
  contextMenu: null,
  showShortcuts: false,
  patternFor: null,
  history: { canUndo: false, canRedo: false },
  hoveredId: null,
  dropTargetId: null,
  matVersion: 0,
  loading: false,
  rightTab: 'scene',
  toast: null,
  confirm: null,
  textPrompt: null,
  gpuLost: false,
  envLoading: false,
  hasPrevious: false,
  homeOpen: false,
  paletteOpen: false,
  batchOpen: false,
  projectsVersion: 0,

  envId: 'studio-light',
  customHdr: null,
  customHdrName: '',
  envIntensity: 1,
  envRotation: 0,
  showEnvBackground: true,
  bgColor: '#1c1c20',
  bgBlur: 0.4,
  groundShadow: true,
  toneMapping: 'agx',

  explode: DEFAULT_EXPLODE,
  section: DEFAULT_SECTION,
  renderStyle: 'real',
  xrayOpacity: 0.18,
  lineWidth: 1.5,

  fileUnit: 'm',
  upAxis: 'y',
  dims: { show: false, height: true, width: true, depth: true, unit: 'mm' },
  measures: [],
  annotations: [],
  annotStyle: { mode: 'labels', legend: false, legendPos: 'bl', theme: 'dark', size: 1 },
  scaleFigure: { show: false, height: 1750, side: 'right' },
  interaction: 'select',
  pendingMeasure: null,
  variants: [],
  flows: [],
  flowEditId: null,
  flowCentered: true,
  board: { title: '', subtitle: '', author: '', exploded: true, section: true, mainView: '' },
  labels: [],
  labelEditId: null,
  matLib: [],
  matRules: [],
  assetVersion: 0,
  gpuEpoch: 0,

  envLights: [],
  lights: [],
  highlightFor: null,
  imageStyle: DEFAULT_STYLE,
  stylePresets: [],
  dof: { enabled: false, focus: 5, fStop: 4 },
  lensShift: { x: 0, y: 0 },
  backplate: { asset: null, on: false },
  groundReflect: { on: false, strength: 0.35, blur: 0.3 },

  final: DEFAULT_FINAL,
  renderEngine: 'raster',
  finalPreview: false,
  finalStatus: null,
  region: null,
  options: [],
  studios: [],
  photoMatch: DEFAULT_PHOTO_MATCH,
  meshOps: [],
  cadQuality: 'normal',
  animation: { duration: 8, clips: [] },
  timelineOpen: false,
  animTime: 0,
  animPlaying: false,
  animSelected: null,
  queue: { views: ['current'], variants: ['current'], envs: ['current'], engine: 'raster', template: '{model}_{view}_{variant}_{env}' },

  focal: 50,
  views: [],

  aspect: 'view',
  imageSize: 3840,
  transparentCapture: false,
  video: DEFAULT_VIDEO,
  exporting: null,
  viewportSize: { w: 0, h: 0 },

  set: (partial) => set(partial),
  setExplode: (p) => set((s) => ({ explode: { ...s.explode, ...p } })),
  setSection: (p) => set((s) => ({ section: { ...s.section, ...p } })),
  setVideo: (p) => set((s) => ({ video: { ...s.video, ...p } })),
  setUi: (p) =>
    set((s) => {
      const ui = { ...s.ui, ...p }
      if (p.lang) setLangValue(p.lang)
      saveUi(ui)
      return { ui }
    }),
  select: (ids, primary) => set({ selection: ids, selectedId: primary !== undefined ? primary : (ids[ids.length - 1] ?? null) }),
  setModel: (model, modelName, parts) => {
    let triangles = 0
    for (const p of parts) {
      const g = p.mesh.geometry
      triangles += (g.index ? g.index.count : (g.attributes.position?.count ?? 0)) / 3
    }
    set({ model, modelName, parts, triangles: Math.round(triangles), selectedId: null, selection: [], isolated: null, hoveredId: null })
  },
  bump: () => set((s) => ({ matVersion: s.matVersion + 1 })),
  notify: (kind, text, action) => {
    clearTimeout(toastTimer)
    // a message arriving right after one with a button (e.g. "Cancel" an import) keeps that button
    const cur = useStore.getState().toast
    if (!action && cur?.action && kind === 'info' && Date.now() - toastAt < 2000) {
      text = `${cur.text} — ${text}`
      action = cur.action
    }
    toastAt = Date.now()
    set({ toast: { kind, text, action } })
    toastTimer = setTimeout(() => set({ toast: null }), action ? 15000 : kind === 'error' ? 7000 : 3500)
  },
}))

/** Imperative hooks registered by components living inside the <Canvas>. */
export const viewportApi: {
  ctx?: {
    gl: THREE.WebGLRenderer
    scene: THREE.Scene
    camera: THREE.PerspectiveCamera
    controls: import('three-stdlib').OrbitControls | null
    setFrameloop: (f: 'always' | 'demand' | 'never') => void
  }
  pickAt?: (clientX: number, clientY: number) => Part | null
  /** asks for a new frame (the viewport only renders when something changes) */
  invalidate?: () => void
  /** on-screen 2D overlay (annotations, dimensions) */
  overlay?: HTMLCanvasElement | null
  /** extra objects to include when framing (human scale figure) */
  frameExtras?: THREE.Object3D[]
  frame?: (dir?: THREE.Vector3, instant?: boolean) => void
  goTo?: (position: THREE.Vector3, target: THREE.Vector3, fov?: number, instant?: boolean) => void
  /** camera to restore instead of auto-framing the next loaded model (project restore) */
  pendingCamera?: { position: THREE.Vector3; target: THREE.Vector3; fov: number }
} = {}

/** 35 mm full-frame equivalent: vertical FOV for a 24 mm sensor height */
export const focalToFov = (mm: number) => THREE.MathUtils.radToDeg(2 * Math.atan(12 / mm))
export const fovToFocal = (fov: number) => 12 / Math.tan(THREE.MathUtils.degToRad(fov) / 2)

/** Asks the user to confirm (accessible modal dialog); resolves to true when confirmed. */
export function askConfirm(o: { title: string; text: string; ok: string; cancel?: string; danger?: boolean }): Promise<boolean> {
  return new Promise((resolve) => {
    const prev = useStore.getState().confirm
    prev?.resolve(false)
    useStore.getState().set({
      confirm: {
        ...o,
        resolve: (ok) => {
          useStore.getState().set({ confirm: null })
          resolve(ok)
        },
      },
    })
  })
}

/** Asks the user for a short text (accessible dialog); resolves to null when cancelled. */
export function askText(o: { title: string; value: string; ok: string }): Promise<string | null> {
  return new Promise((resolve) => {
    useStore.getState().textPrompt?.resolve(null)
    useStore.getState().set({
      textPrompt: {
        ...o,
        resolve: (v) => {
          useStore.getState().set({ textPrompt: null })
          resolve(v)
        },
      },
    })
  })
}
