import { describe, expect, it } from 'vitest'
import { CASE_TODAY, baseState } from './local/cases'
import { ConsentRequiredError, IntentRouter, ProviderRegistry, ProviderUnavailableError, RulesIntentProvider, transcribeWithConsent, type AudioInput, type IntentProvider, type IntentRequest, type SpeechToTextProvider } from './providers'

const state = baseState()
const req = (text: string, extra: Partial<IntentRequest> = {}): IntentRequest => ({ text, state, today: CASE_TODAY, ...extra })
const fake = (id: string, o: { off?: boolean; available?: boolean | (() => never); result?: IntentProvider['interpret'] } = {}): IntentProvider & { calls: number } => {
  const p = { id, kind: 'cloud' as const, sendsDataOffDevice: !!o.off, calls: 0,
    isAvailable: () => (typeof o.available === 'function' ? o.available() : o.available ?? true),
    interpret: async (r: IntentRequest) => { p.calls++; return (o.result ?? (async () => ({ kind: 'none' as const })))(r) } }
  return p
}

describe('RulesIntentProvider', () => {
  const rules = new RulesIntentProvider()
  it('erkennt den Beispielsatz wie die Regel-Erkennung (gleiche Engine-Befehle)', async () => {
    const r = await rules.interpret(req('Ich möchte heute 4.000 kcal essen.'))
    expect(r).toEqual({ kind: 'commands', commands: [{ type: 'update_calorie_target', kcal: 4000, scope: 'today' }], notes: [] })
  })
  it('führt eine Rückfrage über „pending“ fort', async () => {
    const q = await rules.interpret(req('Ändere mein Kalorienziel heute'))
    expect(q.kind).toBe('clarify'); if (q.kind !== 'clarify' || !q.pending) throw new Error('keine Rückfrage')
    const a = await rules.interpret(req('dreitausend', { pending: q.pending }))
    expect(a).toMatchObject({ kind: 'commands', commands: [{ type: 'update_calorie_target', kcal: 3000, scope: 'today' }] })
  })
  it('unpassende Antwort auf eine Rückfrage → erneute Rückfrage statt Fehlinterpretation', async () => {
    const q = await rules.interpret(req('Ändere mein Kalorienziel heute')); if (q.kind !== 'clarify' || !q.pending) throw new Error('keine Rückfrage')
    expect((await rules.interpret(req('Erkläre Keto', { pending: q.pending }))).kind).toBe('clarify')
  })
  it('ist deklariert: lokal, ohne Datenabfluss', () => { expect(rules.sendsDataOffDevice).toBe(false); expect(rules.kind).toBe('rules') })
})

describe('IntentRouter', () => {
  const found = async () => ({ kind: 'commands' as const, commands: [{ type: 'update_shopping_list', op: 'add', name: 'Milch' }], notes: [] })
  it('nimmt das erste Ergebnis ungleich „none“ in Prioritätsreihenfolge und ruft den Rest nicht auf', async () => {
    const a = fake('a'), b = fake('b', { result: found }), c = fake('c', { result: found })
    const r = await new IntentRouter([a, b, c]).route(req('x'))
    expect(r.providerId).toBe('b'); expect(c.calls).toBe(0); expect(r.tried.map(t => t.outcome)).toEqual(['none', 'used'])
  })
  it('Off-Device-Provider werden ohne Freigabe nicht befragt, mit Freigabe schon', async () => {
    const cloud = fake('cloud', { off: true, result: found })
    const r1 = await new IntentRouter([cloud]).route(req('x')); expect(cloud.calls).toBe(0); expect(r1.result.kind).toBe('none'); expect(r1.tried[0].outcome).toBe('skipped-off-device')
    const r2 = await new IntentRouter([cloud]).route(req('x'), { allowOffDevice: true }); expect(cloud.calls).toBe(1); expect(r2.providerId).toBe('cloud')
  })
  it('Fehler und Nichtverfügbarkeit brechen die Kette nicht; ein Fehler wird nie zur Aktion', async () => {
    const boom = fake('boom', { result: async () => { throw new Error('kaputt') } }), off = fake('off', { available: false }), throwing = fake('thr', { available: () => { throw new Error('x') } }), ok = fake('ok', { result: found })
    const r = await new IntentRouter([boom, off, throwing, ok]).route(req('x'))
    expect(r.tried.map(t => t.outcome)).toEqual(['error', 'unavailable', 'unavailable', 'used']); expect(r.tried[0].error).toBe('kaputt')
    const none = await new IntentRouter([boom]).route(req('x')); expect(none.result).toEqual({ kind: 'none' }); expect(none.providerId).toBeNull()
  })
  it('Regeln zuerst: bekannter Befehl erreicht die Cloud nicht', async () => {
    const cloud = fake('cloud', { off: true, result: found })
    const r = await new IntentRouter([new RulesIntentProvider(), cloud]).route(req('Ich möchte heute 4.000 kcal essen.'), { allowOffDevice: true })
    expect(r.providerId).toBe('rules-de'); expect(cloud.calls).toBe(0)
  })
  it('refuse und undo sind endgültig (kein Durchreichen an die Cloud)', async () => {
    const cloud = fake('cloud', { off: true, result: found })
    const r = await new IntentRouter([new RulesIntentProvider(), cloud]).route(req('Lösche meine Nussallergie'), { allowOffDevice: true })
    expect(r.result.kind).toBe('refuse'); expect(cloud.calls).toBe(0)
  })
})

describe('Sprache: Einwilligungsschutz', () => {
  const audio: AudioInput = { blob: new Blob(['x']), durationMs: 1000, mimeType: 'audio/webm' }
  const stt = (off: boolean, available = true): SpeechToTextProvider & { calls: number } => { const p = { id: off ? 'cloud-stt' : 'device-stt', sendsAudioOffDevice: off, calls: 0, isAvailable: () => available, transcribe: async () => { p.calls++; return { text: 'hallo', providerId: p.id } } }; return p }
  it('Off-Device ohne Einwilligung: es wird NICHTS übertragen', async () => {
    const p = stt(true); await expect(transcribeWithConsent(p, audio, false)).rejects.toBeInstanceOf(ConsentRequiredError); expect(p.calls).toBe(0)
  })
  it('mit Einwilligung, bzw. On-Device ohne Einwilligung: Transkription läuft', async () => {
    expect((await transcribeWithConsent(stt(true), audio, true)).text).toBe('hallo'); expect((await transcribeWithConsent(stt(false), audio, false)).text).toBe('hallo')
  })
  it('nicht verfügbarer Provider → verständlicher Fehler, kein Aufruf', async () => { const p = stt(true, false); await expect(transcribeWithConsent(p, audio, true)).rejects.toBeInstanceOf(ProviderUnavailableError); expect(p.calls).toBe(0) })
})

describe('ProviderRegistry', () => {
  it('registrieren, abrufen, doppelte IDs verweigern, entfernen', () => {
    const r = new ProviderRegistry<{ id: string }>().register({ id: 'a' }).register({ id: 'b' })
    expect(r.list().map(x => x.id)).toEqual(['a', 'b']); expect(r.get('a')).toEqual({ id: 'a' }); expect(() => r.register({ id: 'a' })).toThrow(/bereits registriert/)
    expect(r.unregister('a')).toBe(true); expect(r.get('a')).toBeUndefined()
  })
})
