import { useEffect, useRef, useState } from 'react'
import { askConfirm, useStore, type AnimClip, type ClipKind, type Ease } from '../store'
import { addClip, applyPreset, clipTargetLabel, EASES, play, PRESETS, removeClip, seek, settleParts, stopAnimation, stopPlayback, updateClip, type Preset } from '../lib/animation'
import { fmtNumber, t } from '../i18n'

/**
 * Animation timeline (below the viewport): one row per clip, drag a bar to move it, its right edge
 * to change its length, click the ruler to scrub. Closing the timeline returns to the edit state.
 */

const KIND_LABEL: Record<ClipKind, string> = {
  move: 'Déplacer',
  rotate: 'Tourner',
  fade: 'Fondu',
  explode: 'Éclaté',
  section: 'Coupe',
  orbit: 'Rotation caméra',
  dolly: 'Travelling',
  view: 'Aller à la vue',
  focus: 'Mise au point',
  light: 'Rotation lumière',
  studio: 'Studio',
}
const KIND_COLOR: Record<ClipKind, string> = {
  move: '#38bdf8',
  rotate: '#818cf8',
  fade: '#a1a1aa',
  explode: '#f59e0b',
  section: '#ef4444',
  orbit: '#22c55e',
  dolly: '#10b981',
  view: '#14b8a6',
  focus: '#eab308',
  light: '#fde047',
  studio: '#e879f9',
}
const ADD_KINDS: ClipKind[] = ['move', 'rotate', 'fade', 'explode', 'section', 'orbit', 'dolly', 'view', 'focus', 'light', 'studio']
const field = 'w-16 rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 text-[11px] text-zinc-100'
const btn = 'rounded-md border border-zinc-700 px-2 py-1 text-[11px] text-zinc-300 transition hover:border-zinc-500 hover:text-zinc-50'

