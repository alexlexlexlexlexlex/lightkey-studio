import * as THREE from 'three'

export type PresetId =
  | 'galvanized'
  | 'fiberglass'
  | 'aluminium'
  | 'powder-ral'
  | 'brushed'
  | 'chrome'
  | 'plastic-matte'
  | 'glass'
  | 'wood'
  | 'gold'
  | 'anodized'
  | 'plastic-gloss'
  | 'rubber'
  | 'ceramic'
  | 'glass-smoked'
  | 'paint-metallic'
  | 'paint-pearl'
  | 'paint-gloss'
  | 'plastic-translucent'
  | 'polycarbonate'
  | 'glass-frosted'
  | 'emissive'
  | 'carbon'
  | 'fabric'
  | 'copper'
  | 'brass'
  | 'stainless'

export interface Preset {
  id: PresetId
  name: string
  category: 'Industriels' | 'Métaux' | 'Peintures' | 'Plastiques' | 'Verres' | 'Naturels' | 'Spéciaux'
  /** CSS background used for the library swatch */
  swatch: string
  build: () => THREE.MeshPhysicalMaterial
  /** procedural textures tiled at a real size (mm per tile) instead of once per part */
  tileMm?: number
}

/* ---------- Procedural textures (generated once, shared) ---------- */

let woodTex: THREE.CanvasTexture | null = null
function woodTexture() {
  if (woodTex) return woodTex
  const size = 1024
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')!
  // Near-white base: the material colour tints it, so the colour picker still works.
  g.fillStyle = '#f4ebe1'
  g.fillRect(0, 0, size, size)
  const rand = mulberry32(7)
  // Growth rings as wavy vertical bands
  for (let i = 0; i < 140; i++) {
    const x0 = rand() * size
    const w = 1 + rand() * 6
    const amp = 6 + rand() * 18
    const freq = 0.004 + rand() * 0.006
    const phase = rand() * Math.PI * 2
    const shade = 120 + rand() * 90
    g.strokeStyle = `rgba(${shade * 0.75},${shade * 0.55},${shade * 0.4},${0.12 + rand() * 0.3})`
    g.lineWidth = w
    g.beginPath()
    for (let y = 0; y <= size; y += 8) {
      const x = x0 + Math.sin(y * freq + phase) * amp + Math.sin(y * 0.031 + phase) * 2
      if (y === 0) g.moveTo(x, y)
      else g.lineTo(x, y)
    }
    g.stroke()
  }
  // Fine fibres
  for (let i = 0; i < 2500; i++) {
    const x = rand() * size
    const y = rand() * size
    g.fillStyle = `rgba(90,55,30,${rand() * 0.08})`
    g.fillRect(x, y, 1, 8 + rand() * 40)
  }
  woodTex = new THREE.CanvasTexture(c)
  woodTex.colorSpace = THREE.SRGBColorSpace
  woodTex.wrapS = woodTex.wrapT = THREE.RepeatWrapping
  woodTex.anisotropy = 8
  return woodTex
}


