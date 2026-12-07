import * as THREE from 'three'
import { DenoiseMaterial, PhysicalCamera, WebGLPathTracer } from 'three-gpu-pathtracer'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'
import { useStore, viewportApi } from '../store'
import { t } from '../i18n'
import { beginOutput, composite, exportCancelled, outputFrame, resetCancel } from './render'
import { installLensShift } from './post'
import { realScale } from './overlay'
import { lightFrame } from './lighting'
import { getAsset } from './assets'
import { hideNonProduct, withShadowsOnly } from './scenefilter'
import { reflectionHooks } from '../components/Lights'
import { aiDenoiserSupported, denoiseHDR, loadDenoiser } from './denoise'

/**
 * Final-quality rendering with a progressive GPU path tracer (three-gpu-pathtracer): exact glass and
 * reflections, soft shadows, indirect light and physical depth of field. Used by the "final" export
 * engine, the render queue and the live "final preview" in the viewport.
 *
 * Helpers (outlines, contact shadows, mirror floor, light markers, flows…) are hidden while tracing.
 * On solid backgrounds the view's own ground (soft shadow, mirror reflection) is put under the traced
 * product; a studio "sweep" is traced only behind an HDRI or a photo, when asked for. The traced image is
 * then denoised, tone-mapped, graded and composited over the background exactly like the fast renderer.
 */

// three r187 removed this chunk; the path tracer still includes it in shaders that do not use it
const chunks = THREE.ShaderChunk as unknown as Record<string, string>
chunks.cube_uv_reflection_fragment ??= ''

let pt: WebGLPathTracer | null = null
/** max tile side in pixels for one path-tracing draw */
const TILE = 512

/** The WebGL context was lost and restored: every GPU resource of the tracer is gone. */
export function resetTracer() {
  pt = null
  denoiseTarget = null
  backTex = null
  previewDirty = true
  lastEnv = null
}
const physCam = new PhysicalCamera()
installLensShift(physCam)

function tracer(gl: THREE.WebGLRenderer) {
  if (!pt) {
    pt = new WebGLPathTracer(gl)
    pt.renderToCanvas = false
    pt.rasterizeScene = false
    pt.renderDelay = 0
    pt.minSamples = 0
    pt.fadeDuration = 0
    pt.dynamicLowRes = false
  }
  return pt
}

/* ---------------- camera ---------------- */

function syncCamera(camera: THREE.PerspectiveCamera) {
  const st = useStore.getState()
  physCam.copy(camera) // includes the view offset (export crop) and the lens shift (userData)
  if (st.dof.enabled) {
    physCam.focusDistance = st.dof.focus
    // real aperture (focal / f-number) in mm, expressed in the path tracer's metre-based units
    physCam.bokehSize = (st.focal / Math.max(0.7, st.dof.fStop)) * realScale() * 1000
    physCam.apertureBlades = 7
  } else physCam.bokehSize = 0
  physCam.updateProjectionMatrix()
  physCam.updateMatrixWorld()
}

/* ---------------- studio backdrop ---------------- */

let sweep: THREE.Mesh | null = null

