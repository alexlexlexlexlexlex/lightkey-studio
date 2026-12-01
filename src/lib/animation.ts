import * as THREE from 'three'
import { useStore, viewportApi, type AnimClip, type ClipKind, type Ease } from '../store'
import { t } from '../i18n'
import { applyExplode, isExplodeUnit, refreshRest, resetToRest } from './explode'
import { updatePlane } from './section'
import { meshesUnder, nodeAt, nodeIndex, stableNodes } from './nodes'
import { realScale } from './overlay'
import { selectedRoots } from './selection'
import { applyStudioLook, STUDIO_KEYS } from './options'
import { setDofOverride } from './post'

/**
 * Timeline animation made of clips (move, rotate, fade, explode, section, camera orbit / dolly / views,
 * focus, light, studio switches). Clips are applied on top of the edit state at time t and never
 * change it: stopping the playback restores the scene exactly.
 */

const uid = () => crypto.randomUUID().slice(0, 8)

/* ---------------- easing ---------------- */

export const EASES: { id: Ease; label: string }[] = [
  { id: 'ease', label: 'Doux' },
  { id: 'linear', label: 'Linéaire' },
  { id: 'in', label: 'Accélère' },
  { id: 'out', label: 'Ralentit' },
  { id: 'bounce', label: 'Rebond' },
  { id: 'hold', label: 'Instantané' },
]

function ease(e: Ease, x: number) {
  const k = Math.min(1, Math.max(0, x))
  switch (e) {
    case 'linear':
      return k
    case 'in':
      return k * k * k
    case 'out':
      return 1 - Math.pow(1 - k, 3)
    case 'hold':
      return k >= 1 ? 1 : 0
    case 'bounce': {
      // fall then two small rebounds
      const n = 7.5625
      const d = 2.75
      if (k < 1 / d) return n * k * k
      if (k < 2 / d) return n * (k - 1.5 / d) ** 2 + 0.75
      if (k < 2.5 / d) return n * (k - 2.25 / d) ** 2 + 0.9375
      return n * (k - 2.625 / d) ** 2 + 0.984375
    }
    default:
      return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2
  }
}
const progress = (c: AnimClip, time: number) => (c.duration <= 0 ? (time >= c.start ? 1 : 0) : ease(c.ease, (time - c.start) / c.duration))

/* ---------------- session (what to restore) ---------------- */

interface Session {
  cam: { p: THREE.Vector3; t: THREE.Vector3; fov: number }
  base: Map<THREE.Object3D, { p: THREE.Vector3; q: THREE.Quaternion; pivot: THREE.Vector3 }>
  mats: Map<THREE.Material, { opacity: number; transparent: boolean; depthWrite: boolean }>
  look: Record<string, unknown>
  studio: string | null
}
let session: Session | null = null

function startSession(): Session | null {
  const st = useStore.getState()
  const ctx = viewportApi.ctx
  if (!ctx || !st.model) return null
  resetToRest()
  st.model.updateMatrixWorld(true)
  const base: Session['base'] = new Map()
  for (const c of st.animation.clips) {
    if (c.kind !== 'move' && c.kind !== 'rotate') continue
    for (const i of c.nodes ?? []) {
      const o = nodeAt(st.model, i)
      if (o && !base.has(o)) base.set(o, { p: o.position.clone(), q: o.quaternion.clone(), pivot: new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3()) })
    }
  }
  applyExplode(st.explode)
  session = {
    cam: { p: ctx.camera.position.clone(), t: ctx.controls ? ctx.controls.target.clone() : new THREE.Vector3(), fov: ctx.camera.fov },
    base,
    mats: new Map(),
    look: Object.fromEntries([...STUDIO_KEYS, 'options'].map((k) => [k, (st as unknown as Record<string, unknown>)[k]])),
    studio: null,
  }
  return session
}

/** Back to the edit state (positions, materials, camera, look). */
export function stopAnimation() {
  const st = useStore.getState()
  const ctx = viewportApi.ctx
  stopPlayback()
  if (!session || !ctx) {
    session = null
    return
  }
  const s = session
  session = null
  resetToRest()
  for (const [o, b] of s.base) {
    o.position.copy(b.p)
    o.quaternion.copy(b.q)
  }
  for (const [m, v] of s.mats) {
    m.opacity = v.opacity
    m.transparent = v.transparent
    m.depthWrite = v.depthWrite
    m.needsUpdate = true
  }
  applyExplode(st.explode)
  if (st.section.enabled) updatePlane(st.section)
  ctx.scene.environmentRotation.y = ctx.scene.backgroundRotation.y = THREE.MathUtils.degToRad(st.envRotation)
  setDofOverride(null)
  if (s.studio) st.set(s.look as never)
  viewportApi.goTo?.(s.cam.p, s.cam.t, s.cam.fov, true)
  st.set({ animTime: 0 })
  st.bump()
}

