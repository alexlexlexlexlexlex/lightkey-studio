import * as THREE from 'three'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useStore, type Label } from '../store'
import { PRESET_BY_ID, RAL, type PresetId } from '../lib/materials'
import { resetPart } from '../lib/actions'
import { realMaterials } from '../lib/display'
import { nodeLabel, selectedMeshes } from '../lib/selection'
import { addImageFile, assetThumb, getAsset, listAssets } from '../lib/assets'
import { DEFAULT_MAPPING, finishMaterials, MAP_LABELS, MAP_SLOTS, type MapMode, type MapSlot, type Mapping } from '../lib/surface'
import { saveToLibrary, updateLibFromPart } from '../lib/library'
import { ColorField, Section, Segmented, Slider } from './ui'
import { fmtNumber, t } from '../i18n'
import { isMilky } from '../lib/translucent'

type Phys = THREE.MeshPhysicalMaterial

const swatchFor = (c?: THREE.Color) => {
  const hex = c ? `#${c.getHexString()}` : '#555555'
  return `radial-gradient(circle at 35% 30%, color-mix(in srgb, ${hex}, white 45%), ${hex} 55%, color-mix(in srgb, ${hex}, black 45%))`
}
const Hint = ({ children }: { children: ReactNode }) => <p className="text-[11px] leading-relaxed text-zinc-500">{children}</p>
const hex = (c: THREE.Color) => `#${c.getHexString()}`
const btn = 'rounded-md border border-zinc-700 px-2 py-1 text-[11px] text-zinc-300 transition hover:border-zinc-500 hover:text-zinc-50'

function Group({ title, open, children }: { title: string; open?: boolean; children: ReactNode }) {
  return (
    <details className="group rounded-md border border-zinc-800 px-2.5 py-2" open={open}>
      <summary className="cursor-pointer select-none text-[11px] font-medium text-zinc-400 hover:text-zinc-200">{title}</summary>
      <div className="mt-3 space-y-3.5">{children}</div>
    </details>
  )
}

/* ================= material editor ================= */

