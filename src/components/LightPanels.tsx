import * as THREE from 'three'
import { useRef, useState, type ReactNode } from 'react'
import { DEFAULT_STYLE, ENVIRONMENTS, useStore, viewportApi, type EnvLight, type ImageStyle, type LightShape, type SceneLight } from '../store'
import { newEnvLight, newSceneLight } from '../lib/lighting'
import { setLensShift, STYLE_PRESETS } from '../lib/post'
import { addImageFile, assetThumb, getAsset } from '../lib/assets'
import { realScale } from '../lib/overlay'
import { ColorField, Section, Segmented, Slider, Toggle } from './ui'
import { fmtNumber, t } from '../i18n'

const Hint = ({ children }: { children: ReactNode }) => <p className="text-[11px] leading-relaxed text-zinc-500">{children}</p>
const btn = 'rounded-md border border-zinc-700 px-2 py-1 text-[11px] text-zinc-300 transition hover:border-zinc-500 hover:text-zinc-50'
const deg = (v: number) => `${Math.round(v)}°`

/** Row of a light list: on/off, name, expand, pick a highlight, delete. */
function LightRow({
  name,
  on,
  open,
  picking,
  onToggle,
  onOpen,
  onRename,
  onPick,
  onDelete,
  swatch,
}: {
  name: string
  on: boolean
  open: boolean
  picking: boolean
  onToggle: () => void
  onOpen: () => void
  onRename: (v: string) => void
  onPick: () => void
  onDelete: () => void
  swatch: string
}) {
  return (
    <div className="flex items-center gap-1.5">
      <button
        onClick={onToggle}
        title={on ? t('Éteindre') : t('Allumer')}
        className={`h-4 w-4 shrink-0 rounded-full ring-1 ring-white/20 transition ${on ? '' : 'opacity-25'}`}
        style={{ background: swatch }}
      />
      <input
        value={name}
        onKeyDown={(e) => e.stopPropagation()}
        onChange={(e) => onRename(e.target.value)}
        className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 py-0.5 text-xs text-zinc-200 hover:border-zinc-700 focus:border-zinc-600 focus:outline-none"
      />
      <button className={picking ? `${btn} border-amber-400 text-amber-300` : btn} onClick={onPick} title={t('Cliquez ensuite sur la pièce là où le reflet doit apparaître')}>
        {picking ? t('Annuler') : t('Reflet…')}
      </button>
      <button className="px-1 text-xs text-zinc-400 hover:text-zinc-100" onClick={onOpen} title={t('Réglages')}>
        {open ? '▾' : '▸'}
      </button>
      <button className="px-1 text-zinc-500 hover:text-red-400" onClick={onDelete} title={t('Supprimer')}>
        ×
      </button>
    </div>
  )
}

/* ================= Light tab ================= */

export function LightingPanel() {
  const s = useStore()
  const envName = s.envId === 'custom' ? `HDRI · ${s.customHdrName}` : t(ENVIRONMENTS.find((e) => e.id === s.envId)?.name ?? '')
  return (
    <>
      <Section title={t('Environnement')}>
        <div className="grid grid-cols-3 gap-1.5">
          {ENVIRONMENTS.map((env) => (
            <button
              key={env.id}
              onClick={() => s.set({ envId: env.id })}
              title={t(env.hint)}
              className={`overflow-hidden rounded-md border text-left transition ${s.envId === env.id ? 'border-accent' : 'border-zinc-800 hover:border-zinc-600'}`}
            >
              <div className="h-9" style={{ background: env.preview }} />
              <div className="truncate bg-zinc-800/60 px-1.5 py-1 text-[10px] text-zinc-300">{t(env.name)}</div>
            </button>
          ))}
        </div>
        <div className="text-[11px] text-zinc-500">{t('Actif : {name}', { name: envName })}</div>
        <Slider label={t('Intensité')} value={s.envIntensity} min={0} max={3} onChange={(v) => s.set({ envIntensity: v })} />
        <Slider label={t('Rotation')} value={s.envRotation} min={0} max={360} step={1} format={deg} onChange={(v) => s.set({ envRotation: v })} />
      </Section>
      <EnvLightsSection />
      <SceneLightsSection />
      <BackgroundSection />
      <GroundSection />
    </>
  )
}

/* ---------------- environment light sources ("HDRI editor") ---------------- */