/** Hot-dip galvanised spangle: irregular crystal cells with slightly different reflectance. */
let spangleTex: { map: THREE.CanvasTexture; rough: THREE.CanvasTexture } | null = null
function spangleTextures() {
  if (spangleTex) return spangleTex
  const size = 1024
  const mk = () => {
    const c = document.createElement('canvas')
    c.width = c.height = size
    return c
  }
  const cm = mk()
  const cr = mk()
  const gm = cm.getContext('2d')!
  const gr = cr.getContext('2d')!
  const rand = mulberry32(21)
  // Voronoi-ish cells drawn as overlapping irregular polygons, larger first
  const cells = 420
  for (let i = 0; i < cells; i++) {
    const x = rand() * size
    const y = rand() * size
    const r = 18 + rand() * 70
    const v = 200 + rand() * 55
    const rv = 90 + rand() * 120
    const n = 6 + Math.floor(rand() * 4)
    const a0 = rand() * Math.PI
    const path = new Path2D()
    for (let k = 0; k < n; k++) {
      const a = a0 + (k / n) * Math.PI * 2
      const rr = r * (0.6 + rand() * 0.5)
      const px = x + Math.cos(a) * rr
      const py = y + Math.sin(a) * rr
      if (k === 0) path.moveTo(px, py)
      else path.lineTo(px, py)
    }
    path.closePath()
    for (const [ox, oy] of [[0, 0], [size, 0], [-size, 0], [0, size], [0, -size]]) {
      gm.save()
      gm.translate(ox, oy)
      gm.fillStyle = `rgb(${v},${v},${v + 2})`
      gm.fill(path)
      // feathery dendrites inside the crystal
      gm.strokeStyle = `rgba(255,255,255,${0.08 + rand() * 0.1})`
      gm.lineWidth = 1
      for (let d = 0; d < 5; d++) {
        const a = rand() * Math.PI * 2
        gm.beginPath()
        gm.moveTo(x, y)
        gm.lineTo(x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8)
        gm.stroke()
      }
      gm.restore()
      gr.save()
      gr.translate(ox, oy)
      gr.fillStyle = `rgb(${rv},${rv},${rv})`
      gr.fill(path)
      gr.restore()
    }
  }
  const map = new THREE.CanvasTexture(cm)
  map.colorSpace = THREE.SRGBColorSpace
  const rough = new THREE.CanvasTexture(cr)
  for (const t of [map, rough]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.repeat.set(2, 2)
    t.anisotropy = 8
  }
  spangleTex = { map, rough }
  return spangleTex
}

/** Fibreglass (pultruded / wound): fine longitudinal strands under a resin layer. */
let fibreTex: THREE.CanvasTexture | null = null
function fibreTexture() {
  if (fibreTex) return fibreTex
  const w = 512
  const h = 1024
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')!
  g.fillStyle = 'rgb(236,234,226)'
  g.fillRect(0, 0, w, h)
  const rand = mulberry32(5)
  for (let i = 0; i < 2600; i++) {
    const x = rand() * w
    const v = 200 + rand() * 50
    g.strokeStyle = `rgba(${v},${v - 4},${v - 14},${0.15 + rand() * 0.35})`
    g.lineWidth = 0.6 + rand() * 1.4
    g.beginPath()
    const y0 = rand() * h
    g.moveTo(x, y0)
    g.lineTo(x + (rand() - 0.5) * 6, y0 + 80 + rand() * 400)
    g.stroke()
  }
  fibreTex = new THREE.CanvasTexture(c)
  fibreTex.colorSpace = THREE.SRGBColorSpace
  fibreTex.wrapS = fibreTex.wrapT = THREE.RepeatWrapping
  fibreTex.repeat.set(3, 1)
  fibreTex.anisotropy = 8
  return fibreTex
}

let brushedTex: THREE.CanvasTexture | null = null
function brushedTexture() {
  if (brushedTex) return brushedTex
  const w = 1024
  const h = 256
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')!
  g.fillStyle = 'rgb(215,215,215)'
  g.fillRect(0, 0, w, h)
  const rand = mulberry32(3)
  for (let i = 0; i < 1800; i++) {
    const v = 150 + rand() * 105
    g.fillStyle = `rgba(${v},${v},${v},${0.25 + rand() * 0.5})`
    g.fillRect(rand() * w - 200, rand() * h, 200 + rand() * 800, 1)
  }
  brushedTex = new THREE.CanvasTexture(c)
  brushedTex.wrapS = brushedTex.wrapT = THREE.RepeatWrapping
  brushedTex.repeat.set(1, 4)
  brushedTex.anisotropy = 8
  return brushedTex
}

