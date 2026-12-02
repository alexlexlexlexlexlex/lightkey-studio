import * as THREE from 'three'
import { Component, Fragment, lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Canvas, createPortal, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { ContactShadows, Environment, Lightformer, OrbitControls, Outlines, TransformControls } from '@react-three/drei'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import { focalToFov, fovToFocal, useStore, viewportApi } from '../store'
import { applyPresetToPart, importFiles } from '../lib/actions'
import { cadImportRunning, cancelCadImport } from '../lib/model'
import { PRESET_BY_ID, type PresetId } from '../lib/materials'
import { applyExplode, buildUnits } from '../lib/explode'
import { attachScene, HELPER_LAYER, partSectionMode, plane, setHatchScale, syncSection, updatePlane } from '../lib/section'
import { cancelExport, cropRect, fitDistance } from '../lib/render'
import { scheduleAutosave } from '../lib/project'
import { applyDisplay, setLineResolution, setLineWidth } from '../lib/display'
import { drawOverlay, realScale, visibleBox } from '../lib/overlay'
import { contentOf, isShown, meshesUnder, nodeIndex, stableNodes } from '../lib/nodes'
import { findNode, selectedMeshes, selectedRoots, translationSnap } from '../lib/selection'
import { refreshRest } from '../lib/explode'
import ContextMenu, { PatternDialog } from './ContextMenu'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Anchor, Flow } from '../store'
import { centreInPart, flowClock, flowGeometry, flowMaterial, flowPoints } from '../lib/flows'
import { defaultLabelSize, syncLabels } from '../lib/labels'
import { applyLibMaterial } from '../lib/library'
import { fmtNumber, t } from '../i18n'
import { dirFrom, ENV_RADIUS, placeHighlight, RIGS } from '../lib/lighting'
import { focusDistance, installLensShift, setLensShift } from '../lib/post'
import { GroundReflection, PostRenderer, SceneLights } from './Lights'
import PhotoOverlay from './PhotoOverlay'
import { useDialog, ViewportErrorBoundary } from './Dialogs'
import { photoEnvironment } from '../lib/photo'

export const MATERIAL_MIME = 'application/x-lightkey-material'

export default function Viewport() {
  useStore((s) => s.ui.lang)
  const [fileDrag, setFileDrag] = useState(false)
  const loading = useStore((s) => s.loading)
  const hovered = useStore((s) => s.parts.find((p) => p.id === s.hoveredId)?.name)
  const dropTarget = useStore((s) => s.parts.find((p) => p.id === s.dropTargetId)?.name)
  const set = useStore((s) => s.set)
  const ref = useRef<HTMLDivElement>(null)
  const rightDown = useRef<{ x: number; y: number } | null>(null)
  // remounting the canvas creates a new WebGL context (after a crash or a context that never came back)
  const [canvasKey, setCanvasKey] = useState(0)
  const gpuLost = useStore((s) => s.gpuLost)
  const [lostLong, setLostLong] = useState(false)
  useEffect(() => {
    if (!gpuLost) return setLostLong(false)
    const id = setTimeout(() => setLostLong(true), 4000)
    return () => clearTimeout(id)
  }, [gpuLost])
  const relaunch = () => {
    useStore.getState().set({ gpuLost: false, gpuEpoch: useStore.getState().gpuEpoch + 1 })
    void import('../lib/final').then((m) => m.resetTracer())
    setCanvasKey((k) => k + 1)
  }

  const onDragOver = (e: React.DragEvent) => {
    const types = Array.from(e.dataTransfer.types)
    if (types.includes(MATERIAL_MIME)) {
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
      const id = viewportApi.pickAt?.(e.clientX, e.clientY)?.id ?? null
      if (useStore.getState().dropTargetId !== id) set({ dropTargetId: id })
    } else if (types.includes('Files')) {
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
      if (!fileDrag) setFileDrag(true)
    }
  }
  const onDragLeave = (e: React.DragEvent) => {
    if (ref.current?.contains(e.relatedTarget as Node)) return
    setFileDrag(false)
    set({ dropTargetId: null })
  }
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setFileDrag(false)
    const presetId = e.dataTransfer.getData(MATERIAL_MIME) as PresetId
    if (presetId) {
      const part = viewportApi.pickAt?.(e.clientX, e.clientY)
      set({ dropTargetId: null })
      if (part) {
        // project-library materials are dragged as "lib:<id>"
        const lib = presetId.startsWith('lib:') ? useStore.getState().matLib.find((x) => `lib:${x.id}` === presetId) : null
        if (lib) applyLibMaterial(lib.id, [part.mesh])
        else if (PRESET_BY_ID[presetId]) applyPresetToPart(part.id, presetId)
        else return
        useStore.getState().select([part.id])
        useStore.getState().notify('info', `${lib ? lib.name : t(PRESET_BY_ID[presetId].name)} → ${part.name}`)
      }
      return
    }
    if (e.dataTransfer.files.length) importFiles(Array.from(e.dataTransfer.files))
  }

  return (
    <div
      ref={ref}
      className="relative min-w-0 flex-1 overflow-hidden bg-zinc-900"
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onPointerDownCapture={(e) => {
        if (e.button === 2) rightDown.current = { x: e.clientX, y: e.clientY }
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        const d = rightDown.current
        // a right-drag pans the camera: only a still right click opens the menu
        if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) return
        const st = useStore.getState()
        if (st.interaction !== 'select' || st.exporting) return
        const part = viewportApi.pickAt?.(e.clientX, e.clientY) ?? null
        if (part && !st.selection.includes(part.id)) st.select([part.id])
        const r = ref.current!.getBoundingClientRect()
        const x = Math.min(e.clientX - r.left, r.width - 240)
        const y = Math.min(e.clientY - r.top, r.height - 380)
        set({ contextMenu: { x: Math.max(4, x), y: Math.max(4, y), nodeId: part ? part.id : null } })
      }}
    >
      <ViewportErrorBoundary key={canvasKey} onRetry={relaunch}>
      <Canvas
        camera={{ position: [3.4, 2.4, 4.6], fov: focalToFov(50), near: 0.05, far: 200 }}
        dpr={[1, 1.5]}
        frameloop="demand"
        gl={{ antialias: true, stencil: true }}
        onCreated={({ gl }) => {
          gl.localClippingEnabled = true
          gl.shadowMap.enabled = true
          gl.shadowMap.type = THREE.PCFSoftShadowMap
          // GPU reset (driver timeout, sleep, graphics switch): stop drawing and wait for the context
          gl.domElement.addEventListener('webglcontextlost', (e) => {
            e.preventDefault() // lets the browser restore it
            useStore.getState().set({ gpuLost: true })
          })
          // after a GPU reset rebuild what lived only on the GPU
          gl.domElement.addEventListener('webglcontextrestored', () => {
            const st = useStore.getState()
            st.set({ gpuEpoch: st.gpuEpoch + 1, gpuLost: false })
            viewportApi.invalidate?.()
            st.bump()
            void import('../lib/final').then((m) => m.resetTracer())
            st.notify('info', t('Le processeur graphique a été réinitialisé : l’éclairage a été reconstruit.'))
          })
        }}
        onPointerMissed={(e) => {
          if (e.type === 'click' && !(e.ctrlKey || e.shiftKey || e.metaKey)) useStore.getState().select([])
        }}
      >
        <SceneBridge />
        <TechSync />
        <LabelsSync />
        <Background />
        <EnvironmentLayer />
        <ModelLayer />
        <GroundShadow />
        <PhotoSync />
        <GroundReflection />
        <SceneLights />
        <PostRenderer />
        <ScaleFigure />
        <Flows />
        <OverlayPainter />
        <Gizmo />
        <HudMeter />
        <OrbitControls makeDefault enableDamping dampingFactor={0.08} minDistance={0.05} maxDistance={5000} onEnd={scheduleAutosave} />
      </Canvas>
      </ViewportErrorBoundary>
      {gpuLost && (
        <div role="alert" className="absolute inset-0 z-20 flex items-center justify-center bg-zinc-950/70 p-6">
          <div className="max-w-sm rounded-xl bg-zinc-900/95 p-5 text-center shadow-2xl ring-1 ring-white/10">
            <p className="mb-3 text-sm text-zinc-200">{t('Affichage 3D interrompu par la carte graphique (veille, changement de carte ou pilote redémarré). Votre travail est intact.')}</p>
            {lostLong ? (
              <button className="rounded-md bg-accent-strong px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-400" onClick={relaunch}>
                {t('Relancer l’affichage')}
              </button>
            ) : (
              <p className="text-xs text-zinc-400">{t('Reprise en cours…')}</p>
            )}
          </div>
        </div>
      )}

      <canvas
        ref={(c) => {
          viewportApi.overlay = c
        }}
        className="pointer-events-none absolute inset-0 h-full w-full"
      />
      <CropOverlay />
      <PhotoOverlay />
      <FinalBadge />
      <InteractionHint />
      <div
        ref={(d) => {
          hudEl = d
        }}
        className="pointer-events-none absolute right-3 top-3 hidden rounded-md bg-black/55 px-2.5 py-1.5 font-mono text-[11px] leading-4 text-zinc-200 backdrop-blur"
      />
      <ContextMenu />
      <PatternDialog />

      <ViewHint />
      {(hovered || dropTarget) && (
        <div className="keep-dark pointer-events-none absolute bottom-3 left-3 rounded-md bg-black/55 px-2.5 py-1 text-xs text-zinc-100 backdrop-blur">
          {dropTarget ? (
            <>
              {t("Appliquer sur")}{' '}<b className="text-amber-300">{dropTarget}</b>
            </>
          ) : (
            hovered
          )}
        </div>
      )}

      {fileDrag && (
        <div className="pointer-events-none absolute inset-3 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-accent bg-sky-950/60 text-center backdrop-blur-sm">
          <div className="text-lg font-semibold text-white">{t("Déposez votre fichier")}</div>
          <div className="text-sm text-sky-100/80">{t("CAO .step · .iges (Fusion 360, SolidWorks)")}</div>
          <div className="text-sm text-sky-100/80">{t("Maillages .glb · .gltf · .obj (avec .bin, .mtl, textures)")}</div>
          <div className="text-sm text-sky-100/80">{t("HDRI .hdr · .exr — ou projet .lightkey")}</div>
        </div>
      )}
      {loading && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/40 backdrop-blur-sm" role="status" aria-live="polite">
          <div className="flex items-center gap-3 rounded-lg bg-zinc-900/90 px-4 py-3 text-sm text-zinc-100 shadow-xl">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-zinc-600 border-t-accent" />
            {t("Chargement…")}
            {cadImportRunning() && (
              <button className="ml-2 rounded-md border border-zinc-600 px-2 py-0.5 text-xs hover:bg-zinc-800" onClick={cancelCadImport}>
                {t('Annuler')}
              </button>
            )}
          </div>
        </div>
      )}
      <EnvBadge />
      <ExportOverlay />
    </div>
  )
}

