import * as THREE from 'three'
import { Zip, ZipPassThrough } from 'fflate'
import { renderFrame } from './post'
import { advance } from '@react-three/fiber'
import { ASPECTS, useStore, viewportApi, type Aspect } from '../store'
import { applyExplode } from './explode'
import { setHatchScale, updatePlane } from './section'
import { setLineResolution } from './display'
import { drawOverlay, visibleBox } from './overlay'
import { flowClock } from './flows'
import { t } from '../i18n'
import { getAsset } from './assets'
import { isDesktop, saveWithDialog } from './desktop'

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** The part of the viewport (CSS px) that will be exported for a given aspect ratio. */
export function cropRect(W: number, H: number, aspect: Aspect): Rect {
  // 'photo': the frame takes the proportions of the background photo
  const ratio = aspect === 'photo' ? photoRatio() : ASPECTS.find((a) => a.id === aspect)?.ratio
  if (!ratio || !W || !H) return { x: 0, y: 0, w: W, h: H }
  let w = W
  let h = W / ratio
  if (h > H) {
    h = H
    w = H * ratio
  }
  return { x: (W - w) / 2, y: (H - h) / 2, w, h }
}

function photoRatio() {
  const b = useStore.getState().backplate
  const a = b.asset ? getAsset(b.asset) : undefined
  return a?.canvas ? a.aspect : null
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)

export function imageDims(crop: Rect, longEdge: number) {
  const k = longEdge / Math.max(crop.w, crop.h)
  return { w: Math.round(crop.w * k), h: Math.round(crop.h * k) }
}

/** Video frame: the export framing, or 16:9 when the framing follows the window ("View"). */
export function videoCrop(vw: number, vh: number, aspect: Aspect) {
  return cropRect(vw, vh, aspect === 'view' || aspect === 'photo' ? '16:9' : aspect)
}

/**
 * Camera distance from the sphere's centre so that the sphere fits in the export frame `crop`
 * (a part of the viewport of size vw × vh) with a small margin.
 */
export function fitDistance(radius: number, fovDeg: number, crop: Rect, vw: number, vh: number, margin = 1.06) {
  const t = Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2)
  const vHalf = Math.atan((t * crop.h) / Math.max(1, vh))
  const hHalf = Math.atan((t * (vw / Math.max(1, vh)) * crop.w) / Math.max(1, vw))
  return (radius * margin) / Math.sin(Math.min(vHalf, hHalf))
}

export function videoDims(crop: Rect, shortEdge: number) {
  const k = shortEdge / Math.min(crop.w, crop.h)
  return { w: even(crop.w * k), h: even(crop.h * k) }
}

function maxRenderSize(gl: THREE.WebGLRenderer) {
  const ctx = gl.getContext()
  const dims = ctx.getParameter(ctx.MAX_VIEWPORT_DIMS) as Int32Array
  return Math.min(ctx.getParameter(ctx.MAX_RENDERBUFFER_SIZE) as number, dims[0], dims[1], 8192)
}

/**
 * Switches the renderer to an off-screen sized output showing exactly the crop region,
 * hides UI helpers (selection outline…). Returns the restore function.
 */
export function beginOutput(w: number, h: number, crop: Rect, transparent: boolean) {
  const { gl, scene, camera } = viewportApi.ctx!
  const css = gl.getSize(new THREE.Vector2())
  const prevPR = gl.getPixelRatio()
  const prevBg = scene.background
  const prevAlpha = gl.getClearAlpha()
  const hidden: THREE.Object3D[] = []
  scene.traverse((o) => {
    if (o.userData.captureHidden && o.visible) hidden.push(o)
  })
  hidden.forEach((o) => (o.visible = false))
  if (transparent) {
    scene.background = null
    gl.setClearAlpha(0)
  }
  gl.setPixelRatio(1)
  gl.setSize(w, h, false)
  camera.setViewOffset(css.x, css.y, crop.x, crop.y, crop.w, crop.h)
  camera.updateProjectionMatrix()
  const scale = w / crop.w
  setHatchScale(scale)
  setLineResolution(w, h, scale)

  return () => {
    hidden.forEach((o) => (o.visible = true))
    scene.background = prevBg
    gl.setClearAlpha(prevAlpha)
    gl.setPixelRatio(prevPR)
    gl.setSize(css.x, css.y, false)
    camera.clearViewOffset()
    camera.updateProjectionMatrix()
    setHatchScale(prevPR)
    const db = gl.getDrawingBufferSize(new THREE.Vector2())
    setLineResolution(db.x, db.y, prevPR)
  }
}

