import * as THREE from 'three'
import { useStore, viewportApi } from '../store'
import { redo, undo } from './history'
import { openProjectFileDialog } from './projectDialog'
import { saveProjectFile } from './project'
import {
  copyMaterial,
  deleteSelection,
  duplicateSelection,
  frameSelection,
  hideSelection,
  pasteMaterial,
  selectAll,
  showAll,
  toggleGhostSelection,
  toggleIsolate,
} from './selection'
import { captureImage } from './render'
import { t } from '../i18n'

/**
 * Keyboard shortcuts. Conventions follow common 3D tools (W / E move-rotate, H hide, Shift+H
 * isolate, F frame, numeric keys for views). Keys are matched on `code` for digits so they work
 * on AZERTY keyboards too.
 */

export interface Shortcut {
  keys: string
  label: string
  group: 'Général' | 'Sélection' | 'Vue' | 'Outils' | 'Matériaux'
}

export const SHORTCUTS: Shortcut[] = [
  { keys: 'Ctrl+Z', label: 'Annuler', group: 'Général' },
  { keys: 'Ctrl+Y · Ctrl+Maj+Z', label: 'Rétablir', group: 'Général' },
  { keys: 'Ctrl+S', label: 'Enregistrer le projet (.lightkey)', group: 'Général' },
  { keys: 'Ctrl+O', label: 'Ouvrir / importer', group: 'Général' },
  { keys: 'Ctrl+Maj+E', label: "Exporter l'image", group: 'Général' },
  { keys: 'Ctrl+K', label: 'Palette de commandes (tout rechercher)', group: 'Général' },
  { keys: '?', label: 'Afficher cette aide', group: 'Général' },
  { keys: 'T · N', label: 'Masquer / afficher la bibliothèque · le panneau de droite', group: 'Général' },
  { keys: 'Maj+P', label: 'Compteur de performances', group: 'Général' },
  { keys: 'Clic', label: 'Sélectionner une pièce', group: 'Sélection' },
  { keys: 'Ctrl+clic · Maj+clic', label: 'Ajouter / retirer de la sélection', group: 'Sélection' },
  { keys: 'Double-clic', label: "Remonter à l'assemblage parent", group: 'Sélection' },
  { keys: 'Ctrl+A', label: 'Tout sélectionner', group: 'Sélection' },
  { keys: 'Échap', label: 'Désélectionner / quitter un mode', group: 'Sélection' },
  { keys: 'H', label: 'Masquer la sélection', group: 'Sélection' },
  { keys: 'Alt+H', label: 'Tout afficher', group: 'Sélection' },
  { keys: 'Maj+H', label: 'Isoler la sélection (ou quitter)', group: 'Sélection' },
  { keys: 'X', label: 'Rayons X sur la sélection', group: 'Sélection' },
  { keys: 'F', label: 'Recadrer sur tout', group: 'Vue' },
  { keys: 'Maj+F', label: 'Recadrer sur la sélection', group: 'Vue' },
  { keys: '0', label: 'Vue 3/4', group: 'Vue' },
  { keys: '1 · Maj+1', label: 'Face · arrière', group: 'Vue' },
  { keys: '3 · Maj+3', label: 'Droite · gauche', group: 'Vue' },
  { keys: '7', label: 'Dessus', group: 'Vue' },
  { keys: 'Q', label: 'Outil sélection (sans manipulateur)', group: 'Outils' },
  { keys: 'W', label: 'Déplacer', group: 'Outils' },
  { keys: 'E', label: 'Tourner', group: 'Outils' },
  { keys: 'L', label: 'Repère local / global du manipulateur', group: 'Outils' },
  { keys: 'S', label: 'Magnétisme (pas en mm / en degrés)', group: 'Outils' },
  { keys: 'Ctrl+D · Maj+D', label: 'Dupliquer la sélection', group: 'Outils' },
  { keys: 'Suppr', label: 'Supprimer les copies sélectionnées', group: 'Outils' },
  { keys: 'Clic droit · Maj+F10', label: 'Menu contextuel (isoler, réseau, matériau…)', group: 'Outils' },
  { keys: 'Ctrl+Maj+C', label: 'Copier le matériau', group: 'Matériaux' },
  { keys: 'Ctrl+Maj+V', label: 'Coller le matériau sur la sélection', group: 'Matériaux' },
]

export const VIEWS: Record<string, [number, number, number]> = {
  front: [0, 0.0001, 1],
  back: [0, 0.0001, -1],
  right: [1, 0.0001, 0],
  left: [-1, 0.0001, 0],
  top: [0, 1, 0.0001],
  threeQuarter: [0.62, 0.36, 0.86],
}
export const view = (k: keyof typeof VIEWS, instant = false) => viewportApi.frame?.(new THREE.Vector3(...VIEWS[k]), instant)

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
/** Key names as printed on the user's keyboard (⌘ ⇧ ⌥ on a Mac). */
export function keyLabel(keys: string) {
  if (!isMac) return keys
  return keys.replace(/Ctrl\+/g, '⌘').replace(/(Maj|Shift)\+/g, '⇧').replace(/Alt\+/g, '⌥')
}

