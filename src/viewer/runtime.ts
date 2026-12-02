/**
 * Runtime of the stand-alone web viewer / configurator exported by Lightkey Studio.
 *
 * Built separately (vite.viewer.config.ts) into one self-contained script that is inlined in every
 * exported .html file: three.js is bundled, nothing is loaded from another site. The export writes
 * the model (GLB, base64), the settings (JSON with "<" escaped) and, for the outdoor environment,
 * the HDRI into <script> data blocks that this code reads — no exported text is ever executed.
 */
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js'

interface Mat {
  color: string
  roughness: number
  metalness: number
  transmission: number
  ior: number
  clearcoat: number
  clearcoatRoughness: number
  sheen: number
  sheenColor: string
  iridescence: number
  opacity: number
  thickness: number
  attenuationColor: string
  attenuationDistance: number | null
  emissive: string
  emissiveIntensity: number
}
interface Cam {
  name?: string
  position: number[]
  target: number[]
  fov: number
}
interface Data {
  title: string
  env: string
  intensity: number
  rotation: number
  bg: string | null
  blur: number
  tone: string
  camera: Cam
  annotations: { n: number; text: string }[]
  explode: boolean
  hidden: number[]
  options: { name: string; kind: 'parts' | 'material'; targets: number[]; current: number; choices: { name: string; nodes: number[]; mat: Mat | null }[] }[]
  variants: { name: string; nodes: { i: number; hidden: boolean; mat: Mat | null }[] }[]
  views: Cam[]
  txt: Record<string, string>
}

const $ = (id: string) => document.getElementById(id)
const DATA = JSON.parse($('data')!.textContent!) as Data
const TXT = DATA.txt
const HEX = /^#[0-9a-f]{6}$/i
const colour = (c: unknown, fallback: string) => (typeof c === 'string' && HEX.test(c) ? c : fallback)
const b64 = (id: string) => {
  const el = $(id)
  if (!el) return null
  const bin = atob(el.textContent!.trim())
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

const renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
renderer.setSize(innerWidth, innerHeight)
renderer.localClippingEnabled = true
renderer.toneMapping = ({ agx: THREE.AgXToneMapping, aces: THREE.ACESFilmicToneMapping, neutral: THREE.NeutralToneMapping } as Record<string, THREE.ToneMapping>)[DATA.tone] ?? THREE.AgXToneMapping
document.body.prepend(renderer.domElement)
const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(DATA.camera.fov, innerWidth / innerHeight, 0.01, 1000)
const controls = new OrbitControls(camera, renderer.domElement)
controls.enableDamping = true
let fly: { p0: THREE.Vector3; p1: THREE.Vector3; t0: THREE.Vector3; t1: THREE.Vector3; f0: number; f1: number; k: number } | null = null
const home = () => {
  fly = null
  camera.position.fromArray(DATA.camera.position)
  controls.target.fromArray(DATA.camera.target)
  camera.fov = DATA.camera.fov
  camera.updateProjectionMatrix()
  controls.update()
}
home()

/* ---------------- lighting: the app's studio set-ups ---------------- */

const pmrem = new THREE.PMREMGenerator(renderer)
function studio(dark: boolean) {
  const s = new THREE.Scene()
  s.background = new THREE.Color(dark ? '#030304' : '#b9bcc2')
  const panel = (i: number, pos: [number, number, number], sc: [number, number], color = '#ffffff') => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(i), side: THREE.DoubleSide }))
    m.position.set(...pos)
    m.scale.set(sc[0], sc[1], 1)
    m.lookAt(0, 0, 0)
    s.add(m)
  }
  if (dark) {
    panel(1.6, [0, 6, 0], [4, 4])
    panel(6, [-4.5, 1.5, -1.5], [0.6, 8])
    panel(6, [4.5, 1.5, -1.5], [0.6, 8])
    panel(0.6, [0, 1, 6], [6, 2])
    panel(3, [0, 3, -7], [2.5, 2.5])
  } else {
    panel(2.4, [0, 6, 0], [10, 10])
    panel(2.2, [-6, 1.5, 1], [2.5, 12])
    panel(2.2, [6, 1.5, 1], [2.5, 12])
    panel(1.6, [3, 2.5, 6], [5, 3])
    panel(1, [0, 2, -8], [16, 6])
    panel(0.5, [0, -5, 0], [14, 14], '#e8e4dc')
  }
  return pmrem.fromScene(s, 0.02).texture
}
async function environment(): Promise<THREE.Texture> {
  const hdr = DATA.env === 'outdoor' ? b64('hdr') : null
  if (hdr) {
    const url = URL.createObjectURL(new Blob([hdr as BlobPart]))
    try {
      const t = await new HDRLoader().loadAsync(url)
      t.mapping = THREE.EquirectangularReflectionMapping
      return t
    } catch {
      /* fall back to the studio */
    } finally {
      URL.revokeObjectURL(url)
    }
  }
  return studio(DATA.env === 'studio-dark' || DATA.env === 'studio-jewel' || DATA.env === 'studio-packshot-dark')
}
void environment().then((env) => {
  scene.environment = env
  scene.background = DATA.bg ? new THREE.Color(colour(DATA.bg, '#1c1c20')) : env
  scene.backgroundBlurriness = DATA.blur
  scene.environmentIntensity = DATA.intensity
  scene.backgroundIntensity = DATA.bg ? 1 : DATA.intensity
  scene.environmentRotation.y = scene.backgroundRotation.y = THREE.MathUtils.degToRad(DATA.rotation)
})