/** WebGL frame + 2D overlay (annotations, dimensions) composed at output resolution. */
const comp = document.createElement('canvas')
export function composite(w: number, h: number, crop: Rect) {
  const { gl, camera } = viewportApi.ctx!
  if (comp.width !== w || comp.height !== h) {
    comp.width = w
    comp.height = h
  }
  const g = comp.getContext('2d')!
  g.clearRect(0, 0, w, h)
  g.drawImage(gl.domElement, 0, 0)
  if (!overlayOff) drawOverlay(g, camera, { x: 0, y: 0, w, h }, w / crop.w)
  return comp
}

let overlayOff = false
/** Runs an export without the 2D overlay (annotations, dimensions): clean beauty passes. */
export async function withoutOverlay<T>(f: () => Promise<T>): Promise<T> {
  overlayOff = true
  try {
    return await f()
  } finally {
    overlayOff = false
  }
}

function fileBase() {
  const name = useStore.getState().modelName || 'rendu'
  return name.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}-]+/gu, '_').replace(/^_+|_+$/g, '') || 'rendu'
}

export function downloadBlob(blob: Blob, filename: string) {
  // desktop app: the system's "Save as" dialog
  if (isDesktop) {
    void saveWithDialog(blob, filename).catch((err) => {
      console.error(err)
      useStore.getState().notify('error', t('Enregistrement impossible : {e}', { e: err instanceof Error ? err.message : String(err) }))
    })
    return
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000)
}

/* ---------------- Still image ---------------- */

/**
 * Region of the viewport an image export renders and its pixel size: the export frame at the chosen
 * size, or only the selected region of it (same pixel density, fewer pixels).
 */
export function outputFrame() {
  const st = useStore.getState()
  const full = cropRect(st.viewportSize.w, st.viewportSize.h, st.aspect)
  const dims = imageDims(full, st.imageSize)
  const r = st.region
  const crop = r ? { x: full.x + r.x * full.w, y: full.y + r.y * full.h, w: r.w * full.w, h: r.h * full.h } : full
  let w = Math.max(2, Math.round(dims.w * (r ? r.w : 1)))
  let h = Math.max(2, Math.round(dims.h * (r ? r.h : 1)))
  const gl = viewportApi.ctx?.gl
  const k = gl ? Math.min(1, maxRenderSize(gl) / Math.max(w, h)) : 1
  w = Math.floor(w * k)
  h = Math.floor(h * k)
  return { crop, w, h, limited: k < 1 }
}

/** Renders the current view (with overlay) to a PNG blob at the export settings. */
export async function renderImageBlob(): Promise<{ blob: Blob; w: number; h: number; limited: boolean } | null> {
  const st = useStore.getState()
  const ctx = viewportApi.ctx
  if (!ctx) return null
  const { crop, w, h, limited } = outputFrame()

  const restore = beginOutput(w, h, crop, st.transparentCapture)
  let canvas: HTMLCanvasElement | null = null
  try {
    renderFrame(ctx.gl, ctx.scene, ctx.camera, { transparent: st.transparentCapture })
    canvas = composite(w, h, crop)
  } catch (err) {
    console.error(err)
  } finally {
    restore()
  }
  if (!canvas) return null
  const blob = await new Promise<Blob | null>((r) => canvas!.toBlob(r, 'image/png'))
  return blob ? { blob, w, h, limited } : null
}

/** PNG of the current view with the selected engine (fast preview render or final path tracing). */
export async function renderStill(): Promise<{ blob: Blob; w: number; h: number; limited: boolean } | null> {
  if (useStore.getState().renderEngine === 'final') {
    const { renderFinalBlob } = await import('./final')
    return renderFinalBlob()
  }
  return renderImageBlob()
}

