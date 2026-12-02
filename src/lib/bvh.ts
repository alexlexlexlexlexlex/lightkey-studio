import * as THREE from 'three'

/**
 * Large assemblies: picking a part (click, hover, drop a material, place an annotation) ray-casts
 * every triangle. Dense meshes get a bounding-volume hierarchy (three-mesh-bvh), built in idle time
 * after each load, so picking stays instant with millions of triangles. Until it is ready the plain
 * ray cast is used. The library is downloaded only when a model has dense parts.
 */

const DENSE = 5000 // triangles
let patched: Promise<typeof import('three-mesh-bvh')> | null = null
let generation = 0

const tris = (g: THREE.BufferGeometry) => (g.index ? g.index.count : (g.attributes.position?.count ?? 0)) / 3

export function scheduleBVH(root: THREE.Object3D) {
  const job = ++generation
  const dense: THREE.BufferGeometry[] = []
  root.traverse((o) => {
    const g = (o as THREE.Mesh).geometry as (THREE.BufferGeometry & { boundsTree?: unknown }) | undefined
    if ((o as THREE.Mesh).isMesh && g && !g.boundsTree && tris(g) > DENSE && !dense.includes(g)) dense.push(g)
  })
  if (!dense.length) return
  patched ??= import('three-mesh-bvh').then((m) => {
    const proto = THREE.BufferGeometry.prototype as unknown as Record<string, unknown>
    proto.computeBoundsTree = m.computeBoundsTree
    proto.disposeBoundsTree = m.disposeBoundsTree
    THREE.Mesh.prototype.raycast = m.acceleratedRaycast
    return m
  })
  void patched.then(() => {
    const idle = (f: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(() => f(), { timeout: 500 }) : setTimeout(f, 16))
    const step = () => {
      if (job !== generation) return // another model was loaded meanwhile
      const g = dense.shift() as (THREE.BufferGeometry & { computeBoundsTree?: () => void; boundsTree?: unknown }) | undefined
      if (!g) return
      try {
        if (!g.boundsTree) g.computeBoundsTree?.()
      } catch {
        /* keep the plain ray cast for this one */
      }
      idle(step)
    }
    idle(step)
  })
}
