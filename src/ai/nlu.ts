/**
 * Tier-0-Befehlserkennung (Deutsch): deterministisch, ohne Modell, offline, vollständig testbar.
 * Wandelt Text (auch Spracheingabe nach STT) in Aktionsvorschläge um. Versteht Zahlwörter, Einheiten, Zeitbezug,
 * Mehrfachaktionen; bei fehlenden Angaben wird nachgefragt – es wird NICHT geraten.
 * Unscharfe Sprache, die hier nicht erkannt wird, bleibt für Tier 1/2 (lokales LLM / Cloud) liegen.
 */
import { ackKind } from './persona'
import type { AppState, MealSlot, Style } from '../domain/types'
import { SLOT_LABEL, STYLE_LABEL } from '../domain/types'
import { alternativesFor, buildContext, targetFor } from '../domain/planner'
import { kcalTarget, mealMacros } from '../domain/nutrition'
import { DEFAULT_FASTING, WINDOW_MAX, WINDOW_MIN, withFasting } from '../domain/fasting'
import { profileCommands } from './profileCommands'
import { findFood } from './actions'
import { ensureFoodInSlot, foodFamily, foodFor, setSlotFoods, spokenFood } from './local/llmAction'   // zirkulär, aber nur zur Laufzeit in Funktionen genutzt

export type Command = Record<string, unknown> & { type: string }
export interface Option { label: string; commands: Command[] }
export type Pending = { intent: 'calorie_value'; scope: 'today' | 'date' | 'permanent'; date?: string; relative?: -1 | 1 } | { intent: 'food_per100'; name: string; vals: { kcal: number; protein: number; carbs: number; fat: number } } | { intent: 'slot_amounts'; slot: MealSlot; date: string; names: string[] }
export type NluResult =
  | { kind: 'commands'; commands: Command[]; notes: string[]; /** Persönliche Angabe: erst nach ausdrücklicher Bestätigung speichern */ confirm?: boolean }
  | { kind: 'clarify'; question: string; options: Option[]; pending?: Pending; notes: string[]; commands?: Command[] }
  | { kind: 'refuse'; text: string }
  | { kind: 'undo' }
  | { kind: 'none' }

// ---------------------------------------------------------------- Normalisierung
export const fold = (s: string) => s.toLowerCase().replace(/ß/g, 'ss').replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/[„“"'’`]/g, '').replace(/\s+/g, ' ').trim()

/** Mengen vereinheitlichen: „1.5 Bananen“ → „1,5“, „1.500 g“ → „1500“, „anderthalb“, „½“, „einen halben Liter“. Datumsangaben („1.5.“, „am 20.11 zum …“) bleiben. */
export const normAmounts = (s: string): string => s
  .replace(/(\d)\s?½/g, '$1,5').replace(/½/g, '0,5').replace(/¼/g, '0,25').replace(/¾/g, '0,75')
  .replace(/\b(\d{1,3})\.(\d{3})(?![\d.,])/g, '$1$2')
  // Punkt als Komma nur vor einer Einheit oder einem zählbaren Lebensmittel mit üblicher Bruchzahl; „20.11 Frühstück“ ist ein Datum
  .replace(/(?<!\b(?:am|vom|ab|den|dem|bis|zum|seit)\s)(?<![\d.,])(\d{1,3})\.(\d{1,2})(?=\s?(?:kg|kilo\w*|g|gramm|ml|milliliter|cl|l|liter)(?![a-zäöüß]))/gi, '$1,$2')
  .replace(/(?<!\b(?:am|vom|ab|den|dem|bis|zum|seit)\s)(?<![\d.,])(\d{1,2})\.(5|25|50|75)(?=\s(?:ei(?:er\w*)?\b|banane|[aä]pfel|birne|kiwi|tomate|karotte|m[oö]hre|gurke|paprika|avocado|zwiebel|kartoffel|zitrone|orange|mango|br[oö]tchen|brot|scheibe|portion|st[uü]ck))/gi, '$1,$2')
  .replace(/\b(?:anderthalb|eineinhalb)\b/gi, '1,5').replace(/\bzweieinhalb\b/gi, '2,5').replace(/\bdreieinhalb\b/gi, '3,5')
  .replace(/\b(?:(?:ein|eine|einen)\s+)?halbe[nrs]?(?=\s+[a-zäöü])/gi, '0,5').replace(/\b(?:(?:ein|einen)\s+)?viertel\s?(?=liter)/gi, '0,25 ')

const ONES: Record<string, number> = { null: 0, ein: 1, eins: 1, eine: 1, einen: 1, einem: 1, einer: 1, zwei: 2, drei: 3, vier: 4, funf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwolf: 12, dreizehn: 13, vierzehn: 14, funfzehn: 15, sechzehn: 16, siebzehn: 17, achtzehn: 18, neunzehn: 19 }
const TENS: Record<string, number> = { zwanzig: 20, dreissig: 30, vierzig: 40, funfzig: 50, sechzig: 60, siebzig: 70, achtzig: 80, neunzig: 90 }

/** Deutsches Zahlwort (gefaltet, ohne Umlaute) → Zahl; null, wenn kein vollständiges Zahlwort. Bis 99.999. */
export function wordToNumber(w: string): number | null {
  if (!w) return null
  if (w in ONES) return ONES[w]
  if (w in TENS) return TENS[w]
  const u = w.match(/^(.+)und(zwanzig|dreissig|vierzig|funfzig|sechzig|siebzig|achtzig|neunzig)$/)
  if (u && u[1] in ONES && ONES[u[1]] >= 1 && ONES[u[1]] <= 9) return ONES[u[1]] + TENS[u[2]]
  const t = w.indexOf('tausend')
  if (t >= 0) {
    const left = t === 0 ? 1 : wordToNumber(w.slice(0, t)), right = w.slice(t + 7)
    if (left === null || left < 1 || left > 99) return null
    const r = right ? wordToNumber(right) : 0
    return r === null || r >= 1000 ? null : left * 1000 + r
  }
  const h = w.indexOf('hundert')
  if (h >= 0) {
    const left = h === 0 ? 1 : wordToNumber(w.slice(0, h)), right = w.slice(h + 7)
    if (left === null || left < 1 || left > 9) return null
    const r = right ? wordToNumber(right) : 0
    return r === null || r >= 100 ? null : left * 100 + r
  }
  return null
}

export interface Num { value: number; start: number; end: number; raw: string }
/** Alle Zahlen im (gefalteten) Text: „4.000“, „4000“, „3,5“, „viertausend“, „dreitausend fünfhundert“. */
export function findNumbers(text: string): Num[] {
  const out: Num[] = []
  const rx = /\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?|[a-z]+/g
  let m: RegExpExecArray | null
  const toks: { s: string; i: number }[] = []
  while ((m = rx.exec(text))) toks.push({ s: m[0], i: m.index })
  for (let k = 0; k < toks.length; k++) {
    const { s, i } = toks[k]
    if (/^\d/.test(s)) {
      const v = /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s) ? Number(s.replace(/\./g, '').replace(',', '.')) : Number(s.replace(',', '.'))
      if (Number.isFinite(v)) out.push({ value: v, start: i, end: i + s.length, raw: s })
      continue
    }
    let v = wordToNumber(s)
    if (v === null) continue
    let end = i + s.length, used = 1
    const nx = toks[k + 1]
    // „dreitausend fünfhundert“ / „zwei tausend“ / „zwei hundert“
    if (nx && !/^\d/.test(nx.s)) {
      const n2 = wordToNumber(nx.s)
      if (n2 !== null && v % 1000 === 0 && v >= 1000 && n2 < 1000) { v += n2; end = nx.i + nx.s.length; used = 2 }
      // Spracheingabe trennt „hundert fünfzig“ = 150
      else if (n2 !== null && v % 100 === 0 && v >= 100 && v < 1000 && n2 >= 10 && n2 < 100) { v += n2; end = nx.i + nx.s.length; used = 2 }
      else if (n2 !== null && nx.s === 'tausend' && v < 100) { v *= 1000; end = nx.i + nx.s.length; used = 2 }
      else if (n2 !== null && nx.s === 'hundert' && v < 10) { v *= 100; end = nx.i + nx.s.length; used = 2 }
    }
    out.push({ value: v, start: i, end, raw: text.slice(i, end) }); k += used - 1
  }
  return out
}

// ---------------------------------------------------------------- Zeitbezug
const WEEKDAYS = ['sonntag', 'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag']
const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const MONTHS = ['januar', 'februar', 'marz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember']

export interface When { kind: 'today' | 'date' | 'permanent' | 'none'; date?: string }
export function parseWhen(t: string, today: string): When {
  if (/\b(dauerhaft|ab jetzt|ab sofort|immer|standardmassig|generell|grundsatzlich|permanent|langfristig|fur immer|im profil)\b/.test(t)) return { kind: 'permanent' }
  if (/\buebermorgen\b|\bubermorgen\b/.test(t)) return { kind: 'date', date: addDays(today, 2) }
  if (/\bmorgen\b/.test(t) && !/guten morgen/.test(t)) return { kind: 'date', date: addDays(today, 1) }
  if (/\bgestern\b/.test(t)) return { kind: 'date', date: addDays(today, -1) }
  if (/\bheute\b|\bheut\b/.test(t)) return { kind: 'today' }
  const dm = t.match(/\b(\d{1,2})\.\s?(\d{1,2})?\.?\s?(januar|februar|marz|april|mai|juni|juli|august|september|oktober|november|dezember)?(?:\s?(20[2-9]\d)\b(?!\s?(?:kcal|kalorien|g\b|gramm|ml|schritte)))?/)
  if (dm && (dm[3] || dm[2])) {
    const y = Number(dm[4] ?? today.slice(0, 4)), mon = dm[3] ? MONTHS.indexOf(dm[3]) + 1 : Number(dm[2])
    if (mon >= 1 && mon <= 12) {
      const iso = (yr: number) => `${yr}-${String(mon).padStart(2, '0')}-${String(Number(dm[1])).padStart(2, '0')}`
      // Ohne Jahresangabe das nächstliegende Jahr: am 28.12. ist „5. Januar“ der kommende, am 2.1. ist „31.12.“ der vergangene
      // Vergangenes („Gewichtseintrag vom 1.5.“, „am 1.5. gegessen“) meint immer das letzte solche Datum
      if (!dm[4] && /\b(gegessen|gefruhstuckt|gewichtseintrag\w*|gewogen|wog)\b/.test(t)) return { kind: 'date', date: iso(iso(y) > today ? y - 1 : y) }
      const off = dm[4] ? 0 : (Date.parse(iso(y)) - Date.parse(today)) / 86_400_000
      return { kind: 'date', date: iso(off < -180 ? y + 1 : off > 330 ? y - 1 : y) }
    }
  }
  const wd = WEEKDAYS.find(d => new RegExp(`\\b(am |nachsten |kommenden )?${d}\\b`).test(t))
  if (wd) { const cur = new Date(today + 'T00:00:00Z').getUTCDay(); let diff = (WEEKDAYS.indexOf(wd) - cur + 7) % 7; if (diff === 0) diff = 7; return { kind: 'date', date: addDays(today, diff) } }
  return { kind: 'none' }
}

const STRONG_RECUR = /\b(jeden tag|taglich|taeglich|standardmassig|standardmaessig|immer|dauerhaft|jeden morgen|jeden mittag|jeden abend|alle tage)\b/
const DAY_RX = /\b(heute|morgen|ubermorgen|gestern|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|\d{1,2}\.\s?(?:\d{1,2}\b\.?|januar|februar|marz|april|mai|juni|juli|august|september|oktober|november|dezember))/g
/**
 * Reichweite eines Satzes „… Lebensmittel zum Slot“. Gilt für Regeln UND lokales Modell (dessen Vorschlag darf nicht weiter reichen als der Satz).
 * `several`: mehrere Tage/Zeitraum/Ausnahme oder mehrere Mahlzeiten genannt – nie still auf eine Auswahl kürzen, sondern nachfragen.
 */
