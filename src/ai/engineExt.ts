/**
 * Erweiterung der Action Engine (gleiche Engine, nur nach Größe getrennt – `evaluate` in engine.ts ruft `evaluateExt` auf).
 * Enthält die Aktionen, mit denen alle Oberflächen-Schreibzugriffe über die Engine laufen: Plan erstellen, Lebensmittel/Rezepte speichern,
 * Öle & Fette, eigene Regeln, Allergien (nur Nutzer), Einwilligungen (nur Nutzer), Onboarding, Navigation.
 *
 * Schutzklassen:
 *  - USER_ONLY: nur durch den Nutzer selbst (Formulare/Regel-Sprachbefehle nach Bestätigung); nie durch KI/Gemma (`aiAllowed` = false).
 *  - sonst KI-fähig, aber immer mit Vorschau/Bestätigung gemäß Klasse (A direkt, B mit Bestätigung).
 */
import { z } from 'zod'
import type { AppState, Food, MealSlot, Recipe } from '../domain/types'
import { CATEGORIES, SLOT_LABEL } from '../domain/types'
import { generatePlan, dayTotals, targetFor } from '../domain/planner'
import { addMeal, swapMeal } from '../domain/planops'
import { ingredientsMacros } from '../domain/nutrition'
import { MEAL_CAP_G } from '../domain/plausibility'
import { foodViolation } from '../domain/rules'
import { ALLERGEN_LABEL } from '../domain/types'
import { analyzePrefs, recipeViolation } from '../domain/rules'
import { buildContext } from '../domain/planner'
import { foodInputSchema, foodSchema, recipeSchema, customRuleSchema } from '../domain/schemas'
import { kcalTarget } from '../domain/nutrition'
import { normalize } from '../domain/bls'
import { findFood } from './actions'
import type { Evaluation } from './engine'

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const reason = z.string().max(300).optional()
const ALLERGENS = ['laktose', 'milch', 'gluten', 'fruktose', 'histamin', 'nuesse', 'erdnuesse', 'soja', 'eier', 'fisch', 'schalentiere', 'sellerie', 'senf', 'sesam', 'sulfite', 'lupine', 'weichtiere'] as const
export const PAGES = ['uebersicht', 'plan', 'rezepte', 'einkauf', 'fortschritt', 'kuehlschrank', 'lebensmittel', 'mehr', 'einstellungen'] as const

export const extSchemas = [
  z.object({ type: z.literal('create_plan'), days: z.number().int().min(1).max(31), start_date: date.optional(), seed: z.number().int().min(0).max(1_000_000_000).optional(), reason }),
  z.object({ type: z.literal('set_slot_foods'), slot: z.enum(['fruehstueck', 'mittag', 'abend', 'snack']), items: z.array(z.object({ food_name: z.string().min(1).max(200), grams: z.number().min(1).max(3000).optional(), count: z.number().min(0.5).max(20).optional() })).min(1).max(6), dates: z.array(date).min(1).max(31), reason }),
  z.object({ type: z.literal('update_food'), food_name: z.string().min(1).max(200), name: z.string().min(1).max(80).optional(), category: z.enum(CATEGORIES as [string, ...string[]]).optional(), reason }),
  z.object({ type: z.literal('save_food'), food: z.record(z.string(), z.unknown()), reason }),
  z.object({ type: z.literal('save_recipe'), recipe: z.record(z.string(), z.unknown()), reason }),
  z.object({ type: z.literal('set_recipe_photo'), recipe_name: z.string().min(1).max(120), recipe_id: z.string().min(1).max(120), photo: z.string().regex(/^p-[a-z0-9]{8,40}$/).nullable(), reason }),
  z.object({ type: z.literal('update_oil_preferences'), preferred: z.array(z.string().max(60)).max(30).optional(), excluded: z.array(z.string().max(60)).max(30).optional(), main: z.string().max(60).nullable().optional(), warm: z.string().max(60).nullable().optional(), cold: z.string().max(60).nullable().optional(), reason }),
  z.object({ type: z.literal('set_custom_rule'), op: z.enum(['add', 'remove', 'toggle']), rule: z.record(z.string(), z.unknown()).optional(), id: z.string().max(80).optional(), reason }),
  z.object({ type: z.literal('set_restriction'), allergen: z.enum(ALLERGENS), severity: z.enum(['allergy', 'intolerance']).nullable(), reason }),
  z.object({ type: z.literal('set_tolerated'), food_id: z.string().min(1).max(80), value: z.boolean(), reason }),
  z.object({ type: z.literal('set_strict_traces'), value: z.boolean(), reason }),
  z.object({ type: z.literal('custom_exclusion'), op: z.enum(['add', 'remove']), term: z.string().min(1).max(60), reason }),
  z.object({ type: z.literal('set_consent'), key: z.enum(['ai', 'voice', 'share_body', 'share_plan', 'share_shopping', 'share_progress', 'share_foodPrefs']), value: z.boolean(), reason }),
  z.object({ type: z.literal('finish_onboarding'), reason }),
  z.object({ type: z.literal('navigate'), page: z.enum(PAGES), reason }),
] as const

