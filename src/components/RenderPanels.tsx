import { useState, type ReactNode } from 'react'
import { ENVIRONMENTS, useStore, type FinalSettings, type QueueSettings } from '../store'
import { jobName, queueJobs, runQueue } from '../lib/queue'
import { Section, Segmented, Slider, Toggle } from './ui'
import { fmtNumber, t } from '../i18n'

const Hint = ({ children }: { children: ReactNode }) => <p className="text-[11px] leading-relaxed text-zinc-500">{children}</p>
const btn = 'rounded-md border border-zinc-700 px-2 py-1 text-[11px] text-zinc-300 transition hover:border-zinc-500 hover:text-zinc-50'
const SAMPLES = [16, 32, 64, 128, 256, 512, 1024, 2048, 4096]

/** Engine choice + final-quality settings (shown inside the PNG section). */
export function EngineControls() {
  const engine = useStore((s) => s.renderEngine)
  const f = useStore((s) => s.final)
  const preview = useStore((s) => s.finalPreview)
  const status = useStore((s) => s.finalStatus)
  const sectionOn = useStore((s) => s.section.enabled)
  const set = useStore((s) => s.set)
  const patch = (p: Partial<FinalSettings>) => set({ final: { ...useStore.getState().final, ...p } })
  const si = Math.max(0, SAMPLES.indexOf(f.samples))
  return (
    <>
      <div>
        <div className="mb-1.5 text-xs text-zinc-400">{t('Moteur de rendu')}</div>
        <Segmented
          value={engine}
          options={[
            { value: 'raster', label: t('Rapide') },
            { value: 'final', label: t('Qualité finale') },
          ]}
          onChange={(renderEngine) => set({ renderEngine })}
        />
      </div>
      {engine === 'final' && (
        <div className="space-y-3 rounded-md border border-zinc-800 p-2.5">
          <Slider
            label={t('Échantillons')}
            value={si}
            min={0}
            max={SAMPLES.length - 1}
            step={1}
            format={(i) => fmtNumber(SAMPLES[Math.round(i)])}
            onChange={(i) => patch({ samples: SAMPLES[Math.round(i)] })}
          />
          <Slider label={t('Rebonds de lumière')} value={f.bounces} min={1} max={16} step={1} format={(v) => String(v)} onChange={(bounces) => patch({ bounces })} />
          <Slider label={t('Traversées du verre')} value={f.transmissive} min={0} max={20} step={1} format={(v) => String(v)} onChange={(transmissive) => patch({ transmissive })} />
          <Slider
            label={t('Caustiques ↔ lissage')}
            value={f.glossyFilter}
            min={0}
            max={1}
            format={(v) => (v < 0.05 ? t('exactes') : `${Math.round(v * 100)} %`)}
            onChange={(glossyFilter) => patch({ glossyFilter })}
          />
          <Slider label={t('Débruitage')} value={f.denoise} min={0} max={1} format={(v) => (v === 0 ? t('aucun') : `${Math.round(v * 100)} %`)} onChange={(denoise) => patch({ denoise })} />
          <Slider
            label={t('Temps maximum')}
            value={f.timeLimit}
            min={0}
            max={600}
            step={10}
            format={(v) => (v === 0 ? t('illimité') : v < 60 ? `${v} s` : `${Math.floor(v / 60)} min ${v % 60 ? `${v % 60} s` : ''}`)}
            onChange={(timeLimit) => patch({ timeLimit })}
          />
          <div>
            <div className="mb-1.5 text-xs text-zinc-400">{t('Fond studio (ombres et reflets)')}</div>
            <Segmented
              value={f.floor}
              options={[
                { value: 'auto', label: t('Auto') },
                { value: 'sweep', label: t('Cyclo') },
                { value: 'none', label: t('Aucun') },
              ]}
              onChange={(floor) => patch({ floor })}
            />
          </div>
          <Toggle label={t('Aperçu qualité finale dans la vue')} checked={preview} onChange={(finalPreview) => set({ finalPreview })} />
          {preview && status && (
            <div className="text-[11px] tabular-nums text-zinc-400">
              {t('Aperçu : {n} / {m} échantillons', { n: status.samples, m: status.target })}
            </div>
          )}
          <Hint>
            {t('Tracé de chemins : verre, reflets, ombres douces et lumière indirecte exacts. Plus d’échantillons = moins de bruit. Le fond « Cyclo » reçoit ombres et reflets sur fond uni.')}
            {sectionOn && ` ${t('La coupe n’est pas prise en charge : le produit est rendu entier.')}`}
          </Hint>
        </div>
      )}
    </>
  )
}

/** Render only a region of the frame. */
export function RegionControls() {
  const region = useStore((s) => s.region)
  const interaction = useStore((s) => s.interaction)
  const set = useStore((s) => s.set)
  const picking = interaction === 'region'
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs text-zinc-400">
        {t('Zone de rendu')}{' '}
        <span className="text-zinc-300">{region ? `${Math.round(region.w * 100)} × ${Math.round(region.h * 100)} %` : t('image entière')}</span>
      </span>
      <span className="flex gap-1">
        <button
          className={picking ? `${btn} border-amber-400 text-amber-300` : btn}
          onClick={() => set({ interaction: picking ? 'select' : 'region' })}
          title={t('Tracez un rectangle dans la vue pour ne rendre que ce détail (même définition)')}
        >
          {picking ? t('Annuler') : t('Tracer…')}
        </button>
        {region && (
          <button className={btn} onClick={() => set({ region: null })}>
            ×
          </button>
        )}
      </span>
    </div>
  )
}

