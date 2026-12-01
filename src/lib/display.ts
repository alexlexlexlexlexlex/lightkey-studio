import * as THREE from 'three'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import type { Part } from './model'

/**
 * Display layer: render styles (clay, illustration, line drawing), X-ray parts and hidden parts.
 *
 * The part's *real* material (the one the user edits / saves) is kept in `userData.real` while a
 * display material is shown. Everything that edits materials goes through realMaterial / setRealMaterial.
 */

export type RenderStyle = 'real' | 'clay' | 'illustration' | 'line'
export const HELPER_LAYER = 1

type Mat = THREE.Material | THREE.Material[]

export const realMaterial = (mesh: THREE.Mesh): Mat => (mesh.userData.real as Mat | undefined) ?? mesh.material
export const realMaterials = (mesh: THREE.Mesh) => {
  const m = realMaterial(mesh)
  return Array.isArray(m) ? m : [m]
}
export function setRealMaterial(mesh: THREE.Mesh, mat: Mat) {
  if (mesh.userData.real !== undefined) mesh.userData.real = mat
  else mesh.material = mat
}

/* ---------------- line rendering (pixel-width, consistent in hi-res exports) ---------------- */

const lineMaterials = new Set<LineMaterial | THREE.ShaderMaterial>()
const lineState = { w: 1, h: 1, scale: 1, width: 1.5 }

/** Called on resize and around exports: keeps line widths in screen pixels. */
export function setLineResolution(w: number, h: number, scale: number) {
  lineState.w = w
  lineState.h = h
  lineState.scale = scale
  for (const m of lineMaterials) updateLineMat(m)
}
export function setLineWidth(px: number) {
  lineState.width = px
  for (const m of lineMaterials) updateLineMat(m)
}
function updateLineMat(m: LineMaterial | THREE.ShaderMaterial) {
  if ((m as LineMaterial).isLineMaterial) {
    const lm = m as LineMaterial
    lm.resolution.set(lineState.w, lineState.h)
    lm.linewidth = lineState.width * lineState.scale * (lm.userData.widthFactor ?? 1)
  } else {
    const sm = m as THREE.ShaderMaterial
    sm.uniforms.uResolution.value.set(lineState.w, lineState.h)
    sm.uniforms.uThickness.value = lineState.width * 1.6 * lineState.scale * (sm.userData.widthFactor ?? 1)
  }
}

