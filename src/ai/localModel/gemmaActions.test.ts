/**
 * Gemma (lokales Modell) → alle KI-freigegebenen Engine-Aktionen.
 * Jede Modellantwort (JSON) läuft durch parseModelOutput → resolveLlmAction → evaluateBatch gegen die ECHTE Engine.
 * Das Modell legt weder Nährwerte noch Berechnungen fest; Nur-Nutzer-Aktionen werden an jeder Stelle abgelehnt.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CASE_TODAY, baseState } from '../local/cases'
import { LLM_INTENTS, LLM_JSON_SCHEMA, MAX_MULTI, buildSystemPrompt, parseModelOutput, resolveLlmAction, type Resolved } from '../local/llmAction'
import { commit, evaluateBatch, newSchemas } from '../engine'
import { aiAllowed, extSchemas, USER_ONLY } from '../engineExt'
import { __setPluginForTests, type LocalLlmPlugin, type NativeStatus } from './bridge'
import { loadSettings, saveSettings } from './config'
import { resetHostForTests } from './nativeEngine'
import { LocalModelIntentProvider, numbersGrounded, systemPrompt } from './provider'
import type { AppState } from '../../domain/types'

const T = CASE_TODAY                                   // 2026-11-16 (Montag), Plan: 14 Tage ab T
const base = baseState()
const mem = new Map<string, string>()
vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v) }, removeItem: (k: string) => { mem.delete(k) }, clear: () => mem.clear() })

// ------------------------------------------------------------------ Hilfen
const must = (s: AppState, raws: unknown[]): AppState => { const r = commit(raws, s, 'user', T); if (!r.ok) throw new Error(r.reason); return r.state }
const parse = (a: object | string) => parseModelOutput(typeof a === 'string' ? a : JSON.stringify(a))
const resolve = (a: object, s: AppState = base): Resolved => { const p = parse(a); if (!p.ok) throw new Error(p.error); return resolveLlmAction(p.value, s, T) }
/** Gemma-JSON → Befehle → echte Engine. */
function run(a: object, s: AppState = base) {
  const r = resolve(a, s)
  if (r.kind !== 'commands') return { r, cmds: [] as Record<string, unknown>[], ev: null }
  return { r, cmds: r.commands, ev: evaluateBatch(r.commands, s, T) }
}
const okRun = (a: object, type: string, s: AppState = base) => {
  const x = run(a, s); expect(x.r.kind, JSON.stringify(x.r)).toBe('commands')
  expect(x.cmds.map(c => c.type)).toContain(type)
  expect(x.ev!.ok, JSON.stringify(x.ev!.items.map(i => i.ev))).toBe(true)
  return x
}
const rejectedByEngine = (a: object, s: AppState = base, re?: RegExp) => {
  const x = run(a, s); expect(x.r.kind, JSON.stringify(x.r)).toBe('commands'); expect(x.ev!.ok).toBe(false)
  if (re) expect(JSON.stringify(x.ev!.items.map(i => i.ev))).toMatch(re)
}
const clarify = (a: object, s: AppState = base) => { const r = resolve(a, s); expect(r.kind, JSON.stringify(r)).toBe('clarify'); return r as Extract<Resolved, { kind: 'clarify' }> }

// Zustände mit eigenen Daten (eigenes Rezept/Lebensmittel, Gewichtseintrag, entfernte Einkaufsposition)
const withCustom = must(base, [
  { type: 'create_recipe', name: 'Testbowl', slots: ['fruehstueck', 'snack'], ingredients: [{ food_name: 'Haferflocken', grams: 60 }, { food_name: 'Skyr', grams: 150 }] },
  { type: 'add_food', name: 'Mein Müsli', per100: { kcal: 380, protein: 10, carbs: 60, fat: 8 }, user_stated: true },
  { type: 'update_weight', kg: 80, date: '2026-11-15' },
  { type: 'update_shopping_list', op: 'remove', name: 'Banane' },
  { type: 'set_custom_rule', op: 'add', rule: { id: 'r-1', name: 'Kein Lakritz', kind: 'exclude_term', value: 'lakritz', enabled: true } },
])