/* ---------------- evaluation ---------------- */

/** Numeric value of a clip family at `time` (before the first clip: its `from`, else the default). */
function numeric(kind: ClipKind, time: number, def: number) {
  const clips = useStore.getState().animation.clips.filter((c) => c.kind === kind).sort((a, b) => a.start - b.start)
  if (!clips.length) return def
  let v = clips[0].from ?? def
  for (const c of clips) {
    if (time < c.start) break
    const k = progress(c, time)
    v = (c.from ?? v) + ((c.to ?? v) - (c.from ?? v)) * k
  }
  return v
}

const v3 = new THREE.Vector3()
const m4 = new THREE.Matrix4()
const qa = new THREE.Quaternion()
const qb = new THREE.Quaternion()
const AXIS = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) }

/** Puts the scene in its animated state at `time` (seconds). */
export function evaluate(time: number) {
  const st = useStore.getState()
  const ctx = viewportApi.ctx
  if (!ctx || !st.model) return
  const s = session ?? startSession()
  if (!s) return
  const clips = [...st.animation.clips].sort((a, b) => a.start - b.start)

  // 1. part poses: rest + exploded view
  resetToRest()
  for (const [o, b] of s.base) {
    o.quaternion.copy(b.q)
    if (!isExplodeUnit(o)) o.position.copy(b.p)
  }
  applyExplode({ ...st.explode, amount: numeric('explode', time, st.explode.amount) })

  // 2. moves and rotations (world axes, real millimetres)
  const k = realScale()
  for (const c of clips) {
    if (c.kind !== 'move' && c.kind !== 'rotate') continue
    const p = progress(c, time)
    for (const i of c.nodes ?? []) {
      const o = nodeAt(st.model, i)
      if (!o || !o.parent) continue
      o.parent.updateWorldMatrix(true, false)
      const parentInv = m4.copy(o.parent.matrixWorld).invert()
      if (c.kind === 'move' && c.vec) {
        const f = c.reverse ? 1 - p : p
        v3.set(c.vec[0], c.vec[1], c.vec[2]).multiplyScalar(k * f)
        // world direction (with scale) → parent space
        const lin = parentInv.clone().setPosition(0, 0, 0)
        o.position.add(v3.applyMatrix4(lin))
      } else if (c.kind === 'rotate' && c.angle) {
        const R = qa.setFromAxisAngle(AXIS[c.axis ?? 'y'], THREE.MathUtils.degToRad(c.angle * p))
        o.updateWorldMatrix(false, false)
        const world = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld)
        const pivot = s.base.get(o)?.pivot ?? world
        world.sub(pivot).applyQuaternion(R).add(pivot)
        o.position.copy(world.applyMatrix4(parentInv))
        const parentQ = o.parent.getWorldQuaternion(qb)
        o.quaternion.premultiply(parentQ.clone().invert().multiply(R).multiply(parentQ))
      }
      o.updateMatrixWorld(true)
    }
  }

  // 3. fades
  const ids = new Set(st.parts.map((p) => p.id))
  const factor = new Map<THREE.Mesh, number>()
  for (const c of clips) {
    if (c.kind !== 'fade') continue
    const v = time < c.start ? (c.from ?? 1) : (c.from ?? 1) + ((c.to ?? 0) - (c.from ?? 1)) * progress(c, time)
    for (const i of c.nodes ?? []) {
      const o = nodeAt(st.model, i)
      if (o) for (const m of meshesUnder(o, ids)) factor.set(m, v) // later clips win
    }
  }
  for (const [mat, b] of s.mats) {
    mat.opacity = b.opacity
    mat.transparent = b.transparent
    mat.depthWrite = b.depthWrite
  }
  for (const [mesh, f] of factor) {
    for (const mat of [mesh.material].flat()) {
      if (!s.mats.has(mat)) s.mats.set(mat, { opacity: mat.opacity, transparent: mat.transparent, depthWrite: mat.depthWrite })
      const b = s.mats.get(mat)!
      const wasTransparent = mat.transparent
      mat.opacity = b.opacity * f
      mat.transparent = b.transparent || f < 0.999
      mat.depthWrite = b.depthWrite && f > 0.98
      if (wasTransparent !== mat.transparent) mat.needsUpdate = true
    }
  }

  // 4. section, light, focus
  if (st.section.enabled && clips.some((c) => c.kind === 'section')) updatePlane({ ...st.section, position: numeric('section', time, st.section.position) })
  let lightDeg = st.envRotation
  for (const c of clips) if (c.kind === 'light' && time >= c.start) lightDeg += (c.angle ?? 0) * progress(c, time)
  ctx.scene.environmentRotation.y = ctx.scene.backgroundRotation.y = THREE.MathUtils.degToRad(lightDeg)
  if (clips.some((c) => c.kind === 'focus')) setDofOverride({ enabled: true, focus: numeric('focus', time, st.dof.focus) })

  // 5. studio switches (discrete)
  let studio: string | null = null
  for (const c of clips) if (c.kind === 'studio' && time >= c.start && c.studioId) studio = c.studioId
  if (studio !== s.studio) {
    if (studio) applyStudioLook(studio)
    else st.set(s.look as never)
    s.studio = studio
  }

  // 6. camera: start → views, orbits, dolly
  const cam = { p: s.cam.p.clone(), t: s.cam.t.clone(), fov: s.cam.fov }
  for (const c of clips) {
    if (time < c.start && c.kind !== 'dolly') continue
    const p = progress(c, time)
    if (c.kind === 'view') {
      const v = st.views.find((x) => x.id === c.viewId) ?? st.studios.find((x) => x.id === c.viewId)?.camera
      if (!v) continue
      cam.p.lerp(new THREE.Vector3(...v.position), p)
      cam.t.lerp(new THREE.Vector3(...v.target), p)
      cam.fov += (v.fov - cam.fov) * p
    } else if (c.kind === 'orbit') {
      const off = cam.p.clone().sub(cam.t).applyAxisAngle(AXIS.y, THREE.MathUtils.degToRad((c.angle ?? 0) * p))
      cam.p.copy(cam.t).add(off)
    } else if (c.kind === 'dolly') {
      const f = time < c.start ? (c.from ?? 1) : (c.from ?? 1) + ((c.to ?? 1) - (c.from ?? 1)) * p
      cam.p.copy(cam.t).add(cam.p.clone().sub(cam.t).multiplyScalar(f))
    }
  }
  const { camera, controls } = ctx
  camera.position.copy(cam.p)
  camera.fov = cam.fov
  camera.updateProjectionMatrix()
  if (controls) {
    controls.target.copy(cam.t)
    controls.update()
  } else camera.lookAt(cam.t)
  camera.updateMatrixWorld()
  st.model.updateMatrixWorld(true)
  viewportApi.invalidate?.()
}