// soft ground shadow
const sh = document.createElement('canvas')
sh.width = sh.height = 128
{
  const g = sh.getContext('2d')!
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  grd.addColorStop(0, 'rgba(0,0,0,.45)')
  grd.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = grd
  g.fillRect(0, 0, 128, 128)
}
const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sh), transparent: true, depthWrite: false }))
shadow.rotation.x = -Math.PI / 2
shadow.position.y = 0.001
scene.add(shadow)

/* ---------------- model ---------------- */

const nodes = new Map<number, THREE.Object3D>()
const meshes: THREE.Mesh[] = []
const modelBox = new THREE.Box3()
const exploding: { o: THREE.Object3D; rest: THREE.Vector3; d: THREE.Vector3 }[] = []
const labels: { o: THREE.Object3D; el: HTMLElement }[] = []
let root: THREE.Object3D | null = null

new GLTFLoader().parse(
  b64('glb')!.buffer as ArrayBuffer,
  '',
  (gltf) => {
    root = gltf.scene
    scene.add(root)
    root.traverse((o) => {
      if (o.userData.lightkeyExplode) exploding.push({ o, rest: o.position.clone(), d: new THREE.Vector3().fromArray(o.userData.lightkeyExplode) })
      if (o.userData.lightkeyAnnotation) {
        const a = DATA.annotations.find((x) => x.n === o.userData.lightkeyAnnotation)
        if (!a) return
        const el = document.createElement('div')
        el.className = 'lbl'
        const b = document.createElement('b')
        b.textContent = String(a.n)
        const span = document.createElement('span')
        span.textContent = a.text
        el.append(b, span)
        document.body.appendChild(el)
        labels.push({ o, el })
      }
      if (o.userData.lightkeyNode !== undefined) nodes.set(o.userData.lightkeyNode, o)
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh)
    })
    for (const i of DATA.hidden) {
      const n = nodes.get(i)
      if (n) n.visible = false
    }
    buildSide()
    const box = new THREE.Box3().setFromObject(root)
    const size = box.getSize(new THREE.Vector3())
    modelBox.copy(box)
    shadow.scale.set(size.x * 1.8 + 0.2, size.z * 1.8 + 0.2, 1)
    shadow.position.x = (box.min.x + box.max.x) / 2
    shadow.position.z = (box.min.z + box.max.z) / 2
    $('loading')?.remove()
  },
  (e) => {
    $('loading')!.textContent = TXT.error + ' ' + (e instanceof Error ? e.message : String(e))
  },
)