/* ---------------- passes ---------------- */

export function PassesSection() {
  const model = useStore((s) => s.model)
  return (
    <Section title={t('Passes de compositing')}>
      <Hint>{t('Un .zip de PNG au cadrage et à la taille de l’export : beauté, alpha, ombres seules, profondeur, normales, occlusion ambiante, masques par pièce et par matériau (avec la liste des couleurs).')}</Hint>
      <button
        disabled={!model}
        onClick={() => void import('../lib/passes').then((m) => m.exportPasses())}
        className="w-full rounded-md border border-zinc-700 py-2 text-sm text-zinc-200 transition hover:bg-zinc-800 disabled:opacity-40"
      >
        {t('Exporter les passes (.zip)')}
      </button>
    </Section>
  )
}

/* ---------------- render queue ---------------- */

function Checks({ title, items, value, onChange }: { title: string; items: { id: string; label: string }[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div>
      <div className="mb-1 text-xs text-zinc-400">{title}</div>
      <div className="flex flex-wrap gap-1">
        {items.map((it) => {
          const on = value.includes(it.id)
          return (
            <button
              key={it.id}
              onClick={() => onChange(on ? value.filter((x) => x !== it.id) : [...value, it.id])}
              className={`rounded-full border px-2 py-0.5 text-[11px] transition ${on ? 'border-accent bg-sky-950/40 text-zinc-50' : 'border-zinc-700 text-zinc-400 hover:border-zinc-500'}`}
            >
              {it.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function QueueSection() {
  const q = useStore((s) => s.queue)
  const views = useStore((s) => s.views)
  const variants = useStore((s) => s.variants)
  const customName = useStore((s) => s.customHdrName)
  const set = useStore((s) => s.set)
  const [open, setOpen] = useState(false)
  const patch = (p: Partial<QueueSettings>) => set({ queue: { ...useStore.getState().queue, ...p } })
  const valid = {
    views: q.views.filter((id) => id === 'current' || views.some((v) => v.id === id)),
    variants: q.variants.filter((id) => id === 'current' || variants.some((v) => v.id === id)),
  }
  const jobs = queueJobs(q)
  return (
    <Section
      title={t('File de rendu')}
      right={
        <button className="text-[11px] text-zinc-400 hover:text-zinc-50" onClick={() => setOpen(!open)}>
          {open ? t('Masquer') : t('Configurer')}
        </button>
      }
    >
      <Hint>{t('Rend d’un coup toutes les combinaisons vues × variantes × environnements choisies, nommées automatiquement, dans un .zip.')}</Hint>
      {open && (
        <>
          <Checks
            title={t('Vues')}
            items={[{ id: 'current', label: t('Vue actuelle') }, ...views.map((v) => ({ id: v.id, label: v.name }))]}
            value={valid.views}
            onChange={(v) => patch({ views: v })}
          />
          <Checks
            title={t('Variantes')}
            items={[{ id: 'current', label: t('État actuel') }, ...variants.map((v) => ({ id: v.id, label: v.name }))]}
            value={valid.variants}
            onChange={(v) => patch({ variants: v })}
          />
          <Checks
            title={t('Environnements')}
            items={[
              { id: 'current', label: t('Actuel') },
              ...ENVIRONMENTS.map((e) => ({ id: e.id, label: t(e.name) })),
              ...(customName ? [{ id: 'custom', label: 'HDRI' }] : []),
            ]}
            value={q.envs}
            onChange={(v) => patch({ envs: v })}
          />
          <Segmented
            value={q.engine}
            options={[
              { value: 'raster', label: t('Rapide') },
              { value: 'final', label: t('Qualité finale') },
            ]}
            onChange={(engine) => patch({ engine })}
          />
          <label className="block text-xs text-zinc-400">
            {t('Nom des fichiers')}
            <input
              value={q.template}
              onKeyDown={(e) => e.stopPropagation()}
              onChange={(e) => patch({ template: e.target.value })}
              className="mt-1 w-full rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1 font-mono text-[11px] text-zinc-100"
            />
          </label>
          <Hint>
            {t('Balises : {model} {view} {variant} {env} {engine} {n}. Exemple :')} <span className="font-mono text-zinc-400">{jobs[0] ? `${jobName(jobs[0], 1, { ...q, ...valid })}.png` : '—'}</span>
          </Hint>
        </>
      )}
      <button
        disabled={!jobs.length}
        onClick={() => void runQueue()}
        className="w-full rounded-md bg-accent-strong py-2 text-sm font-medium text-white shadow transition hover:bg-sky-400 disabled:opacity-40"
      >
        {t('Lancer la file ({n} image(s))', { n: jobs.length })}
      </button>
    </Section>
  )
}
