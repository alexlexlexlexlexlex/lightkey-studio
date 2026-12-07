import * as THREE from 'three'
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js'
import { useStore, type Label } from '../store'
import { assetTexture, getAsset } from './assets'
import { anchorWorld, realScale } from './overlay'

/**
 * Labels / logos: images projected onto a part (decals). Each one is rebuilt from its anchor
 * (part + local point + normal), so it follows the exploded view, moves and copies of the part,
 * and is clipped by the section like the part itself.
 */

const built: THREE.Mesh[] = []

function clear() {
  for (const d of built) {
    d.parent?.remove(d)
    d.geometry.dispose()
    const m = d.material as THREE.MeshPhysicalMaterial
    m.map?.dispose()
    m.dispose()
  }
  built.length = 0
}

const helper = new THREE.Object3D()

function build(label: Label, layer: number): THREE.Mesh | null {
  if (!label.anchor) return null
  const asset = getAsset(label.asset)
  const w = anchorWorld(label.anchor)
  if (!asset || !w) return null
  const mesh = w.mesh
  if (!mesh.isMesh) return null
  const width = label.size * realScale()
  const height = width / (asset.aspect || 1)
  // projector looking down the surface normal, rotated around it
  const n = w.n.lengthSq() > 0 ? w.n : new THREE.Vector3(0, 0, 1)
  helper.position.copy(w.p)
  helper.up.set(0, 1, 0)
  if (Math.abs(n.y) > 0.99) helper.up.set(0, 0, -1)
  helper.lookAt(w.p.clone().add(n))
  helper.rotateZ(THREE.MathUtils.degToRad(-label.rotation))
  const depth = Math.max(width, height) * 0.5
  mesh.updateWorldMatrix(true, false)
  const geo = new DecalGeometry(mesh, w.p, helper.rotation, new THREE.Vector3(width, height, depth))
  if (!geo.attributes.position?.count) {
    geo.dispose()
    return null
  }
  frontFacesOnly(geo, n)
  if (!geo.attributes.position.count) {
    geo.dispose()
    return null
  }
  liftOffSurface(geo, layer)
  // DecalGeometry is in world space: bring it into the part's space so it moves with it
  geo.applyMatrix4(mesh.matrixWorld.clone().invert())
  const tex = assetTexture(label.asset, true)
  if (tex) tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping
  const ghost = !!mesh.userData.ghost
  const mat = new THREE.MeshPhysicalMaterial({
    map: tex,
    transparent: true,
    opacity: label.opacity * (ghost ? useStore.getState().xrayOpacity : 1),
    roughness: label.roughness,
    metalness: 0,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4 - layer,
    polygonOffsetUnits: -4 - layer,
  })
  const shown = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.Material
  mat.clippingPlanes = shown.clippingPlanes
  mat.clipShadows = true
  const decal = new THREE.Mesh(geo, mat)
  decal.renderOrder = 10 + layer
  decal.raycast = () => {}
  decal.userData.labelHelper = true
  decal.userData.labelId = label.id
  mesh.add(decal)
  return decal
}

/**
 * Lifts the decal a hair off the part (world space, before it is brought into the part's space).
 * The fast view only needs its polygon offset, but the final render traces real rays: a decal lying
 * exactly on the surface lets a ray that passes through its transparent pixels step past the part's
 * own surface too, and the part looks see-through wherever a label is. The lift stays well above the
 * path tracer's ray offset ((|coordinate| + 1) × 1e-4) and far below anything visible.
 */
function liftOffSurface(geo: THREE.BufferGeometry, layer: number) {
  const pos = geo.attributes.position
  const nrm = geo.attributes.normal
  let max = 0
  for (let i = 0; i < pos.count; i++) max = Math.max(max, Math.abs(pos.getX(i)), Math.abs(pos.getY(i)), Math.abs(pos.getZ(i)))
  const d = (max + 1) * 4e-4 * (1 + layer)
  const v = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(nrm, i).normalize().multiplyScalar(d)
    pos.setXYZ(i, pos.getX(i) + v.x, pos.getY(i) + v.y, pos.getZ(i) + v.z)
  }
  pos.needsUpdate = true
}

/** Drops triangles facing away from the projection (else thin parts get the logo on both sides). */
function frontFacesOnly(geo: THREE.BufferGeometry, n: THREE.Vector3) {
  const pos = geo.attributes.position
  const nrm = geo.attributes.normal
  const uv = geo.attributes.uv
  const keep: number[] = []
  const v = new THREE.Vector3()
  for (let t = 0; t < pos.count; t += 3) {
    v.set(0, 0, 0)
    for (let k = 0; k < 3; k++) v.x += nrm.getX(t + k), v.y += nrm.getY(t + k), v.z += nrm.getZ(t + k)
    if (v.dot(n) > 0.05) keep.push(t, t + 1, t + 2)
  }
  if (keep.length === pos.count) return
  const pick = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, size: number) => {
    const out = new Float32Array(keep.length * size)
    keep.forEach((i, j) => {
      for (let c = 0; c < size; c++) out[j * size + c] = a.getComponent(i, c)
    })
    return new THREE.BufferAttribute(out, size)
  }
  geo.setAttribute('position', pick(pos, 3))
  geo.setAttribute('normal', pick(nrm, 3))
  geo.setAttribute('uv', pick(uv, 2))
}

/** Rebuilds every label (cheap: a handful of decals). */
export function syncLabels() {
  clear()
  const st = useStore.getState()
  if (!st.model) return
  // realistic / illustration styles only: clay and line drawings show bare shapes
  if (st.renderStyle === 'clay' || st.renderStyle === 'line') return
  st.labels.forEach((l, i) => {
    const d = build(l, i)
    if (d) built.push(d)
  })
}

/** Default size of a new label: a quarter of the part's largest side. */
export function defaultLabelSize(mesh: THREE.Mesh) {
  const g = mesh.geometry
  if (!g.boundingBox) g.computeBoundingBox()
  const s = g.boundingBox!.getSize(new THREE.Vector3())
  mesh.updateWorldMatrix(true, false)
  const world = Math.max(s.x, s.y, s.z) * mesh.matrixWorld.getMaxScaleOnAxis()
  return Math.max(5, Math.round(world / realScale() / 4))
}
