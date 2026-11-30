import * as THREE from 'three'
import type { Anchor, Flow } from '../store'
import { anchorWorld, realScale } from './overlay'
import { isShown } from './nodes'

/**
 * Animated fluid flow along a user-drawn path (pipes, ducts, any fluid circuit).
 * Rendered as a tube with travelling dashes; the dash has a bright head and a fading tail so
 * the direction stays readable on a still image.
 */

/** Global clock: free-running on screen, driven frame by frame during video export. */
export const flowClock = { t: 0, manual: false }

export function flowMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSpeed: { value: 1 },
      uColor: { value: new THREE.Color('#38bdf8') },
      uDashes: { value: 10 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vView;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uSpeed;
      uniform vec3 uColor;
      uniform float uDashes;
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vView;
      void main() {
        float f = fract(vUv.x * uDashes - uTime * uSpeed);
        float dash = smoothstep(0.05, 0.75, f) * (1.0 - smoothstep(0.82, 0.92, f));
        float rim = pow(1.0 - abs(dot(vN, vView)), 2.0);
        vec3 col = mix(uColor * 0.55, mix(uColor, vec3(1.0), 0.35), dash);
        float a = 0.35 + 0.65 * dash + 0.25 * rim;
        gl_FragColor = vec4(col + rim * 0.15, clamp(a, 0.0, 1.0));
      }`,
    transparent: true,
    depthWrite: false,
  })
}

export function flowPoints(f: Flow): THREE.Vector3[] {
  const pts: THREE.Vector3[] = []
  for (const a of f.points) {
    const w = anchorWorld(a)
    if (w && isShown(w.mesh)) pts.push(w.p)
  }
  return pts
}

/** Straight runs joined by rounded elbows, like real piping. */
function pipeCurve(pts: THREE.Vector3[], bend: number) {
  const path = new THREE.CurvePath<THREE.Vector3>()
  let cursor = pts[0].clone()
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i]
    if (i === pts.length - 1) {
      if (cursor.distanceTo(p) > 1e-6) path.add(new THREE.LineCurve3(cursor.clone(), p.clone()))
      break
    }
    const next = pts[i + 1]
    const inLen = p.distanceTo(pts[i - 1])
    const outLen = p.distanceTo(next)
    const r = Math.min(bend, inLen * 0.45, outLen * 0.45)
    const a = p.clone().add(pts[i - 1].clone().sub(p).setLength(r))
    const b = p.clone().add(next.clone().sub(p).setLength(r))
    if (cursor.distanceTo(a) > 1e-6) path.add(new THREE.LineCurve3(cursor.clone(), a))
    path.add(new THREE.QuadraticBezierCurve3(a, p.clone(), b))
    cursor = b
  }
  return path
}

export function flowGeometry(pts: THREE.Vector3[], diameterMm: number) {
  const radius = Math.max(1e-5, (diameterMm / 2) * realScale())
  const curve = pipeCurve(pts, radius * 4)
  const length = curve.getLength()
  const segments = Math.min(1200, Math.max(24, Math.round(length / (radius * 0.6))))
  const geo = new THREE.TubeGeometry(curve as THREE.Curve<THREE.Vector3>, segments, radius, 12, false)
  return { geo, length, radius, end: pts[pts.length - 1].clone() }
}

/**
 * Snaps a clicked surface point to the centre of the pipe: cast a ray straight into the part
 * and take the midpoint between the entry point and the far wall.
 */
export function centreInPart(mesh: THREE.Mesh, point: THREE.Vector3, worldNormal: THREE.Vector3): THREE.Vector3 {
  const probe = new THREE.Mesh(mesh.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }))
  probe.matrixWorld.copy(mesh.matrixWorld)
  probe.matrixAutoUpdate = false
  const dir = worldNormal.clone().normalize().negate()
  const ray = new THREE.Raycaster(point.clone().addScaledVector(dir, -1e-5), dir)
  const hits: THREE.Intersection[] = []
  probe.raycast(ray, hits)
  ;(probe.material as THREE.Material).dispose()
  hits.sort((a, b) => a.distance - b.distance)
  const far = hits.filter((h) => h.distance > 1e-4).pop()
  return far ? point.clone().lerp(far.point, 0.5) : point.clone()
}

export const emptyAnchor = (node: number, p: THREE.Vector3): Anchor => ({ node, p: p.toArray() as Anchor['p'], n: [0, 0, 0] })
