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
import { buildSystemPrompt, parseModelOutput, resolveLlmAction, setSlotFoods, type LlmAction } from '../local/llmAction'
import { PLAN_WISH_TEXT, SEVERAL_TEXT, findNumbers, fold, hasPlanWish, isQuestion, slotIntentScope } from '../nlu'
import { toOutcome } from '../local/runner'
import { activeFile, loadSettings, modelHealth } from './config'
import { errorCode, errorText, isLocalModelSupported, plugin } from './bridge'
import { getHost } from './nativeEngine'
import { PERSONA_PROMPT } from '../persona'

type Cmds = Extract<IntentResult, { kind: 'commands' }>['commands']
type Opts = Extract<IntentResult, { kind: 'clarify' }>['options']
export const LOCAL_PROVIDER_ID = 'local-gemma3-1b'

/** Der Prompt enthält Schema, Beispiele je Aktionsgruppe und Mengen-Regel (Feld "amount") bereits kompakt (Kontext des 1B-Modells ist knapp). */
export const systemPrompt = (): string => buildSystemPrompt()

/** Wie `parseModelOutput`; bei update_shopping_list wird zusätzlich die bereinigte Menge ("amount") oben ausgewiesen. */
export function parseWithAmount(text: string): { ok: true; value: LlmAction; amount?: string } | { ok: false; error: string; refused?: string } {
  const p = parseModelOutput(text)
  if (!p.ok) return p
  const v = p.value
  if (v.type === 'update_shopping_list' && typeof v.amount === 'string') {
    const a = v.amount.replace(/[<>]/g, ' ').trim().slice(0, 24)
    return { ok: true, value: v, ...(a ? { amount: a } : {}) }
  }
  return p
}

/** Zahlenfelder (kcal, Gramm) müssen im Nutzertext vorkommen – das Modell darf keine Werte erfinden. Tages-Offsets/Deltas sind ausgenommen. */
/** Gezählte Zahlen eines Befehls (nie Tages-Offsets, Deltas, Portionsfaktoren oder Anzahl Tage): Kalorien, Makros, Gewicht, Zutatenmengen. */
function numericFields(a: LlmAction): number[] {
  const x = a as Record<string, unknown>, vals: number[] = []
  for (const k of ['kcal', 'protein_g', 'carbs_g', 'fat_g', 'kg']) if (typeof x[k] === 'number') vals.push(x[k] as number)
  if (typeof x.delta_kcal === 'number') vals.push(Math.abs(x.delta_kcal as number))
  if (Array.isArray(x.ingredients)) for (const i of x.ingredients) if (typeof (i as { grams?: unknown })?.grams === 'number') vals.push((i as { grams: number }).grams)
  if (a.type === 'multi') for (const s of a.actions) vals.push(...numericFields(s))
  return vals
}
/** Zahlenfelder müssen im Nutzertext vorkommen (Ziffern, Tausenderpunkte, Dezimalkomma oder Zahlwörter) – das Modell darf keine Werte erfinden. */
export function numbersGrounded(a: LlmAction, text: string): boolean {
  const vals = numericFields(a)
  if (!vals.length) return true
  const known = new Set<number>((text.replace(/(\d)[.\s](?=\d{3}\b)/g, '$1').match(/\d+(?:[.,]\d+)?/g) ?? []).map(n => Number(n.replace(',', '.'))))
  for (const n of findNumbers(fold(text))) known.add(n.value)
  return vals.every(v => known.has(v))
}

async function ensureLoaded(): Promise<void> {
  const host = getHost()
  // „error“: frisch laden statt host.recover() – dessen Zähler sperrt nach zwei Fehlversuchen dauerhaft bis zum App-Neustart
  if (host.state === 'idle' || host.state === 'disposed' || host.state === 'error') await host.load(activeFile())
  clearLocalRuntimeError()  // Modell ist geladen → alter Fehler (z. B. frühere Datei) gilt nicht mehr
}

