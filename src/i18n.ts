
/**
 * Minimal gettext-style translation. French is the source language: the French text is the key,
 * so the code stays readable and a missing translation simply falls back to French.
 *
 *   t('Matériaux')                       → "Materials" in English
 *   t('{n} pièce(s)', { n: 3 })          → "3 part(s)"
 *
 * To add a language: create src/i18n/<code>.ts with the same keys and register it in DICTS.
 */

export type Lang = 'fr' | 'en'
export const LANGS: { id: Lang; label: string }[] = [
  { id: 'fr', label: 'Français' },
  { id: 'en', label: 'English' },
]

const DICTS: Record<Lang, Record<string, string> | null> = { fr: null, en: null }

/** Loads a language's dictionary (separate file, downloaded only when that language is used). */
export async function ensureLang(l: Lang) {
  if (l === 'en' && !DICTS.en) DICTS.en = (await import('./i18n/en')).EN
}

let current: Lang = 'fr'
export const getLang = () => current
export function setLangValue(l: Lang) {
  current = l
  document.documentElement.lang = l
}

/** Browser language on first visit (French users get French, everyone else English). */
export const detectLang = (): Lang => (navigator.language?.toLowerCase().startsWith('fr') ? 'fr' : 'en')

export function t(key: string, params?: Record<string, string | number>): string {
  if (import.meta.env.DEV) usedKeys.add(key)
  const dict = DICTS[current]
  let s = (dict && dict[key]) || key
  if (params) for (const [k, v] of Object.entries(params)) s = s.split(`{${k}}`).join(String(v))
  // on a Mac the Ctrl shortcuts are ⌘ shortcuts: every hint and tooltip says so
  if (MAC && s.includes('Ctrl')) s = s.replace(/\bCtrl(?=[+/ ·)])/g, '⌘')
  return s
}

const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)

/** Number formatting in the current language (thousands separators, decimals). */
export const fmtNumber = (n: number, opts?: Intl.NumberFormatOptions) =>
  n.toLocaleString(current === 'fr' ? 'fr-FR' : 'en-GB', opts)

/** Keys missing from a dictionary (used by the dev check `window.__lightkey.i18nMissing()`). */
export const usedKeys = new Set<string>()
export function trackMissing() {
  const dict = DICTS.en ?? {}
  return [...usedKeys].filter((k) => !(k in dict))
}