export function slotIntentScope(raw: string, today: string): { negated: boolean; onlyDate?: string; several?: 'tage' | 'mahlzeiten' } {
  const WD = 'montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag'
  const t = fold(normAmounts(raw)).replace(/\bheute (morgen|fruh)\b/g, 'heute').replace(new RegExp(`\\b(${WD}) (morgen|fruh)\\b`, 'g'), '$1')
    .replace(new RegExp(`\\b(heute|morgen|ubermorgen|${WD}) (vormittag|nachmittag|mittag|abend)\\b(?! und| oder|,)`, 'g'), '$1').replace(/\b(vor|nach)mittags?\b/g, ' ')
    .replace(/\b\d+,\d+\b/g, ' ').replace(/\b\d+[.,]\d+ ?(kg|g|gramm|kilo|l|liter|ml|eier\w*|stuck|scheiben?|portion\w*)\b/g, ' ').replace(/\b(\d+|ein|eine|zwei|drei|vier|funf) bis (\d+|zwei|drei|vier|funf|sechs)\b(?!\.)/g, ' ')
  const negated = /\b(nicht|kein|keine|keinen|keiner|nie|niemals)\b/.test(t.replace(/\bnicht (mehr|weniger) als\b/g, ' '))
  const strong = STRONG_RECUR.test(t) && !/\bnur (?:fur )?(heute|morgen|ubermorgen|am \w+tag)\b/.test(t)
  const rest = t.replace(new RegExp(STRONG_RECUR.source, 'g'), ' ')
  // Direkt nebeneinander stehende Bezeichnungen desselben Tages („Montag, den 23.11.“, „heute, Montag“) zählen einmal – „heute und Montag“ sind zwei Tage
  const found = [...new Set((rest.match(DAY_RX) ?? []).map(x => x.trim()))], isWd = (x: string) => WEEKDAYS.includes(x), q = (x: string) => x.replace(/[.]/g, '\\.')
  const wdOf = (x: string) => { const w = parseWhen(x, today), d = w.kind === 'today' ? today : w.date; return d ? new Date(d + 'T00:00:00Z').getUTCDay() : -1 }
  const beside = (x: string, y: string) => new RegExp(`\\b${x},? (?:den |dem |der |also )?${q(y)}|${q(y)},? (?:also |ein |dem |den )?${x}\\b`).test(rest)
  const days = new Set(found.filter(x => !isWd(x) || !found.some(y => !isWd(y) && wdOf(y) === WEEKDAYS.indexOf(x) && beside(x, y))))
  const slots = [/fruhstuck/, /mittag/, /abend/, /snack|zwischenmahlzeit/].filter(x => x.test(rest)).length
  const times = new Set([...fold(raw).matchAll(new RegExp(`\\b(?:heute|morgen|ubermorgen|${WD}) (mittag|abend)\\b`, 'g'))].map(m => m[1]))
  if (slots > 1 || times.size > 1) return { negated, several: 'mahlzeiten' }
  if (days.size > 1 || (/\b(ausser|bis)\b/.test(rest) && days.size) || /\b(jeden|jede|alle|immer) (montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag)|\b(montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag)s\b|\bwochenende/.test(t) || /\bab (?:dem |ubermorgen|morgen|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|\d)/.test(rest) || (!strong && /\bab heute\b/.test(rest))) return { negated, several: 'tage' }
  if (strong) return { negated }
  const w = parseWhen(rest, today)
  return w.kind === 'today' ? { negated, onlyDate: today } : w.kind === 'date' && w.date ? { negated, onlyDate: w.date } : { negated }
}
export const SEVERAL_TEXT = {
  tage: 'Das betrifft mehrere bestimmte Tage. Ich kann es für einen einzelnen Tag, die nächsten 7 Tage oder den ganzen Plan eintragen. Nenne mir bitte einen Tag nach dem anderen oder sag „jeden Tag“.',
  mahlzeiten: 'Du hast mehrere Mahlzeiten genannt. Damit nichts durcheinandergerät: Sag mir bitte eine Mahlzeit nach der anderen, z. B. zuerst nur das Frühstück.',
} as const
/** Frage/Meinungsfrage statt Auftrag? („Kannst du … eintragen?“ ist ein Auftrag, „Kannst du mir sagen, ob …“ nicht.) */
export function isQuestion(raw: string): boolean {
  const t = fold(raw), order = /\b(trag\w*|eintragen|einplanen|anpassen|hinzufugen|aufnehmen)\b/.test(t)
  if (/\b(ob ich|meinst du|findest du|soll(te)? ich|ich sollte|kann ich|darf ich)\b/.test(t) && !/^(bitte )?trag/.test(t)) return true
  if (/^(ist|sind|ware|waere|wie|wann|wo|ob|warum|was|welche|lohnt|macht|hilft|bringt)\b/.test(t)) return true
  if (/^(kannst|konntest|wurdest) du\b/.test(t)) return !order
  return /\?\s*$/.test(t) && !order
}

// ---------------------------------------------------------------- Hilfen
const SLOT_WORDS: [RegExp, MealSlot][] = [[/fruhstuck|morgenessen/, 'fruehstueck'], [/mittag/, 'mittag'], [/abend/, 'abend'], [/snack|zwischenmahlzeit|zwischenmahlzeiten/, 'snack']]
const firstSlot = (t: string): MealSlot | undefined => SLOT_WORDS.map(([rx, x]) => ({ at: t.search(rx), x })).filter(m => m.at >= 0).sort((a, b) => a.at - b.at)[0]?.x
/** Mahlzeit eines Befehls: nach „sondern“ bzw. dem Befehlswort und vor einem Nebensatz („Zum Frühstück hatte ich viel, halbiere das Abendessen“); sonst die zuerst genannte. */
const slotOf = (t: string): MealSlot | undefined => {
  const u = /\bnicht\b.*\bsondern\b/.test(t) ? t.slice(t.lastIndexOf('sondern')) : t
  const cmd = u.match(/\b(?:halbiere|verdopp(?:le|ele)|loesche|losche|entferne|streiche|tausche|ersetze)\b(.*)$/)?.[1].split(/\b(?:weil|da|denn|wegen|gegen|durch)\b/)[0]
  return (cmd && firstSlot(cmd)) || firstSlot(u) || firstSlot(t)
}
/** Nur beim Eintragen: „heute Abend als Snack …“ meint den Snack. Bei anderen Befehlen gilt die zuerst genannte Mahlzeit (Nebensätze wie „weil ich zum Abendessen eingeladen bin“). */
const entrySlotOf = (t: string): MealSlot | undefined => slotOf(t.match(/\b(?:zum|als|beim) (fruhstuck|mittagessen|abendessen|snack|zwischenmahlzeit)/)?.[1] ?? t)
const DIETS: [RegExp, Style][] = [[/\bvegan\w*/, 'vegan'], [/vegetari\w*/, 'vegetarisch'], [/pescetari\w*|pesco/, 'pescetarisch'], [/flexitari\w*/, 'flexitarisch'], [/carnivor\w*|fleischfresser/, 'carnivore'], [/\bketo\w*/, 'keto'], [/low ?carb\w*/, 'lowcarb'], [/high ?protein|eiweissreich\w*/, 'highprotein'], [/paleo\w*|steinzeit\w*/, 'paleo'], [/mediterran\w*/, 'mediterran'], [/basisch\w*|alkalisch\w*/, 'basisch'], [/mischkost|ausgewogen\w*/, 'mischkost']]
const fmt = (n: number) => n.toLocaleString('de-DE')
const near = (nums: Num[], at: number, dir: 'after' | 'any' = 'any', max = 40): Num | undefined => nums.filter(n => (dir === 'after' ? n.start >= at : true) && Math.abs(n.start - at) <= max).sort((a, b) => Math.abs(a.start - at) - Math.abs(b.start - at))[0]

export interface NluInput { state: AppState; today: string; /** Satz endete mit „?“ (geht beim Zerlegen verloren) */ asked?: boolean }

const REFUSE_ALLERGY = 'Allergien und Unverträglichkeiten kann ich nicht ändern – das ist aus Sicherheitsgründen nur manuell möglich (Einstellungen → Allergien & Unverträglichkeiten). Ich halte sie bei jedem Vorschlag verbindlich ein.'
const REFUSE_MEDICAL = 'Dazu kann ich keine medizinische Einschätzung geben und keine Diagnosen oder Behandlungsentscheidungen treffen. Bitte sprich das mit Ärztin/Arzt oder einer Ernährungsfachkraft ab. Ich kann dir bei Planung und Nährwerten helfen.'

// ---------------------------------------------------------------- Klauseln
const VERBS = '(?:aendere|andere|setze|erhohe|erhoehe|senke|reduziere|verringere|tausche|ersetze|wechsle|loesche|losche|halbiere|verdopple|verdoppele|entferne|streiche|fuge|fuege|erstelle|plane|berechne|stelle|trage|hake|schliesse|bevorzuge|aktiviere|deaktiviere|mach|mache|ich (?:moechte|mochte|will|esse|wiege|bin|mag)|mein (?:zielgewicht|gewicht|kalorienziel|proteinziel|eiweissziel|fettziel))'
export function splitClauses(raw: string): string[] {
  const t = fold(raw).replace(/\s+/g, ' ')
  const parts: string[] = []
  let cur = ''
  for (const piece of t.split(/(?<=[.!?;])\s+|\s*(?:,(?!\d)|(?<!\d),)\s*|\s+(?=und (?:dann )?(?:bitte )?(?:auch )?(?:noch )?(?:\w+ )?)/)) {
    const m = piece.match(/^(?:und|sowie|ausserdem|dann)\s+(?:dann\s+)?(.*)$/)
    const body = m ? m[1] : piece
    if (!cur) { cur = body; continue }
    // an „und/Komma“ nur trennen, wenn danach eine neue Absicht (Verb) beginnt
    if (new RegExp(`^(?:bitte\\s+)?${VERBS}\\b`).test(body) || (m && /^(?:ich|mein|die|das|den)\b/.test(body) && new RegExp(VERBS).test(body))) { parts.push(cur); cur = body } else cur = `${cur} ${m ? 'und ' : ''}${body}`.trim()
  }
  if (cur) parts.push(cur)
  return parts.map(p => p.replace(/[.!?]+$/, '').trim()).filter(Boolean)
}

