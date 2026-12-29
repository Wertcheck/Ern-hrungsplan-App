/**
 * Tier 1: Strukturierte Ausgabe eines lokalen Sprachmodells → App-Befehle.
 *
 * Grundsätze:
 *  - Das Modell wählt nur eine ABSICHT (oder bis zu MAX_MULTI Absichten in „multi“) mit einfachen Parametern. Es rechnet nicht
 *    (Deltas/Tagesoffsets statt Summen/Datumsarithmetik) und kennt keine IDs; diese löst der Code deterministisch auf.
 *  - Jede Antwort wird streng geparst und mit Zod geprüft. Alles Unbekannte/Unvollständige wird verworfen – es entsteht NIE eine Aktion.
 *  - Aus einer gültigen Absicht werden Engine-Befehle; die Ernährungs-Engine (evaluateBatch/commit) prüft sie danach erneut
 *    (Klassen, Grenzen, Konflikte, Nährwerte, Vorschau). Das Modell legt keine Nährwerte fest.
 *  - Nur-Nutzer-Aktionen (`USER_ONLY` der Engine: Allergien, Einwilligungen, Profil, Lebensmittel mit Nährwerten …) werden hart abgelehnt
 *    (Schema UND `aiAllowed` auf jedem erzeugten Befehl).
 *  - Fehlende/mehrdeutige Angaben (heute/dauerhaft, Rezept, Mahlzeit, Lebensmittel) werden nachgefragt, nie geraten.
 */
import { z } from 'zod'
import type { AppState, Food, MealSlot, PlannedMeal, Recipe, Style } from '../../domain/types'
import { SLOT_LABEL, STYLE_LABEL } from '../../domain/types'
import { findFood } from '../actions'
import { gramsPerMl } from '../../domain/nutrition'
import { fold, swapOptions, type NluResult } from '../nlu'
import { aiAllowed, PAGES, USER_ONLY } from '../engineExt'
import { kcalTarget } from '../../domain/nutrition'
import { targetFor } from '../../domain/planner'

const STYLES = ['carnivore', 'vegan', 'vegetarisch', 'pescetarisch', 'flexitarisch', 'keto', 'lowcarb', 'highprotein', 'paleo', 'mediterran', 'basisch', 'mischkost'] as const
const SLOTS = ['fruehstueck', 'mittag', 'abend', 'snack'] as const
const PREFS = ['favorite', 'unfavorite', 'preferred', 'not_preferred', 'excluded'] as const
const WEEKDAYS = ['montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag', 'sonntag'] as const
const WD_INDEX: Record<(typeof WEEKDAYS)[number], number> = { sonntag: 0, montag: 1, dienstag: 2, mittwoch: 3, donnerstag: 4, freitag: 5, samstag: 6 }
const SHOP_OPS = ['add', 'remove', 'check', 'uncheck'] as const
const RULE_KINDS = ['exclude_group', 'exclude_category', 'exclude_term', 'max_carb_pct', 'min_protein_pct', 'max_fat_pct'] as const
export const MAX_MULTI = 5
const int = (min: number, max: number) => z.number().int().min(min).max(max)
const txt = (max = 80) => z.string().min(1).max(max)

const SINGLE_INTENTS = [
  'update_calorie_target', 'update_macros', 'set_diets', 'update_nutrition_goal', 'update_activity_level', 'update_weight', 'update_target_weight', 'delete_weight',
  'update_food_preferences', 'update_food', 'swap_meal_request', 'add_meal', 'ensure_food_in_slot', 'set_slot_foods', 'remove_meal', 'set_portion', 'set_eaten', 'regenerate_plan', 'create_plan',
  'create_recipe', 'update_recipe', 'set_recipe_favorite', 'delete_recipe', 'update_shopping_list', 'shopping_reset', 'update_pantry', 'update_oil_preferences',
  'set_custom_rule', 'navigate', 'restore_previous_calorie_target', 'undo_last', 'clarify', 'none',
] as const
export const LLM_INTENTS = [...SINGLE_INTENTS, 'multi'] as const

