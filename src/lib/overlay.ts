import * as THREE from 'three'
import { useStore, type Anchor } from '../store'
import { MM_PER_UNIT } from './model'
import { isShown, nodeAt } from './nodes'
import { partSectionMode, plane } from './section'
import { fmtNumber, t } from '../i18n'

/**
 * 2D overlay drawn on top of the 3D view: overall dimensions, free dimensions, numbered
 * callouts with leader lines and the parts list (nomenclature).
 * The same function draws on screen and into exported images / video frames, so what you
 * see is what you export. `s` = pixel scale (device pixel ratio, or export upscale).
 */

export interface Frame {
  x: number
  y: number
  w: number
  h: number
}

const FONT = '"Segoe UI", Roboto, system-ui, sans-serif'

export function realScale() {
  const { model, fileUnit } = useStore.getState()
  if (!model) return 1
  return model.scale.x / MM_PER_UNIT[fileUnit] // world units per mm
}

export function formatLength(mm: number, unit: 'mm' | 'cm' | 'm') {
  const v = unit === 'mm' ? mm : unit === 'cm' ? mm / 10 : mm / 1000
  const digits = unit === 'mm' ? 0 : unit === 'cm' ? 1 : 2
  return `${fmtNumber(v, { minimumFractionDigits: digits, maximumFractionDigits: digits })} ${unit}`
}

export function anchorWorld(a: Anchor): { p: THREE.Vector3; n: THREE.Vector3; mesh: THREE.Mesh } | null {
  const { model } = useStore.getState()
  if (!model) return null
  const mesh = nodeAt(model, a.node) as THREE.Mesh | undefined
  if (!mesh) return null
  mesh.updateWorldMatrix(true, false)
  const p = new THREE.Vector3(...a.p).applyMatrix4(mesh.matrixWorld)
  const n = new THREE.Vector3(...a.n).applyMatrix3(new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld)).normalize()
  return { p, n, mesh }
}

/** Bounding box of what is visible (hidden parts excluded, exploded positions included). */
export function visibleBox() {
  const { parts, model } = useStore.getState()
  const box = new THREE.Box3()
  const tmp = new THREE.Box3()
  model?.updateMatrixWorld(true) // may be called before the first render
  for (const p of parts) {
    if (!isShown(p.mesh)) continue
    const g = p.mesh.geometry
    if (!g.boundingBox) g.computeBoundingBox()
    tmp.copy(g.boundingBox!).applyMatrix4(p.mesh.matrixWorld)
    box.union(tmp)
  }
  return box
}

