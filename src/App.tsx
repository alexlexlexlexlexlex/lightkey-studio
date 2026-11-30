import { useEffect, useRef, useState } from 'react'
import Viewport from './components/Viewport'
import Library from './components/Library'
import Inspector from './components/Inspector'
import { useStore, viewportApi } from './store'
import { importFiles, loadDemo } from './lib/actions'
import { captureImage } from './lib/render'
import { initAutosave, restoreAutosave, saveProjectFile } from './lib/project'

let booted = false
let bootDone: Promise<void> = Promise.resolve()

/* Installable app: Chrome / Edge fire `beforeinstallprompt` when the app can be installed */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}
let installEvent: InstallPromptEvent | null = null
const installListeners = new Set<() => void>()
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  installEvent = e as InstallPromptEvent
  installListeners.forEach((f) => f())
})
addEventListener('appinstalled', () => {
  installEvent = null
  installListeners.forEach((f) => f())
})

/* Files opened from the OS with the installed app (double-click on .lightkey / .step…) */
interface LaunchParams {
  files: { getFile: () => Promise<File> }[]
}
const launchQueue = (window as unknown as { launchQueue?: { setConsumer: (cb: (p: LaunchParams) => void) => void } }).launchQueue
launchQueue?.setConsumer(async (params) => {
  if (!params.files?.length) return
  const files = await Promise.all(params.files.map((h) => h.getFile()))
  await bootDone // don't let the auto-save restore overwrite the opened file
  importFiles(files)
})

export default function App() {
  useEffect(() => {
    if (!booted) {
      booted = true
      // ?demo : session isolée (démo, sans lire ni écrire la sauvegarde automatique)
      if (new URLSearchParams(location.search).has('demo')) {
        loadDemo()
        return
      }
      initAutosave()
      bootDone = restoreAutosave().then((ok) => {
        if (ok) useStore.getState().notify('info', 'Session précédente restaurée.')
        else loadDemo()
      })
    }
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') return
      if (e.key === 'Escape') {
        const st = useStore.getState()
        if (st.interaction !== 'select') st.set({ interaction: 'select', pendingMeasure: null, flowEditId: null })
        else st.set({ selectedId: null })
      }
      if (e.key === 'f' || e.key === 'F') viewportApi.frame?.()
    }
    // Avoid the browser opening files dropped outside the viewport
    const block = (e: DragEvent) => e.preventDefault()
    window.addEventListener('keydown', onKey)
    window.addEventListener('dragover', block)
    window.addEventListener('drop', block)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('dragover', block)
      window.removeEventListener('drop', block)
    }
  }, [])

  return (
    <div className="flex h-full flex-col bg-zinc-950 text-zinc-100 select-none">
      <TopBar />
      <div className="flex min-h-0 flex-1">
        <Library />
        <Viewport />
        <Inspector />
      </div>
      <StatusBar />
      <Toast />
    </div>
  )
}

function TopBar() {
  const input = useRef<HTMLInputElement>(null)
  const modelName = useStore((s) => s.modelName)
  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-zinc-800 bg-zinc-900 px-3">
      <div className="flex items-center gap-2 pr-2">
        <div className="h-6 w-6 rounded-full bg-[radial-gradient(circle_at_35%_30%,#fff,#7dd3fc_35%,#0369a1_80%)] shadow-[0_0_12px_rgba(56,189,248,.45)]" />
        <span className="text-sm font-semibold tracking-tight">Lightkey Studio</span>
      </div>
      <div className="h-5 w-px bg-zinc-800" />
      <span className="min-w-0 truncate text-xs text-zinc-400">{modelName}</span>
      <div className="ml-auto flex items-center gap-2">
        <InstallButton />
        <button
          onClick={() => input.current?.click()}
          title="Modèle .step/.iges (Fusion 360, SolidWorks), .glb/.gltf/.obj, HDRI ou projet .lightkey"
          className="rounded-md border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 transition hover:border-zinc-500 hover:bg-zinc-800"
        >
          Ouvrir / importer…
        </button>
        <button
          onClick={saveProjectFile}
          title="Enregistre un fichier .lightkey : modèle, matériaux, éclaté, coupe, vues et réglages"
          className="rounded-md border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 transition hover:border-zinc-500 hover:bg-zinc-800"
        >
          Enregistrer
        </button>
        <div className="h-5 w-px bg-zinc-800" />
        <button
          onClick={loadDemo}
          className="rounded-md px-3 py-1.5 text-xs text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-200"
        >
          Démo
        </button>
        <button
          onClick={() => viewportApi.frame?.()}
          className="rounded-md px-3 py-1.5 text-xs text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-200"
        >
          Recadrer
        </button>
        <button
          onClick={captureImage}
          className="flex items-center gap-1.5 rounded-md bg-accent-strong px-3 py-1.5 text-xs font-medium text-white shadow transition hover:bg-sky-400"
        >
          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
            <circle cx="12" cy="13" r="3.5" />
          </svg>
          Capture PNG
        </button>
      </div>
      <input
        ref={input}
        type="file"
        multiple
        accept=".step,.stp,.iges,.igs,.glb,.gltf,.obj,.mtl,.bin,.png,.jpg,.jpeg,.webp,.ktx2,.hdr,.exr,.lightkey,.lumiere"
        hidden
        onChange={(e) => {
          if (e.target.files?.length) importFiles(Array.from(e.target.files))
          e.target.value = ''
        }}
      />
    </header>
  )
}

function StatusBar() {
  const parts = useStore((s) => s.parts.length)
  const tris = useStore((s) => s.triangles)
  const selected = useStore((s) => s.parts.find((p) => p.id === s.selectedId)?.name)
  return (
    <footer className="flex h-7 shrink-0 items-center gap-4 border-t border-zinc-800 bg-zinc-900 px-3 text-[11px] text-zinc-500">
      <span>{parts} pièce(s)</span>
      <span>{tris.toLocaleString('fr-FR')} triangles</span>
      {selected && (
        <span>
          Sélection : <span className="text-sky-300">{selected}</span>
        </span>
      )}
      <span className="ml-auto">Sauvegarde automatique · Glissez un .step / .glb / .obj, une HDRI ou un .lightkey dans la vue</span>
    </footer>
  )
}

function Toast() {
  const toast = useStore((s) => s.toast)
  if (!toast) return null
  return (
    <div className="pointer-events-none fixed bottom-10 left-1/2 z-50 -translate-x-1/2">
      <div
        className={`rounded-lg px-4 py-2 text-sm shadow-2xl ring-1 backdrop-blur ${
          toast.kind === 'error' ? 'bg-red-950/90 text-red-100 ring-red-500/40' : 'bg-zinc-800/95 text-zinc-100 ring-white/10'
        }`}
      >
        {toast.text}
      </div>
    </div>
  )
}

function InstallButton() {
  const [, force] = useState(0)
  useEffect(() => {
    const f = () => force((n) => n + 1)
    installListeners.add(f)
    return () => void installListeners.delete(f)
  }, [])
  if (!installEvent) return null
  return (
    <button
      onClick={async () => {
        const e = installEvent
        if (!e) return
        await e.prompt()
        const { outcome } = await e.userChoice
        if (outcome === 'accepted') installEvent = null
        force((n) => n + 1)
      }}
      title="Installer Lightkey Studio comme une application (icône, fenêtre dédiée, hors ligne)"
      className="rounded-md border border-sky-700/60 bg-sky-950/40 px-3 py-1.5 text-xs text-sky-200 transition hover:bg-sky-900/50"
    >
      Installer l'application
    </button>
  )
}