/* ---------------- Overlays ---------------- */

function InteractionHint() {
  useStore((s) => s.ui.lang)
  const mode = useStore((s) => s.interaction)
  const pending = useStore((s) => s.pendingMeasure)
  if (mode === 'select') return null
  const text =
    mode === 'vanish'
      ? t('Alignez les lignes rouges sur une direction du sol, les bleues sur la direction perpendiculaire, le point vert au pied du produit')
      : mode === 'shadowdir'
      ? t('Tracez une ombre de la photo, du pied de l’objet vers le bout de l’ombre')
      : mode === 'pickcolor'
      ? t('Cliquez dans la photo sur une zone éclairée pour prendre la couleur de la lumière')
      : mode === 'region'
      ? t('Tracez le rectangle à rendre')
      : mode === 'highlight'
      ? t('Cliquez sur la pièce là où le reflet de la lumière doit apparaître')
      : mode === 'focus'
      ? t('Cliquez sur le point à mettre au net')
      : mode === 'label'
      ? t("Cliquez sur une pièce pour placer l'étiquette")
      : mode === 'flow'
      ? t("Cliquez les points du parcours de l'eau, dans l'ordre (entrée → sortie)")
      : mode === 'annotate'
      ? t('Cliquez sur une pièce pour placer une annotation')
      : pending
        ? t('Cliquez le second point de la cote')
        : t('Cliquez le premier point de la cote')
  return (
    <div className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-full bg-amber-400 px-3 py-1 text-xs font-medium text-zinc-900 shadow-lg">
      {text} · <span className="opacity-70">{t("Échap pour terminer")}</span>
    </div>
  )
}

function CropOverlay() {
  const aspect = useStore((s) => s.aspect)
  const vp = useStore((s) => s.viewportSize)
  const region = useStore((s) => s.region)
  const interaction = useStore((s) => s.interaction)
  if (!vp.w) return null
  const r = cropRect(vp.w, vp.h, aspect)
  const regionBox = region && (
    <div
      className="pointer-events-none absolute border-2 border-dashed border-amber-400"
      style={{ left: r.x + region.x * r.w, top: r.y + region.y * r.h, width: region.w * r.w, height: region.h * r.h }}
    >
      <span className="absolute -top-5 left-0 rounded bg-amber-400 px-1 text-[10px] font-medium text-zinc-900">{t('Zone de rendu')}</span>
    </div>
  )
  const selector = interaction === 'region' && <RegionSelector frame={r} />
  if (aspect === 'view')
    return (
      <>
        {regionBox}
        {selector}
      </>
    )
  const shade = 'absolute bg-black/55'
  return (
    <>
    {regionBox}
    {selector}
    <div className="pointer-events-none absolute inset-0">
      <div className={shade} style={{ left: 0, top: 0, width: vp.w, height: r.y }} />
      <div className={shade} style={{ left: 0, top: r.y + r.h, width: vp.w, height: vp.h - r.y - r.h }} />
      <div className={shade} style={{ left: 0, top: r.y, width: r.x, height: r.h }} />
      <div className={shade} style={{ left: r.x + r.w, top: r.y, width: vp.w - r.x - r.w, height: r.h }} />
      <div className="absolute border border-white/60" style={{ left: r.x, top: r.y, width: r.w, height: r.h }}>
        {/* rule-of-thirds guides */}
        <div className="absolute inset-y-0 left-1/3 border-l border-white/15" />
        <div className="absolute inset-y-0 left-2/3 border-l border-white/15" />
        <div className="absolute inset-x-0 top-1/3 border-t border-white/15" />
        <div className="absolute inset-x-0 top-2/3 border-t border-white/15" />
      </div>
    </div>
    </>
  )
}