export function drawOverlay(g: CanvasRenderingContext2D, camera: THREE.PerspectiveCamera, f: Frame, s: number) {
  const st = useStore.getState()
  if (!st.model) return
  const hasAnything = st.dims.show || st.measures.length || st.annotations.length || st.pendingMeasure
  if (!hasAnything) return
  camera.updateMatrixWorld()
  const ink = st.annotStyle.theme === 'dark' ? '#16181d' : '#f8fafc'
  const halo = st.annotStyle.theme === 'dark' ? 'rgba(255,255,255,0.85)' : 'rgba(0,0,0,0.75)'
  const k = s * st.annotStyle.size

  const toScreen = (v: THREE.Vector3) => {
    const n = v.clone().project(camera)
    return { x: f.x + ((n.x + 1) / 2) * f.w, y: f.y + ((1 - n.y) / 2) * f.h, behind: n.z > 1 || n.z < -1 }
  }
  const text = (t: string, x: number, y: number, align: CanvasTextAlign, size: number, weight = 500, angle = 0) => {
    g.save()
    g.translate(x, y)
    g.rotate(angle)
    g.font = `${weight} ${size}px ${FONT}`
    g.textAlign = align
    g.textBaseline = 'middle'
    g.lineJoin = 'round'
    g.lineWidth = 3.5 * k
    g.strokeStyle = halo
    g.strokeText(t, 0, 0)
    g.fillStyle = ink
    g.fillText(t, 0, 0)
    g.restore()
  }
  const arrow = (x: number, y: number, ang: number) => {
    const L = 7 * k
    g.beginPath()
    g.moveTo(x, y)
    g.lineTo(x - L * Math.cos(ang - 0.35), y - L * Math.sin(ang - 0.35))
    g.lineTo(x - L * Math.cos(ang + 0.35), y - L * Math.sin(ang + 0.35))
    g.closePath()
    g.fill()
  }

  /** Splits a text into lines no wider than `maxW` (current font), at most `maxLines`, "…" when cut. */
  const wrap = (txt: string, maxW: number, maxLines: number) => {
    const words = txt.replace(/\s+/g, ' ').trim().split(' ')
    const lines: string[] = []
    let cur = ''
    const fit = (w: string) => {
      // a single word longer than the line: cut it
      let out = w
      while (out.length > 1 && g.measureText(out).width > maxW) out = out.slice(0, -1)
      return out
    }
    for (let i = 0; i < words.length; i++) {
      const w = words[i]
      const next = cur ? cur + ' ' + w : w
      if (g.measureText(next).width <= maxW) cur = next
      else {
        if (cur) lines.push(cur)
        cur = g.measureText(w).width > maxW ? fit(w) : w
      }
      if (lines.length === maxLines) {
        cur = ''
        break
      }
    }
    if (cur) lines.push(cur)
    const cut = lines.length > maxLines || lines.join(' ').length < txt.replace(/\s+/g, ' ').trim().length
    const out = lines.slice(0, maxLines)
    if (cut && out.length) {
      let last = out[out.length - 1]
      while (last.length > 1 && g.measureText(last + '…').width > maxW) last = last.slice(0, -1)
      out[out.length - 1] = last.trimEnd() + '…'
    }
    return out.length ? out : ['']
  }
  /** Multi-line label on a soft background pill (readable on dark and light parts). */
  const labelBlock = (lines: string[], x: number, y: number, align: 'left' | 'right', size: number) => {
    const lh = size * 1.25
    g.font = `500 ${size}px ${FONT}`
    const w = Math.max(...lines.map((l) => g.measureText(l).width))
    const h = lines.length * lh
    const pad = 4 * k
    const left = align === 'left' ? x - pad : x - w - pad
    g.save()
    g.globalAlpha = 0.72
    g.fillStyle = halo
    g.beginPath()
    g.roundRect(left, y - h / 2 - pad * 0.6, w + pad * 2, h + pad * 1.2, 5 * k)
    g.fill()
    g.restore()
    lines.forEach((l, i) => text(l, x, y - h / 2 + lh * (i + 0.5), align, size))
  }

  /** Dimension line between two screen points, pushed `off` px along unit vector (ox, oy). */
  const dimension = (
    A: { x: number; y: number },
    B: { x: number; y: number },
    ox: number,
    oy: number,
    label: string,
    off = 26 * k,
  ) => {
    const len = Math.hypot(B.x - A.x, B.y - A.y)
    if (len < 24 * s) return
    const a2 = { x: A.x + ox * off, y: A.y + oy * off }
    const b2 = { x: B.x + ox * off, y: B.y + oy * off }
    g.strokeStyle = ink
    g.fillStyle = ink
    g.lineWidth = 1 * k
    g.globalAlpha = 0.55
    g.beginPath()
    g.moveTo(A.x + ox * 4 * k, A.y + oy * 4 * k)
    g.lineTo(a2.x + ox * 6 * k, a2.y + oy * 6 * k)
    g.moveTo(B.x + ox * 4 * k, B.y + oy * 4 * k)
    g.lineTo(b2.x + ox * 6 * k, b2.y + oy * 6 * k)
    g.stroke()
    g.globalAlpha = 1
    g.lineWidth = 1.3 * k
    g.beginPath()
    g.moveTo(a2.x, a2.y)
    g.lineTo(b2.x, b2.y)
    g.stroke()
    const ang = Math.atan2(b2.y - a2.y, b2.x - a2.x)
    arrow(b2.x, b2.y, ang)
    arrow(a2.x, a2.y, ang + Math.PI)
    let ta = ang
    if (ta > Math.PI / 2) ta -= Math.PI
    if (ta < -Math.PI / 2) ta += Math.PI
    const mx = (a2.x + b2.x) / 2 + ox * 11 * k
    const my = (a2.y + b2.y) / 2 + oy * 11 * k
    text(label, mx, my, 'center', 12.5 * k, 600, ta)
  }

  const box = visibleBox()
  if (box.isEmpty()) return
  const perMm = realScale()
  const center3 = box.getCenter(new THREE.Vector3())
  const c2 = toScreen(center3)
  const outward = (P: { x: number; y: number }, Q: { x: number; y: number }) => {
    // unit normal of PQ pointing away from the model's screen centre
    let nx = -(Q.y - P.y)
    let ny = Q.x - P.x
    const l = Math.hypot(nx, ny) || 1
    nx /= l
    ny /= l
    const mx = (P.x + Q.x) / 2 - c2.x
    const my = (P.y + Q.y) / 2 - c2.y
    if (nx * mx + ny * my < 0) {
      nx = -nx
      ny = -ny
    }
    return [nx, ny] as const
  }

  // dimensions are only meaningful on the assembled product
  const assembled = st.explode.amount < 0.005

  /* ---- overall dimensions ---- */
  if (st.dims.show && assembled) {
    const cam = camera.position
    const { min, max } = box
    const cx = cam.x > center3.x ? max.x : min.x
    const cz = cam.z > center3.z ? max.z : min.z
    const u = st.dims.unit
    if (st.dims.width) {
      const A = toScreen(new THREE.Vector3(min.x, min.y, cz))
      const B = toScreen(new THREE.Vector3(max.x, min.y, cz))
      const [ox, oy] = outward(A, B)
      dimension(A, B, ox, oy, formatLength((max.x - min.x) / perMm, u))
    }
    if (st.dims.depth) {
      const A = toScreen(new THREE.Vector3(cx, min.y, min.z))
      const B = toScreen(new THREE.Vector3(cx, min.y, max.z))
      const [ox, oy] = outward(A, B)
      dimension(A, B, ox, oy, formatLength((max.z - min.z) / perMm, u))
    }
    if (st.dims.height) {
      // the vertical edge that sits furthest left on screen
      const edges = [
        [min.x, min.z],
        [max.x, min.z],
        [min.x, max.z],
        [max.x, max.z],
      ].map(([x, z]) => ({ A: toScreen(new THREE.Vector3(x, min.y, z)), B: toScreen(new THREE.Vector3(x, max.y, z)) }))
      edges.sort((e1, e2) => e1.A.x + e1.B.x - (e2.A.x + e2.B.x))
      const { A, B } = edges[0]
      const [ox, oy] = outward(A, B)
      dimension(A, B, ox, oy, formatLength((max.y - min.y) / perMm, u), 34 * k)
    }
  }

  /* ---- free dimensions ---- */
  for (const m of assembled ? st.measures : []) {
    const a = anchorWorld(m.a)
    const b = anchorWorld(m.b)
    if (!a || !b || !isShown(a.mesh) || !isShown(b.mesh)) continue
    const A = toScreen(a.p)
    const B = toScreen(b.p)
    if (A.behind || B.behind) continue
    const [ox, oy] = outward(A, B)
    g.fillStyle = ink
    for (const P of [A, B]) {
      g.beginPath()
      g.arc(P.x, P.y, 2.5 * k, 0, Math.PI * 2)
      g.fill()
    }
    dimension(A, B, ox, oy, formatLength(a.p.distanceTo(b.p) / perMm, st.dims.unit), 18 * k)
  }
  if (st.pendingMeasure) {
    const a = anchorWorld(st.pendingMeasure)
    if (a) {
      const A = toScreen(a.p)
      g.fillStyle = '#f59e0b'
      g.beginPath()
      g.arc(A.x, A.y, 4 * k, 0, Math.PI * 2)
      g.fill()
    }
  }

  /* ---- legend geometry (computed first so callouts can avoid it) ---- */
  let legend: { x: number; y: number; w: number; h: number; rows: { n: number; t: string }[] } | null = null
  if (st.annotStyle.legend && st.annotations.length) {
    const rowH = 18 * k
    const pad = 10 * k
    g.font = `500 ${12 * k}px ${FONT}`
    const rowMax = Math.max(120 * k, f.w * 0.42)
    const rows = st.annotations.map((a, i) => ({ n: i + 1, t: wrap(a.text, rowMax, 1)[0] }))
    const w = Math.max(140 * k, ...rows.map((r) => g.measureText(r.t).width + 40 * k)) + pad
    const h = pad * 2 + 20 * k + rows.length * rowH
    const pos = st.annotStyle.legendPos
    legend = {
      x: pos.endsWith('l') ? f.x + 16 * k : f.x + f.w - 16 * k - w,
      y: pos.startsWith('t') ? f.y + 16 * k : f.y + f.h - 16 * k - h,
      w,
      h,
      rows,
    }
  }

  /* ---- callouts ---- */
  type Item = { num: number; text: string; ax: number; ay: number; side: 'l' | 'r'; y: number }
  const items: Item[] = []
  const sectionOn = st.section.enabled
  st.annotations.forEach((an, i) => {
    const w = anchorWorld(an.anchor)
    if (!w || !isShown(w.mesh)) return
    if (sectionOn && partSectionMode(w.mesh) !== 'exclude' && plane.distanceToPoint(w.p) < -1e-4) return
    // hide callouts whose point faces away from the camera (e.g. during a turntable)
    if (w.n.dot(camera.position.clone().sub(w.p)) < 0) return
    const P = toScreen(w.p)
    if (P.behind) return
    items.push({ num: i + 1, text: an.text, ax: P.x, ay: P.y, side: P.x < c2.x ? 'l' : 'r', y: P.y })
  })

  if (items.length) {
    // model extent on screen, to place the label columns just outside it
    let minX = Infinity
    let maxX = -Infinity
    for (let i = 0; i < 8; i++) {
      const P = toScreen(
        new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z),
      )
      minX = Math.min(minX, P.x)
      maxX = Math.max(maxX, P.x)
    }
    const R = 11 * k
    const gap = 28 * k
    const fontSize = 13 * k
    g.font = `500 ${fontSize}px ${FONT}`
    const maxLabel = Math.max(90 * k, Math.min(260 * k, f.w * 0.28))
    const lines = new Map(items.map((it) => [it, st.annotStyle.mode === 'labels' ? wrap(it.text, maxLabel, 3) : []]))
    const labelW = (it: Item) => (st.annotStyle.mode === 'labels' ? Math.max(0, ...lines.get(it)!.map((l) => g.measureText(l).width)) + 14 * k : 0)
    const lineH = fontSize * 1.25
    for (const side of ['l', 'r'] as const) {
      const col = items.filter((it) => it.side === side).sort((a, b) => a.ay - b.ay)
      if (!col.length) continue
      const maxW = Math.max(...col.map((c) => labelW(c)))
      const margin = 14 * k + R + maxW
      let x = side === 'l' ? minX - 46 * k : maxX + 46 * k
      x = side === 'l' ? Math.max(x, f.x + margin) : Math.min(x, f.x + f.w - margin)
      // usable vertical band (keeps labels off the legend on the same side)
      let top = f.y + 16 * k
      let bottom = f.y + f.h - 16 * k
      if (legend) {
        const legendSide = legend.x + legend.w / 2 < f.x + f.w / 2 ? 'l' : 'r'
        const hits = side === legendSide && (side === 'l' ? x - maxW - R < legend.x + legend.w : x + maxW + R > legend.x)
        if (hits) {
          if (legend.y > f.y + f.h / 2) bottom = legend.y - 10 * k
          else top = legend.y + legend.h + 10 * k
        }
      }
      // de-overlap vertically (multi-line labels need more room)
      let prev = -Infinity
      let prevH = 0
      for (const c of col) {
        const hgt = Math.max(1, lines.get(c)!.length) * lineH
        c.y = Math.max(c.ay, prev + Math.max(gap, (prevH + hgt) / 2 + 6 * k), top + hgt / 2)
        prev = c.y
        prevH = hgt
      }
      const overflow = prev - bottom
      if (overflow > 0) for (const c of col) c.y -= overflow
      for (const c of col) {
        const bx = x
        const by = c.y
        g.strokeStyle = ink
        g.fillStyle = ink
        g.lineWidth = 1.2 * k
        g.beginPath()
        g.moveTo(c.ax, c.ay)
        g.lineTo(bx + (side === 'l' ? R : -R), by)
        g.stroke()
        g.beginPath()
        g.arc(c.ax, c.ay, 2.8 * k, 0, Math.PI * 2)
        g.fill()
        // bubble
        g.beginPath()
        g.arc(bx, by, R, 0, Math.PI * 2)
        g.fillStyle = ink
        g.fill()
        g.font = `700 ${12 * k}px ${FONT}`
        g.fillStyle = st.annotStyle.theme === 'dark' ? '#ffffff' : '#111827'
        g.textAlign = 'center'
        g.textBaseline = 'middle'
        g.fillText(String(c.num), bx, by + 0.5 * k)
        if (st.annotStyle.mode === 'labels') {
          labelBlock(lines.get(c)!, side === 'l' ? bx - R - 8 * k : bx + R + 8 * k, by, side === 'l' ? 'right' : 'left', fontSize)
        }
      }
    }
  }

  /* ---- nomenclature ---- */
  if (legend) {
    const { x, y, w, h, rows } = legend
    const rowH = 18 * k
    const pad = 10 * k
    const dark = st.annotStyle.theme === 'dark'
    g.fillStyle = dark ? 'rgba(255,255,255,0.92)' : 'rgba(15,17,21,0.85)'
    g.strokeStyle = dark ? 'rgba(0,0,0,0.15)' : 'rgba(255,255,255,0.2)'
    g.lineWidth = 1 * s
    g.beginPath()
    g.roundRect(x, y, w, h, 6 * k)
    g.fill()
    g.stroke()
    g.fillStyle = ink
    g.textAlign = 'left'
    g.textBaseline = 'middle'
    g.font = `700 ${11 * k}px ${FONT}`
    g.fillText(t('NOMENCLATURE'), x + pad, y + pad + 7 * k)
    rows.forEach((r, i) => {
      const ry = y + pad + 20 * k + i * rowH + rowH / 2
      g.font = `700 ${11.5 * k}px ${FONT}`
      g.fillText(String(r.n), x + pad, ry)
      g.font = `500 ${12 * k}px ${FONT}`
      g.fillText(r.t, x + pad + 24 * k, ry)
    })
  }
}
