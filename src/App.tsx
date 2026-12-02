import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import Viewport from './components/Viewport'
import Library from './components/Library'
import Inspector from './components/Inspector'
import { useStore, viewportApi } from './store'
import { importFiles, loadDemo, relocalizeDemo } from './lib/actions'
import { captureImage } from './lib/render'
import { initAutosave, restoreAutosave, saveProjectFile } from './lib/project'
import { initHistory, redo, undo } from './lib/history'
import { handleShortcut, keyLabel, SHORTCUTS } from './lib/shortcuts'
import { nodeLabel, selectedNodes } from './lib/selection'
import type { GizmoMode } from './store'
import { ensureLang, fmtNumber, t } from './i18n'
import { ConfirmDialog, Modal, TextPromptDialog } from './components/Dialogs'
import Home from './components/Home'
import { BatchDialog, CommandPalette } from './components/CommandPalette'
import { isPersistent } from './lib/project'
import { onMissingFiles } from './lib/model'
import { isDesktop, watchOpenedFiles } from './lib/desktop'

onMissingFiles((text) => useStore.getState().notify('info', text))

/** The animation timeline (and its engine) is downloaded the first time it is opened. */
const Timeline = lazy(() => import('./components/Timeline'))

let booted = false
/** Resolved once the start-up scene (auto-save or demo) is in place: files opened from the OS wait for it. */
let bootResolve: () => void = () => {}
const bootDone = new Promise<void>((r) => (bootResolve = r))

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
// desktop app: files opened by double-click / "Open with" (after the start-up scene, like the PWA)
if (isDesktop) void bootDone.then(() => watchOpenedFiles((files) => void importFiles(files)))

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
      if (new URLSearchParams(location.search).has('demo')) {
        void loadDemo()
        bootResolve()
      } else {
        initAutosave()
        void restoreAutosave()
          .then(async (ok) => {
            if (ok) useStore.getState().notify('info', t('Projet rouvert : {name}', { name: useStore.getState().modelName }))
            else {
              // first visit (or after a reset): the demo behind, the home screen in front
              await loadDemo()
              useStore.getState().set({ homeOpen: true })
            }
          })
          .finally(bootResolve)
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
  useEffect(() => {
    document.documentElement.lang = ui.lang
    relocalizeDemo()
  }, [ui.lang])
  const modelName = useStore((s) => s.modelName)
  useEffect(() => {
    document.title = modelName ? `${modelName.replace(/\.[^.]+$/, '')} — Lightkey Studio` : 'Lightkey Studio'
  }, [modelName])

  const timelineOpen = useStore((s) => s.timelineOpen)
  const width = useWindowWidth()
  // small screens: the side panels float over the 3D view instead of squeezing it
  const overlay = width < 1100
  const setUi = useStore((s) => s.setUi)
  useEffect(() => {
    // first start on a smaller screen: give the room to the 3D view
    if (innerWidth < 1280 && !localStorage.getItem('lightkey-ui-layout')) {
      setUi({ leftOpen: false, rightOpen: innerWidth >= 900 })
      try {
        localStorage.setItem('lightkey-ui-layout', '1')
      } catch {
        /* private mode */
      }
    }
  }, [setUi])
  const panelW = (w: number) => Math.min(w, Math.max(260, width - 48))
  return (
    <div className="flex h-full flex-col bg-zinc-950 text-zinc-100 select-none">
      <TopBar key={'top' + ui.lang} />
      {width < 700 && <SmallScreenNotice />}
      <div className="relative flex min-h-0 flex-1">
        {ui.leftOpen && (
          <>
            <aside
              aria-label={t('Bibliothèque')}
              className={overlay ? 'absolute inset-y-0 left-0 z-40 flex shadow-2xl' : 'flex shrink-0'}
              style={{ width: overlay ? panelW(ui.leftWidth) : ui.leftWidth }}
            >
              <Library key={'lib' + ui.lang} />
            </aside>
            {!overlay && <Splitter side="left" />}
          </>
        )}
        <main className="flex min-w-0 flex-1 flex-col">
          <Viewport />
          {timelineOpen && (
            <Suspense fallback={null}>
              <Timeline key={'tl' + ui.lang} />
            </Suspense>
          )}
        </main>
        {ui.rightOpen && (
          <>
            {!overlay && <Splitter side="right" />}
            <aside
              aria-label={t('Réglages')}
              className={overlay ? 'absolute inset-y-0 right-0 z-40 flex shadow-2xl' : 'flex shrink-0'}
              style={{ width: overlay ? panelW(ui.rightWidth) : ui.rightWidth }}
            >
              <Inspector key={'insp' + ui.lang} />
            </aside>
          </>
        )}
        {overlay && (ui.leftOpen || ui.rightOpen) && (
          <button
            aria-label={t('Fermer le panneau')}
            className="absolute inset-0 z-30 bg-black/30"
            onClick={() => setUi({ leftOpen: false, rightOpen: false })}
          />
        )}
      </div>
      <StatusBar key={'status' + ui.lang} />
      <Toast />
      <ShortcutsHelp key={'help' + ui.lang} />
      <Home />
      <CommandPalette />
      <BatchDialog />
      <ConfirmDialog />
      <TextPromptDialog />
    </div>
  )
}

