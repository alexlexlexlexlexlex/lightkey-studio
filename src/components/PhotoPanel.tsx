import { useRef, useState, type ReactNode } from 'react'
import { useStore } from '../store'
import { applyExifFocal, importPhoto, matchCamera, rematch } from '../lib/photo'
import { assetThumb, getAsset } from '../lib/assets'
import { ColorField, Section, Slider, Toggle } from './ui'
import { t } from '../i18n'

const Hint = ({ children }: { children: ReactNode }) => <p className="text-[11px] leading-relaxed text-zinc-500">{children}</p>
const btn = 'rounded-md border border-zinc-700 px-2 py-1 text-[11px] text-zinc-300 transition hover:border-zinc-500 hover:text-zinc-50 disabled:opacity-40'
const on = 'border-amber-400 text-amber-300'
const Step = ({ n, title, children }: { n: number; title: string; children: ReactNode }) => (
  <div className="space-y-2.5 border-t border-zinc-800 pt-3">
    <div className="text-[11px] font-semibold text-zinc-300">
      <span className="mr-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-zinc-700 text-[10px]">{n}</span>
      {title}
    </div>
    {children}
  </div>
)

/** Product-in-photo integration, step by step. */
export function PhotoSection() {
  const backplate = useStore((s) => s.backplate)
  const pm = useStore((s) => s.photoMatch)
  const mode = useStore((s) => s.interaction)
  const lights = useStore((s) => s.lights)
  const envIntensity = useStore((s) => s.envIntensity)
  const model = useStore((s) => s.model)
  useStore((s) => s.assetVersion)
  const set = useStore((s) => s.set)
  const notify = useStore((s) => s.notify)
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const photo = backplate.asset ? getAsset(backplate.asset) : undefined
  const active = backplate.on && !!photo
  const sun = lights.find((l) => l.id === 'photo-sun')
  const patch = (p: Partial<typeof pm>) => set({ photoMatch: { ...useStore.getState().photoMatch, ...p } })
  const tool = (m: 'vanish' | 'shadowdir' | 'pickcolor') => set({ interaction: mode === m ? 'select' : m })

  return (
    <Section title={t('Intégration dans une photo')}>
      {!active ? (
        <>
          <Hint>{t('Placez le produit dans une vraie photo (pièce, extérieur, mise en situation) : perspective retrouvée, lumière accordée, ombres posées sur le sol de la photo, puis export Photoshop en calques.')}</Hint>
          <button className={`${btn} w-full py-2`} disabled={!model} onClick={() => input.current?.click()}>
            {t('+ Importer une photo')}
          </button>
        </>
      ) : (
        <>
          <div className="flex items-center gap-2">
            <div className="h-10 w-14 shrink-0 rounded bg-zinc-800 bg-cover bg-center ring-1 ring-white/10" style={{ backgroundImage: photo && assetThumb(photo) ? `url(${assetThumb(photo)})` : undefined }} />
            <div className="min-w-0 flex-1 text-[11px]">
              <div className="truncate text-zinc-200">{photo?.name}</div>
              <div className="text-zinc-500">{pm.exifFocal ? t('Focale (EXIF) : {f} mm', { f: Math.round(pm.exifFocal) }) : t('Pas de focale dans les métadonnées')}</div>
            </div>
            <button className={btn} onClick={() => input.current?.click()}>
              {t('Changer')}
            </button>
            <button
              className="px-1 text-zinc-500 hover:text-red-400"
              title={t('Quitter l’intégration')}
              onClick={() => set({ backplate: { ...backplate, on: false }, aspect: 'view', interaction: 'select' })}
            >
              ×
            </button>
          </div>

          <Step n={1} title={t('Perspective')}>
            <Hint>{t('Alignez les 2 lignes rouges sur deux arêtes parallèles du sol (bord de table, joints de carrelage…) et les 2 bleues sur la direction perpendiculaire. Le point vert marque le pied du produit.')}</Hint>
            <div className="flex flex-wrap gap-1.5">
              <button className={`${btn} ${mode === 'vanish' ? on : ''}`} onClick={() => tool('vanish')}>
                {mode === 'vanish' ? t('Masquer les lignes') : t('Lignes de fuite')}
              </button>
              <button
                className={`${btn} border-sky-600 text-sky-200`}
                onClick={() => {
                  const err = matchCamera()
                  if (err) notify('error', err)
                }}
              >
                {t('Caler la caméra')}
              </button>
              {pm.exifFocal && (
                <button className={btn} onClick={applyExifFocal} title={t('Sans lignes de fuite : garde la vue actuelle et applique la focale de la photo')}>
                  {t('Focale de la photo')}
                </button>
              )}
            </div>
          </Step>

          <Step n={2} title={t('Placement')}>
            <Slider
              label={t('Taille dans l’image')}
              value={pm.distance > 0 ? -Math.log(pm.distance) : 0}
              min={-Math.log(60)}
              max={-Math.log(0.3)}
              step={0.01}
              format={() => (pm.distance > 0 ? '' : t('calez d’abord'))}
              onChange={(v) => {
                if (pm.distance <= 0) return
                patch({ distance: Math.exp(-v) })
                rematch()
              }}
            />
            <Slider label={t('Rotation du produit')} value={pm.rotation} min={-180} max={180} step={1} format={(v) => `${Math.round(v)}°`} onChange={(rotation) => patch({ rotation })} />
            <Hint>{t('Déplacez le point vert (lignes de fuite) pour changer l’endroit où le produit est posé, puis « Caler la caméra ».')}</Hint>
          </Step>

          <Step n={3} title={t('Lumière')}>
            <div className="flex flex-wrap gap-1.5">
              <button className={`${btn} ${mode === 'shadowdir' ? on : ''}`} onClick={() => tool('shadowdir')}>
                {t('Tracer une ombre de la photo')}
              </button>
              <button className={`${btn} ${mode === 'pickcolor' ? on : ''}`} disabled={!sun} onClick={() => tool('pickcolor')}>
                {t('Prendre la couleur')}
              </button>
            </div>
            {sun && (
              <>
                <Slider
                  label={t('Hauteur du soleil')}
                  value={sun.elevation}
                  min={5}
                  max={85}
                  step={1}
                  format={(v) => `${Math.round(v)}°`}
                  onChange={(elevation) => set({ lights: useStore.getState().lights.map((l) => (l.id === 'photo-sun' ? { ...l, elevation } : l)) })}
                />
                <Slider
                  label={t('Force du soleil')}
                  value={sun.intensity}
                  min={0}
                  max={5}
                  onChange={(intensity) => set({ lights: useStore.getState().lights.map((l) => (l.id === 'photo-sun' ? { ...l, intensity } : l)) })}
                />
              </>
            )}
            <Toggle label={t('La photo éclaire le produit (reflets)')} checked={pm.envFromPhoto} onChange={(envFromPhoto) => patch({ envFromPhoto })} />
            <Slider label={t('Lumière ambiante')} value={envIntensity} min={0} max={3} onChange={(v) => set({ envIntensity: v })} />
          </Step>

          <Step n={4} title={t('Ombres sur la photo')}>
            <Slider label={t('Opacité')} value={pm.shadowOpacity} min={0} max={1} onChange={(shadowOpacity) => patch({ shadowOpacity })} />
            <Slider label={t('Douceur')} value={pm.shadowSoftness} min={0} max={1} onChange={(shadowSoftness) => patch({ shadowSoftness })} />
            <ColorField label={t('Teinte des ombres')} value={pm.shadowColor} onChange={(shadowColor) => patch({ shadowColor })} />
            <Hint>{t('Une ombre n’est jamais noire : prenez une teinte proche des ombres de la photo.')}</Hint>
          </Step>

          <Step n={5} title={t('Vers Photoshop')}>
            <button
              disabled={busy}
              className="w-full rounded-md bg-accent-strong py-2 text-sm font-medium text-white shadow transition hover:bg-sky-400 disabled:opacity-50"
              onClick={async () => {
                setBusy(true)
                try {
                  const { exportPSD } = await import('../lib/psd')
                  await exportPSD()
                } finally {
                  setBusy(false)
                }
              }}
            >
              {t('Exporter pour Photoshop (.psd)')}
            </button>
            <Hint>{t('Calques séparés : photo, ombres (produit), reflet, produit détouré et son masque — à retoucher, dupliquer ou flouter dans Photoshop, Affinity Photo ou Photopea.')}</Hint>
          </Step>
        </>
      )}
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          try {
            await importPhoto(f)
            set({ interaction: 'vanish' })
          } catch {
            notify('error', t('Image illisible : {name}', { name: f.name }))
          }
        }}
      />
    </Section>
  )
}
