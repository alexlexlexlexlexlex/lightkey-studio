import * as THREE from 'three'
import { useStore } from '../store'
import { assetTexture } from './assets'
import { ensureUVs, PRESET_BY_ID, type PresetId } from './materials'
import { MM_PER_UNIT } from './model'
import { realMaterials } from './display'

/**
 * Surface details of a part's material: user texture maps, texture mapping (projections computed
 * in real millimetres), metallic-paint flakes and real-size procedural textures.
 *
 * User choices live in the material's userData (`maps`, `mapping`, `flakes`, `flakeSize`) and are
 * turned into textures / UVs by `finishMaterials`, which is called after every change.
 */

export const MAP_SLOTS = ['map', 'roughnessMap', 'metalnessMap', 'normalMap', 'bumpMap', 'alphaMap'] as const
export type MapSlot = (typeof MAP_SLOTS)[number]
export const MAP_LABELS: Record<MapSlot, string> = {
  map: 'Couleur',
  roughnessMap: 'Rugosité',
  metalnessMap: 'Métallique',
  normalMap: 'Normales (relief)',
  bumpMap: 'Bosselage (relief)',
  alphaMap: 'Opacité (masque)',
}

export type MapMode = 'uv' | 'box' | 'planar' | 'cylindrical' | 'spherical'
export interface Mapping {
  mode: MapMode
  axis: 'x' | 'y' | 'z'
  /** projected modes: size of one tile in mm */
  size: number
  /** UV mode: number of repeats */
  repeat: number
  rotation: number // degrees
  offset: [number, number] // in tiles
}
export const DEFAULT_MAPPING: Mapping = { mode: 'box', axis: 'y', size: 100, repeat: 1, rotation: 0, offset: [0, 0] }

type Phys = THREE.MeshPhysicalMaterial

/* ---------------- geometry space → real millimetres ---------------- */

const tmpM = new THREE.Matrix4()
/** Geometry space → model space at import pose, in mm (independent of later moves / explode). */
function importMatrix(mesh: THREE.Object3D): THREE.Matrix4 {
  const { model, fileUnit } = useStore.getState()
  const m = new THREE.Matrix4()
  for (let n: THREE.Object3D | null = mesh; n; n = n.parent) {
    const tr = n.userData.origTransform as { p: number[]; q: number[]; s: number[] } | undefined
    if (tr) tmpM.compose(new THREE.Vector3().fromArray(tr.p), new THREE.Quaternion().fromArray(tr.q), new THREE.Vector3().fromArray(tr.s))
    else {
      n.updateMatrix()
      tmpM.copy(n.matrix)
    }
    m.premultiply(tmpM)
    if (n === model) break
  }
  const worldPerMm = model ? model.scale.x / MM_PER_UNIT[fileUnit] : 1
  return m.premultiply(new THREE.Matrix4().makeScale(1 / worldPerMm, 1 / worldPerMm, 1 / worldPerMm))
}

/* ---------------- UV projections ---------------- */

const AXES = { x: [2, 1, 0], y: [0, 2, 1], z: [0, 1, 2] } as const // [u, v, w] components

/** Gives the mesh its own geometry (so copies sharing it are not affected). */
function ownGeometry(mesh: THREE.Mesh) {
  if (mesh.userData.ownGeo) return mesh.geometry
  const g = mesh.geometry.clone()
  g.userData = { origUv: mesh.geometry.attributes.uv ?? null }
  mesh.geometry = g
  mesh.userData.ownGeo = true
  return g
}