// ------------------------------------------------------------------ Abdeckung
describe('Abdeckung: jeder KI-fähige Engine-Aktionstyp ist über Gemma erreichbar', () => {
  const OLD = ['swap_meal', 'add_meal', 'remove_meal', 'set_portion', 'create_recipe', 'exclude_food', 'add_shopping_item']
  const engineTypes = [...newSchemas.map(s => s.shape.type.value as string), ...extSchemas.map(s => s.shape.type.value as string), ...OLD]
  /** Gemma-Eingaben, die je Engine-Typ mindestens einen Befehl dieses Typs erzeugen (alles andere ist in den Tests unten ausgeführt). */
  const produces: Record<string, object> = {
    set_slot_foods: { type: 'set_slot_foods', slot: 'fruehstueck', items: [{ food_name: 'Hühnerei', count: 2 }, { food_name: 'Rinderhackfleisch', grams: 200 }], scope: 'plan' },
    update_calorie_target: { type: 'update_calorie_target', kcal: 3000, scope: 'today' }, update_macros: { type: 'update_macros', protein_g: 150 },
    update_nutrition_goal: { type: 'update_nutrition_goal', goal: 'aufbauen' }, update_activity_level: { type: 'update_activity_level', activity: 'hoch' },
    update_weight: { type: 'update_weight', kg: 80 }, update_target_weight: { type: 'update_target_weight', kg: 75 }, delete_weight: { type: 'delete_weight', day_offset: -1 },
    update_food_preferences: { type: 'update_food_preferences', food_name: 'Skyr', preference: 'excluded' }, set_diets: { type: 'set_diets', styles: ['vegetarisch'] },
    regenerate_plan: { type: 'regenerate_plan', range: 'day' }, update_recipe: { type: 'update_recipe', recipe_name: 'Testbowl', new_name: 'Testbowl 2' },
    update_pantry: { type: 'update_pantry', op: 'clear' }, update_shopping_list: { type: 'update_shopping_list', op: 'add', name: 'Milch' },
    set_eaten: { type: 'set_eaten', slot: 'mittag', eaten: true }, shopping_reset: { type: 'shopping_reset', op: 'clear_checked' },
    set_recipe_favorite: { type: 'set_recipe_favorite', recipe_name: 'Testbowl', favorite: true }, delete_recipe: { type: 'delete_recipe', recipe_name: 'Testbowl' },
    create_plan: { type: 'create_plan', days: 7 }, update_food: { type: 'update_food', food_name: 'Mein Müsli', new_name: 'Müsli' },
    update_oil_preferences: { type: 'update_oil_preferences', preferred_oils: ['Olivenöl'] }, set_custom_rule: { type: 'set_custom_rule', op: 'toggle', rule_name: 'Lakritz' },
    navigate: { type: 'navigate', page: 'plan' },
    swap_meal: { type: 'swap_meal_request', slot: 'abend', recipe_name: '§' }, add_meal: { type: 'add_meal', slot: 'snack', recipe_name: 'Testbowl' },
    remove_meal: { type: 'remove_meal', slot: 'abend' }, set_portion: { type: 'set_portion', slot: 'mittag', portion_factor: 0.75 },
    create_recipe: { type: 'create_recipe', name: 'Quarkbowl', slots: ['snack'], ingredients: [{ food_name: 'Skyr', grams: 200 }] },
    exclude_food: { type: 'update_food_preferences', food_name: 'Skyr', preference: 'excluded' },          // → update_food_preferences (Klasse A, gleiche Wirkung)
    add_shopping_item: { type: 'update_shopping_list', op: 'add', name: 'Milch', amount: '1 l' },           // → update_shopping_list
  }
  const alias: Record<string, string> = { exclude_food: 'update_food_preferences', add_shopping_item: 'update_shopping_list' }
  const aiTypes = engineTypes.filter(aiAllowed)

  it('Es gibt keine KI-fähige Engine-Aktion ohne Gemma-Eingabe (neue Engine-Typen lassen diesen Test scheitern)', () => {
    expect(aiTypes.filter(t => !(t in produces))).toEqual([])
  })
  it('Jede Eingabe wird zu einem Befehl des erwarteten Engine-Typs aufgelöst', () => {
    for (const t of aiTypes) {
      const a = { ...produces[t] } as Record<string, unknown>
      if (a.recipe_name === '§') a.recipe_name = base.recipes.find(r => r.slots.includes('abend') && r.id !== base.plan!.days[0].meals[2].recipeId)!.name
      const p = parse(a); if (!p.ok) throw new Error(`${t}: ${p.error}`)
      const r = resolveLlmAction(p.value, withCustom, T)
      const types = r.kind === 'commands' ? r.commands.map(c => c.type) : r.kind === 'clarify' ? r.options.flatMap(o => o.commands.map(c => c.type)) : []
      expect(types, `${t}: ${JSON.stringify(r)}`).toContain(alias[t] ?? t)
    }
  })
  it('Jeder erzeugte Befehl ist KI-fähig (aiAllowed) – Nur-Nutzer-Typen kommen nie vor', () => {
    for (const a of Object.values(produces)) { const r = resolve({ ...a, ...((a as { recipe_name?: string }).recipe_name === '§' ? { recipe_name: 'Testbowl' } : {}) }, withCustom); if (r.kind === 'commands') for (const c of r.commands) expect(aiAllowed(c.type)).toBe(true) }
  })
  it('Prompt nennt jede Absicht, bleibt kompakt (Kontext des 1B-Modells) und enthält Beispiele mit Zeit- und Mehrfachbefehl', () => {
    const p = systemPrompt()
    for (const t of LLM_INTENTS) expect(p, t).toContain(t)
    expect(p.length).toBeLessThan(3300); expect(p).toMatch(/Rechne nie selbst/); expect(p).toMatch(/amount/); expect(p).toMatch(/"multi"/); expect(p).toMatch(/weekday/); expect(p).toBe(buildSystemPrompt())
  })
  it('JSON-Schema für die Grammatik kennt alle Absichten und „multi“ (höchstens 5 Aktionen)', () => {
    const j = JSON.parse(LLM_JSON_SCHEMA)
    expect([...LLM_INTENTS].sort()).toEqual([...j.properties.type.enum].sort())
    expect(j.properties.actions.maxItems).toBe(MAX_MULTI); expect(j.properties.actions.items.properties.type.enum).not.toContain('multi'); expect(j.required).toEqual(['type'])
  })
})

