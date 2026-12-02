import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useStore, viewportApi } from '../store'
import {
  copyMaterial,
  deleteSelection,
  duplicateSelection,
  findNode,
  frameSelection,
  nodeLabel,
  hideSelection,
  pasteMaterial,
  patternSelection,
  resetTransformSelection,
  selectAll,
  selectParent,
  showAll,
  toggleGhostSelection,
  toggleIsolate,
  type PatternOptions,
} from '../lib/selection'
import { Segmented } from './ui'
import { t } from '../i18n'
import { useDialog } from './Dialogs'
import { keyLabel } from '../lib/shortcuts'

/** Right-click menu of the viewport (opened by Viewport on a right click without drag). */
export default function ContextMenu() {
  useStore((s) => s.ui.lang)
  const menu = useStore((s) => s.contextMenu)
  const isolated = useStore((s) => s.isolated)
  const set = useStore((s) => s.set)

  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!menu) return
    const before = document.activeElement as HTMLElement | null
    const close = () => set({ contextMenu: null })
    // keyboard: focus the first item, arrows move, Esc / Tab close (ARIA menu pattern)
    requestAnimationFrame(() => box.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus())
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Tab') {
        e.preventDefault()
        close()
        before?.focus?.()
        return
      }
      const items = [...(box.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? [])]
      if (!items.length) return
      const i = items.indexOf(document.activeElement as HTMLElement)
      const go = (k: number) => {
        e.preventDefault()
        e.stopPropagation()
        items[(k + items.length) % items.length].focus()
      }
      if (e.key === 'ArrowDown') go(i + 1)
      else if (e.key === 'ArrowUp') go(i - 1)
      else if (e.key === 'Home') go(0)
      else if (e.key === 'End') go(items.length - 1)
    }
    window.addEventListener('pointerdown', close)
    window.addEventListener('wheel', close)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('wheel', close)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [menu, set])

  if (!menu) return null
  const node = findNode(menu.nodeId)
  const isDup = !!node?.userData.dupId
  const run = (fn: () => void) => () => {
    set({ contextMenu: null })
    fn()
  }
  const Item = ({ label, keys, onClick, danger }: { label: string; keys?: string; onClick: () => void; danger?: boolean }) => (
    <button
      role="menuitem"
      tabIndex={-1}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={run(onClick)}
      className={`flex w-full items-center justify-between gap-6 rounded px-2.5 py-1.5 text-left text-xs hover:bg-zinc-700/70 ${danger ? 'text-red-300' : 'text-zinc-100'}`}
    >
      <span>{label}</span>
      {keys && <span className="font-mono text-[10px] text-zinc-500">{keyLabel(t(keys))}</span>}
    </button>
  )
  const Sep = () => <div role="separator" className="my-1 h-px bg-zinc-700/70" />

  return (
    <div
      ref={box}
      role="menu"
      aria-label={t('Actions')}
      className="absolute z-30 min-w-56 rounded-lg border border-zinc-700 bg-zinc-900/95 p-1 shadow-2xl backdrop-blur"
      style={{ left: menu.x, top: menu.y }}
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {node ? (
        <>
          <div className="truncate px-2.5 pb-1 pt-1.5 text-[10px] uppercase tracking-wider text-zinc-500">
            {useStore.getState().selection.length > 1 ? t('{n} éléments', { n: useStore.getState().selection.length }) : nodeLabel(node)}
          </div>
          <Item label={isolated ? t("Quitter l'isolement") : t('Isoler')} keys="Maj+H" onClick={toggleIsolate} />
          <Item label={t("Masquer")} keys="H" onClick={hideSelection} />
          <Item label={t("Rayons X")} keys="X" onClick={toggleGhostSelection} />
          <Item label={t("Sélectionner l'assemblage parent")} keys={t('double-clic')} onClick={selectParent} />
          <Item label={t("Recadrer sur la sélection")} keys="Maj+F" onClick={frameSelection} />
          <Sep />
          <Item label={t("Déplacer")} keys="W" onClick={() => set({ gizmo: 'translate' })} />
          <Item label={t("Tourner")} keys="E" onClick={() => set({ gizmo: 'rotate' })} />
          <Item label={t("Dupliquer")} keys="Ctrl+D" onClick={duplicateSelection} />
          <Item label={t("Réseau (copies en série)…")} onClick={() => set({ patternFor: menu.nodeId })} />
          <Item label={t("Réinitialiser la position")} onClick={resetTransformSelection} />
          {isDup && <Item label={t("Supprimer la copie")} keys="Suppr" onClick={deleteSelection} danger />}
          <Sep />
          <Item label={t("Copier le matériau")} keys="Ctrl+Maj+C" onClick={copyMaterial} />
          <Item label={t("Coller le matériau")} keys="Ctrl+Maj+V" onClick={pasteMaterial} />
        </>
      ) : (
        <>
          <Item label={t("Tout afficher")} keys="Alt+H" onClick={showAll} />
          {isolated && <Item label={t("Quitter l'isolement")} keys="Maj+H" onClick={toggleIsolate} />}
          <Item label={t("Tout sélectionner")} keys="Ctrl+A" onClick={selectAll} />
          <Item label={t("Recadrer")} keys="F" onClick={() => viewportApi.frame?.()} />
          <Item label={t("Coller le matériau")} keys="Ctrl+Maj+V" onClick={pasteMaterial} />
        </>
      )}
    </div>
  )
}

