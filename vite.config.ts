import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// GitHub Pages serves the app from /<repo>/ — set BASE_PATH there (see .github/workflows/pages.yml)
const base = process.env.BASE_PATH ?? '/'

/**
 * Installable app (PWA): injects the manifest / icon tags and, at build time, emits sw.js with the
 * list of files to precache (hashed bundles + public files such as the OpenCascade wasm).
 */
function pwa(): Plugin {
  const publicFiles = (dir = 'public'): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f)
      return statSync(p).isDirectory() ? publicFiles(p) : [relative('public', p).replace(/\\/g, '/')]
    })
  return {
    name: 'lightkey-pwa',
    transformIndexHtml: {
      order: 'post',
      handler: () => [
        { tag: 'link', attrs: { rel: 'manifest', href: `${base}manifest.webmanifest` }, injectTo: 'head' },
        { tag: 'link', attrs: { rel: 'icon', type: 'image/png', href: `${base}icons/favicon-32.png` }, injectTo: 'head' },
        { tag: 'link', attrs: { rel: 'apple-touch-icon', href: `${base}icons/apple-touch-icon.png` }, injectTo: 'head' },
        { tag: 'meta', attrs: { name: 'theme-color', content: '#18181b' }, injectTo: 'head' },
      ],
    },
    generateBundle(_, bundle) {
      const files = ['./', './app/', './fr/', ...Object.keys(bundle), ...publicFiles().filter((f) => !f.endsWith('.txt'))]
      const unique = [...new Set(files)].filter((f) => f !== 'sw.js' && !f.endsWith('.map'))
      const sw = readFileSync('pwa/sw-template.js', 'utf8')
        .replace('__VERSION__', Date.now().toString(36))
        .replace('__PRECACHE__', JSON.stringify(unique))
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: sw })
    },
  }
}

export default defineConfig({
  base,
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