/** 2x2 twill carbon weave (colour, tinted by the material colour). */
let carbonTex: THREE.CanvasTexture | null = null
function carbonTexture() {
  if (carbonTex) return carbonTex
  const size = 512
  const n = 8 // tows per tile
  const w = size / n
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')!
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const horizontal = Math.floor((i + j) / 2) % 2 === 0
      const grad = horizontal ? g.createLinearGradient(0, j * w, 0, (j + 1) * w) : g.createLinearGradient(i * w, 0, (i + 1) * w, 0)
      grad.addColorStop(0, '#202020')
      grad.addColorStop(0.5, horizontal ? '#bdbdbd' : '#8a8a8a')
      grad.addColorStop(1, '#202020')
      g.fillStyle = grad
      g.fillRect(i * w, j * w, w, w)
      // fibres along the tow
      g.strokeStyle = 'rgba(0,0,0,.18)'
      g.lineWidth = 1
      for (let k = 2; k < w; k += 3) {
        g.beginPath()
        if (horizontal) {
          g.moveTo(i * w, j * w + k)
          g.lineTo((i + 1) * w, j * w + k)
        } else {
          g.moveTo(i * w + k, j * w)
          g.lineTo(i * w + k, (j + 1) * w)
        }
        g.stroke()
      }
    }
  carbonTex = new THREE.CanvasTexture(c)
  carbonTex.colorSpace = THREE.SRGBColorSpace
  carbonTex.wrapS = carbonTex.wrapT = THREE.RepeatWrapping
  carbonTex.anisotropy = 8
  return carbonTex
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/* ---------- Presets ---------- */

const phys = (p: THREE.MeshPhysicalMaterialParameters) => new THREE.MeshPhysicalMaterial(p)

