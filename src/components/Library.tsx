import { useRef, useState } from 'react'
import { ENVIRONMENTS, useStore, type EnvId } from '../store'
import { PRESETS, type Preset } from '../lib/materials'
import { applyPresetToAll, applyPresetToSelection, importFiles } from '../lib/actions'
import { MATERIAL_MIME } from './Viewport'
import { t } from '../i18n'

export default function Library() {
  const [tab, setTab] = useState<'materials' | 'environments'>('materials')
  return (
    <aside className="flex w-full min-w-0 flex-col border-r border-zinc-800 bg-zinc-900/95">
      <div className="flex gap-1 border-b border-zinc-800 p-2">
        {(
          [
            ['materials', t('Matériaux')],
            ['environments', t('Environnements')],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition ${
              tab === id ? 'bg-zinc-700 text-zinc-50' : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="scroll-thin flex-1 overflow-y-auto">{tab === 'materials' ? <Materials /> : <Environments />}</div>
    </aside>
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
