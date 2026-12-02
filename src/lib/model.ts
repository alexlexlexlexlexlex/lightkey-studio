import * as THREE from 'three'
import { createPresetMaterial, ensureUVs, PRESET_NEEDS_UV, toPBR, type PresetId } from './materials'
import { disposeOwnedTextures, finishMaterials } from './surface'
import { realMaterial, setRealMaterial } from './display'
import { rememberOriginalTransforms, rememberOriginalValues } from './nodes'
import { t } from '../i18n'
import type { CadQuality } from '../store'

export interface Part {
  id: string
  name: string
  mesh: THREE.Mesh
}

export const MODEL_EXT = ['glb', 'gltf', 'obj', 'step', 'stp', 'iges', 'igs']
export type FileUnit = 'mm' | 'cm' | 'm' | 'in'
export const MM_PER_UNIT: Record<FileUnit, number> = { mm: 1, cm: 10, m: 1000, in: 25.4 }
export const HDR_EXT = ['hdr', 'exr']

export const ext = (name: string) => name.split('.').pop()?.toLowerCase() ?? ''

let activeUrls: string[] = []

/** Loads a model from dropped files. Companion files (.bin, textures, .mtl) are resolved by file name. */
/** STEP / IGES tessellation: deflection relative to the model size, and angle (radians). */
export const CAD_QUALITY: Record<CadQuality, { linear: number; angular: number }> = {
  coarse: { linear: 0.004, angular: 0.6 },
  normal: { linear: 0.0015, angular: 0.35 },
  fine: { linear: 0.0006, angular: 0.2 },
  ultra: { linear: 0.00025, angular: 0.1 },
}