/* ---------------- playback ---------------- */

let raf = 0
export function stopPlayback() {
  cancelAnimationFrame(raf)
  raf = 0
  if (useStore.getState().animPlaying) useStore.getState().set({ animPlaying: false })
}

export function play() {
  const st = useStore.getState()
  if (!st.model || raf) return
  const d = st.animation.duration
  let t0 = performance.now() - (st.animTime >= d ? 0 : st.animTime) * 1000
  st.set({ animPlaying: true })
  const tick = () => {
    const s = useStore.getState()
    let time = (performance.now() - t0) / 1000
    if (time > s.animation.duration) {
      time = 0
      t0 = performance.now()
    }
    evaluate(time)
    s.set({ animTime: time })
    raf = requestAnimationFrame(tick)
  }
  raf = requestAnimationFrame(tick)
}

export function seek(time: number) {
  stopPlayback()
  const t1 = Math.max(0, Math.min(useStore.getState().animation.duration, time))
  evaluate(t1)
  useStore.getState().set({ animTime: t1 })
}

/* ---------------- editing ---------------- */

export function addClip(kind: ClipKind): AnimClip | null {
  const st = useStore.getState()
  if (!st.model) return null
  const needsParts = kind === 'move' || kind === 'rotate' || kind === 'fade'
  const nodes = needsParts ? selectedRoots().map((o) => nodeIndex(st.model!, o)).filter((i) => i >= 0) : undefined
  if (needsParts && !nodes?.length) {
    st.notify('info', t('Sélectionnez d’abord les pièces à animer.'))
    return null
  }
  const start = Math.min(st.animTime, Math.max(0, st.animation.duration - 1))
  const size = sizeMm()
  const c: AnimClip = { id: uid(), kind, start, duration: Math.min(2, st.animation.duration - start), ease: 'ease', nodes }
  if (kind === 'move') c.vec = [0, Math.round(size * 0.4), 0]
  if (kind === 'rotate') Object.assign(c, { axis: 'y', angle: 90 })
  if (kind === 'fade') Object.assign(c, { from: 1, to: 0 })
  if (kind === 'explode') Object.assign(c, { from: 0, to: 1 })
  if (kind === 'section') Object.assign(c, { from: st.section.flip ? 0 : 1, to: st.section.position })
  if (kind === 'orbit') Object.assign(c, { angle: 90, ease: 'linear' as Ease })
  if (kind === 'dolly') Object.assign(c, { from: 1.6, to: 1, ease: 'out' as Ease })
  if (kind === 'view') c.viewId = st.views[0]?.id ?? st.studios[0]?.id
  if (kind === 'focus') Object.assign(c, { from: st.dof.focus * 0.9, to: st.dof.focus * 1.1 })
  if (kind === 'light') Object.assign(c, { angle: 90, ease: 'linear' as Ease })
  if (kind === 'studio') Object.assign(c, { studioId: st.studios[0]?.id, duration: 0, ease: 'hold' as Ease })
  if ((kind === 'view' && !c.viewId) || (kind === 'studio' && !c.studioId)) {
    st.notify('info', kind === 'view' ? t('Enregistrez d’abord une vue ou un studio (onglet Caméra).') : t('Enregistrez d’abord un studio (onglet Caméra).'))
    return null
  }
  if (kind === 'section' && !st.section.enabled) st.setSection({ enabled: true })
  st.set({ animation: { ...st.animation, clips: [...st.animation.clips, c] }, animSelected: c.id })
  return c
}

