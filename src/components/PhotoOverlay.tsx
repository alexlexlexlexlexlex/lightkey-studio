import { useRef, useState } from 'react'
import { useStore, type Pt } from '../store'
import { cropRect } from '../lib/render'
import { groundAt, photoColorAt, sunFromShadow } from '../lib/photo'
import { t } from '../i18n'

/**
 * On-image tools of the photo integration: vanishing lines (two red along one ground direction, two
 * blue along the perpendicular one), the product's foot point, the resulting horizon, the shadow
 * direction arrow and the colour picker.
 */
export default function PhotoOverlay() {
  useStore((s) => s.ui.lang)
  const mode = useStore((s) => s.interaction)
  const pm = useStore((s) => s.photoMatch)
  const vp = useStore((s) => s.viewportSize)
  const aspect = useStore((s) => s.aspect)
  const set = useStore((s) => s.set)
  const svg = useRef<SVGSVGElement>(null)
  const [arrow, setArrow] = useState<{ a: [number, number]; b: [number, number] } | null>(null)
  if (mode !== 'vanish' && mode !== 'shadowdir' && mode !== 'pickcolor') return null
  const r = cropRect(vp.w, vp.h, aspect)
  const X = (p: Pt) => r.x + p[0] * r.w
  const Y = (p: Pt) => r.y + p[1] * r.h
  const toFrame = (e: { clientX: number; clientY: number }): Pt => {
    const b = svg.current!.getBoundingClientRect()
    return [(e.clientX - b.left - r.x) / r.w, (e.clientY - b.top - r.y) / r.h]
  }
  const drag = (apply: (p: Pt) => void) => (e: React.PointerEvent) => {
    e.stopPropagation()
    e.preventDefault()
    const move = (ev: PointerEvent) => apply(toFrame(ev))
    const up = () => {
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
  }
  const setEnd = (axis: 'x' | 'z', line: number, end: number) => (p: Pt) => {
    const cur = useStore.getState().photoMatch
    const lines = { ...cur.lines, [axis]: cur.lines[axis].map((l, i) => (i === line ? (l.map((q, k) => (k === end ? p : q)) as [Pt, Pt]) : l)) }
    set({ photoMatch: { ...cur, lines } })
  }

  // horizon through the two vanishing points (frame px), extended across the frame
  const vpOf = (l: [Pt, Pt][]) => {
    const [a, b] = l
    const x1 = X(a[0]), y1 = Y(a[0]), x2 = X(a[1]), y2 = Y(a[1]), x3 = X(b[0]), y3 = Y(b[0]), x4 = X(b[1]), y4 = Y(b[1])
    const d = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4)
    if (Math.abs(d) < 1e-6) return null
    const tt = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / d
    return { x: x1 + tt * (x2 - x1), y: y1 + tt * (y2 - y1) }
  }
  const v1 = vpOf(pm.lines.x)
  const v2 = vpOf(pm.lines.z)
  let horizon: { x1: number; y1: number; x2: number; y2: number } | null = null
  if (v1 && v2 && Math.abs(v2.x - v1.x) > 1e-3) {
    const k = (v2.y - v1.y) / (v2.x - v1.x)
    horizon = { x1: r.x, y1: v1.y + k * (r.x - v1.x), x2: r.x + r.w, y2: v1.y + k * (r.x + r.w - v1.x) }
  }
  const handle = (p: Pt, color: string, onDrag: (p: Pt) => void) => (
    <circle cx={X(p)} cy={Y(p)} r={7} fill="rgba(0,0,0,.35)" stroke={color} strokeWidth={2.5} style={{ cursor: 'move' }} onPointerDown={drag(onDrag)} />
  )

  return (
    <svg
      ref={svg}
      className="absolute inset-0 z-10 h-full w-full"
      style={{ cursor: mode === 'vanish' ? 'default' : 'crosshair' }}
      onPointerDown={(e) => {
        if (mode === 'pickcolor') {
          const c = photoColorAt(toFrame(e))
          const st = useStore.getState()
          if (c && st.lights.some((l) => l.id === 'photo-sun')) {
            st.set({ lights: st.lights.map((l) => (l.id === 'photo-sun' ? { ...l, color: c } : l)), interaction: 'select' })
            st.notify('info', t('Couleur de la lumière prélevée dans la photo.'))
          } else st.notify('info', t('Tracez d’abord la direction d’une ombre pour créer la lumière du soleil.'))
          return
        }
        if (mode === 'shadowdir') {
          const b = svg.current!.getBoundingClientRect()
          const a: [number, number] = [e.clientX - b.left, e.clientY - b.top]
          setArrow({ a, b: a })
          const start = { x: e.clientX, y: e.clientY }
          const move = (ev: PointerEvent) => setArrow({ a, b: [ev.clientX - b.left, ev.clientY - b.top] })
          const up = (ev: PointerEvent) => {
            removeEventListener('pointermove', move)
            removeEventListener('pointerup', up)
            setArrow(null)
            const g1 = groundAt(start.x, start.y)
            const g2 = groundAt(ev.clientX, ev.clientY)
            if (g1 && g2) sunFromShadow(g1, g2)
            useStore.getState().set({ interaction: 'select' })
          }
          addEventListener('pointermove', move)
          addEventListener('pointerup', up)
        }
      }}
    >
      {mode === 'vanish' && (
        <>
          {horizon && <line {...horizon} stroke="#fde047" strokeDasharray="6 5" strokeWidth={1.5} />}
          {(['x', 'z'] as const).map((axis) =>
            pm.lines[axis].map((l, i) => (
              <g key={axis + i}>
                <line x1={X(l[0])} y1={Y(l[0])} x2={X(l[1])} y2={Y(l[1])} stroke={axis === 'x' ? '#ef4444' : '#3b82f6'} strokeWidth={2.5} />
                {handle(l[0], axis === 'x' ? '#ef4444' : '#3b82f6', setEnd(axis, i, 0))}
                {handle(l[1], axis === 'x' ? '#ef4444' : '#3b82f6', setEnd(axis, i, 1))}
              </g>
            )),
          )}
          <g style={{ cursor: 'move' }} onPointerDown={drag((p) => set({ photoMatch: { ...useStore.getState().photoMatch, origin: p } }))}>
            <circle cx={X(pm.origin)} cy={Y(pm.origin)} r={11} fill="rgba(34,197,94,.25)" stroke="#22c55e" strokeWidth={2.5} />
            <line x1={X(pm.origin) - 16} y1={Y(pm.origin)} x2={X(pm.origin) + 16} y2={Y(pm.origin)} stroke="#22c55e" strokeWidth={2} />
            <line x1={X(pm.origin)} y1={Y(pm.origin) - 16} x2={X(pm.origin)} y2={Y(pm.origin) + 16} stroke="#22c55e" strokeWidth={2} />
          </g>
          {horizon && (
            <text x={r.x + 8} y={horizon.y1 - 6} fill="#fde047" fontSize={11}>
              {t('horizon')}
            </text>
          )}
        </>
      )}
      {arrow && (
        <line x1={arrow.a[0]} y1={arrow.a[1]} x2={arrow.b[0]} y2={arrow.b[1]} stroke="#f59e0b" strokeWidth={3} markerEnd="url(#arrowhead)" />
      )}
      <defs>
        <marker id="arrowhead" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto">
          <path d="M0,0 L8,4 L0,8 z" fill="#f59e0b" />
        </marker>
      </defs>
    </svg>
  )
}
