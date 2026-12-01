import * as THREE from 'three'
import { zipSync } from 'fflate'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js'
import { useStore, viewportApi } from '../store'
import { t } from '../i18n'
import { beginOutput, downloadBlob, exportCancelled, fileBase, outputFrame, renderStill, resetCancel } from './render'
import { hideNonProduct } from './scenefilter'
import { lightFrame } from './lighting'
import { realMaterials } from './display'
import { stableNodes } from './nodes'

/**
 * Compositing passes, all at the export frame / region and size, zipped as PNGs:
 * beauty, alpha matte, shadow layer (product invisible), depth, normals, ambient occlusion,
 * per-part and per-material ID masks (flat colours, no anti-aliasing) + a CSV of the ID colours.
 */

/** Distinct, stable colours (golden-angle hue spacing). */
function idColour(i: number) {
  const c = new THREE.Color().setHSL(((i * 137.508) % 360) / 360, 0.75, i % 2 ? 0.45 : 0.6)
  return c
}
const hex = (c: THREE.Color) => `#${c.getHexString()}`

/** Reads the drawing buffer into a PNG (optionally from a render target, flipped). */
async function canvasPng(src: HTMLCanvasElement | ImageData): Promise<Uint8Array> {
  const c = document.createElement('canvas')
  if (src instanceof ImageData) {
    c.width = src.width
    c.height = src.height
    c.getContext('2d')!.putImageData(src, 0, 0)
  } else {
    c.width = src.width
    c.height = src.height
    c.getContext('2d')!.drawImage(src, 0, 0)
  }
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'))
  return new Uint8Array(await blob!.arrayBuffer())
}

/** Renders into a non-multisampled target and returns the pixels (top row first). */
function renderToPixels(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, w: number, h: number) {
  const rt = new THREE.WebGLRenderTarget(w, h, { samples: 0, colorSpace: THREE.SRGBColorSpace })
  const buf = new Uint8Array(w * h * 4)
  try {
    gl.setRenderTarget(rt)
    gl.clear()
    gl.render(scene, camera)
    gl.readRenderTargetPixels(rt, 0, 0, w, h, buf)
  } finally {
    gl.setRenderTarget(null)
    rt.dispose()
  }
  const out = new ImageData(w, h)
  for (let y = 0; y < h; y++) out.data.set(buf.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4)
  return out
}

/** Swaps every visible part's shown material for a flat colour (undo returned). */
function flatMaterials(colourOf: (mesh: THREE.Mesh, index: number) => THREE.Color) {
  const st = useStore.getState()
  const undo: (() => void)[] = []
  const nodes = st.model ? stableNodes(st.model) : []
  const index = new Map(nodes.map((n, i) => [n, i]))
  for (const p of st.parts) {
    const mesh = p.mesh
    const shown = mesh.material
    const mat = new THREE.MeshBasicMaterial({ color: colourOf(mesh, index.get(mesh) ?? 0), toneMapped: false })
    const mats = Array.isArray(shown) ? shown : [shown]
    mat.clippingPlanes = mats[0]?.clippingPlanes ?? null
    mesh.material = Array.isArray(shown) ? shown.map(() => mat) : mat
    undo.push(() => {
      mesh.material = shown
      mat.dispose()
    })
  }
  return () => undo.reverse().forEach((f) => f())
}

/** Key identifying a part's material for the material-ID pass. */
function materialKey(mesh: THREE.Mesh) {
  const m = realMaterials(mesh)[0]
  const colour = (m as THREE.MeshStandardMaterial).color?.getHexString() ?? ''
  // same project material, or same preset + colour = same finish
  return (m.userData.lib as string) || (m.userData.presetId ? `${m.userData.presetId}:${colour}` : '') || m.name || m.uuid
}
function materialLabel(mesh: THREE.Mesh) {
  const m = realMaterials(mesh)[0]
  return (m.userData.customName as string) || (m.userData.presetId as string) || m.name || t('Matériau d’origine')
}