/** Drag a rectangle to render only that part of the export frame. */
function RegionSelector({ frame }: { frame: { x: number; y: number; w: number; h: number } }) {
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  const rel = (e: React.PointerEvent) => {
    const b = (e.currentTarget as HTMLElement).getBoundingClientRect()
    return { x: e.clientX - b.left, y: e.clientY - b.top }
  }
  const rect = drag && {
    x: Math.min(drag.x0, drag.x1),
    y: Math.min(drag.y0, drag.y1),
    w: Math.abs(drag.x1 - drag.x0),
    h: Math.abs(drag.y1 - drag.y0),
  }
  return (
    <div
      className="absolute inset-0 z-10 cursor-crosshair"
      onPointerDown={(e) => {
        const p = rel(e)
        ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
        setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y })
      }}
      onPointerMove={(e) => drag && setDrag({ ...drag, x1: rel(e).x, y1: rel(e).y })}
      onPointerUp={() => {
        if (rect && rect.w > 8 && rect.h > 8) {
          // clamp to the frame and store as fractions of it
          const x0 = Math.max(frame.x, rect.x)
          const y0 = Math.max(frame.y, rect.y)
          const x1 = Math.min(frame.x + frame.w, rect.x + rect.w)
          const y1 = Math.min(frame.y + frame.h, rect.y + rect.h)
          if (x1 - x0 > 4 && y1 - y0 > 4)
            useStore.getState().set({ region: { x: (x0 - frame.x) / frame.w, y: (y0 - frame.y) / frame.h, w: (x1 - x0) / frame.w, h: (y1 - y0) / frame.h } })
        }
        setDrag(null)
        useStore.getState().set({ interaction: 'select' })
      }}
    >
      {rect && <div className="absolute border-2 border-dashed border-amber-300 bg-amber-300/10" style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }} />}
    </div>
  )
}

/** Progress of the live final-quality preview. */
/** Help bubble at the top of the view (hidden while a tool shows its own instructions). */
function ViewHint() {
  useStore((s) => s.ui.lang)
  const mode = useStore((s) => s.interaction)
  if (mode !== 'select') return null
  return (
    <div className="keep-dark pointer-events-none absolute left-3 top-3 max-w-[calc(100%-1.5rem)] rounded-md bg-black/55 px-2.5 py-1.5 text-[11px] text-zinc-200 backdrop-blur">
      {t("Clic : sélectionner · Glisser un matériau sur une pièce ·")} <kbd className="text-zinc-50">F</kbd> {t("recadrer")}
    </div>
  )
}

/** The outdoor environment is downloading. */
function EnvBadge() {
  useStore((s) => s.ui.lang)
  const on = useStore((s) => s.envLoading)
  if (!on) return null
  return (
    <div role="status" className="keep-dark absolute right-3 top-3 z-10 flex items-center gap-2 rounded-full bg-zinc-900/85 px-3 py-1 text-[11px] text-zinc-200 shadow-lg ring-1 ring-white/10">
      <span className="h-3 w-3 animate-spin rounded-full border-2 border-zinc-600 border-t-accent" />
      {t('Chargement de l’environnement…')}
    </div>
  )
}

function FinalBadge() {
  useStore((s) => s.ui.lang)
  const on = useStore((s) => s.finalPreview)
  const status = useStore((s) => s.finalStatus)
  const set = useStore((s) => s.set)
  if (!on) return null
  const pct = status ? Math.min(100, Math.round((status.samples / status.target) * 100)) : 0
  return (
    <div className="absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full bg-zinc-900/85 px-3 py-1 text-[11px] text-zinc-200 shadow-lg ring-1 ring-white/10">
      <span className="h-2 w-2 rounded-full bg-amber-400" />
      {status ? t('Qualité finale : {n} / {m} échantillons', { n: status.samples, m: status.target }) : t('Qualité finale : préparation…')}
      <span className="h-1 w-16 overflow-hidden rounded-full bg-zinc-700">
        <span className="block h-full bg-amber-400" style={{ width: `${pct}%` }} />
      </span>
      <button className="text-zinc-400 hover:text-zinc-50" onClick={() => set({ finalPreview: false })} title={t('Arrêter l’aperçu')}>
        ×
      </button>
    </div>
  )
}

function ExportOverlay() {
  useStore((s) => s.ui.lang)
  const p = useStore((s) => s.exporting)
  return p ? <ExportProgressDialog p={p} /> : null
}

/** Export in progress: modal (focus on Cancel, Esc cancels), progress announced to assistive tech. */
function ExportProgressDialog({ p }: { p: NonNullable<ReturnType<typeof useStore.getState>['exporting']> }) {
  const ref = useRef<HTMLDivElement>(null)
  useDialog(ref, cancelExport)
  // long exports (final renders, videos, batches): a mini-game keeps you company
  const gameOn = useStore((s) => s.ui.exportGame !== false)
  const [long, setLong] = useState(false)
  useEffect(() => {
    const id = setTimeout(() => setLong(true), 2500)
    return () => clearTimeout(id)
  }, [])
  const pct = Math.round((p.done / p.total) * 100)
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div ref={ref} role="dialog" aria-modal="true" aria-busy="true" aria-label={p.label} className={`${long && gameOn ? 'w-[26rem]' : 'w-80'} max-w-[calc(100%-2rem)] rounded-xl bg-zinc-900 p-5 shadow-2xl ring-1 ring-white/10`}>
        <div className="mb-1 text-sm font-medium text-zinc-100">{p.label}</div>
        <div className="mb-3 text-xs tabular-nums text-zinc-400">
          {p.unit ?? t('Image')} {Math.floor(p.done)} / {p.total} · {pct}%
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={p.label}>
          <div className="h-full bg-accent transition-[width]" style={{ width: `${pct}%` }} />
        </div>
        {long && gameOn && (
          <Suspense fallback={null}>
            <ExportGame />
          </Suspense>
        )}
        <button onClick={cancelExport} className="mt-4 w-full rounded-md border border-zinc-700 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800">
          {t("Annuler")} <span className="text-zinc-500">({t('Échap')})</span>
        </button>
      </div>
    </div>
  )
}

const ExportGame = lazy(() => import('./ExportGame'))

/* ---------------- Scene pieces ---------------- */

const TONE: Record<string, THREE.ToneMapping> = {
  aces: THREE.ACESFilmicToneMapping,
  agx: THREE.AgXToneMapping,
  neutral: THREE.NeutralToneMapping,
}

const VIEW_DIR = new THREE.Vector3(0.62, 0.36, 0.86).normalize()

