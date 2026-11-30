import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Dev-only handle for debugging from the browser console
if (import.meta.env.DEV) {
  import('./store').then(({ useStore, viewportApi }) => {
    ;(window as unknown as Record<string, unknown>).__lightkey = { useStore, viewportApi }
  })
}

// Installable app: offline cache (production builds only, see pwa/sw-template.js)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).catch((err) => {
      console.warn('Service worker non enregistré', err)
    })
  })
}