export const PRESETS: Preset[] = [
  {
    id: 'galvanized',
    name: 'Acier galvanisé',
    category: 'Industriels',
    swatch:
      'conic-gradient(from 20deg at 40% 40%, #d9dde1, #aeb4ba, #e8ebee, #9fa6ad, #cfd4d8, #b7bdc3, #d9dde1), radial-gradient(circle, #c8cdd2, #6b7280)',
    build: () => {
      const t = spangleTextures()
      return phys({ color: '#c3c8cd', map: t.map, metalness: 1, roughness: 0.55, roughnessMap: t.rough })
    },
  },
  {
    id: 'fiberglass',
    name: 'Fibre de verre',
    category: 'Industriels',
    swatch:
      'repeating-linear-gradient(90deg, rgba(255,255,255,.18) 0 1px, transparent 1px 4px), radial-gradient(circle at 35% 30%, #fbfaf4, #ddd8c6 50%, #8f8a78 95%)',
    build: () =>
      phys({
        color: '#e9e5d6',
        map: fibreTexture(),
        metalness: 0,
        roughness: 0.42,
        clearcoat: 0.45,
        clearcoatRoughness: 0.25,
        sheen: 0.3,
        sheenColor: new THREE.Color('#fff8e8'),
      }),
  },
  {
    id: 'aluminium',
    name: 'Aluminium',
    category: 'Industriels',
    swatch: 'radial-gradient(circle at 35% 30%, #f8f9fa, #cfd3d8 35%, #7d848c 75%, #3f454c)',
    build: () => phys({ color: '#d6d9dd', metalness: 1, roughness: 0.3 }),
  },
  {
    id: 'powder-ral',
    name: 'Thermolaqué (RAL)',
    category: 'Industriels',
    swatch: 'radial-gradient(circle at 35% 28%, #8c949a 0 5%, #4b5257 25%, #383e42 60%, #15181a 95%)',
    build: () => {
      const m = phys({ color: RAL['7016'].hex, metalness: 0.05, roughness: 0.48, clearcoat: 0.25, clearcoatRoughness: 0.4 })
      m.userData.ral = '7016'
      return m
    },
  },
  {
    id: 'brushed',
    name: 'Métal brossé',
    category: 'Métaux',
    swatch:
      'repeating-linear-gradient(0deg, rgba(255,255,255,.08) 0 1px, transparent 1px 3px), radial-gradient(circle at 35% 30%, #f4f5f7, #9ca3af 45%, #4b5563 80%, #1f2937)',
    build: () =>
      phys({
        color: '#c9ccd1',
        metalness: 1,
        roughness: 0.42,
        roughnessMap: brushedTexture(),
        anisotropy: 0.85,
      }),
  },
  {
    id: 'chrome',
    name: 'Chrome',
    category: 'Métaux',
    swatch: 'radial-gradient(circle at 35% 30%, #ffffff, #d4d4d8 20%, #27272a 50%, #a1a1aa 70%, #18181b)',
    build: () => phys({ color: '#f4f4f5', metalness: 1, roughness: 0.04 }),
  },
  {
    id: 'gold',
    name: 'Or poli',
    category: 'Métaux',
    swatch: 'radial-gradient(circle at 35% 30%, #fff7d6, #f5c542 30%, #8a5a00 70%, #3b2600)',
    build: () => phys({ color: '#f2c35b', metalness: 1, roughness: 0.12 }),
  },
  {
    id: 'anodized',
    name: 'Aluminium anodisé',
    category: 'Métaux',
    swatch: 'radial-gradient(circle at 35% 30%, #c7d2fe, #4f46e5 45%, #1e1b4b 85%)',
    build: () => phys({ color: '#4f5bd5', metalness: 0.9, roughness: 0.3, clearcoat: 0.2 }),
  },
  {
    id: 'plastic-matte',
    name: 'Plastique mat',
    category: 'Plastiques',
    swatch: 'radial-gradient(circle at 35% 30%, #fb923c, #ea580c 50%, #7c2d12 95%)',
    build: () => phys({ color: '#e8642c', metalness: 0, roughness: 0.62, specularIntensity: 0.5 }),
  },
  {
    id: 'plastic-gloss',
    name: 'Plastique brillant',
    category: 'Plastiques',
    swatch: 'radial-gradient(circle at 35% 28%, #ffffff 0 6%, #f87171 14%, #b91c1c 55%, #450a0a 95%)',
    build: () => phys({ color: '#c81e2b', metalness: 0, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.05 }),
  },
  {
    id: 'rubber',
    name: 'Caoutchouc',
    category: 'Plastiques',
    swatch: 'radial-gradient(circle at 35% 30%, #52525b, #27272a 50%, #09090b 95%)',
    build: () => phys({ color: '#1c1c1f', metalness: 0, roughness: 0.9, specularIntensity: 0.3 }),
  },
  {
    id: 'glass',
    name: 'Verre',
    category: 'Verres',
    swatch:
      'radial-gradient(circle at 35% 28%, rgba(255,255,255,.95) 0 6%, rgba(255,255,255,.15) 18%, rgba(186,230,253,.25) 60%, rgba(255,255,255,.6) 92%), #3f3f46',
    build: () =>
      phys({
        color: '#ffffff',
        metalness: 0,
        roughness: 0.02,
        transmission: 1,
        thickness: 0.6,
        ior: 1.5,
        specularIntensity: 1,
      }),
  },
  {
    id: 'glass-smoked',
    name: 'Verre fumé',
    category: 'Verres',
    swatch:
      'radial-gradient(circle at 35% 28%, rgba(255,255,255,.9) 0 6%, rgba(120,113,108,.6) 25%, rgba(41,37,36,.85) 75%, rgba(200,200,200,.5) 95%)',
    build: () =>
      phys({
        color: '#ffffff',
        metalness: 0,
        roughness: 0.05,
        transmission: 1,
        thickness: 1,
        ior: 1.5,
        attenuationColor: new THREE.Color('#6b5d52'),
        attenuationDistance: 0.6,
      }),
  },
  {
    id: 'wood',
    name: 'Bois',
    category: 'Naturels',
    swatch:
      'repeating-radial-gradient(ellipse at 20% 120%, #b07a4a 0 4px, #8b5a2b 5px 7px, #c08a5a 8px 12px), #8b5a2b',
    build: () =>
      phys({
        color: '#c4864f',
        map: woodTexture(),
        metalness: 0,
        roughness: 0.55,
        clearcoat: 0.35,
        clearcoatRoughness: 0.25,
      }),
  },
  {
    id: 'ceramic',
    name: 'Céramique',
    category: 'Naturels',
    swatch: 'radial-gradient(circle at 35% 28%, #ffffff 0 8%, #f5f5f4 25%, #a8a29e 85%)',
    build: () => phys({ color: '#f3f1ec', metalness: 0, roughness: 0.25, clearcoat: 0.8, clearcoatRoughness: 0.1 }),
  },
  {
    id: 'stainless',
    name: 'Inox brossé',
    category: 'Métaux',
    swatch:
      'repeating-linear-gradient(90deg, rgba(255,255,255,.1) 0 1px, transparent 1px 3px), radial-gradient(circle at 35% 30%, #fafafa, #b8bcc2 45%, #5b6169 85%)',
    build: () =>
      phys({ color: '#d4d6d9', metalness: 1, roughness: 0.32, roughnessMap: brushedTexture(), anisotropy: 0.7, anisotropyRotation: Math.PI / 2 }),
  },
  {
    id: 'copper',
    name: 'Cuivre',
    category: 'Métaux',
    swatch: 'radial-gradient(circle at 35% 30%, #ffe2cf, #d9825b 35%, #8a3d1f 75%, #3a170a)',
    build: () => phys({ color: '#e7a07c', metalness: 1, roughness: 0.22 }),
  },
  {
    id: 'brass',
    name: 'Laiton',
    category: 'Métaux',
    swatch: 'radial-gradient(circle at 35% 30%, #fff4cc, #d6b25a 35%, #7f6222 75%, #33270a)',
    build: () => phys({ color: '#e1c27a', metalness: 1, roughness: 0.25 }),
  },
  {
    id: 'paint-metallic',
    name: 'Peinture métallisée',
    category: 'Peintures',
    swatch: 'radial-gradient(circle at 35% 28%, #ffffff 0 5%, #7aa7d9 15%, #1f4f8f 50%, #0b1d3a 92%)',
    build: () => {
      const m = phys({ color: '#2a5ea8', metalness: 0.75, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.03 })
      m.userData.flakes = 0.35
      m.userData.flakeSize = 0.4
      return m
    },
  },
  {
    id: 'paint-pearl',
    name: 'Peinture nacrée',
    category: 'Peintures',
    swatch: 'radial-gradient(circle at 35% 28%, #ffffff 0 6%, #f1e9ff 20%, #cfe7f5 45%, #e8d5c4 70%, #8d8c99 95%)',
    build: () =>
      phys({
        color: '#f3f1ee',
        metalness: 0.15,
        roughness: 0.3,
        clearcoat: 1,
        clearcoatRoughness: 0.04,
        iridescence: 0.8,
        iridescenceIOR: 1.35,
        iridescenceThicknessRange: [200, 600],
      }),
  },
  {
    id: 'paint-gloss',
    name: 'Laque brillante',
    category: 'Peintures',
    swatch: 'radial-gradient(circle at 35% 28%, #ffffff 0 6%, #4b5563 14%, #111827 55%, #000 95%)',
    build: () => phys({ color: '#14161a', metalness: 0, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.02 }),
  },
  {
    id: 'plastic-translucent',
    name: 'Plastique translucide',
    category: 'Plastiques',
    swatch:
      'radial-gradient(circle at 35% 28%, rgba(255,255,255,.95) 0 6%, rgba(254,240,200,.75) 25%, rgba(217,180,120,.7) 70%, rgba(120,90,50,.8) 95%), #52525b',
    build: () =>
      phys({
        color: '#f4ead8',
        metalness: 0,
        roughness: 0.45,
        transmission: 0.9,
        thickness: 1.5,
        ior: 1.46,
        attenuationColor: new THREE.Color('#e9c89a'),
        attenuationDistance: 0.4,
      }),
  },
  {
    id: 'polycarbonate',
    name: 'Polycarbonate transparent',
    category: 'Plastiques',
    swatch:
      'radial-gradient(circle at 35% 28%, rgba(255,255,255,.95) 0 6%, rgba(255,255,255,.1) 20%, rgba(200,225,255,.3) 65%, rgba(255,255,255,.55) 92%), #3f3f46',
    build: () => phys({ color: '#ffffff', metalness: 0, roughness: 0.06, transmission: 1, thickness: 0.4, ior: 1.58, specularIntensity: 1 }),
  },
  {
    id: 'glass-frosted',
    name: 'Verre dépoli',
    category: 'Verres',
    swatch:
      'radial-gradient(circle at 35% 28%, rgba(255,255,255,.85) 0 10%, rgba(240,245,250,.55) 35%, rgba(200,210,220,.5) 75%, rgba(255,255,255,.5) 95%), #52525b',
    build: () => phys({ color: '#ffffff', metalness: 0, roughness: 0.38, transmission: 1, thickness: 0.6, ior: 1.5 }),
  },
  {
    id: 'emissive',
    name: 'Lumineux (LED)',
    category: 'Spéciaux',
    swatch: 'radial-gradient(circle at 50% 50%, #ffffff 0 25%, #bae6fd 45%, #38bdf8 70%, rgba(56,189,248,.2) 95%), #0c4a6e',
    build: () => phys({ color: '#202020', metalness: 0, roughness: 0.4, emissive: new THREE.Color('#dff3ff'), emissiveIntensity: 4 }),
  },
  {
    id: 'carbon',
    name: 'Fibre de carbone',
    category: 'Spéciaux',
    tileMm: 24,
    swatch: 'repeating-conic-gradient(from 45deg, #3f3f46 0 25%, #18181b 0 50%) 0 0 / 8px 8px, radial-gradient(circle, #27272a, #09090b)',
    build: () => phys({ color: '#6b6e73', map: carbonTexture(), metalness: 0.2, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.03 }),
  },
  {
    id: 'fabric',
    name: 'Tissu',
    category: 'Spéciaux',
    swatch:
      'repeating-linear-gradient(45deg, rgba(255,255,255,.07) 0 2px, transparent 2px 4px), radial-gradient(circle at 35% 30%, #94a3b8, #475569 55%, #1e293b 95%)',
    build: () => phys({ color: '#56657a', metalness: 0, roughness: 0.85, sheen: 1, sheenRoughness: 0.5, sheenColor: new THREE.Color('#c7d2e0') }),
  },
]