export async function loadModelFiles(files: File[], opts: { quality?: CadQuality } = {}): Promise<{ object: THREE.Object3D; name: string; unit: FileUnit }> {
  const cad = files.find((f) => ['step', 'stp', 'iges', 'igs'].includes(ext(f.name)))
  if (cad) return { object: await loadCadFile(cad, opts.quality ?? 'normal'), name: cad.name, unit: 'mm' }
  const main = files.find((f) => ['glb', 'gltf'].includes(ext(f.name))) ?? files.find((f) => ext(f.name) === 'obj')
  if (!main) throw new Error(t('Aucun fichier .step, .glb, .gltf ou .obj trouvé.'))

  activeUrls.forEach((u) => URL.revokeObjectURL(u))
  activeUrls = []
  const byName = new Map<string, string>()
  for (const f of files) {
    const url = URL.createObjectURL(f)
    activeUrls.push(url)
    byName.set(f.name.toLowerCase(), url)
  }

  // Only the files given by the user (and data: URIs) are loaded: a model must never make the app
  // contact another site (that would tell its sender when and from where it was opened).
  const blocked = new Set<string>()
  const manager = new THREE.LoadingManager()
  manager.setURLModifier((url) => {
    if (url.startsWith('data:') || url.startsWith('blob:')) return url
    let base = url.split(/[?#]/)[0].split(/[\\/]/).pop() ?? ''
    try {
      base = decodeURIComponent(base)
    } catch {
      /* keep it as is */
    }
    const local = byName.get(base.toLowerCase())
    if (local) return local
    blocked.add(base || url)
    return 'data:,'
  })
  const mainUrl = byName.get(main.name.toLowerCase())!
  const type = ext(main.name)

  if (type === 'obj') {
    const [{ OBJLoader }, { MTLLoader }] = await Promise.all([
      import('three/examples/jsm/loaders/OBJLoader.js'),
      import('three/examples/jsm/loaders/MTLLoader.js'),
    ])
    const loader = new OBJLoader(manager)
    const mtl = files.find((f) => ext(f.name) === 'mtl')
    if (mtl) {
      const materials = await new MTLLoader(manager).loadAsync(byName.get(mtl.name.toLowerCase())!)
      materials.preload()
      loader.setMaterials(materials)
    }
    const object = await loader.loadAsync(mainUrl)
    warnMissing(blocked)
    // Fusion 360 writes OBJ in centimetres
    return { object, name: main.name, unit: 'cm' }
  }

  // loaders are downloaded when a file needs them (smaller start-up)
  const [{ GLTFLoader }, { DRACO_GLTF_CONFIG, DRACOLoader }, { MeshoptDecoder }] = await Promise.all([
    import('three/examples/jsm/loaders/GLTFLoader.js'),
    import('three/examples/jsm/loaders/DRACOLoader.js'),
    import('three/examples/jsm/libs/meshopt_decoder.module.js'),
  ])
  const loader = new GLTFLoader(manager)
  const draco = new DRACOLoader()
  draco.setDecoderPath(DRACO_GLTF_CONFIG) // decoder bundled with the app (works offline, no third-party server)
  loader.setDRACOLoader(draco)
  loader.setMeshoptDecoder(MeshoptDecoder)
  try {
    const gltf = await loader.loadAsync(mainUrl)
    warnMissing(blocked)
    return { object: gltf.scene, name: main.name, unit: 'm' }
  } catch (err) {
    if (blocked.size)
      throw new Error(
        t('{name} : fichiers liés absents ou situés sur un autre site ({list}). Déposez-les avec le modèle ; les adresses externes ne sont jamais chargées.', {
          name: main.name,
          list: [...blocked].slice(0, 4).join(', '),
        }),
      )
    throw new Error(readableLoadError(err, main.name))
  } finally {
    draco.dispose()
  }
}

/** Companion files referenced by the model but not provided (or on another site). */
function warnMissing(blocked: Set<string>) {
  if (!blocked.size) return
  const list = [...blocked].slice(0, 4).join(', ')
  setTimeout(() => notifyMissing(t('Fichiers liés non fournis (textures, .bin…) : {list}. Déposez-les avec le modèle ; les adresses externes ne sont jamais chargées.', { list })), 0)
}
let notifyMissing: (text: string) => void = () => {}
export const onMissingFiles = (f: (text: string) => void) => (notifyMissing = f)

/** Technical loader errors → a message the user can act on. */
export function readableLoadError(err: unknown, name: string) {
  const msg = err instanceof Error ? err.message : String(err)
  if (/JSON content not found|Unexpected token|JSON/i.test(msg)) return t('{name} n’est pas un fichier glTF valide (contenu illisible).', { name })
  if (/Unsupported asset|version/i.test(msg)) return t('{name} : version de glTF non prise en charge (glTF 2.0 attendu).', { name })
  if (/fetch|Failed to load|404/i.test(msg)) return t('{name} : un fichier lié (.bin, texture) est manquant. Déposez-le avec le modèle.', { name })
  return t('{name} est illisible ou endommagé.', { name })
}

/**
 * Checks the geometry of a loaded model: meshes without vertices or with invalid coordinates (NaN,
 * infinity) are removed. Throws when nothing usable is left — the current scene is then kept.
 */
export function validateGeometry(object: THREE.Object3D, name: string) {
  const bad: THREE.Object3D[] = []
  let good = 0
  object.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh && !(o as THREE.Line).isLine && !(o as THREE.Points).isPoints) return
    const pos = mesh.geometry?.attributes?.position
    let ok = !!pos && pos.count > 0
    if (ok) {
      const a = pos.array as ArrayLike<number>
      for (let i = 0; i < a.length; i++) {
        if (!Number.isFinite(a[i])) {
          ok = false
          break
        }
      }
    }
    if (ok && mesh.isMesh) good++
    else bad.push(o)
  })
  for (const o of bad) o.parent?.remove(o)
  if (!good) throw new Error(t('{name} ne contient aucune géométrie exploitable (fichier vide, coupé ou mal formé).', { name }))
  return bad.length
}

/* ---------- STEP / IGES (Fusion 360, SolidWorks...) through OpenCascade in a worker ---------- */

interface OcctMesh {
  name: string
  color?: [number, number, number]
  brep_faces: { first: number; last: number; color: [number, number, number] | null }[]
  attributes: { position: { array: number[] }; normal?: { array: number[] } }
  index: { array: number[] }
}
interface OcctNode {
  name: string
  meshes: number[]
  children: OcctNode[]
}
interface OcctResult {
  ok: boolean
  result?: { success: boolean; root: OcctNode; meshes: OcctMesh[] }
  error?: string
}

/** "Module v3:1" -> "Module" (CAD version / instance suffixes) */
const cleanCadName = (n: string) => n.replace(/\s+v\d+(?=:|$)/i, '').replace(/:\d+$/, '').trim()

/* The converter worker is kept between imports: the 7 MB WebAssembly module is compiled once. */
let cadWorker: Worker | null = null
let cadCancel: (() => void) | null = null
const CAD_TIMEOUT = 15 * 60_000

/** Stops a STEP / IGES conversion in progress. */
export function cancelCadImport() {
  cadCancel?.()
}
export const cadImportRunning = () => !!cadCancel