/** Crop rectangle for an arbitrary width/height ratio (PDF board slots). */
export function cropRectRatio(W: number, H: number, ratio: number): Rect {
  let w = W
  let h = W / ratio
  if (h > H) {
    h = H
    w = H * ratio
  }
  return { x: (W - w) / 2, y: (H - h) / 2, w, h }
}

/** Renders the current view for an arbitrary ratio / size (used by the PDF board). */
export async function renderRatioBlob(ratio: number, longEdge: number, mime = 'image/jpeg', quality = 0.92) {
  const st = useStore.getState()
  const ctx = viewportApi.ctx
  if (!ctx) return null
  const crop = cropRectRatio(st.viewportSize.w, st.viewportSize.h, ratio)
  let { w, h } = imageDims(crop, longEdge)
  const k = Math.min(1, maxRenderSize(ctx.gl) / Math.max(w, h))
  w = Math.floor(w * k)
  h = Math.floor(h * k)
  const restore = beginOutput(w, h, crop, false)
  let canvas: HTMLCanvasElement | null = null
  try {
    renderFrame(ctx.gl, ctx.scene, ctx.camera)
    canvas = composite(w, h, crop)
  } finally {
    restore()
  }
  return new Promise<Blob | null>((r) => canvas!.toBlob(r, mime, quality))
}

/** Points the camera at what is visible, from its current direction, filling a crop of the given ratio. */
export function fitView(ratio: number, margin = 1.06) {
  const st = useStore.getState()
  const ctx = viewportApi.ctx
  if (!ctx || !st.model) return
  const { camera, controls } = ctx
  const target = controls ? controls.target : new THREE.Vector3()
  const dir = camera.position.clone().sub(target).normalize()
  const box = visibleBox()
  for (const o of viewportApi.frameExtras ?? []) if (o.visible) box.expandByObject(o)
  const sphere = box.getBoundingSphere(new THREE.Sphere())
  const crop = cropRectRatio(st.viewportSize.w, st.viewportSize.h, ratio)
  const t = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)
  const tanV = (t * crop.h) / st.viewportSize.h
  const tanH = (t * camera.aspect * crop.w) / st.viewportSize.w
  const half = Math.atan(Math.min(tanV, tanH))
  const dist = (sphere.radius / Math.sin(half)) * margin
  camera.position.copy(sphere.center).addScaledVector(dir, dist)
  if (controls) {
    controls.target.copy(sphere.center)
    controls.update()
  } else camera.lookAt(sphere.center)
  camera.near = Math.max(dist * 0.002, dist - sphere.radius * 3)
  camera.far = dist + sphere.radius * 6
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
  viewportApi.invalidate?.()
}

export async function captureImage() {
  const st = useStore.getState()
  // translucent parts look almost opaque in the fast view: say what the final render will show
  if (!(await (await import('./translucent')).confirmTranslucentFinal())) return
  const r = await renderStill()
  if (r === null && exportCancelled()) return
  if (!r) {
    st.notify('error', t('La capture a échoué (résolution trop élevée pour ce GPU ?).'))
    return
  }
  downloadBlob(r.blob, `${fileBase()}_${r.w}x${r.h}.png`)
  st.notify('info', t('Image exportée : {w} × {h} px', { w: r.w, h: r.h }) + (r.limited ? ` ${t('(limitée par le GPU)')}` : ''))
}

export { fileBase }

/* ---------------- Video / animation ---------------- */

let cancelRequested = false
export const cancelExport = () => (cancelRequested = true)
export const exportCancelled = () => cancelRequested
export const resetCancel = () => (cancelRequested = false)

const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2)
const clamp01 = (x: number) => Math.min(1, Math.max(0, x))