export function MaterialEditor() {
  useStore((s) => s.selection)
  useStore((s) => s.matVersion)
  useStore((s) => s.assetVersion)
  useStore((s) => s.matLib)
  const bump = useStore((s) => s.bump)
  const finalPreview = useStore((s) => s.finalPreview)
  const meshes = selectedMeshes()
  const part = meshes[0] ? { mesh: meshes[0], name: nodeLabel(meshes[0]) } : null

  if (!part) {
    return (
      <Section title={t('Matériau')}>
        <Hint>{t('Cliquez une pièce dans la vue ou dans la liste pour modifier son matériau.')}</Hint>
      </Section>
    )
  }

  const mats = realMaterials(part.mesh) as Phys[]
  const mat = mats[0]
  const presetId = mat.userData.presetId as PresetId | undefined
  /** edits apply to every selected part; `finish` re-applies maps / mapping / flakes */
  const edit = (fn: (m: Phys) => void, finish = false) => {
    for (const mesh of meshes) {
      ;(realMaterials(mesh) as Phys[]).forEach((m) => m.isMeshStandardMaterial && fn(m))
      mesh.userData.edited = true
      if (finish) finishMaterials(mesh)
    }
    bump()
  }
  const isOriginal = meshes.every((m) => realMaterials(m)[0] === [m.userData.originalMaterial].flat()[0] && !m.userData.edited)

  if (!mat.isMeshStandardMaterial) {
    return (
      <Section title={t('Matériau')}>
        <Hint>{t("Ce matériau n'est pas éditable. Appliquez un matériau de la bibliothèque.")}</Hint>
      </Section>
    )
  }
  const physical = !!mat.isMeshPhysicalMaterial
  const custom = mat.userData.customName as string | undefined
  const libId = mat.userData.lib as string | undefined
  const lib = libId ? useStore.getState().matLib.find((x) => x.id === libId) : undefined

  return (
    <Section
      title={t('Matériau')}
      right={
        !isOriginal && (
          <button onClick={() => meshes.forEach((m) => resetPart(m.uuid))} className="text-[11px] text-zinc-400 hover:text-zinc-50">
            {t('Réinitialiser')}
          </button>
        )
      }
    >
      <div className="flex items-center gap-3">
        <div className="h-10 w-10 shrink-0 rounded-full ring-1 ring-white/15" style={{ background: swatchFor(mat.color) }} />
        <div className="min-w-0">
          <div className="truncate text-sm text-zinc-100">{meshes.length > 1 ? t('{n} pièces sélectionnées', { n: meshes.length }) : part.name}</div>
          <div className="truncate text-[11px] text-zinc-500">
            {custom ?? (presetId ? t(PRESET_BY_ID[presetId].name) : mat.name || t('Matériau d’origine'))}
            {mats.length > 1 && ` · ${t('{n} sous-matériaux', { n: mats.length })}`}
          </div>
        </div>
      </div>

      <LibraryLink mesh={part.mesh} lib={lib} />

      <ColorField
        label={t('Couleur')}
        value={hex(mat.color)}
        onChange={(v) =>
          edit((m) => {
            m.color.set(v)
            delete m.userData.ral
          })
        }
      />
      <RalField
        value={(mat.userData.ral as string | undefined) ?? ''}
        onPick={(code) =>
          edit((m) => {
            m.color.set(RAL[code].hex)
            m.userData.ral = code
          })
        }
      />
      <Slider label={t('Rugosité')} value={mat.roughness} min={0} max={1} onChange={(v) => edit((m) => (m.roughness = v))} />
      <Slider label={t('Métallique')} value={mat.metalness} min={0} max={1} onChange={(v) => edit((m) => (m.metalness = v))} />

      {physical && (
        <>
          <Group title={t('Vernis et reflets')} open={mat.clearcoat > 0 || mat.sheen > 0 || mat.iridescence > 0 || mat.anisotropy > 0}>
            <Slider label={t('Vernis (clearcoat)')} value={mat.clearcoat} min={0} max={1} onChange={(v) => edit((m) => (m.clearcoat = v))} />
            {mat.clearcoat > 0 && (
              <Slider label={t('Rugosité du vernis')} value={mat.clearcoatRoughness} min={0} max={1} onChange={(v) => edit((m) => (m.clearcoatRoughness = v))} />
            )}
            <Slider label={t('Intensité spéculaire')} value={mat.specularIntensity} min={0} max={1} onChange={(v) => edit((m) => (m.specularIntensity = v))} />
            <Slider label={t('Anisotropie (métal brossé)')} value={mat.anisotropy} min={0} max={1} onChange={(v) => edit((m) => (m.anisotropy = v), true)} />
            {mat.anisotropy > 0 && (
              <Slider
                label={t('Direction du brossage')}
                value={THREE.MathUtils.radToDeg(mat.anisotropyRotation)}
                min={0}
                max={180}
                step={1}
                format={(v) => `${Math.round(v)}°`}
                onChange={(v) => edit((m) => (m.anisotropyRotation = THREE.MathUtils.degToRad(v)))}
              />
            )}
            <Slider label={t('Velours (tissu)')} value={mat.sheen} min={0} max={1} onChange={(v) => edit((m) => (m.sheen = v))} />
            {mat.sheen > 0 && (
              <>
                <Slider label={t('Rugosité du velours')} value={mat.sheenRoughness} min={0} max={1} onChange={(v) => edit((m) => (m.sheenRoughness = v))} />
                <ColorField label={t('Couleur du velours')} value={hex(mat.sheenColor)} onChange={(v) => edit((m) => m.sheenColor.set(v))} />
              </>
            )}
            <Slider label={t('Irisation (nacre)')} value={mat.iridescence} min={0} max={1} onChange={(v) => edit((m) => (m.iridescence = v))} />
          </Group>

          <Group title={t('Paillettes (peinture métallisée)')} open={(mat.userData.flakes ?? 0) > 0}>
            <Slider
              label={t('Quantité')}
              value={(mat.userData.flakes as number) ?? 0}
              min={0}
              max={1}
              onChange={(v) =>
                edit((m) => {
                  m.userData.flakes = v
                  m.userData.flakeSize ??= 0.4
                }, true)
              }
            />
            {(mat.userData.flakes ?? 0) > 0 && (
              <Slider
                label={t('Taille')}
                value={(mat.userData.flakeSize as number) ?? 0.4}
                min={0.05}
                max={2}
                format={(v) => `${fmtNumber(v, { maximumFractionDigits: 2 })} mm`}
                onChange={(v) => edit((m) => (m.userData.flakeSize = v), true)}
              />
            )}
            <Hint>{t('Associez un peu de métallique et un vernis pour un rendu carrosserie.')}</Hint>
          </Group>

          {isMilky(mat) && (
            <div role="note" className="space-y-2 rounded-md border border-amber-500/30 bg-amber-950/30 p-2.5 text-[11px] leading-relaxed text-amber-100">
              <p>
                {t('Matériau translucide : la vue rapide le montre presque opaque, mais le rendu final laisse voir l’intérieur et l’arrière de la pièce. Pour un boîtier, préférez un plastique opaque.')}
              </p>
              {!finalPreview && (
                <button className="rounded-md border border-amber-400/40 px-2 py-1 text-amber-100 hover:bg-amber-900/40" onClick={() => useStore.getState().set({ finalPreview: true })}>
                  {t('Voir l’aperçu qualité finale')}
                </button>
              )}
            </div>
          )}

          <Group title={t('Transparence')} open={mat.transmission > 0 || mat.opacity < 1}>
            <Slider label={t('Opacité')} value={mat.opacity} min={0} max={1} onChange={(v) => edit((m) => (m.opacity = v), true)} />
            <Slider label={t('Transmission (verre)')} value={mat.transmission} min={0} max={1} onChange={(v) => edit((m) => (m.transmission = v))} />
            {mat.transmission > 0 && (
              <>
                <Slider label={t('Indice de réfraction')} value={mat.ior} min={1} max={2.33} onChange={(v) => edit((m) => (m.ior = v))} />
                <Slider label={t('Épaisseur')} value={mat.thickness} min={0} max={3} onChange={(v) => edit((m) => (m.thickness = v))} />
                <ColorField label={t('Teinte dans la masse')} value={hex(mat.attenuationColor)} onChange={(v) => edit((m) => m.attenuationColor.set(v))} />
                <Slider
                  label={t('Distance de teinte')}
                  value={Number.isFinite(mat.attenuationDistance) ? Math.min(5, mat.attenuationDistance) : 5}
                  min={0.02}
                  max={5}
                  format={(v) => (v >= 5 ? '∞' : fmtNumber(v, { maximumFractionDigits: 2 }))}
                  onChange={(v) => edit((m) => (m.attenuationDistance = v >= 5 ? Infinity : v))}
                />
              </>
            )}
            <Hint>{t('Transmission + rugosité = plastique translucide ou verre dépoli.')}</Hint>
          </Group>

          <Group title={t('Émission (lumineux)')} open={mat.emissiveIntensity > 0 && mat.emissive.getHex() !== 0}>
            <ColorField label={t('Couleur émise')} value={hex(mat.emissive)} onChange={(v) => edit((m) => m.emissive.set(v))} />
            <Slider label={t('Intensité')} value={mat.emissiveIntensity} min={0} max={20} step={0.1} format={(v) => v.toFixed(1)} onChange={(v) => edit((m) => (m.emissiveIntensity = v))} />
          </Group>
        </>
      )}

      <TexturesGroup mat={mat} edit={edit} />
    </Section>
  )
}

