/**
 * Ablage kleiner Geheimnisse (Backend-Token).
 *  - Android-App: Android Keystore (AES-256-GCM) über das native Plugin `SecureStore` (kein Auslesen des Schlüssels, kein Cloud-Backup).
 *  - Browser/PWA: Fallback auf localStorage – weniger geschützt (für jeden Skript-Zugriff der Seite lesbar); die Einstellungen weisen darauf hin.
 */
import { registerPlugin } from '@capacitor/core'
import { isNative } from './native'

interface SecureStorePlugin {
  set(o: { key: string; value: string }): Promise<void>
  get(o: { key: string }): Promise<{ value: string | null }>
  remove(o: { key: string }): Promise<void>
}
const plugin = registerPlugin<SecureStorePlugin>('SecureStore')
const PREFIX = 'lexono-secret-'
const ls = (): Storage | null => { try { return localStorage } catch { return null } }

export const isHardwareBacked = (): boolean => isNative()

export async function secureGet(key: string): Promise<string | null> {
  if (isNative()) return (await plugin.get({ key })).value
  return ls()?.getItem(PREFIX + key) ?? null
}
export async function secureSet(key: string, value: string): Promise<void> {
  if (isNative()) { await plugin.set({ key, value }); return }
  ls()?.setItem(PREFIX + key, value)
}
export async function secureRemove(key: string): Promise<void> {
  if (isNative()) { await plugin.remove({ key }); return }
  ls()?.removeItem(PREFIX + key)
}