/** presets whose textures / anisotropy need UVs on the geometry */
export const PRESET_NEEDS_UV: PresetId[] = ['wood', 'brushed', 'galvanized', 'fiberglass', 'stainless']

/* ---------- RAL Classic (common shades), approximate sRGB ---------- */
export const RAL: Record<string, { name: string; hex: string }> = {
  '1013': { name: 'Blanc perlé', hex: '#e3d9c6' },
  '1015': { name: 'Ivoire clair', hex: '#e6d2b5' },
  '1021': { name: 'Jaune colza', hex: '#eec900' },
  '2004': { name: 'Orangé pur', hex: '#e75b12' },
  '3000': { name: 'Rouge feu', hex: '#a72920' },
  '3004': { name: 'Rouge pourpre', hex: '#6b1c23' },
  '3020': { name: 'Rouge signalisation', hex: '#bb1e10' },
  '5002': { name: 'Bleu outremer', hex: '#2b2c7c' },
  '5010': { name: 'Bleu gentiane', hex: '#004f7c' },
  '5015': { name: 'Bleu ciel', hex: '#007cb0' },
  '6005': { name: 'Vert mousse', hex: '#0f4336' },
  '6009': { name: 'Vert sapin', hex: '#27352a' },
  '6018': { name: 'Vert jaune', hex: '#4f9b39' },
  '6021': { name: 'Vert pâle', hex: '#86a47c' },
  '7001': { name: 'Gris argent', hex: '#8c969d' },
  '7012': { name: 'Gris basalte', hex: '#4e5754' },
  '7015': { name: 'Gris ardoise', hex: '#51565c' },
  '7016': { name: 'Gris anthracite', hex: '#383e42' },
  '7021': { name: 'Gris noir', hex: '#2f3234' },
  '7022': { name: "Gris terre d'ombre", hex: '#4b4d46' },
  '7024': { name: 'Gris graphite', hex: '#474a50' },
  '7030': { name: 'Gris pierre', hex: '#939388' },
  '7035': { name: 'Gris clair', hex: '#c5c7c4' },
  '7037': { name: 'Gris poussière', hex: '#7a7b7a' },
  '7039': { name: 'Gris quartz', hex: '#6c6960' },
  '7040': { name: 'Gris fenêtre', hex: '#9da3a6' },
  '7044': { name: 'Gris soie', hex: '#b7b3a8' },
  '8003': { name: 'Brun argile', hex: '#7e4b26' },
  '8011': { name: 'Brun noisette', hex: '#5a3826' },
  '8014': { name: 'Brun sépia', hex: '#4a3526' },
  '8016': { name: 'Brun acajou', hex: '#4c2b20' },
  '8017': { name: 'Brun chocolat', hex: '#45302b' },
  '8019': { name: 'Brun gris', hex: '#3d3635' },
  '8022': { name: 'Brun noir', hex: '#1a1718' },
  '9001': { name: 'Blanc crème', hex: '#e9e0d2' },
  '9002': { name: 'Blanc gris', hex: '#d7d5cb' },
  '9005': { name: 'Noir foncé', hex: '#0a0a0a' },
  '9006': { name: 'Aluminium blanc', hex: '#a5a8a6' },
  '9007': { name: 'Aluminium gris', hex: '#8f8f8c' },
  '9010': { name: 'Blanc pur', hex: '#f1ece1' },
  '9016': { name: 'Blanc signalisation', hex: '#f1f0ea' },
}

