import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// GitHub Pages serves the app from /<repo>/ — set BASE_PATH there (see .github/workflows/pages.yml)
const base = process.env.BASE_PATH ?? '/'

/**
 * Installable app (PWA): injects the manifest / icon tags and, once the build is written, emits
 * sw.js with the list of files to precache, read from the output folder itself (so it can never
 * list a file that does not exist). Landing-page images and large on-demand files (AI denoiser
 * weights, outdoor HDRI) are left out: they are cached the first time they are used.
 */
/** Content-Security-Policy of the published pages (WebAssembly: mesh decoders; blob: workers and files). */
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' data: blob:",
  // ipc: the desktop app's bridge to its shell (Tauri)
  "connect-src 'self' data: blob: ipc: http://ipc.localhost",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ')

function pwa(): Plugin {
  let outDir = 'dist'
  const list = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f)
      return statSync(p).isDirectory() ? list(p) : [relative(outDir, p).replace(/\\/g, '/')]
    })
  const skip = (f: string) =>
    f === 'sw.js' ||
    f.endsWith('.map') ||
    f.endsWith('.txt') ||
    f.endsWith('.xml') ||
    f.startsWith('media/') ||
    f.startsWith('oidn/') ||
    f.startsWith('hdri/') ||
    f.startsWith('fonts/') || // PDF font: cached the first time a board needs it
    /(^|\/)draco_/.test(f) || // compressed-mesh decoder: cached when a Draco file is opened
    f.endsWith('/index.html') ||
    f === 'index.html'
  return {
    name: 'lightkey-pwa',
    configResolved(c) {
      outDir = resolve(c.root, c.build.outDir)
    },
    transformIndexHtml: {
      order: 'post',
      handler: (_html, ctx) => [
        // production pages only (the dev server injects inline scripts): nothing may be loaded from
        // another site, no plugins, no inline / injected scripts
        ...(ctx.server ? [] : [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' as const }]),
        { tag: 'link', attrs: { rel: 'manifest', href: `${base}manifest.webmanifest` }, injectTo: 'head' },
        { tag: 'link', attrs: { rel: 'icon', type: 'image/png', href: `${base}icons/favicon-32.png` }, injectTo: 'head' },
        { tag: 'link', attrs: { rel: 'apple-touch-icon', href: `${base}icons/apple-touch-icon.png` }, injectTo: 'head' },
        { tag: 'meta', attrs: { name: 'theme-color', content: '#18181b' }, injectTo: 'head' },
      ],
    },
    closeBundle() {
      if (!existsSync(outDir)) return
      // pages are cached by their URL ("./app/"), the other files by their path
      const files = ['./', './app/', './fr/', ...list(outDir).filter((f) => !skip(f))]
      const sw = readFileSync('pwa/sw-template.js', 'utf8')
        .replace('__VERSION__', Date.now().toString(36))
        .replace('__PRECACHE__', JSON.stringify(files))
      writeFileSync(join(outDir, 'sw.js'), sw)
    },
  }
}

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }

export default defineConfig({
  base,
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [react(), tailwindcss(), pwa()],
  build: {
    // landing pages (static, indexable) + the app itself under /app/
    rolldownOptions: {
      input: {
        home: resolve(import.meta.dirname, 'index.html'),
        fr: resolve(import.meta.dirname, 'fr/index.html'),
        app: resolve(import.meta.dirname, 'app/index.html'),
      },
    },
  },
})