async function loadCadFile(file: File, quality: CadQuality): Promise<THREE.Object3D> {
  const q = CAD_QUALITY[quality] ?? CAD_QUALITY.normal
  const buffer = await file.arrayBuffer()
  const format = ['iges', 'igs'].includes(ext(file.name)) ? 'iges' : 'step'
  cadWorker ??= new Worker(`${import.meta.env.BASE_URL}occt/worker.js`)
  const worker = cadWorker
  const kill = () => {
    worker.terminate()
    if (cadWorker === worker) cadWorker = null
  }
  let res: OcctResult
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    res = await new Promise<OcctResult>((resolve, reject) => {
      cadCancel = () => {
        kill()
        reject(new Error(t('import annulé')))
      }
      timer = setTimeout(() => {
        kill()
        reject(new Error(t('conversion trop longue (plus de 15 min) : le fichier est peut-être trop lourd ou endommagé')))
      }, CAD_TIMEOUT)
      worker.onmessage = (e) => resolve(e.data as OcctResult)
      worker.onerror = (e) => {
        kill()
        reject(new Error(e.message || t('Le convertisseur STEP a échoué')))
      }
      worker.postMessage(
        {
          format,
          buffer,
          params: {
            linearUnit: 'millimeter',
            linearDeflectionType: 'bounding_box_ratio',
            linearDeflection: q.linear,
            angularDeflection: q.angular,
          },
        },
        [buffer],
      )
    })
  } finally {
    clearTimeout(timer)
    cadCancel = null
  }
  if (!res.ok || !res.result?.success) throw new Error(res.error ?? t('Fichier {f} illisible', { f: format.toUpperCase() }))

  const { root, meshes } = res.result
  const toColor = (c?: [number, number, number] | null) =>
    c ? new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace) : null
  const buildMesh = (m: OcctMesh) => {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(m.attributes.position.array, 3))
    if (m.attributes.normal) geo.setAttribute('normal', new THREE.Float32BufferAttribute(m.attributes.normal.array, 3))
    geo.setIndex(m.index.array)
    if (!m.attributes.normal) geo.computeVertexNormals()
    const base = toColor(m.color) ?? new THREE.Color('#b8bcc4')
    const baseHex = base.getHexString()
    // per-face colours (CAD appearances painted on faces) -> geometry groups
    const faceColors = m.brep_faces.map((f) => toColor(f.color)?.getHexString() ?? baseHex)
    let material: THREE.Material | THREE.Material[]
    if (faceColors.some((c) => c !== baseHex)) {
      const keys = [...new Set(faceColors)]
      material = keys.map((k) => new THREE.MeshStandardMaterial({ color: `#${k}`, roughness: 0.5, metalness: 0.1 }))
      m.brep_faces.forEach((f, i) =>
        geo.addGroup(f.first * 3, (f.last - f.first + 1) * 3, keys.indexOf(faceColors[i])),
      )
    } else {
      material = new THREE.MeshStandardMaterial({ color: base, roughness: 0.5, metalness: 0.1 })
    }
    const mesh = new THREE.Mesh(geo, material)
    mesh.name = cleanCadName(m.name || '')
    return mesh
  }
  const build = (n: OcctNode): THREE.Object3D => {
    const g = new THREE.Group()
    g.name = cleanCadName(n.name || '')
    for (const i of n.meshes) {
      const mesh = buildMesh(meshes[i])
      if (!mesh.name) mesh.name = g.name
      g.add(mesh)
    }
    for (const c of n.children) g.add(build(c))
    // single-body component: give the component name to its body
    if (n.meshes.length === 1 && n.children.length === 0 && g.name) g.children[0].name = g.name
    return g
  }
  const obj = build(root)
  // the assembly root takes the file's name when it has none (no extra "Group" level in the tree)
  obj.name = cleanCadName(root.name || file.name.replace(/\.[^.]+$/, ''))
  return obj
}

