import * as THREE from 'three'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Reflector } from 'three/examples/jsm/objects/Reflector.js'
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js'
import { useStore, type SceneLight } from '../store'
import { dirFrom, lightFrame } from '../lib/lighting'
import { renderFrame } from '../lib/post'
import { cropRect } from '../lib/render'

RectAreaLightUniformsLib.init()

/* ================= final render (image style, depth of field, backplate) ================= */

/** The path tracer is loaded only when the final preview or a final render is used. */
type FinalModule = typeof import('../lib/final')
let finalMod: FinalModule | null = null
let finalLoading = false
function loadFinal() {
  if (finalMod || finalLoading) return
  finalLoading = true
  import('../lib/final').then((m) => {
    finalMod = m
    m.markPreviewDirty()
  })
}

/** Takes over R3F's render: every frame goes through renderFrame (see lib/post.ts). */
export function PostRenderer() {
  const finalPreview = useStore((s) => s.finalPreview)
  // anything the path tracer reads → rebuild its scene (debounced in lib/final.ts)
  useEffect(() => {
    if (!finalPreview) {
      useStore.getState().set({ finalStatus: null })
      return
    }
    loadFinal()
    const keys = [
      'model', 'parts', 'matVersion', 'explode', 'renderStyle', 'xrayOpacity', 'labels', 'assetVersion', 'lights', 'envLights',
      'envId', 'envIntensity', 'envRotation', 'showEnvBackground', 'bgBlur', 'bgColor', 'backplate', 'groundReflect', 'groundShadow', 'final', 'isolated', 'dof',
    ] as const
    return useStore.subscribe((s, prev) => {
      if (keys.some((k) => s[k] !== prev[k])) finalMod?.markPreviewDirty()
    })
  }, [finalPreview])

  useFrame(({ gl, scene, camera, size, invalidate }) => {
    const st = useStore.getState()
    if (st.finalPreview && !st.exporting) {
      if (!finalMod) invalidate()
      else if (finalMod.previewFrame(gl, scene, camera as THREE.PerspectiveCamera)) {
        if ((useStore.getState().finalStatus?.samples ?? 0) < st.final.samples) invalidate()
        return
      } else invalidate() // waiting for the debounced rebuild
    }
    // on screen, the vignette / photo follow the export frame; exports render that frame only
    let crop: { x: number; y: number; w: number; h: number } | undefined
    if (!st.exporting && st.aspect !== 'view' && size.width > 0) {
      const r = cropRect(size.width, size.height, st.aspect)
      crop = { x: r.x / size.width, y: r.y / size.height, w: r.w / size.width, h: r.h / size.height }
    }
    renderFrame(gl, scene, camera as THREE.PerspectiveCamera, { crop })
  }, 1)
  return null
}

/* ================= physical lights ================= */

/** Lights around the model; they turn with the environment when "lights follow the camera". */
export function SceneLights() {
  const lights = useStore((s) => s.lights)
  const model = useStore((s) => s.model)
  const explodeLevel = useStore((s) => s.explode.level)
  const envRotation = useStore((s) => s.envRotation)
  const scene = useThree((s) => s.scene)
  const group = useRef<THREE.Group>(null)
  const frame = useMemo(() => lightFrame(), [model, lights, explodeLevel]) // eslint-disable-line react-hooks/exhaustive-deps

  useFrame(() => {
    if (group.current) group.current.rotation.y = scene.environmentRotation.y - THREE.MathUtils.degToRad(envRotation)
  })
  if (!model) return null
  const on = lights.filter((l) => l.on)
  return (
    <group ref={group} position={frame.center}>
      {on.map((l) => (
        <OneLight key={l.id} light={l} radius={frame.radius} anchor={group} />
      ))}
      <ShadowCatcher show={on.some((l) => l.shadow && l.type !== 'area')} radius={frame.radius} y={-frame.center.y} />
    </group>
  )
}