// ------------------------------------------------------------------ Aktionsgruppen gegen die echte Engine
describe('Ziele und Profil-Ziele', () => {
  it('Kalorienziel: Wert, Delta, dauerhaft', () => {
    okRun({ type: 'update_calorie_target', kcal: 3000, scope: 'today' }, 'update_calorie_target')
    expect(run({ type: 'update_calorie_target', delta_kcal: 300, scope: 'today' }).cmds[0]).toMatchObject({ kcal: 2500, scope: 'today' })
    expect(okRun({ type: 'update_calorie_target', kcal: 2600, scope: 'permanent' }, 'update_calorie_target').cmds[0]).toMatchObject({ scope: 'permanent' })
  })
  it('Kalorienziel ohne Zeitbezug → Rückfrage mit Optionen, beide Optionen von der Engine akzeptiert', () => {
    const c = clarify({ type: 'update_calorie_target', kcal: 3000 })
    expect(c.options.map(o => o.label)).toEqual(['Nur heute', 'Dauerhaft'])
    for (const o of c.options) expect(evaluateBatch(o.commands, base, T).ok).toBe(true)
  })
  it('Makros: Einzelwert und Zurücksetzen; unmögliche Werte lehnt die Engine ab', () => {
    okRun({ type: 'update_macros', protein_g: 180 }, 'update_macros'); okRun({ type: 'update_macros', reset: true }, 'update_macros')
    rejectedByEngine({ type: 'update_macros', protein_g: 600, carbs_g: 900, fat_g: 400 }, base, /übersteigen|Eiwei/)
    clarify({ type: 'update_macros' })
  })
  it('Ernährungsweise, Ernährungsziel, Aktivität', () => {
    okRun({ type: 'set_diets', styles: ['vegetarisch'], mode: 'set' }, 'set_diets')
    okRun({ type: 'update_nutrition_goal', goal: 'reduzieren' }, 'update_nutrition_goal'); okRun({ type: 'update_activity_level', activity: 'moderat' }, 'update_activity_level')
    rejectedByEngine({ type: 'set_diets', styles: ['vegan', 'carnivore'] }, base, /Unvereinbar/)
    expect(clarify({ type: 'set_diets', styles: ['keto'], day_offset: 1 }).options).toHaveLength(1)      // nie stille Umstellung für nur einen Tag
  })
  it('Gewicht: eintragen (heute/gestern), Zielgewicht, Eintrag löschen', () => {
    expect(okRun({ type: 'update_weight', kg: 80.5 }, 'update_weight').cmds[0]).toEqual({ type: 'update_weight', kg: 80.5 })
    expect(okRun({ type: 'update_weight', kg: 80, day_offset: -1 }, 'update_weight').cmds[0]).toMatchObject({ date: '2026-11-15' })
    okRun({ type: 'update_target_weight', kg: 75 }, 'update_target_weight')
    okRun({ type: 'delete_weight', day_offset: -1 }, 'delete_weight', withCustom)
    rejectedByEngine({ type: 'delete_weight', day_offset: -1 }, base, /keinen Gewichtseintrag/)
    clarify({ type: 'delete_weight' })
  })
})

describe('Datumsangaben: heute, morgen, Wochentag, Datum', () => {
  const eaten = (extra: object) => run({ type: 'set_eaten', slot: 'mittag', eaten: true, ...extra })
  it('day_offset 0/1/2/-1', () => {
    expect(eaten({ day_offset: 0 }).cmds[0].date).toBe('2026-11-16'); expect(eaten({ day_offset: 1 }).cmds[0].date).toBe('2026-11-17')
    expect(eaten({ day_offset: 2 }).cmds[0].date).toBe('2026-11-18'); expect(eaten({ day_offset: -1 }).cmds[0].date).toBe('2026-11-15')
    expect(eaten({}).cmds[0].date).toBe(T)
  })
  it('Wochentag = nächster solcher Tag (heute ist Montag → „montag“ ist der nächste Montag)', () => {
    expect(eaten({ weekday: 'freitag' }).cmds[0].date).toBe('2026-11-20'); expect(eaten({ weekday: 'montag' }).cmds[0].date).toBe('2026-11-23'); expect(eaten({ weekday: 'sonntag' }).cmds[0].date).toBe('2026-11-22')
  })
  it('explizites Datum hat Vorrang; ungültiges Datum → Rückfrage; Tag außerhalb des Plans → Engine lehnt ab', () => {
    expect(eaten({ date: '2026-11-25', weekday: 'freitag', day_offset: 1 }).cmds[0].date).toBe('2026-11-25')
    expect(clarify({ type: 'set_eaten', slot: 'mittag', eaten: true, date: '2026-02-31' }).question).toMatch(/Datum/)
    rejectedByEngine({ type: 'set_eaten', slot: 'mittag', eaten: true, date: '2030-01-01' }, base, /keinen Plan/)
  })
  it('Kalorienziel für einen Tag: Wochentag, morgen, Datum', () => {
    expect(okRun({ type: 'update_calorie_target', kcal: 3200, weekday: 'mittwoch' }, 'update_calorie_target').cmds[0]).toMatchObject({ scope: 'date', date: '2026-11-18', kcal: 3200 })
    expect(okRun({ type: 'update_calorie_target', kcal: 3200, day_offset: 1 }, 'update_calorie_target').cmds[0]).toMatchObject({ scope: 'date', date: '2026-11-17' })
    expect(okRun({ type: 'update_calorie_target', delta_kcal: 200, date: '2026-11-20' }, 'update_calorie_target').cmds[0]).toMatchObject({ scope: 'date', date: '2026-11-20', kcal: 2400 })
    expect(run({ type: 'update_calorie_target', kcal: 3000, day_offset: 0 }).cmds[0]).toMatchObject({ scope: 'today' })
    clarify({ type: 'update_calorie_target', kcal: 3000, scope: 'date' })                       // „an einem Tag“, aber welcher?
  })
  it('Plan neu berechnen/erstellen ab Tag', () => {
    expect(okRun({ type: 'regenerate_plan', range: 'week', weekday: 'donnerstag' }, 'regenerate_plan').cmds[0]).toMatchObject({ scope: 'week', date: '2026-11-19' })
    expect(okRun({ type: 'create_plan', days: 7, weekday: 'montag' }, 'create_plan').cmds[0]).toMatchObject({ days: 7, start_date: '2026-11-23' })
    expect(run({ type: 'regenerate_plan', range: 'day' }).cmds[0]).not.toHaveProperty('date')
  })
})

