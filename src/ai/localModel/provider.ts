/**
 * Lokales Modell als `IntentProvider` (kind „local-model“) und lokaler Gesprächsmodus – alles auf dem Gerät, keine Datenübertragung.
 *
 * Verbindliche Grenzen:
 *  - Das Modell wählt nur eine ABSICHT aus dem festen Schema (src/ai/local/llmAction.ts, unverändert) bzw. formuliert Text. Es bestimmt
 *    keine Nährwerte: Zahlen in freien Antworten werden verworfen (`guardChatText`), Berechnungen macht allein die Ernährungs-Engine.
 *  - Jede erkannte Aktion wird mit `confirm: true` weitergegeben → immer Vorschau und ausdrückliche Bestätigung, danach prüft die
 *    Action Engine erneut (Klassen A/B/C, Grenzen, Undo). Es gibt keine zweite Action Engine und kein zweites Chat-System.
 *  - Allergien/Medizin: Das Prompt-Schema kennt dafür nur „none“; die Regel-Erkennung (Tier 0) läuft vorher und lehnt Klasse C ab.
 */
import type { AppState } from '../../domain/types'
import type { IntentProvider, IntentRequest, IntentResult } from '../providers'
import { HostError, type ChatMessage } from '../local/host'
import { buildSystemPrompt, llmActionSchema, parseModelOutput, resolveLlmAction, type LlmAction } from '../local/llmAction'
import { toOutcome } from '../local/runner'
import { MODEL, loadSettings, modelHealth } from './config'
import { errorCode, errorText, isLocalModelSupported, plugin } from './bridge'
import { getHost } from './nativeEngine'

type Cmds = Extract<IntentResult, { kind: 'commands' }>['commands']
type Opts = Extract<IntentResult, { kind: 'clarify' }>['options']
export const LOCAL_PROVIDER_ID = 'local-gemma3-1b'

const EXTRA_PROMPT = `
Weitere Beispiele (Mengen gehören in das Feld "amount", nie in "name"):
"Setz bitte 500 g Hähnchenbrust auf die Einkaufsliste." -> {"type":"update_shopping_list","op":"add","name":"Hähnchenbrust","amount":"500 g"}
"Ich mag keinen Fisch mehr." -> {"type":"update_food_preferences","food_name":"Fisch","preference":"excluded"}
"Ich möchte morgen etwas anderes zum Abendessen." -> {"type":"swap_meal_request","slot":"abend","day_offset":1}`

export const systemPrompt = (): string => buildSystemPrompt() + '\n' + EXTRA_PROMPT

/** Wie `parseModelOutput`, erlaubt zusätzlich das Feld "amount" (kurze Menge) bei update_shopping_list. */
export function parseWithAmount(text: string): { ok: true; value: LlmAction; amount?: string } | { ok: false; error: string } {
  const plain = parseModelOutput(text)
  if (plain.ok) return plain
  let t = (text ?? '').trim()
  const fence = t.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i); if (fence) t = fence[1].trim()
  try {
    const raw = JSON.parse(t) as Record<string, unknown>
    if (raw && typeof raw === 'object' && !Array.isArray(raw) && raw.type === 'update_shopping_list' && typeof raw.amount === 'string') {
      const { amount, ...rest } = raw
      const r = llmActionSchema.safeParse(rest)
      const a = String(amount).replace(/[<>]/g, ' ').trim().slice(0, 24)
      if (r.success) return { ok: true, value: r.data, ...(a ? { amount: a } : {}) }
    }
  } catch { /* fällt auf den Parserfehler zurück */ }
  return plain
}

/** Zahlenfelder (kcal, Gramm) müssen im Nutzertext vorkommen – das Modell darf keine Werte erfinden. Tages-Offsets/Deltas sind ausgenommen. */
const WORDS: Record<string, number> = { ein: 1, eine: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, zwanzig: 20, dreißig: 30, vierzig: 40, fünfzig: 50, hundert: 100, tausend: 1000 }
export function numbersGrounded(a: LlmAction, text: string): boolean {
  const vals: number[] = []
  const x = a as Record<string, unknown>
  for (const k of ['kcal', 'protein_g', 'carbs_g', 'fat_g']) if (typeof x[k] === 'number') vals.push(x[k] as number)
  if (!vals.length) return true
  const digits = new Set<number>((text.replace(/(\d)[.\s](?=\d{3}\b)/g, '$1').match(/\d+(?:[.,]\d+)?/g) ?? []).map(n => Number(n.replace(',', '.'))))
  const lower = text.toLowerCase()
  const hasWord = Object.keys(WORDS).some(w => lower.includes(w))
  return vals.every(v => digits.has(v) || (hasWord && v % 50 === 0))   // ausgeschriebene Zahlen („dreitausend“) nur grob prüfbar
}

async function ensureLoaded(): Promise<void> {
  const host = getHost()
  if (host.state === 'idle' || host.state === 'disposed') await host.load(MODEL.file)
}

