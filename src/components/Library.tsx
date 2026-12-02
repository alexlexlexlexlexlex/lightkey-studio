import { useRef, useState } from 'react'
import { ENVIRONMENTS, useStore, type EnvId, type LibMaterial } from '../store'
import { PRESETS, type Preset } from '../lib/materials'
import { applyPresetToAll, applyPresetToSelection, importFiles } from '../lib/actions'
import { selectedMeshes } from '../lib/selection'
import {
  applyLibMaterial,
  applyRules,
  deleteLibMaterial,
  exportLibrary,
  importLibrary,
  libSwatch,
  libUsage,
  renameLibMaterial,
  ruleMatches,
  targetLabel,
} from '../lib/library'
import { MATERIAL_MIME } from './Viewport'
import { t } from '../i18n'

export default function Library() {
  const [tab, setTab] = useState<'materials' | 'environments'>('materials')
  return (
    <div className="flex w-full min-w-0 flex-col border-r border-zinc-800 bg-zinc-900/95">
      <div
        className="flex gap-1 border-b border-zinc-800 p-2"
        role="tablist"
        aria-label={t('Bibliothèque')}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
          e.preventDefault()
          const next = tab === 'materials' ? 'environments' : 'materials'
          setTab(next)
          requestAnimationFrame(() => document.getElementById(`libtab-${next}`)?.focus())
        }}
      >
        {(
          [
            ['materials', t('Matériaux')],
            ['environments', t('Environnements')],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            id={`libtab-${id}`}
            role="tab"
            aria-selected={tab === id}
            aria-controls="library-panel"
            tabIndex={tab === id ? 0 : -1}
            onClick={() => setTab(id)}
            className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition ${
              tab === id ? 'bg-zinc-700 text-zinc-50' : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <div id="library-panel" className="scroll-thin flex-1 overflow-y-auto" role="tabpanel" aria-labelledby={`libtab-${tab}`}>
        {tab === 'materials' ? <Materials /> : <Environments />}
      </div>
    </div>
  )
}

function Materials() {
  const selectedName = useStore((s) => s.parts.find((p) => p.id === s.selectedId)?.name)
  const categories = [...new Set(PRESETS.map((p) => p.category))]
  return (
    <div className="p-3">
      <p className="mb-3 rounded-md bg-zinc-800/60 px-2.5 py-2 text-[11px] leading-relaxed text-zinc-400">
        {selectedName ? (
          <>
            {t("Cliquez un matériau pour l'appliquer à")}{' '}<b className="text-sky-300">{selectedName}</b>{t(", ou glissez-le sur une pièce.")}
          </>
        ) : (
          <>{t("Sélectionnez une pièce dans la vue, puis cliquez un matériau — ou glissez-le directement sur une pièce.")}</>
        )}
      </p>
      <ProjectMaterials />
      {categories.map((cat) => (
        <div key={cat} className="mb-4">
          <h4 className="mb-2 px-0.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">{t(cat)}</h4>
          <div className="grid grid-cols-2 gap-2">
            {PRESETS.filter((p) => p.category === cat).map((p) => (
              <MaterialCard key={p.id} preset={p} />
            ))}
          </div>
        </div>
      ))}
      <Rules />
    </div>
  )
}

/* ---------------- project materials ---------------- */

function ProjectMaterials() {
  const lib = useStore((s) => s.matLib)
  useStore((s) => s.matVersion)
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className="mb-4">
      <div className="mb-2 flex items-center justify-between px-0.5">
        <h4 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">{t('Projet')}</h4>
        <span className="flex gap-2 text-[10px]">
          <button className="text-zinc-500 hover:text-zinc-200" onClick={() => input.current?.click()} title={t('Importer une bibliothèque de matériaux (.lkmat)')}>
            {t('Importer')}
          </button>
          {lib.length > 0 && (
            <button className="text-zinc-500 hover:text-zinc-200" onClick={() => void exportLibrary()} title={t('Exporter les matériaux et les règles du projet (.lkmat) pour les réutiliser ailleurs')}>
              {t('Exporter')}
            </button>
          )}
        </span>
      </div>
      {lib.length === 0 ? (
        <p className="rounded-md border border-dashed border-zinc-800 px-2.5 py-2 text-[11px] leading-relaxed text-zinc-500">
          {t('Réglez un matériau sur une pièce, puis « Enregistrer dans les matériaux du projet » (panneau de droite) pour le réutiliser ici.')}
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {lib.map((m) => (
            <LibCard key={m.id} item={m} />
          ))}
        </div>
      )}
      <input
        ref={input}
        type="file"
        accept=".lkmat,application/json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void importLibrary(f)
          e.target.value = ''
        }}
      />
    </div>
  )
}

