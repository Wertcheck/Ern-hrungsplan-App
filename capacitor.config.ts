import type { CapacitorConfig } from '@capacitor/cli'

/**
 * Android-Hülle um die bestehende React-App (Entscheidung: docs/ARCHITEKTUR_PLATTFORM_ANDROID.md).
 * Die Web-Assets liegen lokal im App-Paket (webDir) und werden über https://localhost ausgeliefert → sicherer Kontext (Mikrofon, Krypto),
 * volle Offline-Fähigkeit ohne Service Worker. Das KI-Backend wird nur über die konfigurierte HTTPS-Adresse angesprochen (siehe Backend-URL in den Einstellungen).
 */
const config: CapacitorConfig = {
  appId: 'de.jamesnutrition.app',
  appName: 'James Nutrition',
  webDir: 'dist',
  android: { allowMixedContent: false, backgroundColor: '#f6f1e6' },
  server: { androidScheme: 'https' },
}
export default config