/** Linear / circular array dialog. */
export function PatternDialog() {
  useStore((s) => s.ui.lang)
  const target = useStore((s) => s.patternFor)
  const set = useStore((s) => s.set)
  const [o, setO] = useState<PatternOptions>({ kind: 'circular', count: 4, axis: 'y', step: 100, angle: 360 })
  if (!target) return null
  const num = (label: string, key: 'count' | 'step' | 'angle', unit: string, min: number) => (
    <label className="flex items-center justify-between gap-3 text-xs text-zinc-400">
      {label}
      <span className="flex items-center gap-1.5">
        <input
          type="number"
          min={min}
          value={o[key]}
          onChange={(e) => setO({ ...o, [key]: Math.max(min, Number(e.target.value) || min) })}
          className="w-20 rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1 text-right text-xs text-zinc-100"
        />
        <span className="w-6 text-zinc-500">{unit}</span>
      </span>
    </label>
  )
  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/40 backdrop-blur-sm" onPointerDown={() => set({ patternFor: null })}>
      <PatternFrame onClose={() => set({ patternFor: null })}>
        <div className="text-sm font-medium text-zinc-100">{t("Réseau de copies")}</div>
        <Segmented<'linear' | 'circular'>
          value={o.kind}
          options={[
            { value: 'circular', label: t("Circulaire") },
            { value: 'linear', label: t("Linéaire") },
          ]}
          onChange={(v) => setO({ ...o, kind: v })}
        />
        {num("Nombre total d'exemplaires", 'count', '', 2)}
        <div>
          <div className="mb-1.5 text-xs text-zinc-400">{o.kind === 'circular' ? t('Axe de rotation (centre du modèle)') : t('Direction')}</div>
          <Segmented<'x' | 'y' | 'z'>
            value={o.axis}
            options={[
              { value: 'x', label: t("X") },
              { value: 'y', label: t("Y (vertical)") },
              { value: 'z', label: t("Z") },
            ]}
            onChange={(v) => setO({ ...o, axis: v })}
          />
        </div>
        {o.kind === 'linear' ? num('Pas entre exemplaires', 'step', 'mm', -1e6) : num('Angle total', 'angle', '°', 1)}
        <p className="text-[11px] leading-relaxed text-zinc-500">
          {o.kind === 'circular'
            ? t('360° répartit les exemplaires sur un tour complet ; un angle plus petit les étale entre 0 et cet angle.')
            : t('Chaque copie est décalée du pas indiqué, en millimètres réels.')}
        </p>
        <div className="flex gap-2">
          <button onClick={() => set({ patternFor: null })} className="flex-1 rounded-md border border-zinc-700 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800">
            {t("Annuler")}
          </button>
          <button onClick={() => patternSelection(o)} className="flex-1 rounded-md bg-accent-strong py-1.5 text-xs font-medium text-white hover:bg-sky-400">
            {t('Créer {n} copie(s)', { n: o.count - 1 })}
          </button>
        </div>
      </PatternFrame>
    </div>
  )
}

export const Kbd = ({ children }: { children: ReactNode }) => (
  <kbd className="rounded border border-zinc-600 bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-200">{children}</kbd>
)

/** Dialog box of the pattern tool: role=dialog, focus kept inside, Esc closes. */
function PatternFrame({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useDialog(ref, onClose)
  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-label={t('Réseau de copies')}
      className="w-80 space-y-3.5 rounded-xl bg-zinc-900 p-5 shadow-2xl ring-1 ring-white/10"
      onPointerDown={(e) => e.stopPropagation()}
    >
      {children}
    </div>
  )
}