const markerMat = (color: string) => new THREE.MeshBasicMaterial({ color, toneMapped: false })

function OneLight({ light: l, radius, anchor }: { light: SceneLight; radius: number; anchor: React.RefObject<THREE.Group | null> }) {
  const ref = useRef<THREE.Light>(null)
  const pos = dirFrom(l.azimuth, l.elevation).multiplyScalar(l.distance * radius)
  const d = l.distance * radius
  // intensities are normalised so the slider gives the same exposure whatever the size / distance
  const intensity = l.type === 'area' ? l.intensity * 6 : l.intensity * 4 * d * d
  const marker = useMemo(() => markerMat(l.color), [l.color])
  useEffect(() => () => marker.dispose(), [marker])

  useLayoutEffect(() => {
    const light = ref.current
    if (!light) return
    if ((light as THREE.SpotLight).isSpotLight && anchor.current) (light as THREE.SpotLight).target = anchor.current
    if ((light as THREE.RectAreaLight).isRectAreaLight) {
      light.lookAt(light.parent!.getWorldPosition(new THREE.Vector3()))
    }
    const shadow = (light as THREE.SpotLight | THREE.PointLight).shadow
    if (shadow) {
      shadow.mapSize.set(2048, 2048)
      shadow.bias = -0.0004
      shadow.normalBias = 0.01 * radius
      const cam = shadow.camera as THREE.PerspectiveCamera
      cam.near = Math.max(0.01, d - radius * 2)
      cam.far = d + radius * 3
      cam.updateProjectionMatrix()
      shadow.needsUpdate = true
    }
  })

  const size = l.size * radius
  const markerGeo =
    l.type === 'area' ? <planeGeometry args={[size, size * 0.6]} /> : <sphereGeometry args={[radius * 0.035, 12, 8]} />
  return (
    <group position={pos}>
      {l.type === 'spot' && (
        <spotLight
          ref={ref as React.Ref<THREE.SpotLight>}
          color={l.color}
          intensity={intensity}
          angle={THREE.MathUtils.degToRad(Math.max(2, Math.min(80, l.angle)))}
          penumbra={l.softness}
          decay={2}
          distance={0}
          castShadow={l.shadow}
        />
      )}
      {l.type === 'point' && <pointLight ref={ref as React.Ref<THREE.PointLight>} color={l.color} intensity={intensity} decay={2} distance={0} castShadow={l.shadow} />}
      {l.type === 'area' && <rectAreaLight ref={ref as React.Ref<THREE.RectAreaLight>} color={l.color} intensity={intensity} width={size} height={size * 0.6} />}
      {/* where the light is (viewport only) */}
      <mesh
        material={marker}
        userData={{ captureHidden: true }}
        raycast={() => null}
        onUpdate={(m) => {
          if (l.type === 'area') m.lookAt(m.parent!.parent!.getWorldPosition(new THREE.Vector3()))
        }}
      >
        {markerGeo}
      </mesh>
    </group>
  )
}

/** Receives the lights' shadows on the ground and nothing else (works on any background). */
function ShadowCatcher({ show, radius, y }: { show: boolean; radius: number; y: number }) {
  const photo = useStore((s) => s.backplate.on && !!s.backplate.asset && !s.showEnvBackground)
  const pm = useStore((s) => s.photoMatch)
  if (!show) return null
  return (
    <mesh rotation-x={-Math.PI / 2} position-y={y + 0.0003} receiveShadow raycast={() => null} userData={{ groundLayer: true }}>
      <planeGeometry args={[radius * 30, radius * 30]} />
      <shadowMaterial opacity={photo ? pm.shadowOpacity : 0.35} color={photo ? pm.shadowColor : '#000000'} transparent depthWrite={false} />
    </mesh>
  )
}

/* ================= reflective ground ================= */

