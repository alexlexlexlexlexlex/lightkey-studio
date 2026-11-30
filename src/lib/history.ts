import { useStore } from '../store'
import { applyDoc, captureDoc, SETTINGS_KEYS } from './doc'

/**
 * Undo / redo on the whole editable document (materials, positions, copies, names, visibility,
 * exploded view, section, annotations, settings…). Changes are grouped: a snapshot is taken once
 * edits pause for a moment, so dragging a slider is a single undo step.
 */

const LIMIT = 100
let past: string[] = []
let future: string[] = []
let last: string | null = null
let applying = false
let timer: ReturnType<typeof setTimeout> | undefined

const flags = () =>
  useStore.getState().set({ history: { canUndo: past.length > 0, canRedo: future.length > 0 } })

function snapshot() {
  return JSON.stringify(captureDoc())
}

/** Records the current state if it differs from the last recorded one. */
export function commit() {
  clearTimeout(timer)
  const st = useStore.getState()
  if (applying || !st.model || st.exporting || st.loading) return
  const s = snapshot()
  if (last === null) {
    last = s
    return
  }
  if (s === last) return
  past.push(last)
  if (past.length > LIMIT) past.shift()
  last = s
  future = []
  flags()
}

function restore(s: string) {
  applying = true
  try {
    applyDoc(JSON.parse(s), { settings: true })
  } finally {
    // store subscribers fire synchronously; release on the next tick
    setTimeout(() => (applying = false), 0)
  }
  flags()
}

export function undo() {
  commit() // keep a pending edit as its own step
  if (!past.length || last === null) return
  future.push(last)
  last = past.pop()!
  restore(last)
}

export function redo() {
  if (!future.length || last === null) return
  past.push(last)
  last = future.pop()!
  restore(last)
}

export function resetHistory() {
  past = []
  future = []
  last = null
  flags()
  setTimeout(commit, 300) // baseline once the new model has settled
}

export function initHistory() {
  return useStore.subscribe((s, prev) => {
    if (s.model !== prev.model) return resetHistory()
    if (applying) return
    if (s.matVersion !== prev.matVersion || SETTINGS_KEYS.some((k) => s[k] !== prev[k])) {
      clearTimeout(timer)
      timer = setTimeout(commit, 400)
    }
  })
}