const MAX_INTENT_CHARS = 500
const NOT_WHEN_NEGATED = new Set(['set_slot_foods', 'ensure_food_in_slot', 'update_calorie_target', 'update_macros', 'set_portion', 'add_meal', 'create_plan', 'regenerate_plan'])
const SERIES = new Set(['set_slot_foods', 'ensure_food_in_slot'])
/** Antwort → NluResult. Aktionen immer mit Bestätigung. */
export async function interpretLocal(text: string, state: AppState, today: string, signal?: AbortSignal): Promise<IntentResult> {
  if (text.length > MAX_INTENT_CHARS) return { kind: 'none' }   // lange Texte sprengen den Kontext des 1B-Modells
  try { await ensureLoaded() } catch (e) { noteLocalRuntimeError(e); throw e }
  const host = getHost()
  const messages: ChatMessage[] = [{ role: 'system', content: systemPrompt() }, { role: 'user', content: text }]
  for (let attempt = 0; attempt < 2; attempt++) {
    let out: { text: string }
    try { out = await host.run(messages, { maxTokens: 220, signal }) }
    catch (e) { if (e instanceof HostError && e.code === 'aborted') return { kind: 'none' }; noteLocalRuntimeError(e); throw e }
    const p = parseWithAmount(out.text)
    if (!p.ok && p.refused) return { kind: 'refuse', text: `${p.refused}\nEs wurde nichts geändert.` }
    if (!p.ok) { messages.push({ role: 'assistant', content: out.text.slice(0, 300) }, { role: 'user', content: `Ungültig: ${p.error} Antworte NUR mit einem JSON-Objekt für den Satz: ${text}` }); continue }
    if (!numbersGrounded(p.value, text)) { messages.push({ role: 'assistant', content: out.text.slice(0, 300) }, { role: 'user', content: `Ungültig: Zahlen müssen aus dem Satz stammen. Antworte NUR mit JSON für: ${text}` }); continue }
    // Der Vorschlag darf nie weiter reichen als der Satz: Frage/Verneinung → nichts, einzelner Tag → nur dieser Tag, mehrere Tage → Rückfrage
    // Nachgeplapperte Beispiel-Rückfrage aus dem Prompt („Was soll ich ändern?“) auf einen ausführlichen Satz hilft niemandem
    if (p.value.type === 'clarify' && /^was soll ich (genau )?(ändern|tun|machen)\s*\??$/i.test(p.value.question.trim()) && text.trim().split(/\s+/).length > 4) return { kind: 'none' }
    const v = p.value, scope = slotIntentScope(text, today), steps = v.type === 'multi' ? v.actions : [v]
    const series = steps.some(x => SERIES.has(x.type)), t = fold(text)
    if (steps.some(x => x.type === 'create_plan' || x.type === 'regenerate_plan') && hasPlanWish(text)) return { kind: 'clarify', question: PLAN_WISH_TEXT, options: [], notes: [] }
    if (scope.negated && steps.some(x => NOT_WHEN_NEGATED.has(x.type))) return { kind: 'none' }
    if (steps.some(x => x.type === 'remove_meal') && /\bnicht\b[^,.]*\b(entfern|losch|streich|weg|raus)|\bkein\w*\b[^,.]*\b(entfern|losch|streich)/.test(t)) return { kind: 'none' }
    if (scope.negated && !/\bkein\w* [^,.]*\bmehr\b|\bnicht mehr\b/.test(t) && steps.some(x => x.type === 'update_shopping_list' || x.type === 'set_eaten')) return { kind: 'none' }
    if (series && (isQuestion(text) || /\b(weg|weglassen|streich\w*|entfern\w*)\b/.test(t) || (scope.onlyDate && v.type !== 'set_slot_foods'))) return { kind: 'none' }
    if (series && scope.several) return { kind: 'clarify', question: SEVERAL_TEXT[scope.several], options: [], notes: [] }
    if (series && v.type === 'multi') return { kind: 'clarify', question: 'Das sind mehrere Wünsche auf einmal. Sag mir bitte zuerst nur die Änderung am Plan und danach den Rest.', options: [], notes: [] }
    // Zeitraum einer Serie wählt immer der Nutzer, nicht das Modell
    const resolved = v.type === 'set_slot_foods' ? setSlotFoods({ ...v, scope: undefined }, state, today, scope.onlyDate) : resolveLlmAction(v, state, today)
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

/** Reine Wissens-/Auskunftsfrage ohne Auftrag: Der lange Aktions-Prompt (größter Teil der Wartezeit) wird übersprungen, es folgt direkt die Antwort. */
export function isPureQuestion(text: string): boolean {
  const t = fold(text)
  return /^(was|wie|warum|wieso|weshalb|wann|wo|woher|welche\w*|ist|sind|hat|haben|gibt es|macht|hilft|enthalt|darf ich|kann ich|soll ich|sollte ich)\b/.test(t)
    && !/\b(trag\w*|eintragen|setz\w*|tausch\w*|ersetz\w*|loesch\w*|losch\w*|entfern\w*|streich\w*|andern?|andere (mein\w*|das|den|die|bitte)|plan(e|en)|erstell\w*|erhoh\w*|senk\w*|reduzier\w*|hinzu\w*|pack\w*|schreib\w*|nimm|nehm\w*|stell\w*|verdoppel\w*|halbier\w*|lass\w*|weg\w*|raus\w*|notier\w*|wechsel\w*|einkaufsliste|(nicht|kein\w*) (mag|moge)|mag (ich )?(nicht|kein\w*)|(mach|macht|gib) (mir|uns))\b/.test(t)
}

export class LocalModelIntentProvider implements IntentProvider {
  readonly id = LOCAL_PROVIDER_ID
  readonly kind = 'local-model' as const
  readonly sendsDataOffDevice = false
  async isAvailable(): Promise<boolean> {
    if (!isLocalModelSupported() || !loadSettings().enabled) return false
    try { return modelHealth(await plugin().status({ file: activeFile() })) === 'ok' } catch { return false }
  }
  async interpret(req: IntentRequest): Promise<IntentResult> { if (isPureQuestion(req.text)) return { kind: 'none' }; return interpretLocal(req.text, req.state, req.today, req.signal) }
}

// ---------------------------------------------------------------- Gespräch
const CHAT_SYSTEM = `${PERSONA_PROMPT}
Regeln: Nenne KEINE Zahlen zu Kalorien, Nährstoffen oder Mengen in Gramm – diese berechnet die App. Keine Diagnosen, keine Therapie, keine Aussagen zu Medikamenten oder Allergien (verweise auf Ärztin/Arzt). Wenn du etwas nicht sicher weißt, sag das.
Rezept- und Mahlzeitenideen: nenne nur Gerichte und Zutaten in Worten, ohne Mengen.`

/** Zahlen mit Nährwert-/Mengeneinheiten dürfen nicht aus dem Modell kommen. */
const NUMERIC = /(?:bedarf|tagesziel|kalorien\w*)\D{0,30}\d{3,}|\d+(?:[.,]\d+)?\s*(?:kilojoule|tassen?)|\d+(?:[.,]\d+)?\s*(?:kcal|kilokalorien|kalorien|kj|kg|g\b|gramm|mg|µg|mcg|ml|l\b|liter|el\b|tl\b|esslöffel|teelöffel|stück|prozent|%)|(?:kcal|kalorien|brennwert|eiweiß|kohlenhydrate|fett)\W{1,12}(?:ca\.?\s*)?\d|\b(?:ein|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|zwanzig|dreißig|vierzig|fünfzig|hundert|zweihundert|dreihundert|vierhundert|fünfhundert|sechshundert|tausend)\w*\s+(?:kcal|kalorien|kilokalorien|gramm)/i
/** Grenzen/Warnungen: Fiele so ein Satz weg, könnte der Rest das Gegenteil aussagen → ganze Antwort verwerfen. */
const LIMIT = /(?<![a-zäöüß])(nicht|kein\w*|nie|niemals|maximal|max\.|höchstens|mindestens|weniger|mehr als|(?<!(?:sind|ist|hat|haben|enthält|enthalten)\s)nur|nur(?!\s+(?:ca\.?\s*|etwa\s*|rund\s*)?\d+\s*(?:kcal|kalorien))|achtung|vorsicht|warnung|wichtig|schädlich\w*|ungesund\w*|gefährlich\w*|giftig\w*|bei(?!\s+(?:de[mrn]\s+|dein\w*\s+)?(?:muskelaufbau|abnehm\w*|sport\w*|training\w*|frühstück\w*|mittagessen|abendessen|kochen|zubereitung|einkauf\w*|bedarf|dir|uns)(?![a-zäöüß]))|genug|unter(?=\s+\d)|erlaubt|reich(?:t|en)|genüg\w*|\w*grenz\w*|begrenz\w*|beschränk\w*|vermeid\w*|zu viel)(?![a-zäöüß])/i
const FOLLOWS = /^(ansonsten|sonst|also|aber|dann|dadurch|damit|deshalb|daher|dies\w*|jedoch|allerdings|trotzdem)\b/i
export function guardChatText(t: string): { ok: boolean; text: string } {
  const text = t.trim()
  if (!text) return { ok: false, text: '' }
  if (NUMERIC.test(text)) {
    // Nur die Angaben entfernen, nicht die ganze Antwort: Klammern mit Mengen, Mengen am Anfang von Listenpunkten, danach Sätze mit Zahlen
    const refuse = (x: string) => NUMERIC.test(x) && LIMIT.test(x)
    const slim = text.replace(/\s*\([^()]*\)/g, x => NUMERIC.test(x) && !LIMIT.test(x) ? '' : x).replace(/^(\s*(?:[-*•]|\d+\.)\s*)(?:ca\.?\s*)?\d+(?:[.,]\d+)?\s*(?:g|gramm|ml|el|tl)\s+(?=[A-ZÄÖÜ])/gim, '$1')
    const isItem = (x: string) => /^\s*(?:[-*•]|\d+\.)\s/.test(x)
    const parts = slim.split(/(?<=(?<!^\s*\d+)[.!?])\s+(?=[A-ZÄÖÜ„*•-])|\n+/m).filter(x => x.trim())
    const drop = parts.map(x => NUMERIC.test(x))
    parts.forEach((x, i) => { if (i && drop[i - 1] && FOLLOWS.test(x.trim())) drop[i] = true })
    parts.forEach((x, i) => { if (/:\s*$/.test(x) && (i + 1 >= parts.length || drop[i + 1])) drop[i] = true })
    const keep = parts.filter((_, i) => !drop[i])
    const rest = parts.some(refuse) ? '' : keep.reduce((a, x, i) => a + (a ? (isItem(x) || isItem(keep[i - 1] ?? '') ? '\n' : ' ') : '') + x.trim(), '')
    if ((rest.match(/[a-zäöüß]{3,}/gi) ?? []).length >= 4) return { ok: true, text: rest }
  }
  if (NUMERIC.test(text)) return { ok: false, text: 'Konkrete Kalorien-, Nährwert- und Mengenangaben berechnet die Ernährungs-Engine der App, nicht das Sprachmodell. Frage z. B. „Wie viele Kalorien habe ich als Tagesziel?“ oder „Was fehlt im Plan?“.' }
  return { ok: true, text }
}

/** Grund, warum das lokale Modell gerade nicht genutzt wird (null = bereit). Für verständliche Hinweise im Chat. */
export async function localModelUnavailableReason(): Promise<string | null> {
  if (!isLocalModelSupported()) return 'Die lokale KI läuft nur in der Android-App.'
  if (!loadSettings().enabled) return 'Die lokale KI (Gemma 3 1B) ist ausgeschaltet. Einstellungen › Lokale KI: Modell herunterladen und einschalten.'
  try {
    const h = modelHealth(await plugin().status({ file: activeFile() }))
    if (h === 'missing') return 'Das Gemma-Modell ist noch nicht heruntergeladen. Einstellungen › Lokale KI › Modell herunterladen.'
    if (h === 'incomplete') return 'Der Modell-Download ist unvollständig. Einstellungen › Lokale KI › Download fortsetzen.'
    if (h === 'suspect') return 'Die Modelldatei ist zu klein und wahrscheinlich beschädigt. Einstellungen › Lokale KI › Löschen und neu laden.'
    return null
  } catch (e) { return `Lokale KI nicht erreichbar: ${errorText(e)}` }
}
/** Letzter Laufzeitfehler des lokalen Modells (Start/Inferenz) – macht „Modell nicht verfügbar“ ehrlich sichtbar. */
let lastRuntimeError: string | null = null
export const noteLocalRuntimeError = (e: unknown): void => { const cause = e instanceof HostError ? e.causeText : undefined, m = errorText(e); lastRuntimeError = (cause && !m.includes(cause) ? `${m} (${cause})` : m).slice(0, 300) }
export const clearLocalRuntimeError = (): void => { lastRuntimeError = null }

export type LocalLlmKind = 'active' | 'fallback' | 'unavailable'
export interface LocalLlmState { kind: LocalLlmKind; label: string; reason: string }
/** Dreistufiger Status: Lokales LLM aktiv / Regelbasierter Fallback (kein LLM-Betrieb möglich, z. B. Web) / Modell nicht verfügbar (Android, aber Datei fehlt/aus/Fehler). */
export async function localLlmState(): Promise<LocalLlmState> {
  if (!isLocalModelSupported()) return { kind: 'fallback', label: 'Regelbasierter Fallback', reason: 'Das lokale Sprachmodell läuft nur in der Android-App; hier antwortet die regelbasierte Erkennung (kein LLM).' }
  const why = await localModelUnavailableReason()
  if (why) return { kind: 'unavailable', label: 'Modell nicht verfügbar', reason: why }
  if (lastRuntimeError) return { kind: 'unavailable', label: 'Modell nicht verfügbar', reason: `Letzter Fehler des lokalen Modells: ${lastRuntimeError}` }
  return { kind: 'active', label: 'Lokales LLM aktiv', reason: 'Gemma 3 1B läuft auf dem Gerät (Start bei der ersten Anfrage); einfache Befehle erkennt zuerst die Regel-Erkennung.' }
}
export async function localModelReady(): Promise<boolean> { return new LocalModelIntentProvider().isAvailable() }

/** Freies Gespräch mit dem lokalen Modell. Wirft bei Fehlern (der Aufrufer fällt auf den regelbasierten Berater zurück). */
const MAX_CHAT_TOKENS = 150
/** Nur eine am Token-Limit abgebrochene Antwort glätten; Listen und vollständige Antworten bleiben unangetastet. */
export function trimCut(raw: string): string {
  const t = raw.trim()
  if (t.length < MAX_CHAT_TOKENS * 2 || !/\b(?:z\. ?B|d\. ?h|ca|bzw|inkl)\.$/.test(t) && /[.!?:)"“”]$/.test(t) && !/\n\s*\d+\.$/.test(t)) return t
  const at = t.lastIndexOf('\n') + 1, head = t.slice(0, at).trimEnd(), last = t.slice(at)
  if (/^\s*(?:[-*•]|\d+\.)\s*$/.test(last)) return head                       // leerer Listenpunkt
  if (/^\s*(?:[-*•]|\d+\.)\s/.test(last)) return `${t} …`
  // Satzende: Wort mit mindestens drei Buchstaben vor dem Zeichen (nicht „z. B.“, „20.11.“, „ca.“)
  const ends = [...last.matchAll(/[a-zäöüß]{3,}[)"“]?[.!?](?=\s)/gi)], end = ends.at(-1)
  return end ? t.slice(0, at + end.index + end[0].length) : `${t} …`
}
/**
 * Gesprächsverlauf für das Chat-Template von Gemma: strikt abwechselnd user/assistant, beginnend und endend mit user.
 * Kürzen MUSS vor dem Verwerfen führender Antworten passieren – sonst beginnt der gekürzte Verlauf mit „assistant“ und
 * LiteRT-LM bricht ab („Conversation roles must alternate …“, S23-Befund ab der vierten Nachricht).
 */
export function alternateRoles(history: { role: 'user' | 'assistant'; content: string }[], max = 5): { role: 'user' | 'assistant'; content: string }[] {
  const merged: { role: 'user' | 'assistant'; content: string }[] = []
  for (const m of history) { if (!m.content.trim()) continue; if (merged.at(-1)?.role === m.role) merged[merged.length - 1] = { ...m }; else merged.push({ ...m }) }
  while (merged.at(-1)?.role === 'assistant') merged.pop()
  const cut = merged.slice(-max)
  return cut[0]?.role === 'assistant' ? cut.slice(1) : cut
}
export async function chatLocal(history: { role: 'user' | 'assistant'; content: string }[], signal?: AbortSignal, facts = ''): Promise<string> {
  try { await ensureLoaded() } catch (e) { noteLocalRuntimeError(e); throw e }
  const msgs: ChatMessage[] = [{ role: 'system', content: facts ? `${CHAT_SYSTEM}\nÜber den Nutzer (nur bei Bedarf nutzen): ${facts}` : CHAT_SYSTEM }, ...alternateRoles(history).map((m, i, a) => ({ role: m.role, content: m.content.slice(0, i === a.length - 1 ? 600 : 400) }))]
  try { const r = guardChatText(trimCut((await getHost().run(msgs, { maxTokens: MAX_CHAT_TOKENS, signal })).text)).text; clearLocalRuntimeError(); return r }
  catch (e) { if (!(e instanceof HostError && e.code === 'aborted')) noteLocalRuntimeError(e); throw new Error(e instanceof HostError ? (e.causeText && !e.message.includes(e.causeText) ? `${e.message} (${e.causeText})` : e.message) : errorText(e)) }
}
export { errorCode }
