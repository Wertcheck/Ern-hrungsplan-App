import { describe, expect, it } from 'vitest'
import backendValidator from '../../backend/services/action_validator.py?raw'
import { CLOUD_ACTION_TYPES, isCloudAllowed } from './cloudPolicy'
import { CASE_TODAY, baseState } from './local/cases'
import { evaluate, evaluateBatch } from './engine'

describe('Cloud-Aktionspolitik', () => {
  it('Frontend-Liste = Backend-ACTION_TYPES (Synchronität)', () => {
    const block = backendValidator.match(/ACTION_TYPES = \{([\s\S]*?)\}/)![1]
    const backend = [...block.matchAll(/"([a-z_]+)"/g)].map(m => m[1]).sort()
    expect([...CLOUD_ACTION_TYPES].sort()).toEqual(backend)
  })
  it('sensible Typen sind für die KI nicht freigegeben', () => {
    for (const t of ['add_food', 'remove_food', 'update_recipe', 'update_user_profile', 'set_calorie_mode', 'change_allergies', undefined, 5]) expect(isCloudAllowed(t), String(t)).toBe(false)
    for (const t of CLOUD_ACTION_TYPES) expect(isCloudAllowed(t)).toBe(true)
  })
})

describe('Backend-Vorschläge → Action Engine (Form, wie sie das Backend liefert: Zahlen als Float, keine null-Felder)', () => {
  const s = baseState(), meal = s.plan!.days[0].meals[0]
  const cases: Record<string, object> = {
    update_calorie_target: { type: 'update_calorie_target', kcal: 4000.0, scope: 'today' },
    update_macros: { type: 'update_macros', protein_g: 180.0 },
    set_diets: { type: 'set_diets', styles: ['vegetarisch'], mode: 'set' },
    update_food_preferences: { type: 'update_food_preferences', food_name: 'Skyr', preference: 'preferred' },
    update_shopping_list: { type: 'update_shopping_list', op: 'add', name: 'Milch' },
    update_pantry: { type: 'update_pantry', op: 'add', food_name: 'Skyr' },
    regenerate_plan: { type: 'regenerate_plan', scope: 'day', date: CASE_TODAY },
    update_nutrition_goal: { type: 'update_nutrition_goal', goal: 'aufbauen' },
    update_activity_level: { type: 'update_activity_level', activity: 'hoch' },
    update_weight: { type: 'update_weight', kg: 82.5 },
    update_target_weight: { type: 'update_target_weight', kg: 75.0 },
    set_portion: { type: 'set_portion', date: CASE_TODAY, meal_id: meal.id, portion_factor: 1.25 },
    remove_meal: { type: 'remove_meal', date: CASE_TODAY, meal_id: meal.id },
    exclude_food: { type: 'exclude_food', food_name: 'Skyr' },
    add_shopping_item: { type: 'add_shopping_item', name: 'Milch', amount: '1 l' },
  }
  it.each(Object.entries(cases))('%s wird von der Engine akzeptiert und verändert den Eingangszustand nicht', (_t, raw) => {
    const snap = JSON.stringify(s), ev = evaluate(raw, s, CASE_TODAY)
    expect(ev.ok, JSON.stringify(ev)).toBe(true)
    expect(JSON.stringify(s)).toBe(snap)
  })
  it('unbekannte Lebensmittel werden von der Engine abgelehnt (KI darf keine neuen Lebensmittel/Nährwerte erfinden)', () => {
    expect(evaluate({ type: 'exclude_food', food_name: 'Koriander' }, s, CASE_TODAY)).toMatchObject({ ok: false, reason: expect.stringContaining('nicht in deiner Lebensmittelliste') })
  })
  it('die Engine bleibt zweite Prüfinstanz: gültig geformte, aber fachlich unzulässige Vorschläge werden abgelehnt', () => {
    expect(evaluate({ type: 'update_calorie_target', kcal: 5000, scope: 'permanent' }, s, CASE_TODAY)).toMatchObject({ ok: false })
    expect(evaluate({ type: 'update_macros', protein_g: 600 }, s, CASE_TODAY)).toMatchObject({ ok: false })
    expect(evaluate({ type: 'set_diets', styles: ['vegan', 'carnivore'], mode: 'set' }, s, CASE_TODAY)).toMatchObject({ ok: false })
  })
  it('Batch aus Vorschlägen bleibt alles-oder-nichts', () => {
    const b = evaluateBatch([cases.update_shopping_list, { type: 'update_calorie_target', kcal: 5000, scope: 'permanent' }], s, CASE_TODAY)
    expect(b.ok).toBe(false)
  })
})