describe('Ernährungsplan: Mahlzeiten', () => {
  const abendMeal = base.plan!.days[1].meals.find(m => m.slot === 'abend')!
  it('Mahlzeit tauschen: Alternativen als Rückfrage, jede Option von der Engine akzeptiert; mit Rezeptname direkt', () => {
    const c = clarify({ type: 'swap_meal_request', slot: 'abend', day_offset: 1 }); expect(c.options.length).toBeGreaterThan(0)
    for (const o of c.options) expect(evaluateBatch(o.commands, base, T).ok).toBe(true)
    const recipe = base.recipes.find(r => r.id === c.options[0].commands[0].recipe_id)!.name
    expect(okRun({ type: 'swap_meal_request', slot: 'abend', day_offset: 1, recipe_name: recipe }, 'swap_meal').cmds[0]).toMatchObject({ date: '2026-11-17', meal_id: abendMeal.id })
    expect(clarify({ type: 'swap_meal_request', slot: 'abend', weekday: 'freitag', focus: 'protein' }).options.length).toBeGreaterThan(0)
  })
  it('Mahlzeit ergänzen, entfernen, Portion ändern (IDs löst der Code auf)', () => {
    okRun({ type: 'add_meal', slot: 'snack', recipe_name: 'Testbowl', day_offset: 2 }, 'add_meal', withCustom)
    expect(okRun({ type: 'remove_meal', slot: 'abend', day_offset: 1 }, 'remove_meal').cmds[0]).toMatchObject({ meal_id: abendMeal.id, date: '2026-11-17' })
    expect(okRun({ type: 'set_portion', slot: 'mittag', portion_factor: 0.75 }, 'set_portion').cmds[0]).toHaveProperty('meal_id')
    rejectedByEngine({ type: 'set_portion', slot: 'mittag', portion_factor: 3 }, base, /unplausibel/)
  })
  it('keine Mahlzeit im Slot / kein Plan / unbekanntes Rezept → Rückfrage statt Raten', () => {
    clarify({ type: 'remove_meal', slot: 'snack' }); clarify({ type: 'set_portion', slot: 'snack', portion_factor: 1 })
    clarify({ type: 'remove_meal', slot: 'abend' }, { ...base, plan: null }); clarify({ type: 'add_meal', slot: 'snack', recipe_name: 'Raumschiffeintopf' })
    clarify({ type: 'remove_meal', slot: 'abend', date: '2031-01-01' })
  })
  it('mehrdeutiger Rezeptname → Auswahl, jede Option gültig', () => {
    const word = (n: string) => n.split(/[\s-]/)[0]
    const w = [...new Set(base.recipes.map(r => word(r.name)))].find(x => base.recipes.filter(r => r.name.toLowerCase().startsWith(x.toLowerCase())).length > 1)!
    const c = clarify({ type: 'set_recipe_favorite', recipe_name: w, favorite: true }); expect(c.options.length).toBeGreaterThan(1)
    for (const o of c.options) expect(o.commands[0].recipe_name).toBeTruthy()
  })
  it('mehrere Mahlzeiten im selben Slot → Auswahl mit Rezeptnamen', () => {
    const s = structuredClone(base); const d = s.plan!.days[0]; d.meals.push({ ...d.meals[0], id: 'dup-1', recipeId: base.recipes.find(r => r.id !== d.meals[0].recipeId && r.slots.includes(d.meals[0].slot))!.id })
    const c = clarify({ type: 'remove_meal', slot: d.meals[0].slot }, s); expect(c.options.map(o => o.commands[0].meal_id).sort()).toEqual([d.meals[0].id, 'dup-1'].sort())
  })
  it('gegessen markieren/aufheben', () => {
    okRun({ type: 'set_eaten', slot: 'fruehstueck', eaten: true }, 'set_eaten')
    rejectedByEngine({ type: 'set_eaten', slot: 'fruehstueck', eaten: false }, base, /Nicht als gegessen/)
  })
})

describe('Rezepte', () => {
  it('Rezept anlegen: Engine berechnet Nährwerte; unbekannte Zutat → Rückfrage; unplausible Menge → Ablehnung', () => {
    const x = okRun({ type: 'create_recipe', name: 'Quarkbowl', slots: ['snack'], ingredients: [{ food_name: 'Skyr', grams: 200 }, { food_name: 'Banane', grams: 100 }] }, 'create_recipe')
    expect(JSON.stringify(x.cmds)).not.toMatch(/kcal|protein_g/)                              // keine Nährwerte vom Modell
    expect(clarify({ type: 'create_recipe', name: 'X', slots: ['snack'], ingredients: [{ food_name: 'Raumschiff', grams: 100 }] }).question).toMatch(/Raumschiff/)
    rejectedByEngine({ type: 'create_recipe', name: 'Zuviel', slots: ['mittag'], ingredients: [{ food_name: 'Hähnchenbrust', grams: 3000 }] })
  })
  it('Rezept ändern/Favorit/löschen: eigenes Rezept ok, Standardrezept von der Engine abgelehnt', () => {
    okRun({ type: 'update_recipe', recipe_name: 'Testbowl', new_name: 'Testbowl Neu', slots: ['fruehstueck', 'snack'] }, 'update_recipe', withCustom)
    okRun({ type: 'update_recipe', recipe_name: 'Testbowl', ingredients: [{ food_name: 'Skyr', grams: 250 }] }, 'update_recipe', withCustom)
    rejectedByEngine({ type: 'update_recipe', recipe_name: base.recipes[0].name, new_name: 'Neu' }, base, /Standardrezept/)
    okRun({ type: 'set_recipe_favorite', recipe_name: 'Testbowl', favorite: true }, 'set_recipe_favorite', withCustom)
    okRun({ type: 'delete_recipe', recipe_name: 'Testbowl' }, 'delete_recipe', withCustom)
    rejectedByEngine({ type: 'delete_recipe', recipe_name: base.recipes[1].name }, base, /Standardrezept/)
    clarify({ type: 'update_recipe', recipe_name: 'Testbowl' }, withCustom)
  })
})