/* ---------------- link to the project library ---------------- */

function LibraryLink({ mesh, lib }: { mesh: THREE.Mesh; lib?: { id: string; name: string } }) {
  const [naming, setNaming] = useState<string | null>(null)
  const notify = useStore((s) => s.notify)
  if (lib) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-md bg-sky-950/40 px-2.5 py-1.5 text-[11px] text-sky-200">
        <span className="truncate">
          {t('Matériau du projet :')} <b>{lib.name}</b>
        </span>
        <span className="flex shrink-0 gap-1">
          <button
            className={btn}
            title={t('Remplace le matériau enregistré par celui-ci et met à jour toutes les pièces qui l’utilisent')}
            onClick={() => {
              const n = updateLibFromPart(lib.id, mesh) ?? 0
              notify('info', t('« {name} » mis à jour sur {n} autre(s) pièce(s).', { name: lib.name, n }))
            }}
          >
            {t('Mettre à jour')}
          </button>
          <button
            className={btn}
            title={t('Ne plus lier ces pièces au matériau du projet')}
            onClick={() => {
              for (const m of selectedMeshes()) for (const x of realMaterials(m)) delete x.userData.lib
              useStore.getState().bump()
            }}
          >
            {t('Délier')}
          </button>
        </span>
      </div>
    )
  }
  if (naming !== null) {
    const save = () => {
      const name = naming.trim() || t('Matériau {n}', { n: useStore.getState().matLib.length + 1 })
      const item = saveToLibrary(mesh, name)
      // the other selected parts share it
      const others = selectedMeshes().filter((m) => m !== mesh)
      if (others.length) for (const m of others) for (const x of realMaterials(m)) (x.userData.lib = item.id), (x.userData.customName = name)
      setNaming(null)
      notify('info', t('« {name} » ajouté aux matériaux du projet.', { name }))
    }
    return (
      <div className="flex gap-1.5">
        <input
          autoFocus
          value={naming}
          placeholder={t('Nom du matériau (ex. Tôle RAL 7016)')}
          onChange={(e) => setNaming(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Enter') save()
            if (e.key === 'Escape') setNaming(null)
          }}
          className="min-w-0 flex-1 rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1 text-xs text-zinc-100 placeholder:text-zinc-600"
        />
        <button className={btn} onClick={save}>
          OK
        </button>
      </div>
    )
  }
  return (
    <button className={`${btn} w-full`} onClick={() => setNaming('')} title={t('Réutilisez ce matériau réglé sur d’autres pièces depuis la bibliothèque (panneau de gauche)')}>
      {t('+ Enregistrer dans les matériaux du projet')}
    </button>
  )
}