function projectUVs(mesh: THREE.Mesh, mp: Mapping) {
  const g = ownGeometry(mesh)
  const pos = g.attributes.position
  if (!pos) return
  if (!g.attributes.normal) g.computeVertexNormals()
  const nrm = g.attributes.normal
  const M = importMatrix(mesh)
  const N = new THREE.Matrix3().getNormalMatrix(M)
  const n = pos.count
  const P = new Float32Array(n * 3)
  const v = new THREE.Vector3()
  const box = new THREE.Box3()
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(M)
    P.set([v.x, v.y, v.z], i * 3)
    box.expandByPoint(v)
  }
  const c = box.getCenter(new THREE.Vector3())
  const [iu, iv, iw] = AXES[mp.axis]
  const size = Math.max(0.001, mp.size)
  // mean radius around the axis (cylindrical / spherical keep tiles roughly square)
  let rSum = 0
  for (let i = 0; i < n; i++) {
    const a = P[i * 3 + iu] - c.getComponent(iu)
    const b = P[i * 3 + iv] - c.getComponent(iv)
    const w = P[i * 3 + iw] - c.getComponent(iw)
    rSum += mp.mode === 'spherical' ? Math.hypot(a, b, w) : Math.hypot(a, b)
  }
  const r = rSum / Math.max(1, n) || 1
  const uv = new Float32Array(n * 2)
  const nv = new THREE.Vector3()
  for (let i = 0; i < n; i++) {
    const x = P[i * 3] - c.x
    const y = P[i * 3 + 1] - c.y
    const z = P[i * 3 + 2] - c.z
    const q = [x, y, z]
    let u = 0
    let w = 0
    if (mp.mode === 'planar') {
      u = q[iu]
      w = q[iv]
    } else if (mp.mode === 'box') {
      nv.fromBufferAttribute(nrm, i).applyMatrix3(N)
      const ax = Math.abs(nv.x)
      const ay = Math.abs(nv.y)
      const az = Math.abs(nv.z)
      if (ax >= ay && ax >= az) [u, w] = [z * Math.sign(nv.x || 1), y]
      else if (ay >= az) [u, w] = [x, z * Math.sign(nv.y || 1)]
      else [u, w] = [x * Math.sign(nv.z || 1), y]
    } else if (mp.mode === 'cylindrical') {
      u = Math.atan2(q[iv], q[iu]) * r
      w = q[iw]
    } else {
      const len = Math.hypot(x, y, z) || 1
      u = Math.atan2(q[iv], q[iu]) * r
      w = (Math.PI / 2 - Math.acos(THREE.MathUtils.clamp(q[iw] / len, -1, 1))) * r
    }
    uv[i * 2] = u / size
    uv[i * 2 + 1] = w / size
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  g.userData.projected = true
}

function restoreUVs(mesh: THREE.Mesh) {
  const g = mesh.geometry
  if (!g.userData.projected) return
  const orig = g.userData.origUv as THREE.BufferAttribute | null
  if (orig) g.setAttribute('uv', orig)
  else g.deleteAttribute('uv')
  g.userData.projected = false
}

/* ---------------- textures ---------------- */

/** Textures created here (asset textures, per-part clones of shared preset textures). */
const owned = (t: THREE.Texture | null | undefined) => !!t && (t.userData.asset || t.userData.ownedClone)

/** per-part clone → the shared texture it was made from */
const cloneSource = new WeakMap<THREE.Texture, THREE.Texture>()
/** maps provided by the preset / imported file (never stored in userData: it is JSON-copied) */
const baseMaps = new WeakMap<THREE.Material, Record<MapSlot, THREE.Texture | null>>()

function ownedClone(t: THREE.Texture) {
  if (owned(t)) return t
  const c = t.clone()
  c.userData = { ownedClone: true }
  c.needsUpdate = true
  cloneSource.set(c, t)
  return c
}