describe('Lebensmittel, Einkauf, Kühlschrank, Öle, Regeln, Navigation', () => {
  it('Lebensmittel-Einstellungen: ausschließen/bevorzugen; unbekannt/mehrdeutig → Rückfrage', () => {
    okRun({ type: 'update_food_preferences', food_name: 'Skyr', preference: 'excluded' }, 'update_food_preferences')
    okRun({ type: 'update_food_preferences', food_name: 'Banane', preference: 'favorite' }, 'update_food_preferences')
    clarify({ type: 'update_food_preferences', food_name: 'Raumschiff', preference: 'excluded' })
    expect(clarify({ type: 'update_food_preferences', food_name: 'Hähnchen', preference: 'excluded' }).options.length).toBeGreaterThan(1)
  })
  it('eigenes Lebensmittel umbenennen (ohne Nährwerte); Standard-Lebensmittel lehnt die Engine ab; ohne Änderung → Rückfrage', () => {
    okRun({ type: 'update_food', food_name: 'Mein Müsli', new_name: 'Müsli Deluxe' }, 'update_food', withCustom)
    rejectedByEngine({ type: 'update_food', food_name: 'Banane', new_name: 'Obst' }, base, /Datenbank/)
    clarify({ type: 'update_food', food_name: 'Mein Müsli' }, withCustom)
    expect(parse({ type: 'update_food', food_name: 'Mein Müsli', new_name: 'X', kcal: 5 }).ok).toBe(false)
  })
  it('Einkaufsliste: hinzufügen mit Menge, abhaken, entfernen, Haken/Entfernte zurücksetzen', () => {
    expect(okRun({ type: 'update_shopping_list', op: 'add', name: 'Hähnchenbrust', amount: '500 g' }, 'update_shopping_list').cmds[0]).toMatchObject({ name: 'Hähnchenbrust', amount: '500 g' })
    const s = must(base, [{ type: 'update_shopping_list', op: 'add', name: 'Milch' }])
    okRun({ type: 'update_shopping_list', op: 'check', name: 'Milch' }, 'update_shopping_list', s)
    okRun({ type: 'update_shopping_list', op: 'remove', name: 'Milch' }, 'update_shopping_list', s)
    rejectedByEngine({ type: 'update_shopping_list', op: 'uncheck', name: 'Raumschiff' }, base, /nicht auf der Einkaufsliste/)
    okRun({ type: 'shopping_reset', op: 'restore_removed' }, 'shopping_reset', withCustom)
    rejectedByEngine({ type: 'shopping_reset', op: 'restore_removed' }, base, /nichts/)
    rejectedByEngine({ type: 'shopping_reset', op: 'clear_checked' }, base, /nichts abgehakt/)
    expect(run({ type: 'update_shopping_list', op: 'add', name: 'Milch', amount: '<b>1 l</b>' }).cmds[0].amount).toBe('b 1 l /b')
  })
  it('Kühlschrank: hinzufügen, entfernen, leeren', () => {
    okRun({ type: 'update_pantry', op: 'add', food_name: 'Banane' }, 'update_pantry')
    const s = must(base, [{ type: 'update_pantry', op: 'add', food_name: 'Banane' }])
    okRun({ type: 'update_pantry', op: 'remove', food_name: 'Banane' }, 'update_pantry', s); okRun({ type: 'update_pantry', op: 'clear' }, 'update_pantry', s)
    rejectedByEngine({ type: 'update_pantry', op: 'clear' }, base, /leer/); clarify({ type: 'update_pantry', op: 'add' }); clarify({ type: 'update_pantry', op: 'add', food_name: 'Raumschiff' })
  })
  it('Öle & Fette: Namen → IDs durch den Code, bestehende Auswahl bleibt erhalten', () => {
    const x = okRun({ type: 'update_oil_preferences', preferred_oils: ['Olivenöl'], excluded_oils: ['Leinöl'], warm_oil: 'Rapsöl' }, 'update_oil_preferences')
    const c = x.cmds[0] as { preferred: string[]; excluded: string[]; warm: string }
    expect(c.preferred[0]).toBe(base.foods.find(f => f.name.startsWith('Olivenöl'))!.id); expect(c.excluded[0]).toBe(base.foods.find(f => f.name === 'Leinöl')!.id); expect(c.warm).toBe(base.foods.find(f => f.name === 'Rapsöl')!.id)
    clarify({ type: 'update_oil_preferences' }); clarify({ type: 'update_oil_preferences', preferred_oils: ['Raumschifföl'] })
  })
  it('Eigene Regeln: anlegen, ein-/ausschalten, entfernen; Rückfragen bei fehlenden Angaben', () => {
    okRun({ type: 'set_custom_rule', op: 'add', rule_name: 'Kein Rosenkohl', rule_kind: 'exclude_term', rule_value: 'rosenkohl' }, 'set_custom_rule')
    okRun({ type: 'set_custom_rule', op: 'toggle', rule_name: 'Lakritz' }, 'set_custom_rule', withCustom); okRun({ type: 'set_custom_rule', op: 'remove', rule_name: 'Kein Lakritz' }, 'set_custom_rule', withCustom)
    clarify({ type: 'set_custom_rule', op: 'add', rule_name: 'Irgendwas' }); clarify({ type: 'set_custom_rule', op: 'remove', rule_name: 'Gibt es nicht' }, withCustom)
    clarify({ type: 'set_custom_rule', op: 'add', rule_name: 'Zu viel', rule_kind: 'max_carb_pct', rule_value: 'abc' }); okRun({ type: 'set_custom_rule', op: 'add', rule_name: 'Wenig KH', rule_kind: 'max_carb_pct', rule_value: 40 }, 'set_custom_rule')
  })
  it('Navigation, Rückgängig, Rückfrage, nichts', () => {
    expect(okRun({ type: 'navigate', page: 'einkauf' }, 'navigate').cmds[0]).toEqual({ type: 'navigate', page: 'einkauf' })
    expect(parse({ type: 'navigate', page: 'admin' }).ok).toBe(false)
    expect(resolve({ type: 'undo_last' })).toEqual({ kind: 'undo' }); expect(resolve({ type: 'none' })).toEqual({ kind: 'none' })
    expect(clarify({ type: 'clarify', question: 'Welches <b>Gericht</b>?' }).question).toBe('Welches  b Gericht /b ?')
  })
  it('Kalorienziel zurück: nur wenn die letzte Änderung das Kalorienziel betraf', () => {
    expect(resolve({ type: 'restore_previous_calorie_target' }).kind).toBe('clarify')
    expect(resolve({ type: 'restore_previous_calorie_target' }, must(base, [{ type: 'update_calorie_target', kcal: 3000, scope: 'permanent' }])).kind).toBe('undo')
  })
})

