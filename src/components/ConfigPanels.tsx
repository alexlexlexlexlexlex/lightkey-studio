import { useState, type ReactNode } from 'react'
import { askText, useStore } from '../store'
import { addChoice, addMaterialGroup, addPartsGroup, applyChoice, applyStudio, captureStudio, choiceSwatch, renderAllStudios } from '../lib/options'
import { Section, Segmented } from './ui'
import { t } from '../i18n'

const Hint = ({ children }: { children: ReactNode }) => <p className="text-[11px] leading-relaxed text-zinc-500">{children}</p>
const btn = 'rounded-md border border-zinc-700 px-2 py-1 text-[11px] text-zinc-300 transition hover:border-zinc-500 hover:text-zinc-50 disabled:opacity-40'
const input =
  'min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 py-0.5 text-xs text-zinc-200 hover:border-zinc-700 focus:border-zinc-600 focus:outline-none'

/* ================= options / configurator ================= */

export function OptionsSection() {
  const options = useStore((s) => s.options)
  const selection = useStore((s) => s.selection)
  const model = useStore((s) => s.model)
  const set = useStore((s) => s.set)
  const notify = useStore((s) => s.notify)
  if (!model) return null
  const hasSel = selection.length > 0
  const rename = (gid: string, name: string) => set({ options: options.map((g) => (g.id === gid ? { ...g, name } : g)) })
  const renameChoice = (gid: string, cid: string, name: string) =>
    set({ options: options.map((g) => (g.id === gid ? { ...g, choices: g.choices.map((c) => (c.id === cid ? { ...c, name } : c)) } : g)) })
  const removeChoice = (gid: string, cid: string) =>
    set({ options: options.map((g) => (g.id === gid ? { ...g, choices: g.choices.filter((c) => c.id !== cid), current: g.current === cid ? null : g.current } : g)) })
  return (
    <Section title={t('Options et configurations')}>
      {options.length === 0 && (
        <Hint>
          {t('Assistant : 1) sélectionnez les pièces d’une option (ex. le pied de 40 cm) ; 2) « + Option de pièces » ; 3) sélectionnez l’alternative (ex. 60 cm) puis « + Choix ». Pour un coloris : sélectionnez les pièces, « + Coloris », changez leur matériau, puis « + Choix ». Les options se retrouvent dans les studios et le configurateur web.')}
        </Hint>
      )}
      {options.map((g) => (
        <div key={g.id} className="space-y-2 rounded-md border border-zinc-800 p-2">
          <div className="flex items-center gap-1.5">
            <span className="shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 text-[9px] uppercase tracking-wide text-zinc-400">
              {g.kind === 'parts' ? t('pièces') : t('coloris')}
            </span>
            <input value={g.name} onKeyDown={(e) => e.stopPropagation()} onChange={(e) => rename(g.id, e.target.value)} className={input} />
            <button className="px-1 text-zinc-500 hover:text-red-400" title={t('Supprimer')} onClick={() => set({ options: options.filter((x) => x.id !== g.id) })}>
              ×
            </button>
          </div>
          <div className="flex flex-wrap gap-1">
            {g.choices.map((c) => (
              <span key={c.id} className="group relative">
                <button
                  onClick={() => applyChoice(g.id, c.id)}
                  onDoubleClick={() => {
                    void askText({ title: t('Nom du choix'), value: c.name, ok: t('Renommer') }).then((name) => name && renameChoice(g.id, c.id, name))
                  }}
                  title={t('Clic : appliquer · double-clic : renommer')}
                  className={`flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] transition ${
                    g.current === c.id ? 'border-accent bg-sky-950/40 text-zinc-50' : 'border-zinc-700 text-zinc-300 hover:border-zinc-500'
                  }`}
                >
                  {choiceSwatch(c) && <i className="h-3 w-3 rounded-full ring-1 ring-white/20" style={{ background: choiceSwatch(c) }} />}
                  {c.name}
                </button>
                <button
                  onClick={() => removeChoice(g.id, c.id)}
                  className="absolute -right-1 -top-1 hidden h-3.5 w-3.5 rounded-full bg-zinc-700 text-[9px] leading-none text-zinc-200 group-hover:block"
                  title={t('Supprimer')}
                >
                  ×
                </button>
              </span>
            ))}
            <button
              className={btn}
              disabled={g.kind === 'parts' && !hasSel}
              onClick={() => {
                if (!addChoice(g.id)) notify('info', t('Sélectionnez d’abord les pièces de ce choix.'))
              }}
              title={g.kind === 'parts' ? t('Ajoute la sélection comme nouveau choix') : t('Ajoute le matériau actuel des pièces comme nouveau coloris')}
            >
              {t('+ Choix')}
            </button>
          </div>
        </div>
      ))}
      <div className="grid grid-cols-2 gap-1.5">
        <button
          className={btn}
          disabled={!hasSel}
          onClick={() => addPartsGroup(t('Option {n}', { n: options.length + 1 }))}
          title={t('Pièces interchangeables : longueurs, accessoires, versions…')}
        >
          {t('+ Option de pièces')}
        </button>
        <button
          className={btn}
          disabled={!hasSel}
          onClick={() => addMaterialGroup(t('Coloris {n}', { n: options.length + 1 }))}
          title={t('Plusieurs finitions pour les mêmes pièces')}
        >
          {t('+ Coloris')}
        </button>
      </div>
    </Section>
  )
}

