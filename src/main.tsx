import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/fredoka'
import '@fontsource-variable/nunito'
import './index.css'
import App from './App.tsx'
import { ErrorBoundary } from './components/ErrorBoundary.tsx'
import { stashInviteFromUrl } from './lib/invite.ts'

stashInviteFromUrl()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)

// Offline shell for the installed PWA (production builds only, so dev HMR is never cached).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((err) => console.warn('SW registration failed', err))
  })
}

// Dev only: re-verify the 2027 rule engine (anchors, totals, balancer) in the console on each reload.
if (import.meta.env.DEV) {
  window.setTimeout(() => void import('./lib/ruleSelfTest.ts').then((m) => m.logRuleSelfTest()), 1500)
}