function EnvLightsSection() {
  const list = useStore((s) => s.envLights)
  const highlightFor = useStore((s) => s.highlightFor)
  const set = useStore((s) => s.set)
  const [open, setOpen] = useState<string | null>(null)
  const patch = (id: string, p: Partial<EnvLight>) => set({ envLights: useStore.getState().envLights.map((l) => (l.id === id ? { ...l, ...p } : l)) })
  const pick = (id: string) =>
    highlightFor?.id === id ? set({ highlightFor: null, interaction: 'select' }) : set({ highlightFor: { kind: 'env', id }, interaction: 'highlight' })
  return (
    <Section
      title={t('Sources de l’environnement')}
      right={
        <button
          className="text-[11px] text-sky-300 hover:text-sky-200"
          onClick={() => {
            const l = newEnvLight(list.length + 1)
            set({ envLights: [...list, l] })
            setOpen(l.id)
          }}
        >
          {t('+ Source')}
        </button>
      }
    >
      {list.length === 0 && <Hint>{t('Ajoutez des boîtes à lumière, bandeaux ou anneaux dans l’environnement : ils éclairent et se reflètent sur le produit, comme en studio. « Reflet… » place la source pour que son reflet tombe à l’endroit cliqué.')}</Hint>}
      {list.map((l) => (
        <div key={l.id} className="space-y-3">
          <LightRow
            name={l.name}
            on={l.on}
            open={open === l.id}
            picking={highlightFor?.id === l.id}
            swatch={l.color}
            onToggle={() => patch(l.id, { on: !l.on })}
            onOpen={() => setOpen(open === l.id ? null : l.id)}
            onRename={(name) => patch(l.id, { name })}
            onPick={() => pick(l.id)}
            onDelete={() => set({ envLights: list.filter((x) => x.id !== l.id) })}
          />
          {open === l.id && (
            <div className="space-y-3 border-l border-zinc-800 pl-3">
              <Segmented<LightShape>
                value={l.shape}
                options={[
                  { value: 'rect', label: t('Rectangle') },
                  { value: 'circle', label: t('Disque') },
                  { value: 'ring', label: t('Anneau') },
                ]}
                onChange={(shape) => patch(l.id, { shape })}
              />
              <ColorField label={t('Couleur')} value={l.color} onChange={(color) => patch(l.id, { color })} />
              <Slider label={t('Intensité')} value={l.intensity} min={0} max={20} step={0.1} format={(v) => v.toFixed(1)} onChange={(intensity) => patch(l.id, { intensity })} />
              <div className="grid grid-cols-2 gap-3">
                <Slider label={t('Largeur')} value={l.width} min={0.1} max={16} step={0.1} format={(v) => v.toFixed(1)} onChange={(width) => patch(l.id, { width })} />
                <Slider label={t('Hauteur')} value={l.height} min={0.1} max={16} step={0.1} format={(v) => v.toFixed(1)} onChange={(height) => patch(l.id, { height })} />
              </div>
              <Slider label={t('Direction (azimut)')} value={l.azimuth} min={-180} max={180} step={1} format={deg} onChange={(azimuth) => patch(l.id, { azimuth })} />
              <Slider label={t('Hauteur (élévation)')} value={l.elevation} min={-60} max={90} step={1} format={deg} onChange={(elevation) => patch(l.id, { elevation })} />
            </div>
          )}
        </div>
      ))}
    </Section>
  )
}

/* ---------------- physical lights ---------------- */

const TYPE_LABEL: Record<SceneLight['type'], string> = { spot: 'Spot', point: 'Ponctuelle', area: 'Surface' }