const FloorShader = {
  name: 'LightkeyFloor',
  uniforms: {
    color: { value: null as THREE.Color | null },
    tDiffuse: { value: null as THREE.Texture | null },
    textureMatrix: { value: null as THREE.Matrix4 | null },
    strength: { value: 0.35 },
    blur: { value: 0.3 },
    center: { value: new THREE.Vector2() },
    radius: { value: 1 },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec3 vWorld;
    #include <common>
    #include <logdepthbuf_pars_vertex>
    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      #include <logdepthbuf_vertex>
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float strength;
    uniform float blur;
    uniform vec2 center;
    uniform float radius;
    varying vec4 vUv;
    varying vec3 vWorld;
    #include <logdepthbuf_pars_fragment>
    void main() {
      #include <logdepthbuf_fragment>
      vec2 uv = vUv.xy / vUv.w;
      float s = blur * 0.012;
      vec4 r = vec4(0.0);
      for (int i = -2; i <= 2; i++)
        for (int j = -2; j <= 2; j++) r += texture2D(tDiffuse, uv + vec2(float(i), float(j)) * s);
      r /= 25.0;
      float d = length(vWorld.xz - center) / radius;
      float k = strength * (1.0 - smoothstep(0.25, 1.0, d));
      gl_FragColor = vec4(r.rgb * k, r.a * k);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
}

/** Called around the mirror render (PSD export: product hidden in the main view, kept in the mirror). */
export const reflectionHooks: { before?: () => void; after?: () => void } = {}

/** Mirror floor that shows only the product's reflection, fading out around it. */
export function GroundReflection() {
  const settings = useStore((s) => s.groundReflect)
  const model = useStore((s) => s.model)
  const explodeLevel = useStore((s) => s.explode.level)
  const gl = useThree((s) => s.gl)
  const frame = useMemo(() => lightFrame(), [model, explodeLevel]) // eslint-disable-line react-hooks/exhaustive-deps
  const reflector = useMemo(() => {
    if (!settings.on) return null
    const size = gl.getDrawingBufferSize(new THREE.Vector2())
    const res = Math.min(2048, Math.max(512, Math.max(size.x, size.y)))
    const r = new Reflector(new THREE.PlaneGeometry(1, 1), { textureWidth: res, textureHeight: res, clipBias: 0.002, shader: FloorShader, multisample: 4 })
    const mat = r.material as THREE.ShaderMaterial
    mat.transparent = true
    mat.premultipliedAlpha = true
    mat.depthWrite = false
    r.rotation.x = -Math.PI / 2
    r.raycast = () => {}
    r.userData.groundLayer = true
    r.userData.reflector = true
    r.renderOrder = -1
    // reflect the product only: no background in the mirror image
    const original = r.onBeforeRender.bind(r)
    r.onBeforeRender = (renderer, scene, camera, geometry, material, group) => {
      const bg = scene.background
      const cc = renderer.getClearColor(new THREE.Color())
      const ca = renderer.getClearAlpha()
      scene.background = null
      renderer.setClearColor(0x000000, 0)
      reflectionHooks.before?.()
      try {
        original(renderer, scene, camera, geometry, material, group)
      } finally {
        reflectionHooks.after?.()
        scene.background = bg
        renderer.setClearColor(cc, ca)
      }
    }
    return r
  }, [settings.on, gl])

  useEffect(
    () => () => {
      if (!reflector) return
      reflector.dispose()
      reflector.geometry.dispose()
    },
    [reflector],
  )
  if (!reflector || !model) return null
  const u = (reflector.material as THREE.ShaderMaterial).uniforms
  u.strength.value = settings.strength
  u.blur.value = settings.blur
  u.center.value.set(frame.center.x, frame.center.z)
  u.radius.value = frame.radius * 2.2
  reflector.position.set(frame.center.x, 0, frame.center.z)
  reflector.scale.setScalar(frame.radius * 6)
  return <primitive object={reflector} />
}
