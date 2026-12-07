/**
 * Geräteabgleich (local-first): reine Entscheidungslogik ohne Netz/React.
 * Das Gerät bleibt führend und arbeitet offline vollständig; der Server hält eine Kopie je Nutzer (Revision + Backups).
 * Nie stilles Überschreiben: Ändern sich beide Seiten, entscheidet der Nutzer (Konflikt).
 * Gerätespezifisch und NICHT übertragen: Chat-Verlauf, KI-Einwilligungen und -Freigaben (Abschnitt `ai`).
 */
import { defaultAi } from '../domain/defaults'
import { parseState } from '../domain/persistence'
import type { AppState } from '../domain/types'

export interface SyncMeta { revision: number; hash: string; at: string | null; clientId: string }

export const payloadOf = (s: AppState): AppState => ({ ...s, ai: defaultAi() })

/** Stabiler 53-Bit-Hash (cyrb53) des Abgleich-Inhalts – erkennt lokale Änderungen seit dem letzten Abgleich. */
export function hashOf(s: AppState): string {
  const str = JSON.stringify(payloadOf(s)); let h1 = 0xdeadbeef, h2 = 0x41c6ce57
  for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677) }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909); h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

export type Decision = 'noop' | 'upload' | 'download' | 'conflict'
/**
 * @param meta Stand des letzten erfolgreichen Abgleichs auf DIESEM Gerät (null = noch nie)
 * @param remoteRevision Revision auf dem Server (0 = leer)
 * @param pristine Gerät ohne eigene Daten (Ersteinrichtung nicht abgeschlossen, kein Plan)
 */
export function decide(meta: SyncMeta | null, remoteRevision: number, localHash: string, pristine: boolean): Decision {
  if (remoteRevision === 0) return pristine ? 'noop' : 'upload'
  if (!meta) return pristine ? 'download' : 'conflict' // neues Gerät mit eigenen Daten und Server-Daten: Nutzer entscheidet
  const localChanged = meta.hash !== localHash
  if (meta.revision === remoteRevision) return localChanged ? 'upload' : 'noop'
  if (meta.revision < remoteRevision) return localChanged ? 'conflict' : 'download'
  return 'conflict' // Server hat eine ältere Revision als dieses Gerät kennt (z. B. Server zurückgesetzt) – nie raten
}

export const isPristine = (s: AppState): boolean => !s.onboarded && !s.plan

/** Server-Daten streng prüfen (wie ein Import) und mit den gerätespezifischen KI-Einstellungen zusammenführen. */
export function mergeRemote(local: AppState, remoteRaw: unknown): { ok: true; state: AppState } | { ok: false; error: string } {
  const r = parseState(remoteRaw, 'import')
  if (!r.ok) return { ok: false, error: `Die Server-Daten sind ungültig und wurden nicht übernommen (${r.error}).` }
  return { ok: true, state: { ...r.state, ai: local.ai } }
}