function SceneLightsSection() {
  const list = useStore((s) => s.lights)
  const highlightFor = useStore((s) => s.highlightFor)
  const set = useStore((s) => s.set)
  const [open, setOpen] = useState<string | null>(null)
  const patch = (id: string, p: Partial<SceneLight>) => set({ lights: useStore.getState().lights.map((l) => (l.id === id ? { ...l, ...p } : l)) })
  const add = (type: SceneLight['type']) => {
    const l = newSceneLight(type, list.length + 1)
    l.name = `${t(TYPE_LABEL[type])} ${list.length + 1}`
    set({ lights: [...list, l] })
    setOpen(l.id)
  }
  const pick = (id: string) =>
    highlightFor?.id === id ? set({ highlightFor: null, interaction: 'select' }) : set({ highlightFor: { kind: 'light', id }, interaction: 'highlight' })
  return (
    <Section title={t('Lumières')}>
      <div className="grid grid-cols-3 gap-1.5">
        {(['spot', 'point', 'area'] as const).map((type) => (
          <button key={type} className={btn} onClick={() => add(type)}>
            + {t(TYPE_LABEL[type])}
          </button>
        ))}
      </div>
      {list.length === 0 && <Hint>{t('Des lumières placées autour du produit, en plus de l’environnement : un spot pour une ombre nette, une surface pour un reflet doux et allongé.')}</Hint>}
      {list.map((l) => (
        <div key={l.id} className="space-y-3">
          <LightRow
            name={l.name}
            on={l.on}
            open={open === l.id}
            picking={highlightFor?.id === l.id}
            swatch={l.color}
            onToggle={() => patch(l.id, { on: !l.on })}
            onOpen={() => setOpen(open === l.id ? null : l.id)}
            onRename={(name) => patch(l.id, { name })}
            onPick={() => pick(l.id)}
            onDelete={() => set({ lights: list.filter((x) => x.id !== l.id) })}
          />
          {open === l.id && (
            <div className="space-y-3 border-l border-zinc-800 pl-3">
              <ColorField label={t('Couleur')} value={l.color} onChange={(color) => patch(l.id, { color })} />
              <Slider label={t('Intensité')} value={l.intensity} min={0} max={5} onChange={(intensity) => patch(l.id, { intensity })} />
              <Slider label={t('Direction (azimut)')} value={l.azimuth} min={-180} max={180} step={1} format={deg} onChange={(azimuth) => patch(l.id, { azimuth })} />
              <Slider label={t('Hauteur (élévation)')} value={l.elevation} min={-30} max={90} step={1} format={deg} onChange={(elevation) => patch(l.id, { elevation })} />
              <Slider label={t('Distance')} value={l.distance} min={0.6} max={10} step={0.1} format={(v) => `× ${v.toFixed(1)}`} onChange={(distance) => patch(l.id, { distance })} />
              {l.type === 'spot' && (
                <>
                  <Slider label={t('Ouverture du faisceau')} value={l.angle} min={2} max={80} step={1} format={deg} onChange={(angle) => patch(l.id, { angle })} />
                  <Slider label={t('Bord doux')} value={l.softness} min={0} max={1} onChange={(softness) => patch(l.id, { softness })} />
                </>
              )}
              {l.type === 'area' && <Slider label={t('Taille')} value={l.size} min={0.1} max={6} step={0.05} format={(v) => `× ${v.toFixed(1)}`} onChange={(size) => patch(l.id, { size })} />}
              {l.type !== 'area' && <Toggle label={t('Ombre portée')} checked={l.shadow} onChange={(shadow) => patch(l.id, { shadow })} />}
            </div>
          )}
        </div>
      ))}
    </Section>
  )
}

/* ---------------- background ---------------- */

function BackgroundSection() {
  const s = useStore()
  useStore((x) => x.assetVersion)
  const input = useRef<HTMLInputElement>(null)
  const mode = s.showEnvBackground ? 'env' : s.backplate.on && s.backplate.asset ? 'photo' : 'color'
  const photo = s.backplate.asset ? getAsset(s.backplate.asset) : undefined
  return (
    <Section title={t('Arrière-plan')}>
      <Segmented
        value={mode}
        options={[
          { value: 'env', label: t('Environnement') },
          { value: 'color', label: t('Couleur unie') },
          { value: 'photo', label: t('Photo') },
        ]}
        onChange={(v) => {
          if (v === 'env') s.set({ showEnvBackground: true })
          else if (v === 'color') s.set({ showEnvBackground: false, backplate: { ...s.backplate, on: false } })
          else if (s.backplate.asset) s.set({ showEnvBackground: false, backplate: { ...s.backplate, on: true } })
          else input.current?.click()
        }}
      />
      {mode === 'env' && <Slider label={t('Flou')} value={s.bgBlur} min={0} max={1} onChange={(v) => s.set({ bgBlur: v })} />}
      {mode === 'color' && <ColorField label={t('Couleur')} value={s.bgColor} onChange={(v) => s.set({ bgColor: v })} />}
      {mode === 'photo' && (
        <>
          <div className="flex items-center gap-2">
            <div
              className="h-10 w-16 shrink-0 rounded bg-zinc-800 bg-cover bg-center ring-1 ring-white/10"
              style={{ backgroundImage: photo && assetThumb(photo) ? `url(${assetThumb(photo)})` : undefined }}
            />
            <span className="min-w-0 flex-1 truncate text-[11px] text-zinc-400">{photo?.name}</span>
            <button className={btn} onClick={() => input.current?.click()}>
              {t('Changer')}
            </button>
          </div>
          <Hint>{t('Pour caler le produit dans la photo : réglez la focale, le décentrement et la hauteur de caméra (onglet Caméra), puis activez le reflet ou l’ombre au sol. Les exports transparents ignorent la photo.')}</Hint>
        </>
      )}
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          try {
            const a = await addImageFile(f)
            useStore.getState().set({ showEnvBackground: false, backplate: { asset: a.id, on: true } })
          } catch {
            s.notify('error', t('Image illisible : {name}', { name: f.name }))
          }
        }}
      />
    </Section>
  )
}