/** Animation state at normalised time p (0..1). */
function animationAt(p: number) {
  const { video, explode, section } = useStore.getState()
  let amount = explode.amount
  if (video.explode === 'out') amount = easeInOut(clamp01(p / 0.6))
  else if (video.explode === 'outback') {
    amount = p < 0.4 ? easeInOut(p / 0.4) : p < 0.6 ? 1 : easeInOut(1 - (p - 0.6) / 0.4)
  }
  let sectionPos = section.position
  if (video.sectionSweep && section.enabled) {
    // sweep from "nothing cut" to the chosen position over the first half, then hold
    const start = section.flip ? 0 : 1
    sectionPos = start + (section.position - start) * easeInOut(clamp01(p / 0.5))
  }
  const angle = video.rotate ? THREE.MathUtils.degToRad(video.degrees) * p : 0
  return { amount, sectionPos, angle }
}

async function pickDirectory(): Promise<FileSystemDirectoryHandle | null> {
  const w = window as unknown as { showDirectoryPicker?: (o?: object) => Promise<FileSystemDirectoryHandle> }
  if (!w.showDirectoryPicker) return null
  try {
    return await w.showDirectoryPicker({ mode: 'readwrite' })
  } catch {
    return null // user cancelled -> fall back to zip
  }
}

