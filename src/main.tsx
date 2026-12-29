import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { ErrorBoundary, StoreProvider } from './store'
import { AiProvider } from './ai/AiProvider'
import { SyncProvider } from './sync/SyncProvider'
import { initNativeShell, isNative } from './native'
import { initConnection } from './connection'
import { initDirect } from './ai/direct/config'

createRoot(document.getElementById('root')!).render(
  <StrictMode><ErrorBoundary><StoreProvider><AiProvider><SyncProvider><App /></SyncProvider></AiProvider></StoreProvider></ErrorBoundary></StrictMode>,
)

void initNativeShell()
void initConnection()
void initDirect()

// In der Android-Hülle liegen die Assets lokal im App-Paket: kein Service Worker nötig (und er würde Updates des Pakets verdecken)
if ('serviceWorker' in navigator && import.meta.env.PROD && !isNative()) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => undefined) })
}
