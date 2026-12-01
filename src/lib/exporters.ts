import * as THREE from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { useStore, viewportApi } from '../store'
import { applyExplode, unitDeltas } from './explode'
import { MM_PER_UNIT } from './model'
import { nodeAt, type MaterialJSON } from './nodes'
import { downloadBlob, fileBase } from './render'
import { getLang, t } from '../i18n'

/**
 * Prepares the live model for glTF export and runs `fn`, then puts everything back:
 *  - shows the real materials (not clay / X-ray display materials)
 *  - hides helpers (outlines, section stencils, edge lines)
 *  - replaces userData by clean, JSON-safe extras
 */
async function withExportableModel<T>(extras: (o: THREE.Object3D) => Record<string, unknown> | null, fn: (model: THREE.Object3D) => Promise<T>) {
  const { model } = useStore.getState()
  if (!model) throw new Error(t('Aucun modèle'))
  const undo: (() => void)[] = []
  model.traverse((o) => {
    if (o.userData.captureHidden || o.userData.sectionHelper || o.userData.displayHelper) {
      const v = o.visible
      o.visible = false
      undo.push(() => (o.visible = v))
      return
    }
    const mesh = o as THREE.Mesh
    if (mesh.isMesh && mesh.userData.real !== undefined) {
      const shown = mesh.material
      mesh.material = mesh.userData.real
      undo.push(() => (mesh.material = shown))
    }
  })
  // userData last (the steps above read it)
  model.traverse((o) => {
    const ud = o.userData
    o.userData = extras(o) ?? {}
    undo.push(() => (o.userData = ud))
  })
  try {
    return await fn(model)
  } finally {
    undo.reverse().forEach((f) => f())
    model.updateMatrixWorld(true)
  }
}

/* ---------------- GLB for Twinmotion (real-world metres, current state baked) ---------------- */

export async function exportGLB(includeFlows: boolean) {
  const st = useStore.getState()
  if (!st.model) return
  try {
    const glb = await withExportableModel(
      () => null,
      async (model) => {
        const prevScale = model.scale.clone()
        // file units -> metres (glTF / Twinmotion unit)
        model.scale.setScalar(MM_PER_UNIT[st.fileUnit] / 1000)
        model.updateMatrixWorld(true)
        const extra: THREE.Object3D[] = []
        if (includeFlows && viewportApi.ctx) {
          // flows live in normalised world units: world -> file units -> metres
          const toMetres = MM_PER_UNIT[st.fileUnit] / 1000 / prevScale.x
          viewportApi.ctx.scene.traverse((o) => {
            const m = o as THREE.Mesh
            if (!m.isMesh || !m.userData.flowName || !m.visible) return
            const copy = new THREE.Mesh(
              m.geometry,
              new THREE.MeshStandardMaterial({ color: m.userData.flowColor, emissive: m.userData.flowColor, emissiveIntensity: 0.4, roughness: 0.2 }),
            )
            copy.name = `Flux - ${m.userData.flowName}`
            copy.scale.setScalar(toMetres)
            extra.push(copy)
          })
        }
        try {
          const objects = [model, ...extra]
          return (await new GLTFExporter().parseAsync(objects, { binary: true, onlyVisible: true })) as ArrayBuffer
        } finally {
          model.scale.copy(prevScale)
        }
      },
    )
    downloadBlob(new Blob([glb], { type: 'model/gltf-binary' }), `${fileBase()}_twinmotion.glb`)
    st.notify('info', t('GLB exporté ({n} Mo, en mètres) — à importer dans Twinmotion.', { n: (glb.byteLength / 1e6).toFixed(1) }))
  } catch (err) {
    console.error(err)
    st.notify('error', t('Export GLB impossible : {e}', { e: err instanceof Error ? err.message : String(err) }))
  }
}

/* ---------------- Stand-alone web viewer (single .html file) ---------------- */

const THREE_CDN = 'https://cdn.jsdelivr.net/npm/three@0.187.0'