export async function exportVideo() {
  const st = useStore.getState()
  const ctx = viewportApi.ctx
  if (!ctx || !st.model || st.exporting) return
  const { gl, scene, camera, controls, setFrameloop } = ctx
  const v = st.video
  const crop = videoCrop(st.viewportSize.w, st.viewportSize.h, st.aspect)
  let { w, h } = videoDims(crop, v.quality)
  const lim = maxRenderSize(gl)
  if (Math.max(w, h) > lim) {
    const k = lim / Math.max(w, h)
    w = even(w * k)
    h = even(h * k)
  }
  const useTimeline = v.source === 'timeline' && st.animation.clips.length > 0
  const anim = useTimeline ? await import('./animation') : null
  const total = Math.max(1, Math.round((useTimeline ? st.animation.duration : v.duration) * v.fps))
  const subframes = useTimeline ? Math.max(1, v.motionBlur ?? 0) : 1
  const base = fileBase()

  // PNG sequence: ask for a folder first (needs the click gesture), else zip
  const dir = v.format === 'png' ? await pickDirectory() : null

  // ---- encoder setup
  type Enc = {
    add: (i: number) => Promise<void>
    finish: () => Promise<void>
    abort: () => Promise<void>
  }
  let enc: Enc
  if (v.format === 'png') {
    const zipParts: Blob[] = []
    let zipErr: unknown = null
    const zip = dir
      ? null
      : new Zip((err, chunk) => {
          if (err) zipErr = err
          else zipParts.push(new Blob([chunk as BlobPart]))
        })
    enc = {
      add: async (i) => {
        const blob = await new Promise<Blob | null>((res) => comp.toBlob(res, 'image/png'))
        if (!blob) throw new Error('Image vide')
        const name = `${base}_${String(i).padStart(4, '0')}.png`
        if (dir) {
          const fh = await dir.getFileHandle(name, { create: true })
          const ws = await fh.createWritable()
          await ws.write(blob)
          await ws.close()
        } else {
          const entry = new ZipPassThrough(name)
          zip!.add(entry)
          entry.push(new Uint8Array(await blob.arrayBuffer()), true)
          if (zipErr) throw zipErr
        }
      },
      finish: async () => {
        if (zip) {
          zip.end()
          downloadBlob(new Blob(zipParts, { type: 'application/zip' }), `${base}_sequence_${w}x${h}.zip`)
        }
      },
      abort: async () => {
        zip?.terminate()
      },
    }
  } else {
    const mb = await import('mediabunny')
    const codec = v.format === 'mp4' ? 'avc' : 'vp9'
    const ok = await mb.canEncodeVideo(codec, { width: w, height: h })
    if (!ok) {
      st.notify('error', t('Ce navigateur ne sait pas encoder en {f} à {w}×{h}. Essayez une qualité plus basse ou la séquence PNG.', { f: v.format.toUpperCase(), w, h }))
      return
    }
    const target = new mb.BufferTarget()
    const output = new mb.Output({
      format: v.format === 'mp4' ? new mb.Mp4OutputFormat({ fastStart: 'in-memory' }) : new mb.WebMOutputFormat(),
      target,
    })
    comp.width = w
    comp.height = h
    const source = new mb.CanvasSource(comp, { codec, quality: mb.QUALITY_VERY_HIGH, keyFrameInterval: 1 })
    output.addVideoTrack(source, { frameRate: v.fps })
    await output.start()
    enc = {
      add: (i) => source.add(i / v.fps, 1 / v.fps),
      finish: async () => {
        await output.finalize()
        downloadBlob(
          new Blob([target.buffer!], { type: v.format === 'mp4' ? 'video/mp4' : 'video/webm' }),
          `${base}_${w}x${h}.${v.format}`,
        )
      },
      abort: () => output.cancel(),
    }
  }

  // ---- render loop (frame by frame, independent of the GPU speed)
  cancelRequested = false
  st.set({ exporting: { label: t('Rendu vidéo'), done: 0, total }, selectedId: null, hoveredId: null })
  setFrameloop('never')
  const controlsWasEnabled = controls?.enabled ?? true
  if (controls) controls.enabled = false
  const startPos = camera.position.clone()
  const target = controls ? controls.target.clone() : new THREE.Vector3()
  const offset = startPos.clone().sub(target)
  // exploded parts must stay in the frame for the whole turn: move back if needed
  if (!useTimeline && v.explode !== 'none') {
    applyExplode({ ...st.explode, amount: 1 })
    const sphere = visibleBox().getBoundingSphere(new THREE.Sphere())
    applyExplode(st.explode)
    const reach = sphere.radius + sphere.center.distanceTo(target)
    const need = fitDistance(reach, camera.fov, crop, st.viewportSize.w, st.viewportSize.h)
    if (offset.length() < need) offset.setLength(need)
  }
  const envRot = scene.environmentRotation.y
  const bgRot = scene.backgroundRotation.y
  // let React drop the selection outline before the first frame
  await new Promise((r) => setTimeout(r, 50))
  const restore = beginOutput(w, h, crop, false)
  let failed: unknown = null
  let blurCanvas: HTMLCanvasElement | null = null
  const flowT0 = flowClock.t
  flowClock.manual = true
  try {
    for (let i = 0; i < total; i++) {
      if (cancelRequested) break
      flowClock.t = flowT0 + i / v.fps
      if (anim) {
        // timeline: evaluate the clips; motion blur = sub-frames over half a frame, averaged
        for (let k = 0; k < subframes; k++) {
          anim.evaluate((i + (subframes > 1 ? (k / subframes) * 0.5 : 0)) / v.fps)
          advance(performance.now())
          composite(w, h, crop)
          if (subframes > 1) {
            if (!blurCanvas) {
              blurCanvas = document.createElement('canvas')
              blurCanvas.width = w
              blurCanvas.height = h
            }
            const bg = blurCanvas.getContext('2d')!
            bg.globalAlpha = 1 / (k + 1)
            bg.drawImage(comp, 0, 0)
          }
        }
        if (blurCanvas) {
          const cg = comp.getContext('2d')!
          cg.clearRect(0, 0, w, h)
          cg.drawImage(blurCanvas, 0, 0)
        }
        await enc.add(i)
        if (i % 3 === 0 || i === total - 1) {
          useStore.getState().set({ exporting: { label: t('Rendu vidéo'), done: i + 1, total } })
          await new Promise((r) => setTimeout(r, 0))
        }
        continue
      }
      const p = total === 1 ? 0 : i / (v.explode === 'none' && v.rotate && !v.sectionSweep ? total : total - 1)
      const a = animationAt(p)
      // camera orbit around the target (vertical axis)
      const rotated = offset.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), a.angle)
      camera.position.copy(target).add(rotated)
      camera.lookAt(target)
      if (v.lightFollowsCamera) {
        scene.environmentRotation.y = envRot + a.angle
        scene.backgroundRotation.y = bgRot + a.angle
      }
      const s = useStore.getState()
      applyExplode({ ...s.explode, amount: a.amount })
      if (s.section.enabled) updatePlane({ ...s.section, position: a.sectionPos })
      advance(performance.now()) // runs useFrame (contact shadows) + renders
      composite(w, h, crop)
      await enc.add(i)
      if (i % 3 === 0 || i === total - 1) {
        useStore.getState().set({ exporting: { label: t('Rendu vidéo'), done: i + 1, total } })
        await new Promise((r) => setTimeout(r, 0)) // let the progress UI paint
      }
    }
  } catch (err) {
    failed = err
  }
  restore()
  flowClock.manual = false
  anim?.stopAnimation()
  // put the scene back exactly as the user left it
  camera.position.copy(startPos)
  camera.lookAt(target)
  scene.environmentRotation.y = envRot
  scene.backgroundRotation.y = bgRot
  const s = useStore.getState()
  applyExplode(s.explode)
  if (s.section.enabled) updatePlane(s.section)
  if (controls) {
    controls.enabled = controlsWasEnabled
    controls.update()
  }
  setFrameloop('demand')
    viewportApi.invalidate?.()

  try {
    if (failed || cancelRequested) {
      await enc.abort()
      if (failed) {
        console.error(failed)
        s.notify('error', t('Export interrompu : {e}', { e: failed instanceof Error ? failed.message : String(failed) }))
      } else s.notify('info', t('Export annulé.'))
    } else {
      useStore.getState().set({ exporting: { label: t('Finalisation…'), done: total, total } })
      await enc.finish()
      s.notify(
        'info',
        v.format === 'png'
          ? t('{n} images exportées ({w}×{h})', { n: total, w, h }) + (dir ? ` ${t('dans le dossier choisi')}` : '')
          : t('Vidéo exportée : {w}×{h}, {d}s à {fps} i/s', { w, h, d: Math.round((total / v.fps) * 10) / 10, fps: v.fps }),
      )
    }
  } catch (err) {
    console.error(err)
    s.notify('error', t('Échec de la finalisation : {e}', { e: err instanceof Error ? err.message : String(err) }))
  } finally {
    useStore.getState().set({ exporting: null })
  }
}

