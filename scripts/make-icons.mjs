// Generates the PWA icons (PNG) without any dependency: a shaded sphere on a dark tile.
// Usage: node scripts/make-icons.mjs
import { deflateSync, crc32 } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t)
const clamp = (v) => Math.min(1, Math.max(0, v))

function shade(u, v, { maskable }) {
  // background: rounded tile (full-bleed when maskable)
  const r = maskable ? 0 : 0.22
  const qx = Math.max(Math.abs(u - 0.5) - (0.5 - r), 0)
  const qy = Math.max(Math.abs(v - 0.5) - (0.5 - r), 0)
  const inTile = maskable || Math.hypot(qx, qy) <= r
  if (!inTile) return [0, 0, 0, 0]
  let col = mix(hex('#1f2330'), hex('#0b0d12'), v)
  // soft glow
  const R = maskable ? 0.27 : 0.32
  const d = Math.hypot(u - 0.5, v - 0.5)
  col = mix(col, hex('#0ea5e9'), clamp(0.35 * (1 - (d - R) / 0.18)) * (d > R ? 1 : 0))
  if (d <= R) {
    const x = (u - 0.5) / R
    const y = (v - 0.5) / R
    const z = Math.sqrt(Math.max(0, 1 - x * x - y * y))
    const L = [-0.45, -0.55, 0.7]
    const ll = Math.hypot(...L)
    const ndl = clamp((x * L[0] + y * L[1] + z * L[2]) / ll)
    const base = mix(hex('#082f49'), hex('#38bdf8'), ndl)
    // specular highlight
    const hx = x + 0.38
    const hy = y + 0.42
    const spec = Math.exp(-(hx * hx + hy * hy) * 9)
    // rim light
    const rim = Math.pow(1 - z, 3) * 0.35
    col = mix(mix(base, [1, 1, 1], spec * 0.95), hex('#7dd3fc'), rim)
  }
  return [...col, 1]
}

function png(size, opts) {
  const ss = 4 // supersampling
  const raw = Buffer.alloc((size * 4 + 1) * size)
  for (let py = 0; py < size; py++) {
    raw[py * (size * 4 + 1)] = 0
    for (let px = 0; px < size; px++) {
      const acc = [0, 0, 0, 0]
      for (let sy = 0; sy < ss; sy++)
        for (let sx = 0; sx < ss; sx++) {
          const c = shade((px + (sx + 0.5) / ss) / size, (py + (sy + 0.5) / ss) / size, opts)
          acc[0] += c[0] * c[3]
          acc[1] += c[1] * c[3]
          acc[2] += c[2] * c[3]
          acc[3] += c[3]
        }
      const a = acc[3] / (ss * ss)
      const o = py * (size * 4 + 1) + 1 + px * 4
      for (let k = 0; k < 3; k++) raw[o + k] = Math.round(255 * (acc[3] ? acc[k] / acc[3] : 0))
      raw[o + 3] = Math.round(255 * a)
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const td = Buffer.concat([Buffer.from(type), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(td) >>> 0)
    return Buffer.concat([len, td, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

mkdirSync('public/icons', { recursive: true })
for (const [name, size, maskable] of [
  ['icon-192.png', 192, false],
  ['icon-512.png', 512, false],
  ['maskable-512.png', 512, true],
  ['apple-touch-icon.png', 180, true],
  ['favicon-32.png', 32, false],
]) {
  writeFileSync(`public/icons/${name}`, png(size, { maskable }))
  console.log('wrote', name)
}
