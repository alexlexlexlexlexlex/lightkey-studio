import { Component, useEffect, useRef, type ReactNode } from 'react'
import { useStore } from '../store'
import { t } from '../i18n'
import { clearAutosave, suspendAutosave } from '../lib/project'

/* ---------------- focus trap for modal dialogs ---------------- */

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** Keeps Tab inside the dialog, focuses it on open, Esc closes, focus goes back on close. */
export function useDialog(ref: React.RefObject<HTMLElement | null>, onClose: () => void) {
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    const el = ref.current
    const first = el?.querySelector<HTMLElement>('[data-autofocus]') ?? el?.querySelector<HTMLElement>(FOCUSABLE)
    first?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (!el) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        close.current()
        return
      }
      if (e.key !== 'Tab') return
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null)
      if (!items.length) return
      const a = items[0]
      const b = items[items.length - 1]
      if (e.shiftKey && document.activeElement === a) {
        e.preventDefault()
        b.focus()
      } else if (!e.shiftKey && document.activeElement === b) {
        e.preventDefault()
        a.focus()
      } else if (!el.contains(document.activeElement)) {
        e.preventDefault()
        a.focus()
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      before?.focus?.()
    }
  }, [ref])
}

/** Modal frame: backdrop, role=dialog, focus trap. */
export function Modal({ label, onClose, children, wide }: { label: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useDialog(ref, onClose)
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className={`max-h-full w-full overflow-y-auto rounded-xl bg-zinc-900 p-6 shadow-2xl ring-1 ring-white/10 ${wide ? 'max-w-3xl' : 'max-w-md'}`}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  )
}

/** Confirmation asked with askConfirm(). */
export function ConfirmDialog() {
  useStore((s) => s.ui.lang)
  const c = useStore((s) => s.confirm)
  if (!c) return null
  return (
    <Modal label={c.title} onClose={() => c.resolve(false)}>
      <h2 className="mb-2 text-base font-semibold text-zinc-100">{c.title}</h2>
      <p className="mb-5 text-sm leading-relaxed text-zinc-300">{c.text}</p>
      <div className="flex justify-end gap-2">
        <button
          data-autofocus={c.danger ? true : undefined}
          className="rounded-md border border-zinc-700 px-3 py-1.5 text-sm text-zinc-200 hover:bg-zinc-800"
          onClick={() => c.resolve(false)}
        >
          {c.cancel ?? t('Annuler')}
        </button>
        <button
          data-autofocus={c.danger ? undefined : true}
          className={`rounded-md px-3 py-1.5 text-sm font-medium text-white ${c.danger ? 'bg-red-600 hover:bg-red-500' : 'bg-accent-strong hover:bg-sky-400'}`}
          onClick={() => c.resolve(true)}
        >
          {c.ok}
        </button>
      </div>
    </Modal>
  )
}

/** Short text asked with askText() (replaces the browser's prompt()). */
export function TextPromptDialog() {
  useStore((s) => s.ui.lang)
  const p = useStore((s) => s.textPrompt)
  if (!p) return null
  return (
    <Modal label={p.title} onClose={() => p.resolve(null)}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const v = String(new FormData(e.currentTarget).get('v') ?? '').trim()
          p.resolve(v || null)
        }}
      >
        <label className="mb-4 block text-sm text-zinc-200">
          {p.title}
          <input
            name="v"
            data-autofocus
            defaultValue={p.value}
            maxLength={200}
            className="mt-2 w-full rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1.5 text-sm text-zinc-100"
          />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" className="rounded-md border border-zinc-700 px-3 py-1.5 text-sm text-zinc-200 hover:bg-zinc-800" onClick={() => p.resolve(null)}>
            {t('Annuler')}
          </button>
          <button type="submit" className="rounded-md bg-accent-strong px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-400">
            {p.ok}
          </button>
        </div>
      </form>
    </Modal>
  )
}

/* ---------------- error screens ---------------- */

/** Wipes the saved session (auto-save) and reloads: the way out of a state that cannot be displayed. */
export async function resetSession() {
  try {
    await clearAutosave()
  } catch {
    try {
      indexedDB.deleteDatabase('lumiere-studio')
    } catch {
      /* ignore */
    }
  }
  location.replace(location.pathname)
}

/** Last line of defence: the interface crashed. */
export class RootErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  componentDidCatch(error: Error) {
    console.error(error)
    // never save a state that crashes the interface
    suspendAutosave()
  }
  render() {
    const e = this.state.error
    if (!e) return this.props.children
    return (
      <div role="alert" className="flex h-full items-center justify-center bg-zinc-950 p-6 text-zinc-100">
        <div className="w-full max-w-lg rounded-xl bg-zinc-900 p-6 shadow-2xl ring-1 ring-white/10">
          <h1 className="mb-2 text-lg font-semibold">{t('Lightkey Studio a rencontré un problème')}</h1>
          <p className="mb-4 text-sm leading-relaxed text-zinc-300">
            {t('L’affichage s’est arrêté à cause d’une erreur, souvent un fichier mal formé. Rechargez la page ; si l’erreur revient, réinitialisez la session : le projet en cours ne sera plus rouvert automatiquement et l’accueil s’affichera (aucun projet n’est effacé).')}
          </p>
          <pre className="mb-5 max-h-28 overflow-auto rounded bg-zinc-950 p-2 text-[11px] text-zinc-500">{e.message}</pre>
          <div className="flex flex-wrap justify-end gap-2">
            <button className="rounded-md border border-zinc-700 px-3 py-1.5 text-sm hover:bg-zinc-800" onClick={() => location.reload()}>
              {t('Recharger')}
            </button>
            <button className="rounded-md bg-red-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-500" onClick={() => void resetSession()}>
              {t('Réinitialiser la session')}
            </button>
          </div>
        </div>
      </div>
    )
  }
}

/** The 3D view crashed (lost GPU, shader error): the rest of the interface keeps working. */
export class ViewportErrorBoundary extends Component<{ children: ReactNode; onRetry: () => void }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  componentDidCatch(error: Error) {
    console.error(error)
  }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div role="alert" className="absolute inset-0 flex items-center justify-center p-6">
        <div className="max-w-sm rounded-xl bg-zinc-900/95 p-5 text-center shadow-2xl ring-1 ring-white/10">
          <p className="mb-3 text-sm text-zinc-200">{t('La vue 3D s’est interrompue (carte graphique réinitialisée ou mise en veille). Votre travail est intact.')}</p>
          <button
            className="rounded-md bg-accent-strong px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-400"
            onClick={() => {
              this.setState({ error: null })
              this.props.onRetry()
            }}
          >
            {t('Relancer l’affichage')}
          </button>
        </div>
      </div>
    )
  }
}