export function handleShortcut(e: KeyboardEvent): boolean {
  const el = e.target instanceof HTMLElement ? e.target : document.body
  if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable) return false
  const st = useStore.getState()
  if (st.exporting || st.confirm || st.textPrompt || st.homeOpen || st.paletteOpen || st.batchOpen) return false
  // the help dialog is open: only ? (toggle) — Esc is handled by the dialog itself
  if (st.showShortcuts && e.key !== '?') return false
  // a focused button or link keeps Space and Enter (keyboard users)
  const onControl = el.tagName === 'BUTTON' || el.tagName === 'A' || el.getAttribute('role') === 'button' || el.getAttribute('role') === 'tab'
  const ctrl = e.ctrlKey || e.metaKey
  const k = e.key.toLowerCase()
  const digit = /^(Digit|Numpad)(\d)$/.exec(e.code)?.[2]

  if (ctrl && !e.shiftKey && k === 'k') return st.set({ paletteOpen: true }), true
  if (ctrl && !e.shiftKey && k === 'z') return undo(), true
  if (ctrl && (k === 'y' || (e.shiftKey && k === 'z'))) return redo(), true
  if (ctrl && !e.shiftKey && k === 's') return void saveProjectFile(), true
  if (ctrl && !e.shiftKey && k === 'o') return openProjectFileDialog(), true
  if (ctrl && e.shiftKey && k === 'e') return void captureImage(), true
  // Ctrl+D only when something is selected: otherwise the browser keeps its own shortcut
  if (ctrl && !e.shiftKey && k === 'd') return st.selection.length ? (duplicateSelection(), true) : false
  if (ctrl && !e.shiftKey && k === 'a') return selectAll(), true
  if (ctrl && e.shiftKey && k === 'c') return copyMaterial(), true
  if (ctrl && e.shiftKey && k === 'v') return pasteMaterial(), true
  if (ctrl) return false

  if (e.key === 'Escape') {
    if (st.showShortcuts) st.set({ showShortcuts: false })
    else if (st.interaction !== 'select') st.set({ interaction: 'select', pendingMeasure: null, flowEditId: null, labelEditId: null, highlightFor: null })
    else if (st.gizmo !== 'none') st.set({ gizmo: 'none' })
    else st.select([])
    return true
  }
  if (e.key === 'Delete' || e.key === 'Backspace') return deleteSelection(), true
  // context menu from the keyboard (Shift+F10 or the Menu key), at the centre of the view
  if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
    const vp = st.viewportSize
    st.set({ contextMenu: { x: Math.max(4, vp.w / 2 - 120), y: Math.max(4, vp.h / 3), nodeId: st.selectedId } })
    return true
  }
  // single-key shortcuts (letters, digits, symbols) can be turned off (WCAG 2.1.4)
  if (st.ui.singleKeys === false) return false
  if (e.key === '?') return st.set({ showShortcuts: !st.showShortcuts }), true
  if (e.key === ' ' && st.timelineOpen && !onControl) {
    void import('./animation').then((m) => (useStore.getState().animPlaying ? m.stopPlayback() : m.play()))
    return true
  }
  if (digit && !e.altKey) {
    if (digit === '0') view('threeQuarter')
    else if (digit === '1') view(e.shiftKey ? 'back' : 'front')
    else if (digit === '3') view(e.shiftKey ? 'left' : 'right')
    else if (digit === '7') view('top')
    else return false
    return true
  }
  if (e.altKey && k === 'h') return showAll(), true
  if (e.altKey) return false
  if (e.shiftKey && k === 'p') return st.setUi({ hud: !st.ui.hud }), true
  if (e.shiftKey && k === 'd') return st.selection.length ? (duplicateSelection(), true) : false
  switch (k) {
    case 'h':
      return e.shiftKey ? toggleIsolate() : hideSelection(), true
    case 'f':
      return e.shiftKey ? frameSelection() : viewportApi.frame?.(), true
    case 'x':
      return toggleGhostSelection(), true
    case 'q':
      return st.set({ gizmo: 'none' }), true
    case 'w':
      return st.set({ gizmo: 'translate' }), true
    case 'e':
      return st.set({ gizmo: 'rotate' }), true
    case 'l':
      return st.set({ gizmoSpace: st.gizmoSpace === 'world' ? 'local' : 'world' }), true
    case 's':
      st.set({ snap: !st.snap })
      st.notify('info', !st.snap ? t('Magnétisme activé ({mm} mm · {deg}°)', { mm: st.snapMove, deg: st.snapAngle }) : t('Magnétisme désactivé'))
      return true
    case 't':
      return st.setUi({ leftOpen: !st.ui.leftOpen }), true
    case 'n':
      return st.setUi({ rightOpen: !st.ui.rightOpen }), true
  }
  return false
}
