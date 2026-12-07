/**
 * Provider-Schnittstellen der Assistenten-Schicht (AP2).
 *
 * Grundsätze:
 *  - Provider liefern nur TEXT bzw. Absichten. Zustandsänderungen passieren ausschließlich in der Action Engine (`engine.ts`),
 *    die jede Absicht erneut validiert. Kein Provider (Regeln, lokales Modell, Cloud) kann Geschäftsregeln umgehen.
 *  - Provider sind austauschbar; die Geschäftslogik kennt weder ein Modell noch einen Anbieter.
 *  - Datenabfluss ist Teil des Vertrags: `sendsDataOffDevice` / `sendsAudioOffDevice` – der Router und der Einwilligungsschutz
 *    (`transcribeWithConsent`) verhindern eine Übertragung ohne ausdrückliche Freigabe.
 *
 * Aktueller Stand: `RulesIntentProvider` ist implementiert und im Chat verdrahtet. Cloud-Chat läuft weiter über `AiClient` (Streaming)
 * und die Engine-Prüfung (AP3). `LocalIntentProvider` (WebLLM/FunctionGemma) und konkrete STT/TTS-Provider sind bewusst NICHT implementiert
 * (lokale KI zurückgestellt; Sprache folgt in AP4).
 */
import type { AppState } from '../domain/types'
import { followUp, parseCommands, type NluResult, type Pending } from './nlu'

// ---------------------------------------------------------------- Absichtserkennung
export type IntentResult = NluResult
export interface IntentRequest { text: string; state: AppState; today: string; pending?: Pending | null; signal?: AbortSignal }
export type ProviderKind = 'rules' | 'local-model' | 'cloud'

export interface IntentProvider {
  readonly id: string
  readonly kind: ProviderKind
  /** true, wenn Nutzereingaben/Kontext das Gerät verlassen (Cloud). Solche Provider werden nur mit ausdrücklicher Freigabe befragt. */
  readonly sendsDataOffDevice: boolean
  isAvailable(): boolean | Promise<boolean>
  interpret(req: IntentRequest): Promise<IntentResult>
}

/** Tier 0: deterministische deutsche Regel-Erkennung (kein Netz, keine Kosten, keine KI). */
export class RulesIntentProvider implements IntentProvider {
  readonly id = 'rules-de'
  readonly kind = 'rules' as const
  readonly sendsDataOffDevice = false
  isAvailable() { return true }
  async interpret(req: IntentRequest): Promise<IntentResult> {
    const input = { state: req.state, today: req.today }
    if (req.pending) { const f = followUp(req.pending, req.text, input); if (f.kind !== 'none') return f }
    return parseCommands(req.text, input)
  }
}

export interface TriedProvider { id: string; outcome: 'used' | 'none' | 'unavailable' | 'skipped-off-device' | 'error'; error?: string }
export interface IntentRoute { result: IntentResult; providerId: string | null; tried: TriedProvider[] }

/**
 * Probiert Provider in Prioritätsreihenfolge (günstig/lokal zuerst). Das erste Ergebnis ungleich „none“ gewinnt.
 * Fehler eines Providers brechen die Kette nicht ab und werden nie als Aktion gewertet. Cloud-Provider werden nur mit `allowOffDevice` befragt.
 */
export class IntentRouter {
  constructor(private readonly providers: readonly IntentProvider[]) {}
  async route(req: IntentRequest, opts: { allowOffDevice?: boolean } = {}): Promise<IntentRoute> {
    const tried: TriedProvider[] = []
    for (const p of this.providers) {
      if (p.sendsDataOffDevice && !opts.allowOffDevice) { tried.push({ id: p.id, outcome: 'skipped-off-device' }); continue }
      let ok = false
      try { ok = await p.isAvailable() } catch { ok = false }
      if (!ok) { tried.push({ id: p.id, outcome: 'unavailable' }); continue }
      try {
        const result = await p.interpret(req)
        if (result.kind === 'none') { tried.push({ id: p.id, outcome: 'none' }); continue }
        tried.push({ id: p.id, outcome: 'used' })
        return { result, providerId: p.id, tried }
      } catch (e) { tried.push({ id: p.id, outcome: 'error', error: String((e as Error)?.message ?? e).slice(0, 200) }) }
    }
    return { result: { kind: 'none' }, providerId: null, tried }
  }
}

// ---------------------------------------------------------------- Sprache (Schnittstellen; konkrete Provider folgen in AP4)
export interface AudioInput { blob: Blob; durationMs: number; mimeType: string }
export interface Transcript { text: string; language?: string; providerId: string }

export interface SpeechToTextProvider {
  readonly id: string
  /** true, wenn das Audio das Gerät verlässt (Cloud-STT, Browser-Spracherkennung über Server). */
  readonly sendsAudioOffDevice: boolean
  isAvailable(): boolean | Promise<boolean>
  transcribe(audio: AudioInput, opts?: { language?: string; signal?: AbortSignal }): Promise<Transcript>
}
export interface TextToSpeechProvider {
  readonly id: string
  readonly sendsTextOffDevice: boolean
  isAvailable(): boolean | Promise<boolean>
  speak(text: string, opts?: { language?: string; signal?: AbortSignal }): Promise<void>
  cancel(): void
}

export class ConsentRequiredError extends Error {
  constructor(public readonly providerId: string) { super('Für diese Sprachfunktion ist eine ausdrückliche Einwilligung zur Übertragung des Audios erforderlich.'); this.name = 'ConsentRequiredError' }
}
export class ProviderUnavailableError extends Error {
  constructor(public readonly providerId: string) { super('Die Spracherkennung ist derzeit nicht verfügbar.'); this.name = 'ProviderUnavailableError' }
}

/** Einziger vorgesehener Weg, Audio an einen STT-Provider zu geben: ohne Einwilligung wird für Off-Device-Provider NICHTS übertragen. */
export async function transcribeWithConsent(p: SpeechToTextProvider, audio: AudioInput, consent: boolean, opts?: { language?: string; signal?: AbortSignal }): Promise<Transcript> {
  if (p.sendsAudioOffDevice && !consent) throw new ConsentRequiredError(p.id)
  if (!(await p.isAvailable())) throw new ProviderUnavailableError(p.id)
  return p.transcribe(audio, { language: 'de', ...opts })
}

// ---------------------------------------------------------------- Registry
export class ProviderRegistry<T extends { id: string }> {
  private readonly items = new Map<string, T>()
  register(p: T): this { if (this.items.has(p.id)) throw new Error(`Provider „${p.id}“ ist bereits registriert`); this.items.set(p.id, p); return this }
  unregister(id: string): boolean { return this.items.delete(id) }
  get(id: string): T | undefined { return this.items.get(id) }
  list(): T[] { return [...this.items.values()] }
}
