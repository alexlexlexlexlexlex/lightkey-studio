import * as THREE from 'three'
import type { SectionSettings } from '../store'
import type { Part } from './model'
import { getRestBox } from './explode'
import { clippableMaterials, realMaterials } from './display'

/**
 * Cross-section with filled caps (stencil technique).
 * For each cut part: back faces increment the stencil, front faces decrement it, so the
 * stencil is non-zero exactly inside the solid at the cutting plane. A big plane drawn right
 * after, with stencil test != 0, fills that area, then resets the stencil for the next part.
 * Helpers live on layer 1 so ContactShadows (layer 0 camera) ignores them.
 */

export type PartSectionMode = 'cap' | 'cut' | 'exclude'
export const HELPER_LAYER = 1

export const plane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0)
const planes = [plane]

let scene: THREE.Scene | null = null
const capsGroup = new THREE.Group()
capsGroup.name = 'section-caps'
let helpers: THREE.Object3D[] = []
let capMaterials: THREE.Material[] = []

export const partSectionMode = (mesh: THREE.Object3D): PartSectionMode => mesh.userData.sectionMode ?? 'cap'

export function attachScene(s: THREE.Scene) {
  scene = s
  if (capsGroup.parent !== s) s.add(capsGroup)
}

const stencilBack = new THREE.MeshBasicMaterial({
  side: THREE.BackSide,
  colorWrite: false,
  depthWrite: false,
  depthTest: false,
  transparent: true,
  clippingPlanes: planes,
  stencilWrite: true,
  stencilFunc: THREE.AlwaysStencilFunc,
  stencilFail: THREE.IncrementWrapStencilOp,
  stencilZFail: THREE.IncrementWrapStencilOp,
  stencilZPass: THREE.IncrementWrapStencilOp,
})
const stencilFront = stencilBack.clone()
stencilFront.side = THREE.FrontSide
stencilFront.stencilFail = THREE.DecrementWrapStencilOp
stencilFront.stencilZFail = THREE.DecrementWrapStencilOp
stencilFront.stencilZPass = THREE.DecrementWrapStencilOp
stencilFront.clippingPlanes = planes

/* ---- hatch material: screen-space diagonal lines, density preserved in hi-res exports ---- */
const hatchUniforms = { uHatchScale: { value: 1 }, uLineColor: { value: new THREE.Color('#1f2937') } }

function capStencil(m: THREE.Material) {
  m.stencilWrite = true
  m.stencilRef = 0
  m.stencilFunc = THREE.NotEqualStencilFunc
  m.stencilFail = THREE.ReplaceStencilOp
  m.stencilZFail = THREE.ReplaceStencilOp
  m.stencilZPass = THREE.ReplaceStencilOp
  m.side = THREE.DoubleSide
  m.transparent = true // keeps caps out of the transmission pass (glass)
  return m
}

function makeCapMaterial(s: SectionSettings, mesh: THREE.Mesh): THREE.Material {
  if (s.fill === 'solid') return capStencil(new THREE.MeshBasicMaterial({ color: s.fillColor }))
  if (s.fill === 'hatch') {
    const m = new THREE.MeshBasicMaterial({ color: s.fillColor })
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uHatchScale = hatchUniforms.uHatchScale
      shader.uniforms.uLineColor = hatchUniforms.uLineColor
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', 'uniform float uHatchScale;\nuniform vec3 uLineColor;\nvoid main() {')
        .replace(
          '#include <dithering_fragment>',
          `#include <dithering_fragment>
           float d = (gl_FragCoord.x + gl_FragCoord.y) / (9.0 * uHatchScale);
           float line = smoothstep(0.42, 0.5, abs(fract(d) - 0.5));
           gl_FragColor.rgb = mix(gl_FragColor.rgb, uLineColor, line);`,
        )
    }
    m.customProgramCacheKey = () => 'hatch'
    return capStencil(m)
  }
  const src = realMaterials(mesh)[0] as THREE.MeshPhysicalMaterial
  const color = src.color ? src.color.clone() : new THREE.Color('#999')
  // glass / liquids: show the tint it would have in volume rather than plain white
  if (src.transmission > 0) color.multiply(src.attenuationColor ?? new THREE.Color('#ffffff')).lerp(new THREE.Color('#dbeafe'), 0.25)
  return capStencil(new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0 }))
}

/** Updates the plane from settings. Returns nothing; cheap, called every change and every video frame. */
export function updatePlane(s: Pick<SectionSettings, 'axis' | 'position' | 'flip'>) {
  const box = getRestBox()
  if (box.isEmpty()) return
  const i = s.axis === 'x' ? 0 : s.axis === 'y' ? 1 : 2
  const min = box.min.getComponent(i)
  const max = box.max.getComponent(i)
  const pad = (max - min) * 0.02
  const coord = min - pad + s.position * (max - min + 2 * pad)
  const n = new THREE.Vector3().setComponent(i, s.flip ? 1 : -1)
  // keep the side the normal points to: n·p + c >= 0
  plane.set(n, -n.getComponent(i) * coord)

  // orient caps: a plane facing the removed side, centred on the model
  const center = box.getCenter(new THREE.Vector3())
  center.setComponent(i, coord)
  capsGroup.position.copy(center)
  capsGroup.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n.clone().negate())
}

function clearHelpers() {
  for (const h of helpers) h.parent?.remove(h)
  helpers = []
  capsGroup.clear()
  capMaterials.forEach((m) => m.dispose())
  capMaterials = []
}

/** Rebuilds clipping + caps for all parts. Call when settings, parts or materials change. */
export function syncSection(parts: Part[], s: SectionSettings) {
  clearHelpers()
  for (const p of parts) {
    const mode = partSectionMode(p.mesh)
    const clip = s.enabled && mode !== 'exclude'
    for (const m of clippableMaterials(p.mesh)) {
      m.clippingPlanes = clip ? planes : null
      m.clipShadows = true
    }
  }
  if (!s.enabled || !scene) return
  updatePlane(s)

  const box = getRestBox()
  const size = box.getSize(new THREE.Vector3()).length() * 4 || 20
  const capGeo = new THREE.PlaneGeometry(size, size)
  let order = 1000
  for (const p of parts) {
    if (partSectionMode(p.mesh) !== 'cap' || p.mesh.userData.hidden || p.mesh.userData.ghost) continue
    const back = new THREE.Mesh(p.mesh.geometry, stencilBack)
    const front = new THREE.Mesh(p.mesh.geometry, stencilFront)
    for (const h of [back, front]) {
      h.renderOrder = order
      h.layers.set(HELPER_LAYER)
      h.raycast = () => {}
      h.userData.sectionHelper = true
      p.mesh.add(h)
      helpers.push(h)
    }
    const capMat = makeCapMaterial(s, p.mesh)
    capMaterials.push(capMat)
    const cap = new THREE.Mesh(capGeo, capMat)
    cap.renderOrder = order + 1
    cap.layers.set(HELPER_LAYER)
    cap.raycast = () => {}
    capsGroup.add(cap)
    order += 2
  }
}

/** Keeps hatch density constant in pixels relative to the on-screen view (hi-res exports). */
export function setHatchScale(scale: number) {
  hatchUniforms.uHatchScale.value = scale
}
