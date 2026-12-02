import { DEFAULT_STYLE, useStore } from '../store'
import { PRESET_BY_ID } from './materials'
import { MAP_SLOTS, DEFAULT_MAPPING } from './surface'
import { COLOR_PARAMS, NUM_PARAMS, type MaterialJSON, type TransformJSON } from './nodes'
import { SETTINGS_KEYS, type DocJSON, type DupJSON, type NodeJSON, type Settings } from './doc'

/**
 * Validation of everything that comes from outside the running app: .lightkey projects, .lkmat
 * libraries, the auto-save and studio "looks". A malformed or hostile file must never be able to
 * crash the interface or poison the auto-save, so every value is checked against the shape of the
 * app's own defaults: wrong types fall back to the default, unknown enum values are rejected,
 * numbers must be finite, colours must be #rrggbb, text is length-limited.
 */

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const HEX = /^#[0-9a-f]{6}$/i
export const isHex = (v: unknown): v is string => typeof v === 'string' && HEX.test(v)
const MAX_TEXT = 5000
const MAX_ITEMS = 5000

const ANCHOR = { node: 0, p: [0, 0, 0], n: [0, 1, 0] }
const CAMERA = { position: [0, 0, 5], target: [0, 0, 0], fov: 40 }

/* ---------------- enums (path without indices → allowed values) ---------------- */

const ENUMS: Record<string, readonly string[]> = {
  envId: ['studio-light', 'studio-dark', 'studio-soft', 'studio-packshot', 'studio-packshot-dark', 'studio-jewel', 'window', 'outdoor', 'custom'],
  toneMapping: ['aces', 'agx', 'neutral'],
  renderStyle: ['real', 'clay', 'illustration', 'line'],
  aspect: ['view', 'photo', '16:9', '4:3', '1:1', '4:5', '9:16', 'a4'],
  fileUnit: ['mm', 'cm', 'm', 'in'],
  upAxis: ['y', 'z'],
  renderEngine: ['raster', 'final'],
  'explode.mode': ['y', 'radial', 'x', 'z'],
  'section.axis': ['x', 'y', 'z'],
  'section.fill': ['part', 'hatch', 'solid'],
  'video.format': ['mp4', 'webm', 'png'],
  'video.explode': ['none', 'out', 'outback'],
  'video.source': ['turntable', 'timeline'],
  'dims.unit': ['mm', 'cm', 'm'],
  'annotStyle.mode': ['labels', 'numbers'],
  'annotStyle.legendPos': ['bl', 'br', 'tl', 'tr'],
  'annotStyle.theme': ['dark', 'light'],
  'scaleFigure.side': ['left', 'right'],
  'final.floor': ['auto', 'sweep', 'none'],
  'queue.engine': ['raster', 'final'],
  'envLights.shape': ['rect', 'circle', 'ring'],
  'lights.type': ['spot', 'point', 'area'],
  'options.kind': ['parts', 'material'],
  'animation.clips.kind': ['move', 'rotate', 'fade', 'explode', 'section', 'orbit', 'dolly', 'view', 'focus', 'light', 'studio'],
  'animation.clips.ease': ['linear', 'ease', 'in', 'out', 'bounce', 'hold'],
  'animation.clips.axis': ['x', 'y', 'z'],
  cadQuality: ['coarse', 'normal', 'fine', 'ultra'],
}

/* ---------------- templates for list items, nullable and optional fields ---------------- */

const MATERIAL = { edited: false, color: '#ffffff', roughness: 0.5, metalness: 0 }