/* ---------------- configuration: options, variants, views ---------------- */

function makeMat(m: Mat, old: THREE.Material) {
  const p = new THREE.MeshPhysicalMaterial({
    color: colour(m.color, '#ffffff'),
    roughness: m.roughness,
    metalness: m.metalness,
    transmission: m.transmission,
    ior: m.ior,
    clearcoat: m.clearcoat,
    clearcoatRoughness: m.clearcoatRoughness,
    sheen: m.sheen,
    sheenColor: colour(m.sheenColor, '#000000'),
    iridescence: m.iridescence,
    opacity: m.opacity,
    transparent: m.opacity < 1,
    thickness: m.thickness,
    attenuationColor: colour(m.attenuationColor, '#ffffff'),
    attenuationDistance: m.attenuationDistance === null ? Infinity : m.attenuationDistance,
    emissive: colour(m.emissive, '#000000'),
    emissiveIntensity: m.emissiveIntensity,
  })
  p.side = old.side
  p.clippingPlanes = old.clippingPlanes
  return p
}
function setMat(i: number, m: Mat | null) {
  const n = nodes.get(i)
  if (!n || !m) return
  n.traverse((x) => {
    const mesh = x as THREE.Mesh
    if (mesh.isMesh && !mesh.userData.cap) mesh.material = Array.isArray(mesh.material) ? mesh.material.map((o) => makeMat(m, o)) : makeMat(m, mesh.material)
  })
  if (sectionOn) updateSection()
}
function chooseOption(g: Data['options'][number], ci: number) {
  const c = g.choices[ci]
  if (!c) return
  g.current = ci
  if (g.kind === 'parts') {
    const shown = new Set(c.nodes)
    for (const o of g.choices)
      for (const i of o.nodes) {
        const n = nodes.get(i)
        if (n) n.visible = shown.has(i)
      }
  } else for (const i of g.targets) setMat(i, c.mat)
}
function applyVariant(v: Data['variants'][number]) {
  for (const n of v.nodes) {
    const o = nodes.get(n.i)
    if (!o) continue
    o.visible = !n.hidden
    if (n.mat) setMat(n.i, n.mat)
  }
}
function goTo(v: Cam) {
  fly = { p0: camera.position.clone(), p1: new THREE.Vector3().fromArray(v.position), t0: controls.target.clone(), t1: new THREE.Vector3().fromArray(v.target), f0: camera.fov, f1: v.fov, k: 0 }
}

/* ---------------- section with filled caps (stencil) ---------------- */