function LibCard({ item }: { item: LibMaterial }) {
  const [renaming, setRenaming] = useState(false)
  const notify = useStore((s) => s.notify)
  const used = libUsage(item.id)
  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(MATERIAL_MIME, `lib:${item.id}`)
        e.dataTransfer.effectAllowed = 'copy'
      }}
      role="button"
      tabIndex={0}
      aria-label={t('Appliquer {name} à la sélection', { name: item.name })}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          ;(e.currentTarget as HTMLElement).click()
        } else if (e.key === 'F2') {
          e.preventDefault()
          setRenaming(true)
        }
      }}
      onClick={() => {
        const meshes = selectedMeshes()
        if (!meshes.length) return notify('info', t('Sélectionnez une ou plusieurs pièces (clic, Ctrl+clic) ou glissez « {name} » dessus.', { name: item.name }))
        applyLibMaterial(item.id, meshes)
      }}
      onDoubleClick={(e) => {
        e.stopPropagation()
        setRenaming(true)
      }}
      title={t('{name} — clic : appliquer à la sélection · glisser : déposer sur une pièce · double-clic : renommer', { name: item.name })}
      className="group relative flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-sky-900/60 bg-sky-950/20 px-2 pb-2.5 pt-3 transition hover:border-sky-700 active:scale-[.97]"
    >
      <div className="h-14 w-14 rounded-full shadow-lg shadow-black/50 ring-1 ring-white/10" style={{ background: libSwatch(item.mat) }} />
      {renaming ? (
        <input
          autoFocus
          defaultValue={item.name}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
            if (e.key === 'Escape') setRenaming(false)
          }}
          onBlur={(e) => {
            if (e.target.value.trim()) renameLibMaterial(item.id, e.target.value.trim())
            setRenaming(false)
          }}
          className="w-full rounded bg-zinc-800 px-1 text-center text-[11px] text-zinc-100"
        />
      ) : (
        <span className="text-center text-[11px] leading-tight text-zinc-200">{item.name}</span>
      )}
      <span className="text-[10px] text-zinc-500">{t('{n} pièce(s)', { n: used })}</span>
      <button
        onClick={(e) => {
          e.stopPropagation()
          deleteLibMaterial(item.id)
        }}
        title={t('Retirer de la bibliothèque (les pièces gardent leur aspect)')}
        className="absolute right-1 top-1 hidden rounded bg-zinc-950/80 px-1.5 py-0.5 text-[10px] text-zinc-300 hover:text-zinc-50 group-hover:block"
      >
        ×
      </button>
    </div>
  )
}

/* ---------------- automatic assignment rules ---------------- */