/** Template of the items of a list (path without indices). */
const ITEMS: Record<string, unknown> = {
  views: { id: '', name: '', ...CAMERA },
  measures: { id: '', a: ANCHOR, b: ANCHOR },
  annotations: { id: '', anchor: ANCHOR, text: '' },
  variants: { id: '', name: '', nodes: [] },
  'variants.nodes': { i: 0 },
  flows: { id: '', name: '', points: [], color: '#38bdf8', speed: 1, diameter: 10, through: false, drip: false },
  'flows.points': ANCHOR,
  labels: { id: '', name: '', asset: '', anchor: null, size: 50, rotation: 0, opacity: 1, roughness: 0.5 },
  matLib: { id: '', name: '', mat: MATERIAL },
  matRules: { id: '', pattern: '', target: '' },
  envLights: { id: '', name: '', shape: 'rect', color: '#ffffff', intensity: 1, width: 1, height: 1, azimuth: 0, elevation: 30, on: true },
  lights: { id: '', name: '', type: 'spot', color: '#ffffff', intensity: 1, azimuth: 0, elevation: 30, distance: 3, size: 1, angle: 30, softness: 0.5, shadow: true, on: true },
  stylePresets: { id: '', name: '', style: DEFAULT_STYLE },
  options: { id: '', name: '', kind: 'parts', targets: [], choices: [], current: null },
  'options.targets': 0,
  'options.choices': { id: '', name: '' },
  'options.choices.nodes': 0,
  studios: { id: '', name: '', camera: CAMERA, look: {}, choices: {} },
  'animation.clips': { id: '', kind: 'move', start: 0, duration: 1, ease: 'ease' },
  'animation.clips.nodes': 0,
  'queue.views': '',
  'queue.variants': '',
  'queue.envs': '',
}
/** Fields whose default is null: template of the non-null value. */
const NULLABLE: Record<string, unknown> = {
  region: { x: 0, y: 0, w: 1, h: 1 },
  'labels.anchor': ANCHOR,
  'options.current': '',
  'photoMatch.exifFocal': 0,
  'backplate.asset': '',
}
/** Optional fields (absent from the defaults). */
const OPTIONAL: Record<string, unknown> = {
  'views.style': DEFAULT_STYLE,
  'views.dof': { enabled: false, focus: 5, fStop: 4 },
  'views.shift': { x: 0, y: 0 },
  'video.source': 'turntable',
  'video.motionBlur': 0,
  'final.autoWhite': false,
  'final.aiDenoise': true,
  'options.choices.nodes': [],
  'animation.clips.nodes': [],
  'animation.clips.vec': [0, 0, 0],
  'animation.clips.reverse': false,
  'animation.clips.axis': 'y',
  'animation.clips.angle': 0,
  'animation.clips.from': 0,
  'animation.clips.to': 0,
  'animation.clips.viewId': '',
  'animation.clips.studioId': '',
  'animation.clips.label': '',
}
/** Allowed ranges of numbers (a file could otherwise ask for a 100 000 px render or 10⁹ samples). */
const RANGES: Record<string, [number, number]> = {
  imageSize: [64, 16384],
  envIntensity: [0, 100],
  envRotation: [-3600, 3600],
  bgBlur: [0, 1],
  focal: [5, 5000],
  xrayOpacity: [0, 1],
  lineWidth: [0, 20],
  'explode.amount': [0, 1],
  'explode.strength': [0, 20],
  'explode.level': [0, 50],
  'section.position': [-1, 2],
  'video.duration': [0.5, 600],
  'video.fps': [1, 120],
  'video.quality': [120, 4320],
  'video.degrees': [-3600, 3600],
  'video.motionBlur': [0, 16],
  'final.samples': [1, 100000],
  'final.bounces': [1, 64],
  'final.transmissive': [0, 64],
  'final.timeLimit': [0, 86400],
  'final.denoise': [0, 1],
  'final.glossyFilter': [0, 1],
  'annotStyle.size': [0.2, 5],
  'scaleFigure.height': [100, 5000],
  'dof.fStop': [0.5, 64],
  'animation.duration': [1, 120],
  'animation.clips.start': [0, 120],
  'animation.clips.duration': [0, 120],
  'lights.intensity': [0, 1000],
  'envLights.intensity': [0, 1000],
  'flows.speed': [0, 100],
  'flows.diameter': [0, 10000],
  'labels.size': [0, 100000],
  'labels.opacity': [0, 1],
}

/** Special handlers for fields that are not plain shapes. */
const CUSTOM: Record<string, (v: unknown) => unknown> = {
  'matLib.mat': (v) => cleanMaterial(v) ?? { ...MATERIAL },
  'options.choices.mat': (v) => cleanMaterial(v) ?? undefined,
  'variants.nodes.material': (v) => cleanMaterial(v) ?? undefined,
  'studios.look': (v) => cleanSettings(v),
  'studios.choices': (v) => (isObj(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x === 'string')) : {}),
  'matRules.pattern': (v) => (typeof v === 'string' ? v.slice(0, 200) : ''),
  meshOps: (v) => cleanMeshOps(v),
}

/* ---------------- generic shape check ---------------- */

const DROP = Symbol('drop')