function SceneBridge() {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const size = useThree((s) => s.size)
  const controls = useThree((s) => s.controls) as OrbitControlsImpl | null
  const setFrameloop = useThree((s) => s.setFrameloop)
  const invalidate = useThree((s) => s.invalidate)
  const toneMapping = useStore((s) => s.toneMapping)
  const model = useStore((s) => s.model)
  const focal = useStore((s) => s.focal)
  const tween = useRef<{ p0: THREE.Vector3; p1: THREE.Vector3; t0: THREE.Vector3; t1: THREE.Vector3; f0: number; f1: number; k: number } | null>(null)
  const skipDolly = useRef(false)
  const radius = useRef(2)
  const frameCount = useRef(0)

  useEffect(() => {
    gl.toneMapping = TONE[toneMapping]
  }, [gl, toneMapping])

  // on-demand rendering: any change in the app state asks for a frame
  useEffect(() => {
    viewportApi.invalidate = () => invalidate()
    const off = useStore.subscribe(() => invalidate())
    return () => {
      off()
      viewportApi.invalidate = undefined
    }
  }, [invalidate])

  useEffect(() => {
    useStore.getState().set({ viewportSize: { w: size.width, h: size.height } })
    const db = gl.getDrawingBufferSize(new THREE.Vector2())
    setLineResolution(db.x, db.y, gl.getPixelRatio())
    // panels shown / hidden, window resized: redraw at the new size right away
    invalidate()
    const id = requestAnimationFrame(() => invalidate())
    const id2 = setTimeout(() => invalidate(), 150)
    return () => {
      cancelAnimationFrame(id)
      clearTimeout(id2)
    }
  }, [size.width, size.height, gl, invalidate])

  const lensShift = useStore((s) => s.lensShift)
  useEffect(() => {
    installLensShift(camera)
    setLensShift(camera, lensShift.x, lensShift.y)
  }, [camera, lensShift.x, lensShift.y])

  useEffect(() => {
    camera.layers.enable(HELPER_LAYER) // section caps live on layer 1 (hidden from contact shadows)
    attachScene(scene)
    setHatchScale(gl.getPixelRatio())
  }, [camera, scene, gl])

  useEffect(() => {
    viewportApi.ctx = { gl, scene, camera, controls, setFrameloop }
    const raycaster = new THREE.Raycaster()

    viewportApi.pickAt = (x, y) => {
      const { model, parts } = useStore.getState()
      if (!model) return null
      const rect = gl.domElement.getBoundingClientRect()
      const ndc = new THREE.Vector2(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1)
      raycaster.setFromCamera(ndc, camera)
      const byId = new Map(parts.map((p) => [p.id, p]))
      const { section } = useStore.getState()
      for (const hit of raycaster.intersectObject(model, true)) {
        const p = byId.get(hit.object.uuid)
        if (!p || !isShown(p.mesh) || p.mesh.userData.ghost) continue
        // ignore the half that the section plane removed
        if (section.enabled && partSectionMode(p.mesh) !== 'exclude' && plane.distanceToPoint(hit.point) < 0) continue
        return p
      }
      return null
    }

    viewportApi.goTo = (position, target, fov, instant) => {
      const f1 = fov ?? camera.fov
      if (instant || !controls) {
        camera.position.copy(position)
        camera.fov = f1
        camera.updateProjectionMatrix()
        if (controls) {
          controls.target.copy(target)
          controls.update()
        } else camera.lookAt(target)
        invalidate()
      } else {
        invalidate()
        tween.current = {
          p0: camera.position.clone(),
          p1: position.clone(),
          t0: controls.target.clone(),
          t1: target.clone(),
          f0: camera.fov,
          f1,
          k: 0,
        }
      }
      const focal = Math.round(fovToFocal(f1))
      if (focal !== useStore.getState().focal) {
        skipDolly.current = true
        useStore.getState().set({ focal })
      }
    }

    viewportApi.frame = (wanted, instant) => {
      if (wanted) return frameAlong(wanted.clone().normalize(), instant)
      const dir = controls ? camera.position.clone().sub(controls.target).normalize() : VIEW_DIR.clone()
      frameAlong(dir.lengthSq() > 0 ? dir : VIEW_DIR.clone(), instant)
    }
  }, [gl, scene, camera, controls, setFrameloop, invalidate])

  // Frame each newly loaded model, or restore a saved camera
  useEffect(() => {
    if (!model || !controls) return
    const sphere = new THREE.Box3().setFromObject(model).getBoundingSphere(new THREE.Sphere())
    radius.current = sphere.radius
    const pending = viewportApi.pendingCamera
    if (pending) {
      viewportApi.pendingCamera = undefined
      viewportApi.goTo?.(pending.position, pending.target, pending.fov, true)
    } else frameAlong(VIEW_DIR.clone(), true)
  }, [model, controls])

  // Exploded view: when the parts spread out of the frame, step back so they stay visible
  const explodeAmount = useStore((s) => s.explode.amount)
  const lastAmount = useRef(explodeAmount)
  useEffect(() => {
    const grew = explodeAmount > lastAmount.current
    lastAmount.current = explodeAmount
    const st = useStore.getState()
    if (!grew || !controls || !st.model || st.exporting || tween.current) return
    const sphere = visibleBox().getBoundingSphere(new THREE.Sphere())
    if (sphere.isEmpty()) return
    const crop = cropRect(size.width, size.height, st.aspect)
    // the camera aims at its target, not at the parts' centre: that offset counts too
    const reach = sphere.radius + sphere.center.distanceTo(controls.target)
    const need = fitDistance(reach, camera.fov, crop, size.width, size.height, 1.03)
    const off = camera.position.clone().sub(controls.target)
    if (off.length() < need) {
      off.setLength(need)
      camera.position.copy(controls.target).add(off)
      controls.update()
      invalidate()
    }
  }, [explodeAmount, camera, controls, size.width, size.height, invalidate])

  // Focal change: dolly so the subject keeps the same size on screen (pseudo-orthographic at long focals)
  useEffect(() => {
    if (skipDolly.current) {
      skipDolly.current = false
      return
    }
    const newFov = focalToFov(focal)
    if (Math.abs(newFov - camera.fov) < 1e-4) return
    const target = controls ? controls.target : new THREE.Vector3()
    const off = camera.position.clone().sub(target)
    const k = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / Math.tan(THREE.MathUtils.degToRad(newFov) / 2)
    camera.position.copy(target).add(off.multiplyScalar(k))
    camera.fov = newFov
    camera.updateProjectionMatrix()
    controls?.update()
    scheduleAutosave()
  }, [focal, camera, controls])

  useFrame((_, dt) => {
    const tw = tween.current
    if (tw) invalidate() // keep frames coming until the camera move ends
    if (tw && controls) {
      tw.k = Math.min(1, tw.k + dt / 0.6)
      const e = 1 - Math.pow(1 - tw.k, 3)
      camera.position.lerpVectors(tw.p0, tw.p1, e)
      controls.target.lerpVectors(tw.t0, tw.t1, e)
      camera.fov = tw.f0 + (tw.f1 - tw.f0) * e
      camera.updateProjectionMatrix()
      if (tw.k >= 1) {
        tween.current = null
        scheduleAutosave()
      }
    }
    // keep depth precision good from macro to pseudo-orthographic focals:
    // the depth window hugs the model (re-measured regularly: explode changes its extent)
    if (++frameCount.current % 15 === 0) {
      const m = useStore.getState().model
      if (m) radius.current = new THREE.Box3().setFromObject(m).getBoundingSphere(new THREE.Sphere()).radius
    }
    const dist = controls ? camera.position.distanceTo(controls.target) : camera.position.length()
    const r = radius.current * 1.5 + 0.5
    const near = Math.max(dist * 0.002, dist - r * 2)
    const far = dist + r * 4
    if (Math.abs(camera.near - near) > r * 0.01 || Math.abs(camera.far - far) > r * 0.01) {
      camera.near = near
      camera.far = far
      camera.updateProjectionMatrix()
    }
  })

  function frameAlong(dir: THREE.Vector3, instant = false) {
    const { model } = useStore.getState()
    if (!model) return
    const box = visibleBox()
    if (box.isEmpty()) box.setFromObject(model)
    for (const o of viewportApi.frameExtras ?? []) if (o.visible) box.expandByObject(o)
    const sphere = box.getBoundingSphere(new THREE.Sphere())
    // fit the export frame (crop), not only the window: what is framed is what gets exported
    const { viewportSize: vp, aspect } = useStore.getState()
    const w = vp.w || size.width
    const h = vp.h || size.height
    const dist = fitDistance(sphere.radius, camera.fov, cropRect(w, h, aspect), w, h, 1.05)
    viewportApi.goTo?.(sphere.center.clone().addScaledVector(dir, dist), sphere.center, camera.fov, instant)
  }

  return null
}