export function updateClip(id: string, p: Partial<AnimClip>) {
  const st = useStore.getState()
  st.set({ animation: { ...st.animation, clips: st.animation.clips.map((c) => (c.id === id ? { ...c, ...p } : c)) } })
  if (session) evaluate(useStore.getState().animTime)
}

export function removeClip(id: string) {
  const st = useStore.getState()
  st.set({ animation: { ...st.animation, clips: st.animation.clips.filter((c) => c.id !== id) }, animSelected: null })
  stopAnimation()
}

function sizeMm() {
  const st = useStore.getState()
  if (!st.model) return 100
  const s = new THREE.Box3().setFromObject(st.model).getSize(new THREE.Vector3())
  return Math.max(s.x, s.y, s.z) / realScale()
}

/* ---------------- wizard ---------------- */

export type Preset = 'turntable' | 'explode' | 'drop' | 'disassemble' | 'approach' | 'reveal'
export const PRESETS: { id: Preset; name: string; hint: string }[] = [
  { id: 'turntable', name: 'Rotation 360°', hint: 'La caméra fait le tour du produit' },
  { id: 'explode', name: 'Éclaté aller-retour', hint: 'Le produit s’ouvre puis se referme' },
  { id: 'drop', name: 'Assemblage par chute', hint: 'Les pièces tombent l’une après l’autre et rebondissent en place' },
  { id: 'disassemble', name: 'Démontage', hint: 'Les pièces s’envolent une à une, de haut en bas' },
  { id: 'approach', name: 'Approche', hint: 'Travelling avant avec un léger tour' },
  { id: 'reveal', name: 'Révélation en coupe', hint: 'La coupe avance et dévoile l’intérieur' },
]

/** Parts ordered bottom-up (for drops), as node indices. */
function partsBottomUp() {
  const st = useStore.getState()
  if (!st.model) return []
  resetToRest()
  const list = st.parts
    .filter((p) => !p.mesh.userData.hidden)
    .map((p) => ({ i: nodeIndex(st.model!, p.mesh), y: new THREE.Box3().setFromObject(p.mesh).min.y }))
    .filter((x) => x.i >= 0)
    .sort((a, b) => a.y - b.y)
  applyExplode(st.explode)
  return list.map((x) => x.i)
}