function useWindowWidth() {
  const [w, setW] = useState(() => innerWidth)
  useEffect(() => {
    const f = () => setW(innerWidth)
    addEventListener('resize', f)
    return () => removeEventListener('resize', f)
  }, [])
  return w
}

/** Phones: say clearly what to expect instead of a broken-looking interface. */
function SmallScreenNotice() {
  const [hidden, setHidden] = useState(() => {
    try {
      return sessionStorage.getItem('lightkey-small-ok') === '1'
    } catch {
      return false
    }
  })
  if (hidden) return null
  return (
    <div role="note" className="flex items-start gap-2 border-b border-amber-500/30 bg-amber-950/60 px-3 py-2 text-xs text-amber-100">
      <span className="flex-1">
        {t('Lightkey Studio est conçu pour un ordinateur (souris, écran large). Sur téléphone, vous pouvez regarder et tourner le modèle ; les deux premiers boutons en haut à gauche ouvrent les panneaux.')}
      </span>
      <button
        className="shrink-0 rounded border border-amber-400/40 px-2 py-0.5"
        onClick={() => {
          setHidden(true)
          try {
            sessionStorage.setItem('lightkey-small-ok', '1')
          } catch {
            /* ignore */
          }
        }}
      >
        {t('Compris')}
      </button>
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
      aria-label={title}
      aria-pressed={active === undefined ? undefined : active}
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
      <span className="lg:hidden">
        <IconButton title={t('Panneau de droite (N)')} active={ui.rightOpen} onClick={() => setUi({ rightOpen: !ui.rightOpen })}>
          <Svg d="M4 5h16v14H4zM15 5v14" />
        </IconButton>
      </span>
      <IconButton title={keyLabel(t("Annuler (Ctrl+Z)"))} disabled={!history.canUndo} onClick={undo}>
        <Svg d="M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3" />
      </IconButton>
      <IconButton title={keyLabel(t("Rétablir (Ctrl+Y)"))} disabled={!history.canRedo} onClick={redo}>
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
    <header className="scroll-thin flex h-12 shrink-0 items-center gap-3 overflow-x-auto overflow-y-hidden border-b border-zinc-800 bg-zinc-900 px-3 [&_button]:whitespace-nowrap">
      <button
        className="flex shrink-0 items-center gap-2 rounded-md pr-2 hover:bg-zinc-800/70"
        onClick={() => useStore.getState().set({ homeOpen: true })}
        title={t('Accueil et projets récents')}
        aria-label={t('Accueil et projets récents')}
      >
        <div className="h-6 w-6 rounded-full bg-[radial-gradient(circle_at_35%_30%,#fff,#7dd3fc_35%,#0369a1_80%)] shadow-[0_0_12px_rgba(56,189,248,.45)]" />
        <span className="hidden text-sm font-semibold tracking-tight whitespace-nowrap sm:inline">Lightkey Studio</span>
      </button>
      <div className="h-5 w-px bg-zinc-800" />
      <ToolBar />
      <div className="h-5 w-px bg-zinc-800" />
      <span className="min-w-12 max-w-64 truncate text-xs text-zinc-400" title={modelName}>
        {modelName}
      </span>
      <div className="ml-auto flex items-center gap-2">
        <InstallButton />
        <button
          onClick={() => useStore.getState().set({ homeOpen: true })}
          title={t('Accueil et projets récents')}
          className="rounded-md px-3 py-1.5 text-xs text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-200"
        >
          {t('Projets')}
        </button>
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
          onClick={() => void loadDemo({ ask: true })}
          title={t('Recharge le modèle de démonstration (la scène actuelle peut être rétablie)')}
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
  // counted from the current parts (copies and removals included)
  const tris = useStore((s) =>
    Math.round(
      s.parts.reduce((n, p) => {
        const g = p.mesh.geometry
        return n + (g.index ? g.index.count : (g.attributes.position?.count ?? 0)) / 3
      }, 0),
    ),
  )
  useStore((s) => s.selection)
  useStore((s) => s.matVersion)
  const isolated = useStore((s) => s.isolated)
  const nodes = selectedNodes()
  const selected = nodes.length > 1 ? t('{n} éléments', { n: nodes.length }) : nodes[0] ? nodeLabel(nodes[0]) : null
  return (
    <footer className="flex h-7 shrink-0 items-center gap-4 overflow-hidden whitespace-nowrap border-t border-zinc-800 bg-zinc-900 px-3 text-[11px] text-zinc-500">
      <span>{t('{n} pièce(s)', { n: parts })}</span>
      <span className="hidden sm:inline">{fmtNumber(tris)} triangles</span>
      {selected && (
        <span>
          {t("Sélection :")}{' '}<span className="text-sky-300">{selected}</span>
        </span>
      )}
      {isolated && <span className="text-amber-300">{t("Isolement actif (Maj+H pour quitter)")}</span>}
      <span className="ml-auto">
        {isPersistent() ? (
          t('Sauvegarde automatique')
        ) : (
          <a className="text-amber-300 underline-offset-2 hover:underline" href={location.pathname} title={t('Quitter la démonstration et retrouver votre session sauvegardée')}>
            {t('Démonstration : rien n’est sauvegardé')}
          </a>
        )}
        <span className="hidden md:inline">
          {' · '}
          <kbd className="text-zinc-300">?</kbd> {t('raccourcis et à propos')}
          {' · '}v{__APP_VERSION__}
        </span>
      </span>
    </footer>
  )
}

function Toast() {
  const toast = useStore((s) => s.toast)
  // the live regions stay in the page so screen readers announce every message
  return (
    <div className="pointer-events-none fixed bottom-10 left-1/2 z-50 flex max-w-[min(42rem,calc(100vw-2rem))] -translate-x-1/2 justify-center">
      <div role="status" aria-live="polite" className="flex justify-center">
        {toast && toast.kind !== 'error' && <ToastBody toast={toast} />}
      </div>
      <div role="alert" aria-live="assertive" className="flex justify-center">
        {toast && toast.kind === 'error' && <ToastBody toast={toast} />}
      </div>
    </div>
  )
}
function ToastBody({ toast }: { toast: NonNullable<ReturnType<typeof useStore.getState>['toast']> }) {
  return (
    <div
      className={`pointer-events-auto flex items-center gap-3 rounded-lg px-4 py-2 text-sm shadow-2xl ring-1 backdrop-blur ${
        toast.kind === 'error' ? 'bg-red-950/90 text-red-100 ring-red-500/40' : 'bg-zinc-800/95 text-zinc-100 ring-white/10'
      }`}
    >
      <span>{toast.text}</span>
      {toast.action && (
        <button
          className="shrink-0 rounded-md border border-white/20 px-2 py-0.5 text-xs font-medium hover:bg-white/10"
          onClick={() => {
            const run = toast.action!.run
            useStore.getState().set({ toast: null })
            run()
          }}
        >
          {toast.action.label}
        </button>
      )}
      <button className="shrink-0 px-1 text-xs opacity-60 hover:opacity-100" aria-label={t('Fermer')} onClick={() => useStore.getState().set({ toast: null })}>
        ×
      </button>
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
        onClick={() => {
          const lang = ui.lang === 'fr' ? 'en' : 'fr'
          void ensureLang(lang).then(() => setUi({ lang }))
        }}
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

function ShortcutPrefs() {
  const singleKeys = useStore((s) => s.ui.singleKeys !== false)
  const setUi = useStore((s) => s.setUi)
  return (
    <label className="mt-4 flex items-center gap-2 text-xs text-zinc-300">
      <input type="checkbox" checked={singleKeys} onChange={(e) => setUi({ singleKeys: e.target.checked })} />
      {t('Raccourcis à une seule touche (lettres, chiffres, ?) — à désactiver si vous utilisez la saisie vocale ou un lecteur d’écran')}
    </label>
  )
}

function GamePref() {
  const on = useStore((s) => s.ui.exportGame !== false)
  const setUi = useStore((s) => s.setUi)
  return (
    <label className="mt-2 flex items-center gap-2 text-xs text-zinc-300">
      <input type="checkbox" checked={on} onChange={(e) => setUi({ exportGame: e.target.checked })} />
      {t('Mini-jeu pendant les exports longs (la danseuse, les pianos et les trompettes)')}
    </label>
  )
}

function About() {
  const base = import.meta.env.BASE_URL
  const repo = 'https://github.com/alexlexlexlexlexlex/lightkey-studio'
  return (
    <div className="mt-5 border-t border-zinc-800 pt-4 text-[11px] leading-relaxed text-zinc-400">
      <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">{t('À propos')}</h3>
      <p>
        Lightkey Studio v{__APP_VERSION__} — {t('logiciel libre sous licence MIT')} ·{' '}
        <a className="text-sky-300 hover:underline" href={repo} target="_blank" rel="noreferrer">
          {t('code source')}
        </a>{' '}
        ·{' '}
        <a className="text-sky-300 hover:underline" href={`${repo}/blob/main/THIRD_PARTY_NOTICES.md`} target="_blank" rel="noreferrer">
          {t('composants tiers et licences')}
        </a>
      </p>
      <p>
        {t('Import STEP / IGES : OpenCascade via occt-import-js, sous licence LGPL-2.1 —')}{' '}
        <a className="text-sky-300 hover:underline" href={`${base}occt/license.occt.txt`} target="_blank" rel="noreferrer">
          {t('licence OpenCascade')}
        </a>{' '}
        ·{' '}
        <a className="text-sky-300 hover:underline" href={`${base}occt/license.occt-import-js.txt`} target="_blank" rel="noreferrer">
          {t('licence occt-import-js')}
        </a>
        . {t('Débruiteur : Intel Open Image Denoise (Apache-2.0).')}
      </p>
    </div>
  )
}

function ShortcutsHelp() {
  const show = useStore((s) => s.showShortcuts)
  const set = useStore((s) => s.set)
  if (!show) return null
  const groups = [...new Set(SHORTCUTS.map((s) => s.group))]
  return (
    <Modal label={t('Raccourcis clavier')} wide onClose={() => set({ showShortcuts: false })}>
      <div>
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
                    <kbd className="shrink-0 rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-200">{keyLabel(t(s.keys))}</kbd>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <p className="mt-5 text-[11px] text-zinc-500">
          {t("Les chiffres fonctionnent aussi sur le pavé numérique et en AZERTY. Le manipulateur n'est disponible qu'avec l'éclatement à 0 %.")}
        </p>
        <ShortcutPrefs />
        <GamePref />
        <About />
      </div>
    </Modal>
  )
}
