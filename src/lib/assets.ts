import * as THREE from 'three'
import { useStore } from '../store'

/**
 * Images used by the document (texture maps, labels / logos). They live outside the store so undo
 * snapshots and settings only carry their id; projects and the auto-save store the bytes.
 */

export interface ImageAsset {
  id: string
  name: string
  type: string
  blob: Blob
  /** decoded image, drawn into a canvas (SVG rasterised, size capped) */
  canvas?: HTMLCanvasElement
  aspect: number
  ready: Promise<void>
}

const assets = new Map<string, ImageAsset>()
/** textures waiting for their image to decode */
const pending = new Map<string, THREE.Texture[]>()
const MAX = 4096
const SVG_SIZE = 2048

export const getAsset = (id: string) => assets.get(id)
export const listAssets = () => [...assets.values()]

const bump = () => useStore.getState().set({ assetVersion: useStore.getState().assetVersion + 1 })

async function decode(a: ImageAsset) {
  const url = URL.createObjectURL(a.blob)
  try {
    const img = new Image()
    img.decoding = 'async'
    img.src = url
    await img.decode()
    const isSvg = a.type.includes('svg') || /\.svg$/i.test(a.name)
    let w = img.naturalWidth || SVG_SIZE
    let h = img.naturalHeight || SVG_SIZE
    // vectors are rasterised large so logos stay sharp in 4K+ renders
    const target = isSvg ? SVG_SIZE : Math.min(MAX, Math.max(w, h))
    const k = target / Math.max(w, h)
    w = Math.max(1, Math.round(w * k))
    h = Math.max(1, Math.round(h * k))
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    c.getContext('2d')!.drawImage(img, 0, 0, w, h)
    a.canvas = c
    a.aspect = w / h
    for (const tex of pending.get(a.id) ?? []) {
      tex.image = c
      tex.needsUpdate = true
    }
    pending.delete(a.id)
    bump()
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Registers image bytes under a known id (project / auto-save restore). */
export function registerAsset(id: string, name: string, type: string, blob: Blob): ImageAsset {
  const existing = assets.get(id)
  if (existing) return existing
  const a: ImageAsset = { id, name, type, blob, aspect: 1, ready: Promise.resolve() }
  a.ready = decode(a).catch((err) => console.warn('image illisible', name, err))
  assets.set(id, a)
  onChange?.()
  return a
}

/** Adds a user image. Identical files (same name and size) are reused. */
export async function addImageFile(file: File): Promise<ImageAsset> {
  for (const a of assets.values()) if (a.name === file.name && a.blob.size === file.size) return a
  const a = registerAsset(crypto.randomUUID().slice(0, 8), file.name, file.type, file)
  await a.ready
  if (!a.canvas) {
    assets.delete(a.id)
    throw new Error(file.name)
  }
  return a
}

/** A texture for an asset (its own transform, shared image). */
export function assetTexture(id: string, color: boolean): THREE.Texture | null {
  const a = assets.get(id)
  if (!a) return null
  const tex = new THREE.Texture(a.canvas)
  tex.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.anisotropy = 8
  tex.userData.asset = id
  if (a.canvas) tex.needsUpdate = true
  else pending.set(id, [...(pending.get(id) ?? []), tex])
  return tex
}

const thumbs = new WeakMap<ImageAsset, string>()
/** Small PNG preview (data URL), cached. */
export function assetThumb(a: ImageAsset): string | undefined {
  if (!a.canvas) return undefined
  let url = thumbs.get(a)
  if (!url) {
    const c = document.createElement('canvas')
    const k = 96 / Math.max(a.canvas.width, a.canvas.height)
    c.width = Math.max(1, Math.round(a.canvas.width * k))
    c.height = Math.max(1, Math.round(a.canvas.height * k))
    c.getContext('2d')!.drawImage(a.canvas, 0, 0, c.width, c.height)
    url = c.toDataURL('image/png')
    thumbs.set(a, url)
  }
  return url
}

/** Called when the set of assets changes (auto-save). */
let onChange: (() => void) | undefined
export const onAssetsChange = (fn: () => void) => (onChange = fn)

/** Asset ids referenced anywhere in a JSON-able value (materials, labels, library…). */
export function referencedAssets(value: unknown): Set<string> {
  const ids = new Set<string>()
  const text = JSON.stringify(value) ?? ''
  for (const id of assets.keys()) if (text.includes(`"${id}"`)) ids.add(id)
  return ids
}

export const extFor = (a: ImageAsset) => (a.name.match(/\.[a-z0-9]+$/i)?.[0] ?? '.png').toLowerCase()

/** data: URL of an asset (material library export). */
export async function assetDataUrl(a: ImageAsset): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(r.result as string)
    r.onerror = () => rej(r.error)
    r.readAsDataURL(a.blob)
  })
}
