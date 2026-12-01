import * as THREE from 'three'
import { useStore, type EnvLight, type LightShape, type SceneLight } from '../store'
import { getRestBox } from './explode'
import { visibleBox } from './overlay'

/**
 * Lighting: studio rigs (light sources painted into the environment), user environment lights
 * ("HDRI editor"), physical lights around the model, and "click to place a highlight".
 */

/** Distance of environment light sources from the centre of the environment. */
export const ENV_RADIUS = 8

export interface Former {
  shape: LightShape
  intensity: number
  position: [number, number, number]
  scale: [number, number]
  color?: string
}

/** Studio environments built from light sources (the other environments are HDRI files). */
export const RIGS: Record<string, { bg: string; formers: Former[] }> = {
  'studio-light': {
    bg: '#b9bcc2',
    formers: [
      { shape: 'rect', intensity: 2.4, position: [0, 6, 0], scale: [10, 10] },
      { shape: 'rect', intensity: 2.2, position: [-6, 1.5, 1], scale: [2.5, 12] },
      { shape: 'rect', intensity: 2.2, position: [6, 1.5, 1], scale: [2.5, 12] },
      { shape: 'rect', intensity: 1.6, position: [3, 2.5, 6], scale: [5, 3] },
      { shape: 'rect', intensity: 1, position: [0, 2, -8], scale: [16, 6] },
      { shape: 'rect', intensity: 0.5, position: [0, -5, 0], scale: [14, 14], color: '#e8e4dc' },
    ],
  },
  'studio-dark': {
    bg: '#030304',
    formers: [
      { shape: 'rect', intensity: 1.6, position: [0, 6, 0], scale: [4, 4] },
      { shape: 'rect', intensity: 6, position: [-4.5, 1.5, -1.5], scale: [0.6, 8] },
      { shape: 'rect', intensity: 6, position: [4.5, 1.5, -1.5], scale: [0.6, 8] },
      { shape: 'rect', intensity: 0.6, position: [0, 1, 6], scale: [6, 2] },
      { shape: 'ring', intensity: 3, position: [0, 3, -7], scale: [2.5, 2.5] },
    ],
  },
  // very large, overlapping sources: almost shadowless, soft gradients on plastics
  'studio-soft': {
    bg: '#d4d4d8',
    formers: [
      { shape: 'rect', intensity: 2, position: [0, 7, 0], scale: [16, 16] },
      { shape: 'rect', intensity: 1.4, position: [-7, 2, 3], scale: [8, 12] },
      { shape: 'rect', intensity: 1.4, position: [7, 2, 3], scale: [8, 12] },
      { shape: 'rect', intensity: 1.2, position: [0, 2, 8], scale: [14, 8] },
      { shape: 'rect', intensity: 0.9, position: [0, 2, -8], scale: [16, 8] },
      { shape: 'rect', intensity: 0.8, position: [0, -6, 0], scale: [16, 16], color: '#f1efe9' },
    ],
  },
  // premium packshot: big soft top light, tall side strips for long gradient reflections,
  // rim strips behind for crisp silhouettes, soft front fill and a light floor bounce
  'studio-packshot': {
    bg: '#e9e9ec',
    formers: [
      { shape: 'rect', intensity: 3, position: [0, 7, 1], scale: [8, 8] },
      { shape: 'rect', intensity: 4, position: [-6, 2.5, -0.5], scale: [1.4, 10] },
      { shape: 'rect', intensity: 4, position: [6, 2.5, -0.5], scale: [1.4, 10] },
      { shape: 'rect', intensity: 3, position: [-3, 3, -7], scale: [0.8, 8] },
      { shape: 'rect', intensity: 3, position: [3, 3, -7], scale: [0.8, 8] },
      { shape: 'rect', intensity: 1.1, position: [0, 2, 8], scale: [10, 4] },
      { shape: 'rect', intensity: 0.45, position: [0, -5, 0], scale: [14, 14], color: '#f4f4f4' },
    ],
  },
  // dark variant: black room, stronger rims and side strips, softer top, no front fill
  'studio-packshot-dark': {
    bg: '#030303',
    formers: [
      { shape: 'rect', intensity: 2.2, position: [0, 7, 0.5], scale: [6, 6] },
      { shape: 'rect', intensity: 5, position: [-6, 2.5, -1], scale: [1.2, 10] },
      { shape: 'rect', intensity: 5, position: [6, 2.5, -1], scale: [1.2, 10] },
      { shape: 'rect', intensity: 5, position: [-3, 3, -7], scale: [0.7, 8] },
      { shape: 'rect', intensity: 5, position: [3, 3, -7], scale: [0.7, 8] },
      { shape: 'rect', intensity: 0.5, position: [-4, 1.5, 6], scale: [3, 3] },
    ],
  },
  // black room, many thin strips and small sources: crisp highlights on metal and chrome
  'studio-jewel': {
    bg: '#020203',
    formers: [
      { shape: 'rect', intensity: 8, position: [-5, 2, 3], scale: [0.25, 9] },
      { shape: 'rect', intensity: 8, position: [5, 2, 3], scale: [0.25, 9] },
      { shape: 'rect', intensity: 6, position: [-3, 2, -6], scale: [0.2, 9] },
      { shape: 'rect', intensity: 6, position: [3, 2, -6], scale: [0.2, 9] },
      { shape: 'rect', intensity: 3, position: [0, 7, 0], scale: [3, 0.4] },
      { shape: 'circle', intensity: 12, position: [2, 5, 5], scale: [0.6, 0.6] },
      { shape: 'circle', intensity: 12, position: [-4, 4, -4], scale: [0.5, 0.5] },
      { shape: 'ring', intensity: 2.5, position: [0, 1.5, 7], scale: [2, 2] },
    ],
  },
  // a big warm window on the left, dim warm room, cool fill from the right
  window: {
    bg: '#4a4038',
    formers: [
      { shape: 'rect', intensity: 7, position: [-7, 2.5, 1], scale: [5, 6], color: '#fff3dc' },
      { shape: 'rect', intensity: 0.9, position: [0, 5, 0], scale: [14, 14], color: '#d9c9b1' },
      { shape: 'rect', intensity: 0.5, position: [7, 1.5, 0], scale: [6, 8], color: '#c7d3e6' },
      { shape: 'rect', intensity: 0.35, position: [0, 1, 8], scale: [14, 6], color: '#bfae96' },
      { shape: 'rect', intensity: 0.35, position: [0, -5, 0], scale: [16, 16], color: '#8a7663' },
    ],
  },
}