const o = <T extends z.ZodRawShape>(s: T) => z.object(s).strict()
/** Tagesangabe: genau eine Form genügt (Priorität date > weekday > day_offset). */
const when = { day_offset: int(-60, 60).optional(), weekday: z.enum(WEEKDAYS).optional(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }
const ingredient = o({ food_name: txt(), grams: z.number().min(0.1).max(3000) })

const singleSchema = z.discriminatedUnion('type', [
  o({ type: z.literal('update_calorie_target'), kcal: int(800, 6000).optional(), delta_kcal: int(-3000, 3000).optional(), scope: z.enum(['today', 'permanent', 'date']).optional(), ...when }),
  o({ type: z.literal('update_macros'), protein_g: int(0, 600).optional(), carbs_g: int(0, 1000).optional(), fat_g: int(0, 500).optional(), reset: z.boolean().optional() }),
  o({ type: z.literal('set_diets'), styles: z.array(z.enum(STYLES)).min(1).max(4), mode: z.enum(['set', 'add', 'remove']).optional(), day_offset: int(-60, 60).optional() }),
  o({ type: z.literal('update_nutrition_goal'), goal: z.enum(['halten', 'reduzieren', 'aufbauen', 'ausgewogen']) }),
  o({ type: z.literal('update_activity_level'), activity: z.enum(['sitzend', 'leicht', 'moderat', 'hoch']) }),
  o({ type: z.literal('update_weight'), kg: z.number().min(30).max(300), ...when }),
  o({ type: z.literal('update_target_weight'), kg: z.number().min(30).max(300) }),
  o({ type: z.literal('delete_weight'), ...when }),
  o({ type: z.literal('update_food_preferences'), food_name: txt(), preference: z.enum(PREFS) }),
  o({ type: z.literal('update_food'), food_name: txt(), new_name: txt().optional(), category: txt(30).optional() }),
  o({ type: z.literal('swap_meal_request'), slot: z.enum(SLOTS), focus: z.enum(['protein', 'none']).optional(), recipe_name: txt(120).optional(), ...when }),
  o({ type: z.literal('add_meal'), slot: z.enum(SLOTS), recipe_name: txt(120), portion_factor: z.number().min(0.25).max(3).optional(), ...when }),
  o({ type: z.literal('ensure_food_in_slot'), food_name: txt(), slot: z.enum(SLOTS), scope: z.enum(['week', 'plan']).optional() }),
  o({ type: z.literal('set_slot_foods'), slot: z.enum(SLOTS), items: z.array(o({ food_name: txt(), grams: z.number().min(1).max(3000).optional(), count: z.number().min(0.5).max(20).optional() })).min(1).max(6), scope: z.enum(['week', 'plan']).optional() }),
  o({ type: z.literal('remove_meal'), slot: z.enum(SLOTS), ...when }),
  o({ type: z.literal('set_portion'), slot: z.enum(SLOTS), portion_factor: z.number().min(0.25).max(3), ...when }),
  o({ type: z.literal('set_eaten'), slot: z.enum(SLOTS), eaten: z.boolean(), ...when }),
  o({ type: z.literal('regenerate_plan'), range: z.enum(['day', 'week', 'month']), ...when }),
  o({ type: z.literal('create_plan'), days: int(1, 31), ...when }),
  o({ type: z.literal('create_recipe'), name: txt(), slots: z.array(z.enum(SLOTS)).min(1).max(4), ingredients: z.array(ingredient).min(1).max(12), steps: z.array(z.string().max(300)).max(10).optional() }),
  o({ type: z.literal('update_recipe'), recipe_name: txt(120), new_name: txt().optional(), slots: z.array(z.enum(SLOTS)).min(1).max(4).optional(), ingredients: z.array(ingredient).min(1).max(12).optional(), steps: z.array(z.string().max(300)).max(10).optional() }),
  o({ type: z.literal('set_recipe_favorite'), recipe_name: txt(120), favorite: z.boolean() }),
  o({ type: z.literal('delete_recipe'), recipe_name: txt(120) }),
  o({ type: z.literal('update_shopping_list'), op: z.enum(SHOP_OPS), name: txt(), amount: z.string().max(60).optional() }),
  o({ type: z.literal('shopping_reset'), op: z.enum(['restore_removed', 'clear_checked']) }),
  o({ type: z.literal('update_pantry'), op: z.enum(['add', 'remove', 'clear']), food_name: txt().optional() }),
  o({ type: z.literal('update_oil_preferences'), preferred_oils: z.array(txt()).max(8).optional(), excluded_oils: z.array(txt()).max(8).optional(), main_oil: txt().optional(), warm_oil: txt().optional(), cold_oil: txt().optional() }),
  o({ type: z.literal('set_custom_rule'), op: z.enum(['add', 'remove', 'toggle']), rule_name: txt(60), rule_kind: z.enum(RULE_KINDS).optional(), rule_value: z.union([z.string().max(60), z.number().min(0).max(100)]).optional() }),
  o({ type: z.literal('navigate'), page: z.enum(PAGES) }),
  o({ type: z.literal('restore_previous_calorie_target') }),
  o({ type: z.literal('undo_last') }),
  o({ type: z.literal('clarify'), question: z.string().min(1).max(300) }),
  o({ type: z.literal('none') }),
])
export type LlmSingle = z.infer<typeof singleSchema>
export const llmActionSchema = z.discriminatedUnion('type', [
  ...singleSchema.options,
  o({ type: z.literal('multi'), actions: z.array(singleSchema).min(1).max(MAX_MULTI) }),
])
export type LlmAction = z.infer<typeof llmActionSchema>

/** JSON-Schema (als String) für die Grammatik-gestützte Erzeugung (xgrammar): ein Objekt oder „multi“ mit bis zu 5 gleichartigen Objekten. */
const SCHEMA_PROPS = {
  kcal: { type: 'integer' }, delta_kcal: { type: 'integer' }, scope: { enum: ['today', 'permanent', 'date', 'week', 'plan'] },
  day_offset: { type: 'integer' }, weekday: { enum: [...WEEKDAYS] }, date: { type: 'string' },
  protein_g: { type: 'integer' }, carbs_g: { type: 'integer' }, fat_g: { type: 'integer' }, reset: { type: 'boolean' },
  styles: { type: 'array', items: { enum: [...STYLES] } }, mode: { enum: ['set', 'add', 'remove'] },
  goal: { enum: ['halten', 'reduzieren', 'aufbauen', 'ausgewogen'] }, activity: { enum: ['sitzend', 'leicht', 'moderat', 'hoch'] }, kg: { type: 'number' },
  food_name: { type: 'string' }, preference: { enum: [...PREFS] }, new_name: { type: 'string' }, category: { type: 'string' },
  items: { type: 'array', items: { type: 'object', properties: { food_name: { type: 'string' }, grams: { type: 'number' }, count: { type: 'number' } } } },
  slot: { enum: [...SLOTS] }, focus: { enum: ['protein', 'none'] }, recipe_name: { type: 'string' }, portion_factor: { type: 'number' }, eaten: { type: 'boolean' },
  range: { enum: ['day', 'week', 'month'] }, days: { type: 'integer' },
  name: { type: 'string' }, slots: { type: 'array', items: { enum: [...SLOTS] } }, steps: { type: 'array', items: { type: 'string' } },
  ingredients: { type: 'array', items: { type: 'object', properties: { food_name: { type: 'string' }, grams: { type: 'number' } } } },
  favorite: { type: 'boolean' }, op: { enum: ['add', 'remove', 'check', 'uncheck', 'clear', 'toggle', 'restore_removed', 'clear_checked'] }, amount: { type: 'string' },
  preferred_oils: { type: 'array', items: { type: 'string' } }, excluded_oils: { type: 'array', items: { type: 'string' } }, main_oil: { type: 'string' }, warm_oil: { type: 'string' }, cold_oil: { type: 'string' },
  rule_name: { type: 'string' }, rule_kind: { enum: [...RULE_KINDS] }, rule_value: { type: ['string', 'number'] },
  page: { enum: [...PAGES] }, question: { type: 'string' },
}
const SINGLE_JSON = { type: 'object', properties: { type: { enum: [...SINGLE_INTENTS] }, ...SCHEMA_PROPS }, required: ['type'] }
export const LLM_JSON_SCHEMA: string = JSON.stringify({
  type: 'object',
  properties: { ...SINGLE_JSON.properties, type: { enum: [...LLM_INTENTS] }, actions: { type: 'array', maxItems: MAX_MULTI, items: SINGLE_JSON } },
  required: ['type'],
})

/** Kompakt gehalten: das 1B-Modell hat nur ca. 1280 Token Kontext (Prompt + Antwort). */
export const buildSystemPrompt = (): string => `Du bist der Befehlserkenner einer Ernährungsplaner-App. Du führst nichts aus. Antworte NUR mit EINEM JSON-Objekt, ohne Text.
Mehrere Befehle in einem Satz: {"type":"multi","actions":[...]} (höchstens ${MAX_MULTI}).
Tag (+Tag): "day_offset" (0 heute, 1 morgen, -1 gestern) ODER "weekday" (montag..sonntag) ODER "date" (JJJJ-MM-TT, nur wenn genannt).
Rechne nie selbst, erfinde nichts. Allergien, Medikamente, Profil, Einwilligungen, neue Lebensmittel/Nährwerte, Medizin: {"type":"none"}. Unklar/fehlt etwas: {"type":"clarify","question":"..."}.
Typen und Felder:
update_calorie_target: kcal ODER delta_kcal (300 / -200), scope today|permanent|date (+Tag). Fehlt heute/dauerhaft: scope WEGLASSEN.
update_macros: protein_g, carbs_g, fat_g, reset
set_diets: styles (${STYLES.join(',')}), mode set|add|remove
update_nutrition_goal: goal halten|reduzieren|aufbauen|ausgewogen; update_activity_level: activity sitzend|leicht|moderat|hoch
update_weight: kg (+Tag); delete_weight (+Tag); update_target_weight: kg
update_food_preferences: food_name, preference ${PREFS.join('|')}; update_food: food_name, new_name
swap_meal_request: slot (+Tag), focus protein, recipe_name; add_meal: slot, recipe_name, portion_factor (+Tag); set_slot_foods (täglich Mengen): slot, items [{food_name,grams|count}], scope week|plan; ensure_food_in_slot: food_name, slot; remove_meal: slot (+Tag); set_portion: slot, portion_factor 0.25-3 (+Tag)
set_eaten: slot, eaten true|false (+Tag); regenerate_plan: range day|week|month (+Tag); create_plan: days (+Tag)
create_recipe: name, slots, ingredients [{food_name,grams}]; update_recipe: recipe_name, new_name, slots, ingredients; set_recipe_favorite: recipe_name, favorite; delete_recipe: recipe_name
update_shopping_list: op add|remove|check|uncheck, name, amount; shopping_reset: op restore_removed|clear_checked
update_pantry (Kühlschrank): op add|remove|clear, food_name; update_oil_preferences: preferred_oils, excluded_oils, main_oil, warm_oil, cold_oil
set_custom_rule: op add|remove|toggle, rule_name, rule_kind, rule_value; navigate: page ${PAGES.join('|')}
restore_previous_calorie_target; undo_last; none. slot: ${SLOTS.join('|')}.
Beispiele:
"Ich möchte heute 3.000 kcal essen." -> {"type":"update_calorie_target","kcal":3000,"scope":"today"}
"Ich möchte 3000 kcal essen." -> {"type":"update_calorie_target","kcal":3000}
"Setz bitte 500 g Hähnchenbrust auf die Einkaufsliste." -> {"type":"update_shopping_list","op":"add","name":"Hähnchenbrust","amount":"500 g"}
"Ich habe heute das Mittagessen gegessen." -> {"type":"set_eaten","slot":"mittag","eaten":true,"day_offset":0}
"Frühstück morgen nur halbe Portion." -> {"type":"set_portion","slot":"fruehstueck","portion_factor":0.5,"day_offset":1}
"Plane 7 Tage ab Montag, dann Einkaufsliste öffnen." -> {"type":"multi","actions":[{"type":"create_plan","days":7,"weekday":"montag"},{"type":"navigate","page":"einkauf"}]}
"Ändere es." -> {"type":"clarify","question":"Was soll ich ändern?"}
"Erkläre mir Keto." -> {"type":"none"}`

// ---------------------------------------------------------------- strenger Parser
export type ParseResult = { ok: true; value: LlmAction } | { ok: false; error: string; /** Nur-Nutzer-Aktion: höfliche Ablehnung statt erneutem Versuch */ refused?: string }

export const USER_ONLY_TEXT = 'Das darf nur ich als Nutzer selbst ändern (Einstellungen bzw. Formulare): Allergien/Unverträglichkeiten, Einwilligungen, Profil, Kalorienmodus, neue Lebensmittel mit Nährwerten oder deren Löschen. Die Sprach-KI kann das nicht übernehmen.'
const userOnlyType = (raw: unknown): boolean => {
  const t = (raw as { type?: unknown } | null)?.type
  if (typeof t === 'string' && USER_ONLY.has(t)) return true
  const acts = (raw as { actions?: unknown } | null)?.actions
  return Array.isArray(acts) && acts.some(x => userOnlyType(x))
}

/** Erlaubt: genau ein JSON-Objekt, optional in einem einzelnen Markdown-Codeblock. Alles andere (Prosa, mehrere Objekte, Arrays) wird verworfen. */
export function parseModelOutput(text: string): ParseResult {
  let t = (text ?? '').trim()
  const fence = t.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)
  if (fence) t = fence[1].trim()
  if (!t) return { ok: false, error: 'Leere Antwort.' }
  if (!t.startsWith('{') || !t.endsWith('}')) return { ok: false, error: 'Die Antwort ist kein reines JSON-Objekt (Text vor oder nach dem JSON).' }
  let raw: unknown
  try { raw = JSON.parse(t) } catch (e) { return { ok: false, error: `Kein gültiges JSON: ${(e as Error).message.slice(0, 120)}` } }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'JSON ist kein Objekt.' }
  if (userOnlyType(raw)) return { ok: false, error: 'Schema verletzt: type: Nur-Nutzer-Aktion (nicht durch die KI erlaubt)', refused: USER_ONLY_TEXT }
  const r = llmActionSchema.safeParse(raw)
  if (!r.success) return { ok: false, error: `Schema verletzt: ${r.error.issues.slice(0, 3).map(i => `${i.path.join('.') || 'type'}: ${i.message}`).join('; ')}` }
  return { ok: true, value: r.data }
}

