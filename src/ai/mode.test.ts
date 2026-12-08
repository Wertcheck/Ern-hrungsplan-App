import { describe, expect, it } from 'vitest'
import { deriveAiMode } from './mode'
import type { AiStatus } from './types'

const st = (o: { enabled?: boolean; configured?: boolean; needs_model?: boolean; limit?: boolean } = {}) => ({ enabled: o.enabled ?? true, provider: 'openai', needs_model: o.needs_model ?? false, providers: { openai: { configured: o.configured ?? true } }, usage: { limit_reached: o.limit ?? false } }) as unknown as AiStatus
const ok = true, no = false

describe('deriveAiMode – drei Betriebszustände', () => {
  it('lokal: ohne Einwilligung / deaktiviert / Status lädt', () => {
    expect(deriveAiMode(no, st(), null).kind).toBe('local')
    expect(deriveAiMode(ok, st({ enabled: false }), null).kind).toBe('local')
    expect(deriveAiMode(ok, null, null, true).kind).toBe('local')
    expect(deriveAiMode(no, st(), null).label).toBe('Lokal · keine Datenübertragung')
  })
  it('Cloud: Einwilligung + Backend bereit', () => {
    const m = deriveAiMode(ok, st(), null)
    expect(m.kind).toBe('cloud'); expect(m.label).toMatch(/^Cloud/)
  })
  it('Fehler: Backend nicht erreichbar / kein Schlüssel / kein Modell / Limit – nie als „lokal“', () => {
    for (const m of [deriveAiMode(ok, null, { code: 'network' }), deriveAiMode(ok, null, null, false), deriveAiMode(ok, st({ configured: false }), null), deriveAiMode(ok, st({ needs_model: true }), null), deriveAiMode(ok, st({ limit: true }), null)]) {
      expect(m.kind).toBe('error'); expect(m.label).toMatch(/^Cloud-KI nicht verfügbar/); expect(m.label).not.toMatch(/^Lokal/)
    }
  })
  it('Server nicht eingerichtet (Android ohne Adresse) ist „lokal“, kein Fehler', () => {
    const m = deriveAiMode(ok, null, { code: 'backend_unreachable' }, false, false)
    expect(m.kind).toBe('local'); expect(m.reason).toMatch(/Kein Server eingerichtet/)
  })
  it('Backend erreichbar, aber letzte KI-Anfrage fehlgeschlagen → Fehler mit Grund', () => {
    const m = deriveAiMode(ok, st(), null, false, true, 'Zeitüberschreitung')
    expect(m.kind).toBe('error'); expect(m.label).toMatch(/Letzte KI-Anfrage fehlgeschlagen: Zeitüberschreitung/)
    expect(deriveAiMode(ok, st(), null, false, true, null).kind).toBe('cloud')
  })
})