function clean(value: unknown, def: unknown, path: string): unknown {
  const custom = CUSTOM[path]
  if (custom) return custom(value)
  if (def === null) {
    if (value === null || value === undefined) return null
    const tpl = NULLABLE[path]
    if (tpl === undefined) return null
    const out = clean(value, tpl, path)
    return out === DROP ? null : out
  }
  switch (typeof def) {
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return def
      const r = RANGES[path]
      return r ? Math.min(r[1], Math.max(r[0], value)) : value
    }
    case 'boolean':
      return typeof value === 'boolean' ? value : def
    case 'string': {
      if (typeof value !== 'string') return def
      const allowed = ENUMS[path]
      if (allowed) return allowed.includes(value) ? value : def
      if (HEX.test(def)) return HEX.test(value) ? value : def
      return value.slice(0, MAX_TEXT)
    }
  }
  if (Array.isArray(def)) {
    if (!Array.isArray(value)) return def
    const tpl = ITEMS[path]
    // fixed-size tuples: [x, y, z], [[x, y], [x, y]]…
    if (tpl === undefined && def.length && def.every((x) => typeof x === 'number' || Array.isArray(x))) {
      if (value.length !== def.length) return def
      const out = value.map((x, i) => clean(x, def[i], path))
      return out.includes(DROP) ? def : out
    }
    const item = tpl ?? def[0]
    if (item === undefined) return []
    return value
      .slice(0, MAX_ITEMS)
      .map((x) => (isObj(item) && !isObj(x) ? DROP : clean(x, item, path)))
      .filter((x) => x !== DROP)
  }
  if (isObj(def)) {
    if (!isObj(value)) return def
    const out: Obj = {}
    for (const [k, d] of Object.entries(def)) {
      const v = clean(value[k], d, `${path ? path + '.' : ''}${k}`)
      if (v !== undefined && v !== DROP) out[k] = v
    }
    // optional fields
    for (const [k, v] of Object.entries(value)) {
      if (k in def || v === undefined) continue
      const p = `${path ? path + '.' : ''}${k}`
      const tpl = OPTIONAL[p]
      const custom = CUSTOM[p]
      if (custom) {
        const c = custom(v)
        if (c !== undefined) out[k] = c
      } else if (tpl !== undefined) out[k] = clean(v, tpl, p)
    }
    return out
  }
  return def
}

/* ---------------- public API ---------------- */

/** Settings from a file: only known keys, each checked against the app's defaults. */
export function cleanSettings(raw: unknown): Partial<Settings> {
  if (!isObj(raw)) return {}
  const defaults = useStore.getInitialState()
  const out: Obj = {}
  for (const k of SETTINGS_KEYS) {
    if (!(k in raw)) continue
    out[k] = clean(raw[k], defaults[k], k)
  }
  return out as Partial<Settings>
}

/** A material state from a file, or null when it is unusable. */
export function cleanMaterial(raw: unknown): MaterialJSON | null {
  if (!isObj(raw)) return null
  const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined)
  if (!isHex(raw.color) && raw.preset === undefined) return null
  const m: MaterialJSON = {
    edited: raw.edited === true,
    color: isHex(raw.color) ? raw.color : '#ffffff',
    roughness: num(raw.roughness, 0, 1) ?? 0.5,
    metalness: num(raw.metalness, 0, 1) ?? 0,
  }
  if (typeof raw.preset === 'string' && raw.preset in PRESET_BY_ID) m.preset = raw.preset as MaterialJSON['preset']
  const opt = { transmission: num(raw.transmission, 0, 1), ior: num(raw.ior, 1, 3), clearcoat: num(raw.clearcoat, 0, 1), normalScale: num(raw.normalScale, -10, 10) }
  for (const [k, v] of Object.entries(opt)) if (v !== undefined) (m as unknown as Obj)[k] = v
  if (typeof raw.ral === 'string') m.ral = raw.ral.slice(0, 40)
  if (typeof raw.name === 'string') m.name = raw.name.slice(0, 200)
  if (typeof raw.lib === 'string') m.lib = raw.lib.slice(0, 80)
  if (isObj(raw.p)) {
    const p: Obj = {}
    for (const k of NUM_PARAMS) {
      const v = raw.p[k]
      if (v === null || (typeof v === 'number' && Number.isFinite(v))) p[k] = v
    }
    m.p = p as MaterialJSON['p']
  }
  if (isObj(raw.c)) {
    const c: Obj = {}
    for (const k of COLOR_PARAMS) if (isHex(raw.c[k])) c[k] = raw.c[k]
    m.c = c as MaterialJSON['c']
  }
  if (isObj(raw.maps)) {
    const maps: Obj = {}
    for (const k of MAP_SLOTS) {
      const v = raw.maps[k]
      if (v === null || typeof v === 'string') maps[k] = v
    }
    m.maps = maps as MaterialJSON['maps']
  }
  if (isObj(raw.mapping)) {
    const mp = clean(raw.mapping, DEFAULT_MAPPING, 'mapping') as Obj
    if (!['uv', 'box', 'planar', 'cylindrical', 'spherical'].includes(mp.mode as string)) mp.mode = DEFAULT_MAPPING.mode
    if (!['x', 'y', 'z'].includes(mp.axis as string)) mp.axis = DEFAULT_MAPPING.axis
    m.mapping = mp as unknown as MaterialJSON['mapping']
  }
  const flakes = num(raw.flakes, 0, 1)
  if (flakes !== undefined) {
    m.flakes = flakes
    m.flakeSize = num(raw.flakeSize, 0.001, 100) ?? 1
  }
  return m
}