// ------------------------------------------------------------------ Nur-Nutzer-Aktionen
describe('Nur-Nutzer-Aktionen werden hart abgelehnt', () => {
  const userOnly = [...USER_ONLY]
  it('Liste entspricht der Engine (Allergien, Einwilligungen, Profil, Lebensmittel mit Nährwerten …)', () => {
    expect(userOnly.sort()).toEqual(['add_food', 'custom_exclusion', 'finish_onboarding', 'remove_food', 'save_food', 'save_recipe', 'set_calorie_mode', 'set_consent', 'set_recipe_photo', 'set_restriction', 'set_strict_traces', 'set_tolerated', 'update_user_profile'])
  })
  it.each(userOnly)('%s: Parser verweigert (mit Ablehnungstext), resolveLlmAction lehnt auch ein untergeschobenes Objekt ab', t => {
    const p = parse({ type: t, allergen: 'milch', severity: 'allergy', name: 'X', value: true, per100: { kcal: 1 } })
    expect(p.ok).toBe(false); if (!p.ok) { expect(p.refused).toMatch(/nur ich als Nutzer/); expect(p.error).toMatch(/Schema/) }
    const r = resolveLlmAction({ type: t } as never, base, T); expect(r.kind).toBe('invalid'); if (r.kind === 'invalid') expect(r.reason).toMatch(/nur ich als Nutzer/)
    expect(resolveLlmAction({ type: 'multi', actions: [{ type: 'none' }, { type: t }] } as never, base, T).kind).toBe('invalid')
    expect(parse({ type: 'multi', actions: [{ type: t }] }).ok).toBe(false)
  })
  it('Die Engine selbst verweigert dieselben Typen für source=assistant (zweite Sperre)', () => {
    for (const t of ['set_restriction', 'set_consent', 'add_food', 'update_user_profile']) expect(commit([{ type: t }], base, 'assistant', T)).toMatchObject({ ok: false })
  })
  it('aiAllowed ist für jeden Nur-Nutzer-Typ false (Grundlage der Sperre in resolveLlmAction)', () => { for (const t of userOnly) expect(aiAllowed(t)).toBe(false) })
})

// ------------------------------------------------------------------ Mehrfachbefehle
describe('Mehrere Befehle in einer Antwort (multi)', () => {
  it('zwei Aktionen → ein Stapel, Engine prüft nacheinander gegen den fortgeschriebenen Zustand', () => {
    const x = okRun({ type: 'multi', actions: [{ type: 'update_macros', protein_g: 160 }, { type: 'update_calorie_target', kcal: 3000, scope: 'today' }, { type: 'update_shopping_list', op: 'add', name: 'Quark' }] }, 'update_macros')
    expect(x.cmds.map(c => c.type)).toEqual(['update_macros', 'update_calorie_target', 'update_shopping_list']); expect(x.ev!.cls).toBe('B')
  })
  it('Plan + Navigation, mit Datum', () => {
    const x = okRun({ type: 'multi', actions: [{ type: 'create_plan', days: 7, weekday: 'montag' }, { type: 'navigate', page: 'plan' }] }, 'create_plan')
    expect(x.cmds).toHaveLength(2)
  })
  it('genau MAX_MULTI (5) erlaubt, 6 abgelehnt, leer abgelehnt, Verschachtelung abgelehnt', () => {
    const n = (k: number) => ({ type: 'multi', actions: Array.from({ length: k }, () => ({ type: 'navigate', page: 'plan' })) })
    expect(parse(n(MAX_MULTI)).ok).toBe(true); expect(parse(n(MAX_MULTI + 1)).ok).toBe(false); expect(parse(n(0)).ok).toBe(false)
    expect(parse({ type: 'multi', actions: [{ type: 'multi', actions: [{ type: 'none' }] }] }).ok).toBe(false)
  })
  it('eine Rückfrage im Stapel → es wird nichts übernommen, Rückfrage mit Hinweis', () => {
    const r = resolve({ type: 'multi', actions: [{ type: 'navigate', page: 'plan' }, { type: 'update_calorie_target', kcal: 3000 }] })
    expect(r.kind).toBe('clarify'); if (r.kind === 'clarify') expect(r.question).toMatch(/übrigen Befehle/)
    expect(resolve({ type: 'multi', actions: [{ type: 'clarify', question: 'Welcher Tag?' }, { type: 'navigate', page: 'plan' }] }).kind).toBe('clarify')
  })
  it('„Rückgängig“ nur allein; „none“ im Stapel wird übersprungen; nur none → none', () => {
    expect(resolve({ type: 'multi', actions: [{ type: 'undo_last' }, { type: 'navigate', page: 'plan' }] }).kind).toBe('invalid')
    expect(resolve({ type: 'multi', actions: [{ type: 'none' }, { type: 'navigate', page: 'plan' }] })).toMatchObject({ kind: 'commands', commands: [{ type: 'navigate' }] })
    expect(resolve({ type: 'multi', actions: [{ type: 'none' }] })).toEqual({ kind: 'none' })
  })
  it('ein von der Engine abgelehnter Teil lehnt den ganzen Stapel ab (kein Teilzustand)', () => {
    const x = run({ type: 'multi', actions: [{ type: 'navigate', page: 'plan' }, { type: 'update_shopping_list', op: 'check', name: 'Raumschiff' }] })
    expect(x.ev!.ok).toBe(false); expect(x.ev!.next).toBe(base)
  })
})

