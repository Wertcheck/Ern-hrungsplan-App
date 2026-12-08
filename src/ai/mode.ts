/**
 * Betriebszustand des Beraters – drei klar getrennte Zustände (nie vermischen):
 *  - `local`: bewusst lokal (keine Einwilligung oder KI in den Einstellungen aus) → nichts verlässt das Gerät, kein Fehler.
 *  - `cloud`: Cloud-KI aktiv (Backend erreichbar, Anbieter konfiguriert, Modell gewählt, Limit nicht erreicht).
 *  - `error`: Cloud-KI ist gewünscht (Einwilligung erteilt), aber nicht nutzbar (Backend nicht erreichbar, Schlüssel/Modell fehlt,
 *    Limit erreicht, Offline). Der lokale Berater antwortet dann nur als Ersatz – das wird sichtbar als Problem gekennzeichnet.
 * Reine Funktion (ohne React) – einzeln testbar.
 */
import type { AiStatus } from './types'

export type AiModeKind = 'local' | 'cloud' | 'error'
export interface AiMode { kind: AiModeKind; reason: string; label: string }

export function deriveAiMode(consent: boolean, status: AiStatus | null, statusError: { code?: string } | null, loading = false, serverConfigured = true, requestError: string | null = null): AiMode {
  const local = (reason: string): AiMode => ({ kind: 'local', reason, label: 'Lokal · keine Datenübertragung' })
  const error = (reason: string): AiMode => ({ kind: 'error', reason, label: `Cloud-KI nicht verfügbar · ${reason}` })
  if (!consent) return local('KI-Nutzung noch nicht bestätigt (Datenübertragung)')
  if (!serverConfigured) return local('Kein Server eingerichtet (Einstellungen → Server-Verbindung)')
  if (statusError) return error(statusError.code === 'offline' ? 'Offline' : 'KI-Backend nicht erreichbar')
  if (!status) return loading ? local('Status wird geladen') : error('KI-Backend nicht erreichbar')
  if (!status.enabled) return local('KI in den Einstellungen deaktiviert')
  if (!status.providers[status.provider]?.configured) return error('Kein Schlüssel für den gewählten Anbieter hinterlegt')
  if (status.needs_model) return error('Kein Modell gewählt')
  if (status.usage.limit_reached) return error('Monatliches Kostenlimit erreicht')
  if (requestError) return error(`Letzte KI-Anfrage fehlgeschlagen: ${requestError}`)
  return { kind: 'cloud', reason: '', label: `Cloud · ${status.provider}` }
}