/** Keeps the exploded view and the cross-section in sync with the store. */
/** Photo integration: the product's rotation on the photo's ground. */
function PhotoSync() {
  const model = useStore((s) => s.model)
  const rotation = useStore((s) => s.photoMatch.rotation)
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    if (!model) return
    model.rotation.y = THREE.MathUtils.degToRad(rotation)
    model.updateMatrixWorld(true)
    invalidate()
  }, [model, rotation, invalidate])
  return null
}

/** Rebuilds the labels (decals) when they, the parts or the display change. */
function LabelsSync() {
  const model = useStore((s) => s.model)
  const parts = useStore((s) => s.parts)
  const labels = useStore((s) => s.labels)
  const matVersion = useStore((s) => s.matVersion)
  const assetVersion = useStore((s) => s.assetVersion)
  const renderStyle = useStore((s) => s.renderStyle)
  const xrayOpacity = useStore((s) => s.xrayOpacity)
  const fileUnit = useStore((s) => s.fileUnit)
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    syncLabels()
    invalidate()
  }, [model, parts, labels, matVersion, assetVersion, renderStyle, xrayOpacity, fileUnit, invalidate])
  return null
}

function TechSync() {
  const model = useStore((s) => s.model)
  const parts = useStore((s) => s.parts)
  const matVersion = useStore((s) => s.matVersion)
  const explode = useStore((s) => s.explode)
  const section = useStore((s) => s.section)

  // structure: rebuild units (resets to rest, measures rest bbox)
  useEffect(() => {
    buildUnits(model, parts, explode.level)
    const s = useStore.getState()
    applyExplode(s.explode)
    syncSection(parts, s.section)
  }, [model, parts, explode.level])

  useEffect(() => {
    applyExplode(explode)
  }, [explode.amount, explode.strength, explode.mode, matVersion]) // eslint-disable-line react-hooks/exhaustive-deps

  const renderStyle = useStore((s) => s.renderStyle)
  const xrayOpacity = useStore((s) => s.xrayOpacity)
  const lineWidth = useStore((s) => s.lineWidth)
  const isolated = useStore((s) => s.isolated)
  useEffect(() => {
    const ids = new Set(parts.map((p) => p.id))
    let iso: Set<string> | null = null
    if (isolated && model) {
      iso = new Set()
      for (const id of isolated) {
        const n = model.getObjectByProperty('uuid', id)
        if (n) meshesUnder(n, ids).forEach((m) => iso!.add(m.uuid))
      }
    }
    applyDisplay(parts, { style: renderStyle, xrayOpacity, isolated: iso, nodes: model ? stableNodes(model) : [] })
    syncSection(parts, useStore.getState().section)
  }, [parts, section.enabled, section.fill, section.fillColor, matVersion, renderStyle, xrayOpacity, isolated]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => setLineWidth(lineWidth), [lineWidth])

  useEffect(() => {
    if (section.enabled) updatePlane(section)
  }, [section.axis, section.position, section.flip, section.enabled]) // eslint-disable-line react-hooks/exhaustive-deps

  return null
}

/**
 * Solid background colour. Enforced every frame: <Environment> restores the previous
 * scene.background in its cleanup, which would otherwise wipe a colour set at the same time.
 */
function Background() {
  const show = useStore((s) => s.showEnvBackground)
  const color = useStore((s) => s.bgColor)
  const scene = useThree((s) => s.scene)
  const col = useMemo(() => new THREE.Color(color), [color])
  useFrame(() => {
    if (!show && scene.background !== col) scene.background = col
  })
  useEffect(() => {
    if (show && scene.background === col) scene.background = null
  }, [show, col, scene])
  return null
}

function EnvironmentLayer() {
  const envId = useStore((s) => s.envId)
  const customHdr = useStore((s) => s.customHdr)
  const intensity = useStore((s) => s.envIntensity)
  const rotation = useStore((s) => s.envRotation)
  const showBg = useStore((s) => s.showEnvBackground)
  const blur = useStore((s) => s.bgBlur)
  const envLights = useStore((s) => s.envLights)
  const gpuEpoch = useStore((s) => s.gpuEpoch)
  const backplate = useStore((s) => s.backplate)
  const envFromPhoto = useStore((s) => s.photoMatch.envFromPhoto)
  useStore((s) => s.assetVersion)

  const rot = useMemo(() => [0, THREE.MathUtils.degToRad(rotation), 0] as [number, number, number], [rotation])
  const common = {
    background: showBg,
    backgroundBlurriness: blur,
    backgroundIntensity: intensity,
    environmentIntensity: intensity,
    environmentRotation: rot,
    backgroundRotation: rot,
  }
  // user light sources painted into any environment ("HDRI editor")
  const extra = envLights
    .filter((l) => l.on)
    .map((l) => (
      <Lightformer
        key={l.id}
        form={l.shape}
        intensity={l.intensity}
        color={l.color}
        position={dirFrom(l.azimuth, l.elevation).multiplyScalar(ENV_RADIUS).toArray()}
        scale={[l.width, l.height, 1]}
        target={[0, 0, 0]}
      />
    ))
  const withExtra = extra.length > 0

  // integration: the photo lights the product and shows in its reflections
  const photoEnv = envFromPhoto && backplate.on && backplate.asset ? photoEnvironment(backplate.asset) : null
  if (photoEnv)
    return (
      <Environment key={`photo-${gpuEpoch}`} map={photoEnv} resolution={512} {...common}>
        {extra}
      </Environment>
    )
  if (envId === 'custom' && customHdr)
    return withExtra ? (
      <Environment key={gpuEpoch} map={customHdr} resolution={512} {...common}>
        {extra}
      </Environment>
    ) : (
      <Environment key={gpuEpoch} map={customHdr} {...common} />
    )
  if (envId === 'outdoor')
    return (
      <EnvErrorBoundary>
        <Suspense fallback={<EnvLoading />}>
          <Redraw />
          {withExtra ? (
            <Environment key={gpuEpoch} files={OUTDOOR_HDR} resolution={512} {...common}>
              {extra}
            </Environment>
          ) : (
            <Environment key={gpuEpoch} files={OUTDOOR_HDR} {...common} />
          )}
        </Suspense>
      </EnvErrorBoundary>
    )
  const rig = RIGS[envId] ?? RIGS['studio-light']
  return (
    <Environment key={`${envId}-${gpuEpoch}`} resolution={512} {...common}>
      <color attach="background" args={[rig.bg]} />
      {rig.formers.map((f, i) => (
        <Lightformer key={i} form={f.shape} intensity={f.intensity} position={f.position} scale={[f.scale[0], f.scale[1], 1]} color={f.color} />
      ))}
      {extra}
    </Environment>
  )
}

