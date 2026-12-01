import { useEffect, useRef, useState, type ReactNode } from 'react'
import Viewport from './components/Viewport'
import Library from './components/Library'
import Inspector from './components/Inspector'
import Timeline from './components/Timeline'
import { useStore, viewportApi } from './store'
import { importFiles, loadDemo } from './lib/actions'
import { captureImage } from './lib/render'
import { initAutosave, restoreAutosave, saveProjectFile } from './lib/project'
import { initHistory, redo, undo } from './lib/history'
import { handleShortcut, SHORTCUTS } from './lib/shortcuts'
import { nodeLabel, selectedNodes } from './lib/selection'
import type { GizmoMode } from './store'
import { fmtNumber, t } from './i18n'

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
      initHistory()
      // ?demo : session isolée (démo, sans lire ni écrire la sauvegarde automatique)
      if (new URLSearchParams(location.search).has('demo')) loadDemo()
      else {
        initAutosave()
        bootDone = restoreAutosave().then((ok) => {
          if (ok) useStore.getState().notify('info', t('Session précédente restaurée.'))
          else loadDemo()
        })
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (handleShortcut(e)) e.preventDefault()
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

  const ui = useStore((s) => s.ui)
  useEffect(() => {
    document.documentElement.dataset.theme = ui.theme
  }, [ui.theme])

  const timelineOpen = useStore((s) => s.timelineOpen)
  return (
    <div className="flex h-full flex-col bg-zinc-950 text-zinc-100 select-none">
      <TopBar key={'top' + ui.lang} />
      <div className="flex min-h-0 flex-1">
        {ui.leftOpen && (
          <>
            <div className="flex shrink-0" style={{ width: ui.leftWidth }}>
              <Library key={'lib' + ui.lang} />
            </div>
            <Splitter side="left" />
          </>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <Viewport />
          {timelineOpen && <Timeline key={'tl' + ui.lang} />}
        </div>
        {ui.rightOpen && (
          <>
            <Splitter side="right" />
            <div className="flex shrink-0" style={{ width: ui.rightWidth }}>
              <Inspector key={'insp' + ui.lang} />
            </div>
          </>
        )}
      </div>
      <StatusBar key={'status' + ui.lang} />
      <Toast />
      <ShortcutsHelp key={'help' + ui.lang} />
    </div>
  )
}

/** Drag handle between a side panel and the viewport (double-click resets the width). */
function Splitter({ side }: { side: 'left' | 'right' }) {
  const setUi = useStore((s) => s.setUi)
  const onDown = (e: React.PointerEvent) => {
    const start = e.clientX
    const startW = side === 'left' ? useStore.getState().ui.leftWidth : useStore.getState().ui.rightWidth
    const move = (ev: PointerEvent) => {
      const d = ev.clientX - start
      const w = Math.min(560, Math.max(220, side === 'left' ? startW + d : startW - d))
      setUi(side === 'left' ? { leftWidth: w } : { rightWidth: w })
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      document.body.style.cursor = ''
    }
    document.body.style.cursor = 'col-resize'
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  return (
    <div
      onPointerDown={onDown}
      onDoubleClick={() => setUi(side === 'left' ? { leftWidth: 288 } : { rightWidth: 352 })}
      title={t("Glisser pour redimensionner · double-clic : largeur par défaut")}
      className="w-1 shrink-0 cursor-col-resize bg-zinc-800 transition hover:bg-sky-500/60"
    />
  )
}

function IconButton({ title, onClick, active, disabled, children }: { title: string; onClick: () => void; active?: boolean; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      title={title}
      onClick={onClick}
      disabled={disabled}
      className={`flex h-7 min-w-7 items-center justify-center rounded-md px-1.5 text-xs transition disabled:opacity-30 ${
        active ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/50' : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
      }`}
    >
      {children}
    </button>
  )
}

const Svg = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
)

function ToolBar() {
  const gizmo = useStore((s) => s.gizmo)
  const space = useStore((s) => s.gizmoSpace)
  const snap = useStore((s) => s.snap)
  const history = useStore((s) => s.history)
  const ui = useStore((s) => s.ui)
  const set = useStore((s) => s.set)
  const setUi = useStore((s) => s.setUi)
  const tool = (m: GizmoMode, title: string, d: string) => (
    <IconButton title={title} active={gizmo === m} onClick={() => set({ gizmo: m })}>
      <Svg d={d} />
    </IconButton>
  )
  return (
    <div className="flex items-center gap-0.5">
      <IconButton title={t("Bibliothèque (T)")} active={ui.leftOpen} onClick={() => setUi({ leftOpen: !ui.leftOpen })}>
        <Svg d="M4 5h16v14H4zM9 5v14" />
      </IconButton>
      <IconButton title={t("Annuler (Ctrl+Z)")} disabled={!history.canUndo} onClick={undo}>
        <Svg d="M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3" />
      </IconButton>
      <IconButton title={t("Rétablir (Ctrl+Y)")} disabled={!history.canRedo} onClick={redo}>
        <Svg d="m15 14 5-5-5-5M20 9H9a5 5 0 0 0 0 10h3" />
      </IconButton>
      <div className="mx-1 h-5 w-px bg-zinc-800" />
      {tool('none', t('Sélection (Q)'), 'M5 3l14 8-6 2-2 6z')}
      {tool('translate', t('Déplacer (W)'), 'M12 3v18M3 12h18M12 3l-3 3m3-3 3 3M12 21l-3-3m3 3 3-3M3 12l3-3m-3 3 3 3M21 12l-3-3m3 3-3 3')}
      {tool('rotate', t('Tourner (E)'), 'M20 12a8 8 0 1 1-3-6.2M20 4v5h-5')}
      <IconButton title={t(space === 'world' ? 'Repère global (L)' : 'Repère local (L)')} onClick={() => set({ gizmoSpace: space === 'world' ? 'local' : 'world' })}>
        <span className="font-mono text-[10px]">{space === 'world' ? 'GLB' : 'LOC'}</span>
      </IconButton>
      <IconButton title={t("Magnétisme (S)")} active={snap} onClick={() => set({ snap: !snap })}>
        <Svg d="M6 3v8a6 6 0 0 0 12 0V3M6 7h4M14 7h4" />
      </IconButton>
    </div>
  )
}

function TopBar() {
  const timelineOn = useStore((s) => s.timelineOpen)
  const input = useRef<HTMLInputElement>(null)
  const modelName = useStore((s) => s.modelName)
  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-zinc-800 bg-zinc-900 px-3">
      <div className="flex items-center gap-2 pr-2">
        <div className="h-6 w-6 rounded-full bg-[radial-gradient(circle_at_35%_30%,#fff,#7dd3fc_35%,#0369a1_80%)] shadow-[0_0_12px_rgba(56,189,248,.45)]" />
        <span className="text-sm font-semibold tracking-tight">Lightkey Studio</span>
      </div>
      <div className="h-5 w-px bg-zinc-800" />
      <ToolBar />
      <div className="h-5 w-px bg-zinc-800" />
      <span className="min-w-0 truncate text-xs text-zinc-400">{modelName}</span>
      <div className="ml-auto flex items-center gap-2">
        <InstallButton />
        <button
          onClick={() => input.current?.click()}
          title={t("Modèle .step/.iges (Fusion 360, SolidWorks), .glb/.gltf/.obj, HDRI ou projet .lightkey")}
          className="rounded-md border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 transition hover:border-zinc-500 hover:bg-zinc-800"
        >
          {t("Ouvrir / importer…")}
        </button>
        <button
          onClick={saveProjectFile}
          title={t("Enregistre un fichier .lightkey : modèle, matériaux, éclaté, coupe, vues et réglages")}
          className="rounded-md border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 transition hover:border-zinc-500 hover:bg-zinc-800"
        >
          {t("Enregistrer")}
        </button>
        <div className="h-5 w-px bg-zinc-800" />
        <button
          onClick={loadDemo}
          className="rounded-md px-3 py-1.5 text-xs text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-200"
        >
          {t("Démo")}
        </button>
        <button
          onClick={() => viewportApi.frame?.()}
          className="rounded-md px-3 py-1.5 text-xs text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-200"
        >
          {t("Recadrer")}
        </button>
        <button
          onClick={() => useStore.getState().set({ timelineOpen: !useStore.getState().timelineOpen })}
          className={`rounded-md px-3 py-1.5 text-xs transition hover:bg-zinc-800 hover:text-zinc-200 ${timelineOn ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400'}`}
          title={t('Timeline d’animation')}
        >
          {t("Animation")}
        </button>
        <button
          onClick={captureImage}
          className="flex items-center gap-1.5 rounded-md bg-accent-strong px-3 py-1.5 text-xs font-medium text-white shadow transition hover:bg-sky-400"
        >
          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
            <circle cx="12" cy="13" r="3.5" />
          </svg>
          {t("Capture PNG")}
        </button>
        <div className="h-5 w-px bg-zinc-800" />
        <ThemeAndHelp />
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
  useStore((s) => s.selection)
  useStore((s) => s.matVersion)
  const isolated = useStore((s) => s.isolated)
  const nodes = selectedNodes()
  const selected = nodes.length > 1 ? t('{n} éléments', { n: nodes.length }) : nodes[0] ? nodeLabel(nodes[0]) : null
  return (
    <footer className="flex h-7 shrink-0 items-center gap-4 border-t border-zinc-800 bg-zinc-900 px-3 text-[11px] text-zinc-500">
      <span>{t('{n} pièce(s)', { n: parts })}</span>
      <span>{fmtNumber(tris)} triangles</span>
      {selected && (
        <span>
          {t("Sélection :")}{' '}<span className="text-sky-300">{selected}</span>
        </span>
      )}
      {isolated && <span className="text-amber-300">{t("Isolement actif (Maj+H pour quitter)")}</span>}
      <span className="ml-auto">{t("Sauvegarde automatique ·")}{' '}<kbd className="text-zinc-300">?</kbd>{' '}{t("raccourcis clavier")}</span>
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
      title={t("Installer Lightkey Studio comme une application (icône, fenêtre dédiée, hors ligne)")}
      className="rounded-md border border-sky-700/60 bg-sky-950/40 px-3 py-1.5 text-xs text-sky-200 transition hover:bg-sky-900/50"
    >
      {t("Installer l'application")}
    </button>
  )
}

function ThemeAndHelp() {
  const ui = useStore((s) => s.ui)
  const setUi = useStore((s) => s.setUi)
  const set = useStore((s) => s.set)
  return (
    <div className="flex items-center gap-0.5">
      <IconButton title={t(ui.theme === 'dark' ? 'Thème clair' : 'Thème sombre')} onClick={() => setUi({ theme: ui.theme === 'dark' ? 'light' : 'dark' })}>
        {ui.theme === 'dark' ? (
          <Svg d="M12 4V2m0 20v-2m8-8h2M2 12h2m13.7-5.7 1.4-1.4M4.9 19.1l1.4-1.4m0-11.4L4.9 4.9m14.2 14.2-1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z" />
        ) : (
          <Svg d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />
        )}
      </IconButton>
      <IconButton
        title={ui.lang === 'fr' ? 'Switch to English' : 'Passer en français'}
        onClick={() => setUi({ lang: ui.lang === 'fr' ? 'en' : 'fr' })}
      >
        <span className="text-[10px] font-semibold tracking-wide">{ui.lang === 'fr' ? 'EN' : 'FR'}</span>
      </IconButton>
      <IconButton title={t("Raccourcis clavier (?)")} onClick={() => set({ showShortcuts: true })}>
        <span className="text-sm font-semibold">?</span>
      </IconButton>
      <IconButton title={t("Panneau de droite (N)")} active={ui.rightOpen} onClick={() => setUi({ rightOpen: !ui.rightOpen })}>
        <Svg d="M4 5h16v14H4zM15 5v14" />
      </IconButton>
    </div>
  )
}

function ShortcutsHelp() {
  const show = useStore((s) => s.showShortcuts)
  const set = useStore((s) => s.set)
  if (!show) return null
  const groups = [...new Set(SHORTCUTS.map((s) => s.group))]
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-6 backdrop-blur-sm" onClick={() => set({ showShortcuts: false })}>
      <div className="max-h-full w-full max-w-3xl overflow-y-auto rounded-xl bg-zinc-900 p-6 shadow-2xl ring-1 ring-white/10" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold text-zinc-100">{t("Raccourcis clavier")}</h2>
          <button onClick={() => set({ showShortcuts: false })} className="text-sm text-zinc-400 hover:text-zinc-100">
            {t("Fermer (Échap)")}
          </button>
        </div>
        <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
          {groups.map((g) => (
            <div key={g}>
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">{t(g)}</h3>
              <ul className="space-y-1.5">
                {SHORTCUTS.filter((s) => s.group === g).map((s) => (
                  <li key={s.keys + s.label} className="flex items-center justify-between gap-4 text-xs">
                    <span className="text-zinc-300">{t(s.label)}</span>
                    <kbd className="shrink-0 rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-200">{t(s.keys)}</kbd>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <p className="mt-5 text-[11px] text-zinc-500">
          {t("Les chiffres fonctionnent aussi sur le pavé numérique et en AZERTY. Le manipulateur n'est disponible qu'avec l'éclatement à 0 %.")}
        </p>
      </div>
    </div>
  )
}