/** Cyclorama: floor curving up into a back wall, facing the camera (wall: false = flat floor only). */
function makeSweep(radius: number, wall = true) {
  const F = radius * 14 // floor towards the camera
  const R = radius * 3 // curve radius
  const H = radius * 12 // wall height
  const W = radius * 30
  const back = radius * 1.6 // the curve starts behind the product
  const profile: [number, number][] = [[F, 0]]
  if (wall) {
    for (let i = 0; i <= 16; i++) {
      const a = (i / 16) * (Math.PI / 2)
      profile.push([-back - R * Math.sin(a), R - R * Math.cos(a)])
    }
    profile.push([-back - R, H])
  } else profile.push([-F, 0])
  const pos: number[] = []
  const uvs: number[] = []
  const idx: number[] = []
  profile.forEach(([z, y], i) => {
    pos.push(-W / 2, y, z, W / 2, y, z)
    // floor-only: uv centred on the product (fade mask); sweep: unused
    uvs.push(0, 0.5 + z / (2 * F), 1, 0.5 + z / (2 * F))
    if (i > 0) {
      const a = (i - 1) * 2
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  // make sure normals face the product (+y / +z)
  const n = g.attributes.normal
  if (n.getY(0) < 0) {
    g.setIndex(idx.map((_, i) => idx[i - (i % 3) + [0, 2, 1][i % 3]]))
    g.computeVertexNormals()
  }
  return g
}

let fade: THREE.CanvasTexture | null = null
/** Radial opacity mask (white = opaque) centred on the product, for the flat dark floor. */
function fadeMask() {
  if (fade) return fade
  const c = document.createElement('canvas')
  c.width = c.height = 512
  const g = c.getContext('2d')!
  // the floor is 30 radii wide and 28 deep: x and z scales differ slightly, close enough to a circle
  const grad = g.createRadialGradient(256, 256, 0, 256, 256, 256 * 0.16)
  grad.addColorStop(0, '#ffffff')
  grad.addColorStop(0.45, '#ffffff')
  grad.addColorStop(1, '#000000')
  g.fillStyle = '#000000'
  g.fillRect(0, 0, 512, 512)
  g.fillStyle = grad
  g.fillRect(0, 0, 512, 512)
  fade = new THREE.CanvasTexture(c)
  return fade
}

/** Solid colour behind the product (no HDRI, no photo). */
const solidBackground = () => {
  const st = useStore.getState()
  return !st.showEnvBackground && !(st.backplate.on && st.backplate.asset)
}

/** Physical studio floor / backdrop traced with the product: only behind an HDRI or a photo, when asked for. */
function wantsSweep() {
  const st = useStore.getState()
  if (st.final.floor === 'none') return false
  // On a solid background the view's own floor is used instead (see captureBackdrop): a physical
  // white backdrop washed the product out (+40 % on a front face, measured), and a physical glossy
  // floor reflected the studio lights as a grey halo while it mirrored the product 3 to 5 times less
  // than the view's mirror. The final render now matches the view there.
  return !solidBackground() && st.final.floor === 'sweep'
}

/**
 * The view's ground on the exact background colour: soft shadow and mirror reflection, as the fast
 * view draws them. The product hides the floor behind it (depth only) but stays visible in the mirror.
 * Captured from the drawing buffer (display values), then put under the traced product.
 */
function captureBackdrop(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, into: THREE.FramebufferTexture | null) {
  const st = useStore.getState()
  const size = gl.getDrawingBufferSize(new THREE.Vector2())
  const mats: THREE.Material[] = []
  for (const p of st.parts) {
    mats.push(...[p.mesh.material].flat())
    for (const c of p.mesh.children) if (c.userData.labelHelper) mats.push(...[(c as THREE.Mesh).material].flat())
  }
  const saved = mats.map((m) => m.colorWrite)
  // same things hidden as for the path tracer (helpers, flows…), but the view's ground is kept
  const parts = new Set<THREE.Object3D>(st.parts.map((p) => p.mesh))
  const undo: (() => void)[] = []
  const walk = (o: THREE.Object3D) => {
    if (!o.visible) return
    if (o.userData.groundLayer && st.final.floor !== 'none') return // shadow catcher, contact shadows, mirror: as in the view
    const hide =
      o.userData.groundLayer ||
      o.userData.captureHidden ||
      o.userData.pathHidden ||
      o.userData.displayHelper ||
      o.userData.finalFloor ||
      ((o as THREE.Mesh).isMesh && !parts.has(o) && !o.userData.labelHelper && !o.userData.keepInFinal) ||
      (o as THREE.Line).isLine ||
      (o as THREE.Points).isPoints
    if (hide) {
      o.visible = false
      undo.push(() => (o.visible = true))
      return
    }
    o.children.forEach(walk)
  }
  scene.children.forEach(walk)
  const bg = scene.background
  scene.background = new THREE.Color(st.bgColor)
  mats.forEach((m) => (m.colorWrite = false))
  reflectionHooks.before = () => mats.forEach((m, i) => (m.colorWrite = saved[i]))
  reflectionHooks.after = () => mats.forEach((m) => (m.colorWrite = false))
  try {
    gl.setRenderTarget(null)
    gl.render(scene, camera)
    let tex = into
    if (!tex || tex.image.width !== size.x || tex.image.height !== size.y) {
      tex?.dispose()
      tex = new THREE.FramebufferTexture(size.x, size.y)
    }
    gl.copyFramebufferToTexture(tex)
    return tex
  } finally {
    reflectionHooks.before = reflectionHooks.after = undefined
    mats.forEach((m, i) => (m.colorWrite = saved[i]))
    scene.background = bg
    undo.reverse().forEach((f) => f())
  }
}

/** view's ground captured for the final render / the live preview (solid backgrounds) */
let renderBackdrop: THREE.FramebufferTexture | null = null
let previewBackdrop: THREE.FramebufferTexture | null = null

function placeSweep(scene: THREE.Scene, camera: THREE.Camera) {
  const st = useStore.getState()
  const { center, radius } = lightFrame()
  if (!sweep) {
    sweep = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshPhysicalMaterial({ roughness: 0.7 }))
    sweep.userData.finalFloor = true
    sweep.userData.key = ''
  }
  // a dark backdrop would mirror the room: dark backgrounds get a flat glossy floor only
  const dark = new THREE.Color(st.bgColor).getHSL({ h: 0, s: 0, l: 0 }).l < 0.15
  const key = `${radius}:${dark}`
  if (sweep.userData.key !== key) {
    sweep.geometry.dispose()
    sweep.geometry = makeSweep(radius, !dark)
    sweep.userData.key = key
  }
  const m = sweep.material as THREE.MeshPhysicalMaterial
  m.color.set(st.bgColor)
  m.roughness = st.groundReflect.on ? 0.05 + st.groundReflect.blur * 0.4 : 0.75
  m.clearcoat = st.groundReflect.on && !dark ? st.groundReflect.strength : 0
  m.specularIntensity = dark ? 0.6 + st.groundReflect.strength : 1
  // dark floor: fade out around the product so it mirrors the product, not the studio lights
  m.alphaMap = dark ? fadeMask() : null
  m.transparent = dark
  m.needsUpdate = true
  const cam = camera.getWorldPosition(new THREE.Vector3())
  sweep.position.set(center.x, 0, center.z)
  sweep.rotation.set(0, Math.atan2(cam.x - center.x, cam.z - center.z), 0)
  scene.add(sweep)
}

/* ---------------- scene preparation ---------------- */

/** Hides everything the path tracer must not see; returns the undo. */
function prepareScene(scene: THREE.Scene, camera: THREE.Camera, transparent: boolean) {
  const st = useStore.getState()
  const undo: (() => void)[] = [hideNonProduct(scene, (o) => o === sweep)]
  // the background is composited afterwards (exact colour / photo), except an HDRI background
  const bg = scene.background
  if (transparent || !st.showEnvBackground) scene.background = null
  undo.push(() => (scene.background = bg))
  if (wantsSweep() && !transparent) {
    placeSweep(scene, camera)
    undo.push(() => sweep && scene.remove(sweep))
  }
  return () => undo.reverse().forEach((f) => f())
}

/* ---------------- output (denoise, tone mapping, grading, background) ---------------- */

const FinalShader = new THREE.ShaderMaterial({
  uniforms: {
    tTrace: { value: null as THREE.Texture | null },
    tBack: { value: null as THREE.Texture | null },
    bgMode: { value: 0 },
    bgColor: { value: new THREE.Vector3() },
    backScale: { value: new THREE.Vector2(1, 1) },
    backOffset: { value: new THREE.Vector2() },
    aspect: { value: 1 },
    contrast: { value: 0 },
    saturation: { value: 0 },
    temperature: { value: 0 },
    tint: { value: 0 },
    vignette: { value: 0 },
    gain: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tTrace;
    uniform sampler2D tBack;
    uniform int bgMode;
    uniform vec3 bgColor;
    uniform vec2 backScale;
    uniform vec2 backOffset;
    uniform float aspect;
    uniform float contrast;
    uniform float saturation;
    uniform float temperature;
    uniform float tint;
    uniform float vignette;
    uniform float gain;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tTrace, vUv);
      float a = clamp(c.a, 0.0, 1.0);
      vec3 col = max(c.rgb, 0.0);
      #ifdef TONE_MAPPING
        col = toneMapping(col);
      #endif
      col = sRGBTransferOETF(vec4(col, 1.0)).rgb;
      col *= vec3(1.0 + 0.12 * temperature, 1.0 - 0.06 * tint, 1.0 - 0.12 * temperature);
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, 1.0 + saturation);
      col = clamp(((col - 0.5) * (1.0 + contrast) + 0.5) * gain, 0.0, 1.0) * a;
      if (bgMode == 1) { col += bgColor * (1.0 - a); a = 1.0; }
      else if (bgMode == 2) { col += texture2D(tBack, vUv * backScale + backOffset).rgb * (1.0 - a); a = 1.0; }
      if (vignette > 0.0) {
        vec2 v = (vUv - 0.5) * vec2(aspect, 1.0) / max(aspect, 1.0);
        col *= 1.0 - vignette * smoothstep(0.2, 0.75, length(v) * 1.15);
      }
      gl_FragColor = vec4(col, a);
    }`,
  depthTest: false,
  depthWrite: false,
  blending: THREE.NoBlending,
})
const finalQuad = new FullScreenQuad(FinalShader)
const denoiseMat = new DenoiseMaterial({ blending: THREE.NoBlending, premultipliedAlpha: false })
const denoiseQuad = new FullScreenQuad(denoiseMat)
let denoiseTarget: THREE.WebGLRenderTarget | null = null
let backTex: THREE.Texture | null = null

/** Draws the traced image to the canvas (current viewport / output size). */
function present(gl: THREE.WebGLRenderer, transparent: boolean, denoised?: THREE.Texture, backdrop?: THREE.Texture | null) {
  const st = useStore.getState()
  const p = pt!
  let tex: THREE.Texture = denoised ?? p.target.texture
  const size = gl.getDrawingBufferSize(new THREE.Vector2())
  if (!denoised && st.final.denoise > 0) {
    if (!denoiseTarget) denoiseTarget = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType })
    denoiseTarget.setSize(p.target.width, p.target.height)
    denoiseMat.map = tex
    denoiseMat.sigma = 1.5 + st.final.denoise * 4.5
    denoiseMat.threshold = 0.02 + st.final.denoise * 0.08
    denoiseMat.kSigma = 1
    gl.setRenderTarget(denoiseTarget)
    denoiseQuad.render(gl)
    gl.setRenderTarget(null)
    tex = denoiseTarget.texture
  }
  const u = FinalShader.uniforms
  const style = st.imageStyle
  gl.toneMappingExposure = Math.pow(2, style.exposure)
  u.tTrace.value = tex
  const photo = st.backplate.on && st.backplate.asset && !st.showEnvBackground && !transparent ? getAsset(st.backplate.asset) : null
  u.bgMode.value = transparent || st.showEnvBackground ? 0 : photo?.canvas || backdrop ? 2 : 1
  // display values (the final shader composites after tone mapping)
  const bg = new THREE.Color(st.bgColor).getRGB(new THREE.Color(), THREE.SRGBColorSpace)
  u.bgColor.value.set(bg.r, bg.g, bg.b)
  if (backdrop && !photo && u.bgMode.value === 2) {
    // the view's ground on the background colour, pixel for pixel
    u.tBack.value = backdrop
    u.backScale.value.set(1, 1)
    u.backOffset.value.set(0, 0)
  } else if (photo?.canvas) {
    if (!backTex || backTex.image !== photo.canvas) {
      backTex?.dispose()
      backTex = new THREE.Texture(photo.canvas)
      backTex.colorSpace = THREE.NoColorSpace
      backTex.needsUpdate = true
    }
    u.tBack.value = backTex
    const frame = size.x / size.y
    if (photo.aspect > frame) u.backScale.value.set(frame / photo.aspect, 1), u.backOffset.value.set((1 - frame / photo.aspect) / 2, 0)
    else u.backScale.value.set(1, photo.aspect / frame), u.backOffset.value.set(0, (1 - photo.aspect / frame) / 2)
  }
  u.aspect.value = size.x / size.y
  u.contrast.value = style.contrast
  u.saturation.value = style.saturation
  u.temperature.value = style.temperature
  u.tint.value = style.tint
  u.vignette.value = style.vignette
  u.gain.value = 1
  gl.setRenderTarget(null)
  finalQuad.render(gl)
  // high-key packshot: expose so the studio backdrop reads pure white (like a photographer would)
  if (st.final.autoWhite && u.bgMode.value === 1 && wantsSweep()) {
    const now = performance.now()
    if (!probe || now - probe.at > 500 || probe.size !== `${size.x}x${size.y}`) probe = { at: now, size: `${size.x}x${size.y}`, gain: whiteGain(gl, size, bg) }
    u.gain.value = probe.gain
    finalQuad.render(gl)
  }
}

let probe: { at: number; size: string; gain: number } | null = null

/** Brightness of the backdrop near the top and bottom edges → gain that makes it match the background colour. */
function whiteGain(gl: THREE.WebGLRenderer, size: THREE.Vector2, bg: { r: number; g: number; b: number }) {
  const ctx = gl.getContext()
  const px = new Uint8Array(4)
  const row = (fy: number) => {
    const values: number[] = []
    for (let i = 0; i < 9; i++) {
      const x = Math.round(size.x * (0.05 + i * 0.1125))
      const y = Math.round(size.y * fy)
      ctx.readPixels(x, y, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, px)
      values.push((0.2126 * px[0] + 0.7152 * px[1] + 0.0722 * px[2]) / 255)
    }
    values.sort((a, b) => a - b)
    return values[6] // 70th percentile: ignores the product and its shadow
  }
  const l = Math.min(row(0.985), row(0.02)) // top (wall) and bottom (floor), GL origin is bottom-left
  // the CSS colour is in display values, like the pixels read back
  const lum = Math.min(1, 0.2126 * bg.r + 0.7152 * bg.g + 0.0722 * bg.b)
  const target = lum > 0.99 ? 1.03 : lum // pure white: slightly over-exposed so it clips to white
  return l > 0.05 ? THREE.MathUtils.clamp(target / l, 0.6, 2) : 1
}

function applyQuality(p: WebGLPathTracer) {
  const f = useStore.getState().final
  p.bounces = f.bounces
  p.transmissiveBounces = f.transmissive
  p.filterGlossyFactor = f.glossyFilter
  p.multipleImportanceSampling = true
}

/* ---------------- final still ---------------- */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const channel = typeof MessageChannel !== 'undefined' ? new MessageChannel() : null
const waiting: (() => void)[] = []
if (channel) channel.port1.onmessage = () => waiting.shift()?.()
/** Yields to the browser without the 4 ms timer clamp. */
const yieldNow = () =>
  new Promise<void>((r) => {
    if (!channel) return void setTimeout(r, 0)
    waiting.push(r)
    channel.port2.postMessage(0)
  })

/**
 * Waits until the GPU has finished what was submitted, yielding to the browser meanwhile. Without it,
 * draws pile up in the driver queue: the whole computer lags and the OS may reset the GPU.
 */
async function gpuDone(gl: THREE.WebGLRenderer) {
  const ctx = gl.getContext() as WebGL2RenderingContext
  if (!ctx.fenceSync) return sleep(0)
  const sync = ctx.fenceSync(ctx.SYNC_GPU_COMMANDS_COMPLETE, 0)
  if (!sync) return sleep(0)
  ctx.flush()
  try {
    const t0 = performance.now()
    for (;;) {
      const r = ctx.clientWaitSync(sync, 0, 0)
      if (r === ctx.ALREADY_SIGNALED || r === ctx.CONDITION_SATISFIED || r === ctx.WAIT_FAILED) break
      // short waits: yield instantly; long ones: sleep so the CPU is not spinning
      await (performance.now() - t0 < 4 ? yieldNow() : sleep(2))
    }
  } finally {
    ctx.deleteSync(sync)
  }
}

const fmtEta = (s: number) => (s < 60 ? `${Math.max(1, Math.round(s))} s` : `${Math.floor(s / 60)} min ${String(Math.round(s % 60)).padStart(2, '0')}`)

/** Path-traces the export frame (or region) and returns a PNG. Null when cancelled or failed. */
export async function renderFinalBlob(opts: { label?: string } = {}): Promise<{ blob: Blob; w: number; h: number; limited: boolean } | null> {
  const st = useStore.getState()
  const ctx = viewportApi.ctx
  if (!ctx) return null
  const { gl, scene, camera, setFrameloop } = ctx
  const { crop, w, h, limited } = outputFrame()
  const target = st.final.samples
  const label = opts.label ?? t('Rendu final')
  const ownsProgress = !st.exporting
  if (st.section.enabled) st.notify('info', t('La coupe n’est pas prise en charge par le rendu final : le produit est rendu entier.'))

  const selection = st.selection
  if (selection.length) st.select([])
  if (ownsProgress) resetCancel() // a render queue keeps its own cancel state
  setFrameloop('never')
  if (ownsProgress) st.set({ exporting: { label: t('Préparation de la scène…'), done: 0, total: target } })
  await new Promise((r) => setTimeout(r, 60)) // let React drop outlines / paint the progress
  const restoreOutput = beginOutput(w, h, crop, st.transparentCapture)
  // ground shadow without a traced floor (environment or photo background): the viewport's soft
  // shadow is rendered on its own and multiplied over the traced image
  let shadowLayer: HTMLCanvasElement | null = null
  // solid background: the view's ground (shadow, mirror reflection) goes under the product as is
  const backdrop = !st.transparentCapture && solidBackground() ? (renderBackdrop = captureBackdrop(gl, scene, camera, renderBackdrop)) : null
  if (!backdrop && st.groundShadow && !st.transparentCapture && !wantsSweep()) {
    shadowLayer = withShadowsOnly(scene, () => {
      gl.render(scene, camera)
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      c.getContext('2d')!.drawImage(gl.domElement, 0, 0, w, h)
      return c
    })
  }
  const restoreScene = prepareScene(scene, camera, st.transparentCapture)
  let canvas: HTMLCanvasElement | null = null
  try {
    if (st.final.aiDenoise !== false) void loadDenoiser()
    const p = tracer(gl)
    applyQuality(p)
    // small tiles: each GPU draw stays short (long draws trip the OS GPU watchdog → context loss)
    // tile size adapts so each GPU draw stays short (~25 ms): the computer stays usable
    let tile = TILE
    let batch = 1
    const setTiles = () => p.tiles.set(Math.ceil(w / tile), Math.ceil(h / tile))
    setTiles()
    syncCamera(camera)
    // building the scene for the GPU and compiling the path-tracing shader can take a while (the
    // page may pause meanwhile): say so before it starts
    if (ownsProgress) {
      useStore.getState().set({ exporting: { label: t('Préparation du moteur de rendu (jusqu’à 30 s la première fois)…'), done: 0, total: target, unit: t('Échantillon') } })
      await new Promise((r) => setTimeout(r, 60))
    }
    p.setScene(scene, physCam)
    const t0 = performance.now()
    const limit = st.final.timeLimit * 1000
    let lastUi = 0
    while (p.samples < target) {
      if (exportCancelled()) return null
      if (gl.getContext().isContextLost()) throw new Error(t('le processeur graphique a été réinitialisé (rendu trop lourd) — réduisez la taille, les rebonds ou les échantillons'))
      // submit a batch of tiles, then wait once for the GPU: the GPU stays busy, the queue stays short
      const d0 = performance.now()
      for (let k = 0; k < batch && p.samples < target; k++) p.renderSample()
      await gpuDone(gl)
      const draw = performance.now() - d0
      if (draw < 25 && batch < 64) batch *= 2
      else if (draw > 60) {
        if (batch > 1) batch = Math.max(1, batch >> 1)
        else if (tile > 192 && Math.abs(p.samples - Math.round(p.samples)) < 1e-6) {
          // a single tile is already too long: smaller tiles (only between samples)
          tile = Math.max(192, Math.round(tile * 0.7))
          setTiles()
        }
      }
      const now = performance.now()
      if (limit > 0 && now - t0 > limit && p.samples >= 1) break
      if (now - lastUi > 250) {
        lastUi = now
        const done = p.samples
        const elapsed = (now - t0) / 1000
        const left = done > 0.5 ? (elapsed / done) * (target - done) : 0
        const leftCapped = limit > 0 ? Math.min(left, (limit - (now - t0)) / 1000) : left
        if (ownsProgress)
          useStore.getState().set({
            exporting: {
              label: done < 1 ? t('{label} · premier passage…', { label }) : `${label} · ${t('reste ~{eta}', { eta: fmtEta(leftCapped) })}`,
              // fractional: the bar moves during the first pass too
              done,
              total: target,
              unit: t('Échantillon'),
            },
          })
      }
    }
    let denoised: THREE.DataTexture | null = null
    if (st.final.aiDenoise !== false && aiDenoiserSupported()) {
      if (ownsProgress) useStore.getState().set({ exporting: { label: t('Débruitage IA…'), done: 0, total: 100, unit: '%' } })
      const W = p.target.width
      const H = p.target.height
      const raw = new Float32Array(W * H * 4)
      gl.readRenderTargetPixels(p.target, 0, 0, W, H, raw)
      const out = await denoiseHDR(raw, W, H, (k) => {
        if (ownsProgress) useStore.getState().set({ exporting: { label: t('Débruitage IA…'), done: Math.round(k * 100), total: 100, unit: '%' } })
      })
      if (out) {
        denoised = new THREE.DataTexture(out, W, H, THREE.RGBAFormat, THREE.FloatType)
        denoised.needsUpdate = true
      }
    }
    present(gl, st.transparentCapture, denoised ?? undefined, backdrop)
    denoised?.dispose()
    canvas = composite(w, h, crop)
    if (shadowLayer) {
      const g = canvas.getContext('2d')!
      g.globalCompositeOperation = 'multiply'
      g.drawImage(shadowLayer, 0, 0, canvas.width, canvas.height)
      g.globalCompositeOperation = 'source-over'
    }
  } catch (err) {
    console.error(err)
    st.notify('error', t('Le rendu final a échoué : {e}', { e: err instanceof Error ? err.message : String(err) }))
  } finally {
    restoreScene()
    restoreOutput()
    pt?.reset()
    previewDirty = true
    if (ownsProgress) useStore.getState().set({ exporting: null })
    setFrameloop('demand')
    viewportApi.invalidate?.()
    if (selection.length) useStore.getState().select(selection)
  }
  if (!canvas) return null
  const blob = await new Promise<Blob | null>((r) => canvas!.toBlob(r, 'image/png'))
  return blob ? { blob, w, h, limited } : null
}

/* ---------------- live preview in the viewport ---------------- */

let previewDirty = true
/** AI-denoised preview, valid until the accumulation restarts */
const previewAi: { tex: THREE.DataTexture | null; busy: boolean; epoch: number } = { tex: null, busy: false, epoch: 0 }
function resetPreviewAi() {
  previewAi.epoch++
  previewAi.tex?.dispose()
  previewAi.tex = null
}
let lastChange = 0
const lastCam = new THREE.Matrix4()
const lastProj = new THREE.Matrix4()
let lastEnv: unknown = null
let lastStatus = 0

/** Something the path tracer reads changed: rebuild shortly (debounced while sliders move). */
export function markPreviewDirty() {
  previewDirty = true
  lastChange = performance.now()
}

/** One frame of the progressive preview; returns false when the fast renderer should draw instead. */
export function previewFrame(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): boolean {
  const st = useStore.getState()
  if (!st.model) return false
  const p = tracer(gl)
  // solid background: the view's ground goes under the product, captured again whenever the image restarts
  const solid = solidBackground()
  const restart = previewDirty || scene.environment !== lastEnv || !camera.matrixWorld.equals(lastCam) || !camera.projectionMatrix.equals(lastProj)
  if (solid && (restart || !previewBackdrop)) previewBackdrop = captureBackdrop(gl, scene, camera, previewBackdrop)
  const restore = prepareScene(scene, camera, false)
  try {
    if (previewDirty || scene.environment !== lastEnv) {
      if (performance.now() - lastChange < 250) return false
      applyQuality(p)
      p.tiles.set(Math.ceil(gl.domElement.width / TILE), Math.ceil(gl.domElement.height / TILE))
      syncCamera(camera)
      p.setScene(scene, physCam)
      lastEnv = scene.environment
      previewDirty = false
      lastCam.copy(camera.matrixWorld)
      lastProj.copy(camera.projectionMatrix)
      resetPreviewAi()
    } else if (!camera.matrixWorld.equals(lastCam) || !camera.projectionMatrix.equals(lastProj)) {
      syncCamera(camera)
      p.updateCamera()
      lastCam.copy(camera.matrixWorld)
      lastProj.copy(camera.projectionMatrix)
      resetPreviewAi()
    }
    if (p.samples < st.final.samples) p.renderSample()
    if (p.samples < 1) return false
    // converged: denoise once with the AI network, then show the clean image
    if (p.samples >= st.final.samples && st.final.aiDenoise !== false && aiDenoiserSupported() && !previewAi.busy && !previewAi.tex) {
      previewAi.busy = true
      const epoch = previewAi.epoch
      const W = p.target.width
      const H = p.target.height
      const raw = new Float32Array(W * H * 4)
      gl.readRenderTargetPixels(p.target, 0, 0, W, H, raw)
      void denoiseHDR(raw, W, H).then((out) => {
        previewAi.busy = false
        if (!out || epoch !== previewAi.epoch) return
        const tex = new THREE.DataTexture(out, W, H, THREE.RGBAFormat, THREE.FloatType)
        tex.needsUpdate = true
        previewAi.tex = tex
        viewportApi.invalidate?.()
      })
    }
    present(gl, false, previewAi.tex ?? undefined, solid ? previewBackdrop : null)
  } finally {
    restore()
  }
  const now = performance.now()
  if (now - lastStatus > 300) {
    lastStatus = now
    const samples = Math.floor(p.samples)
    if (st.finalStatus?.samples !== samples) st.set({ finalStatus: { samples, target: st.final.samples } })
  }
  return true
}
