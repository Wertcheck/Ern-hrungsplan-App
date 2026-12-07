/**
 * Native Android-Hülle (Capacitor): Zurück-Taste und App-Lebenszyklus. Im Browser/PWA passiert hier nichts.
 * Zurück-Reihenfolge: offenes Dialogfenster (Sheet) → offener Berater (Chat) → Seitenverlauf → App in den Hintergrund (nie hart beenden).
 */
import { Capacitor } from '@capacitor/core'

export const isNative = (): boolean => { try { return Capacitor.isNativePlatform() } catch { return false } }

/** Ereignis „app:back“: der Berater lauscht darauf und schließt sich (preventDefault = behandelt). */
export const APP_BACK_EVENT = 'app:back'

export interface BackEnv { hasDialog(): boolean; closeDialog(): void; emitBack(): boolean; goBack(): void }
const domEnv: BackEnv = {
  hasDialog: () => !!document.querySelector('[role="dialog"]'),
  closeDialog: () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })) }, // Sheet schließt sich auf Escape
  emitBack: () => { const ev = new CustomEvent(APP_BACK_EVENT, { cancelable: true }); window.dispatchEvent(ev); return ev.defaultPrevented },
  goBack: () => window.history.back(),
}

/** Entscheidet, was die Zurück-Taste tut (Reihenfolge siehe Kopfkommentar). Rückgabe: was passiert ist (für Tests/Protokoll). */
export function handleBack(canGoBack: boolean, minimize: () => void, env: BackEnv = domEnv): 'dialog' | 'overlay' | 'history' | 'minimize' {
  if (env.hasDialog()) { env.closeDialog(); return 'dialog' }
  if (env.emitBack()) return 'overlay'
  if (canGoBack) { env.goBack(); return 'history' }
  minimize(); return 'minimize'
}

export async function initNativeShell(): Promise<void> {
  if (!isNative()) return
  const { App } = await import('@capacitor/app')
  await App.addListener('backButton', ({ canGoBack }) => handleBack(canGoBack, () => { void App.minimizeApp() }))
}
