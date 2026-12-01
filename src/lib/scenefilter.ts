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
