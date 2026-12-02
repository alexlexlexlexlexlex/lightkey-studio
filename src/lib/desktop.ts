/**
 * Desktop app (Tauri shell): the same web app, with native dialogs and files opened from the system.
 * Every Tauri module is loaded on demand, only inside the desktop app.
 */

export const isDesktop = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

const FILTERS: Record<string, string> = {
  png: 'PNG',
  jpg: 'JPEG',
  zip: 'ZIP',
  mp4: 'MP4',
  webm: 'WebM',
  pdf: 'PDF',
  html: 'HTML',
  glb: 'glTF',
  lightkey: 'Lightkey Studio',
  lkmat: 'Lightkey Studio',
  psd: 'Photoshop',
}

/** Saves a file through the system's "Save as" dialog. Returns false when cancelled. */
export async function saveWithDialog(blob: Blob, filename: string): Promise<boolean> {
  const [{ save }, { writeFile }] = await Promise.all([import('@tauri-apps/plugin-dialog'), import('@tauri-apps/plugin-fs')])
  const ext = filename.split('.').pop()?.toLowerCase() ?? ''
  const path = await save({ defaultPath: filename, filters: FILTERS[ext] ? [{ name: FILTERS[ext], extensions: [ext] }] : undefined })
  if (!path) return false
  await writeFile(path, new Uint8Array(await blob.arrayBuffer()))
  return true
}

/** Links to other sites open in the system's browser, not inside the app window. */
export function openLinksInBrowser() {
  document.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null
    if (!a || a.download || !/^https?:/i.test(a.href) || new URL(a.href).origin === location.origin) return
    e.preventDefault()
    void import('@tauri-apps/plugin-opener').then((m) => m.openUrl(a.href))
  })
}

/** Files opened through the system (double-click, "Open with", second launch) → `open(files)`. */
export async function watchOpenedFiles(open: (files: File[]) => void) {
  const [{ invoke }, { listen }] = await Promise.all([import('@tauri-apps/api/core'), import('@tauri-apps/api/event')])
  const take = async () => {
    const paths = await invoke<string[]>('take_opened_files')
    if (!paths.length) return
    const files: File[] = []
    for (const p of paths) {
      try {
        const bytes = await invoke<ArrayBuffer>('read_opened_file', { path: p })
        files.push(new File([bytes], p.split(/[\\/]/).pop() ?? 'file'))
      } catch (err) {
        console.warn('Fichier illisible', p, err)
      }
    }
    if (files.length) open(files)
  }
  await take()
  await listen('files-opened', () => void take())
}