const plane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0)
let sectionOn = false
let axis: 'x' | 'y' | 'z' = 'z'
let cut = 0.5
const caps: THREE.Object3D[] = []
function clearCaps() {
  for (const c of caps) c.parent?.remove(c)
  caps.length = 0
}
/** For every visible mesh: back faces add to the stencil, front faces remove; the cap plane is drawn where it is not 0. */
function buildCaps() {
  clearCaps()
  const size = modelBox.getSize(new THREE.Vector3()).length() * 2 + 1
  meshes.slice(0, 400).forEach((mesh, k) => {
    const base = { depthWrite: false, depthTest: false, colorWrite: false, stencilWrite: true, stencilFunc: THREE.AlwaysStencilFunc, clippingPlanes: [plane] }
    const back = new THREE.MeshBasicMaterial({ ...base, side: THREE.BackSide, stencilFail: THREE.IncrementWrapStencilOp, stencilZFail: THREE.IncrementWrapStencilOp, stencilZPass: THREE.IncrementWrapStencilOp })
    const front = new THREE.MeshBasicMaterial({ ...base, side: THREE.FrontSide, stencilFail: THREE.DecrementWrapStencilOp, stencilZFail: THREE.DecrementWrapStencilOp, stencilZPass: THREE.DecrementWrapStencilOp })
    const order = 1 + k * 3
    for (const [m, o] of [
      [back, order],
      [front, order + 1],
    ] as const) {
      const s = new THREE.Mesh(mesh.geometry, m)
      s.renderOrder = o
      s.userData.cap = true
      s.raycast = () => {}
      mesh.add(s)
      caps.push(s)
    }
    const src = [mesh.material].flat()[0] as THREE.MeshStandardMaterial
    const capMat = new THREE.MeshStandardMaterial({
      color: src.color ?? new THREE.Color('#cccccc'),
      roughness: 0.8,
      metalness: 0,
      stencilWrite: true,
      stencilRef: 0,
      stencilFunc: THREE.NotEqualStencilFunc,
      stencilFail: THREE.ReplaceStencilOp,
      stencilZFail: THREE.ReplaceStencilOp,
      stencilZPass: THREE.ReplaceStencilOp,
    })
    const cap = new THREE.Mesh(new THREE.PlaneGeometry(size, size), capMat)
    cap.renderOrder = order + 2
    cap.userData.cap = true
    cap.userData.owner = mesh
    cap.raycast = () => {}
    cap.onAfterRender = (r) => r.clearStencil()
    scene.add(cap)
    caps.push(cap)
  })
}
function placeCaps() {
  const p = plane.coplanarPoint(new THREE.Vector3())
  for (const c of caps) {
    if (!c.userData.owner) continue
    const owner = c.userData.owner as THREE.Object3D
    let visible = true
    for (let o: THREE.Object3D | null = owner; o; o = o.parent) if (!o.visible) visible = false
    c.visible = visible
    c.position.copy(p)
    c.lookAt(p.clone().sub(plane.normal))
  }
}
function updateSection() {
  const n = { x: [-1, 0, 0], y: [0, -1, 0], z: [0, 0, -1] }[axis] as [number, number, number]
  plane.normal.set(...n)
  const min = modelBox.min[axis]
  const max = modelBox.max[axis]
  plane.constant = min + (max - min) * cut
  for (const m of meshes)
    for (const mat of [m.material].flat()) {
      mat.clippingPlanes = sectionOn ? [plane] : null
      mat.side = sectionOn ? THREE.DoubleSide : THREE.FrontSide
      mat.needsUpdate = true
    }
  if (sectionOn && !caps.length) buildCaps()
  if (!sectionOn) clearCaps()
  placeCaps()
  shadow.visible = !sectionOn || axis !== 'y'
}

/* ---------------- side panel ---------------- */

function chips(title: string, items: { name: string; swatch?: string | null }[], onPick: (i: number) => void, current?: number) {
  const side = $('side')!
  const h = document.createElement('h2')
  h.textContent = title
  side.appendChild(h)
  const box = document.createElement('div')
  box.className = 'chips'
  side.appendChild(box)
  items.forEach((it, i) => {
    const b = document.createElement('button')
    if (it.swatch) {
      const s = document.createElement('i')
      s.style.background = colour(it.swatch, '#888888')
      b.appendChild(s)
    }
    b.appendChild(document.createTextNode(it.name))
    if (i === current) b.classList.add('on')
    b.setAttribute('aria-pressed', String(i === current))
    b.onclick = () => {
      onPick(i)
      if (current !== undefined)
        [...box.children].forEach((x, k) => {
          x.classList.toggle('on', k === i)
          x.setAttribute('aria-pressed', String(k === i))
        })
    }
    box.appendChild(b)
  })
}
function buildSide() {
  for (const g of DATA.options) {
    chooseOption(g, g.current)
    chips(g.name, g.choices.map((c) => ({ name: c.name, swatch: c.mat ? c.mat.color : null })), (i) => chooseOption(g, i), g.current)
  }
  if (DATA.variants.length) chips(TXT.variants, DATA.variants, (i) => applyVariant(DATA.variants[i]), -1)
  if (DATA.views.length) chips(TXT.views, DATA.views.map((v) => ({ name: v.name ?? '' })), (i) => goTo(DATA.views[i]))
  const side = $('side')!
  const h = document.createElement('h2')
  h.textContent = TXT.section
  side.appendChild(h)
  const row = document.createElement('div')
  row.className = 'sec'
  const on = document.createElement('input')
  on.type = 'checkbox'
  on.title = on.ariaLabel = TXT.on
  const sel = document.createElement('select')
  sel.ariaLabel = TXT.axis
  for (const a of ['x', 'y', 'z']) sel.add(new Option(a.toUpperCase(), a, a === 'z', a === 'z'))
  const pos = document.createElement('input')
  pos.type = 'range'
  pos.min = '0'
  pos.max = '1'
  pos.step = '0.005'
  pos.value = '0.5'
  pos.ariaLabel = TXT.position
  row.append(on, sel, pos)
  side.appendChild(row)
  on.onchange = () => {
    sectionOn = on.checked
    updateSection()
  }
  sel.onchange = () => {
    axis = sel.value as typeof axis
    updateSection()
  }
  pos.oninput = () => {
    cut = +pos.value
    if (!sectionOn) {
      sectionOn = true
      on.checked = true
    }
    updateSection()
  }
}

