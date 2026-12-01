import * as THREE from 'three'
import { useStore, viewportApi } from '../store'
import { getLang, t } from '../i18n'
import { beginOutput, composite, downloadBlob, exportCancelled, fileBase, imageDims, cropRect, resetCancel } from './render'
import { renderFrame } from './post'

/**
 * Interactive 360° turntable: N images around the vertical axis (current look, fast engine),
 * packed into one self-contained .html (drag / swipe to spin, auto-play), plus an embed snippet.
 * Image sequences load instantly and look exactly like the renders, unlike a live 3D viewer.
 */

export interface TurntableOptions {
  frames: number // 24, 36, 72
  size: number // long edge in px
  quality: number // JPEG 0..1
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

export async function exportTurntable(opts: TurntableOptions) {
  const st = useStore.getState()
  const ctx = viewportApi.ctx
  if (!ctx || !st.model) return
  const { gl, scene, camera, controls, setFrameloop } = ctx
  const crop = cropRect(st.viewportSize.w, st.viewportSize.h, st.aspect)
  const { w, h } = imageDims(crop, opts.size)
  const target = controls ? controls.target.clone() : new THREE.Vector3()
  const start = camera.position.clone()
  const offset = start.clone().sub(target)
  const envRot = scene.environmentRotation.y
  const bgRot = scene.backgroundRotation.y
  const frames: string[] = []
  resetCancel()
  const selection = st.selection
  if (selection.length) st.select([])
  setFrameloop('never')
  if (controls) controls.enabled = false
  await new Promise((r) => setTimeout(r, 60))
  const restore = beginOutput(w, h, crop, false)
  try {
    for (let i = 0; i < opts.frames; i++) {
      if (exportCancelled()) return
      const a = (i / opts.frames) * Math.PI * 2
      camera.position.copy(target).add(offset.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), a))
      camera.lookAt(target)
      camera.updateMatrixWorld()
      // the light turns with the camera, so the product turns in a fixed studio
      if (st.video.lightFollowsCamera) {
        scene.environmentRotation.y = envRot + a
        scene.backgroundRotation.y = bgRot + a
      }
      renderFrame(gl, scene, camera)
      const canvas = composite(w, h, crop)
      frames.push(canvas.toDataURL('image/jpeg', opts.quality))
      if (i % 3 === 0) {
        useStore.getState().set({ exporting: { label: t('Tour 360°'), done: i + 1, total: opts.frames } })
        await new Promise((r) => setTimeout(r, 0))
      }
    }
  } finally {
    restore()
    camera.position.copy(start)
    camera.lookAt(target)
    scene.environmentRotation.y = envRot
    scene.backgroundRotation.y = bgRot
    if (controls) {
      controls.enabled = true
      controls.update()
    }
    setFrameloop('demand')
    viewportApi.invalidate?.()
    useStore.getState().set({ exporting: null })
    if (selection.length) useStore.getState().select(selection)
  }
  const title = st.modelName.replace(/\.[^.]+$/, '') || 'Lightkey Studio'
  const file = `${fileBase()}_360.html`
  const html = turntableHtml(title, frames, w, h, st.showEnvBackground ? '#111111' : st.bgColor)
  downloadBlob(new Blob([html], { type: 'text/html' }), file)
  const snippet = `<iframe src="${file}" width="${Math.min(800, w)}" height="${Math.round((Math.min(800, w) * h) / w)}" style="border:0;max-width:100%" title="${esc(title)} 360°" loading="lazy"></iframe>`
  try {
    await navigator.clipboard.writeText(snippet)
    st.notify('info', t('Tour 360° exporté ({n} Mo). Le code d’intégration (iframe) est copié dans le presse-papiers.', { n: (html.length / 1e6).toFixed(1) }))
  } catch {
    st.notify('info', t('Tour 360° exporté ({n} Mo).', { n: (html.length / 1e6).toFixed(1) }))
  }
}

function turntableHtml(title: string, frames: string[], w: number, h: number, bg: string) {
  return `<!doctype html>
<html lang="${getLang()}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)} — 360°</title>
<style>
  html,body { margin:0; height:100%; background:${bg}; overflow:hidden; font:13px/1.4 "Segoe UI",Roboto,system-ui,sans-serif; }
  .stage { position:fixed; inset:0; display:flex; align-items:center; justify-content:center; cursor:grab; touch-action:none; user-select:none; }
  .stage.drag { cursor:grabbing; }
  img { max-width:100%; max-height:100%; aspect-ratio:${w} / ${h}; pointer-events:none; }
  .hint { position:fixed; left:50%; bottom:14px; transform:translateX(-50%); background:rgba(20,20,24,.7); color:#f4f4f5; padding:6px 12px; border-radius:999px; transition:opacity .4s; }
  .hint button { margin-left:8px; background:none; border:1px solid rgba(255,255,255,.3); color:inherit; border-radius:999px; padding:2px 10px; font:inherit; cursor:pointer; }
</style>
</head>
<body>
<div class="stage" id="stage"><img id="img" alt="${esc(title)}" /></div>
<div class="hint" id="hint">${esc(t('Glissez pour faire tourner'))}<button id="play">▶</button></div>
<script>
const F = ${JSON.stringify(frames)}
const img = document.getElementById('img'), stage = document.getElementById('stage'), hint = document.getElementById('hint'), play = document.getElementById('play')
F.forEach((s) => { const i = new Image(); i.src = s }) // preload
let k = 0, auto = true, last = 0, drag = null
const show = (i) => { k = ((Math.round(i) % F.length) + F.length) % F.length; img.src = F[k] }
show(0)
function tick(t) { if (auto && t - last > 70) { last = t; show(k + 1) } requestAnimationFrame(tick) }
requestAnimationFrame(tick)
play.onclick = (e) => { e.stopPropagation(); auto = !auto; play.textContent = auto ? '❚❚' : '▶' }
play.textContent = '❚❚'
stage.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, k }; auto = false; play.textContent = '▶'; stage.classList.add('drag'); stage.setPointerCapture(e.pointerId); hint.style.opacity = .4 })
stage.addEventListener('pointermove', (e) => { if (drag) show(drag.k - (e.clientX - drag.x) / Math.max(4, stage.clientWidth / F.length / 1.5)) })
addEventListener('pointerup', () => { drag = null; stage.classList.remove('drag') })
addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') show(k - 1); if (e.key === 'ArrowRight') show(k + 1) })
</script>
</body>
</html>
`
}
