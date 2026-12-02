import * as THREE from 'three'
import { ENVIRONMENTS, useStore, viewportApi, type RightTab } from '../store'
import { t, getLang } from '../i18n'
import { applyPresetToSelection, loadDemo } from './actions'
import { PRESETS } from './materials'
import { redo, undo } from './history'
import { openProjectFileDialog } from './projectDialog'
import { applyVariant, listProjects, openProject, saveProjectFile } from './project'
import { captureImage, exportVideo } from './render'
import { copyMaterial, deleteSelection, duplicateSelection, frameSelection, hideSelection, pasteMaterial, selectAll, showAll, toggleGhostSelection, toggleIsolate } from './selection'
import { view } from './shortcuts'
import { applyStudio } from './options'
import { applyMeshTool } from './meshtools'

/**
 * Every action of the app as a named command: the command palette (Ctrl+K) lists them, and the
 * scripting API (`lightkey.run('id')`) runs them.
 */
export interface Command {
  id: string
  label: string
  group: string
  keys?: string
  run: () => unknown
}

const tabs: [RightTab, string][] = [
  ['scene', 'Scène'],
  ['material', 'Matériau'],
  ['tech', 'Technique'],
  ['annotate', 'Annoter'],
  ['camera', 'Caméra'],
  ['light', 'Lumière'],
  ['export', 'Export'],
]