/** Inverted-hull silhouette (catches the outline of smooth shapes that crease edges miss). */
function hullMaterial(opacity: number) {
  const m = new THREE.ShaderMaterial({
    uniforms: {
      uResolution: { value: new THREE.Vector2(1, 1) },
      uThickness: { value: 2 },
      uColor: { value: new THREE.Color('#111111') },
      uOpacity: { value: opacity },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <clipping_planes_pars_vertex>
      uniform vec2 uResolution;
      uniform float uThickness;
      void main() {
        #include <begin_vertex>
        #include <project_vertex>
        #include <clipping_planes_vertex>
        vec4 clipNormal = projectionMatrix * vec4(normalMatrix * normal, 0.0);
        vec2 dir = clipNormal.xy;
        if (dot(dir, dir) > 1e-10) gl_Position.xy += normalize(dir) / uResolution * uThickness * gl_Position.w;
      }`,
    fragmentShader: /* glsl */ `
      #include <clipping_planes_pars_fragment>
      uniform vec3 uColor;
      uniform float uOpacity;
      void main() {
        #include <clipping_planes_fragment>
        gl_FragColor = vec4(uColor, uOpacity);
      }`,
    side: THREE.BackSide,
    transparent: opacity < 1,
    depthWrite: opacity >= 1,
  })
  m.clipping = true
  return m
}

const edgesCache = new WeakMap<THREE.BufferGeometry, LineSegmentsGeometry>()
function edgesFor(geo: THREE.BufferGeometry) {
  let e = edgesCache.get(geo)
  if (!e) {
    const edges = new THREE.EdgesGeometry(geo, 35)
    e = new LineSegmentsGeometry().fromEdgesGeometry(edges)
    edges.dispose()
    edgesCache.set(geo, e)
  }
  return e
}

/* ---------------- apply ---------------- */

function disposeDisplay(mesh: THREE.Mesh) {
  for (const m of (mesh.userData.displayMats as THREE.Material[] | undefined) ?? []) {
    lineMaterials.delete(m as LineMaterial)
    m.dispose()
  }
  for (const h of (mesh.userData.displayHelpers as THREE.Object3D[] | undefined) ?? []) h.parent?.remove(h)
  mesh.userData.displayMats = []
  mesh.userData.displayHelpers = []
}

export interface DisplaySettings {
  style: RenderStyle
  xrayOpacity: number
  /** when isolating: the only part meshes shown */
  isolated?: Set<string> | null
  /** all model nodes (groups get their own hidden flag) */
  nodes?: THREE.Object3D[]
}

export function applyDisplay(parts: Part[], s: DisplaySettings) {
  for (const n of s.nodes ?? []) if (!(n as THREE.Mesh).isMesh) n.visible = !n.userData.hidden
  for (const p of parts) {
    const mesh = p.mesh
    disposeDisplay(mesh)
    const real = realMaterial(mesh)
    mesh.material = real
    delete mesh.userData.real
    mesh.visible = !mesh.userData.hidden && (!s.isolated || s.isolated.has(mesh.uuid))
    const ghost = !!mesh.userData.ghost
    if (s.style === 'real' && !ghost) continue

    const created: THREE.Material[] = []
    const reals = Array.isArray(real) ? real : [real]
    let shown: THREE.Material[]
    if (s.style === 'clay') {
      shown = [new THREE.MeshStandardMaterial({ color: '#ecebe8', roughness: 0.85, metalness: 0 })]
      created.push(...shown)
    } else if (s.style === 'line') {
      // pure paper white: not affected by tone mapping
      shown = [new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false })]
      created.push(...shown)
    } else {
      shown = reals
    }
    if (ghost) {
      shown = shown.map((m) => {
        const g = m.clone()
        g.transparent = true
        g.opacity = s.xrayOpacity
        g.depthWrite = false
        ;(g as THREE.MeshPhysicalMaterial).transmission = 0
        created.push(g)
        return g
      })
    }
    // shared material arrays must keep their geometry groups
    mesh.material = Array.isArray(real) && shown.length === 1 && reals.length > 1 ? reals.map(() => shown[0]) : shown.length === 1 ? shown[0] : shown
    mesh.userData.real = real

    if (s.style === 'line' || s.style === 'illustration') {
      const factor = ghost ? 0.6 : 1
      const lm = new LineMaterial({ color: 0x111111, linewidth: 1, transparent: ghost, opacity: ghost ? 0.35 : 1 })
      lm.userData.widthFactor = factor * 0.75
      const lines = new LineSegments2(edgesFor(mesh.geometry), lm)
      const hm = hullMaterial(ghost ? 0.35 : 1)
      hm.userData.widthFactor = factor
      const hull = new THREE.Mesh(mesh.geometry, hm)
      for (const h of [lines, hull]) {
        h.layers.set(HELPER_LAYER)
        h.raycast = () => {}
        h.userData.displayHelper = true
        mesh.add(h)
        mesh.userData.displayHelpers.push(h)
      }
      lineMaterials.add(lm)
      lineMaterials.add(hm)
      updateLineMat(lm)
      updateLineMat(hm)
      created.push(lm, hm)
    }
    mesh.userData.displayMats = created
  }
}

/** Materials that must receive the section clipping plane (display + helper lines). */
export function clippableMaterials(mesh: THREE.Mesh): THREE.Material[] {
  const shown = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
  const helpers = ((mesh.userData.displayHelpers as THREE.Mesh[] | undefined) ?? []).map((h) => h.material as THREE.Material)
  const labels = mesh.children.filter((c) => c.userData.labelHelper).map((c) => (c as THREE.Mesh).material as THREE.Material)
  return [...shown, ...helpers, ...labels]
}