/** Outdoor HDRI, hosted with the app (works offline, no third-party server). */
const OUTDOOR_HDR = `${import.meta.env.BASE_URL}hdri/rooitou_park_1k.hdr`

/** Shown while an environment downloads; asks for a frame once it is there. */
function EnvLoading() {
  useEffect(() => {
    useStore.getState().set({ envLoading: true })
    return () => useStore.getState().set({ envLoading: false })
  }, [])
  return null
}
/** Mounted when a suspended branch has loaded: redraw (the view only renders on demand). */
function Redraw() {
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    invalidate()
    const id = requestAnimationFrame(() => invalidate())
    const id2 = setTimeout(() => invalidate(), 120)
    return () => {
      cancelAnimationFrame(id)
      clearTimeout(id2)
    }
  }, [invalidate])
  return null
}

class EnvErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch() {
    const st = useStore.getState()
    st.notify('error', t("Impossible de télécharger l'HDRI extérieure (connexion ?). Retour au studio clair."))
    st.set({ envId: 'studio-light' })
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}

/**
 * Contact shadow height: slightly BELOW the ground. drei's ContactShadows blurs its texture with a
 * plane at the world origin seen by its own camera, which sits at this height looking up: above
 * the origin, the blur plane is behind the camera and the shadow comes out empty.
 */
const CONTACT_Y: [number, number, number] = [0, -0.001, 0]

function GroundShadow() {
  const show = useStore((s) => s.groundShadow)
  const photo = useStore((s) => s.backplate.on && !!s.backplate.asset && !s.showEnvBackground)
  const pm = useStore((s) => s.photoMatch)
  if (!show) return null
  return photo ? (
    <ContactShadows
      position={CONTACT_Y}
      scale={10}
      blur={1 + pm.shadowSoftness * 3}
      opacity={pm.shadowOpacity}
      far={3}
      resolution={1024}
      color={pm.shadowColor}
      userData={{ groundLayer: true }}
    />
  ) : (
    <ContactShadows position={CONTACT_Y} scale={10} blur={2.2} opacity={0.65} far={3} resolution={1024} color="#000000" userData={{ groundLayer: true }} />
  )
}

function ModelLayer() {
  const model = useStore((s) => s.model)
  const parts = useStore((s) => s.parts)
  const selection = useStore((s) => s.selection)
  const dropTargetId = useStore((s) => s.dropTargetId)
  const sectionOn = useStore((s) => s.section.enabled)
  useStore((s) => s.matVersion)
  const set = useStore((s) => s.set)

  const byId = useMemo(() => new Map(parts.map((p) => [p.id, p])), [parts])
  const pickHit = (e: ThreeEvent<PointerEvent | MouseEvent>) => {
    for (const i of e.intersections) {
      const p = byId.get(i.object.uuid)
      if (!p || !isShown(p.mesh) || p.mesh.userData.ghost) continue
      if (sectionOn && partSectionMode(p.mesh) !== 'exclude' && plane.distanceToPoint(i.point) < 0) continue
      return { part: p, hit: i }
    }
    return null
  }
  const pick = (e: ThreeEvent<PointerEvent | MouseEvent>) => pickHit(e)?.part ?? null
  const anchorFrom = (e: ThreeEvent<MouseEvent>): { anchor: Anchor; name: string } | null => {
    const r = pickHit(e)
    if (!r || !model) return null
    const mesh = r.part.mesh
    const local = mesh.worldToLocal(r.hit.point.clone())
    const n = r.hit.face?.normal ?? new THREE.Vector3(0, 1, 0)
    return {
      anchor: { node: nodeIndex(model, mesh), p: local.toArray() as Anchor['p'], n: n.toArray() as Anchor['n'] },
      name: r.part.name,
    }
  }

  useEffect(() => () => void (document.body.style.cursor = ''), [])

  if (!model) return null
  void selection
  const selectedList = selectedMeshes().slice(0, 400)
  const selectedSet = new Set(selectedList)
  const dropMesh = dropTargetId ? byId.get(dropTargetId)?.mesh : undefined
  const clipFor = (m?: THREE.Mesh) => (m && sectionOn && partSectionMode(m) !== 'exclude' ? [plane] : undefined)

  return (
    <>
      <primitive
        object={model}
        onClick={(e: ThreeEvent<MouseEvent>) => {
          if (e.delta > 4) return
          e.stopPropagation()
          const st = useStore.getState()
          if (st.interaction === 'highlight' || st.interaction === 'focus') {
            const r = pickHit(e)
            if (!r) return
            if (st.interaction === 'focus') {
              set({ dof: { ...st.dof, enabled: true, focus: focusDistance(e.camera, r.hit.point) }, interaction: 'select' })
            } else {
              const n = (r.hit.face?.normal ?? new THREE.Vector3(0, 1, 0)).clone().transformDirection(r.part.mesh.matrixWorld)
              placeHighlight(r.hit.point, n, e.camera)
            }
            return
          }
          if (st.interaction === 'label') {
            const a = anchorFrom(e)
            const hit = pickHit(e)
            if (!a || !hit || !st.labelEditId) return
            set({
              labels: st.labels.map((l) =>
                l.id === st.labelEditId ? { ...l, anchor: a.anchor, size: l.size > 0 ? l.size : defaultLabelSize(hit.part.mesh) } : l,
              ),
              interaction: 'select',
              labelEditId: null,
            })
            return
          }
          if (st.interaction === 'annotate') {
            const a = anchorFrom(e)
            if (a) set({ annotations: [...st.annotations, { id: crypto.randomUUID(), anchor: a.anchor, text: a.name }] })
            return
          }
          if (st.interaction === 'flow' && st.flowEditId) {
            const r = pickHit(e)
            if (!r || !model) return
            const mesh = r.part.mesh
            let p = r.hit.point.clone()
            if (st.flowCentered && r.hit.face) {
              const nw = r.hit.face.normal.clone().transformDirection(mesh.matrixWorld)
              p = centreInPart(mesh, p, nw)
            }
            const anchor: Anchor = { node: nodeIndex(model, mesh), p: mesh.worldToLocal(p).toArray() as Anchor['p'], n: [0, 0, 0] }
            set({ flows: st.flows.map((f) => (f.id === st.flowEditId ? { ...f, points: [...f.points, anchor] } : f)) })
            return
          }
          if (st.interaction === 'measure') {
            const a = anchorFrom(e)
            if (!a) return
            if (!st.pendingMeasure) set({ pendingMeasure: a.anchor })
            else set({ measures: [...st.measures, { id: crypto.randomUUID(), a: st.pendingMeasure, b: a.anchor }], pendingMeasure: null })
            return
          }
          const id = pick(e)?.id ?? null
          const add = e.nativeEvent.ctrlKey || e.nativeEvent.metaKey || e.nativeEvent.shiftKey
          if (!id) return add ? undefined : st.select([])
          if (add) {
            const has = st.selection.includes(id)
            st.select(has ? st.selection.filter((x) => x !== id) : [...st.selection, id], has ? undefined : id)
          } else st.select([id])
        }}
        onDoubleClick={(e: ThreeEvent<MouseEvent>) => {
          e.stopPropagation()
          const st = useStore.getState()
          if (st.interaction !== 'select' || !model) return
          // climb one level in the assembly tree at each double-click
          const cur = findNode(st.selectedId)
          const top = contentOf(model)
          if (cur && cur !== top && cur.parent && cur.parent !== model) st.select([cur.parent.uuid])
        }}
        onPointerMove={(e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation()
          const id = pick(e)?.id ?? null
          if (useStore.getState().hoveredId !== id) set({ hoveredId: id })
          document.body.style.cursor = useStore.getState().interaction !== 'select' ? 'crosshair' : id ? 'pointer' : ''
        }}
        onPointerOut={() => {
          set({ hoveredId: null })
          document.body.style.cursor = ''
        }}
      />
      {selectedList.map((m) => (
        <Fragment key={'s' + m.uuid}>{createPortal(<SelectionOutline color="#38bdf8" clip={clipFor(m)} />, m)}</Fragment>
      ))}
      {dropMesh &&
        !selectedSet.has(dropMesh) &&
        createPortal(<SelectionOutline color="#fbbf24" clip={clipFor(dropMesh)} />, dropMesh)}
    </>
  )
}

