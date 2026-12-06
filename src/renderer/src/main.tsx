import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import App from './App'

async function boot(): Promise<void> {
  // Tanpa preload Electron (mis. dibuka di browser biasa untuk pratinjau) pakai data contoh.
  if (!('api' in window)) await import('./mock-api')
  createRoot(document.getElementById('root') as HTMLElement).render(
    <StrictMode>
      <App />
    </StrictMode>
  )
}

void boot()
