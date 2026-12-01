import * as THREE from 'three'
import { DEFAULT_FINAL, useStore, viewportApi, type Aspect } from '../store'
import { t } from '../i18n'
import { fitView } from './render'
import { getRestBox } from './explode'
import { visibleBox } from './overlay'

/**
 * "Premium packshot": one click sets up a high-end catalogue look — dedicated soft studio light,
 * seamless pure background, long lens, slightly elevated 3/4 view with straight verticals, neutral
 * colour rendering, generous margins, and the final-quality engine tuned for clean results.
 * Everything stays editable afterwards (and Ctrl+Z restores the previous set-up).
 */

export type PackshotLook = 'white' | 'black' | 'grey'

export const PACKSHOT_LOOKS: { id: PackshotLook; name: string; hint: string; swatch: string }[] = [
  { id: 'white', name: 'Blanc pur', hint: 'Fond blanc sans raccord, ombre douce', swatch: 'linear-gradient(180deg, #ffffff, #f2f2f2)' },
  { id: 'black', name: 'Noir profond', hint: 'Fond noir, reflet au sol, contours éclairés', swatch: 'linear-gradient(180deg, #1c1c1e, #000000)' },
  { id: 'grey', name: 'Gris doux', hint: 'Gris très clair, rendu catalogue', swatch: 'linear-gradient(180deg, #f5f5f7, #e8e8ed)' },
]

/** Three-quarter view: 32° to the right of the front. */
const VIEW_AZIMUTH = 32

const BG: Record<PackshotLook, string> = { white: '#ffffff', black: '#000000', grey: '#f5f5f7' }

/** Level the camera, then shift the lens so the subject stays put (straight verticals). */
export function straightenVerticals(maxShift = 0.6): boolean {
  const ctx = viewportApi.ctx
  if (!ctx?.controls) return false
  const { camera, controls } = ctx
  const v = controls.target.clone().sub(camera.position)
  const horiz = Math.hypot(v.x, v.z)
  if (horiz < 1e-6) return false
  const pitch = Math.atan2(v.y, horiz)
  const y = Math.tan(pitch) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2))
  if (Math.abs(y) > maxShift) return false
  controls.target.y = camera.position.y
  controls.update()
  useStore.getState().set({ lensShift: { x: useStore.getState().lensShift.x, y } })
  return true
}

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))

export async function applyPackshot(look: PackshotLook) {
  const st = useStore.getState()
  if (!st.model || !viewportApi.ctx) return
  // tall products → 4:5, wide ones → 4:3, otherwise square
  const box = getRestBox().isEmpty() ? visibleBox() : getRestBox()
  const size = box.getSize(new THREE.Vector3())
  const width = Math.max(size.x, size.z)
  const aspect: Aspect = size.y > width * 1.25 ? '4:5' : width > size.y * 1.4 ? '4:3' : '1:1'
  const ratio = aspect === '4:5' ? 4 / 5 : aspect === '4:3' ? 4 / 3 : 1

  st.set({
    // light: dedicated soft studio, no extra sources
    envId: look === 'black' ? 'studio-packshot-dark' : 'studio-packshot',
    envIntensity: 1,
    // the studio is built facing +Z: turn it with the camera so key, strips and rims stay symmetric
    envRotation: VIEW_AZIMUTH,
    envLights: [],
    lights: [],
    // seamless background
    showEnvBackground: false,
    bgColor: BG[look],
    backplate: { ...st.backplate, on: false },
    groundShadow: look !== 'black',
    groundReflect: look === 'black' ? { on: true, strength: 0.35, blur: 0.12 } : { on: false, strength: 0.35, blur: 0.3 },
    // faithful colours, crisp but natural image
    toneMapping: 'neutral',
    imageStyle:
      look === 'black'
        ? { exposure: 0.1, contrast: 0.1, saturation: 0.02, temperature: 0, tint: 0, vignette: 0, bloom: 0, chromatic: 0 }
        : { exposure: 0.25, contrast: 0.06, saturation: 0.04, temperature: -0.03, tint: 0, vignette: 0, bloom: 0, chromatic: 0 },
    dof: { ...st.dof, enabled: false },
    renderStyle: 'real',
    // framing
    aspect,
    transparentCapture: false,
    region: null,
    focal: 85,
    lensShift: { x: 0, y: 0 },
    // final-quality engine tuned for clean product renders
    renderEngine: 'final',
    // clean in a few minutes on an ordinary GPU: 6 bounces are enough for opaque products, the
    // denoiser cleans the rest and the time limit keeps the computer usable (all adjustable)
    final: { ...DEFAULT_FINAL, samples: 512, bounces: 6, transmissive: 6, glossyFilter: 0.2, denoise: 0.45, timeLimit: 180, floor: 'sweep', autoWhite: look !== 'black' },
    explode: { ...st.explode, amount: 0 },
    section: { ...st.section, enabled: false },
    selection: [],
    selectedId: null,
  })
  await nextFrame() // let the focal change (dolly) apply
  // three-quarter front view, slightly from above (like a product on a table seen at eye level)
  const az = THREE.MathUtils.degToRad(VIEW_AZIMUTH)
  const el = THREE.MathUtils.degToRad(12)
  viewportApi.frame?.(new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)))
  await new Promise((r) => setTimeout(r, 700)) // camera tween
  fitView(ratio, 1.32)
  // keep vertical edges vertical (the lens shift keeps the product centred)
  straightenVerticals()
  useStore.getState().notify('info', t('Packshot « {name} » prêt : vérifiez le cadrage puis « Exporter l’image » (qualité finale).', { name: t(PACKSHOT_LOOKS.find((l) => l.id === look)!.name) }))
}
