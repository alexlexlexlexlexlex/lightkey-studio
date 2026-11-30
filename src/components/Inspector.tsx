import * as THREE from 'three'
import { useEffect, useMemo, useState } from 'react'
import {
  ASPECTS,
  ENVIRONMENTS,
  focalToFov,
  useStore,
  viewportApi,
  type ExplodeMode,
  type RightTab,
  type SectionAxis,
  type SectionFill,
  type ToneMap,
  type VideoFormat,
} from '../store'
import { PRESET_BY_ID, RAL, type PresetId } from '../lib/materials'
import { resetPart } from '../lib/actions'
import { realMaterials, type RenderStyle } from '../lib/display'
import { contentOf, isHelper, meshesUnder, nodeChildren } from '../lib/nodes'
import { hideSelection, nodeLabel, selectedMeshes, showAll, toggleGhostSelection, toggleIsolate } from '../lib/selection'
import { formatLength, realScale, visibleBox } from '../lib/overlay'
import { applyVariant, captureVariant, reloadModel } from '../lib/project'
import { exportVariants } from '../lib/variants'
import { exportBoard } from '../lib/board'
import { exportGLB, exportViewer } from '../lib/exporters'
import type { FileUnit } from '../lib/model'
import { getRestBox, levelOptions, unitData, unitOfPart } from '../lib/explode'
import { partSectionMode, type PartSectionMode } from '../lib/section'
import { captureImage, cropRect, exportVideo, imageDims, togglePreview, videoDims } from '../lib/render'
import { ColorField, Section, Segmented, Slider, Toggle } from './ui'

