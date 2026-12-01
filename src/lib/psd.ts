import * as THREE from 'three'
import { useStore, viewportApi } from '../store'
import { t } from '../i18n'
import { beginOutput, composite, downloadBlob, fileBase, outputFrame, resetCancel } from './render'
import { renderFrame } from './post'
import { getAsset } from './assets'
import { reflectionHooks } from '../components/Lights'

/**
 * Layered Photoshop export of a product placed in a photo: the "3D → pixels" step. Each element is
 * rendered on its own layer at the export size so it can be duplicated, painted, blurred or warped
 * in Photoshop, Affinity Photo or Photopea:
 *   Photo · Shadows (multiply) · Reflection · Product (cut out) · Product mask (hidden)
 */

const canvasOf = (w: number, h: number) => {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}
const copy = (src: HTMLCanvasElement, w: number, h: number) => {
  const c = canvasOf(w, h)
  c.getContext('2d')!.drawImage(src, 0, 0, w, h)
  return c
}

/** Temporarily changes objects and materials; returns the undo. */
function tweak() {
  const undo: (() => void)[] = []
  return {
    hide(o: THREE.Object3D) {
      if (!o.visible) return
      o.visible = false
      undo.push(() => (o.visible = true))
    },
    noColour(m: THREE.Material) {
      const cw = m.colorWrite
      const dw = m.depthWrite
      m.colorWrite = false
      m.depthWrite = false
      undo.push(() => ((m.colorWrite = cw), (m.depthWrite = dw)))
    },
    run: () => undo.reverse().forEach((f) => f()),
  }
}