function Rules() {
  const rules = useStore((s) => s.matRules)
  const lib = useStore((s) => s.matLib)
  useStore((s) => s.parts)
  const set = useStore((s) => s.set)
  const notify = useStore((s) => s.notify)
  const patch = (id: string, p: Partial<{ pattern: string; target: string }>) =>
    set({ matRules: useStore.getState().matRules.map((r) => (r.id === id ? { ...r, ...p } : r)) })
  return (
    <div className="mb-2 rounded-lg border border-zinc-800 p-2.5">
      <h4 className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">{t('Règles d’attribution')}</h4>
      <p className="mb-2.5 text-[11px] leading-relaxed text-zinc-500">
        {t('Matériau automatique selon le nom des pièces (ex. « vis* », « joint »). Pratique pour réappliquer les finitions à chaque nouvelle version du fichier.')}
      </p>
      <div className="space-y-1.5">
        {rules.map((r) => (
          <div key={r.id} className="flex items-center gap-1">
            <input
              value={r.pattern}
              placeholder={t('nom ou motif')}
              onKeyDown={(e) => e.stopPropagation()}
              onChange={(e) => patch(r.id, { pattern: e.target.value })}
              className="w-20 min-w-0 flex-1 rounded-md border border-zinc-700 bg-zinc-800 px-1.5 py-1 text-[11px] text-zinc-100 placeholder:text-zinc-600"
            />
            <span className="w-5 shrink-0 text-center text-[10px] tabular-nums text-zinc-500" title={t('pièces concernées')}>
              {r.pattern.trim() ? ruleMatches(r.pattern) : ''}
            </span>
            <select
              aria-label={t('Matériau appliqué par la règle « {p} »', { p: r.pattern })}
              value={r.target}
              onChange={(e) => patch(r.id, { target: e.target.value })}
              className="w-24 min-w-0 flex-1 rounded-md border border-zinc-700 bg-zinc-800 px-1 py-1 text-[11px] text-zinc-200"
              title={targetLabel(r.target)}
            >
              {lib.length > 0 && (
                <optgroup label={t('Projet')}>
                  {lib.map((m) => (
                    <option key={m.id} value={`lib:${m.id}`}>
                      {m.name}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label={t('Bibliothèque')}>
                {PRESETS.map((p) => (
                  <option key={p.id} value={`preset:${p.id}`}>
                    {t(p.name)}
                  </option>
                ))}
              </optgroup>
            </select>
            <button className="px-1 text-zinc-500 hover:text-zinc-100" title={t('Supprimer')} onClick={() => set({ matRules: rules.filter((x) => x.id !== r.id) })}>
              ×
            </button>
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-1.5">
        <button
          onClick={() =>
            set({ matRules: [...rules, { id: crypto.randomUUID().slice(0, 8), pattern: '', target: lib[0] ? `lib:${lib[0].id}` : 'preset:galvanized' }] })
          }
          className="flex-1 rounded-md border border-zinc-700 px-2 py-1 text-[11px] text-zinc-300 hover:border-zinc-500 hover:text-zinc-50"
        >
          {t('+ Règle')}
        </button>
        {rules.length > 0 && (
          <button
            onClick={() => notify('info', t('{n} pièce(s) mises à jour par les règles.', { n: applyRules() }))}
            className="flex-1 rounded-md bg-accent-strong px-2 py-1 text-[11px] font-medium text-white hover:brightness-110"
          >
            {t('Appliquer')}
          </button>
        )}
      </div>
    </div>
  )
}

function MaterialCard({ preset }: { preset: Preset }) {
  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(MATERIAL_MIME, preset.id)
        e.dataTransfer.effectAllowed = 'copy'
      }}
      onClick={() => applyPresetToSelection(preset.id)}
      role="button"
      tabIndex={0}
      aria-label={t('Appliquer {name} à la sélection', { name: t(preset.name) })}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return
        e.preventDefault()
        applyPresetToSelection(preset.id)
      }}
      title={t('{name} — clic : appliquer à la sélection · glisser : déposer sur une pièce', { name: t(preset.name) })}
      className="group relative flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-800/40 px-2 pb-2.5 pt-3 transition hover:border-zinc-600 hover:bg-zinc-800 active:scale-[.97]"
    >
      <div className="h-14 w-14 rounded-full shadow-lg shadow-black/50 ring-1 ring-white/10" style={{ background: preset.swatch }} />
      <span className="text-center text-[11px] leading-tight text-zinc-200">{t(preset.name)}</span>
      <button
        onClick={(e) => {
          e.stopPropagation()
          applyPresetToAll(preset.id)
        }}
        title={t("Appliquer à toutes les pièces")}
        className="absolute right-1 top-1 hidden rounded bg-zinc-950/80 px-1.5 py-0.5 text-[10px] text-zinc-300 hover:text-zinc-50 group-hover:block"
      >
        {t("Tout")}
      </button>
    </div>
  )
}

function Environments() {
  const envId = useStore((s) => s.envId)
  const customName = useStore((s) => s.customHdrName)
  const set = useStore((s) => s.set)
  const input = useRef<HTMLInputElement>(null)
  const pick = (id: EnvId) => set({ envId: id, rightTab: 'light', showEnvBackground: true })

  return (
    <div className="space-y-2 p-3">
      {ENVIRONMENTS.map((env) => (
        <button
          key={env.id}
          aria-pressed={envId === env.id}
          onClick={() => pick(env.id)}
          className={`flex w-full items-center gap-3 rounded-lg border p-2 text-left transition ${
            envId === env.id ? 'border-accent bg-sky-950/40' : 'border-zinc-800 bg-zinc-800/40 hover:border-zinc-600'
          }`}
        >
          <div className="h-12 w-20 shrink-0 rounded-md ring-1 ring-white/10" style={{ background: env.preview }} />
          <div>
            <div className="text-sm text-zinc-100">{t(env.name)}</div>
            <div className="text-[11px] text-zinc-400">{t(env.hint)}</div>
          </div>
        </button>
      ))}
      {customName && (
        <button
          onClick={() => pick('custom')}
          className={`flex w-full items-center gap-3 rounded-lg border p-2 text-left transition ${
            envId === 'custom' ? 'border-accent bg-sky-950/40' : 'border-zinc-800 bg-zinc-800/40 hover:border-zinc-600'
          }`}
        >
          <div className="flex h-12 w-20 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-fuchsia-500/40 to-amber-400/40 text-[10px] font-semibold text-zinc-50 ring-1 ring-white/10">
            HDRI
          </div>
          <div className="min-w-0">
            <div className="text-sm text-zinc-100">{t("Personnalisée")}</div>
            <div className="truncate text-[11px] text-zinc-400">{customName}</div>
          </div>
        </button>
      )}
      <button
        onClick={() => input.current?.click()}
        className="w-full rounded-lg border border-dashed border-zinc-700 px-3 py-3 text-xs text-zinc-400 transition hover:border-zinc-500 hover:text-zinc-200"
      >
        {t("+ Importer une HDRI (.hdr, .exr)")}
        <div className="mt-0.5 text-[10px] text-zinc-500">{t("ou glissez-la dans la vue")}</div>
      </button>
      <input
        ref={input}
        type="file"
        accept=".hdr,.exr"
        hidden
        onChange={(e) => {
          if (e.target.files?.length) importFiles(Array.from(e.target.files))
          e.target.value = ''
        }}
      />
    </div>
  )
}