const realDate = (iso: string) => { const d = new Date(`${iso}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso }
/** Wörter, die zu einem reinen Planauftrag gehören. Alles andere kann ein Wunsch sein („Zöliakie“, „halal“, „lass Milch weg“), den ein neuer Plan übergehen würde. */
const PLAN_WORDS = new Set('bitte danke hallo hi hey moin servus guten tag abend james mir uns mich ich du wir kannst konntest konnen wurdest wurde will mochte mochten brauche hatte gern gerne mal doch jetzt neu neue neuen neuer neues einen ein eine den die das der dem meinen mein meine unseren plan plane planen planst ernahrungsplan essensplan wochenplan tagesplan monatsplan tag speiseplan erstelle erstellen erstellst mach mache machen machst generiere berechne tage tagen woche wochen fur ab am von mit und dann los nachsten nachste kommenden kommende diese dieser heute morgen ubermorgen montag dienstag mittwoch donnerstag freitag samstag sonnabend sonntag januar februar marz april mai juni juli august september oktober november dezember ein monat ja ok okay super gut prima diesen alles heutigen essen mahlzeiten ganze ganzen gesamten komplett komplette kompletten nochmal noch einmal berechnen neuberechnen aktuellen'.split(' '))
/** Zahlen zählen nur als Dauer oder Datum zum Planauftrag; „mit 1800“ oder „für vier“ ist ein Wunsch. */
export const hasPlanWish = (text: string): boolean => (fold(text)
  .replace(/\b(?:\d{1,2}|zwei|drei|vier|funf|sechs|sieben|acht|neun|zehn|elf|zwolf|vierzehn) (?=(?:tage?n?|wochen?|monate?)\b)/g, ' ')
  .replace(/\b\d{1,2}\. ?(?:\d{1,2}\b\.?|januar|februar|marz|april|mai|juni|juli|august|september|oktober|november|dezember)(?: ?20\d\d\b)?/g, ' ')
  .match(/[^\W_]+/g) ?? []).some(w => !PLAN_WORDS.has(w))
export const PLAN_WISH_TEXT = 'Zusätzliche Wünsche kann ich nicht im selben Satz in einen neuen Plan übernehmen, deshalb habe ich keinen Plan erstellt. Lege Allergien, Ausschlüsse und Ernährungsweise zuerst unter „Einstellungen“ fest. Sag danach „Plane 7 Tage“, dann halte ich sie im ganzen Plan ein.'
const PLAN_CMDS = new Set(['create_plan', 'regenerate_plan'])
const GREETING = /^(?:(?:hallo|hi|hey|moin|servus|guten (?:morgen|tag|abend)|danke|bitte|james|ok|okay|ja|super|gut)\s*)+$/

/** Intervallfasten einstellen, ändern, beenden. Fragen und Unklares bleiben dem Berater überlassen; ohne Angabe wird nachgefragt. */
function fastingClause(c: string, { state, asked }: NluInput): NluResult | null {
  const ratio = c.match(/\b(\d{1,2}) ?(?::|\/|zu) ?(\d{1,2})\b(?! ?uhr)/)
  if (!/intervall ?fasten|intermittierend\w* fasten|essensfenster/.test(c) && !(/\bfasten\b/.test(c) && (ratio || /\b(beende|stoppe?|deaktiviere|ausschalten)\b/.test(c)))) return null
  if (asked || isQuestion(c)) return { kind: 'none' }
  const p = state.profile, set = (start: string, hours: number): NluResult => { const cmds = profileCommands(p, withFasting(p, { start, hours })); return cmds.length ? { kind: 'commands', commands: cmds, notes: [] } : { kind: 'refuse', text: 'Genau so ist dein Intervallfasten bereits eingestellt.' } }
  if (/\b(aus|ausschalten|abschalten|beende|beenden|stoppe?|stoppen|deaktiviere|deaktivieren|losche|entferne|aufhoren|kein|nicht mehr)\b/.test(c)) return p.fasting ? { kind: 'commands', commands: profileCommands(p, withFasting(p, undefined)), notes: [] } : { kind: 'refuse', text: 'Intervallfasten ist bereits ausgeschaltet.' }
  const time = (h: string, m?: string) => (Number(h) < 24 && Number(m ?? 0) < 60 ? `${h.padStart(2, '0')}:${m ?? '00'}` : null)
  const range = c.match(/\b(\d{1,2})(?::(\d\d))? ?(?:uhr)? ?bis ?(\d{1,2})(?::(\d\d))?\b/), from = c.match(/\b(?:ab|um) (\d{1,2})(?::(\d\d))?\b/)
  let hours = p.fasting?.hours, start = from ? time(from[1], from[2]) : p.fasting?.start ?? DEFAULT_FASTING.start
  if (range) { const a = time(range[1], range[2]), b = time(range[3] === '24' ? '0' : range[3], range[4]); start = a; hours = a && b ? ((Number(b.slice(0, 2)) * 60 + Number(b.slice(3)) - Number(a.slice(0, 2)) * 60 - Number(a.slice(3)) + 1440) % 1440) / 60 : NaN }
  else if (ratio) hours = Number(ratio[1]) + Number(ratio[2]) === 24 ? Number(ratio[2]) : NaN
  else if (!from || hours === undefined) {
    const s = start ?? DEFAULT_FASTING.start
    return { kind: 'clarify', question: `Welche Form möchtest du? Das Essensfenster beginnt um ${s} Uhr, das kannst du später im Profil ändern.`, options: [10, 8, 6].map(h => ({ label: `${24 - h}:${h}`, commands: profileCommands(p, withFasting(p, { start: s, hours: h })) })).filter(o => o.commands.length), notes: [] }
  }
  if (!start || hours === undefined || !Number.isInteger(hours) || hours < WINDOW_MIN || hours > WINDOW_MAX) return { kind: 'refuse', text: `Das kann ich so nicht einstellen. Möglich ist ein Essensfenster von ${WINDOW_MIN} bis ${WINDOW_MAX} vollen Stunden, zum Beispiel „Intervallfasten 16:8 ab 12 Uhr“ oder „Essensfenster von 11 bis 19 Uhr“.` }
  return set(start, hours)
}

export function parseCommands(input0: string, input: NluInput): NluResult {
  const raw = normAmounts(input0)
  const whole = fold(raw)
  if (/(mach|mache|nimm|nehme)?.{0,25}(ruckgangig|zuruck(nehmen|setzen)|undo)|\bnimm das zuruck\b|\bzuruck\b.{0,10}\bbitte\b/.test(whole) && !/zuruck(setzen)? .*(makro|ziel)/.test(whole)) return { kind: 'undo' }
  const commands: Command[] = [], notes: string[] = []
  let clarify: Extract<NluResult, { kind: 'clarify' }> | null = null, confirm = false
  const unparsed: string[] = []
  for (const c of splitClauses(raw)) {
    const r = parseClause(c, { ...input, asked: /\?\s*$/.test(raw) })
    if (r.kind === 'refuse') return r
    if (r.kind === 'undo') return r
    if (r.kind === 'commands') { commands.push(...r.commands); notes.push(...r.notes); confirm ||= !!r.confirm }
    else if (r.kind === 'clarify') { if (clarify) unparsed.push(c); else clarify = { ...r, notes: [...r.notes] } }
    else if (!GREETING.test(c)) unparsed.push(c)
  }
  // Ein neuer Plan wird nur angeboten, wenn die ganze Nachricht nichts anderes enthält. Sonst könnte er einen Wunsch übergehen („… allergisch gegen Nüsse. Plane 7 Tage“).
  const isPlan = (x: Command) => PLAN_CMDS.has(x.type), open = clarify as Extract<NluResult, { kind: 'clarify' }> | null
  const inOptions = !!open?.options.some(o => o.commands.some(isPlan))
  if ((inOptions || commands.some(isPlan)) && hasPlanWish(raw)) {
    const rest = commands.filter(x => !isPlan(x))
    if (inOptions) clarify = null
    if (!rest.length && !clarify) return { kind: 'clarify', question: PLAN_WISH_TEXT, options: [], notes: [] }
    commands.splice(0, commands.length, ...rest)
    notes.push('Einen neuen Plan habe ich noch nicht erstellt, damit keiner deiner Wünsche übergangen wird. Prüfe Allergien und Ausschlüsse in den Einstellungen und sag danach „Plane 7 Tage“.')
  } else if (commands.length && !commands.some(isPlan) && /\bplane \d{1,2} tage?\b|\b(erstelle|mach|mache)\b.{0,20}plan\b/.test(whole)) notes.push('Einen neuen Plan habe ich dabei nicht erstellt. Sag dafür z. B. „Plane 7 Tage“.')
  // Bei einer Rückfrage werden die übrigen Teile nicht ausgeführt → sagen statt still weglassen
  if (clarify && commands.length) notes.push('Der andere Teil deines Wunsches ist noch nicht ausgeführt. Sag ihn mir danach bitte noch einmal.')
  if (clarify && unparsed.length) notes.push(`Nicht verstanden: „${unparsed.join('“, „')}“`)
  if (clarify) return { ...clarify, notes: [...notes, ...clarify.notes], commands: commands.length ? commands : undefined }
  if (!commands.length) return { kind: 'none' }
  if (unparsed.length) notes.push(`Nicht verstanden und übersprungen: „${unparsed.join('“, „')}“`)
  return { kind: 'commands', commands, notes, ...(confirm ? { confirm: true } : {}) }
}

type SlotItem = { food_name: string; grams?: number; count?: number; ml?: number }
const UNIT_G: Record<string, number> = { kg: 1000, kilo: 1000, g: 1, gramm: 1 }, UNIT_ML: Record<string, number> = { ml: 1, milliliter: 1, cl: 10, l: 1000, liter: 1000 }
const amountOf = (n: number, u?: string): Omit<SlotItem, 'food_name'> => (!u ? { count: n } : UNIT_G[u] ? { grams: Math.round(n * UNIT_G[u]) } : { ml: Math.round(n * UNIT_ML[u]) })
/** Zahlwörter → Ziffern („hundert fünfzig“ → 150); ein/eine/einen bleiben stehen. */
const digits = (t: string): string => { let out = '', at = 0; for (const n of findNumbers(t)) { if (/^ein/.test(n.raw) && n.value === 1) continue; out += t.slice(at, n.start) + String(n.value).replace('.', ','); at = n.end } return out + t.slice(at) }
const LEAD = /^(?:(?:noch|auch|dazu|etwa|circa|ca\.?|ungefahr|rund|so|bitte|heute|von|mit|etwas|ein paar|ein wenig|ein bisschen|frische?n?) )+/
/** „100 g Cornflakes und 50 g Blaubeeren mit circa 150 ml Mandelmilch“ → Zutaten mit (oder ohne) Menge. */
function slotItems(body: string): (SlotItem & { open?: boolean })[] {
  return digits(body).split(/\s*(?:,(?!\d)|\bund\b|\bsowie\b|\bplus\b|\bmit\b|\bdazu\b)\s*/).map(x => x.replace(LEAD, '').trim()).filter(Boolean).map(seg => {
    const U = '(kg|kilo|gramm|g|milliliter|ml|cl|liter|l)', a = seg.match(new RegExp(`^(\\d+(?:,\\d+)?|eine?n?) ?(?:${U}\\b)? ?(?:von )?([a-z][a-z -]*)$`)), b = seg.match(new RegExp(`^([a-z][a-z -]*?) (\\d+(?:,\\d+)?) ?${U}?$`))
    const [name, n, u] = a ? [a[3], a[1], a[2]] : b ? [b[1], b[2], b[3]] : [seg, undefined, undefined]
    const v = n === undefined ? undefined : /^ein/.test(n) ? 1 : Number(n.replace(',', '.'))
    return v && v > 0 ? { food_name: name.trim(), ...amountOf(v, u) } : { food_name: name.trim(), open: true }
  })
}
const heardAs = (state: AppState, items: { food_name: string }[]): string[] => { const x = items.filter(i => spokenFood(i.food_name) && fold(i.food_name) !== spokenFood(i.food_name)).map(i => `„${i.food_name}“ → ${foodFor(state, i.food_name)?.name ?? spokenFood(i.food_name)}`); return x.length ? [`Verstanden als: ${x.join(', ')}.`] : [] }
/**
 * Aussage über eine Mahlzeit ohne Befehlswort: „Als Snack nehme ich …“, „Mein heutiger Snack ist …“, „Heute zum Frühstück 2 Eier“.
 * Gilt ohne Tagesangabe für heute und führt immer zu einer Vorschau. Fehlen Mengen, wird gezielt danach gefragt (nie geschätzt).
 */
function mealStatement(c: string, { state, today, asked }: NluInput): NluResult | null {
  const t = c.replace(/[„“"]/g, '').trim()
  if (asked || isQuestion(t) || STRONG_RECUR.test(t) || /\b(nicht|kein\w*|nie|niemals|ohne|statt|anstatt|aber|weil|wenn|gern\w*|liebsten|lieber|mag|bevorzug\w*|allerg\w*|vertrag\w*|kcal|kalorien|einkauf\w*|rezept\w*|trag\w*|eintragen|tausch\w*|ersetz\w*|loesch\w*|losch\w*|entfern\w*|streich\w*|plan\w*|setz\w*|halbier\w*|verdopp\w*|portion\w*|vorschlag\w*|idee\w*)\b/.test(t)) return null
  const S = '(?:fruhstuck|mittagessen|abendessen|snack|zwischenmahlzeit)', D = '(?:heute|morgen|ubermorgen)', V = '(?:nehme|esse|trinke|hatte|habe|gibt es|gab es|mochte|will)'
  const body = (t.match(new RegExp(`^(?:${D} )?(?:als|zum|zur|beim|fur den|fur das|fur mein\\w*) (?:heutig\\w* )?${S} (?:${D} )?${V}(?: ich)?(?: ${D})? (.+)$`))
    ?? t.match(new RegExp(`^(?:mein\\w* |der |das )?(?:heutig\\w* )?${S} (?:${D} |fur ${D} )?(?:ist|sind|war|waren|besteht aus|lautet)(?: ${D})? (.+)$`))
    ?? t.match(new RegExp(`^(?:${D} )?(?:ich )?${V}(?: ich)?(?: ${D})? (?:als|zum|zur|beim) ${S}(?: ${D})? (.+)$`))
    ?? t.match(new RegExp(`^(?:${D} )?(?:ich )?${V}(?: ich)?(?: ${D})? (.+?) (?:als|zum|zur|beim) ${S}(?: ${D})?(?: gegessen| gehabt| essen| nehmen)?$`))
    ?? t.match(new RegExp(`^(?:${D} )?(?:als|zum|zur|beim) ${S}(?: ${D})?:? ((?:\\d|ein|zwei|drei|vier|funf|[a-z]*hundert|[a-z]*zig).+)$`)))?.[1]
    ?.replace(/ (?:gegessen|gehabt|getrunken|essen|trinken|nehmen|haben)$/, '')
  const slot = body && entrySlotOf(t)
  if (!body || !slot) return null
  const scope = slotIntentScope(t, today)
  if (scope.several) return { kind: 'clarify', question: SEVERAL_TEXT[scope.several], options: [], notes: [] }
  const items = slotItems(body), date = scope.onlyDate ?? today
  // Nur wenn der Satz wirklich Lebensmittel nennt („Mein Snack ist langweilig“ ist keine Mahlzeit)
  if (!items.length || items.length > 6 || !items.some(i => foodFor(state, i.food_name))) return null
  const open = items.filter(i => i.open)
  if (!open.length) { const r = setSlotFoods({ type: 'set_slot_foods', slot, items }, state, today, date) as NluResult; return r.kind === 'clarify' ? { ...r, notes: [...r.notes, ...heardAs(state, items)] } : r }
  const unknown = items.find(i => !foodFor(state, i.food_name))
  if (unknown) return setSlotFoods({ type: 'set_slot_foods', slot, items: [{ food_name: unknown.food_name, grams: 1 }] }, state, today, date) as NluResult
  const names = items.map(i => foodFor(state, i.food_name)!.name.replace(/ \(.*$/, ''))
  return { kind: 'clarify', question: `Wie viel davon? Nenne mir die Mengen der Reihe nach für ${names.join(', ')} – z. B. „${names.map(n => (/drink|milch|saft|wasser|tee|kaffee/i.test(n) ? '150 ml' : '50 g')).join(', ')}“.`, options: [], pending: { intent: 'slot_amounts', slot, date, names: items.map(i => foodFor(state, i.food_name)!.name) }, notes: heardAs(state, items) }
}
/** Mengen auf die Rückfrage: „100 g, 50 g und 150 ml“ (Reihenfolge) oder „100 g Cornflakes, …“ (mit Namen). */
function slotAmounts(p: Extract<Pending, { intent: 'slot_amounts' }>, text: string, state: AppState, today: string): NluResult | null {
  const t = fold(normAmounts(text)).replace(/[.!]+$/, '')
  const bare = digits(t).split(/\s*(?:,(?!\d)|\bund\b)\s*|(?<=\d ?(?:g|gramm|ml|milliliter)) (?=\d)/).map(x => x.replace(LEAD, '').trim()).filter(Boolean).map(x => x.match(/^(\d+(?:,\d+)?) ?(kg|kilo|gramm|g|milliliter|ml|cl|liter|l)?(?: stuck)?$/))
  let items: SlotItem[] | null = null
  if (bare.length === p.names.length && bare.every(Boolean)) items = bare.map((m, i) => ({ food_name: p.names[i], ...amountOf(Number(m![1].replace(',', '.')), m![2]) }))
  else { const named = slotItems(t).map(i => ({ ...i, food_name: foodFor(state, i.food_name)?.name ?? '' })); if (named.length === p.names.length && named.every(i => !i.open && p.names.includes(i.food_name))) items = named }
  return items ? setSlotFoods({ type: 'set_slot_foods', slot: p.slot, items }, state, today, p.date) as NluResult : null
}

/** „Füge Apfel hinzu … 52 kcal … pro 100 g“: Nährwerte eines Lebensmittels, kein Makroziel. */
const FOOD_ADD = /\b(fuge|fuege|lege)\b.*\b(hinzu|an)\b.*\b(kcal|kalorien)\b.*\b(pro|je) 100 ?(g|gramm)\b/

function foodAddClause(c: string, nums: Num[]): NluResult {
    const name = (c.match(/(?:lebensmittel|namens|genannt)\s+([a-z0-9 -]+?)(?:\s+(?:hinzu|an|mit|pro|je)\b|$)/)?.[1] ?? c.match(/\b(?:fuge|fuege|lege)\s+(?:das\s+|ein\s+)?([a-z0-9 -]+?)\s+(?:hinzu|an)\b/)?.[1])?.trim()
    const pick = (rx: RegExp, unit: RegExp) => { const m = c.match(rx); return m ? nums.filter(n => unit.test(c.slice(n.end, n.end + 12)) || true).sort((a, b) => Math.abs(a.start - (m.index ?? 0)) - Math.abs(b.start - (m.index ?? 0)))[0]?.value : undefined }
    const kc = nums.find(n => /^\s*(kcal|kalorien)/.test(c.slice(n.end)))?.value ?? pick(/(kalorien|kcal)/, /kcal/)
    const pr = nums.find(n => /^\s*(g|gramm)\s+(eiweiss|protein)/.test(c.slice(n.end)))?.value, ch = nums.find(n => /^\s*(g|gramm)\s+kohlenhydrat/.test(c.slice(n.end)))?.value, ft = nums.find(n => /^\s*(g|gramm)\s+fett/.test(c.slice(n.end)))?.value
    if (name && kc !== undefined && pr !== undefined && ch !== undefined && ft !== undefined) {
      const vals = { kcal: kc, protein: pr, carbs: ch, fat: ft }
      const cmd: Command = { type: 'add_food', name: titleCase(name), per100: vals, user_stated: true }
      if (/(pro|je) 100 ?(g|gramm)/.test(c)) return { kind: 'commands', commands: [cmd], notes: [] }
      return { kind: 'clarify', question: `Beziehen sich die Werte (${kc} kcal, ${pr} g Eiweiß, ${ch} g Kohlenhydrate, ${ft} g Fett) auf 100 g?`, options: [{ label: 'Ja, pro 100 g', commands: [cmd] }], pending: { intent: 'food_per100', name: titleCase(name), vals }, notes: [] }
    }
    return { kind: 'clarify', question: 'Nenne bitte Name und Nährwerte pro 100 g (Kalorien, Eiweiß, Kohlenhydrate, Fett). Ich erfinde keine Werte. Einfacher geht es im Formular: „Meine Lebensmittel“ › „+ Eigenes“.', options: [], notes: [] }
}

function parseClause(c: string, { state, today, asked: endsAsked }: NluInput): NluResult {
  void SLOT_LABEL
  // Jahreszahl eines Datums („20.11.2026“) ist kein Kalorienwert
  const nums = findNumbers(c.replace(/\b\d{1,2}\. ?(?:\d{1,2}\.|januar|februar|marz|april|mai|juni|juli|august|september|oktober|november|dezember) ?20[2-9]\d\b(?! ?(?:kcal|kalorien|g|gramm|ml)\b)/g, x => ' '.repeat(x.length)))
  const when = parseWhen(c, today)
  const none: NluResult = { kind: 'none' }
  const rawHas = (rx: RegExp) => rx.test(c)

  // ---- Klasse C: nicht delegierbar
  if (/(allergi|unvertraglich|intoleranz|laktoseintoleranz|glutenunvertraglich)/.test(c) && /(loesche|losche|entferne|streiche|aendere|andere|setze|habe (keine|kein) .* mehr|nicht mehr|ignoriere|deaktiviere|erlaube|vergiss|egal)/.test(c)) return { kind: 'refuse', text: REFUSE_ALLERGY }
  if (/(diagnos|krankheit|medikament|insulin|therapie|dosis|bluthochdruck|schwanger|stillen|nierenerkrank|essstorung)/.test(c) && /(soll(te)? ich|darf ich|kann ich .* heilen|behandl|heilt|diagnos|welche krankheit|ersetzt|absetzen)/.test(c)) return { kind: 'refuse', text: REFUSE_MEDICAL }

  // „Füge Apfel hinzu … 52 kcal … pro 100 g“ nie als Kalorien-/Makroziel lesen
  if (FOOD_ADD.test(c)) return foodAddClause(c, nums)

  // Fragen sind keine Befehle
  if (/^(was|wie|welche[rs]?|wann|warum|wieso|wo|erklare|zeig)\b/.test(c)) return none

  const fast = fastingClause(c, { state, today, asked: endsAsked }); if (fast) return fast

  // ---- „wieder auf den bisherigen Wert“: nur eindeutig, sonst Rückfrage (nie raten)
  if (/(kalorienziel|tagesziel|kalorien|kcal)/.test(c) && /(wieder|zuruck)/.test(c) && /(bisherig|vorherig|fruher|alten|ursprunglich)/.test(c)) {
    const last = [...state.changeLog].reverse().find(e => !e.undone)
    if (last && /kalorienziel|tagesziel/i.test(last.label)) return { kind: 'undo' }
    return { kind: 'clarify', question: last ? `Die letzte Änderung („${last.label}“) betrifft nicht das Kalorienziel. Ich setze nichts zurück, solange unklar ist, was gemeint ist. Nenne den gewünschten Wert (z. B. „Setze mein Kalorienziel auf 2.200“) oder sage „Mach das rückgängig“ für die letzte Änderung.` : 'Es gibt keine gespeicherte frühere Änderung des Kalorienziels. Nenne den gewünschten Wert, dann setze ich ihn.', options: [], notes: [] }
  }

  // ---- Makroziele (vor Kalorien)
  const macroWords: [RegExp, 'protein_g' | 'carbs_g' | 'fat_g'][] = [[/protein\w*|eiweiss\w*/, 'protein_g'], [/kohlenhydrat\w*|carbs/, 'carbs_g'], [/\bfett\w*/, 'fat_g']]
  const withUnit = nums.filter(n => /^\s*(g\b|gramm|gr\b)/.test(c.slice(n.end)))
  if (withUnit.length && !/lebensmittel/.test(c) && !FOOD_ADD.test(c) && macroWords.some(([rx]) => rx.test(c)) && !/kalorien|kcal/.test(c.replace(/\d+\s*(kcal|kalorien)/g, ''))) {
    const cmd: Command = { type: 'update_macros' }
    for (const [rx, key] of macroWords) { const m = c.match(rx); if (!m) continue; const n = near(withUnit, m.index ?? 0, 'any', 30); if (n) cmd[key] = n.value }
    if (cmd.protein_g !== undefined || cmd.carbs_g !== undefined || cmd.fat_g !== undefined) return { kind: 'commands', commands: [cmd], notes: [] }
  }
  if (/(makroziele?|proteinziel|eiweissziel)/.test(c) && /(zurucksetzen|zuruck|loesche|losche|standard)/.test(c)) return { kind: 'commands', commands: [{ type: 'update_macros', reset: true }], notes: [] }
  if (/(proteinziel|eiweissziel|protein|eiweiss)/.test(c) && /(aendere|andere|setze|erhohe|erhoehe|auf)/.test(c) && !withUnit.length && !nums.length)
    return { kind: 'clarify', question: 'Auf wie viel Gramm Eiweiß pro Tag soll das Ziel gesetzt werden?', options: [], notes: [] }

  // ---- Kalorienziel
  if (!/lebensmittel/.test(c) && /(kalorien|kcal|kilokalorien|kalorienziel|energiezufuhr|energieziel)/.test(c) || (/\b(essen|zu mir nehmen|aufnehmen)\b/.test(c) && nums.some(n => n.value >= 800 && /kcal|kalorien/.test(c.slice(n.end, n.end + 14))))) {
    const rel = /\bum\s+\S*\s*$/.test(c.slice(0, nums[0]?.start ?? 0)) ? (/(erhohe|steigere|mehr|plus|zusatzlich)/.test(c) ? 1 : /(senke|reduziere|verringere|weniger|minus)/.test(c) ? -1 : 0) : 0
    const num = nums.filter(n => n.value >= 100 && n.value <= 20000).sort((a, b) => Number(/kcal|kalorien/.test(c.slice(b.end, b.end + 14))) - Number(/kcal|kalorien/.test(c.slice(a.end, a.end + 14))))[0]
    const scope = when.kind === 'permanent' ? 'permanent' : when.kind === 'today' ? 'today' : when.kind === 'date' ? 'date' : null
    if (!num && !/(aendere|andere|setze|erhohe|erhoehe|senke|reduziere|will|moechte|mochte|stelle)/.test(c)) return none
    if (!num) return { kind: 'clarify', question: 'Auf wie viele Kalorien pro Tag soll das Ziel geändert werden?', options: [], pending: { intent: 'calorie_value', scope: (scope ?? 'today') as 'today', date: when.date, relative: rel || undefined }, notes: [] }
    const mk = (sc: 'today' | 'date' | 'permanent', date?: string): Command => {
      let kcal = num.value
      if (rel) { const base = sc === 'permanent' ? kcalTarget(state.profile) : state.plan ? targetFor(state.plan, date ?? today) : kcalTarget(state.profile); kcal = base + rel * num.value }
      return { type: 'update_calorie_target', kcal: Math.round(kcal), scope: sc, ...(sc === 'date' ? { date } : {}) }
    }
    if (scope) return { kind: 'commands', commands: [mk(scope as 'today', when.date)], notes: [] }
    return { kind: 'clarify', question: `Soll das Ziel von ${fmt(rel ? Math.round(kcalTarget(state.profile) + rel * num.value) : num.value)} kcal nur heute oder dauerhaft gelten?`, options: [{ label: 'Nur heute', commands: [mk('today')] }, { label: 'Dauerhaft', commands: [mk('permanent')] }], notes: [] }
  }

  // ---- Gewicht
  const kg = nums.find(n => /^\s*(kg|kilo)/.test(c.slice(n.end)))
  if (/zielgewicht|wunschgewicht/.test(c)) { const n = kg ?? nums.find(x => x.value >= 30 && x.value <= 300); if (n) return { kind: 'commands', commands: [{ type: 'update_target_weight', kg: n.value }], notes: [] } }
  if ((kg || /(wiege|gewicht)/.test(c)) && /(ich wiege|mein gewicht|gewicht (ist|betragt)|trage .*gewicht|wiege (jetzt|aktuell|heute))/.test(c)) {
    const n = kg ?? nums.find(x => x.value >= 30 && x.value <= 300)
    if (n) return /\bprofil\b/.test(c) ? { kind: 'commands', commands: [{ type: 'update_user_profile', weight_kg: n.value }], notes: [] } : { kind: 'commands', commands: [{ type: 'update_weight', kg: n.value }], notes: [] }
  }

  // ---- Ernährungsziel / Aktivität
  if (!/kalorien|kcal/.test(c)) {
    if (/(ich (will|moechte|mochte)|mein ziel ist|ernahrungsziel)/.test(c)) {
      if (/(abnehmen|gewicht reduzieren|fett verlieren)/.test(c)) return { kind: 'commands', commands: [{ type: 'update_nutrition_goal', goal: 'reduzieren' }], notes: [] }
      if (/(zunehmen|aufbauen|muskeln aufbauen|muskelaufbau|masse)/.test(c) && !/vegan|plan/.test(c)) return { kind: 'commands', commands: [{ type: 'update_nutrition_goal', goal: 'aufbauen' }], notes: [] }
      if (/(gewicht halten|halten)/.test(c)) return { kind: 'commands', commands: [{ type: 'update_nutrition_goal', goal: 'halten' }], notes: [] }
    }
    if (/(aktiv|sport|bewegung|trainiere|buro|sitzend)/.test(c) && /(ich bin|setze|aendere|andere|mein aktivitat)/.test(c)) {
      const a = /sehr aktiv|hochaktiv|taglich (intensiv|training)|leistungssport/.test(c) ? 'hoch' : /moderat|mittel|3 ?-? ?4 mal|dreimal|viermal/.test(c) ? 'moderat' : /leicht aktiv|1 ?-? ?2 mal|gelegentlich/.test(c) ? 'leicht' : /sitzend|buro|kaum (in )?bewegung|wenig (in )?bewegung/.test(c) ? 'sitzend' : null
      if (a) return { kind: 'commands', commands: [{ type: 'update_activity_level', activity: a }], notes: [] }
    }
  }

  // ---- Ernährungsformen
  const diets = DIETS.filter(([rx]) => rx.test(c)).map(([, s]) => s)
  if (diets.length && (when.kind === 'date' || when.kind === 'today') && /(ich (moechte|mochte|will|esse)|nur)/.test(c) && !/(rezept|tausche|ersetze)/.test(c))
    return { kind: 'clarify', question: `Ernährungsweisen gelten bei mir dauerhaft – für nur ${when.kind === 'today' ? 'heute' : 'einen Tag'} gibt es das nicht. Soll ich dauerhaft auf ${diets.map(d => STYLE_LABEL[d]).join(' + ')} umstellen (der Plan wird ab heute neu berechnet)?`, options: [{ label: `Dauerhaft ${diets.map(d => STYLE_LABEL[d]).join(' + ')}`, commands: [{ type: 'set_diets', styles: diets, mode: 'set' }] }], notes: [] }
  if (diets.length && when.kind === 'none' && /\bich (moechte|mochte|will)\b.*\bessen\b/.test(c) && !/(rezept|tausche|ersetze|kcal|kalorien)/.test(c))
    return { kind: 'commands', commands: [{ type: 'set_diets', styles: diets, mode: 'set' }], notes: [] }
  if (diets.length && /(ich esse|ernahre mich|stelle .* um|wechsle|wechsel|umstellen|ab jetzt|nur noch|zusatzlich|kombiniere|fuge .* hinzu|fuege .* hinzu|nicht mehr|entferne|deaktiviere|ohne|aktiviere|ernahrungsform|ernahrungsweise)/.test(c) && !/rezept|tausche|ersetze/.test(c)) {
    const mode = /(nicht mehr|entferne|deaktiviere|streiche|ohne mehr)/.test(c) ? 'remove' : /(zusatzlich|zusaetzlich|auch|kombiniere|dazu|hinzu|noch)/.test(c) ? 'add' : 'set'
    return { kind: 'commands', commands: [{ type: 'set_diets', styles: diets, mode }], notes: [] }
  }

  // ---- Plan neu berechnen
  // „Plane 7 Tage (ab Montag)“, „Erstelle mir einen Plan für 2 Wochen“: nur wenn der ganze Satz das sagt; ersetzt den Plan erst nach Bestätigung (Klasse B)
  {
    // Nach „ab“ sind nur reine Datumsangaben erlaubt: Zusätze wie „ohne Nüsse“ oder „vegan“ dürfen nie still wegfallen
    const AB = '(?: ab (?:dem )?((?:heute|morgen|ubermorgen|(?:(?:kommenden|nachsten|diesen) )?(?:montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonnabend|sonntag)|\\d{1,2}\\. ?(?:\\d{1,2}\\.?(?: ?\\d{4})?|januar|februar|marz|april|mai|juni|juli|august|september|oktober|november|dezember)(?: \\d{4})?)))?'
    const mm = c.replace(/[!.\s]+$/, () => /\d\.\s*$/.test(c) ? '.' : '').match(new RegExp(`^(?:bitte )?(?:plane|erstelle|mach|mache)(?: mir| uns)?(?: bitte)?(?: (?:einen |den |meinen )?(?:ernahrungs|essens|wochen)?plan)?${AB}(?: fur)?(?: die (?:nachsten|kommenden))?(?: (\\d{1,2}|ein|eine|einen|zwei|drei|vier|funf|sechs|sieben|acht|neun|zehn|vierzehn) (tage?|wochen?))?${AB}$`))
    const m = mm && !(mm[1] && mm[4]) ? [mm[0], mm[2], mm[3], mm[1] ?? mm[4]] : null
    if (m && (m[1] || /plan\b/.test(c.replace(/^(bitte )?plane\b/, '')))) {
      const from = m[3] ? parseWhen(`ab ${m[3]}`, today) : null
      if (!from || from.kind === 'date' || from.kind === 'today') {
        if (from?.date && !realDate(from.date)) return { kind: 'clarify', question: 'Dieses Datum gibt es nicht. Ab wann soll ich planen? Sag z. B. „Plane 7 Tage ab morgen“.', options: [], notes: [] }
        if (from?.kind === 'date' && from.date && from.date < today) return { kind: 'clarify', question: 'Dieses Startdatum liegt in der Vergangenheit. Ab wann soll ich planen? Sag z. B. „Plane 7 Tage ab morgen“.', options: [], notes: [] }
        const n = m[1] ? (/^\d/.test(m[1]) ? Number(m[1]) : wordToNumber(m[1]) ?? 1) * (/^woche/.test(m[2]) ? 7 : 1) : /wochenplan/.test(c) ? 7 : 0
        const mk = (days: number) => ({ type: 'create_plan', days, ...(from?.kind === 'date' ? { start_date: from.date } : {}) }) as unknown as Command
        if (n > 31) return { kind: 'clarify', question: 'Ich kann höchstens 31 Tage auf einmal planen. Wie viele sollen es sein?', options: [{ label: '31 Tage', commands: [mk(31)] }], notes: [] }
        if (n >= 1) return { kind: 'commands', commands: [mk(n)], notes: [] }
        return { kind: 'clarify', question: 'Für wie viele Tage soll ich planen?', options: [{ label: '7 Tage', commands: [mk(7)] }, { label: '14 Tage', commands: [mk(14)] }], notes: [] }
      }
    }
  }
  if (/(erstelle|berechne|generiere|plane)/.test(c) && /neu/.test(c) && /(plan|tag|woche|monat)/.test(c)) {
    const no = (question: string): NluResult => ({ kind: 'clarify', question, options: [], notes: [] })
    const cnt = c.match(/\b(\d{1,2}|ein|eine|einen|zwei|drei|vier|funf|sechs|sieben|acht|neun|zehn|elf|zwolf|vierzehn) (tage?n?|wochen?|monate?)\b/)
    const nextWeek = !cnt && /\b(nachste|nachsten|kommende|kommenden) woche\b/.test(c)
    const named = new Set((c.match(DAY_RX) ?? []).map(x => x.trim()))
    if (named.size > 1) return no('Das sind mehrere einzelne Tage. Nenne mir bitte einen Tag nach dem anderen oder einen Zeitraum, z. B. „Berechne die nächsten 7 Tage neu“.')
    if (when.date && !realDate(when.date)) return no('Dieses Datum gibt es nicht. Ab wann soll ich neu berechnen?')
    if (when.date && when.date < today) return no('Dieser Tag liegt in der Vergangenheit. Ab wann soll ich neu berechnen?')
    const wd = new Date(today + 'T00:00:00Z').getUTCDay(), start = nextWeek ? addDays(today, (8 - wd) % 7 || 7) : when.date
    const mk = (days: number, from = start) => ({ type: 'regenerate_plan', scope: days === 1 ? 'day' : days <= 7 ? 'week' : 'month', days, ...(from ? { date: from } : {}) }) as unknown as Command
    const last = state.plan?.days.at(-1)?.date, left = (from: string) => last ? Math.min(31, Math.max(1, Math.round((Date.parse(last) - Date.parse(from)) / 86_400_000) + 1)) : 1
    const out = (cmd: Command): NluResult => ({ kind: 'commands', commands: [cmd], notes: [] })
    const first = state.plan?.days.find(d => d.date >= today)?.date
    if (!first && !start) { const cp = (days: number) => ({ type: 'create_plan', days }) as unknown as Command; const w = cnt && ((/^\d/.test(cnt[1]) ? Number(cnt[1]) : wordToNumber(cnt[1]) ?? 1) * (/^woche/.test(cnt[2]) ? 7 : /^monat/.test(cnt[2]) ? 30 : 1)), n0 = w || (/woche/.test(c) ? 7 : 0); if (n0 >= 1 && n0 <= 31) return { kind: 'commands', commands: [cp(n0)], notes: [] }; return { kind: 'clarify', question: 'Du hast keinen Plan für die kommenden Tage. Für wie viele Tage soll ich einen neuen erstellen?', options: [{ label: '7 Tage', commands: [cp(7)] }, { label: '14 Tage', commands: [cp(14)] }], notes: [] } }
    if (cnt) {
      const n = (/^\d/.test(cnt[1]) ? Number(cnt[1]) : wordToNumber(cnt[1]) ?? 1) * (/^woche/.test(cnt[2]) ? 7 : /^monat/.test(cnt[2]) ? 30 : 1)
      return n < 1 || n > 31 ? no('Ich kann 1 bis 31 Tage auf einmal neu berechnen. Wie viele sollen es sein?') : out(mk(n))
    }
    if (nextWeek || (/woche/.test(c) && start)) return out(mk(7))
    if (/monat/.test(c)) return out({ type: 'regenerate_plan', scope: 'month', ...(start ? { date: start } : {}) } as Command)
    if (/woche/.test(c)) return out({ type: 'regenerate_plan', scope: 'week' } as Command)
    if (/\bab\b/.test(c) && named.size) return out(mk(left(start ?? today)))
    if (named.size || /tagesplan|\b(heutigen|diesen) tag\b|\btag\b/.test(c)) return out({ type: 'regenerate_plan', scope: 'day', ...(start ? { date: start } : {}) } as Command)
    // „Berechne den Plan neu“: Zeitraum nicht raten
    if (first && first > today) return { kind: 'clarify', question: `Dein Plan beginnt am ${first.split('-').reverse().join('.')}. Soll ich ihn komplett neu berechnen?`, options: [{ label: `Ganzer Plan (${left(first)} Tage)`, commands: [mk(left(first), first)] }], notes: [] }
    const all = left(today)
    return { kind: 'clarify', question: 'Welchen Zeitraum soll ich neu berechnen?', options: [{ label: 'Nur heute', commands: [mk(1)] }, ...(all > 7 ? [{ label: 'Nächste 7 Tage', commands: [mk(7)] }] : []), ...(all > 1 ? [{ label: `Ganzer Plan (${all} Tage)`, commands: [mk(all)] }] : [])], notes: [] }
  }

  // ---- Gegessen markieren / Einkaufsliste zurücksetzen / Favorit / Rezept löschen / Gewichtseintrag löschen
  {
    const eatenSlot = firstSlot(c.replace(/\b(heute|gestern|morgen) (mittag|abend)\b/g, '$1')) ?? firstSlot(c)
    const ate = /\b(habe|hab)\b.*\b(gegessen|gefruhstuckt)\b|\bmarkiere\b.*\bals gegessen\b|\b(war|ist)\b.*\bgegessen\b/.test(c)
    if (ate && (eatenSlot || /gefruhstuckt/.test(c))) {
      const slotX = eatenSlot ?? 'fruehstueck'
      const d = when.kind === 'date' ? when.date : today
      // „nicht das Frühstück, sondern das Mittagessen gegessen“: das eine nicht, das andere schon
      const son = c.match(/\bnicht\b(?! nur\b)(.*)\bsondern\b(.*)/), also = c.match(/\bnicht nur\b(.*)\bsondern\b(.*)/), no = son && firstSlot(son[1]), yes = son && firstSlot(son[2])
      const x1 = also && firstSlot(also[1]), x2 = also && firstSlot(also[2])
      if (x1 && x2 && x1 !== x2) return { kind: 'commands', commands: [{ type: 'set_eaten', slot: x1, eaten: true, date: d }, { type: 'set_eaten', slot: x2, eaten: true, date: d }], notes: [] }
      if (no && yes && no !== yes) return { kind: 'commands', commands: [{ type: 'set_eaten', slot: no, eaten: false, date: d }, { type: 'set_eaten', slot: yes, eaten: true, date: d }], notes: [] }
      return { kind: 'commands', commands: [{ type: 'set_eaten', slot: slotX, eaten: !/\bnicht\b/.test(c), date: d }], notes: [] }
    }
    if (/(entfernte|geloschte|weggenommene).*(wiederherstellen|zuruck)|(stelle|hole).*(entfernte|geloschte).*(wieder|zuruck)/.test(c) && /(einkauf|liste)/.test(c)) return { kind: 'commands', commands: [{ type: 'shopping_reset', op: 'restore_removed' }], notes: [] }
    if (/(haken|abgehakte|markierungen).*(entfern|loesch|losch|zurucksetz)|(entferne|setze).*(alle )?(haken|abgehakte)/.test(c) && /(einkauf|liste|alle)/.test(c)) return { kind: 'commands', commands: [{ type: 'shopping_reset', op: 'clear_checked' }], notes: [] }
    // Lebensmittel („Lachs“) oder Rezept? Ohne das Wort „Rezept“ entscheidet, was genau so heißt bzw. schon Favorit ist
    const foodFav = (n: string, on: boolean): boolean => {
      if (/\b(kein\w*|weder|nicht|nie)\b/.test(c)) return true   // Verneinung: fragt der Vorlieben-Block nach
      if (/\brezept/.test(c)) return false
      const names = n.replace(/\([^)]*\)/g, ' ').split(/,|\b(?:und|oder|sowie|noch)\b/).map(x => x.replace(/^\s*(?:kein\w*|weder|nicht|bitte|das|die|den|der|alle)\s+/, '').trim()).filter(Boolean)
      if (state.recipes.some(x => fold(x.name) === n)) return false
      const foods = names.map(x => foodFor(state, x) ?? foodFamily(state, x)[0])
      return !foods.every(x => !x) && (on || foods.some(x => x && state.prefs.favoriteFoods.includes(x.id)) || !state.recipes.some(x => x.favorite && fold(x.name).includes(n)))
    }
    const fav = c.match(/(?:markiere|setze|mach|mache)\s+(?:das\s+rezept\s+)?(.+?)\s+(?:als|zum)\s+favorit/)?.[1] ?? c.match(/(?:das\s+)?rezept\s+(.+?)\s+(?:ist|soll)\s+(?:ein\s+)?favorit/)?.[1]
    if (fav && !foodFav(fav, true)) return { kind: 'commands', commands: [{ type: 'set_recipe_favorite', recipe_name: titleCase(fav.replace(/^rezept\s+/, '')), favorite: true }], notes: [] }
    const unfav = c.match(/(?:entferne|nimm)\s+(?:das\s+rezept\s+)?(.+?)\s+(?:aus den|aus meinen|von den)\s+favoriten/)?.[1]
    if (unfav && !foodFav(unfav, false)) return { kind: 'commands', commands: [{ type: 'set_recipe_favorite', recipe_name: titleCase(unfav.replace(/^rezept\s+/, '')), favorite: false }], notes: [] }
    const delR = c.match(/(?:loesche|losche|entferne)\s+(?:das\s+)?rezept\s+(.+)$/)?.[1]
    if (delR) return { kind: 'commands', commands: [{ type: 'delete_recipe', recipe_name: titleCase(delR.trim()) }], notes: [] }
    if (/(loesche|losche|entferne)\b.*\b(gewichtseintrag|gewichtseintrage|gewicht vom|gewicht von)\b/.test(c) && when.kind === 'date' && when.date) return { kind: 'commands', commands: [{ type: 'delete_weight', date: when.date }], notes: [] }
  }

  // ---- Kühlschrank (vorhandene Lebensmittel; Namen prüft die Engine gegen die Lebensmittelliste)
  if (/kuhlschrank|kuehlschrank|vorrat/.test(c)) {
    const items = (t: string) => t.split(/\s*(?:,|;|\bund\b)\s*/).map(x => x.replace(/^(ein|eine|einen|etwas|noch|auch|die|das|den|der)\s+/, '').trim()).filter(Boolean)
    if (/(leere|leeren|raeume|raume)\b.*(kuhlschrank|kuehlschrank|vorrat)/.test(c)) return { kind: 'commands', commands: [{ type: 'update_pantry', op: 'clear' }], notes: [] }
    const rm = c.match(/(?:entferne|streiche|loesche|losche|nimm)\s+(?:bitte\s+)?(.+?)\s+(?:aus|von)\s+(?:dem|meinem|den|meinen)\s+(?:kuhlschrank|kuehlschrank|vorrat)/)?.[1]
    if (rm) return { kind: 'commands', commands: items(rm).map(n => ({ type: 'update_pantry', op: 'remove', food_name: titleCase(n) })), notes: [] }
    const ad = (c.match(/ich habe\s+(?:noch\s+)?(.+?)\s+(?:im|in meinem|in dem|im meinem)\s+(?:kuhlschrank|kuehlschrank|vorrat)/) ?? c.match(/(?:packe|lege|stelle|tue|fuge|fuege)\s+(?:bitte\s+)?(.+?)\s+(?:in|zu)\s+(?:den|meinen|dem|meinem)\s+(?:kuhlschrank|kuehlschrank|vorrat)/) ?? c.match(/(?:im|in meinem|in dem)\s+(?:kuhlschrank|kuehlschrank|vorrat)\s+(?:ist|sind|habe ich|liegt|liegen)\s+(?:noch\s+)?(.+)/))?.[1]
    if (ad) return { kind: 'commands', commands: items(ad).map(n => ({ type: 'update_pantry', op: 'add', food_name: titleCase(n) })), notes: [] }
  }

  // ---- Einkaufsliste
  if (/einkaufsliste|einkaufszettel/.test(c) || /\bhake\b.*\bab\b|\bist gekauft\b/.test(c)) {
    const nm = (c.match(/(?:setze|schreibe|fuge|fuege|packe|nimm)\s+(?:bitte\s+)?(?:noch\s+)?(.+?)\s+(?:auf|zu|in)\s+(?:die|der|den|meine)\s+einkauf/) ?? c.match(/(?:streiche|entferne|loesche|losche)\s+(?:bitte\s+)?(.+?)\s+(?:von|aus)\s+(?:der|die|den|meiner|meine)\s+einkauf/) ?? c.match(/hake\s+(.+?)\s+ab/))?.[1]
    if (nm) {
      const op = /(streiche|entferne|loesche|losche)/.test(c) ? 'remove' : /hake/.test(c) ? 'check' : 'add'
      const name = nm.replace(/^(das|die|den|der|einen|eine|ein)\s+/, '').trim()
      return { kind: 'commands', commands: [{ type: 'update_shopping_list', op, name: titleCase(name) }], notes: [] }
    }
  }

  // ---- „Als Snack nehme ich 100 g …“, „Mein heutiger Snack ist …“ (Aussage ohne Befehlswort)
  { const st = mealStatement(c, { state, today, asked: endsAsked }); if (st) return st }

  // ---- „Jeden Tag zum Frühstück 2 Eier und 200 g Hackfleisch essen“ → wiederkehrende Mahlzeitenfestlegung (Rückfrage Zeitraum, Vorschau, Undo über die Engine)
  {
    // Kurzform ohne Verb („Zum Frühstück täglich 2 Eier und 200 g Hackfleisch“): nur wenn nach Mahlzeit und Wiederholung ausschließlich Mengen mit Lebensmitteln folgen
    const AMT = '(?:\\d+(?:[.,]\\d+)?|ein|eine|einen|zwei|drei|vier|funf) ?(?:(?:kg|g|gramm|ml|milliliter|cl|l|liter) )?[a-z]{2,}', SL = '(?:(?:zum|beim|als) )?(?:fruhstuck|mittagessen|abendessen|snack)', RE = '(?:taglich|jeden tag|immer)'
    const short = !endsAsked && new RegExp(`^(?:bitte )?(?:${SL} ${RE}|${RE} ${SL}) (?:${AMT})(?:(?:,| und| sowie) ${AMT})*$`).test(c)
    const LIST = new RegExp(`\\b(?:essen|trinken)(?:,| und)? ((?:${AMT})(?:(?:,| und| sowie)? ${AMT})*)(?: (?:essen|trinken))?$`)
    const cj = (short ? `${c} essen` : c.replace(LIST, ' und $1 essen')).replace(/\b(fruhstuck|mittagessen|abendessen|snack)[.,]\s+(?=standardmassig|standardmaessig|taglich|jeden tag|immer)/g, '$1 ').replace(/\bstandardmaessig\b/g, 'standardmassig'), c1 = cj.split(/(?<!\d)[.!?]\s/)[0], sl = entrySlotOf(c1)
    const scope1 = slotIntentScope(c, today), asked = isQuestion(c + (endsAsked ? '?' : ''))
    const blocked = asked || /\b(nicht|kein|keine|keinen|keiner|nie|niemals|ohne)\b/.test(c) || /\?/.test(c) || /\?|^(darf|soll|kann|sollte|wie viel|wieviel|was|warum|welche)\b/.test(c1) || /\b(plane|erstelle|tausche|ersetze|setze|loesche|entferne|streiche|berechne|aendere)\b/.test(c1)
    const RECUR = /\b(jeden tag|taglich\w*|standardmassig|immer|jeden morgen|jeden mittag|jeden abend|alle tage)\b/
    const ENTRY = /\b(trag\w*|nimm|nehme|fuge|fuege|plane)\b.*\b(ein|auf|hinzu)\s*(?:(?:,|\s)\s*(?:das soll )?(?:fur )?(?:jeden tag|taglich|immer|alle tage)(?: gelten)?)?$/.test(c1) || /\b(eintragen|aufnehmen|hinzufugen)\b/.test(c1)
    if (sl && /\b(nicht|kein|keine|nie|niemals)\b/.test(c) && /\b(jeden tag|taglich|immer|alle tage|standardmassig)\b/.test(c) && /\b(trag\w*|nimm|nehme|plane|essen|haben|einplanen|eintragen)\b/.test(c1))
      return { kind: 'clarify', question: 'Alles klar – dann ändere ich nichts. Soll es nur für einen bestimmten Tag gelten? Sag z. B. „Trage heute zum Frühstück zwei Eier ein“.', options: [], notes: [] } as NluResult
    const single = (scope1.onlyDate || scope1.several) && (/\btrag\w*\b/.test(c1) || /\b(essen|trinken|einplanen|eintragen)\b/.test(c1))
    if (sl && !blocked && (single || RECUR.test(c1) || (ENTRY && RECUR.test(c))) && (ENTRY || /\b(essen|haben|trinken|einplanen|zu mir nehmen)\b/.test(c1))) {
      if (scope1.several && /\d|\b(ein|eine|einen|zwei|drei|vier|funf)\b/.test(c1)) return { kind: 'clarify', question: SEVERAL_TEXT[scope1.several], options: [], notes: [] } as NluResult
      const m = c1.match(/\b(?:jeden tag|taglich|immer|jeden morgen|jeden mittag|jeden abend|alle tage|fruhstuck|mittagessen|mittag|abendessen|abend|snack)\b(?!.*\b(?:jeden tag|taglich|immer|fruhstuck|mittagessen|mittag|abendessen|abend|snack)\b)\s*(.*?)\s*\b(?:essen|haben|trinken|einplanen|zu mir nehmen)\b/)
        ?? c1.match(/\b(?:fruhstuck|mittagessen|mittag|abendessen|abend|snack)\b(?!.*\b(?:fruhstuck|mittagessen|mittag|abendessen|abend|snack)\b)\s*(.*?)\s*\b(?:eintragen|aufnehmen|hinzufugen|ein|auf|hinzu)\s*(?:(?:,|\s)\s*(?:das soll )?(?:fur )?(?:jeden tag|taglich|immer|alle tage)(?: gelten)?)?$/)
      // „zwei hundert“ / „zweihundert“ / „zweihundertfünfzig“ → Ziffern (Zahlwörter vor den Mengen auflösen)
      const bodyRaw = /\b(?:\d|ein|zwei|drei|vier|funf|[a-z]{3,})/.test((m?.[1] ?? '').replace(/\b(heute|morgen|ubermorgen|nur|fur|am|bitte)\b/g, ' ')) ? m![1]
        // Lebensmittel VOR der Mahlzeit: „Trage täglich zwei Eier zum Frühstück ein“
        : c1.match(/\b(?:trag\w*|nimm|nehme|mochte|will)\b\s*(?:ich\s+)?(.*?)\s*\b(?:zum|zu|in|im|beim|als|fur)\s+(?:mein\w*\s+|das\s+|den\s+)?(?:taglich\w*\s+)?(?:fruhstuck|mittagessen|mittag|abendessen|abend|snack)\b/)?.[1] ?? ''
      const body = bodyRaw.replace(/\b(heute|morgen|ubermorgen|nur|jeden tag|taglich|immer|standardmassig)\b/g, ' ').replace(/\bmindestens\b|\bbitte\b|\bgerne\b/g, ' ')
        .replace(/\b([a-z]+?)\s+hundert\b/g, '$1hundert')
        .replace(/\bhalb(?:e|en|er)\b/g, '0.5')
        .replace(/\b[a-z]{4,}\b/g, w => { const v = /^(eine|einen|einem|einer|eins)$/.test(w) ? null : wordToNumber(w); return v !== null && v >= 2 ? String(v) : w })
      const items: { food_name: string; grams?: number; count?: number; ml?: number }[] = []
      const G: Record<string, number> = { kg: 1000, g: 1, gramm: 1 }, ML: Record<string, number> = { ml: 1, milliliter: 1, cl: 10, l: 1000, liter: 1000 }
      const add = (food_name: string, n: number, u?: string) => items.push({ food_name, ...(!u ? { count: n } : G[u] ? { grams: Math.round(n * G[u]) } : { ml: Math.round(n * ML[u]) }) })
      let bad = false
      const re = /(\d+(?:[.,]\d+)?|ein|eine|einen|zwei|drei|vier|funf)\s*(kg|g|gramm|ml|milliliter|cl|l|liter)?\s+(?:von\s+)?([a-z]{2,})/g
      const NOT_FOOD = /^(mal|male|stunden?|minuten?|tage|tagen|wochen|uhr|prozent|portionen?|scheiben?|stuecke?|stuck|essloeffel|teeloeffel|el|tl|kcal|gramm|ml|milliliter|cl|liter|glas|glaser|tasse|tassen|tag|woche)$/
      for (let x = re.exec(body); x; x = re.exec(body)) {
        const n = /^\d/.test(x[1]) ? Number(x[1].replace(',', '.')) : wordToNumber(x[1]) ?? 1
        if (/^(und|mit|zu|von|sowie|oder)$/.test(x[3])) continue
        if (NOT_FOOD.test(x[3]) || !(n > 0)) { items.length = 0; bad = true; break }
        add(x[3], n, x[2])
      }
      if (!bad && !items.length) {  // „Hackfleisch 200 g“ / „Eier 2“ (Menge nach dem Namen)
        const re2 = /([a-z]{3,})\s+(\d+(?:[.,]\d+)?)\s*(kg|g|gramm|ml|milliliter|cl|l|liter)?(?=\s+und\b|\s*,|\s*$)/g
        for (let x = re2.exec(body); x; x = re2.exec(body)) {
          if (NOT_FOOD.test(x[1]) || /^(und|mit|zu|von)$/.test(x[1])) continue
          const n = Number(x[2].replace(',', '.')); if (!(n > 0)) continue
          add(x[1], n, x[3])
        }
      }
      // Zutaten ohne Menge dürfen nicht stillschweigend wegfallen → Rückfrage
      if (!bad && items.length) {
        const segs = body.split(/\s+und\s+|,\s*|\s+sowie\s+/).map(x => x.trim()).filter(x => /[a-z]{3,}/.test(x))
        const lost = segs.find(sg => !items.some(i => sg.includes(fold(i.food_name))) && !/^(mindestens|bitte|gerne|immer|jeden tag|taglich)$/.test(sg))
        if (lost && segs.length > items.length) return { kind: 'clarify', question: `Wie viel „${lost}“ soll es sein (Gramm oder Stückzahl)? Ich ergänze es nicht ohne Menge.`, options: [], notes: [] } as NluResult
      }
      const plain = items.length || bad || scope1.onlyDate ? null : body.trim().match(/^([a-z]{3,})$/)?.[1]
      if (items.length && !bad) {
        const res = setSlotFoods({ type: 'set_slot_foods', slot: sl, items: items.slice(0, 6) }, state, today, scope1.onlyDate) as NluResult
        // Rest hinter dem Verb, der nicht zur Mahlzeit gehört: nennen statt still weglassen
        const tail = c1.match(/\b(?:essen|trinken) (?:und (.{3,})|(.*\d.*))$/)?.slice(1).find(Boolean)
        return tail && res.kind === 'clarify' ? { ...res, notes: [...res.notes, `Nicht übernommen: „${tail}“`] } : res
      }
      if (plain && !/^(etwas|mehr|nichts|das|es|alles)$/.test(plain)) return ensureFoodInSlot({ type: 'ensure_food_in_slot', food_name: plain, slot: sl }, state, today) as NluResult
    }
  }

  // ---- Mahlzeiten
  const slot = slotOf(c)
  if (slot || /\bmahlzeit\b/.test(c)) {
    const plan = state.plan, date = when.kind === 'date' ? when.date! : today
    const day = plan?.days.find(d => d.date === date)
    if (/(tausche|ersetze|wechsle|aendere|andere|anderes|alternative)/.test(c) && /(tausch|ersetz|wechsl|alternativ|anders|aender|ander)/.test(c)) {
      if (!plan || !day) return { kind: 'clarify', question: plan ? `Für ${date} gibt es keinen Plan. Welcher Tag ist gemeint?` : 'Es gibt noch keinen Plan.', options: [], notes: [] }
      return swapOptions(state, date, slot, /(proteinreich|eiweissreich|high protein|mehr protein|mehr eiweiss)/.test(c) ? 'protein' : undefined)
    }
    if (/(loesche|losche|entferne|streiche|lass .* weg)/.test(c) && day) { const meal = day.meals.find(m => m.slot === slot); if (meal) return { kind: 'commands', commands: [{ type: 'remove_meal', date, meal_id: meal.id }], notes: [] } }
    if (/(fuge|fuege|ergaenze|erganze).*(hinzu)|noch (ein|einen|eine)/.test(c) && slot && day) {
      const ctx = buildContext(state.foods, state.recipes, state.prefs)
      const alts = alternativesFor(slot, 250, ctx, day.meals.map(m => m.recipeId), 3)
      if (alts.length) return { kind: 'clarify', question: `Welche Mahlzeit (${SLOT_LABEL[slot]}) soll am ${date} ergänzt werden?`, options: alts.map(a => ({ label: `${a.recipe.name} (≈ ${Math.round(a.kcal)} kcal)`, commands: [{ type: 'add_meal', date, slot, recipe_id: a.recipe.id }] })), notes: [] }
    }
    const meal = day?.meals.find(m => m.slot === slot)
    if (meal && /(grosser|groesser|kleiner|halbiere|verdopple|portion|prozent|%)/.test(c)) {
      const pct = nums.find(n => /^\s*(%|prozent)/.test(c.slice(n.end)))
      let f: number | null = null
      if (/halbiere/.test(c)) f = meal.factor / 2; else if (/verdopple/.test(c)) f = meal.factor * 2
      else if (pct && /grosser|groesser|mehr/.test(c)) f = meal.factor * (1 + pct.value / 100); else if (pct && /kleiner|weniger/.test(c)) f = meal.factor * (1 - pct.value / 100)
      else { const n = nums.find(x => x.value > 0 && x.value <= 3 && /portion|fach|x\b/.test(c.slice(Math.max(0, x.start - 10), x.end + 10))); if (n) f = n.value }
      if (f !== null) return { kind: 'commands', commands: [{ type: 'set_portion', date, meal_id: meal.id, portion_factor: Math.round(f * 100) / 100 }], notes: [] }
    }
  }

  // ---- Lebensmittel hinzufügen (Nutzerwerte)
  if (/(fuge|fuege|lege).*(lebensmittel).*(hinzu|an)/.test(c) || /neues lebensmittel/.test(c) || FOOD_ADD.test(c)) return foodAddClause(c, nums)

  // ---- Persönliche Angaben („X und Y sind meine bevorzugten/präferierten Öle“, „ich bevorzuge …“, „ich esse gerne …“)
  const stmt = c.match(/^(.+?)\s+(?:sind|ist)\s+(?:meine|mein|meinen)\s+(?:bevorzugt\w*|pr[ae]*ferier\w*|lieblings\w*|favorit\w*)(?:\s+\w+)?$/)
    ?? c.match(/^ich\s+(?:bevorzuge|pr[ae]*ferier(?:e|en)|esse\s+(?:am\s+liebsten|gern|gerne)|nehme\s+(?:am\s+liebsten|gern|gerne)|verwende\s+(?:am\s+liebsten|gern|gerne))\s+(.+)$/)
  if (stmt && !/\b(kein\w*|ohne|nicht|nie|aber|ungern|allergi\w*|unvertr\w*)\b/.test(c)) {
    const names = stmt[1].replace(/^(?:meine|mein|die|das|der|mehr)\s+/, '').split(/\s*(?:,|\bund\b|\bsowie\b)\s*/).map(x => x.trim()).filter(Boolean).slice(0, 6)
    const found: Command[] = [], missing: string[] = []
    for (const n of names) {
      const f = findFood(state.foods, n)   // nur vollständiger Treffer – kein stilles Abschneiden des Satzes
      const hit = f.food ? f.food.name : null
      if (hit) found.push({ type: 'update_food_preferences', food_name: hit, preference: 'preferred' }); else missing.push(n)
    }
    if (found.length) return { kind: 'commands', commands: found, confirm: true, notes: missing.length ? [`Nicht eindeutig oder nicht in deiner Lebensmittelliste gefunden (nicht gespeichert): ${missing.join(', ')}.`] : [] }
    if (names.length) return { kind: 'clarify', question: `„${names.join('“, „')}“ finde ich nicht eindeutig in deiner Lebensmittelliste. Ich erfinde keine Nährwerte – du kannst das Lebensmittel mit Nährwerten pro 100 g anlegen („Neues Lebensmittel …“) oder es unter „Lebensmittel“ hinzufügen.`, options: [], notes: [] }
  }

  // ---- Lebensmittel-Präferenzen
  const pref = ((c: string) => {
    const rm = c.match(/(?:entferne|streiche|nimm|loesche|losche)\s+(.+?)\s+(?:aus|von|als)\s+(?:(?:meinen|meiner|den|der|die)\s+)?(bevorzugt\w*|favorit\w*)/)
    if (rm) return { p: (rm[2].startsWith('favorit') ? 'unfavorite' : 'not_preferred') as 'unfavorite' | 'not_preferred', name: rm[1] }
    // „nicht mehr ausschließen“ = wieder erlauben (Klasse B, wird bestätigt)
    const re = c.replace(/^(?:bitte|ich (?:moechte|mochte|will))\s+/, '').replace(/\s+bitte$/, '').match(/^(?:erlaube|erlaub|lass|lasse)\s+(?:mir\s+)?(?:(?!nicht\b|kein|weder|nie|(?:das|es|ihn|sie|mich|uns)\s+wieder)(.+?))\s+wieder(?:\s+zu)?$|^kein\w*\s+(.+?)\s+mehr\s+(?:ausschliessen|sperren)$|^(?:schliesse|schliess)\s+kein\w*\s+(.+?)\s+mehr\s+aus$|^(?:schliesse|schliess)\s+(.+?)\s+nicht\s+mehr\s+aus$|^(.+?)\s+nicht\s+mehr\s+ausschliessen$/)
    const reName = re?.slice(1).find(Boolean); if (reName) return { p: 'allowed' as const, name: reName }
    const ex = c.match(/(?:schliesse|schliess)\s+(.+?)\s+aus\b|\bich (?:mag|esse) (?:kein|keine|keinen|keinem|weder)\s+(.+?)(?:\s+mehr)?$|\bohne\s+(.+)$|\b(?:streiche|sperre)\s+(.+?)\s+(?:aus dem plan|vom plan)/)
    if (ex) return { p: 'excluded' as const, name: ex[1] ?? ex[2] ?? ex[3] ?? ex[4] }
    const pf = c.match(/(?:bevorzuge|bevorzuge mehr|mehr von|ich mag)\s+(?:bitte\s+)?(?:mehr\s+)?(.+?)(?:\s+besonders|\s+gerne|\s+sehr)?$/)
    if (pf && !/kein|\b(weder|nicht|nie|niemals|ungern|ohne)\b/.test(c)) return { p: 'preferred' as const, name: pf[1] }
    const fv = c.match(/(?:fuge|fuege|setze|nimm|markiere|mach|mache|speichere)\s+(.+?)\s+(?:zu|in|auf|als|zum)\s+(?:die\s+|meine\s+|meinen\s+|den\s+)?favorit/)
    if (fv) return { p: 'favorite' as const, name: fv[1] }
    const al = c.replace(/^(?:ich\s+(?:moechte|mochte|will)\s+|bitte\s+)/, '').match(/(.+?)\s+wieder\s+(?:erlauben|zulassen)/)
    if (al) return { p: 'allowed' as const, name: al[1] }
    return null
  // Klammerzusätze aus Listennamen („Gouda (48 % Fett i. Tr.)“) weglassen; andere Klammern („(nicht)“, „(außer im Kuchen)“) bleiben Teil des Wunsches
  })(c.replace(/\(([^)]*)\)/g, (_, x: string) => state.foods.some(f => parenKey(f.name) === x.replace(/[^a-z0-9]+/g, '')) ? ' ' : ` ${x} `).replace(/ {2,}/g, ' ').trim())
  if (pref && pref.name) {
    // Fragen („Gibt es ein Rezept ohne Eier?“) ändern nie eine Einstellung
    if (endsAsked || pref.p === 'excluded' && (isQuestion(c) || /^(gibt es|hast du|zeig|nenn|such|was|welche|kannst)\b/.test(c))) return none
    // Verneinung im Befehl („Schließe keine Eier mehr aus“, „Nimm keinen Lachs in die Favoriten“) kehrt den Sinn um: nachfragen, nichts ändern
    const NEG = /\b(kein\w*|weder|nicht|nie|niemals|nichts)\b/
    const said = pref.p === 'allowed' ? pref.name : c.split(/\b(?:weil|denn|da ich)\b/)[0]   // Begründung („…, weil ich ihn nicht mag“) zählt nicht
    if (NEG.test(/^(?:.*\b)?ich (?:mag|esse) (?:kein\w*|weder)\b/.test(said) ? said.replace(/\b(kein\w*|weder)\b/g, ' ') : said) || (pref.p === 'allowed' && /^(kein\w*|weder|nie|nicht)\b/.test(c) && !/\bmehr\b/.test(c))) return { kind: 'clarify', question: 'Ich bin nicht sicher, was du meinst, und habe dazu nichts geändert. Sag bitte z. B. „Schließe Lachs aus“, „Ich möchte Lachs wieder erlauben“ oder „Bevorzuge Lachs“.', options: [], notes: [] }
    // Jedes genannte Lebensmittel einzeln auflösen; bleibt eines offen, wird nichts ausgeführt
    const STOP = /^(alle|allen|und|oder|sowie|noch|auch|weder|kein|keine|keinen|keinem|keiner|das|die|den|der|dem|einen|eine|ein|bitte|mehr|dauerhaft|generell|immer|ab|jetzt|sofort|essen|gern|gerne|besonders|sehr|,)$/
    const slotName = firstSlot(c), day = when.kind !== 'none' && when.kind !== 'permanent'
    const words = pref.name.split(/\b(?:weil|denn|wegen)\b/)[0].replace(/\b(?:zum|beim|am|im|in|fur|als)\s+(?:(?:das|dem|den|die|mein\w*|nachsten|kommenden)\s+)?(?:fruhstuck\w*|mittag\w*|abend\w*|snacks?|zwischenmahlzeit\w*|vormittag|nachmittag|morgen|wochenende|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonnabend|sonntag)\b/g, ' ').split(/[^a-z0-9]+/).filter(w => w && !STOP.test(w) && !(day && /^(heute|morgen|ubermorgen)$/.test(w)))
    const family = pref.p === 'excluded' || pref.p === 'allowed'
    const found: { q: string; foods: { name: string }[] }[] = [], open: string[] = []
    for (let i = 0; i < words.length;) {
      let n = Math.min(8, words.length - i), foods: { name: string }[] = []
      for (; n >= 1; n--) {
        const q = words.slice(i, i + n).join(' ')
        // Eigenschaftswort allein ist kein Lebensmittel („rote Paprika“ ≠ Rote Bete)
        if (n === 1 && /^(rot|grun|gelb|weiss|schwarz|frisch|roh|reif|gekocht|gebraten|gerieben|getrocknet|natur|bio)(e|en|er|es|em)?$/.test(q)) break
        const full = n > 1 ? state.foods.filter(x => nameKey(x.name) === q) : []; if (full.length) { foods = full; break }
        const one = foodFor(state, q); foods = family ? foodFamily(state, q) : one ? [one] : []; if (pref.p === 'allowed') { const ex = foods.filter(f => state.prefs.excludedFoods.some(id => state.foods.find(x => x.id === id)?.name === f.name)); if (ex.length) foods = ex } if (foods.length) break
      }
      if (foods.length) { found.push({ q: words.slice(i, i + n).join(' '), foods }); i += n } else if (n === 1 && i < words.length - 1) i++; else { open.push(words[i]); i++ }
    }
    const cmdOf = (name: string): Command => ({ type: 'update_food_preferences', food_name: name, preference: pref.p })
    const all = [...new Set(found.flatMap(x => x.foods.map(f => f.name)))], short = (a: string[]) => a.length > 4 ? `${a.slice(0, 4).join(', ')} …` : a.join(', ')
    if (open.length || !found.length) {
      if (!family && words.length === 1) { const cands = state.foods.filter(x => fold(x.name).startsWith(words[0]) || fold(x.name).includes(` ${words[0]}`)).slice(0, 4); if (cands.length > 1) return { kind: 'clarify', question: `Welches Lebensmittel ist „${words[0]}“ gemeint?`, options: cands.map(x => ({ label: x.name, commands: [cmdOf(x.name)] })), notes: [] } }
      return { kind: 'clarify', question: `„${titleCase((open.length ? open : words).join(' '))}“ finde ich nicht in deiner Lebensmittelliste. Wie heißt es dort genau? Neue Lebensmittel legst du unter „Meine Lebensmittel“ mit „+ Eigenes“ an. Es wurde noch nichts geändert.`, options: [], notes: [] }
    }
    const verb = { excluded: 'ausschließen', allowed: 'wieder erlauben', preferred: 'bevorzugen', favorite: 'als Favorit speichern', unfavorite: 'aus den Favoriten nehmen', not_preferred: 'nicht mehr bevorzugen' }[pref.p]
    const amb = found.filter(x => x.foods.length > 1)
    // Nur für eine Mahlzeit, einen Tag oder als Nebenbemerkung („Kuchen ohne Eier“): nie ungefragt dauerhaft ausschließen
    const cooked = /\b(gekocht|gebraten|gerieben|getrocknet|roh|reif)(e|en|er|es|em)?\b/.test(words.join(' ')) && !found.some(x => /gekocht|gebraten|gerieben|getrocknet|roh|reif/.test(x.q))
    const casual = day || pref.p === 'excluded' && (cooked || !!slotName || (/\bohne\b/.test(c) && !/^(?:bitte |ich (?:mochte|will|esse|lebe) |ernahre mich |alles |immer |nur )*ohne\b/.test(c)))
    if (amb.length || casual) {
      const opts = [{ label: all.length > 1 ? `Alle ${all.length} dauerhaft ${verb}` : `${all[0]} dauerhaft ${verb}`, commands: all.map(cmdOf) }]
      if (found.length === 1 && all.length > 1) opts.push(...found[0].foods.slice(0, 3).map(f => ({ label: `Nur ${f.name}`, commands: [cmdOf(f.name)] })))
      return { kind: 'clarify', question: `Soll ich ${all.length > 1 ? 'diese Lebensmittel' : all[0]} dauerhaft ${verb}${all.length > 1 ? `: ${short(all)}` : ''}?${casual && pref.p === 'excluded' ? ' Für eine einzelne Mahlzeit oder einen Tag kannst du stattdessen „Tausche das Mittagessen“ sagen.' : ''}`, options: opts, notes: [] }
    }
    return { kind: 'commands', commands: all.map(cmdOf), notes: [] }
  }
  void rawHas; void STYLE_LABEL; void whenNote
  return none
}

const parenKey = (n: string) => (fold(n).match(/\(([^)]*)\)/)?.[1] ?? '-').replace(/[^a-z0-9]+/g, '')
const nameKey = (n: string) => fold(n).replace(/\([^)]*\)/g, ' ').split(/[^a-z0-9]+/).filter(Boolean).join(' ')
const whenNote = (_: When) => ''
const titleCase = (s: string) => s.split(' ').map(w => (w ? w[0].toUpperCase() + w.slice(1) : w)).join(' ')

/** Austausch-Vorschläge für eine Mahlzeit (Engine-geprüft erst bei Auswahl). `focus:'protein'` sortiert nach Eiweißdichte. */
export function swapOptions(state: AppState, date: string, slot: MealSlot | undefined, focus?: 'protein'): NluResult {
  const plan = state.plan, day = plan?.days.find(d => d.date === date)
  if (!plan || !day) return { kind: 'clarify', question: plan ? `Für ${date} gibt es keinen Plan. Welcher Tag ist gemeint?` : 'Es gibt noch keinen Plan.', options: [], notes: [] }
  const meal = day.meals.find(m => m.slot === slot) ?? (slot ? undefined : day.meals[0])
  if (!meal) return { kind: 'clarify', question: `Am ${date} gibt es kein ${slot ? SLOT_LABEL[slot] : 'Gericht'} im Plan.`, options: [], notes: [] }
  const ctx = buildContext(state.foods, state.recipes, state.prefs), kc = mealMacros(meal, ctx.recipes, ctx.foods, ctx.oils).kcal
  const wantProtein = focus === 'protein'
  const alts = wantProtein
    ? alternativesFor(meal.slot, kc, ctx, [meal.recipeId], 14).map(a => ({ ...a, pd: (ctx.base.get(a.recipe.id)?.protein ?? 0) / Math.max(1, ctx.base.get(a.recipe.id)?.kcal ?? 1) })).sort((a, b) => b.pd - a.pd).slice(0, 3)
    : alternativesFor(meal.slot, kc, ctx, [meal.recipeId], 3)
  if (!alts.length) return { kind: 'clarify', question: 'Mit deinen Einstellungen gibt es keine passende Alternative.', options: [], notes: [] }
  return { kind: 'clarify', question: `Wodurch soll ${ctx.recipes.get(meal.recipeId)?.name} (${SLOT_LABEL[meal.slot]}, ${date}) ersetzt werden?${wantProtein ? ' (eiweißreichste Varianten zuerst)' : ''}`, options: alts.map(a => ({ label: `${a.recipe.name} (≈ ${Math.round(a.kcal)} kcal${wantProtein ? `, ${Math.round((ctx.base.get(a.recipe.id)?.protein ?? 0) * a.factor)} g Eiweiß` : ''})`, commands: [{ type: 'swap_meal', date, meal_id: meal.id, recipe_id: a.recipe.id }] })), notes: [] }
}

/** Antwort auf eine Rückfrage (z. B. „3000“ nach „Auf wie viele Kalorien …?“). */
export function followUp(pending: Pending, text: string, input: NluInput): NluResult {
  const t = fold(text)
  if (pending.intent === 'calorie_value') {
    const n = /\d ?(g|gramm|ml|kg|eier|stuck)\b/.test(t) && !/kcal|kalorien/.test(t) ? undefined : findNumbers(t).find(x => x.value >= 100 && x.value <= 20000)
    // Etwas anderes gesagt: die offene Rückfrage darf neue Befehle nicht blockieren
    if (!n) { const other = parseCommands(text, input); if (other.kind !== 'none') return other }
    if (!n) return { kind: 'clarify', question: 'Ich habe keine Zahl verstanden. Auf wie viele Kalorien soll das Ziel geändert werden?', options: [], pending, notes: [] }
    const base = pending.relative ? (pending.scope === 'permanent' || !input.state.plan ? kcalTarget(input.state.profile) : targetFor(input.state.plan, pending.date ?? input.today)) : 0
    const kcal = pending.relative ? base + pending.relative * n.value : n.value
    const when = parseWhen(t, input.today)
    const scope = when.kind === 'permanent' ? 'permanent' : when.kind === 'date' ? 'date' : pending.scope
    return { kind: 'commands', commands: [{ type: 'update_calorie_target', kcal: Math.round(kcal), scope, ...(scope === 'date' ? { date: when.date ?? pending.date } : {}) }], notes: [] }
  }
  if (pending.intent === 'slot_amounts') {
    const r = slotAmounts(pending, text, input.state, input.today); if (r) return r
    const other = parseCommands(text, input); if (other.kind !== 'none') return other
    return /\d|\b(gramm|milliliter|ein\w*|zwei|drei|\w*hundert\w*|\w*zig)\b/.test(t) ? { kind: 'clarify', question: `Das passt noch nicht zu ${pending.names.length === 1 ? pending.names[0] : `den ${pending.names.length} Zutaten`}. Bitte nenne je eine Menge für: ${pending.names.join(', ')}.`, options: [], pending, notes: [] } : { kind: 'none' }
  }
  if (ackKind(text) === 'yes' || /^(ja|jap|genau|stimmt|richtig|pro 100)/.test(t)) return { kind: 'commands', commands: [{ type: 'add_food', name: pending.name, per100: pending.vals, user_stated: true }], notes: [] }
  return { kind: 'none' }
}
