import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js'
import { useStore, type ImageStyle } from '../store'
import { getAsset } from './assets'

/**
 * Final image: exposure, image style (white balance, contrast, saturation, vignette, bloom,
 * chromatic aberration), depth of field, backplate photo and lens shift.
 *
 * Every frame — on screen and in every export — goes through `renderFrame`. Without any effect it
 * is a plain `renderer.render`; otherwise an EffectComposer renders the scene in HDR, applies depth
 * of field and bloom, tone-maps, then a grading pass composites the background (colour or photo)
 * under the product so a white backdrop stays exactly white.
 */

export const STYLE_PRESETS: { id: string; name: string; style: ImageStyle }[] = [
  { id: 'neutral', name: 'Neutre', style: { exposure: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0, vignette: 0, bloom: 0, chromatic: 0 } },
  { id: 'catalogue', name: 'Catalogue', style: { exposure: 0.3, contrast: 0.12, saturation: 0.06, temperature: 0, tint: 0, vignette: 0, bloom: 0, chromatic: 0 } },
  { id: 'contrast', name: 'Contrasté', style: { exposure: 0, contrast: 0.3, saturation: 0.12, temperature: 0, tint: 0, vignette: 0.25, bloom: 0, chromatic: 0 } },
  { id: 'warm', name: 'Chaud', style: { exposure: 0.1, contrast: 0.08, saturation: 0.08, temperature: 0.4, tint: 0.05, vignette: 0.1, bloom: 0, chromatic: 0 } },
  { id: 'cool', name: 'Froid technique', style: { exposure: 0.1, contrast: 0.1, saturation: -0.2, temperature: -0.35, tint: 0, vignette: 0, bloom: 0, chromatic: 0 } },
  { id: 'cinema', name: 'Cinéma', style: { exposure: -0.1, contrast: 0.2, saturation: -0.05, temperature: 0.1, tint: 0, vignette: 0.5, bloom: 0.35, chromatic: 0.35 } },
]

/* ---------------- lens shift (vertical / horizontal decentring) ---------------- */

/** Projection with a lens shift (fraction of the frame), read from camera.userData.shift. */
function shiftedProjection(this: THREE.PerspectiveCamera) {
  const shift = (this.userData.shift as { x: number; y: number } | undefined) ?? { x: 0, y: 0 }
  const near = this.near
  let top = (near * Math.tan(THREE.MathUtils.DEG2RAD * 0.5 * this.fov)) / this.zoom
  let height = 2 * top
  let width = this.aspect * height
  let left = -0.5 * width
  // shift the whole frame before cropping, so exports and the viewport match
  left += shift.x * width
  top += shift.y * height
  const view = this.view
  if (view !== null && view.enabled) {
    left += (view.offsetX * width) / view.fullWidth
    top -= (view.offsetY * height) / view.fullHeight
    width *= view.width / view.fullWidth
    height *= view.height / view.fullHeight
  }
  const skew = this.filmOffset
  if (skew !== 0) left += (near * skew) / this.getFilmWidth()
  this.projectionMatrix.makePerspective(left, left + width, top, top - height, near, this.far, this.coordinateSystem, this.reversedDepth)
  this.projectionMatrixInverse.copy(this.projectionMatrix).invert()
}

/** Replaces the camera projection so it includes a lens shift. */
export function installLensShift(camera: THREE.PerspectiveCamera) {
  camera.updateProjectionMatrix = shiftedProjection
}
export function setLensShift(camera: THREE.PerspectiveCamera, x: number, y: number) {
  camera.userData.shift = { x, y }
  camera.updateProjectionMatrix()
}

/* ---------------- grading pass ---------------- */