/** Applies maps, mapping, flakes and transparency to every material of the part. */
export function finishMaterials(mesh: THREE.Mesh) {
  const mats = (realMaterials(mesh) as Phys[]).filter((m) => m.isMeshStandardMaterial)
  if (!mats.length) return
  const lead = mats[0]
  // real-size procedural presets (carbon…) are box-projected at their tile size unless placed by the user
  const tileMm = PRESET_BY_ID[lead.userData.presetId as PresetId]?.tileMm
  const mapping = (lead.userData.mapping as Mapping | undefined) ?? (tileMm ? { ...DEFAULT_MAPPING, size: tileMm } : undefined)
  const usesTextures = mats.some((m) => MAP_SLOTS.some((s) => m[s] || (m.userData.maps ?? {})[s]))

  if (mapping && mapping.mode !== 'uv') projectUVs(mesh, mapping)
  else {
    restoreUVs(mesh)
    if (usesTextures) ensureUVs(mesh.geometry)
  }
  const mmPerUnit = mats.some((m) => m.userData.flakes > 0) ? importMatrix(mesh).getMaxScaleOnAxis() : 1

  for (const m of mats) {
    // what the preset / imported file provided, remembered once
    let base = baseMaps.get(m)
    if (!base) {
      const b = (t: THREE.Texture | null) => (t && owned(t) ? (cloneSource.get(t) ?? null) : t)
      base = Object.fromEntries(MAP_SLOTS.map((s) => [s, b(m[s])])) as Record<MapSlot, THREE.Texture | null>
      baseMaps.set(m, base)
    }
    const choice = (m.userData.maps ?? {}) as Partial<Record<MapSlot, string | null>>
    const hadMaps = MAP_SLOTS.map((s) => !!m[s]).join()
    const wasTransparent = m.transparent
    for (const slot of MAP_SLOTS) {
      const want = choice[slot]
      const cur = m[slot]
      let next: THREE.Texture | null
      if (want === null) next = null
      else if (want) next = cur?.userData.asset === want ? cur : assetTexture(want, slot === 'map')
      else next = base[slot] ?? null
      if (next && !next.userData.asset && !owned(next) && mapping) next = ownedClone(next) // shared preset texture: needs its own transform
      if (cur && cur !== next && owned(cur)) cur.dispose()
      m[slot] = next
    }
    // texture transforms
    if (mapping) {
      for (const slot of MAP_SLOTS) {
        const tex = m[slot]
        if (!tex || !owned(tex)) continue
        const k = mapping.mode === 'uv' ? mapping.repeat : 1
        tex.center.set(0, 0)
        tex.repeat.set(k, k)
        tex.rotation = THREE.MathUtils.degToRad(mapping.rotation)
        tex.offset.set(mapping.offset[0], mapping.offset[1])
      }
    }
    setupFlakes(m, mmPerUnit)
    m.transparent = m.opacity < 1 || !!m.alphaMap
    m.depthWrite = !m.transparent || m.opacity > 0.98
    if (hadMaps !== MAP_SLOTS.map((s) => !!m[s]).join() || wasTransparent !== m.transparent) m.needsUpdate = true
  }
}

/* ---------------- metallic flakes (shader) ---------------- */

/**
 * Flakes are computed in the shader from the position on the part (cells of `flakeSize` mm), so they
 * keep their real size whatever the UVs. Each cell tilts the normal randomly; cells smaller than a
 * pixel fade out instead of flickering.
 */
const flakeUniforms = new WeakMap<THREE.Material, { uFlakes: { value: number }; uFlakeScale: { value: number } }>()

function setupFlakes(m: Phys, mmPerUnit: number) {
  const amount = (m.userData.flakes as number | undefined) ?? 0
  let u = flakeUniforms.get(m)
  if (amount <= 0) {
    if (u) u.uFlakes.value = 0
    return
  }
  if (!u) {
    const uniforms = { uFlakes: { value: 0 }, uFlakeScale: { value: 1 } }
    u = uniforms
    flakeUniforms.set(m, uniforms)
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uFlakes = uniforms.uFlakes
      shader.uniforms.uFlakeScale = uniforms.uFlakeScale
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vFlakePos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFlakePos = position;')
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vFlakePos;\nuniform float uFlakes;\nuniform float uFlakeScale;')
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          {
            vec3 fp = vFlakePos * uFlakeScale;
            vec3 cell = floor(fp);
            vec3 rnd = fract(sin(vec3(dot(cell, vec3(127.1, 311.7, 74.7)), dot(cell, vec3(269.5, 183.3, 246.1)), dot(cell, vec3(113.5, 271.9, 124.6)))) * 43758.5453) * 2.0 - 1.0;
            float px = length(fwidth(fp));
            float fade = 1.0 - smoothstep(0.6, 1.8, px);
            normal = normalize(normal + (viewMatrix * vec4(rnd, 0.0)).xyz * uFlakes * 0.7 * fade);
          }`,
        )
    }
    m.customProgramCacheKey = () => 'lightkey-flakes'
    m.needsUpdate = true
  }
  u.uFlakes.value = amount
  u.uFlakeScale.value = mmPerUnit / Math.max(0.02, (m.userData.flakeSize as number | undefined) ?? 0.4)
}

/** Removes textures created by finishMaterials (before a material is thrown away). */
export function disposeOwnedTextures(m: THREE.Material) {
  const p = m as Phys
  for (const slot of MAP_SLOTS) if (owned(p[slot])) p[slot]!.dispose()
}
