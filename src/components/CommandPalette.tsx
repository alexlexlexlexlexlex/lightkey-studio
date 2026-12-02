import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../store'
import { t } from '../i18n'
import { commands, score, type Command } from '../lib/commands'
import { keyLabel } from '../lib/shortcuts'
import { useDialog } from './Dialogs'
import { batchItems, filesFromFolder, runBatch, type BatchOptions } from '../lib/batch'

/** Ctrl+K: search and run any command. */
export function CommandPalette() {
  useStore((s) => s.ui.lang)
  const open = useStore((s) => s.paletteOpen)
  return open ? <Palette /> : null
}

function Palette() {
  const set = useStore((s) => s.set)
  const ref = useRef<HTMLDivElement>(null)
  const [all, setAll] = useState<Command[]>([])
  const [q, setQ] = useState('')
  const [i, setI] = useState(0)
  const close = () => set({ paletteOpen: false })
  useDialog(ref, close)
  useEffect(() => {
    void commands().then(setAll)
  }, [])
  const shown = useMemo(() => {
    if (!q.trim()) return all.slice(0, 60)
    return all
      .map((c) => ({ c, s: Math.max(score(q, c.label), score(q, `${c.group} ${c.label}`) - 50) }))
      .filter((x) => x.s >= 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 60)
      .map((x) => x.c)
  }, [q, all])
  useEffect(() => setI(0), [q])
  const run = (c: Command | undefined) => {
    if (!c) return
    close()
    // after the dialog has closed (focus back on the page)
    setTimeout(() => void c.run(), 0)
  }
  return (
    <div className="fixed inset-0 z-[58] flex items-start justify-center bg-black/40 p-4 pt-[12vh] backdrop-blur-sm" onClick={close}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={t('Palette de commandes')} className="w-full max-w-xl overflow-hidden rounded-xl bg-zinc-900 shadow-2xl ring-1 ring-white/10" onClick={(e) => e.stopPropagation()}>
        <input
          data-autofocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setI((k) => Math.min(shown.length - 1, k + 1))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setI((k) => Math.max(0, k - 1))
            } else if (e.key === 'Enter') {
              e.preventDefault()
              run(shown[i])
            }
          }}
          placeholder={t('Rechercher une commande, une vue, un matériau, un projet…')}
          aria-label={t('Rechercher une commande')}
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={shown[i] ? `cmd-${shown[i].id}` : undefined}
          className="w-full border-b border-zinc-800 bg-transparent px-4 py-3 text-sm text-zinc-100 outline-none placeholder:text-zinc-500"
        />
        <ul id="palette-list" role="listbox" className="scroll-thin max-h-[50vh] overflow-y-auto p-1">
          {shown.length === 0 && <li className="px-3 py-2 text-xs text-zinc-500">{t('Aucune commande ne correspond.')}</li>}
          {shown.map((c, k) => (
            <li
              key={c.id}
              id={`cmd-${c.id}`}
              role="option"
              aria-selected={k === i}
              onMouseMove={() => setI(k)}
              onClick={() => run(c)}
              className={`flex cursor-pointer items-center justify-between gap-3 rounded-md px-3 py-1.5 text-xs ${k === i ? 'bg-sky-500/20 text-zinc-50' : 'text-zinc-300'}`}
            >
              <span className="min-w-0 truncate">{c.label}</span>
              <span className="flex shrink-0 items-center gap-2 text-[10px] text-zinc-500">
                {c.keys && <kbd className="rounded border border-zinc-700 px-1 font-mono">{keyLabel(t(c.keys))}</kbd>}
                {c.group}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

/** Batch job: one render per model, same look and material rules. */
export function BatchDialog() {
  useStore((s) => s.ui.lang)
  const open = useStore((s) => s.batchOpen)
  return open ? <Batch /> : null
}

function Batch() {
  const set = useStore((s) => s.set)
  const rules = useStore((s) => s.matRules.length)
  const ref = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<File[]>([])
  const [o, setO] = useState<Omit<BatchOptions, 'files'>>({ rules: true, framing: 'threeQuarter', engine: 'raster', size: 1920 })
  const close = () => set({ batchOpen: false })
  useDialog(ref, close)
  const items = batchItems(files)
  const folders = 'showDirectoryPicker' in window
  const seg = (on: boolean) => `flex-1 rounded px-2 py-1 text-xs ${on ? 'bg-zinc-600 text-zinc-50' : 'text-zinc-400 hover:text-zinc-200'}`
  return (
    <div className="fixed inset-0 z-[58] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm" onClick={close}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={t('Traitement par lot')} className="w-full max-w-lg space-y-4 rounded-xl bg-zinc-900 p-6 shadow-2xl ring-1 ring-white/10" onClick={(e) => e.stopPropagation()}>
        <div>
          <h2 className="text-base font-semibold text-zinc-100">{t('Traitement par lot')}</h2>
          <p className="mt-1 text-xs leading-relaxed text-zinc-400">
            {t('Rend chaque modèle avec le rendu actuel (environnement, lumières, fond, style d’image, cadrage d’export) et les règles de matériaux du projet. Le projet ouvert revient à la fin ; rien n’est ajouté aux projets.')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="rounded-md border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800" onClick={() => input.current?.click()}>
            {t('Choisir des fichiers…')}
          </button>
          {folders && (
            <button
              className="rounded-md border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"
              onClick={async () => {
                const f = await filesFromFolder()
                if (f?.length) setFiles(f)
              }}
            >
              {t('Choisir un dossier…')}
            </button>
          )}
          <span className="self-center text-xs text-zinc-400" role="status">
            {t('{n} modèle(s)', { n: items.length })}
          </span>
        </div>
        {items.length > 0 && <div className="scroll-thin max-h-24 overflow-y-auto rounded-md bg-zinc-950/60 p-2 text-[11px] text-zinc-400">{items.map((x) => x.name).join(' · ')}</div>}
        <div className="space-y-2.5 text-xs text-zinc-300">
          <div>
            <div className="mb-1 text-zinc-400">{t('Moteur')}</div>
            <div className="flex rounded-md bg-zinc-800/80 p-0.5" role="group">
              <button aria-pressed={o.engine === 'raster'} className={seg(o.engine === 'raster')} onClick={() => setO({ ...o, engine: 'raster' })}>
                {t('Rapide')}
              </button>
              <button aria-pressed={o.engine === 'final'} className={seg(o.engine === 'final')} onClick={() => setO({ ...o, engine: 'final' })}>
                {t('Qualité finale')}
              </button>
            </div>
          </div>
          <div>
            <div className="mb-1 text-zinc-400">{t('Taille (grand côté)')}</div>
            <div className="flex rounded-md bg-zinc-800/80 p-0.5" role="group">
              {[1280, 1920, 2560, 3840].map((s) => (
                <button key={s} aria-pressed={o.size === s} className={seg(o.size === s)} onClick={() => setO({ ...o, size: s })}>
                  {s === 3840 ? '4K' : s}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-1 text-zinc-400">{t('Cadrage')}</div>
            <div className="flex rounded-md bg-zinc-800/80 p-0.5" role="group">
              <button aria-pressed={o.framing === 'threeQuarter'} className={seg(o.framing === 'threeQuarter')} onClick={() => setO({ ...o, framing: 'threeQuarter' })}>
                {t('Vue 3/4')}
              </button>
              <button aria-pressed={o.framing === 'current'} className={seg(o.framing === 'current')} onClick={() => setO({ ...o, framing: 'current' })}>
                {t('Direction de la vue actuelle')}
              </button>
            </div>
          </div>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={o.rules} onChange={(e) => setO({ ...o, rules: e.target.checked })} />
            {t('Appliquer les règles de matériaux ({n})', { n: rules })}
          </label>
        </div>
        <div className="flex justify-end gap-2">
          <button className="rounded-md border border-zinc-700 px-3 py-1.5 text-sm text-zinc-200 hover:bg-zinc-800" onClick={close}>
            {t('Annuler')}
          </button>
          <button
            disabled={!items.length}
            className="rounded-md bg-accent-strong px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-400 disabled:opacity-40"
            onClick={() => {
              close()
              void runBatch({ ...o, files })
            }}
          >
            {t('Lancer ({n} image(s))', { n: items.length })}
          </button>
        </div>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept=".step,.stp,.iges,.igs,.glb,.gltf,.obj,.mtl,.bin,.png,.jpg,.jpeg,.webp"
          onChange={(e) => {
            setFiles(Array.from(e.target.files ?? []))
            e.target.value = ''
          }}
        />
      </div>
    </div>
  )
}