// ---------------------------------------------------------------- Auflösung in App-Befehle
export type Resolved = NluResult | { kind: 'invalid'; reason: string }
type Cmd = Record<string, unknown> & { type: string }
type When = { day_offset?: number; weekday?: (typeof WEEKDAYS)[number]; date?: string }
const addDays = (d: string, n: number) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }
const validIso = (d: string) => { const x = new Date(d + 'T00:00:00Z'); return !Number.isNaN(x.getTime()) && x.toISOString().slice(0, 10) === d }
const ask = (question: string): Resolved => ({ kind: 'clarify', question, options: [], notes: [] })
const cmds = (commands: Cmd[], notes: string[] = []): Resolved => ({ kind: 'commands', commands, notes })

/** Tag aus den (bis zu drei) Zeitfeldern. `undefined` = keine Angabe, `null` = ungültiges Datum. Wochentag = nächster solcher Tag nach heute (wie die Regel-Erkennung). */
function dayOf(a: When, today: string): string | undefined | null {
  if (a.date !== undefined) return validIso(a.date) ? a.date : null
  if (a.weekday) { const cur = new Date(today + 'T00:00:00Z').getUTCDay(); let diff = (WD_INDEX[a.weekday] - cur + 7) % 7; if (diff === 0) diff = 7; return addDays(today, diff) }
  if (a.day_offset !== undefined) return addDays(today, a.day_offset)
  return undefined
}
const BAD_DATE = 'Welches Datum ist gemeint? Bitte nenne den Tag noch einmal (z. B. „morgen“ oder „Freitag“).'

