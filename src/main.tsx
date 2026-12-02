import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { ensureLang } from './i18n'
import { useStore } from './store'
import { installApi } from './lib/api'
import { isDesktop, openLinksInBrowser } from './lib/desktop'

// scripting API for the developer console (docs/SCRIPTING.md)
installApi()
if (isDesktop) openLinksInBrowser()
import { RootErrorBoundary } from './components/Dialogs'

// the interface language's dictionary is loaded before the first render
void ensureLang(useStore.getState().ui.lang)
  .catch(() => {})
  .then(() =>
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <RootErrorBoundary>
          <App />
        </RootErrorBoundary>
      </StrictMode>,
    ),
  )

// Dev-only handle for debugging from the browser console
if (import.meta.env.DEV) {
  Promise.all([import('./store'), import('./i18n')]).then(([{ useStore, viewportApi }, { trackMissing }]) => {
    ;(window as unknown as Record<string, unknown>).__lightkey = { useStore, viewportApi, i18nMissing: trackMissing }
  })
}

// Installable app: offline cache (production builds only, see pwa/sw-template.js)
if (import.meta.env.PROD && 'serviceWorker' in navigator && !isDesktop) {
  addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).catch((err) => {
      console.warn('Service worker non enregistré', err)
    })
  })
}
