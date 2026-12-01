import * as THREE from 'three'
import { useStore, viewportApi, type Pt } from '../store'
import { t } from '../i18n'
import { addImageFile, getAsset } from './assets'
import { cropRect } from './render'
import { lightFrame, anglesOf } from './lighting'
import { fovToFocal } from '../store'

/**
 * Product-in-photo integration: the photo frames the export, the camera is matched to the photo's
 * perspective (vanishing lines, EXIF focal), the product is placed on the photo's ground, the light
 * follows the photo's shadows and colours, and a layered PSD goes to Photoshop / Affinity / Photopea.
 */

/* ---------------- EXIF: 35 mm equivalent focal length ---------------- */

export async function readExifFocal(blob: Blob): Promise<number | null> {
  try {
    const buf = new DataView(await blob.slice(0, 256 * 1024).arrayBuffer())
    if (buf.getUint16(0) !== 0xffd8) return null // not a JPEG
    let o = 2
    while (o + 4 < buf.byteLength) {
      const marker = buf.getUint16(o)
      const len = buf.getUint16(o + 2)
      if (marker === 0xffe1 && buf.getUint32(o + 4) === 0x45786966) return parseTiff(buf, o + 10)
      if ((marker & 0xff00) !== 0xff00) break
      o += 2 + len
    }
  } catch {
    /* unreadable metadata */
  }
  return null
}

function parseTiff(v: DataView, base: number): number | null {
  const le = v.getUint16(base) === 0x4949
  const u16 = (p: number) => v.getUint16(base + p, le)
  const u32 = (p: number) => v.getUint32(base + p, le)
  const ifd = (p: number) => {
    const out = new Map<number, number>()
    const n = u16(p)
    for (let i = 0; i < n; i++) {
      const e = p + 2 + i * 12
      const tag = u16(e)
      const type = u16(e + 2)
      if (type === 3) out.set(tag, u16(e + 8))
      else if (type === 4) out.set(tag, u32(e + 8))
      else if (type === 5) {
        const off = u32(e + 8)
        out.set(tag, u32(off) / (u32(off + 4) || 1))
      }
    }
    return out
  }
  const ifd0 = ifd(u32(4))
  const exifPtr = ifd0.get(0x8769)
  if (!exifPtr) return null
  const exif = ifd(exifPtr)
  const f35 = exif.get(0xa405)
  return f35 && f35 > 0 ? f35 : null
}

/* ---------------- photo import ---------------- */

export async function importPhoto(file: File) {
  const st = useStore.getState()
  const a = await addImageFile(file)
  const exifFocal = await readExifFocal(file)
  st.set({
    backplate: { asset: a.id, on: true },
    showEnvBackground: false,
    aspect: 'photo',
    imageSize: Math.max(a.canvas?.width ?? 2048, a.canvas?.height ?? 2048),
    photoMatch: { ...st.photoMatch, exifFocal },
  })
  st.notify(
    'info',
    exifFocal
      ? t('Photo chargée — focale lue dans l’image : {f} mm (équivalent 24×36). Placez les lignes de fuite puis « Caler la caméra ».', { f: Math.round(exifFocal) })
      : t('Photo chargée. Placez les lignes de fuite sur deux directions du sol, puis « Caler la caméra ».'),
  )
}

/* ---------------- camera match from vanishing lines ---------------- */

type V2 = { x: number; y: number }

/** Frame fraction → normalised image coords (centre = 0, half frame height = 1, y up). */
function toImage(p: Pt, aspect: number): V2 {
  return { x: (p[0] - 0.5) * 2 * aspect, y: -(p[1] - 0.5) * 2 }
}

function intersect(a: [Pt, Pt], b: [Pt, Pt], aspect: number): V2 | null {
  const p1 = toImage(a[0], aspect)
  const p2 = toImage(a[1], aspect)
  const p3 = toImage(b[0], aspect)
  const p4 = toImage(b[1], aspect)
  const d = (p1.x - p2.x) * (p3.y - p4.y) - (p1.y - p2.y) * (p3.x - p4.x)
  if (Math.abs(d) < 1e-9) return null
  const tt = ((p1.x - p3.x) * (p3.y - p4.y) - (p1.y - p3.y) * (p3.x - p4.x)) / d
  return { x: p1.x + tt * (p2.x - p1.x), y: p1.y + tt * (p2.y - p1.y) }
}

/** Frame (CSS px in the viewport) and its aspect. */
function frame() {
  const st = useStore.getState()
  const r = cropRect(st.viewportSize.w, st.viewportSize.h, st.aspect)
  return { r, aspect: r.w / r.h }
}