const TRANSFORM = { p: [0, 0, 0], q: [0, 0, 0, 1], s: [1, 1, 1] }
const cleanTransform = (v: unknown) => (isObj(v) ? (clean(v, TRANSFORM, 'transform') as unknown as TransformJSON) : undefined)
const index = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 1e7 ? v : null)

/** Per-node data (materials, positions, visibility…) from a file. */
export function cleanDoc(nodes: unknown, dups: unknown): Pick<DocJSON, 'nodes' | 'dups'> {
  const outNodes: NodeJSON[] = []
  for (const raw of Array.isArray(nodes) ? nodes.slice(0, 200000) : []) {
    if (!isObj(raw)) continue
    const i = index(raw.i)
    if (i === null) continue
    const n: NodeJSON = { i }
    if (isObj(raw.explode)) n.explode = clean(raw.explode, { offset: [0, 0, 0], fixed: false }, 'explode') as NodeJSON['explode']
    if (raw.sectionMode === 'cap' || raw.sectionMode === 'cut' || raw.sectionMode === 'exclude') n.sectionMode = raw.sectionMode
    const mat = cleanMaterial(raw.material)
    if (mat) n.material = mat
    if (raw.hidden === true) n.hidden = true
    if (raw.ghost === true) n.ghost = true
    if (typeof raw.name === 'string') n.name = raw.name.slice(0, 200)
    const tf = raw.t !== undefined ? cleanTransform(raw.t) : undefined
    if (tf) n.t = tf
    outNodes.push(n)
  }
  const outDups: DupJSON[] = []
  for (const raw of Array.isArray(dups) ? dups.slice(0, 10000) : []) {
    if (!isObj(raw)) continue
    const src = index(raw.src)
    const tf = cleanTransform(raw.t)
    if (src !== null && tf) outDups.push({ src, t: tf })
  }
  return { nodes: outNodes, dups: outDups }
}

/** Library items (.lkmat): materials and rules. */
export function cleanLibrary(materials: unknown, rules: unknown) {
  const s = cleanSettings({ matLib: materials, matRules: rules })
  return { materials: s.matLib ?? [], rules: (s.matRules ?? []).filter((r) => r.pattern.trim() && /^(preset|lib):/.test(r.target)) }
}

/** Camera of a project file. */
export function cleanCamera(raw: unknown): { position: number[]; target: number[]; fov: number } | null {
  if (!isObj(raw)) return null
  const c = clean(raw, CAMERA, 'camera') as { position: number[]; target: number[]; fov: number }
  return { ...c, fov: Math.min(170, Math.max(1, c.fov)) }
}

/** Mesh-tool operations from a file: known kinds, valid node indices and parameters. */
function cleanMeshOps(raw: unknown) {
  const out: unknown[] = []
  for (const o of Array.isArray(raw) ? raw.slice(0, 500) : []) {
    if (!isObj(o)) continue
    const nodes = Array.isArray(o.nodes) ? o.nodes.filter((i) => index(i) !== null).slice(0, 100000) : []
    const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d)
    switch (o.kind) {
      case 'smooth':
        out.push({ kind: 'smooth', nodes, angle: num(o.angle, 0, 180, 35) })
        break
      case 'simplify':
        out.push({ kind: 'simplify', nodes, ratio: num(o.ratio, 0.01, 1, 0.5) })
        break
      case 'flip':
      case 'close':
      case 'unwrap':
        out.push({ kind: o.kind, nodes })
        break
      case 'split':
        if (index(o.node) !== null) out.push({ kind: 'split', node: o.node })
        break
    }
  }
  return out
}
