import * as THREE from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { useStore, viewportApi } from '../store'
import { applyExplode, unitDeltas } from './explode'
import { MM_PER_UNIT } from './model'
import { PRESET_BY_ID, type PresetId } from './materials'
import { nodeAt, type MaterialJSON } from './nodes'
import { downloadBlob, fileBase } from './render'
import { getLang, t } from '../i18n'
import { isHex } from './validate'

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
  // identical finishes share one material in the file (glTF viewers list each material once),
  // named as in the app
  const shared = new Map<string, THREE.Material>()
  const keyOf = (m: THREE.Material) => {
    const p = m as THREE.MeshPhysicalMaterial
    const tex = (x: THREE.Texture | null | undefined) => x?.uuid ?? ''
    return JSON.stringify([
      m.type,
      displayName(m),
      p.color?.getHexString(),
      p.roughness,
      p.metalness,
      p.transmission,
      p.ior,
      p.clearcoat,
      p.clearcoatRoughness,
      p.sheen,
      p.iridescence,
      p.thickness,
      p.emissive?.getHexString(),
      p.emissiveIntensity,
      m.opacity,
      m.transparent,
      m.side,
      tex(p.map),
      tex(p.normalMap),
      tex(p.roughnessMap),
      tex(p.metalnessMap),
      tex(p.bumpMap),
      tex(p.alphaMap),
      p.normalScale?.x,
    ])
  }
  model.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh || !mesh.visible) return
    const before = mesh.material
    const one = (m: THREE.Material) => {
      const k = keyOf(m)
      const hit = shared.get(k)
      if (hit) return hit
      const prevName = m.name
      m.name = displayName(m)
      undo.push(() => (m.name = prevName))
      shared.set(k, m)
      return m
    }
    mesh.material = Array.isArray(before) ? before.map(one) : one(before)
    undo.push(() => (mesh.material = before))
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

/** Material name as shown in the app (custom / library name, preset name, file name). */
function displayName(m: THREE.Material) {
  const preset = PRESET_BY_ID[m.userData.presetId as PresetId]
  return (m.userData.customName as string) || (preset ? t(preset.name) : '') || m.name || t('Matériau')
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
      bg: st.showEnvBackground || !isHex(st.bgColor) ? null : st.bgColor,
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
    const html = await viewerHtml(data, toBase64(glb))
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

/** JSON safe inside an HTML <script> block (no "</script>", no HTML comment, no line separators). */
const scriptJson = (x: unknown) =>
  JSON.stringify(x).replace(/[<>&\u2028\u2029]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))

async function fetchText(url: string) {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`${url}: ${r.status}`)
  return r.text()
}

async function viewerHtml(data: Record<string, unknown> & { title: string; env: string }, glbBase64: string) {
  const base = import.meta.env.BASE_URL
  // the viewer runtime (three.js included) is inlined: the file never loads code from another site
  const runtime = (await fetchText(`${base}viewer/runtime.js`)).replace(/<\/script/gi, '<\\/script')
  let hdr = ''
  if (data.env === 'outdoor') {
    const r = await fetch(`${base}hdri/rooitou_park_1k.hdr`)
    if (r.ok) hdr = toBase64(await r.arrayBuffer())
  }
  const txt = {
    variants: t('Variantes'),
    views: t('Vues'),
    section: t('Coupe'),
    on: t('Activer la coupe'),
    axis: t('Axe de coupe'),
    position: t('Position de la coupe'),
    error: t('Impossible de lire le modèle :'),
  }
  return `<!doctype html>
<html lang="${getLang()}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src data: blob:; worker-src blob:" />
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
  .lbl span { background:rgba(255,255,255,.92); color:#111; padding:2px 7px; border-radius:6px; white-space:normal; max-width:240px; overflow-wrap:anywhere; }
  .hint { position:fixed; left:16px; top:44px; color:var(--ink); font-size:12px; background:var(--panel); backdrop-filter:blur(10px); padding:4px 9px; border-radius:8px; }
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
</head>
<body>
<div id="loading">${esc(t('Chargement du modèle…'))}</div>
<div class="top"><h1>${esc(data.title)}</h1></div>
<div class="hint">${esc(t('Glisser : tourner · Molette / pincer : zoom · Clic droit : déplacer'))}</div>
<div class="side" id="side"></div>
<div class="bar" id="bar">
  ${data.explode ? `<label>${esc(t('Vue éclatée'))} <input id="explode" type="range" min="0" max="1" step="0.005" value="0" /></label>` : ''}
  ${(data.annotations as unknown[]).length ? `<button id="ann" class="on" aria-pressed="true">${esc(t('Annotations'))}</button>` : ''}
  <button id="spin" aria-pressed="false">${esc(t('Rotation auto'))}</button>
  <button id="reset">${esc(t('Vue initiale'))}</button>
</div>
<script id="data" type="application/json">${scriptJson({ ...data, txt })}</script>
<script id="glb" type="application/octet-stream">${glbBase64}</script>
${hdr ? `<script id="hdr" type="application/octet-stream">${hdr}</script>` : ''}
<script>${runtime}</script>
</body>
</html>
`
}
