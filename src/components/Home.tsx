import { useEffect, useMemo, useRef, useState } from 'react'
import { askConfirm, askText, useStore } from '../store'
import { fmtNumber, getLang, t } from '../i18n'
import { importFiles, loadDemo } from '../lib/actions'
import { currentProjectId, deleteProject, duplicateProject, isPersistent, listProjects, openProject, renameProject, type ProjectMeta } from '../lib/project'
import { useDialog } from './Dialogs'
import { isDesktop } from '../lib/desktop'

const ACCEPT = '.step,.stp,.iges,.igs,.glb,.gltf,.obj,.mtl,.bin,.png,.jpg,.jpeg,.webp,.ktx2,.hdr,.exr,.lightkey,.lumiere,.lkmat'

/** "3 minutes ago", "yesterday"… in the interface language. */
function ago(ts: number) {
  const rtf = new Intl.RelativeTimeFormat(getLang() === 'fr' ? 'fr' : 'en', { numeric: 'auto' })
  const s = (ts - Date.now()) / 1000
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [
    ['second', 60],
    ['minute', 60],
    ['hour', 24],
    ['day', 7],
    ['week', 4.35],
    ['month', 12],
    ['year', Infinity],
  ]
  let v = s
  for (const [unit, k] of steps) {
    if (Math.abs(v) < k) return rtf.format(Math.round(v), unit)
    v /= k
  }
  return ''
}
function size(b: number) {
  const [G, M, K] = getLang() === 'fr' ? ['Go', 'Mo', 'Ko'] : ['GB', 'MB', 'KB']
  if (b > 1e9) return `${fmtNumber(b / 1e9, { maximumFractionDigits: 1 })} ${G}`
  if (b > 1e6) return `${fmtNumber(b / 1e6, { maximumFractionDigits: 0 })} ${M}`
  return `${fmtNumber(Math.max(1, b / 1e3), { maximumFractionDigits: 0 })} ${K}`
}
const label = (m: ProjectMeta) => m.title || m.name.replace(/\.[^.]+$/, '') || t('Sans titre')

/** Home screen: start a project (file, demo) or reopen a recent one. */
export default function Home() {
  useStore((s) => s.ui.lang)
  const open = useStore((s) => s.homeOpen)
  if (!open) return null
  return <HomeScreen />
}