function GroundSection() {
  const s = useStore()
  const g = s.groundReflect
  return (
    <Section title={t('Sol')}>
      <Toggle label={t('Ombre au sol')} checked={s.groundShadow} onChange={(v) => s.set({ groundShadow: v })} />
      <Toggle label={t('Reflet au sol')} checked={g.on} onChange={(on) => s.set({ groundReflect: { ...g, on } })} />
      {g.on && (
        <>
          <Slider label={t('Force du reflet')} value={g.strength} min={0} max={1} onChange={(strength) => s.set({ groundReflect: { ...g, strength } })} />
          <Slider label={t('Flou du reflet')} value={g.blur} min={0} max={1} onChange={(blur) => s.set({ groundReflect: { ...g, blur } })} />
        </>
      )}
      <Hint>{t('Ombres et reflet restent visibles sur fond transparent : l’image se compose directement sur une autre.')}</Hint>
    </Section>
  )
}

/* ================= Camera tab additions ================= */

export function DofSection() {
  const dof = useStore((s) => s.dof)
  const interaction = useStore((s) => s.interaction)
  const set = useStore((s) => s.set)
  const k = 1 / realScale() // mm per world unit
  const fStops = [1.4, 2, 2.8, 4, 5.6, 8, 11, 16, 22]
  return (
    <Section title={t('Profondeur de champ')}>
      <Toggle label={t('Flou de profondeur')} checked={dof.enabled} onChange={(enabled) => set({ dof: { ...dof, enabled } })} />
      {dof.enabled && (
        <>
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-zinc-400">
              {t('Mise au point')} <span className="tabular-nums text-zinc-200">{fmtNumber(Math.round(dof.focus * k))} mm</span>
            </span>
            <button
              className={interaction === 'focus' ? `${btn} border-amber-400 text-amber-300` : btn}
              onClick={() => set({ interaction: interaction === 'focus' ? 'select' : 'focus' })}
            >
              {interaction === 'focus' ? t('Annuler') : t('Choisir le point net…')}
            </button>
          </div>
          <Slider
            label={t('Ouverture')}
            value={fStops.indexOf(dof.fStop) >= 0 ? fStops.indexOf(dof.fStop) : 3}
            min={0}
            max={fStops.length - 1}
            step={1}
            format={(i) => `f/${fStops[Math.round(i)]}`}
            onChange={(i) => set({ dof: { ...dof, fStop: fStops[Math.round(i)] } })}
          />
          <Hint>{t('Petit nombre = flou marqué (détail mis en valeur). Le point net suit la caméra : rechoisissez-le après avoir changé de vue.')}</Hint>
        </>
      )}
    </Section>
  )
}

export function ShiftSection() {
  const shift = useStore((s) => s.lensShift)
  const set = useStore((s) => s.set)
  const straighten = () => {
    const ctx = viewportApi.ctx
    if (!ctx?.controls) return
    const { camera, controls } = ctx
    const v = controls.target.clone().sub(camera.position)
    const horiz = Math.hypot(v.x, v.z)
    if (horiz < 1e-6) return
    const pitch = Math.atan2(v.y, horiz)
    // level the camera, then shift the lens so the subject stays where it was
    const y = Math.tan(pitch) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2))
    if (Math.abs(y) > 0.6) {
      useStore.getState().notify('info', t('Vue trop plongeante pour être redressée : abaissez la caméra (moins de {n}° d’inclinaison) ou allongez la focale.', { n: Math.round(THREE.MathUtils.radToDeg(Math.atan(1.2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)))) }))
      return
    }
    controls.target.y = camera.position.y
    controls.update()
    set({ lensShift: { x: shift.x, y } })
  }
  return (
    <Section
      title={t('Décentrement')}
      right={
        (shift.x !== 0 || shift.y !== 0) && (
          <button className="text-[11px] text-zinc-400 hover:text-zinc-50" onClick={() => set({ lensShift: { x: 0, y: 0 } })}>
            {t('Réinitialiser')}
          </button>
        )
      }
    >
      <Slider label={t('Vertical')} value={shift.y} min={-0.8} max={0.8} step={0.005} format={(v) => `${Math.round(v * 100)} %`} onChange={(y) => set({ lensShift: { ...shift, y } })} />
      <Slider label={t('Horizontal')} value={shift.x} min={-0.8} max={0.8} step={0.005} format={(v) => `${Math.round(v * 100)} %`} onChange={(x) => set({ lensShift: { ...shift, x } })} />
      <button className={`${btn} w-full`} onClick={straighten} title={t('Met la caméra à l’horizontale et compense par un décentrement : les verticales du produit restent parallèles')}>
        {t('Redresser les verticales')}
      </button>
    </Section>
  )
}