/* ---------------- toolbar ---------------- */

let spin = false
let showAnn = true
const ex = $('explode') as HTMLInputElement | null
const fitBox = new THREE.Box3()
const sphere = new THREE.Sphere()
/** Keeps the exploded model in the frame: moves the camera back when the parts spread out. */
function keepInFrame() {
  if (!root) return
  fitBox.setFromObject(root).getBoundingSphere(sphere)
  const fov = THREE.MathUtils.degToRad(camera.fov) / 2
  const fovH = Math.atan(Math.tan(fov) * camera.aspect)
  // the camera aims at the target, not at the parts' centre: the offset counts too
  const reach = sphere.radius + sphere.center.distanceTo(controls.target)
  const need = (reach * 1.04) / Math.sin(Math.min(fov, fovH))
  const toCam = camera.position.clone().sub(controls.target)
  if (toCam.length() < need) camera.position.copy(controls.target).add(toCam.setLength(need))
}
ex?.addEventListener('input', () => {
  const t = +ex.value
  for (const e of exploding) e.o.position.copy(e.rest).addScaledVector(e.d, t)
  keepInFrame()
})
$('spin')!.onclick = (e) => {
  spin = !spin
  controls.autoRotate = spin
  const b = e.currentTarget as HTMLElement
  b.classList.toggle('on', spin)
  b.setAttribute('aria-pressed', String(spin))
}
$('reset')!.onclick = () => {
  home()
  if (ex) {
    ex.value = '0'
    ex.dispatchEvent(new Event('input'))
  }
}
const annBtn = $('ann')
if (annBtn)
  annBtn.onclick = () => {
    showAnn = !showAnn
    annBtn.classList.toggle('on', showAnn)
    annBtn.setAttribute('aria-pressed', String(showAnn))
  }
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(innerWidth, innerHeight)
})

const v = new THREE.Vector3()
renderer.setAnimationLoop(() => {
  if (fly) {
    fly.k = Math.min(1, fly.k + 0.03)
    const e = 1 - Math.pow(1 - fly.k, 3)
    camera.position.lerpVectors(fly.p0, fly.p1, e)
    controls.target.lerpVectors(fly.t0, fly.t1, e)
    camera.fov = fly.f0 + (fly.f1 - fly.f0) * e
    camera.updateProjectionMatrix()
    if (fly.k >= 1) fly = null
  }
  controls.update()
  if (sectionOn) placeCaps()
  renderer.render(scene, camera)
  for (const { o, el } of labels) {
    o.getWorldPosition(v)
    v.project(camera)
    const vis = showAnn && v.z < 1 && o.parent?.visible !== false
    el.style.display = vis ? 'flex' : 'none'
    if (vis) {
      el.style.left = ((v.x + 1) / 2) * innerWidth + 'px'
      el.style.top = ((1 - v.y) / 2) * innerHeight + 'px'
    }
  }
})