export default function Timeline() {
  useStore((s) => s.ui.lang)
  const open = useStore((s) => s.timelineOpen)
  const anim = useStore((s) => s.animation)
  const time = useStore((s) => s.animTime)
  const playing = useStore((s) => s.animPlaying)
  const selected = useStore((s) => s.animSelected)
  const set = useStore((s) => s.set)
  const track = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = useState<'' | 'add' | 'wizard'>('')
  useEffect(() => () => stopAnimation(), [])
  if (!open) return null

  const D = Math.max(0.5, anim.duration)
  const pct = (s: number) => `${(s / D) * 100}%`
  const timeAt = (clientX: number) => {
    const r = track.current!.getBoundingClientRect()
    return Math.max(0, Math.min(D, ((clientX - r.left) / r.width) * D))
  }
  const snap = (s: number) => Math.round(s * 10) / 10
  const dragClip = (e: React.PointerEvent, c: AnimClip, mode: 'move' | 'resize') => {
    e.stopPropagation()
    stopPlayback()
    set({ animSelected: c.id })
    const x0 = e.clientX
    const s0 = c.start
    const d0 = c.duration
    const w = track.current!.getBoundingClientRect().width
    const onMove = (ev: PointerEvent) => {
      const dt = ((ev.clientX - x0) / w) * D
      if (mode === 'move') updateClip(c.id, { start: snap(Math.max(0, Math.min(D - c.duration, s0 + dt))) })
      else updateClip(c.id, { duration: snap(Math.max(0, Math.min(D - c.start, d0 + dt))) })
    }
    const onUp = () => {
      removeEventListener('pointermove', onMove)
      removeEventListener('pointerup', onUp)
    }
    addEventListener('pointermove', onMove)
    addEventListener('pointerup', onUp)
  }
  const scrub = (e: React.PointerEvent) => {
    seek(timeAt(e.clientX))
    const onMove = (ev: PointerEvent) => seek(timeAt(ev.clientX))
    const onUp = () => {
      removeEventListener('pointermove', onMove)
      removeEventListener('pointerup', onUp)
    }
    addEventListener('pointermove', onMove)
    addEventListener('pointerup', onUp)
  }
  const sel = anim.clips.find((c) => c.id === selected)
  const ticks = Array.from({ length: Math.floor(D) + 1 }, (_, i) => i)

  return (
    <div className="flex h-56 shrink-0 flex-col border-t border-zinc-800 bg-zinc-900/95 text-xs text-zinc-300">
      {/* toolbar */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-zinc-800 px-3 py-1.5">
        <button className={`${btn} w-8`} onClick={() => (playing ? stopPlayback() : play())} title={t('Lecture / pause (Espace)')}>
          {playing ? '❚❚' : '▶'}
        </button>
        <button className={btn} onClick={stopAnimation} title={t('Revenir à l’état d’édition')}>
          ⟲
        </button>
        <span className="w-24 tabular-nums text-zinc-400">
          {fmtNumber(time, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} / {fmtNumber(D)} s
        </span>
        <label className="flex items-center gap-1 text-zinc-500">
          {t('Durée')}
          <input
            type="number"
            min={1}
            max={120}
            step={1}
            value={anim.duration}
            onKeyDown={(e) => e.stopPropagation()}
            onChange={(e) => set({ animation: { ...anim, duration: Math.max(1, Math.min(120, +e.target.value || 1)) } })}
            className={field}
          />
          s
        </label>
        <div className="relative">
          <button className={btn} onClick={() => setMenu(menu === 'add' ? '' : 'add')}>
            {t('+ Clip')} ▾
          </button>
          {menu === 'add' && (
            <div className="absolute bottom-full left-0 z-30 mb-1 w-48 rounded-md border border-zinc-700 bg-zinc-900 p-1 shadow-xl">
              {ADD_KINDS.map((k) => (
                <button
                  key={k}
                  onClick={() => {
                    addClip(k)
                    setMenu('')
                  }}
                  className="flex w-full items-center gap-2 rounded px-2 py-1 text-left hover:bg-zinc-800"
                >
                  <i className="h-2 w-2 rounded-full" style={{ background: KIND_COLOR[k] }} />
                  {t(KIND_LABEL[k])}
                  {(k === 'move' || k === 'rotate' || k === 'fade') && <span className="ml-auto text-[10px] text-zinc-500">{t('sélection')}</span>}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="relative">
          <button className={btn} onClick={() => setMenu(menu === 'wizard' ? '' : 'wizard')}>
            {t('Assistant')} ▾
          </button>
          {menu === 'wizard' && (
            <div className="absolute bottom-full left-0 z-30 mb-1 w-72 rounded-md border border-zinc-700 bg-zinc-900 p-1 shadow-xl">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  onClick={async () => {
                    setMenu('')
                    const ok =
                      !anim.clips.length ||
                      (await askConfirm({ title: t('Remplacer les clips actuels par « {name} » ?', { name: t(p.name) }), text: t('Les clips actuels seront supprimés (Ctrl+Z pour revenir en arrière).'), ok: t('Remplacer') }))
                    if (ok) applyPreset(p.id as Preset)
                  }}
                  className="block w-full rounded px-2 py-1.5 text-left hover:bg-zinc-800"
                >
                  <div className="text-zinc-100">{t(p.name)}</div>
                  <div className="text-[10px] text-zinc-500">{t(p.hint)}</div>
                </button>
              ))}
            </div>
          )}
        </div>
        <button className={btn} onClick={settleParts} title={t('Fait descendre les pièces sélectionnées jusqu’au sol ou à la pièce en dessous')}>
          {t('↓ Poser par gravité')}
        </button>
        <span className="ml-auto text-[10px] text-zinc-500">{t('Export : onglet Export → Vidéo → source « Timeline »')}</span>
        <button className="px-1 text-zinc-500 hover:text-zinc-100" onClick={() => set({ timelineOpen: false })} title={t('Fermer')}>
          ×
        </button>
      </div>

      <div className="flex min-h-0 flex-1">
        {/* clip list + editor */}
        <div className="scroll-thin w-64 shrink-0 overflow-y-auto border-r border-zinc-800">
          {sel ? <ClipEditor clip={sel} /> : <p className="p-3 text-[11px] leading-relaxed text-zinc-500">{anim.clips.length ? t('Cliquez un clip pour le régler.') : t('Ajoutez des clips (« + Clip ») ou partez d’un modèle (« Assistant »). Les clips de pièces s’appliquent à la sélection.')}</p>}
        </div>
        {/* tracks */}
        <div className="scroll-thin relative min-w-0 flex-1 overflow-y-auto">
          <div ref={track} className="relative mx-3 h-full min-h-full">
            <div className="sticky top-0 z-10 h-5 cursor-ew-resize border-b border-zinc-800 bg-zinc-900" onPointerDown={scrub}>
              {ticks.map((i) => (
                <span key={i} className="absolute top-0 h-full border-l border-zinc-700 pl-0.5 text-[9px] text-zinc-500" style={{ left: pct(i) }}>
                  {i % (D > 30 ? 5 : D > 12 ? 2 : 1) === 0 ? `${i}s` : ''}
                </span>
              ))}
            </div>
            {anim.clips.map((c) => (
              <div key={c.id} className="relative h-6 border-b border-zinc-800/60">
                <div
                  onPointerDown={(e) => dragClip(e, c, 'move')}
                  className={`absolute top-1 flex h-4 cursor-grab items-center overflow-hidden rounded px-1.5 text-[10px] font-medium text-zinc-950 ${selected === c.id ? 'ring-2 ring-white' : ''}`}
                  style={{ left: pct(c.start), width: c.duration > 0 ? pct(c.duration) : '6px', minWidth: 6, background: KIND_COLOR[c.kind] }}
                  title={`${t(KIND_LABEL[c.kind])} ${clipTargetLabel(c)}`}
                >
                  <span className="truncate">
                    {t(KIND_LABEL[c.kind])} {clipTargetLabel(c)}
                  </span>
                  {c.duration > 0 && <span onPointerDown={(e) => dragClip(e, c, 'resize')} className="absolute right-0 top-0 h-full w-1.5 cursor-ew-resize bg-black/25" />}
                </div>
              </div>
            ))}
            <div className="pointer-events-none absolute bottom-0 top-0 z-20 w-px bg-amber-400" style={{ left: pct(Math.min(time, D)) }} />
          </div>
        </div>
      </div>
    </div>
  )
}

function ClipEditor({ clip: c }: { clip: AnimClip }) {
  const views = useStore((s) => s.views)
  const studios = useStore((s) => s.studios)
  const up = (p: Partial<AnimClip>) => updateClip(c.id, p)
  const num = (label: string, value: number, on: (v: number) => void, step = 1) => (
    <label className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
      {label}
      <input type="number" step={step} value={value} onKeyDown={(e) => e.stopPropagation()} onChange={(e) => on(+e.target.value)} className={field} />
    </label>
  )
  return (
    <div className="space-y-2 p-3">
      <div className="flex items-center justify-between">
        <span className="font-medium text-zinc-100">
          {t(KIND_LABEL[c.kind])} <span className="text-zinc-500">{clipTargetLabel(c)}</span>
        </span>
        <button className="text-zinc-500 hover:text-red-400" onClick={() => removeClip(c.id)} title={t('Supprimer')}>
          ×
        </button>
      </div>
      {num(t('Début (s)'), c.start, (v) => up({ start: Math.max(0, v) }), 0.1)}
      {c.kind !== 'studio' && num(t('Durée (s)'), c.duration, (v) => up({ duration: Math.max(0, v) }), 0.1)}
      {c.kind !== 'studio' && (
        <label className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
          {t('Courbe')}
          <select aria-label={t('Courbe')} value={c.ease} onChange={(e) => up({ ease: e.target.value as Ease })} className="rounded border border-zinc-700 bg-zinc-800 px-1 py-0.5 text-[11px] text-zinc-100">
            {EASES.map((x) => (
              <option key={x.id} value={x.id}>
                {t(x.label)}
              </option>
            ))}
          </select>
        </label>
      )}
      {c.kind === 'move' && c.vec && (
        <>
          <div className="grid grid-cols-3 gap-1">
            {(['X', 'Y', 'Z'] as const).map((a, i) => (
              <label key={a} className="text-[10px] text-zinc-500">
                {a} (mm)
                <input
                  type="number"
                  value={c.vec![i]}
                  onKeyDown={(e) => e.stopPropagation()}
                  onChange={(e) => {
                    const v = [...c.vec!] as [number, number, number]
                    v[i] = +e.target.value
                    up({ vec: v })
                  }}
                  className={`${field} w-full`}
                />
              </label>
            ))}
          </div>
          <label className="flex items-center gap-2 text-[11px] text-zinc-400">
            <input type="checkbox" checked={!!c.reverse} onChange={(e) => up({ reverse: e.target.checked })} />
            {t('Arrive à sa place (au lieu d’en partir)')}
          </label>
        </>
      )}
      {c.kind === 'rotate' && (
        <>
          <label className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
            {t('Axe')}
            <select aria-label={t('Axe')} value={c.axis} onChange={(e) => up({ axis: e.target.value as 'x' | 'y' | 'z' })} className="rounded border border-zinc-700 bg-zinc-800 px-1 py-0.5 text-[11px] text-zinc-100">
              <option value="x">X</option>
              <option value="y">Y</option>
              <option value="z">Z</option>
            </select>
          </label>
          {num(t('Angle (°)'), c.angle ?? 0, (v) => up({ angle: v }), 5)}
        </>
      )}
      {(c.kind === 'orbit' || c.kind === 'light') && num(t('Angle (°)'), c.angle ?? 0, (v) => up({ angle: v }), 5)}
      {(c.kind === 'fade' || c.kind === 'explode' || c.kind === 'section' || c.kind === 'dolly') && (
        <div className="grid grid-cols-2 gap-2">
          {num(t('De'), c.from ?? 0, (v) => up({ from: v }), 0.05)}
          {num(t('À'), c.to ?? 0, (v) => up({ to: v }), 0.05)}
        </div>
      )}
      {c.kind === 'focus' && (
        <div className="grid grid-cols-2 gap-2">
          {num(t('De'), +(c.from ?? 0).toFixed(3), (v) => up({ from: v }), 0.05)}
          {num(t('À'), +(c.to ?? 0).toFixed(3), (v) => up({ to: v }), 0.05)}
        </div>
      )}
      {c.kind === 'view' && (
        <select aria-label={t('Vue')} value={c.viewId} onChange={(e) => up({ viewId: e.target.value })} className="w-full rounded border border-zinc-700 bg-zinc-800 px-1 py-1 text-[11px] text-zinc-100">
          {views.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
          {studios.map((s) => (
            <option key={s.id} value={s.id}>
              {t('Studio')} · {s.name}
            </option>
          ))}
        </select>
      )}
      {c.kind === 'studio' && (
        <select aria-label={t('Studio')} value={c.studioId} onChange={(e) => up({ studioId: e.target.value })} className="w-full rounded border border-zinc-700 bg-zinc-800 px-1 py-1 text-[11px] text-zinc-100">
          {studios.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      )}
      {c.kind === 'dolly' && <p className="text-[10px] text-zinc-500">{t('Distance de la caméra (1 = actuelle, 2 = deux fois plus loin).')}</p>}
      {c.kind === 'fade' && <p className="text-[10px] text-zinc-500">{t('Opacité : 1 = visible, 0 = invisible.')}</p>}
      {c.kind === 'focus' && <p className="text-[10px] text-zinc-500">{t('Distance de mise au point (unités de scène) ; active le flou de profondeur.')}</p>}
    </div>
  )
}
