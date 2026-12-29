/**
 * Direkte Cloud-KI (Versuchsbetrieb, vom Nutzer am 28.12.2026 freigegeben): Der Nutzer trägt seinen eigenen Claude-API-Schlüssel in der App ein.
 *  - Der Schlüssel liegt nur im sicheren Speicher (Android Keystore über `secureStore`), nie im App-Zustand, Export, Abgleich, Protokoll oder in der APK.
 *  - Modellwahl, Reihenfolge und Verbrauchszähler sind keine Geheimnisse und liegen in localStorage.
 */
import { secureGet, secureRemove, secureSet } from '../../secureStore'

export interface DirectModel { id: string; label: string; hint: string; usdIn: number; usdOut: number }
/** Preise in USD je 1 Mio. Tokens (Anthropic-Preisliste, Stand 10.12.2026) – nur für die Schätzung in den Einstellungen. */
export const DIRECT_MODELS: readonly DirectModel[] = [
  { id: 'claude-haiku-5-5', label: 'Haiku 5.5 – am schnellsten', hint: 'Voreinstellung', usdIn: 0.1, usdOut: 0.5 },
  { id: 'claude-sonnet-5-6', label: 'Sonnet 5.6 – gründlicher', hint: '', usdIn: 2, usdOut: 10 },
  { id: 'claude-opus-5-6', label: 'Opus 5.6 – am gründlichsten', hint: '', usdIn: 4, usdOut: 20 },
]
/** `fallback`: erst Gemma auf dem Gerät, Cloud nur wenn das nicht klappt. `always`: Cloud antwortet direkt (Gemma wird übersprungen). */
export type DirectUse = 'fallback' | 'always'
export interface DirectSettings { model: string; use: DirectUse }
export interface DirectUsage { month: string; requests: number; input: number; output: number; usd: number }

const KEY = 'anthropic-api-key', SETTINGS = 'james-direct-ai', USAGE = 'james-direct-ai-usage'
let key: string | null = null
const subs = new Set<() => void>()
const emit = () => subs.forEach(f => f())
export const subscribeDirect = (f: () => void): (() => void) => { subs.add(f); return () => { subs.delete(f) } }

const read = <T,>(k: string): Partial<T> => { try { const v = JSON.parse(localStorage.getItem(k) ?? '{}') as unknown; return v && typeof v === 'object' ? v as Partial<T> : {} } catch { return {} } }
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* Speicher voll oder gesperrt */ } }

export const directKey = (): string | null => key
export function directSettings(): DirectSettings {
  const r = read<DirectSettings>(SETTINGS)
  return { model: DIRECT_MODELS.some(m => m.id === r.model) ? r.model! : DIRECT_MODELS[0].id, use: r.use === 'always' ? 'always' : 'fallback' }
}
export function saveDirectSettings(p: Partial<DirectSettings>): void { write(SETTINGS, { ...directSettings(), ...p }); emit() }

export async function initDirect(): Promise<void> { try { key = await secureGet(KEY) } catch { key = null } emit() }
/** Prüft nur die Form; ob der Schlüssel gilt, zeigt der Verbindungstest. */
export function checkKey(raw: string): { ok: true; key: string } | { ok: false; error: string } {
  const k = raw.trim()
  if (!k) return { ok: false, error: 'Bitte einen API-Schlüssel einfügen.' }
  if (/^sk-ant-admin/.test(k)) return { ok: false, error: 'Das ist ein Admin-Schlüssel. Bitte einen normalen API-Schlüssel verwenden.' }
  if (!/^sk-ant-[\w-]{16,}$/.test(k)) return { ok: false, error: 'Das ist kein Claude-API-Schlüssel (er beginnt mit „sk-ant-“). Andere Anbieter werden hier noch nicht unterstützt.' }
  return { ok: true, key: k }
}
export async function saveDirectKey(k: string): Promise<void> { await secureSet(KEY, k); key = k; emit() }
export async function clearDirect(): Promise<void> {
  key = null
  try { localStorage.removeItem(SETTINGS); localStorage.removeItem(USAGE) } catch { /* ignorieren */ }
  emit(); await secureRemove(KEY)
}

const month = () => new Date().toISOString().slice(0, 7)
export function directUsage(): DirectUsage {
  const r = read<DirectUsage>(USAGE), n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
  return r.month === month() ? { month: month(), requests: n(r.requests), input: n(r.input), output: n(r.output), usd: n(r.usd) } : { month: month(), requests: 0, input: 0, output: 0, usd: 0 }
}
/** Abgerechnet wird, was tatsächlich geantwortet hat (Ausweichmodell nach Ablehnung kann abweichen) – unbekannte Modelle zählen mit dem Preis des gewählten. */
export function addDirectUsage(model: string, input: number, output: number): number {
  const m = DIRECT_MODELS.find(x => x.id === model) ?? DIRECT_MODELS.find(x => x.id === directSettings().model)!
  const usd = (input * m.usdIn + output * m.usdOut) / 1e6, u = directUsage()
  write(USAGE, { ...u, requests: u.requests + 1, input: u.input + input, output: u.output + output, usd: u.usd + usd })
  return usd
}
