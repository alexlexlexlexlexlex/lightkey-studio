import type UNet from 'oidn-web/lib/UNet'

/**
 * AI denoiser: Intel Open Image Denoise (the network used by production renderers) running on
 * WebGPU through oidn-web. A path-traced image with ~64–128 samples comes out as clean as one with
 * thousands, which is what makes final renders fast. Falls back to the edge-preserving filter when
 * WebGPU is not available.
 */

let unet: Promise<UNet | null> | null = null

export function aiDenoiserSupported() {
  return typeof navigator !== 'undefined' && 'gpu' in navigator
}

/** Loads the network once (≈2 MB of weights, cached offline by the app). */
export function loadDenoiser(): Promise<UNet | null> {
  if (!aiDenoiserSupported()) return Promise.resolve(null)
  unet ??= (async () => {
    try {
      const { initUNetFromURL } = await import('oidn-web')
      return await initUNetFromURL(`${import.meta.env.BASE_URL}oidn/rt_hdr.tza`, undefined, { hdr: true })
    } catch (err) {
      console.warn('AI denoiser unavailable', err)
      return null
    }
  })()
  return unet
}

/** Denoises a linear HDR RGBA image (alpha is kept as is). */
export async function denoiseHDR(rgba: Float32Array, width: number, height: number, onProgress?: (k: number) => void): Promise<Float32Array | null> {
  const net = await loadDenoiser()
  if (!net) return null
  const out = await new Promise<Float32Array>((resolve, reject) => {
    net.tileExecute({
      color: { data: rgba, width, height },
      done: (o) => resolve(o.data),
      error: reject,
      progress: (_o, _t, _tile, i, n) => onProgress?.((i + 1) / n),
    })
  })
  // keep the original coverage (the network denoises colour only)
  for (let i = 3; i < out.length; i += 4) out[i] = rgba[i]
  return out
}