export function applyPreset(id: Preset) {
  const st = useStore.getState()
  if (!st.model) return
  stopAnimation()
  const D = st.animation.duration
  const c = (p: Omit<AnimClip, 'id'>): AnimClip => ({ id: uid(), ...p })
  const H = Math.round(sizeMm() * 0.9)
  let clips: AnimClip[] = []
  if (id === 'turntable') clips = [c({ kind: 'orbit', start: 0, duration: D, ease: 'linear', angle: 360 })]
  if (id === 'explode')
    clips = [
      c({ kind: 'explode', start: 0.3, duration: D * 0.35, ease: 'ease', from: 0, to: 1 }),
      c({ kind: 'explode', start: D * 0.6, duration: D * 0.35, ease: 'ease', from: 1, to: 0 }),
      c({ kind: 'orbit', start: 0, duration: D, ease: 'linear', angle: 60 }),
    ]
  if (id === 'drop' || id === 'disassemble') {
    const parts = partsBottomUp()
    const order = id === 'drop' ? parts : [...parts].reverse()
    const step = Math.max(0.15, (D * 0.75) / Math.max(1, order.length))
    order.forEach((i, n) => {
      const start = 0.2 + n * step
      if (id === 'drop') {
        clips.push(c({ kind: 'move', start, duration: 0.9, ease: 'bounce', nodes: [i], vec: [0, H, 0], reverse: true }))
        clips.push(c({ kind: 'fade', start, duration: 0.15, ease: 'linear', nodes: [i], from: 0, to: 1 }))
      } else {
        clips.push(c({ kind: 'move', start, duration: 0.8, ease: 'in', nodes: [i], vec: [0, H, 0] }))
        clips.push(c({ kind: 'fade', start: start + 0.5, duration: 0.3, ease: 'linear', nodes: [i], from: 1, to: 0 }))
      }
    })
  }
  if (id === 'approach')
    clips = [
      c({ kind: 'dolly', start: 0, duration: D * 0.8, ease: 'out', from: 1.8, to: 1 }),
      c({ kind: 'orbit', start: 0, duration: D, ease: 'ease', angle: 40 }),
    ]
  if (id === 'reveal') {
    if (!st.section.enabled) st.setSection({ enabled: true })
    const s = useStore.getState().section
    clips = [
      c({ kind: 'section', start: 0.3, duration: D * 0.6, ease: 'ease', from: s.flip ? 0 : 1, to: s.position }),
      c({ kind: 'orbit', start: 0, duration: D, ease: 'linear', angle: 45 }),
    ]
  }
  st.set({ animation: { ...st.animation, clips }, animSelected: null, animTime: 0 })
  evaluate(0)
}

/* ---------------- gravity: settle parts on the ground or on what is below ---------------- */

/** Drops the selected parts (or all) straight down until they rest on the ground or another part. */
export function settleParts() {
  const st = useStore.getState()
  if (!st.model || st.explode.amount > 0.005) {
    st.notify('info', t('Refermez la vue éclatée avant de poser les pièces.'))
    return
  }
  stopAnimation()
  const ids = new Set(st.parts.map((p) => p.id))
  // only the selection: settling a whole assembly would collapse nested parts into each other
  const roots = selectedRoots()
  if (!roots.length) {
    st.notify('info', t('Sélectionnez les pièces à poser.'))
    return
  }
  const all = st.parts.filter((p) => !p.mesh.userData.hidden).map((p) => p.mesh)
  const boxOf = (o: THREE.Object3D) => new THREE.Box3().setFromObject(o)
  st.model.updateMatrixWorld(true)
  const order = roots.map((o) => ({ o, b: boxOf(o) })).sort((a, b) => a.b.min.y - b.b.min.y)
  const eps = 1e-4
  let moved = 0
  for (const { o } of order) {
    const b = boxOf(o)
    const mine = new Set(meshesUnder(o, ids))
    let support = 0
    for (const m of all) {
      if (mine.has(m)) continue
      const mb = boxOf(m)
      const overlap = mb.max.x > b.min.x + eps && mb.min.x < b.max.x - eps && mb.max.z > b.min.z + eps && mb.min.z < b.max.z - eps
      if (overlap && mb.max.y <= b.min.y + eps * 10) support = Math.max(support, mb.max.y)
    }
    const dy = support - b.min.y
    if (dy < -eps) {
      const world = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld)
      world.y += dy
      o.parent!.updateWorldMatrix(true, false)
      o.position.copy(o.parent!.worldToLocal(world))
      o.updateMatrixWorld(true)
      moved++
    }
  }
  refreshRest()
  st.bump()
  st.notify('info', t('{n} pièce(s) posée(s) par gravité.', { n: moved }))
}

/** Default node list for the UI (labels). */
export function clipTargetLabel(c: AnimClip) {
  const st = useStore.getState()
  if (!st.model || !c.nodes?.length) return ''
  const nodes = stableNodes(st.model)
  const names = new Map(st.parts.map((p) => [p.mesh as THREE.Object3D, p.name]))
  const first = nodes[c.nodes[0]]
  const name = first ? first.userData.customName || names.get(first) || first.name : '?'
  return c.nodes.length > 1 ? `${name} +${c.nodes.length - 1}` : name
}
