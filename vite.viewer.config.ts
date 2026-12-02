import { defineConfig } from 'vite'

/**
 * Runtime of the exported stand-alone viewer (src/viewer/runtime.ts): one self-contained script
 * (three.js included) written to public/viewer/runtime.js, which the export inlines into the .html.
 */
export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'public/viewer',
    emptyOutDir: true,
    copyPublicDir: false,
    lib: { entry: 'src/viewer/runtime.ts', formats: ['iife'], name: 'LightkeyViewer', fileName: () => 'runtime.js' },
  },
})