function SelectionOutline({ color, clip }: { color: string; clip?: THREE.Plane[] }) {
  // userData flag: hidden by exports so the image has no selection outline.
  // Note: drei's shader branches are swapped — screenspace={false} is the pixel-width mode.
  return (
    <Outlines
      userData={{ captureHidden: true }}
      screenspace={false}
      transparent
      thickness={3}
      color={color}
      angle={0}
      renderOrder={10}
      clippingPlanes={clip ?? []}
    />
  )
}

/** Paints annotations / dimensions on the overlay canvas every frame. */
function OverlayPainter() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const gl = useThree((s) => s.gl)
  useFrame(() => {
    const c = viewportApi.overlay
    if (!c) return
    const dpr = gl.getPixelRatio()
    const w = Math.round(c.clientWidth * dpr)
    const h = Math.round(c.clientHeight * dpr)
    if (c.width !== w || c.height !== h) {
      c.width = w
      c.height = h
    }
    const g = c.getContext('2d')!
    g.clearRect(0, 0, w, h)
    drawOverlay(g, camera, { x: 0, y: 0, w, h }, dpr)
  }) // priority 0: a positive priority would take over R3F's render loop
  return null
}

/** Flat silhouette at real scale next to the product (architectural scale figure). */
function silhouetteGeometry() {
  const half: [number, number][] = [
    [0.028, 0.86], [0.11, 0.825], [0.135, 0.8], [0.15, 0.64], [0.152, 0.475], [0.128, 0.455],
    [0.118, 0.6], [0.106, 0.69], [0.096, 0.57], [0.106, 0.49], [0.092, 0.26], [0.078, 0.035],
    [0.09, 0.0], [0.02, 0.0], [0.02, 0.44], [0.0, 0.455],
  ]
  const shape = new THREE.Shape()
  shape.moveTo(-half[0][0], half[0][1])
  for (const [x, y] of half) shape.lineTo(x, y)
  for (let i = half.length - 1; i >= 0; i--) shape.lineTo(-half[i][0], half[i][1])
  const head = new THREE.Shape()
  head.absarc(0, 0.928, 0.062, 0, Math.PI * 2, false)
  const body = new THREE.ShapeGeometry(shape)
  const headGeo = new THREE.ShapeGeometry(head, 24)
  const g = mergeGeometries([body.toNonIndexed(), headGeo.toNonIndexed()])!
  body.dispose()
  headGeo.dispose()
  return g
}

function ScaleFigure() {
  const fig = useStore((s) => s.scaleFigure)
  const model = useStore((s) => s.model)
  useStore((s) => s.fileUnit)
  useStore((s) => s.explode)
  const camera = useThree((s) => s.camera)
  const ref = useRef<THREE.Mesh>(null)
  const geo = useMemo(() => silhouetteGeometry(), [])

  useEffect(() => {
    viewportApi.frameExtras = ref.current && fig.show ? [ref.current] : []
  }, [fig.show])

  useFrame(() => {
    const m = ref.current
    if (!m || !model) return
    const box = visibleBox()
    if (box.isEmpty()) return
    const h = fig.height * realScale()
    m.scale.setScalar(h)
    const gapX = h * 0.35
    const x = fig.side === 'right' ? box.max.x + gapX : box.min.x - gapX
    m.position.set(x, 0, (box.min.z + box.max.z) / 2)
    // face the camera around the vertical axis
    m.rotation.y = Math.atan2(camera.position.x - m.position.x, camera.position.z - m.position.z)
  })

  if (!fig.show || !model) return null
  return (
    <mesh ref={ref} geometry={geo} userData={{ keepInFinal: true }}>
      <meshBasicMaterial color="#9aa0a8" side={THREE.DoubleSide} />
    </mesh>
  )
}

/* ---------------- Fluid flows ---------------- */

function Flows() {
  const flows = useStore((s) => s.flows)
  const invalidate = useThree((s) => s.invalidate)
  useFrame((_, dt) => {
    if (!flowClock.manual) flowClock.t += Math.min(dt, 0.1)
    // flows are animated: keep rendering only while there are some
    if (flows.length) invalidate()
  })
  return (
    <>
      {flows.map((f) => (
        <FlowMesh key={f.id} flow={f} />
      ))}
    </>
  )
}