/** Lebensmittel eindeutig finden → Befehl; sonst Rückfrage (mehrere Treffer: Auswahl). */
function foodRef(state: AppState, name: string, build: (foodName: string) => Cmd): Resolved {
  if (/^(excluded|allowed)$/.test(String(build(name).preference))) { const fam = foodFamily(state, name); if (fam.length > 1) return { kind: 'clarify', question: `Welches Lebensmittel ist „${name}“ gemeint?`, options: [{ label: `Alle ${fam.length}`, commands: fam.map(x => build(x.name)) }, ...fam.slice(0, 3).map(x => ({ label: x.name, commands: [build(x.name)] }))], notes: [] } }
  const f = foodFor(state, name)
  if (f) return cmds([build(f.name)])
  const q = fold(name)
  const cands = /^(saft|safte|gemuse|gemuese|huhn|weizen)$/.test(q) ? [] : state.foods.filter(x => fold(x.name).startsWith(q) || fold(x.name).includes(` ${q}`)).slice(0, 4)
  if (cands.length) return { kind: 'clarify', question: `Welches Lebensmittel ist „${name}“ gemeint?`, options: cands.map(x => ({ label: x.name, commands: [build(x.name)] })), notes: [] }
  return ask(`„${name}“ finde ich nicht in deiner Lebensmittelliste. Wie heißt es dort genau?`)
}
/** Rezept eindeutig finden → Befehl; sonst Rückfrage. */
function recipeRef(state: AppState, name: string, build: (r: Recipe) => Cmd): Resolved {
  const q = fold(name)
  let c = state.recipes.filter(r => fold(r.name) === q)
  if (!c.length) c = state.recipes.filter(r => fold(r.name).startsWith(q))
  if (!c.length) c = state.recipes.filter(r => fold(r.name).includes(q))
  if (c.length === 1) return cmds([build(c[0])])
  if (!c.length) return ask(`Das Rezept „${name}“ finde ich nicht. Wie heißt es genau?`)
  return { kind: 'clarify', question: `Welches Rezept ist „${name}“ gemeint?`, options: c.slice(0, 4).map(r => ({ label: r.name, commands: [build(r)] })), notes: [] }
}
/** Mahlzeit eines Tages anhand des Slots; mehrere Mahlzeiten im selben Slot → Auswahl, keine → Rückfrage. */
function mealRef(state: AppState, date: string, slot: MealSlot, build: (m: PlannedMeal) => Cmd): Resolved {
  const plan = state.plan
  if (!plan) return ask('Es gibt noch keinen Plan. Soll ich zuerst einen Plan erstellen?')
  const day = plan.days.find(d => d.date === date)
  if (!day) return ask(`Für ${date} gibt es keinen Plan. Welcher Tag ist gemeint?`)
  const ms = day.meals.filter(m => m.slot === slot)
  if (!ms.length) return ask(`Am ${date} gibt es kein ${SLOT_LABEL[slot]} im Plan. Welche Mahlzeit ist gemeint?`)
  if (ms.length === 1) return cmds([build(ms[0])])
  return { kind: 'clarify', question: `Am ${date} gibt es mehrere Mahlzeiten (${SLOT_LABEL[slot]}). Welche ist gemeint?`, options: ms.map(m => ({ label: state.recipes.find(r => r.id === m.recipeId)?.name ?? m.id, commands: [build(m)] })), notes: [] }
}
/** Zutaten: Namen eindeutig auflösen, sonst Rückfrage (Mengen prüft die Engine). */
function resolveIngredients(state: AppState, list: { food_name: string; grams: number }[]): { ok: true; items: { food_name: string; grams: number }[] } | { ok: false; r: Resolved } {
  const items: { food_name: string; grams: number }[] = []
  for (const i of list) {
    const f = findFood(state.foods, i.food_name)
    if (!f.food) return { ok: false, r: ask(`Zutat „${i.food_name}“: ${f.error ?? 'nicht gefunden'}. Wie heißt sie genau?`) }
    items.push({ food_name: f.food.name, grams: i.grams })
  }
  return { ok: true, items }
}
const oilIds = (state: AppState, names: string[] | undefined): { ids: string[] } | { r: Resolved } => {
  const ids: string[] = []
  for (const n of names ?? []) { const f = findFood(state.foods, n); if (!f.food) return { r: ask(`Öl/Fett „${n}“: ${f.error ?? 'nicht gefunden'}. Wie heißt es genau?`) }; ids.push(f.food.id) }
  return { ids }
}
const slug = (s: string) => fold(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)

const none = ask