// ------------------------------------------------------------------ Ungültige Ausgaben und Zahlen-Guard
describe('Ungültiges JSON und Schema', () => {
  it.each([
    ['Klar, mache ich!', /kein reines JSON/], ['[{"type":"none"}]', /kein reines JSON/], ['{"type":"none"', /kein reines JSON/], ['{"type":none}', /gültiges JSON/], ['', /Leere/],
    ['{"type":"delete_all_data"}', /Schema/], ['{"type":"update_weight","kg":10}', /Schema/], ['{"type":"set_portion","slot":"mittag","portion_factor":9}', /Schema/],
    ['{"type":"update_calorie_target","kcal":50}', /Schema/], ['{"type":"set_eaten","slot":"mittag","eaten":"ja"}', /Schema/], ['{"type":"none","kcal":3}', /Schema/],
    ['{"type":"create_recipe","name":"X","slots":["snack"],"ingredients":[{"food_name":"Skyr","grams":100,"kcal":50}]}', /Schema/],
    ['{"type":"swap_meal_request","slot":"nachtisch"}', /Schema/], ['{"type":"update_calorie_target","day_offset":400,"kcal":3000}', /Schema/],
  ])('%s', (t, re) => { const p = parse(t); expect(p.ok).toBe(false); if (!p.ok) expect(p.error).toMatch(re) })
  it('Codeblock um das JSON wird akzeptiert', () => { expect(parse('```json\n{"type":"navigate","page":"plan"}\n```').ok).toBe(true) })
})

describe('Zahlen-Guard (keine erfundenen Werte)', () => {
  const g = (a: object, t: string) => { const p = parse(a); if (!p.ok) throw new Error(p.error); return numbersGrounded(p.value, t) }
  it('Kalorien/Makros/Gewicht/Zutatenmengen müssen im Satz stehen', () => {
    expect(g({ type: 'update_weight', kg: 82.5 }, 'Ich wiege heute 82,5 kg')).toBe(true); expect(g({ type: 'update_weight', kg: 80 }, 'Ich wiege heute 82,5 kg')).toBe(false)
    expect(g({ type: 'update_target_weight', kg: 75 }, 'Zielgewicht fünfundsiebzig Kilo')).toBe(true)
    expect(g({ type: 'create_recipe', name: 'X', slots: ['snack'], ingredients: [{ food_name: 'Skyr', grams: 200 }] }, 'Neues Rezept: 200 g Skyr')).toBe(true)
    expect(g({ type: 'create_recipe', name: 'X', slots: ['snack'], ingredients: [{ food_name: 'Skyr', grams: 300 }] }, 'Neues Rezept: 200 g Skyr')).toBe(false)
    expect(g({ type: 'update_calorie_target', kcal: 3000 }, 'dreitausend Kalorien')).toBe(true); expect(g({ type: 'update_calorie_target', kcal: 2500 }, 'dreitausend Kalorien')).toBe(false)
    expect(g({ type: 'update_calorie_target', kcal: 3000 }, 'Ich will etwas einfaches essen')).toBe(false)          // früher fälschlich „ein…“ → wahr
  })
  it('auch innerhalb von multi', () => {
    const a = { type: 'multi', actions: [{ type: 'navigate', page: 'plan' }, { type: 'update_macros', protein_g: 150 }] }
    expect(g(a, 'Öffne den Plan und Eiweiß 150 g')).toBe(true); expect(g(a, 'Öffne den Plan und Eiweiß 120 g')).toBe(false)
  })
  it('Tages-Offsets, Deltas, Tage und Portionsfaktoren sind keine „Nährwertzahlen“', () => {
    expect(g({ type: 'create_plan', days: 7 }, 'Plane eine Woche')).toBe(true); expect(g({ type: 'set_portion', slot: 'mittag', portion_factor: 0.5 }, 'halbe Portion')).toBe(true)
  })
})