function HomeScreen() {
  const set = useStore((s) => s.set)
  const model = useStore((s) => s.model)
  const version = useStore((s) => s.projectsVersion)
  const ref = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [projects, setProjects] = useState<ProjectMeta[] | null>(null)
  const [q, setQ] = useState('')
  const [drag, setDrag] = useState(false)
  const [storage, setStorage] = useState<{ usage: number; quota: number; persisted: boolean } | null>(null)
  const persistent = isPersistent()
  const close = () => model && set({ homeOpen: false })
  useDialog(ref, close)

  useEffect(() => {
    if (!persistent) return setProjects([])
    let alive = true
    void listProjects().then((l) => alive && setProjects(l))
    void (async () => {
      const est = await navigator.storage?.estimate?.().catch(() => undefined)
      const persisted = (await navigator.storage?.persisted?.().catch(() => false)) ?? false
      if (alive && est?.quota) setStorage({ usage: est.usage ?? 0, quota: est.quota, persisted })
    })()
    return () => {
      alive = false
    }
  }, [version, persistent])

  // thumbnails: object URLs, released when the list changes
  const thumbs = useMemo(() => new Map((projects ?? []).filter((p) => p.thumb instanceof Blob).map((p) => [p.id, URL.createObjectURL(p.thumb!)])), [projects])
  useEffect(() => () => thumbs.forEach((u) => URL.revokeObjectURL(u)), [thumbs])

  const startFiles = (files: File[]) => {
    if (!files.length) return
    set({ homeOpen: false })
    void importFiles(files)
  }
  const shown = (projects ?? []).filter((p) => !q.trim() || label(p).toLowerCase().includes(q.trim().toLowerCase()))
  const current = currentProjectId()

  return (
    <div className="fixed inset-0 z-[55] flex bg-zinc-950/95 backdrop-blur-sm">
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={t('Accueil — projets récents')}
        className="scroll-thin mx-auto flex w-full max-w-6xl flex-col overflow-y-auto px-5 py-6 sm:px-8"
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return
          e.preventDefault()
          setDrag(true)
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false)
        }}
        onDrop={(e) => {
          e.preventDefault()
          setDrag(false)
          startFiles(Array.from(e.dataTransfer.files))
        }}
      >
        <header className="mb-6 flex items-center gap-3">
          <div className="h-8 w-8 rounded-full bg-[radial-gradient(circle_at_35%_30%,#fff,#7dd3fc_35%,#0369a1_80%)] shadow-[0_0_14px_rgba(56,189,248,.45)]" />
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-semibold text-zinc-50">Lightkey Studio</h1>
            <p className="text-xs text-zinc-400">{t('Visualisation produit dans le navigateur — rien ne quitte votre ordinateur.')}</p>
          </div>
          {model && (
            <button className="rounded-md border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800" onClick={close}>
              {t('Retour au projet')} <span className="text-zinc-500">({t('Échap')})</span>
            </button>
          )}
        </header>

        {/* start */}
        <section className="mb-8 grid gap-3 sm:grid-cols-3">
          <button
            data-autofocus
            onClick={() => input.current?.click()}
            className={`flex flex-col items-start gap-1 rounded-xl border-2 border-dashed p-5 text-left transition sm:col-span-2 ${
              drag ? 'border-accent bg-sky-950/40' : 'border-zinc-700 bg-zinc-900 hover:border-zinc-500'
            }`}
          >
            <span className="text-base font-medium text-zinc-50">{t('Nouveau projet : ouvrir un fichier…')}</span>
            <span className="text-xs text-zinc-400">{t('ou déposez-le ici — STEP / IGES (Fusion 360, SolidWorks…), glTF, OBJ, projet .lightkey')}</span>
          </button>
          <button
            onClick={() => {
              set({ homeOpen: false })
              void loadDemo({ ask: !!model })
            }}
            className="flex flex-col items-start gap-1 rounded-xl border border-zinc-700 bg-zinc-900 p-5 text-left transition hover:border-zinc-500"
          >
            <span className="text-base font-medium text-zinc-50">{t('Essayer la démo')}</span>
            <span className="text-xs text-zinc-400">{t('Une gourde prête à être habillée, éclatée et rendue.')}</span>
          </button>
        </section>

        {/* recent projects */}
        <section className="flex-1">
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">{t('Projets récents')}</h2>
            {(projects?.length ?? 0) > 6 && (
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={t('Rechercher un projet…')}
                aria-label={t('Rechercher un projet…')}
                className="ml-auto w-56 rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1 text-xs text-zinc-100 placeholder:text-zinc-500"
              />
            )}
          </div>
          {!persistent ? (
            <p className="text-sm text-zinc-400">
              {t('Session de démonstration : les projets ne sont pas enregistrés ici.')}{' '}
              <a className="text-sky-300 hover:underline" href={location.pathname}>
                {t('Retrouver mes projets')}
              </a>
            </p>
          ) : projects === null ? (
            <p className="text-sm text-zinc-500">{t('Chargement…')}</p>
          ) : projects.length === 0 ? (
            <p className="text-sm text-zinc-400">{t('Aucun projet pour l’instant. Chaque modèle que vous ouvrez devient un projet, enregistré automatiquement dans ce navigateur.')}</p>
          ) : shown.length === 0 ? (
            <p role="status" className="text-sm text-zinc-400">
              {t('Aucun projet ne contient « {q} ».', { q: q.trim() })}
            </p>
          ) : (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-3">
              {shown.map((p) => (
                <li key={p.id} className="group relative overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900 transition hover:border-zinc-600">
                  <button
                    className="block w-full text-left"
                    aria-label={t('Ouvrir {name}', { name: label(p) })}
                    onClick={async () => {
                      if (p.id === current) return set({ homeOpen: false })
                      set({ homeOpen: false })
                      const ok = await openProject(p.id)
                      if (ok) useStore.getState().notify('info', t('Projet ouvert : {name}', { name: label(p) }))
                      else set({ homeOpen: true })
                    }}
                  >
                    <div className="aspect-[4/3] bg-zinc-800 bg-cover bg-center" style={{ backgroundImage: thumbs.get(p.id) ? `url(${thumbs.get(p.id)})` : undefined }}>
                      {!thumbs.get(p.id) && <div className="flex h-full items-center justify-center text-3xl text-zinc-600">▤</div>}
                    </div>
                    <div className="px-3 py-2">
                      <div className="truncate text-sm text-zinc-100" title={label(p)}>
                        {label(p)}
                      </div>
                      <div className="truncate text-[11px] text-zinc-500">
                        {ago(p.updated)} · {t('{n} pièce(s)', { n: p.parts })}
                        {p.bytes ? ` · ${size(p.bytes)}` : ''}
                      </div>
                    </div>
                  </button>
                  {p.id === current && (
                    <span className="pointer-events-none absolute left-2 top-2 rounded-full bg-sky-500/90 px-2 py-0.5 text-[10px] font-medium text-white">{t('Ouvert')}</span>
                  )}
                  <div className="absolute right-1.5 top-1.5 flex gap-1 opacity-0 transition group-focus-within:opacity-100 group-hover:opacity-100">
                    <CardButton
                      label={t('Renommer {name}', { name: label(p) })}
                      onClick={async () => {
                        const v = await askText({ title: t('Nom du projet'), value: label(p), ok: t('Renommer') })
                        if (v) await renameProject(p.id, v)
                      }}
                    >
                      ✎
                    </CardButton>
                    <CardButton label={t('Dupliquer {name}', { name: label(p) })} onClick={() => void duplicateProject(p.id)}>
                      ⧉
                    </CardButton>
                    <CardButton
                      danger
                      label={t('Supprimer {name}', { name: label(p) })}
                      onClick={async () => {
                        const ok = await askConfirm({
                          title: t('Supprimer « {name} » ?', { name: label(p) }),
                          text: t('Le projet est effacé de ce navigateur, sans retour possible. Vos fichiers d’origine et les .lightkey enregistrés ne sont pas touchés.'),
                          ok: t('Supprimer'),
                          danger: true,
                        })
                        if (ok) await deleteProject(p.id)
                      }}
                    >
                      🗑
                    </CardButton>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <footer className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-zinc-800 pt-3 text-[11px] text-zinc-500">
          {storage && (
            <span className={storage.usage / storage.quota > 0.8 ? 'text-amber-300' : ''}>
              {t('Stockage du navigateur : {u} utilisés sur {q}', { u: size(storage.usage), q: size(storage.quota) })}
              {storage.usage / storage.quota > 0.8 && ` — ${t('presque plein : supprimez d’anciens projets ou enregistrez-les en .lightkey')}`}
            </span>
          )}
          {storage && !storage.persisted && !isDesktop && <span>{t('Le navigateur peut effacer ces projets s’il manque de place : gardez vos projets importants en .lightkey.')}</span>}
          <span className="ml-auto">v{__APP_VERSION__}</span>
        </footer>
      </div>
      <input
        ref={input}
        type="file"
        multiple
        accept={ACCEPT}
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          startFiles(files)
        }}
      />
    </div>
  )
}

function CardButton({ label, onClick, danger, children }: { label: string; onClick: () => void; danger?: boolean; children: React.ReactNode }) {
  return (
    <button
      title={label}
      aria-label={label}
      onClick={onClick}
      className={`flex h-7 w-7 items-center justify-center rounded-md bg-zinc-900/90 text-xs ring-1 ring-white/10 backdrop-blur ${
        danger ? 'text-red-300 hover:bg-red-950' : 'text-zinc-200 hover:bg-zinc-800'
      }`}
    >
      {children}
    </button>
  )
}