export const PRESET_BY_ID = Object.fromEntries(PRESETS.map((p) => [p.id, p])) as Record<PresetId, Preset>

/** Builds a fresh material instance for a preset. Each part owns its own material. */
export function createPresetMaterial(id: PresetId): THREE.MeshPhysicalMaterial {
  const preset = PRESET_BY_ID[id]
  const mat = preset.build()
  mat.name = preset.name
  mat.userData.presetId = id
  return mat
}

/** Brushed metal (anisotropy) and wood (map) need UVs; generate box-projected ones if missing. */
export function ensureUVs(geo: THREE.BufferGeometry) {
  if (geo.attributes.uv) return
  const pos = geo.attributes.position
  if (!pos) return
  if (!geo.attributes.normal) geo.computeVertexNormals()
  const nrm = geo.attributes.normal
  geo.computeBoundingBox()
  const bb = geo.boundingBox!
  const size = new THREE.Vector3()
  bb.getSize(size)
  const s = Math.max(size.x, size.y, size.z) || 1
  const uv = new Float32Array(pos.count * 2)
  for (let i = 0; i < pos.count; i++) {
    const x = (pos.getX(i) - bb.min.x) / s
    const y = (pos.getY(i) - bb.min.y) / s
    const z = (pos.getZ(i) - bb.min.z) / s
    const ax = Math.abs(nrm.getX(i))
    const ay = Math.abs(nrm.getY(i))
    const az = Math.abs(nrm.getZ(i))
    if (ax >= ay && ax >= az) {
      uv[i * 2] = z
      uv[i * 2 + 1] = y
    } else if (ay >= az) {
      uv[i * 2] = x
      uv[i * 2 + 1] = z
    } else {
      uv[i * 2] = x
      uv[i * 2 + 1] = y
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
}

/** Makes every material PBR-compatible so it reacts to the HDRI (OBJ gives Phong materials). */
export function toPBR(mat: THREE.Material): THREE.Material {
  if ((mat as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) return mat.clone()
  if ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
    // upgrade to physical so every advanced parameter (clearcoat, sheen, transmission…) is editable
    const out = new THREE.MeshPhysicalMaterial()
    THREE.MeshStandardMaterial.prototype.copy.call(out, mat as THREE.MeshStandardMaterial)
    out.defines = { STANDARD: '', PHYSICAL: '' }
    return out
  }
  const src = mat as THREE.MeshPhongMaterial
  const out = new THREE.MeshPhysicalMaterial({
    color: src.color ? src.color.clone() : new THREE.Color('#cccccc'),
    map: src.map ?? null,
    normalMap: src.normalMap ?? null,
    transparent: src.transparent,
    opacity: src.opacity,
    side: src.side,
    roughness: 0.5,
    metalness: 0,
  })
  out.name = mat.name
  return out
}

export function firstMaterial(mesh: THREE.Mesh): THREE.Material {
  return Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
}