/** Solves the camera from the two vanishing points; returns an error message or null. */
export function matchCamera(): string | null {
  const st = useStore.getState()
  const ctx = viewportApi.ctx
  if (!ctx || !st.model) return t('Aucun modèle')
  const pm = st.photoMatch
  const { r, aspect } = frame()
  const v1 = intersect(pm.lines.x[0], pm.lines.x[1], aspect)
  const v2 = intersect(pm.lines.z[0], pm.lines.z[1], aspect)
  if (!v1 || !v2) return t('Les deux lignes d’une même direction sont parallèles dans l’image : écartez-les un peu.')
  const f2 = -(v1.x * v2.x + v1.y * v2.y)
  if (f2 <= 0) return t('Ces lignes ne peuvent pas être deux directions perpendiculaires du sol : vérifiez qu’elles suivent bien deux arêtes à angle droit.')
  const f = Math.sqrt(f2) // in half-frame-height units
  // world axes seen from the camera (camera looks down -z, y up)
  const X = new THREE.Vector3(v1.x, v1.y, -f).normalize()
  let Z = new THREE.Vector3(v2.x, v2.y, -f).normalize()
  Z.sub(X.clone().multiplyScalar(X.dot(Z))).normalize()
  let Y = new THREE.Vector3().crossVectors(Z, X)
  if (Y.y < 0) {
    Z = Z.negate()
    Y = new THREE.Vector3().crossVectors(Z, X)
  }
  // camera → world rotation = transpose of [X Y Z]
  const camToWorld = new THREE.Matrix4().makeBasis(X, Y, Z).transpose()
  // field of view: frame height → viewport height
  const frameHalf = Math.atan(1 / f)
  const camFov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(frameHalf) * (st.viewportSize.h / r.h)))
  // ray through the product's foot point
  const o = toImage(pm.origin, aspect)
  const ray = new THREE.Vector3(o.x, o.y, -f).normalize().applyMatrix4(camToWorld)
  if (ray.y >= -1e-3) return t('Placez le point du produit sous la ligne d’horizon (sur le sol de la photo).')
  const { center, radius } = lightFrame()
  const foot = new THREE.Vector3(center.x, 0, center.z)
  const distance = pm.distance > 0 ? pm.distance : (radius * 2.2) / Math.tan(frameHalf)
  const position = foot.clone().addScaledVector(ray, -distance)
  const forward = new THREE.Vector3(0, 0, -1).applyMatrix4(camToWorld)
  const target = position.clone().addScaledVector(forward, distance)
  st.set({ lensShift: { x: 0, y: 0 }, photoMatch: { ...pm, distance } })
  viewportApi.goTo?.(position, target, camFov, true)
  return null
}

/** Re-applies the match after the size (distance) or placement changed. */
export function rematch() {
  const err = matchCamera()
  if (err) useStore.getState().notify('error', err)
}

/** Focal from the photo's metadata, without vanishing lines (keeps the current view direction). */
export function applyExifFocal() {
  const st = useStore.getState()
  const f35 = st.photoMatch.exifFocal
  if (!f35) return
  const { r } = frame()
  const photo = st.backplate.asset ? getAsset(st.backplate.asset) : undefined
  // the 35 mm equivalent applies to the photo's long side (36 mm)
  const portrait = (photo?.aspect ?? 1.5) < 1
  const frameHalf = Math.atan((portrait ? 18 : 12) / f35)
  const camFov = 2 * Math.atan(Math.tan(frameHalf) * (st.viewportSize.h / r.h))
  st.set({ focal: Math.round(fovToFocal(THREE.MathUtils.radToDeg(camFov))) })
}

/* ---------------- light from the photo ---------------- */

/** Screen point → point on the ground (y = 0). */
export function groundAt(clientX: number, clientY: number): THREE.Vector3 | null {
  const ctx = viewportApi.ctx
  if (!ctx) return null
  const rect = ctx.gl.domElement.getBoundingClientRect()
  const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1)
  const rc = new THREE.Raycaster()
  rc.setFromCamera(ndc, ctx.camera)
  return rc.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3())
}

/** A shadow seen in the photo goes from `a` to `b` on the ground: the sun comes from the other side. */
export function sunFromShadow(a: THREE.Vector3, b: THREE.Vector3) {
  const st = useStore.getState()
  const d = b.clone().sub(a).setY(0)
  if (d.lengthSq() < 1e-8) return
  const { azimuth } = anglesOf(d.negate())
  const existing = st.lights.find((l) => l.id === 'photo-sun')
  const sun = {
    id: 'photo-sun',
    name: t('Soleil (photo)'),
    type: 'spot' as const,
    color: existing?.color ?? '#fff4e0',
    intensity: existing?.intensity ?? 2.5,
    azimuth,
    elevation: existing?.elevation ?? 40,
    distance: 14,
    size: 1,
    angle: 9,
    softness: 0.35,
    shadow: true,
    on: true,
  }
  st.set({ lights: existing ? st.lights.map((l) => (l.id === 'photo-sun' ? sun : l)) : [...st.lights, sun] })
  st.notify('info', t('Lumière orientée comme les ombres de la photo. Réglez sa hauteur et sa couleur dans Lumière → Lumières.'))
}

/** Colour of the photo at a frame point, normalised to a light colour (brightest channel = 1). */
export function photoColorAt(p: Pt): string | null {
  const st = useStore.getState()
  const a = st.backplate.asset ? getAsset(st.backplate.asset) : undefined
  if (!a?.canvas) return null
  const x = Math.min(a.canvas.width - 1, Math.max(0, Math.round(p[0] * a.canvas.width)))
  const y = Math.min(a.canvas.height - 1, Math.max(0, Math.round(p[1] * a.canvas.height)))
  const d = a.canvas.getContext('2d')!.getImageData(x, y, 1, 1).data
  const m = Math.max(d[0], d[1], d[2], 1)
  const c = new THREE.Color(d[0] / m, d[1] / m, d[2] / m)
  return `#${c.getHexString()}`
}

/* ---------------- the photo as environment ---------------- */

let envCache: { id: string; tex: THREE.Texture } | null = null
/** Equirectangular environment made from the photo (mirrored to close the seam). */
export function photoEnvironment(id: string): THREE.Texture | null {
  if (envCache?.id === id) return envCache.tex
  const a = getAsset(id)
  if (!a?.canvas) return null
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 512
  const g = c.getContext('2d')!
  g.filter = 'blur(6px)'
  g.drawImage(a.canvas, 0, 0, 512, 512)
  g.save()
  g.translate(1024, 0)
  g.scale(-1, 1)
  g.drawImage(a.canvas, 0, 0, 512, 512)
  g.restore()
  const tex = new THREE.CanvasTexture(c)
  tex.mapping = THREE.EquirectangularReflectionMapping
  tex.colorSpace = THREE.SRGBColorSpace
  envCache?.tex.dispose()
  envCache = { id, tex }
  return tex
}