/** Nur der Nutzer selbst darf diese Aktionen auslösen – nie KI/Gemma (sensible Profildaten, Allergien, Einwilligungen, Nährwerte, Löschen). */
export const USER_ONLY: ReadonlySet<string> = new Set([
  'save_food', 'save_recipe', 'set_recipe_photo', 'set_restriction', 'set_tolerated', 'set_strict_traces', 'custom_exclusion', 'set_consent', 'finish_onboarding',
  'add_food', 'remove_food', 'update_user_profile', 'set_calorie_mode',
])
export const aiAllowed = (type: string): boolean => !USER_ONLY.has(type)
const no = (reason: string): Evaluation => ({ ok: false, reason })
const ok = (cls: 'A' | 'B', next: AppState, title: string, lines: string[], warnings: string[] = []): Evaluation => ({ ok: true, cls, next, preview: { title, lines, warnings } })

type Ext = z.infer<(typeof extSchemas)[number]>
export const isExtType = (t: string) => extSchemas.some(s => s.shape.type.value === t)

export function evaluateExt(p: Ext, state: AppState, today: string): Evaluation {
  switch (p.type) {
    case 'create_plan': {
      const conflicts = analyzePrefs(state.prefs).conflicts
      if (conflicts.length) return no('Deine Ernährungsregeln widersprechen sich – bitte zuerst auflösen')
      const start = p.start_date ?? today
      const plan = generatePlan({ profile: state.profile, foods: state.foods, recipes: state.recipes, prefs: state.prefs, startDate: start, days: p.days, seed: p.seed ?? 1 })
      const next: AppState = { ...state, plan, eaten: {}, shopping: { ...state.shopping, checked: [], removed: [] } }
      return ok('B', next, 'Plan erstellen', [`${p.days} Tag(e) ab ${start}`, `Tagesziel ca. ${Math.round(kcalTarget(state.profile))} kcal (Ernährungs-Engine)`], state.plan ? ['Der bisherige Plan inklusive manueller Änderungen wird ersetzt'] : [])
    }
    case 'set_slot_foods': {
      const plan = state.plan; if (!plan) return no('Es gibt noch keinen Plan')
      const ctx = buildContext(state.foods, state.recipes, state.prefs)
      const ings: { foodId: string; grams: number }[] = [], parts: string[] = [], errs: string[] = []
      for (const i of p.items) {
        const { food, error } = findFood(state.foods, i.food_name)
        if (!food) { errs.push(error ?? `„${i.food_name}“ nicht gefunden`); continue }
        let grams = i.grams
        if (grams === undefined) {
          if (i.count === undefined) { errs.push(`${food.name}: Menge fehlt (Gramm oder Stückzahl)`); continue }
          if (!food.unit) { errs.push(`${food.name}: keine Stückangabe hinterlegt – bitte in Gramm angeben`); continue }
          grams = Math.round(i.count * food.unit.grams)
        }
        const v = foodViolation(food, state.prefs); if (v) { errs.push(`${food.name}: ${v}`); continue }
        const cap = food.category === 'getraenke' ? undefined : MEAL_CAP_G[food.group]
        if (cap && grams > cap) { errs.push(`${food.name}: ${grams} g überschreitet die plausible Höchstmenge von ${cap} g pro Mahlzeit`); continue }
        if (ings.some(x => x.foodId === food.id)) { errs.push(`${food.name} ist doppelt aufgeführt`); continue }
        ings.push({ foodId: food.id, grams }); parts.push(`${i.count !== undefined && i.grams === undefined ? `${i.count}× ` : ''}${food.name} ${grams} g`)
      }
      if (errs.length) return no(`Abgelehnt: ${errs.slice(0, 3).join('; ')}`)
      const days = [...new Set(p.dates)].sort().map(d => plan.days.find(x => x.date === d))
      if (days.some(d => !d)) return no('Mindestens ein Tag liegt nicht im Plan')
      const sig = ings.map(i => `${i.foodId}:${i.grams}`).sort().join('|')
      let h = 0; for (const ch of `${p.slot}|${sig}`) h = (h * 31 + ch.charCodeAt(0)) >>> 0
      const id = `custom-slot-${p.slot}-${h.toString(36)}`
      const existing = state.recipes.find(r => r.id === id)
      const recipe: Recipe = existing ?? { id, name: `${SLOT_LABEL[p.slot as MealSlot]}: ${parts.join(' + ')}`.slice(0, 80), slots: [p.slot as MealSlot], minutes: 10, ingredients: ings, steps: [], tags: [], custom: true }
      const viol = recipeViolation(recipe, ctx.foods, state.prefs, ctx.oils); if (viol) return no(`Verstößt gegen deine Ernährungsregeln: ${viol}`)
      let next: AppState = existing ? state : { ...state, recipes: [...state.recipes, recipe] }
      let np = plan, changed = 0
      const lines: string[] = []
      for (const d of days as NonNullable<(typeof days)[number]>[]) {
        const cur = np.days.find(x => x.date === d.date)!
        if (cur.meals.some(m => m.recipeId === id)) continue
        const old = cur.meals.find(m => m.slot === p.slot)
        np = old ? swapMeal(np, d.date, old.id, id, 1) : addMeal(np, d.date, p.slot as MealSlot, id, 1)
        changed++
      }
      if (!changed) return no('Der Plan enthält diese Mahlzeit an den gewählten Tagen bereits')
      next = { ...next, plan: np }
      const m = ingredientsMacros(ings, ctx.foods)
      const devs = (days as NonNullable<(typeof days)[number]>[]).map(d => { const day = np.days.find(x => x.date === d.date)!, t = targetFor(np, d.date); return t ? ((dayTotals(day, buildContext(next.foods, next.recipes, next.prefs)).kcal - t) / t) * 100 : 0 })
      const big = devs.filter(x => Math.abs(x) > 5), worst = devs.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0)
      lines.push(`${SLOT_LABEL[p.slot as MealSlot]} an ${changed} Tag(en): ${parts.join(' + ')}`, `Berechnet von der Engine (pro Mahlzeit): ${Math.round(m.kcal)} kcal · E ${Math.round(m.protein)} g · KH ${Math.round(m.carbs)} g · F ${Math.round(m.fat)} g`, 'Eine vorhandene Mahlzeit dieses Typs wird ersetzt (rückgängig machbar)')
      return ok('B', next, `${SLOT_LABEL[p.slot as MealSlot]} im Plan festlegen`, lines, big.length ? [`An ${big.length} Tag(en) weicht die Tagessumme um mehr als 5 % vom Ziel ab (max. ${worst > 0 ? '+' : ''}${worst.toFixed(0)} %)`] : [])
    }
    case 'update_food': {
      const { food, error } = findFood(state.foods, p.food_name); if (!food) return no(error!)
      if (!p.name && !p.category) return no('Keine Änderung angegeben')
      if (!food.custom) return no(`„${food.name}“ stammt aus der Datenbank und kann nicht umbenannt werden`)
      const name = (p.name ?? food.name).replace(/[<>]/g, '').trim()
      if (state.foods.some(f => f.id !== food.id && normalize(f.name) === normalize(name))) return no(`„${name}“ existiert bereits`)
      const upd: Food = { ...food, name, category: (p.category as Food['category'] | undefined) ?? food.category }
      return ok('B', { ...state, foods: state.foods.map(f => (f.id === food.id ? upd : f)) }, 'Lebensmittel ändern', [`${food.name}${name !== food.name ? ` → ${name}` : ''}`, 'Nährwerte bleiben unverändert (nur der Nutzer ändert sie selbst)'])
    }
    case 'save_food': {
      const f = p.food as Partial<Food>
      const v = foodInputSchema.safeParse({ name: f.name, category: f.category, kcal: f.kcal, protein: f.protein, carbs: f.carbs, fat: f.fat, fiber: f.fiber ?? 0 })
      if (!v.success) return no(`Nährwerte abgelehnt: ${v.error.issues[0]?.message}`)
      const full = foodSchema.safeParse(f); if (!full.success) return no(`Lebensmittel ungültig: ${full.error.issues[0]?.message}`)
      const food = full.data as unknown as Food
      if (state.foods.some(x => x.id !== food.id && normalize(x.name) === normalize(food.name))) return no(`„${food.name}“ existiert bereits`)
      const exists = state.foods.some(x => x.id === food.id)
      return ok('B', { ...state, foods: exists ? state.foods.map(x => (x.id === food.id ? food : x)) : [...state.foods, food] }, exists ? 'Lebensmittel speichern' : 'Lebensmittel hinzufügen', [food.name, `${food.kcal} kcal / 100 g (vom Nutzer angegeben)`])
    }
    case 'save_recipe': {
      const full = recipeSchema.safeParse(p.recipe); if (!full.success) return no(`Rezept ungültig: ${full.error.issues[0]?.message}`)
      const r = full.data as unknown as Recipe
      const ctx = buildContext(state.foods, state.recipes, state.prefs)
      const viol = recipeViolation(r, ctx.foods, state.prefs, ctx.oils); if (viol) return no(`Verstößt gegen deine Regeln: ${viol}`)
      const exists = state.recipes.some(x => x.id === r.id)
      return ok('B', { ...state, recipes: exists ? state.recipes.map(x => (x.id === r.id ? r : x)) : [...state.recipes, r] }, exists ? 'Rezept speichern' : 'Rezept anlegen', [r.name])
    }
    case 'set_recipe_photo': {
      const r0 = state.recipes.find(x => x.id === p.recipe_id); if (!r0) return no(`Rezept „${p.recipe_name}“ nicht gefunden`)
      if ((r0.photo ?? null) === p.photo) return no('Keine Änderung')
      // Nur das Bild: gilt auch für Standardrezepte und ändert weder Zutaten noch Nährwerte
      const { photo: _old, ...rest } = r0, next: Recipe = p.photo ? { ...rest, photo: p.photo } : rest
      return ok('A', { ...state, recipes: state.recipes.map(x => (x.id === r0.id ? next : x)) }, p.photo ? 'Rezeptfoto ändern' : 'Rezeptfoto entfernen', [r0.name])
    }
    case 'update_oil_preferences': {
      const o = { ...state.prefs.oils }
      for (const k of ['preferred', 'excluded', 'main', 'warm', 'cold'] as const) if (p[k] !== undefined) (o as Record<string, unknown>)[k] = p[k]
      if (JSON.stringify(o) === JSON.stringify(state.prefs.oils)) return no('Keine Änderung')
      return ok('A', { ...state, prefs: { ...state.prefs, oils: o } }, 'Öle & Fette', ['Einstellung für Öle und Fette wird angepasst'])
    }
    case 'set_custom_rule': {
      const rules = state.prefs.customRules
      if (p.op === 'add') {
        const r = customRuleSchema.safeParse(p.rule); if (!r.success) return no(`Regel ungültig: ${r.error.issues[0]?.message}`)
        if (rules.some(x => x.id === r.data.id)) return no('Regel existiert bereits')
        return ok('B', { ...state, prefs: { ...state.prefs, customRules: [...rules, r.data as never] } }, 'Eigene Regel hinzufügen', [r.data.name])
      }
      const cur = rules.find(x => x.id === p.id); if (!cur) return no('Regel nicht gefunden')
      return p.op === 'remove'
        ? ok('B', { ...state, prefs: { ...state.prefs, customRules: rules.filter(x => x.id !== cur.id) } }, 'Eigene Regel entfernen', [cur.name], ['Entfernen lockert deine Ernährungsregeln'])
        : ok('B', { ...state, prefs: { ...state.prefs, customRules: rules.map(x => (x.id === cur.id ? { ...x, enabled: !x.enabled } : x)) } }, cur.enabled ? 'Regel ausschalten' : 'Regel einschalten', [cur.name], cur.enabled ? ['Ausschalten lockert deine Ernährungsregeln'] : [])
    }
    case 'set_restriction': {
      const rest = state.prefs.restrictions.filter(r => r.allergen !== p.allergen)
      const next = p.severity ? [...rest, { allergen: p.allergen, severity: p.severity }] : rest
      // Ausnahmen gelten nur für die Unverträglichkeit, für die sie gesetzt wurden – bei Allergie oder Entfernen verfallen sie
      const tolerated = p.severity === 'intolerance' ? state.prefs.tolerated : state.prefs.tolerated?.filter(t => t.allergen !== p.allergen)
      return ok('B', { ...state, prefs: { ...state.prefs, restrictions: next as never, ...(tolerated ? { tolerated } : {}) } }, 'Allergie/Unverträglichkeit', [`${p.allergen}: ${p.severity ?? 'entfernt'}`], ['Allergie-Angaben sind Näherungen und keine medizinische Beratung'])
    }
    case 'set_tolerated': {
      const food = state.foods.find(f => f.id === p.food_id), cur = state.prefs.tolerated ?? []
      if (!p.value) return cur.some(t => t.foodId === p.food_id) ? ok('B', { ...state, prefs: { ...state.prefs, tolerated: cur.filter(t => t.foodId !== p.food_id) } }, 'Ausnahme entfernen', [food?.name ?? p.food_id]) : no('Keine Ausnahme vorhanden')
      if (!food) return no('Lebensmittel nicht gefunden')
      const hit = state.prefs.restrictions.filter(r => food.allergens.includes(r.allergen))
      if (hit.some(r => r.severity === 'allergy')) return no(`${food.name}: Bei einer Allergie sind keine Ausnahmen möglich`)
      if (!hit.length) return no(`${food.name} ist nicht wegen einer Unverträglichkeit gesperrt`)
      return ok('B', { ...state, prefs: { ...state.prefs, tolerated: [...cur.filter(t => t.foodId !== food.id), ...hit.map(r => ({ foodId: food.id, allergen: r.allergen }))] } }, 'Ausnahme: vertrage ich', [`${food.name} trotz ${hit.map(r => ALLERGEN_LABEL[r.allergen]).join(', ')}`], ['Gilt nur für dieses Lebensmittel'])
    }
    case 'set_strict_traces': return ok('B', { ...state, prefs: { ...state.prefs, strictTraces: p.value } }, 'Spuren-Strenge', [p.value ? 'Spuren werden wie Allergene behandelt' : 'Spuren werden nicht berücksichtigt'])
    case 'custom_exclusion': {
      const t = p.term.trim(), list = state.prefs.customExclusions
      if (p.op === 'add') return list.some(x => normalize(x) === normalize(t)) ? no('Schon vorhanden') : ok('B', { ...state, prefs: { ...state.prefs, customExclusions: [...list, t] } }, 'Eigener Ausschluss', [t])
      return list.includes(t) ? ok('B', { ...state, prefs: { ...state.prefs, customExclusions: list.filter(x => x !== t) } }, 'Ausschluss entfernen', [t]) : no('Nicht vorhanden')
    }
    case 'set_consent': {
      const ai = { ...state.ai }
      if (p.key === 'ai') ai.consent = p.value
      else if (p.key === 'voice') ai.voiceConsent = p.value
      else ai.share = { ...ai.share, [p.key.slice(6)]: p.value }
      return ok('A', { ...state, ai }, 'Einwilligung', [`${p.key}: ${p.value ? 'ja' : 'nein'}`])
    }
    case 'finish_onboarding': return state.onboarded ? no('Einrichtung ist bereits abgeschlossen') : ok('A', { ...state, onboarded: true }, 'Einrichtung abschließen', [])
    case 'navigate': return ok('A', state, 'Seite öffnen', [p.page])
  }
}
