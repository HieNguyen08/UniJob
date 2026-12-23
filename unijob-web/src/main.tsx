import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { shouldReloadForChunk } from './lib/chunkReload'

window.addEventListener('vite:preloadError', (event) => {
  if (!shouldReloadForChunk(sessionStorage)) return // rethrown by Vite, shown by ErrorBoundary
  event.preventDefault()
  window.location.reload()
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