/* ---------------- Real-time preview of the animation in the viewport ---------------- */

let previewStop: (() => void) | null = null
export const isPreviewing = () => previewStop !== null

export function togglePreview(onEnd?: () => void) {
  if (previewStop) {
    previewStop()
    return
  }
  const ctx = viewportApi.ctx
  const st = useStore.getState()
  if (!ctx || !st.model) return
  const { scene, camera, controls } = ctx
  const target = controls ? controls.target.clone() : new THREE.Vector3()
  const startPos = camera.position.clone()
  const offset = startPos.clone().sub(target)
  const envRot = scene.environmentRotation.y
  const bgRot = scene.backgroundRotation.y
  if (controls) controls.enabled = false
  const t0 = performance.now()
  let raf = 0

  const stop = () => {
    cancelAnimationFrame(raf)
    previewStop = null
    camera.position.copy(startPos)
    camera.lookAt(target)
    scene.environmentRotation.y = envRot
    scene.backgroundRotation.y = bgRot
    const s = useStore.getState()
    applyExplode(s.explode)
    if (s.section.enabled) updatePlane(s.section)
    if (controls) {
      controls.enabled = true
      controls.update()
    }
    onEnd?.()
  }
  previewStop = stop

  const tick = () => {
    const v = useStore.getState().video
    const p = (performance.now() - t0) / 1000 / v.duration
    if (p >= 1) return stop()
    const a = animationAt(p)
    camera.position.copy(target).add(offset.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), a.angle))
    camera.lookAt(target)
    if (v.lightFollowsCamera) {
      scene.environmentRotation.y = envRot + a.angle
      scene.backgroundRotation.y = bgRot + a.angle
    }
    const s = useStore.getState()
    applyExplode({ ...s.explode, amount: a.amount })
    if (s.section.enabled) updatePlane({ ...s.section, position: a.sectionPos })
    viewportApi.invalidate?.()
    raf = requestAnimationFrame(tick)
  }
  raf = requestAnimationFrame(tick)
}