export default function Inspector() {
  const tab = useStore((s) => s.rightTab)
  const set = useStore((s) => s.set)
  const tabs: [RightTab, string][] = [
    ['scene', 'Scène'],
    ['tech', 'Technique'],
    ['annotate', 'Annoter'],
    ['camera', 'Caméra'],
    ['light', 'Lumière'],
    ['export', 'Export'],
  ]
  return (
    <aside className="flex w-full min-w-0 flex-col border-l border-zinc-800 bg-zinc-900/95">
      <div className="flex gap-0.5 border-b border-zinc-800 p-2">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            onClick={() => set({ rightTab: id })}
            className={`flex-1 rounded-md px-1 py-1.5 text-[11px] font-medium transition ${
              tab === id ? 'bg-zinc-700 text-zinc-50' : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="scroll-thin flex-1 overflow-y-auto">
        {tab === 'scene' && (
          <>
            <ModelSection />
            <SceneTree />
            <MaterialEditor />
            <VariantsSection />
          </>
        )}
        {tab === 'tech' && <TechPanel />}
        {tab === 'annotate' && <AnnotatePanel />}
        {tab === 'camera' && <CameraPanel />}
        {tab === 'light' && <LightingPanel />}
        {tab === 'export' && <ExportPanel />}
      </div>
    </aside>
  )
}

/** Small sphere-like swatch from the part's real colour. */
const swatchFor = (c?: THREE.Color) => {
  const hex = c ? `#${c.getHexString()}` : '#555555'
  return `radial-gradient(circle at 35% 30%, color-mix(in srgb, ${hex}, white 45%), ${hex} 55%, color-mix(in srgb, ${hex}, black 45%))`
}

const Hint = ({ children }: { children: React.ReactNode }) => (
  <p className="text-[11px] leading-relaxed text-zinc-500">{children}</p>
)

/* ================= Scene ================= */

function SceneTree() {
  const model = useStore((s) => s.model)
  const parts = useStore((s) => s.parts)
  const selection = useStore((s) => s.selection)
  const isolated = useStore((s) => s.isolated)
  const hoveredId = useStore((s) => s.hoveredId)
  useStore((s) => s.matVersion)
  const st = useStore.getState
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [renaming, setRenaming] = useState<string | null>(null)
  const [anchor, setAnchor] = useState<string | null>(null)

  // expand the first two levels of each new model
  useEffect(() => {
    if (!model) return
    const top = contentOf(model)
    setOpen(new Set([top.uuid, ...nodeChildren(top).map((c) => c.uuid)]))
  }, [model])

  if (!model) return null
  const top = contentOf(model)
  const partIds = new Set(parts.map((p) => p.id))
  const selected = new Set(selection)
  const query = q.trim().toLowerCase()

  // nodes kept by the search (matches + their ancestors)
  let keep: Set<THREE.Object3D> | null = null
  if (query) {
    keep = new Set()
    top.traverse((o) => {
      if (isHelper(o) || !nodeLabel(o).toLowerCase().includes(query)) return
      for (let n: THREE.Object3D | null = o; n && n !== model; n = n.parent) keep!.add(n)
    })
  }

  type Row = { o: THREE.Object3D; depth: number; kids: THREE.Object3D[] }
  const rows: Row[] = []
  const walk = (o: THREE.Object3D, depth: number) => {
    if (keep && !keep.has(o)) return
    const kids = nodeChildren(o)
    rows.push({ o, depth, kids })
    if (kids.length && (open.has(o.uuid) || query)) kids.forEach((k) => walk(k, depth + 1))
  }
  walk(top, 0)

  const click = (e: React.MouseEvent, o: THREE.Object3D) => {
    const id = o.uuid
    if (e.shiftKey && anchor) {
      const ids = rows.map((r) => r.o.uuid)
      const [i, j] = [ids.indexOf(anchor), ids.indexOf(id)].sort((x, y) => x - y)
      if (i >= 0) return st().select(ids.slice(i, j + 1), id)
    }
    if (e.ctrlKey || e.metaKey) {
      const has = selected.has(id)
      st().select(has ? selection.filter((x) => x !== id) : [...selection, id], has ? undefined : id)
    } else st().select([id])
    setAnchor(id)
  }
  const toggleOpen = (id: string) => {
    const n = new Set(open)
    if (n.has(id)) n.delete(id)
    else n.add(id)
    setOpen(n)
  }
  const expandAll = (on: boolean) => {
    const n = new Set<string>()
    if (on) top.traverse((o) => !isHelper(o) && nodeChildren(o).length && n.add(o.uuid))
    else n.add(top.uuid)
    setOpen(n)
  }

  return (
    <Section
      title={`Arborescence (${parts.length} pièces)`}
      right={
        <div className="flex gap-2 text-[11px]">
          <button onClick={() => expandAll(true)} className="text-zinc-400 hover:text-zinc-50" title="Tout déplier">
            ⊞
          </button>
          <button onClick={() => expandAll(false)} className="text-zinc-400 hover:text-zinc-50" title="Tout replier">
            ⊟
          </button>
        </div>
      }
    >
      <div className="flex gap-1.5">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Rechercher une pièce…"
          className="min-w-0 flex-1 rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1 text-xs text-zinc-100 placeholder:text-zinc-500"
        />
        <button
          onClick={toggleIsolate}
          title="Isoler la sélection (Maj+H)"
          className={`rounded-md border px-2 text-[11px] ${isolated ? 'border-amber-400/70 text-amber-300' : 'border-zinc-700 text-zinc-300 hover:bg-zinc-800'}`}
        >
          {isolated ? 'Isolé' : 'Isoler'}
        </button>
        <button onClick={showAll} title="Tout afficher (Alt+H)" className="rounded-md border border-zinc-700 px-2 text-[11px] text-zinc-300 hover:bg-zinc-800">
          Tout voir
        </button>
      </div>
      <ul className="scroll-thin -mx-2 max-h-80 overflow-y-auto">
        {rows.map(({ o, depth, kids }) => {
          const id = o.uuid
          const isMesh = partIds.has(id)
          const hidden = !!o.userData.hidden
          const label = nodeLabel(o)
          const color = isMesh ? ((realMaterials(o as THREE.Mesh)[0] as THREE.MeshStandardMaterial).color as THREE.Color | undefined) : undefined
          return (
            <li
              key={id}
              onMouseEnter={() => isMesh && st().set({ hoveredId: id })}
              onMouseLeave={() => isMesh && st().set({ hoveredId: null })}
              className={`group flex items-center gap-1 rounded-md py-[3px] pr-1.5 text-xs ${
                selected.has(id) ? 'bg-sky-500/15 text-sky-200 ring-1 ring-inset ring-sky-500/40' : hoveredId === id ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-300 hover:bg-zinc-800'
              } ${hidden ? 'opacity-45' : ''}`}
              style={{ paddingLeft: 4 + depth * 12 }}
            >
              <button
                onClick={() => kids.length && toggleOpen(id)}
                className={`w-3.5 shrink-0 text-[9px] text-zinc-500 ${kids.length ? 'hover:text-zinc-50' : 'invisible'}`}
              >
                {open.has(id) || query ? '▼' : '▶'}
              </button>
              <button
                title={hidden ? 'Afficher' : 'Masquer'}
                onClick={() => {
                  o.userData.hidden = !hidden
                  st().bump()
                }}
                className={`w-4 shrink-0 text-[12px] leading-none ${hidden ? 'text-zinc-600' : 'text-zinc-400 hover:text-zinc-50'}`}
              >
                {hidden ? '◌' : '●'}
              </button>
              {isMesh ? (
                <span className="h-3 w-3 shrink-0 rounded-full ring-1 ring-white/15" style={{ background: swatchFor(color) }} />
              ) : (
                <span className="w-3 shrink-0 text-center text-[10px] text-zinc-500">▤</span>
              )}
              {renaming === id ? (
                <input
                  autoFocus
                  defaultValue={label}
                  onBlur={(e) => {
                    const v = e.target.value.trim()
                    if (v && v !== label) {
                      o.userData.customName = v
                      const part = parts.find((p) => p.id === id)
                      if (part) part.name = v
                      st().bump()
                    }
                    setRenaming(null)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                    if (e.key === 'Escape') setRenaming(null)
                  }}
                  className="min-w-0 flex-1 rounded border border-zinc-600 bg-zinc-900 px-1 text-xs text-zinc-100"
                />
              ) : (
                <button
                  onClick={(e) => click(e, o)}
                  onDoubleClick={() => setRenaming(id)}
                  title="Clic : sélectionner · Ctrl/Maj : sélection multiple · double-clic : renommer"
                  className="min-w-0 flex-1 truncate text-left"
                >
                  {label}
                </button>
              )}
              {o.userData.dupId && <span className="shrink-0 text-[9px] text-zinc-500">copie</span>}
              {o.userData.ghost && <span className="shrink-0 text-[9px] text-sky-300">X</span>}
              {!isMesh && <span className="shrink-0 text-[9px] text-zinc-500">{meshesUnder(o, partIds).length}</span>}
            </li>
          )
        })}
      </ul>
      <Hint>Ctrl/Maj+clic : sélection multiple · double-clic sur un nom : renommer · clic droit dans la vue : plus d'actions.</Hint>
    </Section>
  )
}

function MaterialEditor() {
  useStore((s) => s.selection)
  useStore((s) => s.matVersion)
  const bump = useStore((s) => s.bump)
  const meshes = selectedMeshes()
  const part = meshes[0] ? { id: meshes[0].uuid, mesh: meshes[0], name: nodeLabel(meshes[0]) } : null

  if (!part) {
    return (
      <Section title="Matériau">
        <Hint>Cliquez une pièce dans la vue ou dans la liste pour modifier son matériau.</Hint>
      </Section>
    )
  }

  const mats = realMaterials(part.mesh) as THREE.MeshPhysicalMaterial[]
  const mat = mats[0]
  const presetId = mat.userData.presetId as PresetId | undefined
  // edits apply to every selected part
  const edit = (fn: (m: THREE.MeshPhysicalMaterial) => void) => {
    for (const mesh of meshes) {
      ;(realMaterials(mesh) as THREE.MeshPhysicalMaterial[]).forEach((m) => m.isMeshStandardMaterial && fn(m))
      mesh.userData.edited = true
    }
    bump()
  }
  const isOriginal = meshes.every((m) => realMaterials(m)[0] === [m.userData.originalMaterial].flat()[0] && !m.userData.edited)

  if (!mat.isMeshStandardMaterial) {
    return (
      <Section title="Matériau">
        <Hint>Ce matériau n'est pas éditable. Appliquez un matériau de la bibliothèque.</Hint>
      </Section>
    )
  }

  return (
    <Section
      title="Matériau"
      right={
        !isOriginal && (
          <button onClick={() => meshes.forEach((m) => resetPart(m.uuid))} className="text-[11px] text-zinc-400 hover:text-zinc-50">
            Réinitialiser
          </button>
        )
      }
    >
      <div className="flex items-center gap-3">
        <div
          className="h-10 w-10 shrink-0 rounded-full ring-1 ring-white/15"
          style={{ background: swatchFor(mat.color) }}
        />
        <div className="min-w-0">
          <div className="truncate text-sm text-zinc-100">{meshes.length > 1 ? `${meshes.length} pièces sélectionnées` : part.name}</div>
          <div className="truncate text-[11px] text-zinc-500">
            {presetId ? PRESET_BY_ID[presetId].name : mat.name || 'Matériau d’origine'}
            {mats.length > 1 && ` · ${mats.length} sous-matériaux`}
          </div>
        </div>
      </div>

      <ColorField
        label="Couleur"
        value={`#${mat.color.getHexString()}`}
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
      <Slider label="Rugosité" value={mat.roughness} min={0} max={1} onChange={(v) => edit((m) => (m.roughness = v))} />
      <Slider label="Métallique" value={mat.metalness} min={0} max={1} onChange={(v) => edit((m) => (m.metalness = v))} />

      {mat.isMeshPhysicalMaterial && (
        <details className="group" open={mat.transmission > 0 || mat.clearcoat > 0}>
          <summary className="cursor-pointer select-none text-[11px] text-zinc-500 hover:text-zinc-300">Avancé</summary>
          <div className="mt-3 space-y-3.5">
            <Slider label="Transmission (verre)" value={mat.transmission} min={0} max={1} onChange={(v) => edit((m) => (m.transmission = v))} />
            {mat.transmission > 0 && (
              <Slider label="Indice de réfraction" value={mat.ior} min={1} max={2.33} onChange={(v) => edit((m) => (m.ior = v))} />
            )}
            <Slider label="Vernis (clearcoat)" value={mat.clearcoat} min={0} max={1} onChange={(v) => edit((m) => (m.clearcoat = v))} />
          </div>
        </details>
      )}
    </Section>
  )
}

/* ================= Technique: exploded view + section ================= */

function TechPanel() {
  const model = useStore((s) => s.model)
  const parts = useStore((s) => s.parts)
  const explode = useStore((s) => s.explode)
  const setExplode = useStore((s) => s.setExplode)
  const section = useStore((s) => s.section)
  const setSection = useStore((s) => s.setSection)
  const levels = useMemo(() => (model ? levelOptions(model, parts) : []), [model, parts])

  return (
    <>
      <Section title="Vue éclatée">
        <Slider
          label="Éclatement"
          value={explode.amount}
          min={0}
          max={1}
          format={(v) => `${Math.round(v * 100)} %`}
          onChange={(v) => setExplode({ amount: v })}
        />
        <div>
          <div className="mb-1.5 text-xs text-zinc-400">Direction</div>
          <Segmented<ExplodeMode>
            value={explode.mode}
            options={[
              { value: 'y', label: 'Vertical' },
              { value: 'radial', label: 'Radial' },
              { value: 'x', label: 'Axe X' },
              { value: 'z', label: 'Axe Z' },
            ]}
            onChange={(v) => setExplode({ mode: v })}
          />
        </div>
        <Slider label="Écartement" value={explode.strength} min={0.2} max={3} onChange={(v) => setExplode({ strength: v })} format={(v) => `× ${v.toFixed(1)}`} />
        {levels.length > 1 ? (
          <label className="flex items-center justify-between gap-3 text-xs text-zinc-400">
            Éclater par
            <select
              value={explode.level}
              onChange={(e) => setExplode({ level: Number(e.target.value) })}
              className="rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1 text-xs text-zinc-100"
            >
              {levels.map((l) => (
                <option key={l.level} value={l.level}>
                  {l.level === 0 ? `Pièce (${l.count})` : `Sous-ensemble niv. ${l.level} (${l.count})`}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <Hint>Modèle sans hiérarchie : chaque pièce bouge indépendamment.</Hint>
        )}
      </Section>

      <StyleSection />
      <SelectedPartTech />

      <Section title="Coupe" right={<Toggle label="" checked={section.enabled} onChange={(v) => setSection({ enabled: v })} />}>
        {section.enabled ? (
          <>
            <div>
              <div className="mb-1.5 text-xs text-zinc-400">Plan de coupe</div>
              <Segmented<SectionAxis>
                value={section.axis}
                options={[
                  { value: 'x', label: 'X (profil)' },
                  { value: 'z', label: 'Z (face)' },
                  { value: 'y', label: 'Y (plan)' },
                ]}
                onChange={(v) => setSection({ axis: v })}
              />
            </div>
            <Slider
              label="Position"
              value={section.position}
              min={0}
              max={1}
              step={0.005}
              format={(v) => `${Math.round(v * 100)} %`}
              onChange={(v) => setSection({ position: v })}
            />
            <Toggle label="Inverser le côté conservé" checked={section.flip} onChange={(v) => setSection({ flip: v })} />
            <div>
              <div className="mb-1.5 text-xs text-zinc-400">Remplissage de la tranche</div>
              <Segmented<SectionFill>
                value={section.fill}
                options={[
                  { value: 'part', label: 'Couleur pièce' },
                  { value: 'hatch', label: 'Hachures' },
                  { value: 'solid', label: 'Uni' },
                ]}
                onChange={(v) => setSection({ fill: v })}
              />
            </div>
            {section.fill !== 'part' && (
              <ColorField label={section.fill === 'hatch' ? 'Fond des hachures' : 'Couleur'} value={section.fillColor} onChange={(v) => setSection({ fillColor: v })} />
            )}
          </>
        ) : (
          <Hint>Activez la coupe pour montrer l'intérieur du produit : parois, cavités, mécanismes… La tranche est remplie automatiquement.</Hint>
        )}
      </Section>
    </>
  )
}

function SelectedPartTech() {
  useStore((s) => s.selection)
  const level = useStore((s) => s.explode.level)
  const meshes = selectedMeshes()
  const part = meshes[0] ? { mesh: meshes[0], name: nodeLabel(meshes[0]) } : null
  useStore((s) => s.matVersion)
  const bump = useStore((s) => s.bump)

  if (!part) {
    return (
      <Section title="Pièce sélectionnée">
        <Hint>Sélectionnez une pièce pour régler son décalage dans l'éclaté ou l'exclure de la coupe.</Hint>
      </Section>
    )
  }
  const unit = unitOfPart(part.mesh, level)
  const data = unitData(unit)
  const setOffset = (i: number, v: number) => {
    data.offset[i] = v
    bump()
  }
  const mode = partSectionMode(part.mesh)

  return (
    <Section
      title="Pièce sélectionnée"
      right={
        (data.offset.some((v) => v !== 0) || data.fixed) && (
          <button
            className="text-[11px] text-zinc-400 hover:text-zinc-50"
            onClick={() => {
              data.offset = [0, 0, 0]
              data.fixed = false
              bump()
            }}
          >
            Réinitialiser
          </button>
        )
      }
    >
      <div className="text-sm text-zinc-100">
        {meshes.length > 1 ? `${meshes.length} pièces (réglages de l'éclaté : ${unit.name || part.name})` : unit.name || part.name}
        {unit !== part.mesh && <span className="text-[11px] text-zinc-500"> (sous-ensemble contenant {part.name})</span>}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button
          onClick={toggleGhostSelection}
          className={`rounded-md border px-2 py-1.5 text-xs transition ${
            part.mesh.userData.ghost ? 'border-accent bg-sky-950/40 text-zinc-50' : 'border-zinc-700 text-zinc-300 hover:bg-zinc-800'
          }`}
        >
          Rayons X {part.mesh.userData.ghost ? 'activés' : ''}
        </button>
        <button
          onClick={hideSelection}
          className="rounded-md border border-zinc-700 px-2 py-1.5 text-xs text-zinc-300 transition hover:bg-zinc-800"
        >
          Masquer (H)
        </button>
      </div>
      <Toggle
        label="Fixe pendant l'éclatement"
        checked={data.fixed}
        onChange={(v) => {
          data.fixed = v
          bump()
        }}
      />
      {!data.fixed && (
        <>
          <div className="text-xs text-zinc-400">Décalage supplémentaire</div>
          {(['X', 'Y', 'Z'] as const).map((axis, i) => (
            <Slider key={axis} label={axis} value={data.offset[i]} min={-2} max={2} onChange={(v) => setOffset(i, v)} />
          ))}
        </>
      )}
      <label className="flex items-center justify-between gap-3 text-xs text-zinc-400">
        Dans la coupe
        <select
          value={mode}
          onChange={(e) => {
            meshes.forEach((m) => (m.userData.sectionMode = e.target.value as PartSectionMode))
            bump()
          }}
          className="rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1 text-xs text-zinc-100"
        >
          <option value="cap">Coupée, tranche pleine</option>
          <option value="cut">Coupée, sans remplissage</option>
          <option value="exclude">Non coupée (entière)</option>
        </select>
      </label>
    </Section>
  )
}

/* ================= Camera ================= */

const VIEW_PRESETS: { label: string; dir: [number, number, number] }[] = [
  { label: '3/4', dir: [0.62, 0.36, 0.86] },
  { label: 'Face', dir: [0, 0.0001, 1] },
  { label: 'Droite', dir: [1, 0.0001, 0] },
  { label: 'Gauche', dir: [-1, 0.0001, 0] },
  { label: 'Arrière', dir: [0, 0.0001, -1] },
  { label: 'Dessus', dir: [0, 1, 0.0001] },
  { label: 'Contre-plongée', dir: [0.5, -0.15, 0.85] },
  { label: 'Plongée', dir: [0.45, 0.8, 0.6] },
]
const FOCALS = [24, 35, 50, 85, 135, 1200]

function CameraPanel() {
  const focal = useStore((s) => s.focal)
  const views = useStore((s) => s.views)
  const toneMapping = useStore((s) => s.toneMapping)
  const set = useStore((s) => s.set)

  const saveView = () => {
    const ctx = viewportApi.ctx
    if (!ctx) return
    const n = views.length + 1
    set({
      views: [
        ...views,
        {
          id: crypto.randomUUID(),
          name: `Vue ${n}`,
          position: ctx.camera.position.toArray() as [number, number, number],
          target: (ctx.controls?.target.toArray() ?? [0, 0, 0]) as [number, number, number],
          fov: ctx.camera.fov,
        },
      ],
    })
  }

  return (
    <>
      <Section title="Vues prédéfinies">
        <div className="grid grid-cols-4 gap-1.5">
          {VIEW_PRESETS.map((v) => (
            <button
              key={v.label}
              onClick={() => viewportApi.frame?.(new THREE.Vector3(...v.dir))}
              className="truncate rounded-md border border-zinc-800 bg-zinc-800/40 px-1 py-1.5 text-[11px] text-zinc-300 transition hover:border-zinc-600 hover:text-zinc-50"
            >
              {v.label}
            </button>
          ))}
        </div>
        <Hint>
          Pour des élévations techniques (coupes, vues de face), choisissez la focale <b className="text-zinc-300">Ortho</b> : les
          lignes restent parallèles.
        </Hint>
      </Section>

      <Section title="Objectif">
        <Slider
          label="Focale"
          value={Math.log(focal)}
          min={Math.log(15)}
          max={Math.log(1200)}
          step={0.01}
          format={() => (focal >= 1000 ? 'Ortho' : `${focal} mm`)}
          onChange={(v) => set({ focal: Math.round(Math.exp(v)) })}
        />
        <div className="grid grid-cols-6 gap-1">
          {FOCALS.map((f) => (
            <button
              key={f}
              onClick={() => set({ focal: f })}
              className={`rounded border py-1 text-[10px] transition ${
                focal === f ? 'border-accent text-zinc-50' : 'border-zinc-800 text-zinc-400 hover:border-zinc-600'
              }`}
            >
              {f >= 1000 ? 'Ortho' : f}
            </button>
          ))}
        </div>
        <div className="text-[11px] text-zinc-500">Angle de champ vertical : {focalToFov(focal).toFixed(1)}°</div>
      </Section>

      <Section
        title="Vues enregistrées"
        right={
          <button onClick={saveView} className="text-[11px] text-sky-300 hover:text-sky-200">
            + Enregistrer la vue
          </button>
        }
      >
        {views.length === 0 ? (
          <Hint>Cadrez puis enregistrez vos points de vue (packshot face, 3/4, détail…) pour les retrouver à l'identique.</Hint>
        ) : (
          <ul className="space-y-1">
            {views.map((v) => (
              <li key={v.id} className="group flex items-center gap-1.5">
                <button
                  onClick={() =>
                    viewportApi.goTo?.(new THREE.Vector3(...v.position), new THREE.Vector3(...v.target), v.fov)
                  }
                  className="shrink-0 rounded bg-zinc-800 px-2 py-1 text-[11px] text-zinc-200 hover:bg-zinc-700"
                  title="Aller à cette vue"
                >
                  ▶
                </button>
                <input
                  value={v.name}
                  onChange={(e) => set({ views: views.map((x) => (x.id === v.id ? { ...x, name: e.target.value } : x)) })}
                  className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1.5 py-1 text-xs text-zinc-200 hover:border-zinc-700 focus:border-zinc-600 focus:outline-none"
                />
                <button
                  onClick={() => set({ views: views.filter((x) => x.id !== v.id) })}
                  className="px-1 text-xs text-zinc-600 opacity-0 transition group-hover:opacity-100 hover:text-red-400"
                  title="Supprimer"
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Rendu">
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-zinc-400">Tone mapping</span>
          <div className="w-44">
            <Segmented<ToneMap>
              value={toneMapping}
              options={[
                { value: 'agx', label: 'AgX' },
                { value: 'aces', label: 'ACES' },
                { value: 'neutral', label: 'Neutre' },
              ]}
              onChange={(v) => set({ toneMapping: v })}
            />
          </div>
        </div>
      </Section>
    </>
  )
}

/* ================= Lighting ================= */

function LightingPanel() {
  const s = useStore()
  const envName = s.envId === 'custom' ? `HDRI · ${s.customHdrName}` : (ENVIRONMENTS.find((e) => e.id === s.envId)?.name ?? '')

  return (
    <>
      <Section title="Environnement">
        <div className="grid grid-cols-3 gap-1.5">
          {ENVIRONMENTS.map((env) => (
            <button
              key={env.id}
              onClick={() => s.set({ envId: env.id })}
              className={`overflow-hidden rounded-md border text-left transition ${
                s.envId === env.id ? 'border-accent' : 'border-zinc-800 hover:border-zinc-600'
              }`}
            >
              <div className="h-9" style={{ background: env.preview }} />
              <div className="truncate bg-zinc-800/60 px-1.5 py-1 text-[10px] text-zinc-300">{env.name}</div>
            </button>
          ))}
        </div>
        <div className="text-[11px] text-zinc-500">Actif : {envName}</div>
        <Slider label="Intensité" value={s.envIntensity} min={0} max={3} onChange={(v) => s.set({ envIntensity: v })} />
        <Slider
          label="Rotation"
          value={s.envRotation}
          min={0}
          max={360}
          step={1}
          format={(v) => `${Math.round(v)}°`}
          onChange={(v) => s.set({ envRotation: v })}
        />
      </Section>

      <Section title="Arrière-plan">
        <Segmented
          value={s.showEnvBackground ? 'env' : 'color'}
          options={[
            { value: 'env', label: 'Environnement' },
            { value: 'color', label: 'Couleur unie' },
          ]}
          onChange={(v) => s.set({ showEnvBackground: v === 'env' })}
        />
        {s.showEnvBackground ? (
          <Slider label="Flou" value={s.bgBlur} min={0} max={1} onChange={(v) => s.set({ bgBlur: v })} />
        ) : (
          <ColorField label="Couleur" value={s.bgColor} onChange={(v) => s.set({ bgColor: v })} />
        )}
        <Toggle label="Ombre au sol" checked={s.groundShadow} onChange={(v) => s.set({ groundShadow: v })} />
      </Section>
    </>
  )
}

/* ================= Export ================= */

const IMAGE_SIZES = [1920, 2560, 3840, 5760, 7680]
const SIZE_LABEL: Record<number, string> = { 1920: '1920', 2560: '2560', 3840: '4K', 5760: '6K', 7680: '8K' }
const VIDEO_QUALITIES = [
  { value: 720, label: '720p' },
  { value: 1080, label: '1080p' },
  { value: 1440, label: '1440p' },
  { value: 2160, label: '4K' },
]

function ExportPanel() {
  const aspect = useStore((s) => s.aspect)
  const imageSize = useStore((s) => s.imageSize)
  const transparent = useStore((s) => s.transparentCapture)
  const vp = useStore((s) => s.viewportSize)
  const video = useStore((s) => s.video)
  const sectionOn = useStore((s) => s.section.enabled)
  const set = useStore((s) => s.set)
  const setVideo = useStore((s) => s.setVideo)
  const [previewing, setPreviewing] = useState(false)
  useEffect(() => () => void (previewing && togglePreview()), []) // eslint-disable-line react-hooks/exhaustive-deps

  const crop = cropRect(vp.w, vp.h, aspect)
  const img = imageDims(crop, imageSize)
  const vid = videoDims(crop, video.quality)
  const frames = Math.round(video.duration * video.fps)

  return (
    <>
      <Section title="Cadrage">
        <div className="grid grid-cols-7 gap-1">
          {ASPECTS.map((a) => (
            <button
              key={a.id}
              onClick={() => set({ aspect: a.id })}
              className={`rounded border py-1.5 text-[10px] transition ${
                aspect === a.id ? 'border-accent bg-sky-950/40 text-zinc-50' : 'border-zinc-800 text-zinc-400 hover:border-zinc-600'
              }`}
            >
              {a.label}
            </button>
          ))}
        </div>
        <Hint>Le cadre est affiché dans la vue (zone claire). « Vue » exporte exactement l'écran.</Hint>
      </Section>

      <Section title="Image PNG">
        <div>
          <div className="mb-1.5 text-xs text-zinc-400">Grand côté</div>
          <Segmented<number>
            value={imageSize}
            options={IMAGE_SIZES.map((s) => ({ value: s, label: SIZE_LABEL[s] }))}
            onChange={(v) => set({ imageSize: v })}
          />
        </div>
        <div className="text-[11px] text-zinc-500">
          Sortie : <span className="tabular-nums text-zinc-300">{img.w} × {img.h} px</span>
        </div>
        <Toggle label="Fond transparent" checked={transparent} onChange={(v) => set({ transparentCapture: v })} />
        <button onClick={captureImage} className="w-full rounded-md bg-accent-strong py-2 text-sm font-medium text-white shadow transition hover:bg-sky-400">
          Exporter l'image
        </button>
      </Section>

      <Section title="Vidéo / animation">
        <Toggle label="Rotation 3D (pivot)" checked={video.rotate} onChange={(v) => setVideo({ rotate: v })} />
        {video.rotate && (
          <Segmented<number>
            value={video.degrees}
            options={[
              { value: 360, label: '360° ↻' },
              { value: -360, label: '360° ↺' },
              { value: 180, label: '180°' },
              { value: 90, label: '90°' },
            ]}
            onChange={(v) => setVideo({ degrees: v })}
          />
        )}
        <div>
          <div className="mb-1.5 text-xs text-zinc-400">Décomposition (vue éclatée)</div>
          <Segmented<'none' | 'out' | 'outback'>
            value={video.explode}
            options={[
              { value: 'none', label: 'Aucune' },
              { value: 'out', label: 'Ouverture' },
              { value: 'outback', label: 'Aller-retour' },
            ]}
            onChange={(v) => setVideo({ explode: v })}
          />
        </div>
        <Toggle
          label={sectionOn ? 'Balayage de la coupe' : 'Balayage de la coupe (activez la coupe)'}
          checked={video.sectionSweep && sectionOn}
          onChange={(v) => sectionOn && setVideo({ sectionSweep: v })}
        />
        <Toggle label="Éclairage fixe par rapport au produit" checked={!video.lightFollowsCamera} onChange={(v) => setVideo({ lightFollowsCamera: !v })} />
        <Slider label="Durée" value={video.duration} min={2} max={30} step={1} format={(v) => `${v} s`} onChange={(v) => setVideo({ duration: v })} />
        <div className="grid grid-cols-2 gap-2">
          <div>
            <div className="mb-1.5 text-xs text-zinc-400">Images/s</div>
            <Segmented<number>
              value={video.fps}
              options={[24, 30, 60].map((f) => ({ value: f, label: String(f) }))}
              onChange={(v) => setVideo({ fps: v })}
            />
          </div>
          <div>
            <div className="mb-1.5 text-xs text-zinc-400">Format</div>
            <Segmented<VideoFormat>
              value={video.format}
              options={[
                { value: 'mp4', label: 'MP4' },
                { value: 'webm', label: 'WebM' },
                { value: 'png', label: 'PNG' },
              ]}
              onChange={(v) => setVideo({ format: v })}
            />
          </div>
        </div>
        <div>
          <div className="mb-1.5 text-xs text-zinc-400">Qualité</div>
          <Segmented<number> value={video.quality} options={VIDEO_QUALITIES} onChange={(v) => setVideo({ quality: v })} />
        </div>
        <div className="text-[11px] text-zinc-500">
          Sortie : <span className="tabular-nums text-zinc-300">{vid.w} × {vid.h}</span> · {frames} images
          {video.format === 'png' && ' · séquence PNG (dossier ou .zip)'}
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => {
              setPreviewing(true)
              togglePreview(() => setPreviewing(false))
            }}
            className="flex-1 rounded-md border border-zinc-700 py-2 text-sm text-zinc-200 transition hover:bg-zinc-800"
          >
            {previewing ? '■ Arrêter' : '▶ Aperçu'}
          </button>
          <button
            onClick={() => {
              if (previewing) togglePreview()
              exportVideo()
            }}
            className="flex-[2] rounded-md bg-accent-strong py-2 text-sm font-medium text-white shadow transition hover:bg-sky-400"
          >
            Exporter la vidéo
          </button>
        </div>
        <Hint>Rendu image par image : la vidéo est parfaitement fluide quelle que soit la puissance du PC.</Hint>
      </Section>
      <BoardSection />
      <ShareSection />
    </>
  )
}

/* ================= Scene: model, RAL, variants ================= */

function ModelSection() {
  const model = useStore((s) => s.model)
  const fileUnit = useStore((s) => s.fileUnit)
  const upAxis = useStore((s) => s.upAxis)
  const set = useStore((s) => s.set)
  useStore((s) => s.matVersion)
  if (!model) return null
  // assembled (rest) size, whatever the exploded state
  const box = getRestBox().isEmpty() ? visibleBox() : getRestBox()
  const size = box.getSize(new THREE.Vector3())
  const k = realScale()
  const fmt = (v: number) => formatLength(v / k, 'mm')
  return (
    <Section title="Modèle">
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-zinc-400">
          Unité du fichier
          <select
            value={fileUnit}
            onChange={(e) => set({ fileUnit: e.target.value as FileUnit })}
            className="mt-1 w-full rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1 text-xs text-zinc-100"
          >
            <option value="mm">millimètre</option>
            <option value="cm">centimètre</option>
            <option value="m">mètre</option>
            <option value="in">pouce</option>
          </select>
        </label>
        <label className="text-xs text-zinc-400">
          Axe vertical
          <select
            value={upAxis}
            onChange={(e) => reloadModel({ upAxis: e.target.value as 'y' | 'z' })}
            className="mt-1 w-full rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1 text-xs text-zinc-100"
          >
            <option value="y">Y vers le haut</option>
            <option value="z">Z vers le haut</option>
          </select>
        </label>
      </div>
      <div className="text-[11px] text-zinc-500">
        Dimensions : <span className="tabular-nums text-zinc-300">{fmt(size.x)} × {fmt(size.y)} × {fmt(size.z)}</span>
        <br />
        (L × H × P) — si ça ne correspond pas à la réalité, corrigez l'unité.
      </div>
    </Section>
  )
}

function RalField({ value, onPick }: { value: string; onPick: (code: string) => void }) {
  const [q, setQ] = useState(value)
  useEffect(() => setQ(value), [value])
  const code = q.replace(/\D/g, '')
  const hit = RAL[code]
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-xs text-zinc-400">RAL</span>
      <div className="flex items-center gap-2">
        {hit && <span className="max-w-32 truncate text-[11px] text-zinc-500">{hit.name}</span>}
        <input
          list="ral-codes"
          value={q}
          placeholder="ex. 7016"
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
              {r.name}
            </option>
          ))}
        </datalist>
      </div>
    </div>
  )
}

function VariantsSection() {
  const variants = useStore((s) => s.variants)
  const set = useStore((s) => s.set)
  const [busy, setBusy] = useState(false)
  return (
    <Section
      title="Variantes"
      right={
        <button
          onClick={() => captureVariant(`Variante ${variants.length + 1}`)}
          className="text-[11px] text-sky-300 hover:text-sky-200"
        >
          + Enregistrer l'état actuel
        </button>
      }
    >
      {variants.length === 0 ? (
        <Hint>
          Une variante mémorise les matériaux et les pièces visibles : coloris RAL, finitions, options, configurations… Passez de l'une à
          l'autre en un clic, ou exportez-les toutes d'un coup.
        </Hint>
      ) : (
        <>
          <ul className="space-y-1">
            {variants.map((v) => (
              <li key={v.id} className="group flex items-center gap-1.5">
                <button
                  onClick={() => applyVariant(v.id)}
                  className="shrink-0 rounded bg-zinc-800 px-2 py-1 text-[11px] text-zinc-200 hover:bg-zinc-700"
                  title="Appliquer"
                >
                  ▶
                </button>
                <input
                  value={v.name}
                  onChange={(e) => set({ variants: variants.map((x) => (x.id === v.id ? { ...x, name: e.target.value } : x)) })}
                  className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1.5 py-1 text-xs text-zinc-200 hover:border-zinc-700 focus:border-zinc-600 focus:outline-none"
                />
                <button
                  onClick={() => set({ variants: variants.filter((x) => x.id !== v.id) })}
                  className="px-1 text-xs text-zinc-600 opacity-0 transition group-hover:opacity-100 hover:text-red-400"
                  title="Supprimer"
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
              await exportVariants()
              setBusy(false)
            }}
            className="w-full rounded-md border border-zinc-700 py-1.5 text-xs text-zinc-200 transition hover:bg-zinc-800 disabled:opacity-50"
          >
            {busy ? 'Export en cours…' : `Exporter les ${variants.length} variantes (PNG, .zip)`}
          </button>
          <Hint>L'export utilise la vue, le cadrage et la taille d'image de l'onglet Export.</Hint>
        </>
      )}
    </Section>
  )
}

/* ================= Technique: render style ================= */

function StyleSection() {
  const style = useStore((s) => s.renderStyle)
  const xray = useStore((s) => s.xrayOpacity)
  const lineWidth = useStore((s) => s.lineWidth)
  const set = useStore((s) => s.set)
  const pick = (v: RenderStyle) => {
    // a line drawing reads best on white paper
    if (v === 'line') set({ renderStyle: v, showEnvBackground: false, bgColor: '#ffffff', groundShadow: false })
    else set({ renderStyle: v })
  }
  return (
    <Section title="Style de rendu">
      <Segmented<RenderStyle>
        value={style}
        options={[
          { value: 'real', label: 'Réaliste' },
          { value: 'clay', label: 'Argile' },
          { value: 'illustration', label: 'Illustration' },
          { value: 'line', label: 'Trait' },
        ]}
        onChange={pick}
      />
      {(style === 'illustration' || style === 'line') && (
        <Slider label="Épaisseur des traits" value={lineWidth} min={0.5} max={4} step={0.1} format={(v) => `${v.toFixed(1)} px`} onChange={(v) => set({ lineWidth: v })} />
      )}
      <Slider label="Opacité des pièces en rayons X" value={xray} min={0.04} max={0.6} format={(v) => `${Math.round(v * 100)} %`} onChange={(v) => set({ xrayOpacity: v })} />
      <Hint>
        <b className="text-zinc-300">Argile</b> : maquette blanche pour juger les formes. <b className="text-zinc-300">Trait</b> : dessin technique noir sur
        blanc (fond blanc appliqué). Les <b className="text-zinc-300">rayons X</b> rendent une pièce translucide (coque, carter, enveloppe) pour montrer
        l'intérieur sans couper : sélectionnez-la puis « Rayons X ».
      </Hint>
    </Section>
  )
}

/* ================= Annotate: callouts, dimensions, scale figure ================= */

function AnnotatePanel() {
  const st = useStore()
  const { annotations, annotStyle, dims, measures, scaleFigure, interaction } = st
  const setStyle = (p: Partial<typeof annotStyle>) => st.set({ annotStyle: { ...annotStyle, ...p } })
  const setDims = (p: Partial<typeof dims>) => st.set({ dims: { ...dims, ...p } })
  const setFig = (p: Partial<typeof scaleFigure>) => st.set({ scaleFigure: { ...scaleFigure, ...p } })
  const mode = (m: typeof interaction) => st.set({ interaction: interaction === m ? 'select' : m, pendingMeasure: null })

  return (
    <>
      <Section
        title={`Annotations (${annotations.length})`}
        right={
          <button
            onClick={() => mode('annotate')}
            className={`rounded px-2 py-0.5 text-[11px] ${interaction === 'annotate' ? 'bg-amber-400 text-zinc-900' : 'text-sky-300 hover:text-sky-200'}`}
          >
            {interaction === 'annotate' ? 'Terminer' : '+ Placer'}
          </button>
        }
      >
        {annotations.length === 0 ? (
          <Hint>Cliquez « + Placer » puis cliquez sur les pièces : chaque clic crée une bulle numérotée reliée à la pièce, qui suit l'éclaté.</Hint>
        ) : (
          <ul className="space-y-1">
            {annotations.map((a, i) => (
              <li key={a.id} className="group flex items-center gap-1.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-zinc-200 text-[10px] font-bold text-zinc-900">{i + 1}</span>
                <input
                  value={a.text}
                  onChange={(e) => st.set({ annotations: annotations.map((x) => (x.id === a.id ? { ...x, text: e.target.value } : x)) })}
                  className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1.5 py-1 text-xs text-zinc-200 hover:border-zinc-700 focus:border-zinc-600 focus:outline-none"
                />
                <button
                  title="Monter"
                  disabled={i === 0}
                  onClick={() => {
                    const n = [...annotations]
                    ;[n[i - 1], n[i]] = [n[i], n[i - 1]]
                    st.set({ annotations: n })
                  }}
                  className="px-0.5 text-xs text-zinc-600 opacity-0 transition group-hover:opacity-100 hover:text-zinc-50 disabled:invisible"
                >
                  ↑
                </button>
                <button
                  onClick={() => st.set({ annotations: annotations.filter((x) => x.id !== a.id) })}
                  className="px-1 text-xs text-zinc-600 opacity-0 transition group-hover:opacity-100 hover:text-red-400"
                  title="Supprimer"
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
        <Segmented<'labels' | 'numbers'>
          value={annotStyle.mode}
          options={[
            { value: 'labels', label: 'Bulle + texte' },
            { value: 'numbers', label: 'Bulles numérotées' },
          ]}
          onChange={(v) => setStyle({ mode: v, legend: v === 'numbers' ? true : annotStyle.legend })}
        />
        <Toggle label="Nomenclature (légende)" checked={annotStyle.legend} onChange={(v) => setStyle({ legend: v })} />
        {annotStyle.legend && (
          <Segmented<'tl' | 'tr' | 'bl' | 'br'>
            value={annotStyle.legendPos}
            options={[
              { value: 'tl', label: '↖' },
              { value: 'tr', label: '↗' },
              { value: 'bl', label: '↙' },
              { value: 'br', label: '↘' },
            ]}
            onChange={(v) => setStyle({ legendPos: v })}
          />
        )}
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-zinc-400">Encre</span>
          <div className="w-44">
            <Segmented<'dark' | 'light'>
              value={annotStyle.theme}
              options={[
                { value: 'dark', label: 'Sombre' },
                { value: 'light', label: 'Claire' },
              ]}
              onChange={(v) => setStyle({ theme: v })}
            />
          </div>
        </div>
        <Slider label="Taille" value={annotStyle.size} min={0.6} max={2} step={0.05} format={(v) => `× ${v.toFixed(2)}`} onChange={(v) => setStyle({ size: v })} />
      </Section>

      <Section title="Cotes" right={<Toggle label="" checked={dims.show} onChange={(v) => setDims({ show: v })} />}>
        {dims.show && (
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                ['height', 'Hauteur'],
                ['width', 'Largeur'],
                ['depth', 'Profondeur'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                onClick={() => setDims({ [k]: !dims[k] })}
                className={`rounded border py-1 text-[11px] ${dims[k] ? 'border-accent text-zinc-50' : 'border-zinc-800 text-zinc-500'}`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-zinc-400">Unité affichée</span>
          <div className="w-44">
            <Segmented<'mm' | 'cm' | 'm'>
              value={dims.unit}
              options={[
                { value: 'mm', label: 'mm' },
                { value: 'cm', label: 'cm' },
                { value: 'm', label: 'm' },
              ]}
              onChange={(v) => setDims({ unit: v })}
            />
          </div>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-xs text-zinc-400">Cotes libres ({measures.length})</span>
          <button
            onClick={() => mode('measure')}
            className={`rounded px-2 py-0.5 text-[11px] ${interaction === 'measure' ? 'bg-amber-400 text-zinc-900' : 'text-sky-300 hover:text-sky-200'}`}
          >
            {interaction === 'measure' ? 'Terminer' : '+ Coter 2 points'}
          </button>
        </div>
        {measures.length > 0 && (
          <button onClick={() => st.set({ measures: [] })} className="text-[11px] text-zinc-500 hover:text-red-400">
            Effacer les cotes libres
          </button>
        )}
        <Hint>
          Les dimensions s'appuient sur l'unité du fichier (onglet Scène). Les cotes sont masquées en vue éclatée : elles ne valent que pour le
          produit assemblé.
        </Hint>
      </Section>

      <FlowSection />

      <Section title="Échelle humaine" right={<Toggle label="" checked={scaleFigure.show} onChange={(v) => setFig({ show: v })} />}>
        {scaleFigure.show ? (
          <>
            <Slider
              label="Taille de la silhouette"
              value={scaleFigure.height}
              min={1500}
              max={2000}
              step={10}
              format={(v) => formatLength(v, 'm')}
              onChange={(v) => setFig({ height: v })}
            />
            <Segmented<'left' | 'right'>
              value={scaleFigure.side}
              options={[
                { value: 'left', label: 'À gauche' },
                { value: 'right', label: 'À droite' },
              ]}
              onChange={(v) => setFig({ side: v })}
            />
          </>
        ) : (
          <Hint>Une silhouette à l'échelle réelle à côté du produit, pour donner sa taille d'un coup d'œil (incluse dans les exports).</Hint>
        )}
      </Section>
    </>
  )
}

/* ================= Fluid flows ================= */

const FLOW_COLORS = ['#38bdf8', '#22c55e', '#f59e0b', '#ef4444', '#a855f7']

function FlowSection() {
  const flows = useStore((s) => s.flows)
  const editId = useStore((s) => s.flowEditId)
  const interaction = useStore((s) => s.interaction)
  const centred = useStore((s) => s.flowCentered)
  const set = useStore((s) => s.set)
  const [openId, setOpenId] = useState<string | null>(null)
  const editing = interaction === 'flow'

  const update = (id: string, patch: Partial<(typeof flows)[number]>) =>
    set({ flows: flows.map((f) => (f.id === id ? { ...f, ...patch } : f)) })
  const startNew = () => {
    const id = crypto.randomUUID()
    set({
      flows: [
        ...flows,
        {
          id,
          name: `Flux ${flows.length + 1}`,
          points: [],
          color: FLOW_COLORS[flows.length % FLOW_COLORS.length],
          speed: 1.2,
          diameter: 16,
          through: true,
          drip: false,
        },
      ],
      flowEditId: id,
      interaction: 'flow',
      pendingMeasure: null,
    })
    setOpenId(id)
  }

  return (
    <Section
      title={`Flux de fluide (${flows.length})`}
      right={
        editing ? (
          <button onClick={() => set({ interaction: 'select', flowEditId: null })} className="rounded bg-amber-400 px-2 py-0.5 text-[11px] text-zinc-900">
            Terminer le tracé
          </button>
        ) : (
          <button onClick={startNew} className="text-[11px] text-sky-300 hover:text-sky-200">
            + Nouveau flux
          </button>
        )
      }
    >
      {flows.length === 0 && (
        <Hint>
          Tracez le parcours d'un fluide en cliquant ses points dans l'ordre (entrée → sortie). Utilisez la coupe ou les rayons X pour
          atteindre les conduits internes. Le flux est animé dans les vidéos.
        </Hint>
      )}
      <Toggle label="Placer les points au cœur des tuyaux" checked={centred} onChange={(v) => set({ flowCentered: v })} />
      <ul className="space-y-1.5">
        {flows.map((f) => {
          const open = openId === f.id
          return (
            <li key={f.id} className={`rounded-md border ${editId === f.id && editing ? 'border-amber-400/60' : 'border-zinc-800'} bg-zinc-800/30`}>
              <div className="flex items-center gap-2 px-2 py-1.5">
                <input type="color" className="swatch h-5 w-6" value={f.color} onChange={(e) => update(f.id, { color: e.target.value })} />
                <input
                  value={f.name}
                  onChange={(e) => update(f.id, { name: e.target.value })}
                  className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 py-0.5 text-xs text-zinc-200 hover:border-zinc-700 focus:border-zinc-600 focus:outline-none"
                />
                <span className="text-[10px] text-zinc-500">{f.points.length} pts</span>
                <button onClick={() => setOpenId(open ? null : f.id)} className="px-1 text-xs text-zinc-400 hover:text-zinc-50" title="Réglages">
                  {open ? '▾' : '▸'}
                </button>
              </div>
              {open && (
                <div className="space-y-3 border-t border-zinc-800 px-2.5 py-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      onClick={() => set({ flowEditId: f.id, interaction: 'flow', pendingMeasure: null })}
                      className="rounded border border-zinc-700 px-2 py-1 text-[11px] text-zinc-200 hover:bg-zinc-800"
                    >
                      Ajouter des points
                    </button>
                    <button
                      disabled={!f.points.length}
                      onClick={() => update(f.id, { points: f.points.slice(0, -1) })}
                      className="rounded border border-zinc-700 px-2 py-1 text-[11px] text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
                    >
                      Retirer le dernier
                    </button>
                    <button
                      onClick={() => update(f.id, { points: [...f.points].reverse() })}
                      className="rounded border border-zinc-700 px-2 py-1 text-[11px] text-zinc-200 hover:bg-zinc-800"
                    >
                      Inverser le sens
                    </button>
                    <button
                      onClick={() => {
                        set({ flows: flows.filter((x) => x.id !== f.id), flowEditId: editId === f.id ? null : editId, interaction: editId === f.id ? 'select' : interaction })
                      }}
                      className="rounded border border-zinc-700 px-2 py-1 text-[11px] text-red-300 hover:bg-zinc-800"
                    >
                      Supprimer
                    </button>
                  </div>
                  <Slider label="Diamètre" value={f.diameter} min={2} max={120} step={1} format={(v) => `${v} mm`} onChange={(v) => update(f.id, { diameter: v })} />
                  <Slider label="Vitesse" value={f.speed} min={0} max={4} step={0.1} format={(v) => `× ${v.toFixed(1)}`} onChange={(v) => update(f.id, { speed: v })} />
                  <Toggle label="Visible à travers les pièces" checked={f.through} onChange={(v) => update(f.id, { through: v })} />
                  <Toggle label="Goutte-à-goutte en sortie" checked={f.drip} onChange={(v) => update(f.id, { drip: v })} />
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </Section>
  )
}

/* ================= Export: A3 board, web viewer, Twinmotion ================= */

function BoardSection() {
  const board = useStore((s) => s.board)
  const views = useStore((s) => s.views)
  const set = useStore((s) => s.set)
  const [busy, setBusy] = useState(false)
  const upd = (p: Partial<typeof board>) => set({ board: { ...board, ...p } })
  const field = (label: string, key: 'title' | 'subtitle' | 'author', placeholder: string) => (
    <label className="block text-xs text-zinc-400">
      {label}
      <input
        value={board[key]}
        placeholder={placeholder}
        onChange={(e) => upd({ [key]: e.target.value })}
        className="mt-1 w-full rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600"
      />
    </label>
  )
  return (
    <Section title="Planche A3 (PDF)">
      {field('Titre', 'title', 'Nom du modèle par défaut')}
      {field('Sous-titre / client', 'subtitle', 'ex. Présentation client — gamme 2027')}
      {field('Auteur', 'author', 'ex. Studio de design')}
      <label className="block text-xs text-zinc-400">
        Vue principale
        <select
          value={board.mainView}
          onChange={(e) => upd({ mainView: e.target.value })}
          className="mt-1 w-full rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1 text-xs text-zinc-100"
        >
          <option value="">Vue actuelle</option>
          {views.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </select>
      </label>
      <Toggle label="Vue éclatée" checked={board.exploded} onChange={(v) => upd({ exploded: v })} />
      <Toggle label="Coupe" checked={board.section} onChange={(v) => upd({ section: v })} />
      <button
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          await exportBoard()
          setBusy(false)
        }}
        className="w-full rounded-md bg-accent-strong py-2 text-sm font-medium text-white shadow transition hover:bg-sky-400 disabled:opacity-50"
      >
        {busy ? 'Génération…' : 'Générer la planche PDF'}
      </button>
      <Hint>
        Vue d'ensemble, éclaté et coupe rendus depuis la direction de la caméra, avec un cartouche : nomenclature (vos annotations), matériaux
        et finitions RAL, encombrement. Sans coupe réglée, une coupe hachurée par défaut est utilisée.
      </Hint>
    </Section>
  )
}

function ShareSection() {
  const [flows, setFlows] = useState(true)
  const hasFlows = useStore((s) => s.flows.length > 0)
  const [busy, setBusy] = useState<'' | 'viewer' | 'glb'>('')
  const run = async (k: 'viewer' | 'glb', fn: () => Promise<void>) => {
    setBusy(k)
    await fn()
    setBusy('')
  }
  return (
    <>
      <Section title="Visionneuse web à partager">
        <button
          disabled={!!busy}
          onClick={() => run('viewer', exportViewer)}
          className="w-full rounded-md border border-zinc-700 py-2 text-sm text-zinc-100 transition hover:bg-zinc-800 disabled:opacity-50"
        >
          {busy === 'viewer' ? 'Export…' : 'Exporter la visionneuse (.html)'}
        </button>
        <Hint>
          Un seul fichier à envoyer par mail ou à mettre en ligne : votre client fait tourner le produit, ouvre la vue éclatée et lit les
          annotations, sans rien installer (connexion internet requise pour charger le moteur 3D).
        </Hint>
      </Section>
      <Section title="Vers Twinmotion (GLB)">
        {hasFlows && <Toggle label="Inclure les flux (tubes)" checked={flows} onChange={setFlows} />}
        <button
          disabled={!!busy}
          onClick={() => run('glb', () => exportGLB(flows))}
          className="w-full rounded-md border border-zinc-700 py-2 text-sm text-zinc-100 transition hover:bg-zinc-800 disabled:opacity-50"
        >
          {busy === 'glb' ? 'Export…' : "Exporter l'état actuel (.glb)"}
        </button>
        <Hint>
          Exporte le modèle tel qu'affiché (éclatement, pièces masquées, variante et matériaux) à l'échelle réelle en mètres. Dans Twinmotion :
          Importer → fichier .glb, puis mise en situation, végétation et rendu.
        </Hint>
      </Section>
    </>
  )
}