export async function loadHdrFile(file: File): Promise<THREE.Texture> {
  const url = URL.createObjectURL(file)
  try {
    const tex =
      ext(file.name) === 'exr'
        ? await new (await import('three/examples/jsm/loaders/EXRLoader.js')).EXRLoader().loadAsync(url)
        : await new (await import('three/examples/jsm/loaders/HDRLoader.js')).HDRLoader().loadAsync(url)
    tex.mapping = THREE.EquirectangularReflectionMapping
    return tex
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * Wraps the loaded object, normalises its size (largest side = 2 units), centres it and
 * puts it on the ground (y = 0). Gives every mesh its own PBR material and a readable name.
 */
export function prepareModel(object: THREE.Object3D): { root: THREE.Group; parts: Part[] } {
  const root = new THREE.Group()
  root.name = t('Modèle')
  root.add(object)
  object.updateMatrixWorld(true)

  const box = new THREE.Box3().setFromObject(object)
  const size = box.getSize(new THREE.Vector3())
  const scale = 2 / (Math.max(size.x, size.y, size.z) || 1)
  const center = box.getCenter(new THREE.Vector3())
  object.position.sub(new THREE.Vector3(center.x, box.min.y, center.z))
  root.scale.setScalar(scale)

  const parts: Part[] = []
  const used = new Map<string, number>()
  object.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(toPBR) : toPBR(mesh.material)
    mesh.userData.originalMaterial = mesh.material
    rememberOriginalValues(mesh)
    const baseName =
      mesh.name || (Array.isArray(mesh.material) ? mesh.material[0]?.name : mesh.material.name) || t('Pièce')
    const n = (used.get(baseName) ?? 0) + 1
    used.set(baseName, n)
    parts.push({ id: mesh.uuid, name: n > 1 ? `${baseName} ${n}` : baseName, mesh })
  })
  rememberOriginalTransforms(object)
  return { root, parts }
}

export function applyPreset(mesh: THREE.Mesh, id: PresetId) {
  if (PRESET_NEEDS_UV.includes(id)) ensureUVs(mesh.geometry)
  const old = realMaterial(mesh)
  setRealMaterial(mesh, createPresetMaterial(id))
  // Dispose only materials we created (keep the original for "reset")
  const olds = Array.isArray(old) ? old : [old]
  const originals = mesh.userData.originalMaterial
  for (const m of olds) {
    const isOriginal = Array.isArray(originals) ? originals.includes(m) : originals === m
    if (!isOriginal) {
      disposeOwnedTextures(m)
      m.dispose()
    }
  }
  finishMaterials(mesh)
}

export function resetMaterial(mesh: THREE.Mesh) {
  const current = realMaterial(mesh)
  const original = mesh.userData.originalMaterial
  if (!original || current === original) return
  ;(Array.isArray(current) ? current : [current]).forEach((m) => {
    disposeOwnedTextures(m)
    m.dispose()
  })
  setRealMaterial(mesh, original)
  finishMaterials(mesh)
}

/* ---------- Demo model: a double-walled insulated bottle ---------- */

/** Closed annular profile (hollow tube with wall thickness) with sharp corners for LatheGeometry. */
function ringProfile(ri: number, ro: number, h: number, y0 = 0) {
  const P = (x: number, y: number) => new THREE.Vector2(x, y0 + y)
  // corners are duplicated so the lathe keeps hard edges
  return [P(ri, 0), P(ro, 0), P(ro, 0), P(ro, h), P(ro, h), P(ri, h), P(ri, h), P(ri, 0)]
}

function tinted(preset: PresetId, color: string, extra: Partial<THREE.MeshPhysicalMaterial> = {}) {
  const m = createPresetMaterial(preset)
  m.color.set(color)
  Object.assign(m, extra)
  return m
}

/** Quarter-circle points from (x0,y0) to (x1,y1), bulging outwards (shoulder of a bottle). */
function shoulder(x0: number, y0: number, x1: number, y1: number, n = 10) {
  const pts: THREE.Vector2[] = []
  for (let i = 1; i <= n; i++) {
    const a = (i / n) * (Math.PI / 2)
    pts.push(new THREE.Vector2(x1 + (x0 - x1) * Math.cos(a), y0 + (y1 - y0) * Math.sin(a)))
  }
  return pts
}

/** Closed wall profile of a bottle shell (outer skin, neck, inner skin), counter-clockwise. */
function shellProfile(o: { rOut: number; rIn: number; bottom: number; base: number; body: number; neckOut: number; neckIn: number; top: number; neckY: number }) {
  const V = (x: number, y: number) => new THREE.Vector2(x, y)
  return [
    V(0, o.base),
    V(o.rOut - 0.003, o.base),
    V(o.rOut, o.base + 0.003),
    V(o.rOut, o.body),
    ...shoulder(o.rOut, o.body, o.neckOut, o.neckY),
    V(o.neckOut, o.top),
    V(o.neckIn, o.top),
    V(o.neckIn, o.neckY),
    // inner skin runs parallel to the outer one, travelled downwards
    ...shoulder(o.rIn, o.body - 0.002, o.neckIn, o.neckY).reverse(),
    V(o.rIn, o.body - 0.002),
    V(o.rIn, o.bottom),
    V(0, o.bottom),
  ]
}