export async function commands(): Promise<Command[]> {
  const st = useStore.getState()
  const G = { gen: t('Général'), view: t('Vue'), sel: t('Sélection'), tools: t('Outils de maillage'), exp: t('Exporter'), go: t('Aller à'), mat: t('Matériaux'), env: t('Environnements'), proj: t('Projets récents') }
  const list: Command[] = [
    { id: 'home', label: t('Accueil et projets récents'), group: G.gen, run: () => st.set({ homeOpen: true }) },
    { id: 'open', label: t('Ouvrir / importer…'), group: G.gen, keys: 'Ctrl+O', run: openProjectFileDialog },
    { id: 'save', label: t('Enregistrer le projet (.lightkey)'), group: G.gen, keys: 'Ctrl+S', run: saveProjectFile },
    { id: 'undo', label: t('Annuler'), group: G.gen, keys: 'Ctrl+Z', run: undo },
    { id: 'redo', label: t('Rétablir'), group: G.gen, keys: 'Ctrl+Y', run: redo },
    { id: 'demo', label: t('Charger la démo'), group: G.gen, run: () => loadDemo({ ask: true }) },
    { id: 'batch', label: t('Traitement par lot…'), group: G.gen, run: () => st.set({ batchOpen: true }) },
    { id: 'shortcuts', label: t('Raccourcis clavier et à propos'), group: G.gen, keys: '?', run: () => st.set({ showShortcuts: true }) },
    { id: 'theme', label: st.ui.theme === 'dark' ? t('Thème clair') : t('Thème sombre'), group: G.gen, run: () => st.setUi({ theme: st.ui.theme === 'dark' ? 'light' : 'dark' }) },
    { id: 'lang', label: getLang() === 'fr' ? 'Switch to English' : 'Passer en français', group: G.gen, run: async () => {
        const lang = getLang() === 'fr' ? 'en' : 'fr'
        await (await import('../i18n')).ensureLang(lang)
        st.setUi({ lang })
      } },
    { id: 'timeline', label: t('Timeline d’animation'), group: G.gen, run: () => st.set({ timelineOpen: !st.timelineOpen }) },
    { id: 'frame', label: t('Recadrer sur tout'), group: G.view, keys: 'F', run: () => viewportApi.frame?.() },
    { id: 'frame-sel', label: t('Recadrer sur la sélection'), group: G.view, keys: 'Maj+F', run: frameSelection },
    { id: 'view-34', label: t('Vue 3/4'), group: G.view, keys: '0', run: () => view('threeQuarter') },
    { id: 'view-front', label: t('Vue de face'), group: G.view, keys: '1', run: () => view('front') },
    { id: 'view-back', label: t('Vue arrière'), group: G.view, keys: 'Maj+1', run: () => view('back') },
    { id: 'view-right', label: t('Vue de droite'), group: G.view, keys: '3', run: () => view('right') },
    { id: 'view-left', label: t('Vue de gauche'), group: G.view, keys: 'Maj+3', run: () => view('left') },
    { id: 'view-top', label: t('Vue de dessus'), group: G.view, keys: '7', run: () => view('top') },
    { id: 'select-all', label: t('Tout sélectionner'), group: G.sel, keys: 'Ctrl+A', run: selectAll },
    { id: 'hide', label: t('Masquer la sélection'), group: G.sel, keys: 'H', run: hideSelection },
    { id: 'show-all', label: t('Tout afficher'), group: G.sel, keys: 'Alt+H', run: showAll },
    { id: 'isolate', label: t('Isoler la sélection (ou quitter)'), group: G.sel, keys: 'Maj+H', run: toggleIsolate },
    { id: 'xray', label: t('Rayons X sur la sélection'), group: G.sel, keys: 'X', run: toggleGhostSelection },
    { id: 'duplicate', label: t('Dupliquer la sélection'), group: G.sel, keys: 'Ctrl+D', run: duplicateSelection },
    { id: 'delete', label: t('Supprimer les copies sélectionnées'), group: G.sel, keys: 'Suppr', run: deleteSelection },
    { id: 'copy-mat', label: t('Copier le matériau'), group: G.sel, keys: 'Ctrl+Maj+C', run: copyMaterial },
    { id: 'paste-mat', label: t('Coller le matériau sur la sélection'), group: G.sel, keys: 'Ctrl+Maj+V', run: pasteMaterial },
    { id: 'mesh-smooth', label: t('Lisser les normales'), group: G.tools, run: () => applyMeshTool({ kind: 'smooth', angle: 35 }) },
    { id: 'mesh-simplify', label: t('Simplifier (garder 50 %)'), group: G.tools, run: () => applyMeshTool({ kind: 'simplify', ratio: 0.5 }) },
    { id: 'mesh-flip', label: t('Inverser les normales'), group: G.tools, run: () => applyMeshTool({ kind: 'flip' }) },
    { id: 'mesh-close', label: t('Boucher les trous'), group: G.tools, run: () => applyMeshTool({ kind: 'close' }) },
    { id: 'mesh-split', label: t('Séparer en pièces'), group: G.tools, run: () => applyMeshTool({ kind: 'split' }) },
    { id: 'mesh-unwrap', label: t('Déplier les UV'), group: G.tools, run: () => applyMeshTool({ kind: 'unwrap' }) },
    { id: 'export-image', label: t("Exporter l'image"), group: G.exp, keys: 'Ctrl+Maj+E', run: captureImage },
    { id: 'export-video', label: t('Exporter la vidéo'), group: G.exp, run: exportVideo },
    { id: 'export-pdf', label: t('Générer la planche PDF'), group: G.exp, run: async () => (await import('./board')).exportBoard() },
    { id: 'export-viewer', label: t('Exporter la visionneuse (.html)'), group: G.exp, run: async () => (await import('./exporters')).exportViewer() },
    { id: 'export-glb', label: t("Exporter l'état actuel (.glb)"), group: G.exp, run: async () => (await import('./exporters')).exportGLB(false) },
    { id: 'export-passes', label: t('Exporter les passes (.zip)'), group: G.exp, run: async () => (await import('./passes')).exportPasses() },
    ...tabs.map(([id, label]) => ({ id: `tab-${id}`, label: t('Onglet {name}', { name: t(label) }), group: G.go, run: () => st.set({ rightTab: id }) })),
    ...st.views.map((v) => ({
      id: `saved-view-${v.id}`,
      label: t('Vue : {name}', { name: v.name }),
      group: G.view,
      run: () => viewportApi.goTo?.(new THREE.Vector3(...v.position), new THREE.Vector3(...v.target), v.fov),
    })),
    ...st.variants.map((v) => ({ id: `variant-${v.id}`, label: t('Variante : {name}', { name: v.name }), group: G.go, run: () => applyVariant(v.id) })),
    ...st.studios.map((s) => ({ id: `studio-${s.id}`, label: t('Studio : {name}', { name: s.name }), group: G.go, run: () => applyStudio(s.id) })),
    ...ENVIRONMENTS.map((e) => ({ id: `env-${e.id}`, label: t('Environnement : {name}', { name: t(e.name) }), group: G.env, run: () => st.set({ envId: e.id, showEnvBackground: true }) })),
    ...PRESETS.map((p) => ({ id: `mat-${p.id}`, label: t('Appliquer : {name}', { name: t(p.name) }), group: G.mat, run: () => applyPresetToSelection(p.id) })),
  ]
  for (const p of (await listProjects()).slice(0, 12))
    list.push({ id: `project-${p.id}`, label: t('Ouvrir le projet : {name}', { name: p.title || p.name.replace(/\.[^.]+$/, '') }), group: G.proj, run: () => openProject(p.id) })
  return list
}

/** Accent- and case-insensitive fuzzy score (higher is better, -1 = no match). */
export function score(query: string, text: string) {
  const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  const q = norm(query.trim())
  const s = norm(text)
  if (!q) return 0
  const at = s.indexOf(q)
  if (at >= 0) return 1000 - at * 2 - s.length * 0.1 + (at === 0 || s[at - 1] === ' ' ? 200 : 0)
  // every word of the query found somewhere
  const words = q.split(/\s+/)
  if (words.every((w) => s.includes(w))) return 500 - s.length * 0.1
  // letters in order
  let i = 0
  for (const ch of s) if (ch === q[i]) i++
  return i === q.length ? 100 - s.length * 0.1 : -1
}