const GradeShader = {
  name: 'LightkeyGrade',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tBack: { value: null as THREE.Texture | null },
    bgMode: { value: 0 }, // 0 = none (transparent / environment), 1 = colour, 2 = photo
    bgColor: { value: new THREE.Vector3(0, 0, 0) },
    backScale: { value: new THREE.Vector2(1, 1) },
    backOffset: { value: new THREE.Vector2(0, 0) },
    crop: { value: new THREE.Vector4(0, 0, 1, 1) }, // framed region in uv (vignette, photo)
    aspect: { value: 1 },
    contrast: { value: 0 },
    saturation: { value: 0 },
    temperature: { value: 0 },
    tint: { value: 0 },
    vignette: { value: 0 },
    chromatic: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tBack;
    uniform int bgMode;
    uniform vec3 bgColor;
    uniform vec2 backScale;
    uniform vec2 backOffset;
    uniform vec4 crop;
    uniform float aspect;
    uniform float contrast;
    uniform float saturation;
    uniform float temperature;
    uniform float tint;
    uniform float vignette;
    uniform float chromatic;
    varying vec2 vUv;
    void main() {
      vec2 f = (vUv - crop.xy) / crop.zw; // position inside the framed image
      vec4 c = texture2D(tDiffuse, vUv);
      if (chromatic > 0.0) {
        vec2 d = (f - 0.5) * chromatic * 0.008 * crop.zw;
        c.r = texture2D(tDiffuse, vUv + d).r;
        c.b = texture2D(tDiffuse, vUv - d).b;
      }
      // grade the rendered pixels (premultiplied: grade the straight colour)
      float a = c.a;
      vec3 col = a > 0.0001 ? c.rgb / a : vec3(0.0);
      col *= vec3(1.0 + 0.12 * temperature, 1.0 - 0.06 * tint, 1.0 - 0.12 * temperature);
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, 1.0 + saturation);
      col = (col - 0.5) * (1.0 + contrast) + 0.5;
      col = clamp(col, 0.0, 1.0) * a;
      // background under the product
      if (bgMode == 1) {
        col += bgColor * (1.0 - a);
        a = 1.0;
      } else if (bgMode == 2) {
        vec3 b = texture2D(tBack, clamp(f, 0.0, 1.0) * backScale + backOffset).rgb;
        col += b * (1.0 - a);
        a = 1.0;
      }
      if (vignette > 0.0) {
        vec2 v = (f - 0.5) * vec2(aspect, 1.0) / max(aspect, 1.0);
        col *= 1.0 - vignette * smoothstep(0.2, 0.75, length(v) * 1.15);
      }
      gl_FragColor = vec4(col, a);
    }`,
}

/* ---------------- composer ---------------- */

interface Chain {
  composer: EffectComposer
  render: RenderPass
  bokeh: BokehPass
  bloom: UnrealBloomPass
  grade: ShaderPass
  w: number
  h: number
}
let chain: Chain | null = null

function getChain(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, w: number, h: number): Chain {
  if (chain && chain.render.scene === scene && chain.render.camera === camera) {
    if (chain.w !== w || chain.h !== h) {
      chain.composer.setSize(w, h)
      chain.bloom.setSize(w, h)
      chain.w = w
      chain.h = h
    }
    return chain
  }
  const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4, stencilBuffer: true })
  const composer = new EffectComposer(gl, rt)
  composer.setPixelRatio(1)
  composer.setSize(w, h)
  const render = new RenderPass(scene, camera, undefined, new THREE.Color(0, 0, 0), 0)
  const bokeh = new BokehPass(scene, camera, { focus: 5, aperture: 0.01, maxblur: 0.012 })
  // keep the (blurred) alpha: the background is composited later and transparent exports need it
  const bm = (bokeh as unknown as { materialBokeh: THREE.ShaderMaterial }).materialBokeh
  bm.fragmentShader = bm.fragmentShader.replace('gl_FragColor.a = 1.0;', '')
  bm.needsUpdate = true
  const bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.5, 0.45, 0.9)
  const grade = new ShaderPass(GradeShader)
  composer.addPass(render)
  composer.addPass(bokeh)
  composer.addPass(bloom)
  composer.addPass(new OutputPass())
  composer.addPass(grade)
  chain = { composer, render, bokeh, bloom, grade, w, h }
  return chain
}

/** Is the style different from a plain render (exposure alone needs no composer)? */
const styled = (s: ImageStyle) => s.contrast !== 0 || s.saturation !== 0 || s.temperature !== 0 || s.tint !== 0 || s.vignette > 0 || s.bloom > 0 || s.chromatic > 0

/* backplate texture in display values (the shader composites after tone mapping) */
let backTex: THREE.Texture | null = null
let backId: string | null = null
function backplateTexture(id: string) {
  const a = getAsset(id)
  if (!a?.canvas) return null
  if (backId !== id || !backTex || backTex.image !== a.canvas) {
    backTex?.dispose()
    backTex = new THREE.Texture(a.canvas)
    backTex.colorSpace = THREE.NoColorSpace
    backTex.needsUpdate = true
    backId = id
  }
  return { tex: backTex, aspect: a.aspect }
}

/** Depth-of-field values driven by the animation timeline (null = the store's). */
let dofOverride: { enabled: boolean; focus: number } | null = null
export const setDofOverride = (d: { enabled: boolean; focus: number } | null) => (dofOverride = d)

export interface FrameOptions {
  /** framed region as a fraction of the output (viewport: the export crop; exports: the whole image) */
  crop?: { x: number; y: number; w: number; h: number }
  transparent?: boolean
}

/** Renders one frame with the image settings (screen and exports). */
export function renderFrame(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, opts: FrameOptions = {}) {
  const st = useStore.getState()
  const style = st.imageStyle
  gl.toneMappingExposure = Math.pow(2, style.exposure)
  const photo = st.backplate.on && st.backplate.asset && !st.showEnvBackground && !opts.transparent ? backplateTexture(st.backplate.asset) : null
  const dof = dofOverride ? { ...st.dof, ...dofOverride } : st.dof
  const needsChain = styled(style) || dof.enabled || !!photo
  if (!needsChain) {
    gl.render(scene, camera)
    return
  }
  const size = gl.getDrawingBufferSize(new THREE.Vector2())
  const c = getChain(gl, scene, camera, size.x, size.y)
  const crop = opts.crop ?? { x: 0, y: 0, w: 1, h: 1 }

  // depth of field
  c.bokeh.enabled = dof.enabled
  if (dof.enabled) {
    const u = c.bokeh.uniforms as Record<string, THREE.IUniform>
    u.focus.value = dof.focus
    u.aperture.value = 0.06 / Math.max(0.7, dof.fStop)
    u.maxblur.value = 0.02
    u.aspect.value = size.x / size.y
    u.nearClip.value = camera.near
    u.farClip.value = camera.far
  }
  // bloom
  c.bloom.enabled = style.bloom > 0
  c.bloom.strength = style.bloom * 1.2
  c.bloom.radius = 0.35 + style.bloom * 0.3
  c.bloom.threshold = 0.85

  // background: a solid colour or a photo is composited after tone mapping (stays exact)
  const g = c.grade.uniforms
  const colourBg = !st.showEnvBackground && !opts.transparent
  g.bgMode.value = photo ? 2 : colourBg ? 1 : 0
  // the grading pass works on display values: use the CSS colour as sRGB, not linear
  const bg = new THREE.Color(st.bgColor).getRGB(new THREE.Color(), THREE.SRGBColorSpace)
  g.bgColor.value.set(bg.r, bg.g, bg.b)
  if (photo) {
    g.tBack.value = photo.tex
    // "cover" fit of the photo in the framed region
    const frameAspect = (crop.w * size.x) / (crop.h * size.y)
    if (photo.aspect > frameAspect) {
      const k = frameAspect / photo.aspect
      g.backScale.value.set(k, 1)
      g.backOffset.value.set((1 - k) / 2, 0)
    } else {
      const k = photo.aspect / frameAspect
      g.backScale.value.set(1, k)
      g.backOffset.value.set(0, (1 - k) / 2)
    }
  }
  // crop is given top-left based; uv is bottom-left based
  g.crop.value.set(crop.x, 1 - crop.y - crop.h, crop.w, crop.h)
  g.aspect.value = (crop.w * size.x) / (crop.h * size.y)
  g.contrast.value = style.contrast
  g.saturation.value = style.saturation
  g.temperature.value = style.temperature
  g.tint.value = style.tint
  g.vignette.value = style.vignette
  g.chromatic.value = style.chromatic

  const prevBg = scene.background
  if (g.bgMode.value !== 0) scene.background = null
  try {
    c.composer.render()
  } finally {
    scene.background = prevBg
  }
}

/** Distance from the camera to a world point (depth-of-field focus). */
export function focusDistance(camera: THREE.Camera, p: THREE.Vector3) {
  const dir = camera.getWorldDirection(new THREE.Vector3())
  return p.clone().sub(camera.getWorldPosition(new THREE.Vector3())).dot(dir)
}