export function ImageStyleSection() {
  const style = useStore((s) => s.imageStyle)
  const presets = useStore((s) => s.stylePresets)
  const set = useStore((s) => s.set)
  const [naming, setNaming] = useState<string | null>(null)
  const patch = (p: Partial<ImageStyle>) => set({ imageStyle: { ...useStore.getState().imageStyle, ...p } })
  const same = (a: ImageStyle) => (Object.keys(DEFAULT_STYLE) as (keyof ImageStyle)[]).every((k) => Math.abs(a[k] - style[k]) < 1e-6)
  const chip = (active: boolean) =>
    `rounded-full border px-2 py-0.5 text-[11px] transition ${active ? 'border-accent text-zinc-50' : 'border-zinc-700 text-zinc-400 hover:border-zinc-500 hover:text-zinc-200'}`
  const pct = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}`
  return (
    <Section
      title={t('Style d’image')}
      right={
        !same(DEFAULT_STYLE) && (
          <button className="text-[11px] text-zinc-400 hover:text-zinc-50" onClick={() => set({ imageStyle: DEFAULT_STYLE })}>
            {t('Réinitialiser')}
          </button>
        )
      }
    >
      <div className="flex flex-wrap gap-1.5">
        {STYLE_PRESETS.map((p) => (
          <button key={p.id} className={chip(same(p.style))} onClick={() => set({ imageStyle: p.style })}>
            {t(p.name)}
          </button>
        ))}
        {presets.map((p) => (
          <span key={p.id} className="group relative">
            <button className={chip(same(p.style))} onClick={() => set({ imageStyle: p.style })}>
              {p.name}
            </button>
            <button
              className="absolute -right-1 -top-1 hidden h-3.5 w-3.5 rounded-full bg-zinc-700 text-[9px] leading-none text-zinc-200 group-hover:block"
              onClick={() => set({ stylePresets: presets.filter((x) => x.id !== p.id) })}
              title={t('Supprimer')}
            >
              ×
            </button>
          </span>
        ))}
      </div>
      <Slider label={t('Exposition')} value={style.exposure} min={-2} max={2} step={0.05} format={(v) => `${v > 0 ? '+' : ''}${v.toFixed(2)} EV`} onChange={(exposure) => patch({ exposure })} />
      <Slider label={t('Contraste')} value={style.contrast} min={-0.5} max={0.6} format={pct} onChange={(contrast) => patch({ contrast })} />
      <Slider label={t('Saturation')} value={style.saturation} min={-1} max={1} format={pct} onChange={(saturation) => patch({ saturation })} />
      <Slider label={t('Température')} value={style.temperature} min={-1} max={1} format={pct} onChange={(temperature) => patch({ temperature })} />
      <Slider label={t('Teinte (vert / magenta)')} value={style.tint} min={-1} max={1} format={pct} onChange={(tint) => patch({ tint })} />
      <Slider label={t('Vignettage')} value={style.vignette} min={0} max={1} format={pct} onChange={(vignette) => patch({ vignette })} />
      <Slider label={t('Halo lumineux (bloom)')} value={style.bloom} min={0} max={1} format={pct} onChange={(bloom) => patch({ bloom })} />
      <Slider label={t('Aberration chromatique')} value={style.chromatic} min={0} max={1} format={pct} onChange={(chromatic) => patch({ chromatic })} />
      {naming === null ? (
        <button className={`${btn} w-full`} onClick={() => setNaming('')}>
          {t('+ Enregistrer comme préréglage')}
        </button>
      ) : (
        <div className="flex gap-1.5">
          <input
            autoFocus
            value={naming}
            placeholder={t('Nom du style')}
            onChange={(e) => setNaming(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (e.key === 'Escape') setNaming(null)
              if (e.key === 'Enter') {
                const name = naming.trim() || t('Style {n}', { n: presets.length + 1 })
                set({ stylePresets: [...presets, { id: crypto.randomUUID().slice(0, 8), name, style }] })
                setNaming(null)
              }
            }}
            className="min-w-0 flex-1 rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1 text-xs text-zinc-100 placeholder:text-zinc-600"
          />
        </div>
      )}
      <Hint>{t('Le fond uni ou la photo ne sont pas retouchés : un fond blanc reste blanc. Chaque vue enregistrée mémorise son style.')}</Hint>
    </Section>
  )
}