function FlowMesh({ flow }: { flow: Flow }) {
  const mat = useMemo(() => flowMaterial(), [])
  const dropMat = useMemo(() => new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85 }), [])
  const dropGeo = useMemo(() => new THREE.SphereGeometry(1, 12, 8), [])
  const mesh = useRef<THREE.Mesh>(null)
  const drops = useRef<THREE.InstancedMesh>(null)
  const st = useRef({ key: '', radius: 0.01, end: new THREE.Vector3() })
  const dummy = useMemo(() => new THREE.Object3D(), [])

  useEffect(
    () => () => {
      mat.dispose()
      dropMat.dispose()
      dropGeo.dispose()
      mesh.current?.geometry.dispose()
    },
    [mat, dropMat, dropGeo],
  )

  useFrame(() => {
    const m = mesh.current
    const d = drops.current
    if (!m || !d) return
    const pts = flowPoints(flow)
    if (pts.length < 2) {
      m.visible = false
      d.visible = false
      return
    }
    const key = `${pts.map((p) => `${p.x.toFixed(4)},${p.y.toFixed(4)},${p.z.toFixed(4)}`).join(';')}|${flow.diameter}|${realScale()}`
    if (key !== st.current.key) {
      const built = flowGeometry(pts, flow.diameter)
      m.geometry.dispose()
      m.geometry = built.geo
      mat.uniforms.uDashes.value = Math.max(2, built.length / (built.radius * 12))
      st.current = { key, radius: built.radius, end: built.end }
    }
    m.visible = true
    mat.uniforms.uTime.value = flowClock.t
    mat.uniforms.uSpeed.value = flow.speed
    mat.uniforms.uColor.value.set(flow.color)
    mat.depthTest = !flow.through
    m.renderOrder = flow.through ? 2000 : 5
    // drip at the outlet
    d.visible = flow.drip
    if (flow.drip) {
      dropMat.color.set(flow.color)
      dropMat.depthTest = !flow.through
      d.renderOrder = m.renderOrder
      const r = st.current.radius
      const fall = r * 16
      for (let k = 0; k < 3; k++) {
        const ph = (flowClock.t * flow.speed * 0.5 + k / 3) % 1
        dummy.position.copy(st.current.end).add(new THREE.Vector3(0, -r * 1.5 - ph * ph * fall, 0))
        dummy.scale.set(r * 0.9, r * 1.25, r * 0.9).multiplyScalar(1 - ph * 0.4)
        dummy.updateMatrix()
        d.setMatrixAt(k, dummy.matrix)
      }
      d.instanceMatrix.needsUpdate = true
    }
  })

  return (
    <>
      <mesh ref={mesh} material={mat} frustumCulled={false} raycast={() => null} userData={{ flowName: flow.name, flowColor: flow.color }} />
      <instancedMesh ref={drops} args={[dropGeo, dropMat, 3]} frustumCulled={false} raycast={() => null} />
    </>
  )
}

/* ---------------- Move / rotate tool ---------------- */

function Gizmo() {
  const mode = useStore((s) => s.gizmo)
  const space = useStore((s) => s.gizmoSpace)
  const selection = useStore((s) => s.selection)
  const amount = useStore((s) => s.explode.amount)
  const interaction = useStore((s) => s.interaction)
  const snap = useStore((s) => s.snap)
  const snapAngle = useStore((s) => s.snapAngle)
  const matVersion = useStore((s) => s.matVersion)
  useStore((s) => s.snapMove)
  useStore((s) => s.fileUnit)
  const ref = useRef<import('three-stdlib').TransformControls>(null)
  // The gizmo drives a pivot placed at the centre of the selection; its motion is applied to
  // every selected root (multi-selection, and no surprise when a group's origin is far away).
  const pivot = useMemo(() => {
    const o = new THREE.Object3D()
    o.userData.captureHidden = true
    return o
  }, [])
  const drag = useRef<{ start: THREE.Matrix4; items: { o: THREE.Object3D; world: THREE.Matrix4; parentInv: THREE.Matrix4 }[] } | null>(null)
  const roots = selectedRoots()
  const active = mode !== 'none' && roots.length > 0 && amount <= 0.005 && interaction === 'select'

  // place the pivot when the selection changes (not while dragging)
  useEffect(() => {
    if (!active || drag.current) return
    const box = new THREE.Box3()
    roots.forEach((r) => box.expandByObject(r))
    box.getCenter(pivot.position)
    if (space === 'local' && roots[0]) roots[0].getWorldQuaternion(pivot.quaternion)
    else pivot.quaternion.identity()
    pivot.scale.setScalar(1)
    pivot.updateMatrixWorld(true)
  }, [active, selection, space, matVersion]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const c = ref.current as unknown as { getHelper?: () => THREE.Object3D } & THREE.Object3D
    if (c) (c.getHelper ? c.getHelper() : c).userData.captureHidden = true
  })

  if (!active) return null
  return (
    <>
      <primitive object={pivot} />
      <TransformControls
        ref={ref}
        object={pivot}
        mode={mode}
        space={space}
        size={0.8}
        translationSnap={snap ? translationSnap() : null}
        rotationSnap={snap ? THREE.MathUtils.degToRad(snapAngle) : null}
        onMouseDown={() => {
          pivot.updateMatrixWorld(true)
          drag.current = {
            start: pivot.matrixWorld.clone(),
            items: selectedRoots().map((o) => {
              o.updateMatrixWorld(true)
              return { o, world: o.matrixWorld.clone(), parentInv: o.parent!.matrixWorld.clone().invert() }
            }),
          }
        }}
        onObjectChange={() => {
          const d = drag.current
          if (!d) return
          pivot.updateMatrixWorld(true)
          const delta = pivot.matrixWorld.clone().multiply(d.start.clone().invert())
          for (const it of d.items) {
            const local = it.parentInv.clone().multiply(delta.clone().multiply(it.world))
            local.decompose(it.o.position, it.o.quaternion, it.o.scale)
          }
        }}
        onMouseUp={() => {
          drag.current = null
          refreshRest()
          useStore.getState().bump()
        }}
      />
    </>
  )
}

/* ---------------- Performance HUD ---------------- */

let hudEl: HTMLDivElement | null = null
function HudMeter() {
  const gl = useThree((s) => s.gl)
  const show = useStore((s) => s.ui.hud)
  const acc = useRef({ t: 0, n: 0 })
  useEffect(() => {
    if (hudEl) hudEl.style.display = show ? 'block' : 'none'
  }, [show])
  useFrame((_, dt) => {
    if (!show || !hudEl) return
    acc.current.t += dt
    acc.current.n++
    if (acc.current.t < 0.5) return
    const fps = acc.current.n / acc.current.t
    acc.current = { t: 0, n: 0 }
    const db = gl.getDrawingBufferSize(new THREE.Vector2())
    const info = gl.info.render
    const st = useStore.getState()
    hudEl.innerHTML =
      `${t('{n} i/s', { n: fps.toFixed(0) })}<br/>` +
      `${t('{n} tri. affichés', { n: fmtNumber(info.triangles) })}<br/>` +
      `${t('{n} appels de rendu', { n: info.calls })}<br/>` +
      `${db.x}×${db.y} px<br/>` +
      `${t('{n} pièces · {s} sél.', { n: st.parts.length, s: st.selection.length })}`
  })
  return null
}