/* ---------------- textures & mapping ---------------- */

const MODES: { value: MapMode; label: string }[] = [
  { value: 'box', label: 'Boîte' },
  { value: 'planar', label: 'Plan' },
  { value: 'cylindrical', label: 'Cylindre' },
  { value: 'spherical', label: 'Sphère' },
  { value: 'uv', label: 'UV' },
]

function TexturesGroup({ mat, edit }: { mat: Phys; edit: (fn: (m: Phys) => void, finish?: boolean) => void }) {
  const notify = useStore((s) => s.notify)
  const input = useRef<HTMLInputElement>(null)
  const [slotFor, setSlotFor] = useState<MapSlot>('map')
  const choice = (mat.userData.maps ?? {}) as Partial<Record<MapSlot, string | null>>
  const mapping = mat.userData.mapping as Mapping | undefined
  const hasAny = MAP_SLOTS.some((s) => mat[s])
  const physical = !!mat.isMeshPhysicalMaterial
  const setSlot = (slot: MapSlot, id: string | null | undefined) =>
    edit((m) => {
      const maps = { ...(m.userData.maps ?? {}) }
      if (id === undefined) delete maps[slot]
      else maps[slot] = id
      m.userData.maps = maps
      // a new texture without placement gets a real-size box projection
      if (id && !m.userData.mapping) m.userData.mapping = { ...DEFAULT_MAPPING }
    }, true)
  const setMapping = (p: Partial<Mapping>) =>
    edit((m) => {
      m.userData.mapping = { ...DEFAULT_MAPPING, ...(m.userData.mapping ?? {}), ...p }
    }, true)
  const assets = listAssets()

  return (
    <Group title={t('Textures')} open={Object.values(choice).some(Boolean)}>
      {MAP_SLOTS.filter((s) => physical || s !== 'alphaMap').map((slot) => {
        const tex = mat[slot]
        const own = choice[slot]
        const name = own ? getAsset(own)?.name : tex ? t('d’origine') : ''
        return (
          <div key={slot} className="flex items-center justify-between gap-2">
            <span className="shrink-0 text-xs text-zinc-400">{t(MAP_LABELS[slot])}</span>
            <div className="flex min-w-0 items-center gap-1">
              <select
                aria-label={t(MAP_LABELS[slot])}
                value={own ?? ''}
                onChange={(e) => {
                  if (e.target.value === '+') {
                    setSlotFor(slot)
                    input.current?.click()
                  } else setSlot(slot, e.target.value || undefined)
                }}
                className="w-36 min-w-0 truncate rounded-md border border-zinc-700 bg-zinc-800 px-1.5 py-1 text-[11px] text-zinc-200"
                title={name}
              >
                <option value="">{name && !own ? name : '—'}</option>
                {assets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
                <option value="+">{t('Choisir une image…')}</option>
              </select>
              {tex && (
                <button className="px-1 text-zinc-500 hover:text-zinc-100" title={t('Retirer')} onClick={() => setSlot(slot, null)}>
                  ×
                </button>
              )}
            </div>
          </div>
        )
      })}
      {mat.normalMap && (
        <Slider label={t('Force du relief (normales)')} value={mat.normalScale.x} min={-3} max={3} onChange={(v) => edit((m) => m.normalScale.set(v, v))} />
      )}
      {mat.bumpMap && <Slider label={t('Force du bosselage')} value={mat.bumpScale} min={0} max={10} step={0.1} format={(v) => v.toFixed(1)} onChange={(v) => edit((m) => (m.bumpScale = v))} />}

      {hasAny && (
        <div className="space-y-3 border-t border-zinc-800 pt-3">
          <div className="text-[11px] font-medium text-zinc-400">{t('Placement de la texture')}</div>
          <Segmented
            value={mapping?.mode ?? 'uv'}
            options={MODES.map((m) => ({ value: m.value, label: t(m.label) }))}
            onChange={(mode) => setMapping({ mode })}
          />
          {mapping && mapping.mode !== 'uv' && mapping.mode !== 'box' && (
            <Segmented
              value={mapping.axis}
              options={[
                { value: 'x', label: t('Axe X') },
                { value: 'y', label: t('Axe Y') },
                { value: 'z', label: t('Axe Z') },
              ]}
              onChange={(axis) => setMapping({ axis })}
            />
          )}
          {mapping && mapping.mode !== 'uv' ? (
            <Slider
              label={t('Taille du motif')}
              value={mapping.size}
              min={1}
              max={1000}
              step={1}
              format={(v) => `${Math.round(v)} mm`}
              onChange={(size) => setMapping({ size })}
            />
          ) : (
            <Slider label={t('Répétitions')} value={mapping?.repeat ?? 1} min={0.1} max={20} step={0.1} format={(v) => `× ${v.toFixed(1)}`} onChange={(repeat) => setMapping({ repeat })} />
          )}
          <Slider label={t('Rotation')} value={mapping?.rotation ?? 0} min={-180} max={180} step={1} format={(v) => `${Math.round(v)}°`} onChange={(rotation) => setMapping({ rotation })} />
          <div className="grid grid-cols-2 gap-3">
            <Slider label={t('Décalage U')} value={mapping?.offset[0] ?? 0} min={-1} max={1} onChange={(u) => setMapping({ offset: [u, mapping?.offset[1] ?? 0] })} />
            <Slider label={t('Décalage V')} value={mapping?.offset[1] ?? 0} min={-1} max={1} onChange={(v) => setMapping({ offset: [mapping?.offset[0] ?? 0, v] })} />
          </div>
          <Hint>{t('Boîte, plan, cylindre et sphère projettent la texture à sa taille réelle, indépendamment des UV du fichier.')}</Hint>
        </div>
      )}
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          try {
            const a = await addImageFile(f)
            setSlot(slotFor, a.id)
          } catch {
            notify('error', t('Image illisible : {name}', { name: f.name }))
          }
        }}
      />
    </Group>
  )
}