/* ---------------- directions ---------------- */

/** Unit direction for an azimuth (0 = +Z, 90 = +X) and elevation (above the horizon), in degrees. */
export function dirFrom(azimuth: number, elevation: number) {
  const a = THREE.MathUtils.degToRad(azimuth)
  const e = THREE.MathUtils.degToRad(elevation)
  return new THREE.Vector3(Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a))
}
export function anglesOf(d: THREE.Vector3) {
  const n = d.clone().normalize()
  return {
    azimuth: THREE.MathUtils.radToDeg(Math.atan2(n.x, n.z)),
    elevation: THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(n.y, -1, 1))),
  }
}

/** Centre and radius the physical lights are placed around (assembled model). */
export function lightFrame() {
  const box = getRestBox().isEmpty() ? visibleBox() : getRestBox()
  if (box.isEmpty()) return { center: new THREE.Vector3(0, 1, 0), radius: 1 }
  const s = box.getBoundingSphere(new THREE.Sphere())
  return { center: s.center, radius: Math.max(0.05, s.radius) }
}

/* ---------------- new lights ---------------- */

const uid = () => crypto.randomUUID().slice(0, 8)

export function newEnvLight(n: number): EnvLight {
  return { id: uid(), name: `Softbox ${n}`, shape: 'rect', color: '#ffffff', intensity: 3, width: 3, height: 3, azimuth: 45, elevation: 30, on: true }
}

export function newSceneLight(type: SceneLight['type'], n: number): SceneLight {
  return {
    id: uid(),
    name: `${type === 'spot' ? 'Spot' : type === 'point' ? 'Point' : 'Surface'} ${n}`,
    type,
    color: '#ffffff',
    intensity: 1,
    azimuth: -40,
    elevation: 45,
    distance: 3,
    size: 1,
    angle: 35,
    softness: 0.5,
    shadow: type === 'spot',
    on: true,
  }
}

/* ---------------- click a highlight ---------------- */

/**
 * Moves a light so that its reflection appears at the clicked point (the way a photographer moves a
 * soft box): the light goes along the mirror direction of the view ray around the surface normal.
 */
export function placeHighlight(point: THREE.Vector3, normal: THREE.Vector3, camera: THREE.Camera) {
  const st = useStore.getState()
  const target = st.highlightFor
  if (!target) return
  const view = point.clone().sub(camera.getWorldPosition(new THREE.Vector3())).normalize()
  const n = normal.clone().normalize()
  if (n.dot(view) > 0) n.negate()
  const r = view.clone().reflect(n).normalize()
  if (target.kind === 'env') {
    // environment lights live in the environment's own frame, which is rotated by envRotation
    const local = r.applyAxisAngle(new THREE.Vector3(0, 1, 0), -THREE.MathUtils.degToRad(st.envRotation))
    const a = anglesOf(local)
    st.set({ envLights: st.envLights.map((l) => (l.id === target.id ? { ...l, ...a } : l)), highlightFor: null, interaction: 'select' })
  } else {
    const { center, radius } = lightFrame()
    const light = st.lights.find((l) => l.id === target.id)
    if (!light) return
    const pos = point.clone().addScaledVector(r, light.distance * radius)
    const v = pos.sub(center)
    const a = anglesOf(v)
    const distance = Math.max(0.3, v.length() / radius)
    st.set({ lights: st.lights.map((l) => (l.id === target.id ? { ...l, ...a, distance } : l)), highlightFor: null, interaction: 'select' })
  }
}