export async function exportPasses() {
  const st = useStore.getState()
  const ctx = viewportApi.ctx
  if (!ctx || !st.model) return
  const { gl, scene, camera, setFrameloop } = ctx
  const files: Record<string, Uint8Array> = {}
  const total = 8
  const step = (done: number, label: string) => useStore.getState().set({ exporting: { label, done, total } })
  resetCancel()
  const selection = st.selection
  if (selection.length) st.select([])
  try {
    // 1. beauty (current engine, with annotations)
    step(0, t('Passe : beauté'))
    await new Promise((r) => setTimeout(r, 60))
    const beauty = await renderStill()
    if (!beauty || exportCancelled()) return
    files['01_beauty.png'] = new Uint8Array(await beauty.blob.arrayBuffer())

    const { crop, w, h } = outputFrame()
    setFrameloop('never')
    const out = (transparent: boolean) => beginOutput(w, h, crop, transparent)

    // 2. alpha matte (white = product)
    step(1, t('Passe : alpha'))
    {
      const restore = out(true)
      const show = hideNonProduct(scene)
      const restoreMats = flatMaterials(() => new THREE.Color('#ffffff'))
      const bg = scene.background
      scene.background = new THREE.Color('#000000')
      try {
        files['02_alpha.png'] = await canvasPng(renderToPixels(gl, scene, camera, w, h))
      } finally {
        scene.background = bg
        restoreMats()
        show()
        restore()
      }
    }

    // 3. shadow layer: everything but the product (shadows, floor) on white
    step(2, t('Passe : ombres'))
    {
      const restore = out(false)
      const undo: (() => void)[] = []
      for (const p of useStore.getState().parts) {
        for (const m of [p.mesh.material].flat()) {
          const cw = m.colorWrite
          const dw = m.depthWrite
          m.colorWrite = false
          m.depthWrite = false
          undo.push(() => ((m.colorWrite = cw), (m.depthWrite = dw)))
        }
        for (const c of p.mesh.children) {
          if (c.userData.labelHelper || c.userData.displayHelper) {
            const v = c.visible
            c.visible = false
            undo.push(() => (c.visible = v))
          }
        }
      }
      scene.traverse((o) => {
        if (o.userData.captureHidden && o.visible) {
          o.visible = false
          undo.push(() => (o.visible = true))
        }
      })
      const bg = scene.background
      scene.background = new THREE.Color('#ffffff')
      try {
        gl.render(scene, camera)
        files['03_shadow.png'] = await canvasPng(gl.domElement)
      } finally {
        scene.background = bg
        undo.reverse().forEach((f) => f())
        restore()
      }
    }
    if (exportCancelled()) return

    // 4-6. depth, normals, ambient occlusion (GTAO)
    {
      const restore = out(false)
      const show = hideNonProduct(scene)
      const bg = scene.background
      scene.background = null
      const composer = new EffectComposer(gl)
      composer.setPixelRatio(1)
      composer.setSize(w, h)
      const gtao = new GTAOPass(scene, camera, w, h)
      const { radius } = lightFrame()
      gtao.updateGtaoMaterial({ radius: radius * 0.3, distanceExponent: 1, thickness: radius * 0.2, scale: 1, samples: 16 })
      gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 })
      composer.addPass(gtao)
      try {
        // depth: white = nearest point of the product, black = farthest (normalised on the product)
        step(3, t('Passe : profondeur'))
        {
          const { center, radius: r } = lightFrame()
          const camPos = camera.getWorldPosition(new THREE.Vector3())
          const d = camPos.distanceTo(center)
          const depthMat = new THREE.ShaderMaterial({
            uniforms: { camPos: { value: camPos }, dMin: { value: Math.max(0, d - r) }, dMax: { value: d + r } },
            vertexShader: `varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
            fragmentShader: `uniform vec3 camPos; uniform float dMin; uniform float dMax; varying vec3 vW; void main() { float v = 1.0 - clamp((distance(vW, camPos) - dMin) / (dMax - dMin), 0.0, 1.0); gl_FragColor = vec4(vec3(v), 1.0); }`,
          })
          scene.overrideMaterial = depthMat
          scene.background = new THREE.Color('#000000')
          try {
            files['04_depth.png'] = await canvasPng(renderToPixels(gl, scene, camera, w, h))
          } finally {
            scene.overrideMaterial = null
            scene.background = null
            depthMat.dispose()
          }
        }
        const passes: [string, number, string][] = [
          ['05_normals.png', GTAOPass.OUTPUT.Normal, t('Passe : normales')],
          ['06_ambient_occlusion.png', GTAOPass.OUTPUT.Denoise, t('Passe : occlusion ambiante')],
        ]
        for (const [i, [name, mode, label]] of passes.entries()) {
          step(4 + i, label)
          gtao.output = mode
          composer.render()
          files[name] = await canvasPng(gl.domElement)
          await new Promise((r) => setTimeout(r, 0))
        }
      } finally {
        gtao.dispose()
        composer.dispose()
        scene.background = bg
        show()
        restore()
      }
    }
    if (exportCancelled()) return

    // 7. part IDs, 8. material IDs
    const csv: string[] = ['pass,colour,name']
    step(6, t('Passe : masques par pièce'))
    {
      const restore = out(true)
      const show = hideNonProduct(scene)
      const names = new Map(useStore.getState().parts.map((p) => [p.mesh, p.name]))
      const restoreMats = flatMaterials((mesh, i) => {
        const c = idColour(i)
        csv.push(`part,${hex(c)},"${(mesh.userData.customName || names.get(mesh) || '').replace(/"/g, '""')}"`)
        return c
      })
      const bg = scene.background
      scene.background = new THREE.Color('#000000')
      try {
        files['07_id_parts.png'] = await canvasPng(renderToPixels(gl, scene, camera, w, h))
      } finally {
        scene.background = bg
        restoreMats()
        show()
        restore()
      }
    }
    step(7, t('Passe : masques par matériau'))
    {
      const restore = out(true)
      const show = hideNonProduct(scene)
      const keys = new Map<string, THREE.Color>()
      const restoreMats = flatMaterials((mesh) => {
        const k = materialKey(mesh)
        let c = keys.get(k)
        if (!c) {
          c = idColour(keys.size + 3)
          keys.set(k, c)
          csv.push(`material,${hex(c)},"${materialLabel(mesh).replace(/"/g, '""')}"`)
        }
        return c
      })
      const bg = scene.background
      scene.background = new THREE.Color('#000000')
      try {
        files['08_id_materials.png'] = await canvasPng(renderToPixels(gl, scene, camera, w, h))
      } finally {
        scene.background = bg
        restoreMats()
        show()
        restore()
      }
    }
    files['id_colours.csv'] = new TextEncoder().encode(csv.join('\n'))
    downloadBlob(new Blob([zipSync(files, { level: 0 }) as BlobPart], { type: 'application/zip' }), `${fileBase()}_${t('passes')}_${w}x${h}.zip`)
    st.notify('info', t('Passes exportées : {n} images ({w} × {h} px).', { n: 8, w, h }))
  } catch (err) {
    console.error(err)
    st.notify('error', t('Export des passes interrompu : {e}', { e: err instanceof Error ? err.message : String(err) }))
  } finally {
    useStore.getState().set({ exporting: null })
    setFrameloop('demand')
    viewportApi.invalidate?.()
    if (selection.length) useStore.getState().select(selection)
  }
}