/** Antwort → NluResult. Aktionen immer mit Bestätigung. */
export async function interpretLocal(text: string, state: AppState, today: string, signal?: AbortSignal): Promise<IntentResult> {
  await ensureLoaded()
  const host = getHost()
  const messages: ChatMessage[] = [{ role: 'system', content: systemPrompt() }, { role: 'user', content: text }]
  for (let attempt = 0; attempt < 2; attempt++) {
    let out: { text: string }
    try { out = await host.run(messages, { maxTokens: 160, signal }) }
    catch (e) { if (e instanceof HostError && e.code === 'aborted') return { kind: 'none' }; throw e }
    const p = parseWithAmount(out.text)
    if (!p.ok) { messages.push({ role: 'assistant', content: out.text.slice(0, 300) }, { role: 'user', content: `Ungültig: ${p.error} Antworte NUR mit einem JSON-Objekt für den Satz: ${text}` }); continue }
    if (!numbersGrounded(p.value, text)) { messages.push({ role: 'assistant', content: out.text.slice(0, 300) }, { role: 'user', content: `Ungültig: Zahlen müssen aus dem Satz stammen. Antworte NUR mit JSON für: ${text}` }); continue }
    const resolved = resolveLlmAction(p.value, state, today)
    if (p.amount && resolved.kind === 'commands') for (const c of resolved.commands) if (c.type === 'update_shopping_list') (c as Record<string, unknown>).amount = p.amount
    const o = toOutcome(resolved, state, today)
    switch (o.kind) {
      case 'commands': return { kind: 'commands', commands: o.commands as Cmds, notes: [...o.notes, 'Vom lokalen Modell erkannt (Gemma 3 1B, auf dem Gerät).'], confirm: true }
      case 'clarify': return { kind: 'clarify', question: o.question, options: o.options as Opts, notes: [] }
      case 'rejected': return { kind: 'refuse', text: `${o.reason}\nEs wurde nichts geändert.` }
      case 'undo': case 'none': case 'failed': return { kind: 'none' }
    }
  }
  return { kind: 'none' }
}

export class LocalModelIntentProvider implements IntentProvider {
  readonly id = LOCAL_PROVIDER_ID
  readonly kind = 'local-model' as const
  readonly sendsDataOffDevice = false
  async isAvailable(): Promise<boolean> {
    if (!isLocalModelSupported() || !loadSettings().enabled) return false
    try { return modelHealth(await plugin().status({ file: MODEL.file })) === 'ok' } catch { return false }
  }
  interpret(req: IntentRequest): Promise<IntentResult> { return interpretLocal(req.text, req.state, req.today, req.signal) }
}

// ---------------------------------------------------------------- Gespräch
const CHAT_SYSTEM = `Du bist ein freundlicher deutschsprachiger Ernährungs-Assistent in einer App. Antworte kurz (höchstens 4 Sätze) und praktisch.
Regeln: Nenne KEINE Zahlen zu Kalorien, Nährstoffen oder Mengen in Gramm – diese berechnet die App. Keine Diagnosen, keine Therapie, keine Aussagen zu Medikamenten oder Allergien (verweise auf Ärztin/Arzt). Wenn du etwas nicht sicher weißt, sag das.
Rezept- und Mahlzeitenideen: nenne nur Gerichte und Zutaten in Worten, ohne Mengen.`

/** Zahlen mit Nährwert-/Mengeneinheiten dürfen nicht aus dem Modell kommen. */
const NUMERIC = /\d+(?:[.,]\d+)?\s*(?:kcal|kilokalorien|kalorien|kj|kg|g\b|gramm|mg|µg|mcg|ml|l\b|liter|el\b|tl\b|esslöffel|teelöffel|stück|prozent|%)|(?:kcal|kalorien|brennwert|eiweiß|kohlenhydrate|fett)\W{1,12}(?:ca\.?\s*)?\d|\b(?:ein|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|zwanzig|dreißig|vierzig|fünfzig|hundert|zweihundert|dreihundert|vierhundert|fünfhundert|sechshundert|tausend)\w*\s+(?:kcal|kalorien|kilokalorien|gramm)/i
export function guardChatText(t: string): { ok: boolean; text: string } {
  const text = t.trim()
  if (!text) return { ok: false, text: '' }
  if (NUMERIC.test(text)) return { ok: false, text: 'Konkrete Kalorien-, Nährwert- und Mengenangaben berechnet die Ernährungs-Engine der App, nicht das Sprachmodell. Frage z. B. „Wie viele Kalorien habe ich als Tagesziel?“ oder „Was fehlt im Plan?“.' }
  return { ok: true, text }
}

/** Grund, warum das lokale Modell gerade nicht genutzt wird (null = bereit). Für verständliche Hinweise im Chat. */
export async function localModelUnavailableReason(): Promise<string | null> {
  if (!isLocalModelSupported()) return 'Die lokale KI läuft nur in der Android-App.'
  if (!loadSettings().enabled) return 'Die lokale KI (Gemma 3 1B) ist ausgeschaltet. Einstellungen › Lokale KI: Modell herunterladen und einschalten.'
  try {
    const h = modelHealth(await plugin().status({ file: MODEL.file }))
    if (h === 'missing') return 'Das Gemma-Modell ist noch nicht heruntergeladen. Einstellungen › Lokale KI › Modell herunterladen.'
    if (h === 'incomplete') return 'Der Modell-Download ist unvollständig. Einstellungen › Lokale KI › Download fortsetzen.'
    if (h === 'suspect') return 'Die Modelldatei ist zu klein und wahrscheinlich beschädigt. Einstellungen › Lokale KI › Löschen und neu laden.'
    return null
  } catch (e) { return `Lokale KI nicht erreichbar: ${errorText(e)}` }
}
export async function localModelReady(): Promise<boolean> { return new LocalModelIntentProvider().isAvailable() }

/** Freies Gespräch mit dem lokalen Modell. Wirft bei Fehlern (der Aufrufer fällt auf den regelbasierten Berater zurück). */
export async function chatLocal(history: { role: 'user' | 'assistant'; content: string }[], signal?: AbortSignal): Promise<string> {
  await ensureLoaded()
  const msgs: ChatMessage[] = [{ role: 'system', content: CHAT_SYSTEM }, ...history.slice(-6).map(m => ({ role: m.role, content: m.content.slice(0, 600) }))]
  try { return guardChatText((await getHost().run(msgs, { maxTokens: 220, signal })).text).text }
  catch (e) { throw new Error(e instanceof HostError ? e.message : errorText(e)) }
}
export { errorCode }
