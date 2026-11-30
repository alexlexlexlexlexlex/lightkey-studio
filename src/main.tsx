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
    ;(window as unknown as Record<string, unknown>).__lumiere = { useStore, viewportApi }
  })
}