export async function exportPSD() {
  const st = useStore.getState()
  const ctx = viewportApi.ctx
  if (!ctx || !st.model) return
  const { gl, scene, camera, setFrameloop } = ctx
  const { crop, w, h } = outputFrame()
  const parts = st.parts.map((p) => p.mesh)
  const productMats = () => parts.flatMap((m) => [m.material].flat())
  const ground: THREE.Object3D[] = []
  let reflector: THREE.Object3D | null = null
  scene.traverse((o) => {
    if (o.userData.groundLayer) ground.push(o)
    if (o.userData.reflector) reflector = o
  })
  const labels: THREE.Object3D[] = []
  for (const m of parts) for (const c of m.children) if (c.userData.labelHelper || c.userData.displayHelper) labels.push(c)

  resetCancel()
  const selection = st.selection
  if (selection.length) st.select([])
  const progress = (done: number, label: string) => useStore.getState().set({ exporting: { label, done, total: 5 } })
  progress(0, t('Calque : photo'))
  await new Promise((r) => setTimeout(r, 60))

  try {
    // 1. photo
    const photoLayer = canvasOf(w, h)
    const photo = st.backplate.asset ? getAsset(st.backplate.asset) : undefined
    if (photo?.canvas) {
      const g = photoLayer.getContext('2d')!
      const fa = w / h
      let sw = photo.canvas.width
      let sh = photo.canvas.height
      let sx = 0
      let sy = 0
      if (photo.aspect > fa) {
        sw = sh * fa
        sx = (photo.canvas.width - sw) / 2
      } else {
        sh = sw / fa
        sy = (photo.canvas.height - sh) / 2
      }
      g.drawImage(photo.canvas, sx, sy, sw, sh, 0, 0, w, h)
    }

    setFrameloop('never')
    const prevBg = scene.background
    const render = (transparent: boolean, bg: THREE.Color | null) => {
      const restore = beginOutput(w, h, crop, transparent)
      scene.background = bg
      try {
        gl.render(scene, camera)
        return copy(gl.domElement, w, h)
      } finally {
        scene.background = prevBg
        restore()
      }
    }

    // 2. shadows only (product invisible but still casting), on white → multiply
    progress(1, t('Calque : ombres'))
    let tw = tweak()
    productMats().forEach((m) => tw.noColour(m))
    labels.forEach((o) => tw.hide(o))
    if (reflector) tw.hide(reflector)
    const shadowLayer = render(false, new THREE.Color('#ffffff'))
    tw.run()

    // 3. reflection only (product hidden in the view, visible in the mirror)
    let reflectionLayer: HTMLCanvasElement | null = null
    if (reflector && st.groundReflect.on) {
      progress(2, t('Calque : reflet'))
      tw = tweak()
      const mats = productMats()
      mats.forEach((m) => tw.noColour(m))
      labels.forEach((o) => tw.hide(o))
      ground.filter((o) => o !== reflector).forEach((o) => tw.hide(o))
      reflectionHooks.before = () => mats.forEach((m) => ((m.colorWrite = true), (m.depthWrite = true)))
      reflectionHooks.after = () => mats.forEach((m) => ((m.colorWrite = false), (m.depthWrite = false)))
      try {
        reflectionLayer = render(true, null)
      } finally {
        reflectionHooks.before = reflectionHooks.after = undefined
        tw.run()
      }
    }

    // 4. product cut out (current engine, image style, annotations)
    progress(3, t('Calque : produit'))
    let productLayer: HTMLCanvasElement
    tw = tweak()
    ground.forEach((o) => tw.hide(o))
    try {
      if (st.renderEngine === 'final') {
        const before = { transparentCapture: st.transparentCapture, final: st.final }
        useStore.getState().set({ transparentCapture: true, final: { ...st.final, floor: 'none' }, exporting: null })
        try {
          const { renderFinalBlob } = await import('./final')
          const r = await renderFinalBlob({ label: t('Calque : produit') })
          if (!r) throw new Error(t('rendu impossible'))
          const img = await createImageBitmap(r.blob)
          productLayer = canvasOf(w, h)
          productLayer.getContext('2d')!.drawImage(img, 0, 0, w, h)
        } finally {
          useStore.getState().set(before)
        }
        setFrameloop('never')
      } else {
        const restore = beginOutput(w, h, crop, true)
        try {
          renderFrame(gl, scene, camera, { transparent: true })
          productLayer = copy(composite(w, h, crop), w, h)
        } finally {
          restore()
        }
      }
    } finally {
      tw.run()
    }

    // 5. product mask (alpha as grey) + flattened image
    progress(4, t('Calque : masque'))
    const mask = canvasOf(w, h)
    {
      const src = productLayer.getContext('2d')!.getImageData(0, 0, w, h)
      const out = mask.getContext('2d')!.createImageData(w, h)
      for (let i = 0; i < src.data.length; i += 4) {
        const a = src.data[i + 3]
        out.data[i] = out.data[i + 1] = out.data[i + 2] = a
        out.data[i + 3] = 255
      }
      mask.getContext('2d')!.putImageData(out, 0, 0)
    }
    const flat = copy(photoLayer, w, h)
    const fg = flat.getContext('2d')!
    fg.globalCompositeOperation = 'multiply'
    fg.drawImage(shadowLayer, 0, 0)
    fg.globalCompositeOperation = 'source-over'
    if (reflectionLayer) fg.drawImage(reflectionLayer, 0, 0)
    fg.drawImage(productLayer, 0, 0)

    const { writePsd } = await import('ag-psd')
    const layer = (name: string, canvas: HTMLCanvasElement, extra: Record<string, unknown> = {}) => ({ name, canvas, top: 0, left: 0, ...extra })
    const children = [
      layer(t('Photo'), photoLayer),
      layer(t('Ombres'), shadowLayer, { blendMode: 'multiply' }),
      ...(reflectionLayer ? [layer(t('Reflet'), reflectionLayer)] : []),
      layer(t('Produit'), productLayer),
      layer(t('Masque produit'), mask, { hidden: true }),
    ]
    const buffer = writePsd({ width: w, height: h, canvas: flat, children } as never, { generateThumbnail: true })
    downloadBlob(new Blob([buffer], { type: 'image/vnd.adobe.photoshop' }), `${fileBase()}_${t('integration')}_${w}x${h}.psd`)
    st.notify('info', t('PSD exporté ({n} calques, {w} × {h} px) : ouvrez-le dans Photoshop, Affinity Photo ou Photopea.', { n: children.length, w, h }))
  } catch (err) {
    console.error(err)
    st.notify('error', t('Export PSD impossible : {e}', { e: err instanceof Error ? err.message : String(err) }))
  } finally {
    useStore.getState().set({ exporting: null })
    setFrameloop('demand')
    viewportApi.invalidate?.()
    if (selection.length) useStore.getState().select(selection)
  }
}