function toBase64(buf: ArrayBuffer) {
  const bytes = new Uint8Array(buf)
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

export async function exportViewer() {
  const st = useStore.getState()
  const ctx = viewportApi.ctx
  if (!st.model || !ctx) return
  try {
    // export the assembled pose; the viewer re-applies the explosion itself
    applyExplode({ ...st.explode, amount: 0 })
    const deltas = new Map(unitDeltas(st.explode).map((d) => [d.obj, d.delta.toArray()]))
    // annotation markers glued to their parts
    const markers: THREE.Object3D[] = []
    st.annotations.forEach((a, i) => {
      const mesh = nodeAt(st.model!, a.anchor.node)
      if (!mesh) return
      const m = new THREE.Object3D()
      m.name = `annotation-${i + 1}`
      m.position.set(...a.anchor.p)
      m.userData.lightkeyAnnotation = i + 1
      mesh.add(m)
      markers.push(m)
    })
    // configurable nodes: exported even when hidden (the viewer shows / hides them)
    const configNodes = new Set<number>()
    for (const g of st.options) {
      g.targets.forEach((i) => configNodes.add(i))
      for (const c of g.choices) (c.nodes ?? []).forEach((i) => configNodes.add(i))
    }
    for (const v of st.variants) for (const n of v.nodes) configNodes.add(n.i)
    const indexOf = new Map<THREE.Object3D, number>()
    const shownForExport: THREE.Object3D[] = []
    const initialHidden: number[] = []
    for (const i of configNodes) {
      const o = nodeAt(st.model, i)
      if (!o) continue
      indexOf.set(o, i)
      if (o.userData.hidden) initialHidden.push(i)
      for (let n: THREE.Object3D | null = o; n && n !== st.model; n = n.parent)
        if (!n.visible) {
          n.visible = true
          shownForExport.push(n)
        }
      // isolated / hidden meshes under the node too
      o.traverse((c) => {
        if (!c.visible && !c.userData.captureHidden && !c.userData.sectionHelper && !c.userData.displayHelper) {
          c.visible = true
          shownForExport.push(c)
        }
      })
    }
    let glb: ArrayBuffer
    try {
      glb = await withExportableModel(
        (o) => {
          const out: Record<string, unknown> = {}
          const d = deltas.get(o)
          if (d) out.lightkeyExplode = d
          if (o.userData.lightkeyAnnotation) out.lightkeyAnnotation = o.userData.lightkeyAnnotation
          if (indexOf.has(o)) out.lightkeyNode = indexOf.get(o)
          return Object.keys(out).length ? out : null
        },
        async (model) => (await new GLTFExporter().parseAsync(model, { binary: true, onlyVisible: true })) as ArrayBuffer,
      )
    } finally {
      markers.forEach((m) => m.parent?.remove(m))
      shownForExport.forEach((n) => (n.visible = false))
      applyExplode(useStore.getState().explode)
      useStore.getState().bump()
    }

    const data = {
      title: st.modelName.replace(/\.[^.]+$/, ''),
      env: st.envId === 'custom' ? 'studio-light' : st.envId,
      intensity: st.envIntensity,
      rotation: st.envRotation,
      bg: st.showEnvBackground ? null : st.bgColor,
      blur: st.bgBlur,
      tone: st.toneMapping,
      camera: {
        position: ctx.camera.position.toArray(),
        target: ctx.controls?.target.toArray() ?? [0, 1, 0],
        fov: ctx.camera.fov,
      },
      annotations: st.annotations.map((a, i) => ({ n: i + 1, text: a.text })),
      explode: deltas.size > 0,
      hidden: initialHidden,
      options: st.options.map((g) => ({
        name: g.name,
        kind: g.kind,
        targets: g.targets,
        current: Math.max(0, g.choices.findIndex((c) => c.id === g.current)),
        choices: g.choices.map((c) => ({ name: c.name, nodes: c.nodes ?? [], mat: c.mat ? simpleMaterial(c.mat) : null })),
      })),
      variants: st.variants.map((v) => ({
        name: v.name,
        nodes: v.nodes.map((n) => ({ i: n.i, hidden: !!n.hidden, mat: n.material && (n.material.preset || n.material.edited) ? simpleMaterial(n.material) : null })),
      })),
      views: [
        ...st.studios.map((s) => ({ name: s.name, ...s.camera })),
        ...st.views.map((v) => ({ name: v.name, position: v.position, target: v.target, fov: v.fov })),
      ],
    }
    const html = viewerHtml(data, toBase64(glb))
    downloadBlob(new Blob([html], { type: 'text/html' }), `${fileBase()}_${st.options.length ? t('configurateur') : t('visionneuse')}.html`)
    st.notify('info', t('Visionneuse exportée ({n} Mo) — un seul fichier .html à envoyer ou héberger.', { n: (html.length / 1e6).toFixed(1) }))
  } catch (err) {
    console.error(err)
    st.notify('error', t('Export de la visionneuse impossible : {e}', { e: err instanceof Error ? err.message : String(err) }))
  }
}

/** Material parameters the stand-alone viewer rebuilds (no textures). */
function simpleMaterial(m: MaterialJSON) {
  const p = m.p ?? {}
  const c = m.c ?? {}
  return {
    color: m.color,
    roughness: m.roughness,
    metalness: m.metalness,
    transmission: m.transmission ?? 0,
    ior: m.ior ?? 1.5,
    clearcoat: m.clearcoat ?? 0,
    clearcoatRoughness: p.clearcoatRoughness ?? 0,
    sheen: p.sheen ?? 0,
    sheenColor: c.sheenColor ?? '#000000',
    iridescence: p.iridescence ?? 0,
    opacity: p.opacity ?? 1,
    thickness: p.thickness ?? 0,
    attenuationColor: c.attenuationColor ?? '#ffffff',
    attenuationDistance: p.attenuationDistance ?? null,
    emissive: c.emissive ?? '#000000',
    emissiveIntensity: p.emissiveIntensity ?? 1,
  }
}

function viewerHtml(data: Record<string, unknown> & { title: string }, glbBase64: string) {
  return `<!doctype html>
<html lang="${getLang()}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(data.title)} — ${esc(t('visionneuse 3D'))}</title>
<style>
  :root { --ink:#f4f4f5; --muted:#a1a1aa; --panel:rgba(20,20,24,.72); --accent:#38bdf8; }
  html,body { margin:0; height:100%; background:#18181b; color:var(--ink); font:14px/1.4 "Segoe UI",Roboto,system-ui,sans-serif; overflow:hidden; }
  canvas { display:block; width:100%; height:100%; touch-action:none; }
  .top { position:fixed; left:16px; top:14px; right:16px; display:flex; align-items:center; gap:12px; pointer-events:none; }
  .top h1 { margin:0; font-size:17px; font-weight:600; text-shadow:0 1px 3px rgba(0,0,0,.4); }
  .bar { position:fixed; left:50%; bottom:16px; transform:translateX(-50%); display:flex; align-items:center; gap:10px; flex-wrap:wrap; justify-content:center;
         background:var(--panel); backdrop-filter:blur(10px); padding:8px 12px; border-radius:12px; max-width:calc(100vw - 32px); box-sizing:border-box; }
  .bar button { background:none; border:1px solid rgba(255,255,255,.15); color:var(--ink); border-radius:8px; padding:6px 10px; font:inherit; font-size:13px; cursor:pointer; }
  .bar button.on { border-color:var(--accent); color:#fff; background:rgba(56,189,248,.15); }
  .bar label { display:flex; align-items:center; gap:8px; font-size:13px; color:var(--muted); }
  .bar input[type=range] { width:150px; accent-color:var(--accent); }
  .lbl { position:fixed; left:0; top:0; display:flex; align-items:center; gap:6px; pointer-events:none; white-space:nowrap; font-size:13px; transform:translate(-11px,-11px); }
  .lbl b { display:inline-flex; width:22px; height:22px; border-radius:50%; background:#111; color:#fff; align-items:center; justify-content:center; font-size:12px; box-shadow:0 0 0 2px rgba(255,255,255,.85); }
  .lbl span { background:rgba(255,255,255,.88); color:#111; padding:2px 7px; border-radius:6px; }
  .hint { position:fixed; left:16px; top:42px; color:var(--muted); font-size:12px; }
  #loading { position:fixed; inset:0; display:flex; align-items:center; justify-content:center; color:var(--muted); }
  .side { position:fixed; right:16px; top:50px; width:220px; max-height:calc(100vh - 130px); overflow:auto; background:var(--panel); backdrop-filter:blur(10px); border-radius:12px; padding:10px 12px; box-sizing:border-box; }
  .side:empty { display:none; }
  .side h2 { margin:10px 0 6px; font-size:11px; font-weight:600; text-transform:uppercase; letter-spacing:.06em; color:var(--muted); }
  .side h2:first-child { margin-top:0; }
  .chips { display:flex; flex-wrap:wrap; gap:6px; }
  .chips button { background:none; border:1px solid rgba(255,255,255,.15); color:var(--ink); border-radius:999px; padding:4px 10px; font:inherit; font-size:12px; cursor:pointer; display:flex; align-items:center; gap:6px; }
  .chips button.on { border-color:var(--accent); background:rgba(56,189,248,.15); }
  .chips i { width:14px; height:14px; border-radius:50%; box-shadow:0 0 0 1px rgba(255,255,255,.3); }
  .sec { display:flex; gap:6px; align-items:center; margin-top:6px; }
  .sec select { background:#222; color:var(--ink); border:1px solid rgba(255,255,255,.15); border-radius:6px; font:inherit; font-size:12px; }
  .sec input { flex:1; accent-color:var(--accent); }
  @media (max-width:700px) { .side { top:auto; bottom:70px; right:8px; left:8px; width:auto; max-height:35vh; } }
  @media (max-width:600px) { .hint { display:none } .bar input[type=range] { width:110px } }
</style>
<script type="importmap">{ "imports": { "three": "${THREE_CDN}/build/three.module.js", "three/addons/": "${THREE_CDN}/examples/jsm/" } }</script>
</head>
<body>
<div id="loading">${esc(t('Chargement du modèle…'))}</div>
<div class="top"><h1>${esc(data.title)}</h1></div>
<div class="hint">${esc(t('Glisser : tourner · Molette / pincer : zoom · Clic droit : déplacer'))}</div>
<div class="side" id="side"></div>
<div class="bar" id="bar">
  ${data.explode ? `<label>${esc(t('Vue éclatée'))} <input id="explode" type="range" min="0" max="1" step="0.005" value="0" /></label>` : ''}
  ${(data.annotations as unknown[]).length ? `<button id="ann" class="on">${esc(t('Annotations'))}</button>` : ''}
  <button id="spin">${esc(t('Rotation auto'))}</button>
  <button id="reset">${esc(t('Vue initiale'))}</button>
</div>
<script id="glb" type="application/octet-stream">${glbBase64}</script>
<script type="module">
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
const DATA = ${JSON.stringify(data)}
const TXT = ${JSON.stringify({ variants: t('Variantes'), views: t('Vues'), section: t('Coupe'), on: t('Activer') })}

const renderer = new THREE.WebGLRenderer({ antialias: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
renderer.setSize(innerWidth, innerHeight)
renderer.localClippingEnabled = true
renderer.toneMapping = { agx: THREE.AgXToneMapping, aces: THREE.ACESFilmicToneMapping, neutral: THREE.NeutralToneMapping }[DATA.tone] ?? THREE.AgXToneMapping
document.body.prepend(renderer.domElement)
const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(DATA.camera.fov, innerWidth / innerHeight, 0.01, 1000)
const controls = new OrbitControls(camera, renderer.domElement)
controls.enableDamping = true
const home = () => { camera.position.fromArray(DATA.camera.position); controls.target.fromArray(DATA.camera.target); camera.fov = DATA.camera.fov; camera.updateProjectionMatrix(); controls.update() }
home()

// --- lighting: same studio set-ups as the app
const pmrem = new THREE.PMREMGenerator(renderer)
function studio(dark) {
  const s = new THREE.Scene()
  s.background = new THREE.Color(dark ? '#030304' : '#b9bcc2')
  const panel = (i, pos, sc, color = '#ffffff') => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(i), side: THREE.DoubleSide }))
    m.position.set(...pos); m.scale.set(...sc, 1); m.lookAt(0, 0, 0); s.add(m)
  }
  if (dark) { panel(1.6, [0, 6, 0], [4, 4]); panel(6, [-4.5, 1.5, -1.5], [0.6, 8]); panel(6, [4.5, 1.5, -1.5], [0.6, 8]); panel(0.6, [0, 1, 6], [6, 2]); panel(3, [0, 3, -7], [2.5, 2.5]) }
  else { panel(2.4, [0, 6, 0], [10, 10]); panel(2.2, [-6, 1.5, 1], [2.5, 12]); panel(2.2, [6, 1.5, 1], [2.5, 12]); panel(1.6, [3, 2.5, 6], [5, 3]); panel(1, [0, 2, -8], [16, 6]); panel(0.5, [0, -5, 0], [14, 14], '#e8e4dc') }
  return pmrem.fromScene(s, 0.02).texture
}
async function environment() {
  if (DATA.env === 'outdoor') {
    try {
      const t = await new HDRLoader().loadAsync('https://raw.githack.com/pmndrs/drei-assets/456060a26bbeb8fdf79326f224b6d99b8bcce736/hdri/rooitou_park_1k.hdr')
      t.mapping = THREE.EquirectangularReflectionMapping
      return t
    } catch { return studio(false) }
  }
  return studio(DATA.env === 'studio-dark')
}
environment().then((env) => {
  scene.environment = env
  scene.background = DATA.bg ? new THREE.Color(DATA.bg) : env
  scene.backgroundBlurriness = DATA.blur
  scene.environmentIntensity = DATA.intensity
  scene.backgroundIntensity = DATA.bg ? 1 : DATA.intensity
  scene.environmentRotation.y = scene.backgroundRotation.y = THREE.MathUtils.degToRad(DATA.rotation)
})

// soft ground shadow
const sh = document.createElement('canvas'); sh.width = sh.height = 128
const g = sh.getContext('2d'); const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64)
grd.addColorStop(0, 'rgba(0,0,0,.45)'); grd.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = grd; g.fillRect(0, 0, 128, 128)
const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sh), transparent: true, depthWrite: false }))
shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.001; scene.add(shadow)

// --- model
const bin = Uint8Array.from(atob(document.getElementById('glb').textContent.trim()), (c) => c.charCodeAt(0))
const exploding = []
const labels = []
new GLTFLoader().parse(bin.buffer, '', (gltf) => {
  const root = gltf.scene
  scene.add(root)
  root.traverse((o) => {
    if (o.userData.lightkeyExplode) exploding.push({ o, rest: o.position.clone(), d: new THREE.Vector3().fromArray(o.userData.lightkeyExplode) })
    if (o.userData.lightkeyAnnotation) {
      const a = DATA.annotations.find((x) => x.n === o.userData.lightkeyAnnotation)
      const el = document.createElement('div'); el.className = 'lbl'
      el.innerHTML = '<b>' + a.n + '</b><span></span>'; el.querySelector('span').textContent = a.text
      document.body.appendChild(el); labels.push({ o, el })
    }
  })
  root.traverse((o) => { if (o.userData.lightkeyNode !== undefined) nodes.set(o.userData.lightkeyNode, o) })
  for (const i of DATA.hidden) { const n = nodes.get(i); if (n) n.visible = false }
  root.traverse((o) => { if (o.isMesh) meshes.push(o) })
  buildSide()
  const box = new THREE.Box3().setFromObject(root); const size = box.getSize(new THREE.Vector3())
  modelBox.copy(box)
  shadow.scale.set(size.x * 1.8 + 0.2, size.z * 1.8 + 0.2, 1); shadow.position.x = (box.min.x + box.max.x) / 2; shadow.position.z = (box.min.z + box.max.z) / 2
  document.getElementById('loading').remove()
}, (e) => { document.getElementById('loading').textContent = ${JSON.stringify(t('Impossible de lire le modèle : '))} + e })

// --- configuration (options, variants), views and section
const nodes = new Map(), meshes = [], modelBox = new THREE.Box3()
function makeMat(m, old) {
  const p = new THREE.MeshPhysicalMaterial({
    color: m.color, roughness: m.roughness, metalness: m.metalness, transmission: m.transmission, ior: m.ior,
    clearcoat: m.clearcoat, clearcoatRoughness: m.clearcoatRoughness, sheen: m.sheen, sheenColor: m.sheenColor,
    iridescence: m.iridescence, opacity: m.opacity, transparent: m.opacity < 1, thickness: m.thickness,
    attenuationColor: m.attenuationColor, attenuationDistance: m.attenuationDistance === null ? Infinity : m.attenuationDistance,
    emissive: m.emissive, emissiveIntensity: m.emissiveIntensity,
  })
  p.side = old.side; p.clippingPlanes = old.clippingPlanes
  return p
}
function setMat(i, m) {
  const n = nodes.get(i); if (!n || !m) return
  n.traverse((x) => { if (x.isMesh) x.material = Array.isArray(x.material) ? x.material.map((o) => makeMat(m, o)) : makeMat(m, x.material) })
}
function chooseOption(g, ci) {
  const c = g.choices[ci]; g.current = ci
  if (g.kind === 'parts') {
    const shown = new Set(c.nodes)
    for (const o of g.choices) for (const i of o.nodes) { const n = nodes.get(i); if (n) n.visible = shown.has(i) }
  } else for (const i of g.targets) setMat(i, c.mat)
}
function applyVariant(v) { for (const n of v.nodes) { const o = nodes.get(n.i); if (!o) continue; o.visible = !n.hidden; if (n.mat) setMat(n.i, n.mat) } }
let fly = null
function goTo(v) { fly = { p0: camera.position.clone(), p1: new THREE.Vector3().fromArray(v.position), t0: controls.target.clone(), t1: new THREE.Vector3().fromArray(v.target), f0: camera.fov, f1: v.fov, k: 0 } }
const plane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0)
let sectionOn = false, axis = 'z', cut = 0.5
function updateSection() {
  const n = { x: [-1, 0, 0], y: [0, -1, 0], z: [0, 0, -1] }[axis]
  plane.normal.set(...n)
  const min = modelBox.min[axis], max = modelBox.max[axis]
  plane.constant = min + (max - min) * cut
  for (const m of meshes) for (const mat of [m.material].flat()) { mat.clippingPlanes = sectionOn ? [plane] : null; mat.side = sectionOn ? THREE.DoubleSide : THREE.FrontSide; mat.needsUpdate = true }
  shadow.visible = !sectionOn || axis !== 'y'
}
function chips(title, items, onPick, current) {
  const side = document.getElementById('side')
  const h = document.createElement('h2'); h.textContent = title; side.appendChild(h)
  const box = document.createElement('div'); box.className = 'chips'; side.appendChild(box)
  items.forEach((it, i) => {
    const b = document.createElement('button')
    if (it.swatch) { const s = document.createElement('i'); s.style.background = it.swatch; b.appendChild(s) }
    b.appendChild(document.createTextNode(it.name))
    if (i === current) b.classList.add('on')
    b.onclick = () => { onPick(i); if (current !== undefined) [...box.children].forEach((x, k) => x.classList.toggle('on', k === i)) }
    box.appendChild(b)
  })
}
function buildSide() {
  for (const g of DATA.options) {
    chooseOption(g, g.current)
    chips(g.name, g.choices.map((c) => ({ name: c.name, swatch: c.mat ? c.mat.color : null })), (i) => chooseOption(g, i), g.current)
  }
  if (DATA.variants.length) chips(TXT.variants, DATA.variants, (i) => applyVariant(DATA.variants[i]), -1)
  if (DATA.views.length) chips(TXT.views, DATA.views, (i) => goTo(DATA.views[i]))
  const side = document.getElementById('side')
  const h = document.createElement('h2'); h.textContent = TXT.section; side.appendChild(h)
  const row = document.createElement('div'); row.className = 'sec'
  row.innerHTML = '<input type="checkbox" id="secOn" title="' + TXT.on + '"><select id="secAxis"><option value="x">X</option><option value="y">Y</option><option value="z" selected>Z</option></select><input type="range" id="secPos" min="0" max="1" step="0.005" value="0.5">'
  side.appendChild(row)
  document.getElementById('secOn').onchange = (e) => { sectionOn = e.target.checked; updateSection() }
  document.getElementById('secAxis').onchange = (e) => { axis = e.target.value; updateSection() }
  document.getElementById('secPos').oninput = (e) => { cut = +e.target.value; if (!sectionOn) { sectionOn = true; document.getElementById('secOn').checked = true } updateSection() }
}

// --- UI
let spin = false, showAnn = true
const ex = document.getElementById('explode')
ex?.addEventListener('input', () => { const t = +ex.value; for (const e of exploding) e.o.position.copy(e.rest).addScaledVector(e.d, t) })
document.getElementById('spin').onclick = (e) => { spin = !spin; controls.autoRotate = spin; e.currentTarget.classList.toggle('on', spin) }
document.getElementById('reset').onclick = () => { home(); if (ex) { ex.value = 0; ex.dispatchEvent(new Event('input')) } }
const annBtn = document.getElementById('ann')
if (annBtn) annBtn.onclick = () => { showAnn = !showAnn; annBtn.classList.toggle('on', showAnn) }
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight) })

const v = new THREE.Vector3()
renderer.setAnimationLoop(() => {
  if (fly) {
    fly.k = Math.min(1, fly.k + 0.03); const e = 1 - Math.pow(1 - fly.k, 3)
    camera.position.lerpVectors(fly.p0, fly.p1, e); controls.target.lerpVectors(fly.t0, fly.t1, e)
    camera.fov = fly.f0 + (fly.f1 - fly.f0) * e; camera.updateProjectionMatrix()
    if (fly.k >= 1) fly = null
  }
  controls.update()
  renderer.render(scene, camera)
  for (const { o, el } of labels) {
    o.getWorldPosition(v); v.project(camera)
    const vis = showAnn && v.z < 1
    el.style.display = vis ? 'flex' : 'none'
    if (vis) el.style.left = ((v.x + 1) / 2) * innerWidth + 'px', el.style.top = ((1 - v.y) / 2) * innerHeight + 'px'
  }
})
</script>
</body>
</html>
`
}