// ------------------------------------------------------------------ Provider mit Mock-Plugin
const st = (o: Partial<NativeStatus> = {}): NativeStatus => ({ supported: true, state: 'idle', loaded: false, modelPresent: true, modelBytes: 5e8, partialBytes: 0, freeDiskBytes: 1e10, availRamBytes: 4e9, totalRamBytes: 8e9, lowMemory: false, loadMs: null, lastError: null, ...o })
function mock(replies: string[]) {
  const m = { calls: 0, loaded: false, lastMessages: [] as { role: string; content: string }[], status: async () => st({ loaded: m.loaded }), download: async () => ({ bytes: 1 }), cancelDownload: async () => undefined, deleteModel: async () => st(),
    load: async () => { m.loaded = true; return st({ loaded: true }) }, unload: async () => { m.loaded = false; return st() },
    generate: async (a: { messages: { role: string; content: string }[] }) => { m.calls++; m.lastMessages = a.messages; return { text: replies.shift() ?? '{"type":"none"}', ms: 5 } },
    cancelGenerate: async () => undefined, addListener: async () => ({ remove: async () => undefined }) }
  return m as unknown as LocalLlmPlugin & typeof m
}
const ask = (text: string, s: AppState = base) => new LocalModelIntentProvider().interpret({ text, state: s, today: T })
beforeEach(() => { localStorage.clear(); resetHostForTests(); saveSettings({ ...loadSettings(), enabled: true }) })
afterEach(() => { __setPluginForTests(null); resetHostForTests() })

describe('LocalModelIntentProvider mit Gemma-Antworten (Mock-Plugin)', () => {
  it('Mehrfachbefehl: ein Stapel, immer mit Bestätigung, Engine akzeptiert; Prompt enthält das Schema', async () => {
    const m = mock(['{"type":"multi","actions":[{"type":"update_macros","protein_g":160},{"type":"set_eaten","slot":"mittag","eaten":true,"day_offset":0}]}']); __setPluginForTests(m)
    const r = await ask('Eiweißziel 160 g und Mittagessen als gegessen markieren')
    expect(r).toMatchObject({ kind: 'commands', confirm: true }); if (r.kind !== 'commands') throw new Error()
    expect(r.commands.map(c => c.type)).toEqual(['update_macros', 'set_eaten']); expect(evaluateBatch(r.commands, base, T).ok).toBe(true)
    expect(m.lastMessages[0].content).toMatch(/multi/)
  })
  it('Datum: „am Freitag“ → konkretes Datum im Befehl', async () => {
    __setPluginForTests(mock(['{"type":"set_eaten","slot":"abend","eaten":true,"weekday":"freitag"}']))
    expect(await ask('Freitag Abendessen gegessen')).toMatchObject({ kind: 'commands', commands: [{ type: 'set_eaten', date: '2026-11-20' }] })
  })
  it('Rückfrage des Modells → clarify mit Frage, keine Änderung', async () => {
    __setPluginForTests(mock(['{"type":"clarify","question":"Welches Gericht meinst du?"}']))
    expect(await ask('Tausch das aus')).toEqual({ kind: 'clarify', question: 'Welches Gericht meinst du?', options: [], notes: [] })
  })
  it('mehrdeutiges Rezept → clarify mit Optionen (Bestätigung durch die Auswahl)', async () => {
    const w = [...new Set(base.recipes.map(r => r.name.split(/[\s-]/)[0]))].find(x => base.recipes.filter(r => r.name.toLowerCase().startsWith(x.toLowerCase())).length > 1)!
    __setPluginForTests(mock([JSON.stringify({ type: 'set_recipe_favorite', recipe_name: w, favorite: true })]))
    const r = await ask(`${w} als Favorit`); expect(r.kind).toBe('clarify'); if (r.kind === 'clarify') expect(r.options.length).toBeGreaterThan(1)
  })
  it('Nur-Nutzer-Aktion (Allergie, Einwilligung, Profil) → Ablehnung ohne Wiederholung und ohne Befehl', async () => {
    for (const j of ['{"type":"set_restriction","allergen":"milch","severity":"allergy"}', '{"type":"set_consent","key":"ai","value":true}', '{"type":"update_user_profile","weight_kg":70}', '{"type":"multi","actions":[{"type":"none"},{"type":"save_food"}]}']) {
      const m = mock([j]); __setPluginForTests(m); resetHostForTests()
      const r = await ask('mach das'); expect(r.kind).toBe('refuse'); if (r.kind === 'refuse') expect(r.text).toMatch(/nur ich als Nutzer[\s\S]*nichts geändert/i)
      expect(m.calls).toBe(1)
    }
  })
  it('Zahlen-Guard im Provider: erfundene Kalorien/Gewichte/Mengen → zweiter Versuch, dann keine Aktion', async () => {
    for (const j of ['{"type":"update_calorie_target","kcal":1500,"scope":"permanent"}', '{"type":"update_weight","kg":70}', '{"type":"create_recipe","name":"X","slots":["snack"],"ingredients":[{"food_name":"Skyr","grams":250}]}']) {
      const m = mock([j, j]); __setPluginForTests(m); resetHostForTests()
      expect(await ask('Ich will abnehmen und etwas Neues')).toEqual({ kind: 'none' }); expect(m.calls).toBe(2)
    }
  })
  it('ungültiges JSON, danach gültige Antwort im zweiten Versuch', async () => {
    const m = mock(['Okay!', '{"type":"navigate","page":"einkauf"}']); __setPluginForTests(m)
    expect(await ask('Zeig die Einkaufsliste')).toMatchObject({ kind: 'commands', commands: [{ type: 'navigate', page: 'einkauf' }] }); expect(m.calls).toBe(2)
  })
  it('Engine lehnt ab (z. B. Standardrezept ändern) → Ablehnung mit Begründung, nie ein Befehl', async () => {
    __setPluginForTests(mock([JSON.stringify({ type: 'delete_recipe', recipe_name: base.recipes[0].name })]))
    const r = await ask('Lösche das Rezept'); expect(r.kind).toBe('refuse'); if (r.kind === 'refuse') expect(r.text).toMatch(/Standardrezept[\s\S]*nichts geändert/)
  })
})