/* ---------------- RAL ---------------- */

export function RalField({ value, onPick }: { value: string; onPick: (code: string) => void }) {
  const [q, setQ] = useState(value)
  useEffect(() => setQ(value), [value])
  const code = q.replace(/\D/g, '')
  const hit = RAL[code]
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-xs text-zinc-400">RAL</span>
      <div className="flex items-center gap-2">
        {hit && <span className="max-w-32 truncate text-[11px] text-zinc-500">{t(hit.name)}</span>}
        <input
          list="ral-codes"
          value={q}
          placeholder={t('ex. 7016')}
          onChange={(e) => {
            setQ(e.target.value)
            const c = e.target.value.replace(/\D/g, '')
            if (RAL[c]) onPick(c)
          }}
          className="w-20 rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1 text-xs text-zinc-100 placeholder:text-zinc-600"
        />
        <datalist id="ral-codes">
          {Object.entries(RAL).map(([c, r]) => (
            <option key={c} value={c}>
              {t(r.name)}
            </option>
          ))}
        </datalist>
      </div>
    </div>
  )
}

/* ================= labels / logos ================= */

export function LabelsSection() {
  const labels = useStore((s) => s.labels)
  const model = useStore((s) => s.model)
  const interaction = useStore((s) => s.interaction)
  const labelEditId = useStore((s) => s.labelEditId)
  useStore((s) => s.assetVersion)
  const set = useStore((s) => s.set)
  const notify = useStore((s) => s.notify)
  const input = useRef<HTMLInputElement>(null)
  const replaceFor = useRef<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  if (!model) return null

  const patch = (id: string, p: Partial<Label>) => set({ labels: useStore.getState().labels.map((l) => (l.id === id ? { ...l, ...p } : l)) })
  const place = (id: string) => set({ interaction: 'label', labelEditId: id })
  const move = (id: string, d: -1 | 1) => {
    const list = [...useStore.getState().labels]
    const i = list.findIndex((l) => l.id === id)
    const j = i + d
    if (j < 0 || j >= list.length) return
    ;[list[i], list[j]] = [list[j], list[i]]
    set({ labels: list })
  }

  return (
    <Section title={t('Étiquettes et logos')}>
      {labels.length === 0 && <Hint>{t('Projetez un logo, un marquage ou une étiquette (PNG, SVG, JPG) sur une pièce. Il suit la vue éclatée et la coupe.')}</Hint>}
      {labels.map((l, i) => {
        const a = getAsset(l.asset)
        const placing = interaction === 'label' && labelEditId === l.id
        const expanded = open === l.id
        return (
          <div key={l.id} className="rounded-md border border-zinc-800 p-2">
            <div className="flex items-center gap-2">
              <div
                className="h-8 w-8 shrink-0 rounded bg-zinc-700 bg-contain bg-center bg-no-repeat ring-1 ring-white/10"
                style={{ backgroundImage: a && assetThumb(a) ? `url(${assetThumb(a)})` : undefined }}
              />
              <button className="min-w-0 flex-1 truncate text-left text-xs text-zinc-200" onClick={() => setOpen(expanded ? null : l.id)}>
                {l.name}
                <span className="block text-[10px] text-zinc-500">{l.anchor ? `${Math.round(l.size)} mm` : t('pas encore placé')}</span>
              </button>
              <button className={placing ? `${btn} border-amber-400 text-amber-300` : btn} onClick={() => (placing ? set({ interaction: 'select', labelEditId: null }) : place(l.id))}>
                {placing ? t('Annuler') : l.anchor ? t('Déplacer') : t('Placer')}
              </button>
              <button className="px-1 text-zinc-500 hover:text-zinc-100" title={t('Supprimer')} onClick={() => set({ labels: labels.filter((x) => x.id !== l.id) })}>
                ×
              </button>
            </div>
            {expanded && (
              <div className="mt-3 space-y-3">
                <Slider label={t('Largeur')} value={l.size} min={1} max={Math.max(500, l.size * 2)} step={1} format={(v) => `${Math.round(v)} mm`} onChange={(size) => patch(l.id, { size })} />
                <Slider label={t('Rotation')} value={l.rotation} min={-180} max={180} step={1} format={(v) => `${Math.round(v)}°`} onChange={(rotation) => patch(l.id, { rotation })} />
                <Slider label={t('Opacité')} value={l.opacity} min={0} max={1} onChange={(opacity) => patch(l.id, { opacity })} />
                <Slider label={t('Rugosité')} value={l.roughness} min={0} max={1} onChange={(roughness) => patch(l.id, { roughness })} />
                <div className="flex flex-wrap gap-1.5">
                  <button
                    className={btn}
                    onClick={() => {
                      replaceFor.current = l.id
                      input.current?.click()
                    }}
                  >
                    {t('Changer l’image')}
                  </button>
                  <button className={btn} disabled={i === 0} onClick={() => move(l.id, -1)} title={t('Calque inférieur')}>
                    ↓
                  </button>
                  <button className={btn} disabled={i === labels.length - 1} onClick={() => move(l.id, 1)} title={t('Calque supérieur')}>
                    ↑
                  </button>
                </div>
              </div>
            )}
          </div>
        )
      })}
      <button
        onClick={() => {
          replaceFor.current = null
          input.current?.click()
        }}
        className="w-full rounded-lg border border-dashed border-zinc-700 px-3 py-2.5 text-xs text-zinc-400 transition hover:border-zinc-500 hover:text-zinc-200"
      >
        {t('+ Ajouter un logo (PNG, SVG, JPG)')}
      </button>
      {labels.length > 1 && <Hint>{t('Les étiquettes du bas de la liste passent par-dessus les autres.')}</Hint>}
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          try {
            const a = await addImageFile(f)
            if (replaceFor.current) patch(replaceFor.current, { asset: a.id })
            else {
              const id = crypto.randomUUID().slice(0, 8)
              const name = f.name.replace(/\.[^.]+$/, '')
              set({
                labels: [...useStore.getState().labels, { id, name, asset: a.id, anchor: null, size: 0, rotation: 0, opacity: 1, roughness: 0.4 }],
              })
              setOpen(id)
              place(id)
            }
          } catch {
            notify('error', t('Image illisible : {name}', { name: f.name }))
          }
        }}
      />
    </Section>
  )
}