export function createDemoModel(): THREE.Object3D {
  const root = new THREE.Group()
  root.name = 'Gourde isotherme'
  root.userData.i18n = root.name
  root.userData.demo = true

  const mesh = (name: string, geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D) => {
    const m = new THREE.Mesh(geo, mat)
    m.name = name
    m.userData.i18n = name
    parent.add(m)
    return m
  }
  const group = (name: string, parent: THREE.Object3D, y = 0) => {
    const g = new THREE.Group()
    g.name = name
    g.userData.i18n = name
    g.position.y = y
    parent.add(g)
    return g
  }
  // exploded-view offsets are in normalised scene units (the model is scaled to 2 units tall)
  const offset = (o: THREE.Object3D, x: number, y: number, z: number) => (o.userData.explode = { offset: [x, y, z], fixed: false })

  // dimensions in metres
  const PAD = 0.003

  // --- body: outer skin, vacuum gap, inner stainless skin, liquid, sleeve, foot pad
  const body = group('Corps', root)
  mesh(
    'Paroi extérieure',
    new THREE.LatheGeometry(
      shellProfile({ rOut: 0.04, rIn: 0.0375, base: PAD, bottom: PAD + 0.0035, body: 0.215, neckOut: 0.027, neckIn: 0.0245, top: 0.248, neckY: 0.236 }),
      96,
    ),
    createPresetMaterial('powder-ral'),
    body,
  )
  const inner = mesh(
    'Paroi intérieure',
    new THREE.LatheGeometry(
      shellProfile({ rOut: 0.035, rIn: 0.0335, base: PAD + 0.008, bottom: PAD + 0.0095, body: 0.209, neckOut: 0.0245, neckIn: 0.0225, top: 0.246, neckY: 0.231 }),
      96,
    ),
    createPresetMaterial('brushed'),
    body,
  )
  offset(inner, 0.85, 0, 0)
  const liquid = mesh(
    'Liquide',
    new THREE.CylinderGeometry(0.033, 0.033, 0.15, 64),
    tinted('glass', '#ffffff', { attenuationColor: new THREE.Color('#2f8fd8'), attenuationDistance: 0.04, thickness: 0.02 }),
    body,
  )
  liquid.position.y = PAD + 0.0095 + 0.075
  offset(liquid, 0.85, 0, 0)
  const sleeve = mesh('Manchon', new THREE.LatheGeometry(ringProfile(0.0402, 0.0428, 0.07, 0.03), 96), tinted('rubber', '#b4532a', { roughness: 0.8 }), body)
  offset(sleeve, -0.75, 0, 0)
  const pad = mesh('Patin', new THREE.CylinderGeometry(0.036, 0.036, PAD, 64), createPresetMaterial('rubber'), body)
  pad.position.y = PAD / 2
  offset(pad, 0, -0.25, 0)

  // --- lid: cap, gasket, handle, straw
  const lid = group('Bouchon', root)
  const capPts = [
    new THREE.Vector2(0, 0.268),
    new THREE.Vector2(0.0265, 0.268),
    new THREE.Vector2(0.0265, 0.268),
    new THREE.Vector2(0.0265, 0.243),
    new THREE.Vector2(0.0265, 0.243),
    new THREE.Vector2(0.03, 0.243),
    new THREE.Vector2(0.03, 0.243),
    new THREE.Vector2(0.03, 0.27),
    ...shoulder(0.03, 0.27, 0.025, 0.276, 6),
    new THREE.Vector2(0, 0.276),
  ]
  mesh('Capuchon', new THREE.LatheGeometry(capPts, 96), createPresetMaterial('aluminium'), lid)
  const gasket = mesh('Joint', new THREE.TorusGeometry(0.0245, 0.0016, 12, 64), createPresetMaterial('rubber'), lid)
  gasket.rotation.x = Math.PI / 2
  gasket.position.y = 0.2475
  offset(gasket, 0, -0.18, 0)
  const handle = mesh('Poignée', new THREE.TorusGeometry(0.016, 0.0038, 14, 48, Math.PI), tinted('plastic-matte', '#1f2328'), lid)
  handle.position.y = 0.2755
  const straw = mesh('Paille', new THREE.CylinderGeometry(0.0035, 0.0035, 0.24, 24), tinted('plastic-gloss', '#e5e7eb'), lid)
  straw.position.set(0.012, 0.03 + 0.12, 0)
  offset(straw, 0.45, 0.25, 0)

  return root
}

/** Names of the demo model in the interface language (French names are the translation keys). */
export function localizeNames(root: THREE.Object3D) {
  root.traverse((o) => {
    if (typeof o.userData.i18n === 'string') o.name = t(o.userData.i18n)
  })
}