/** „Jeden Tag mindestens <Lebensmittel> zum <Slot>“: Plan-Tage ohne passendes Rezept bekommen ein vorhandenes Rezept mit dem Lebensmittel (add_meal je Tag → Vorschau/Bestätigung/Undo über die Engine). Keine Mengen/Nährwerte vom Modell. */
/** „Jeden Tag zum Frühstück 2 Eier und 200 g Hackfleisch“: die Engine legt ein Rezept mit genau diesen Mengen an und setzt es in die Plan-Tage (Vorschau, Bestätigung, Undo). */
export function setSlotFoods(a: { type: 'set_slot_foods'; slot: MealSlot; items: { food_name: string; grams?: number; count?: number; ml?: number }[]; scope?: 'week' | 'plan' }, state: AppState, today: string, onlyDate?: string): Resolved {
  const plan = state.plan
  if (!plan) return ask('Es gibt noch keinen Plan. Soll ich zuerst einen Plan erstellen?')
  const conv: string[] = []
  let solid: string | undefined
  const items = a.items.map(({ ml, ...i }) => {
    const f = foodFor(state, i.food_name)
    let grams = i.grams
    if (ml !== undefined && f) { const d = gramsPerMl(f); if (d === null) solid ??= f.name; else { grams = Math.max(1, Math.round(ml * d)); conv.push(`${ml.toLocaleString('de-DE')} ml ${f.name} ≈ ${grams} g`) } }
    return { ...i, grams, food_name: f?.name ?? i.food_name, found: !!f }
  })
  const miss = items.find(i => !i.found)
  if (miss) return missingFood(state, miss.food_name)
  if (solid) return ask(`${solid} kann ich nicht in Millilitern abmessen. Wie viel Gramm sollen es sein?`)
  const notes = conv.length ? [`Umgerechnet: ${conv.join(', ')} (Näherung).`] : []
  const cmd = (scope: 'week' | 'plan'): Cmd => {
    const last = scope === 'week' ? addDays(today, 6) : '9999-12-31'
    return { type: 'set_slot_foods', slot: a.slot, items: items.map(i => ({ food_name: i.food_name, ...(i.grams !== undefined ? { grams: i.grams } : {}), ...(i.count !== undefined ? { count: i.count } : {}) })), dates: plan.days.filter(d => d.date >= today && d.date <= last).map(d => d.date) }
  }
  if (onlyDate) {   // ausdrücklich genannter Tag: nur dieser Tag, nie eine Serie
    const de = onlyDate.split('-').reverse().join('.')
    if (onlyDate < today) return ask(`Der ${de} liegt in der Vergangenheit – das ändere ich nicht. Für welchen kommenden Tag soll es gelten?`)
    if (!plan.days.some(d => d.date === onlyDate)) return ask(`Für den ${de} gibt es noch keinen Plan. Soll ich den Plan verlängern?`)
    return { kind: 'clarify', question: `Soll ich ${a.slot === 'snack' ? 'den' : 'das'} ${SLOT_LABEL[a.slot]} nur für diesen Tag so eintragen?`, options: [{ label: `Nur ${onlyDate === today ? 'heute' : de}`, commands: [{ ...cmd('plan'), dates: [onlyDate] } as Cmd] }], notes }
  }
  if (a.scope) { const c = cmd(a.scope); return (c.dates as string[]).length ? cmds([c], notes) : ask('Im Plan gibt es keine kommenden Tage in diesem Zeitraum. Soll ich den Plan verlängern?') }
  const w = cmd('week'), p = cmd('plan')
  if (!(w.dates as string[]).length) return ask('Im Plan gibt es keine kommenden Tage. Soll ich den Plan verlängern?')
  return { kind: 'clarify', question: `Für welchen Zeitraum soll ${a.slot === 'snack' ? 'der' : 'das'} ${SLOT_LABEL[a.slot]} gelten?`, options: [{ label: `Nächste 7 Tage (${(w.dates as string[]).length} Tage)`, commands: [w] }, { label: `Ganzer Plan (${(p.dates as string[]).length} Tage)`, commands: [p] }], notes }
}
/** Alltagswort → Lebensmittel nur bei ganzem Wort oder bekanntem Synonym (kein Suffix-Raten: „Milch“ ≠ „Kokosmilch“). */
/** Übliche Namen und typische Verhörer der Spracheingabe („Maiscorn Flex“, „Wildheiden“) → Name in der Lebensmittelliste. */
const SPOKEN: [RegExp, string][] = [
  [/^(?:mais ?)?(?:corn|korn) ?fl(?:a|e|ae)(?:k|x|cks|ks)\w*$/, 'cornflakes'],
  [/^(?:wild ?|wald ?|kultur ?)?heidelbeeren?$|^(?:wild|wald)(?:heiden|blaubeeren?)$|^blaubeere$/, 'blaubeeren'],
  [/^mandel ?(?:milch|trink)$/, 'mandeldrink'], [/^hafer ?(?:milch|trink)$/, 'haferdrink'], [/^soja ?(?:milch|trink)$/, 'sojadrink'],
]
export const spokenFood = (name: string): string | undefined => SPOKEN.find(([rx]) => rx.test(fold(name)))?.[1]
const SYN: Record<string, string> = { ei: 'hühnerei', eier: 'hühnerei', hack: 'hackfleisch', hähnchen: 'hähnchenbrust', hahnchen: 'hähnchenbrust' }
const GENERIC = /^(ole?|oel|nuss|nusse|nuesse|fleisch|fisch|kase|kaese|obst|gemuse|gemuese|milch|brot|saft|safte|wurst|salat|suppe|getrank|getranke|getraenk|huhn|weizen|mehl|drink|sauce)$/
/** Alltagsname → Lebensmittel, oder `undefined` für eine Rückfrage. Reihenfolge: exakter Name, ganzes Wort (auch Ein-/Mehrzahl), eindeutiger Wortanfang. */
export function foodFor(state: AppState, name: string): Food | undefined {
  const q = fold(name), exact = state.foods.filter(x => fold(x.name) === q)
  if (exact.length === 1) return exact[0]
  const cut = (v: string) => ['n', 'en', 'e', 's', 'er'].filter(e => v.endsWith(e)).map(e => v.slice(0, -e.length)).filter(x => x.length >= 4)
  // Oberbegriffe nie einem einzelnen Produkt zuordnen („Öl“ ≠ „Sardinen in Öl“, „Nüsse“ ≠ „Macadamia-Nüsse“, „Gemüse“ ≠ „Gemüsebrühe“)
  if ([q, ...cut(q)].some(v => GENERIC.test(v)) || /^(rind|schwein)(er|e|efleisch|fleisch)?$/.test(q)) return undefined
  const want = fold(spokenFood(q) ?? SYN[q] ?? SYN[name.toLowerCase()] ?? q)
  // Nur der eigentliche Name zählt, nicht Zusätze in Klammern oder nach „in/mit“ („Thunfisch (Dose, im eigenen Saft)“)
  const words = (x: Food) => fold(x.name).split(/\(| in | mit /)[0].split(/[^a-z0-9]+/).filter(Boolean)
  const whole = (v: string[]) => state.foods.filter(x => words(x).some(w => v.includes(w)))
  const hits = whole([want, q]); if (hits.length === 1) return hits[0]
  if (!hits.length && q.length >= 4) { const sg = whole([...cut(q), ...['e', 'n', 'en', 's', 'er'].map(e => q + e)]); if (sg.length === 1) return sg[0]; if (sg.length) return undefined }
  if (hits.length) return undefined
  // Wortanfang („Lachs“ → „Lachsfilet“), aber kein anderes Erzeugnis („Tomate“ ≠ „Tomatenmark“, „Walnuss“ ≠ „Walnussöl“)
  const f = findFood(state.foods, name).food
  if (f && !/^[a-z]*(mark|mus|ol|pulver|bruhe|ei|essig|sauce|schmalz|milch|drink|sirup)\b/.test(fold(f.name).slice(q.length))) return f
  // Zusammensetzung „Hackfleisch“ → „Rinderhackfleisch“: nur bei eindeutigem Wortende und längerem Suchwort
  if (q.length >= 6) { const ends = state.foods.filter(x => words(x).some(w => w.endsWith(q))); if (ends.length === 1) return ends[0] }
  return undefined
}
/** Oberbegriffe für Ausschlüsse: welche Lebensmittel der Liste gehören dazu? */
const FAMILY: [RegExp, (n: string, f: Food) => boolean][] = [
  [/^rind(er|fleisch)?$/, n => /rind/.test(n)], [/^schwein(e|efleisch)?$/, n => /schwein|schinken|speck/.test(n)],
  [/^(huhn|huhner|huhnchen|hahnchen|hahnchenfleisch|huhnerfleisch)$/, n => /hahnchen/.test(n)], [/^geflugel(fleisch)?$/, n => /hahnchen|puten/.test(n)],
  [/^nuss(e|en)?$/, n => /nuss|mandel/.test(n)], [/^fleisch$/, (_, f) => f.group === 'fleisch'], [/^fisch(e)?$/, (_, f) => f.group === 'fisch'], [/^meeresfruchte$/, (_, f) => f.group === 'schalentiere'],
  [/^milch(produkte?n?)?$/, (n, f) => f.group === 'milch' || /^butter/.test(n)], [/^kase$/, n => /kase|feta|parmesan|gouda/.test(n)], [/^brot(e)?$/, n => /brot/.test(n)],
]
/** Alle Lebensmittel, die ein Ausschluss von `name` meinen könnte („Rind“ → Rumpsteak und Hackfleisch, „Tomaten“ → Tomate und Tomatenmark). Leer = unbekannt. */
export function foodFamily(state: AppState, name: string): Food[] {
  const q = fold(name), exact = state.foods.filter(x => fold(x.name) === q && !FAMILY.some(([rx]) => rx.test(q)))
  if (exact.length === 1 && !state.foods.some(x => x !== exact[0] && fold(x.name).startsWith(q))) return exact
  const fam = FAMILY.find(([rx]) => rx.test(q)); if (fam) return state.foods.filter(x => fam[1](fold(x.name).split('(')[0], x))
  const end = ['en', 'n', 'e'].find(e => q.endsWith(e) && q.length - e.length >= 4), stem = end ? q.slice(0, -end.length) : q
  if (GENERIC.test(q) || GENERIC.test(stem)) return []
  const words = (x: Food) => fold(x.name).split(/\(| in | mit /)[0].split(/[^a-z0-9]+/).filter(Boolean), one = foodFor(state, name)
  return state.foods.filter(x => x === one || (stem.length >= 4 && words(x).some(w => w.startsWith(stem) || (q.length >= 5 && w.endsWith(q)))))
}
/** Ähnliche Lebensmittel für eine Rückfrage statt stiller Zuordnung. */
function similar(state: AppState, name: string): string[] {
  const q = fold(name).replace(/(er|en|e|n|s)$/, '')
  return q.length < 3 ? [] : state.foods.filter(x => fold(x.name).includes(q)).slice(0, 4).map(x => x.name)
}
const missingFood = (state: AppState, name: string): Resolved => { const c = similar(state, name); return ask(`„${name}“ finde ich nicht eindeutig in deiner Lebensmittelliste.${c.length ? ` Meinst du: ${c.join(', ')}?` : ''} Bitte nenne den genauen Namen oder füge es unter „Meine Lebensmittel“ aus der BLS-Datenbank hinzu.`) }

export function ensureFoodInSlot(a: Extract<LlmSingle, { type: 'ensure_food_in_slot' }>, state: AppState, today: string): Resolved {
  const plan = state.plan
  if (!plan) return ask('Es gibt noch keinen Plan. Soll ich zuerst einen Plan erstellen?')
  const food = foodFor(state, a.food_name)
  if (!food) return missingFood(state, a.food_name)
  const foodName = food.name, foodId = food.id
  const build = (scope: 'week' | 'plan', pickFirst = false): Resolved => {
    const last = scope === 'week' ? addDays(today, 6) : '9999-12-31'
    const days = plan.days.filter(d => d.date >= today && d.date <= last)
    if (!days.length) return ask('Im Plan gibt es keine kommenden Tage in diesem Zeitraum. Soll ich den Plan verlängern?')
    const withFood = (rid: string) => state.recipes.find(r => r.id === rid)?.ingredients.some(i => i.foodId === foodId) ?? false
    const cands = state.recipes.filter(r => r.slots.includes(a.slot) && r.ingredients.some(i => i.foodId === foodId))
      .sort((x, y) => Number(!!y.favorite) - Number(!!x.favorite) || x.name.localeCompare(y.name, 'de'))
    if (!cands.length) return ask(`Ich habe kein Rezept für ${SLOT_LABEL[a.slot]} mit ${foodName}. Soll ich eins anlegen (Zutaten und Gramm nennst du)?`)
    const mk = (r: Recipe): Cmd[] => days.filter(d => !d.meals.some(m => m.slot === a.slot && withFood(m.recipeId)))
      .map(d => ({ type: 'add_meal', date: d.date, slot: a.slot, recipe_id: r.id, portion_factor: 1 }))
    const note = [`Die Menge von ${foodName} ergibt sich aus dem Rezept; Nährwerte berechnet die Engine.`]
    if (cands.length === 1 || pickFirst) { const c = mk(cands[0]); return c.length ? cmds(c, [...note, ...(cands.length > 1 ? [`Gewähltes Rezept: ${cands[0].name} (Favoriten zuerst); sag „anderes Rezept“, wenn du ein anderes möchtest.`] : [])]) : { kind: 'none' } }
    return { kind: 'clarify', question: `Welches Rezept mit ${foodName} soll ich ${scope === 'week' ? 'die nächsten 7 Tage' : 'im ganzen Plan'} zum ${SLOT_LABEL[a.slot]} ergänzen?`, options: cands.slice(0, 4).map(r => ({ label: r.name, commands: mk(r) })), notes: note }
  }
  if (a.scope) return build(a.scope)
  const w = build('week', true), p = build('plan', true)
  if (w.kind !== 'commands' && w.kind !== 'clarify') return w
  return { kind: 'clarify', question: `Für welchen Zeitraum soll ${foodName} zum ${SLOT_LABEL[a.slot]} gelten?`, options: [{ label: `Nächste 7 Tage (${w.kind === 'commands' ? w.commands.length : 0} Mahlzeiten)`, commands: w.kind === 'commands' ? w.commands : [] }, { label: `Ganzer Plan (${p.kind === 'commands' ? p.commands.length : 0} Mahlzeiten)`, commands: p.kind === 'commands' ? p.commands : [] }].filter(o => o.commands.length), notes: [] }
}

function resolveSingle(a: LlmSingle, state: AppState, today: string): Resolved {
  const day = (w: When) => dayOf(w, today)
  switch (a.type) {
    case 'none': return { kind: 'none' }
    case 'clarify': return none(a.question.replace(/[<>]/g, ' ').trim())
    case 'undo_last': return { kind: 'undo' }
    case 'restore_previous_calorie_target': {
      const last = [...state.changeLog].reverse().find(e => !e.undone)
      if (last && /kalorienziel|tagesziel/i.test(last.label)) return { kind: 'undo' }
      return none(last ? `Die letzte Änderung („${last.label}“) betrifft nicht das Kalorienziel. Nenne den gewünschten Wert oder sage „Mach das rückgängig“.` : 'Es gibt keine frühere Änderung des Kalorienziels. Nenne den gewünschten Wert.')
    }
    case 'update_calorie_target': {
      if ((a.kcal === undefined) === (a.delta_kcal === undefined)) return none('Auf wie viele Kalorien soll das Ziel geändert werden?')
      const w = day(a); if (w === null) return none(BAD_DATE)
      const scope = a.scope ?? (w !== undefined ? (w === today ? 'today' : 'date') : undefined)
      if (scope === 'date' && (!w || w === today)) return none('Für welchen Tag soll das Kalorienziel gelten?')
      const mk = (sc: 'today' | 'permanent' | 'date'): Cmd => {
        const dd = sc === 'date' ? w ?? undefined : undefined
        const base = sc === 'permanent' || !state.plan ? kcalTarget(state.profile) : targetFor(state.plan, dd ?? today)
        return { type: 'update_calorie_target', kcal: Math.round(a.kcal ?? base + (a.delta_kcal as number)), scope: sc, ...(dd ? { date: dd } : {}) }
      }
      if (scope) return cmds([mk(scope)])
      return { kind: 'clarify', question: 'Soll das Ziel nur heute oder dauerhaft gelten?', options: [{ label: 'Nur heute', commands: [mk('today')] }, { label: 'Dauerhaft', commands: [mk('permanent')] }], notes: [] }
    }
    case 'update_macros': {
      if (a.reset) return cmds([{ type: 'update_macros', reset: true }])
      if (a.protein_g === undefined && a.carbs_g === undefined && a.fat_g === undefined) return none('Welches Makroziel soll auf wie viel Gramm gesetzt werden?')
      return cmds([{ type: 'update_macros', ...(a.protein_g !== undefined ? { protein_g: a.protein_g } : {}), ...(a.carbs_g !== undefined ? { carbs_g: a.carbs_g } : {}), ...(a.fat_g !== undefined ? { fat_g: a.fat_g } : {}) }])
    }
    case 'set_diets': {
      const names = a.styles.map(s => STYLE_LABEL[s as Style]).join(' + ')
      const cmd = { type: 'set_diets', styles: a.styles, mode: a.mode ?? 'set' }
      if (a.day_offset !== undefined) return { kind: 'clarify', question: `Ernährungsweisen gelten bei mir dauerhaft – nur für einen Tag gibt es das nicht. Soll ich dauerhaft auf ${names} umstellen (der Plan wird ab heute neu berechnet)?`, options: [{ label: `Dauerhaft ${names}`, commands: [cmd] }], notes: [] }
      return cmds([cmd])
    }
    case 'update_nutrition_goal': return cmds([{ type: 'update_nutrition_goal', goal: a.goal }])
    case 'update_activity_level': return cmds([{ type: 'update_activity_level', activity: a.activity }])
    case 'update_weight': { const w = day(a); if (w === null) return none(BAD_DATE); return cmds([{ type: 'update_weight', kg: a.kg, ...(w ? { date: w } : {}) }]) }
    case 'update_target_weight': return cmds([{ type: 'update_target_weight', kg: a.kg }])
    case 'delete_weight': { const w = day(a); if (w === null) return none(BAD_DATE); if (!w) return none('Von welchem Tag soll der Gewichtseintrag gelöscht werden?'); return cmds([{ type: 'delete_weight', date: w }]) }
    case 'update_food_preferences': return foodRef(state, a.food_name, n => ({ type: 'update_food_preferences', food_name: n, preference: a.preference }))
    case 'update_food': {
      if (!a.new_name && !a.category) return none('Was soll an diesem Lebensmittel geändert werden – der Name oder die Kategorie? (Nährwerte ändere ich nicht.)')
      return foodRef(state, a.food_name, n => ({ type: 'update_food', food_name: n, ...(a.new_name ? { name: a.new_name } : {}), ...(a.category ? { category: a.category } : {}) }))
    }
    case 'swap_meal_request': {
      const w = day(a); if (w === null) return none(BAD_DATE)
      const date = w ?? today
      if (a.recipe_name) {
        const ms = state.plan?.days.find(d => d.date === date)?.meals.filter(m => m.slot === a.slot) ?? []
        if (ms.length === 1) return recipeRef(state, a.recipe_name, r => ({ type: 'swap_meal', date, meal_id: ms[0].id, recipe_id: r.id }))
      }
      return swapOptions(state, date, a.slot, a.focus === 'protein' ? 'protein' : undefined)
    }
    case 'add_meal': {
      const w = day(a); if (w === null) return none(BAD_DATE)
      const date = w ?? today
      return recipeRef(state, a.recipe_name, r => ({ type: 'add_meal', date, slot: a.slot, recipe_id: r.id, ...(a.portion_factor !== undefined ? { portion_factor: a.portion_factor } : {}) }))
    }
    case 'set_slot_foods': return setSlotFoods(a, state, today)
    case 'ensure_food_in_slot': return ensureFoodInSlot(a, state, today)
    case 'remove_meal': { const w = day(a); if (w === null) return none(BAD_DATE); const date = w ?? today; return mealRef(state, date, a.slot, m => ({ type: 'remove_meal', date, meal_id: m.id })) }
    case 'set_portion': { const w = day(a); if (w === null) return none(BAD_DATE); const date = w ?? today; return mealRef(state, date, a.slot, m => ({ type: 'set_portion', date, meal_id: m.id, portion_factor: a.portion_factor })) }
    case 'set_eaten': { const w = day(a); if (w === null) return none(BAD_DATE); return cmds([{ type: 'set_eaten', slot: a.slot, eaten: a.eaten, date: w ?? today }]) }
    case 'regenerate_plan': { const w = day(a); if (w === null) return none(BAD_DATE); return cmds([{ type: 'regenerate_plan', scope: a.range, ...(w ? { date: w } : {}) }]) }
    case 'create_plan': { const w = day(a); if (w === null) return none(BAD_DATE); return cmds([{ type: 'create_plan', days: a.days, ...(w ? { start_date: w } : {}) }]) }
    case 'create_recipe': {
      const ing = resolveIngredients(state, a.ingredients); if (!ing.ok) return ing.r
      return cmds([{ type: 'create_recipe', name: a.name, slots: a.slots, ingredients: ing.items, ...(a.steps?.length ? { steps: a.steps } : {}) }])
    }
    case 'update_recipe': {
      if (!a.new_name && !a.slots && !a.ingredients && !a.steps) return none('Was soll am Rezept geändert werden (Name, Mahlzeit-Typ, Zutaten)?')
      let items: { food_name: string; grams: number }[] | undefined
      if (a.ingredients) { const ing = resolveIngredients(state, a.ingredients); if (!ing.ok) return ing.r; items = ing.items }
      return recipeRef(state, a.recipe_name, r => ({ type: 'update_recipe', recipe_name: r.name, ...(a.new_name ? { name: a.new_name } : {}), ...(a.slots ? { slots: a.slots } : {}), ...(items ? { ingredients: items } : {}), ...(a.steps ? { steps: a.steps } : {}) }))
    }
    case 'set_recipe_favorite': return recipeRef(state, a.recipe_name, r => ({ type: 'set_recipe_favorite', recipe_name: r.name, favorite: a.favorite }))
    case 'delete_recipe': return recipeRef(state, a.recipe_name, r => ({ type: 'delete_recipe', recipe_name: r.name }))
    case 'update_shopping_list': {
      const amount = (a.amount ?? '').replace(/[<>]/g, ' ').trim().slice(0, 24)
      return cmds([{ type: 'update_shopping_list', op: a.op, name: a.name.trim(), ...(amount ? { amount } : {}) }])
    }
    case 'shopping_reset': return cmds([{ type: 'shopping_reset', op: a.op }])
    case 'update_pantry': {
      if (a.op === 'clear') return cmds([{ type: 'update_pantry', op: 'clear' }])
      if (!a.food_name) return none('Welches Lebensmittel meinst du?')
      return foodRef(state, a.food_name, n => ({ type: 'update_pantry', op: a.op, food_name: n }))
    }
    case 'update_oil_preferences': {
      const P = oilIds(state, a.preferred_oils), E = oilIds(state, a.excluded_oils)
      if ('r' in P) return P.r; if ('r' in E) return E.r
      const m = oilIds(state, a.main_oil ? [a.main_oil] : []), wm = oilIds(state, a.warm_oil ? [a.warm_oil] : []), c = oilIds(state, a.cold_oil ? [a.cold_oil] : [])
      if ('r' in m) return m.r; if ('r' in wm) return wm.r; if ('r' in c) return c.r
      if (!P.ids.length && !E.ids.length && !m.ids.length && !wm.ids.length && !c.ids.length) return none('Welches Öl oder Fett soll wie eingestellt werden?')
      const cur = state.prefs.oils
      const cmd: Cmd = { type: 'update_oil_preferences' }
      if (P.ids.length || E.ids.length) {
        cmd.preferred = [...new Set([...cur.preferred, ...P.ids])].filter(x => !E.ids.includes(x))
        cmd.excluded = [...new Set([...cur.excluded, ...E.ids])].filter(x => !P.ids.includes(x))
      }
      if (m.ids[0]) cmd.main = m.ids[0]
      if (wm.ids[0]) cmd.warm = wm.ids[0]
      if (c.ids[0]) cmd.cold = c.ids[0]
      return cmds([cmd])
    }
    case 'set_custom_rule': {
      if (a.op === 'add') {
        if (!a.rule_kind || a.rule_value === undefined) return none('Welche Art von Regel soll das sein (z. B. Begriff ausschließen oder Kohlenhydrate höchstens X %), und mit welchem Wert?')
        const pct = a.rule_kind.endsWith('_pct')
        if (pct !== (typeof a.rule_value === 'number')) return none(pct ? 'Welcher Prozentwert (0–100) soll gelten?' : 'Welcher Begriff, welche Gruppe oder Kategorie soll ausgeschlossen werden?')
        return cmds([{ type: 'set_custom_rule', op: 'add', rule: { id: `rule-${slug(a.rule_name) || 'regel'}`, name: a.rule_name, kind: a.rule_kind, value: a.rule_value, enabled: true } }])
      }
      const q = fold(a.rule_name), rules = state.prefs.customRules
      const c = rules.filter(r => fold(r.name) === q).concat(rules.filter(r => fold(r.name) !== q && fold(r.name).includes(q)))
      const mk = (id: string): Cmd => ({ type: 'set_custom_rule', op: a.op, id })
      if (c.length === 1) return cmds([mk(c[0].id)])
      if (!c.length) return none(`Eine eigene Regel „${a.rule_name}“ finde ich nicht. Wie heißt sie genau?`)
      return { kind: 'clarify', question: `Welche Regel ist „${a.rule_name}“ gemeint?`, options: c.slice(0, 4).map(r => ({ label: r.name, commands: [mk(r.id)] })), notes: [] }
    }
    case 'navigate': return cmds([{ type: 'navigate', page: a.page }])
  }
}

/** Letzte Sicherung: kein erzeugter Befehl darf eine Nur-Nutzer-Aktion sein (auch nicht in Rückfrage-Optionen). */
function guard(r: Resolved): Resolved {
  const bad = (cs: Cmd[]) => cs.find(c => !aiAllowed(String(c.type)))
  if (r.kind === 'commands') { const b = bad(r.commands); if (b) return { kind: 'invalid', reason: USER_ONLY_TEXT } }
  if (r.kind === 'clarify') {
    if (r.options.some(op => bad(op.commands))) return { kind: 'invalid', reason: USER_ONLY_TEXT }
    if (r.commands && bad(r.commands)) return { kind: 'invalid', reason: USER_ONLY_TEXT }
  }
  return r
}

export function resolveLlmAction(a: LlmAction, state: AppState, today: string): Resolved {
  const type = String((a as { type?: unknown })?.type ?? '')
  if (USER_ONLY.has(type) || !aiAllowed(type)) return { kind: 'invalid', reason: USER_ONLY_TEXT }
  if (type === 'multi') {
    const acts = (a as Extract<LlmAction, { type: 'multi' }>).actions
    if (!Array.isArray(acts) || !acts.length || acts.length > MAX_MULTI) return { kind: 'invalid', reason: `Es sind höchstens ${MAX_MULTI} Befehle auf einmal möglich.` }
    const out: Cmd[] = [], notes: string[] = []
    for (const x of acts) {
      if (String((x as { type?: unknown }).type) === 'multi') return { kind: 'invalid', reason: 'Verschachtelte Mehrfachbefehle sind nicht erlaubt.' }
      const r = resolveLlmAction(x, state, today)
      if (r.kind === 'invalid') return r
      if (r.kind === 'refuse') return r
      if (r.kind === 'clarify') return { ...r, question: `${r.question}${acts.length > 1 ? ' (Die übrigen Befehle habe ich noch nicht übernommen – bitte danach wiederholen.)' : ''}` }
      if (r.kind === 'undo') return acts.length > 1 ? { kind: 'invalid', reason: '„Rückgängig“ lässt sich nicht mit anderen Befehlen kombinieren. Bitte einzeln sagen.' } : r
      if (r.kind === 'commands') { out.push(...r.commands); notes.push(...r.notes) }
    }
    return out.length ? guard(cmds(out, notes)) : { kind: 'none' }
  }
  return guard(resolveSingle(a as LlmSingle, state, today))
}
