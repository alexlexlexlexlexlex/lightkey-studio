import * as THREE from 'three'
import { useStore } from '../store'

/**
 * Hides everything that is not the product for renders that read the whole scene (path tracer,
 * compositing passes): outlines, edges, section helpers, contact shadows, mirror floor, light
 * markers, flows… Labels and the human scale figure stay. Returns the undo.
 */
export function hideNonProduct(scene: THREE.Scene, keep: (o: THREE.Object3D) => boolean = () => false) {
  const parts = new Set<THREE.Object3D>(useStore.getState().parts.map((p) => p.mesh))
  const undo: (() => void)[] = []
  scene.traverse((o) => {
    if (o === scene || !o.visible || keep(o)) return
    const hide =
      o.userData.captureHidden ||
      o.userData.pathHidden ||
      ((o as THREE.Mesh).isMesh && !parts.has(o) && !o.userData.labelHelper && !o.userData.keepInFinal) ||
      (o as THREE.Line).isLine ||
      (o as THREE.Points).isPoints
    if (hide) {
      o.visible = false
      undo.push(() => (o.visible = true))
    }
  })
  return () => undo.reverse().forEach((f) => f())
}

/**
 * Runs `draw` with only the ground shadows visible on white: the product writes depth (it hides the
 * floor behind it) but no colour, helpers and the mirror floor are hidden. The result is meant to be
 * multiplied over an image (shadow pass, final render on an environment background, PSD layer).
 */
export function withShadowsOnly<T>(scene: THREE.Scene, draw: () => T): T {
  const undo: (() => void)[] = []
  for (const p of useStore.getState().parts) {
    for (const m of [p.mesh.material].flat()) {
      const cw = m.colorWrite
      m.colorWrite = false
      undo.push(() => (m.colorWrite = cw))
    }
  }
  scene.traverse((o) => {
    if (!o.visible) return
    if (o.userData.captureHidden || o.userData.reflector || o.userData.labelHelper || o.userData.displayHelper || o.userData.finalFloor) {
      o.visible = false
      undo.push(() => (o.visible = true))
    }
  })
  const bg = scene.background
  scene.background = new THREE.Color('#ffffff')
  try {
    return draw()
  } finally {
    scene.background = bg
    undo.reverse().forEach((f) => f())
  }
}