/* ================= studios ================= */

export function StudiosSection() {
  const studios = useStore((s) => s.studios)
  const engine = useStore((s) => s.renderEngine)
  const set = useStore((s) => s.set)
  const [busy, setBusy] = useState(false)
  return (
    <Section
      title={t('Studios')}
      right={
        <button className="text-[11px] text-sky-300 hover:text-sky-200" onClick={() => captureStudio(t('Studio {n}', { n: studios.length + 1 }))}>
          {t('+ Enregistrer le studio')}
        </button>
      }
    >
      {studios.length === 0 ? (
        <Hint>{t('Un studio mémorise tout un plan : caméra, éclairage, fond, style d’image et configuration (options). Passez de l’un à l’autre en un clic et rendez-les tous d’un coup.')}</Hint>
      ) : (
        <>
          <ul className="space-y-1">
            {studios.map((s) => (
              <li key={s.id} className="group flex items-center gap-1.5">
                <button onClick={() => void applyStudio(s.id)} className="shrink-0 rounded bg-zinc-800 px-2 py-1 text-[11px] text-zinc-200 hover:bg-zinc-700" title={t('Appliquer')}>
                  ▶
                </button>
                <input
                  value={s.name}
                  onKeyDown={(e) => e.stopPropagation()}
                  onChange={(e) => set({ studios: studios.map((x) => (x.id === s.id ? { ...x, name: e.target.value } : x)) })}
                  className={input}
                />
                <button
                  onClick={() => set({ studios: studios.filter((x) => x.id !== s.id) })}
                  className="px-1 text-xs text-zinc-600 opacity-0 transition group-hover:opacity-100 hover:text-red-400"
                  title={t('Supprimer')}
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
          <button
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                await renderAllStudios()
              } finally {
                setBusy(false)
              }
            }}
            className="w-full rounded-md border border-zinc-700 py-1.5 text-xs text-zinc-200 transition hover:bg-zinc-800 disabled:opacity-50"
          >
            {t('Rendre les {n} studios (.zip, moteur {e})', { n: studios.length, e: engine === 'final' ? t('qualité finale') : t('rapide') })}
          </button>
        </>
      )}
    </Section>
  )
}

/* ================= 360° turntable ================= */

export function TurntableSection() {
  const model = useStore((s) => s.model)
  const [frames, setFrames] = useState(36)
  const [size, setSize] = useState(1200)
  return (
    <Section title={t('Tour 360° interactif')}>
      <Hint>{t('Une page .html autonome : le visiteur fait tourner le produit à la souris ou au doigt, avec exactement le rendu de l’application. Le code d’intégration (iframe) est copié pour votre site.')}</Hint>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <div className="mb-1.5 text-xs text-zinc-400">{t('Images')}</div>
          <Segmented value={frames} options={[24, 36, 72].map((f) => ({ value: f, label: String(f) }))} onChange={setFrames} />
        </div>
        <div>
          <div className="mb-1.5 text-xs text-zinc-400">{t('Taille')}</div>
          <Segmented value={size} options={[800, 1200, 1600].map((v) => ({ value: v, label: String(v) }))} onChange={setSize} />
        </div>
      </div>
      <button
        disabled={!model}
        onClick={() => void import('../lib/turntable').then((m) => m.exportTurntable({ frames, size, quality: 0.86 }))}
        className="w-full rounded-md border border-zinc-700 py-2 text-sm text-zinc-200 transition hover:bg-zinc-800 disabled:opacity-40"
      >
        {t('Exporter le tour 360° (.html)')}
      </button>
    </Section>
  )
}
