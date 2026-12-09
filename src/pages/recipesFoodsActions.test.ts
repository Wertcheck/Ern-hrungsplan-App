import { describe, expect, it } from 'vitest'
import { defaultState } from '../domain/defaults'
import type { AppState, Food, Recipe } from '../domain/types'
import { evaluate } from '../ai/engine'

const TODAY = '2026-11-18'
const st = (): AppState => { const s = defaultState(); s.onboarded = true; return s }
const food = (over: Partial<Food> = {}): Food => ({ id: 'custom-t1', name: 'Testfrucht', category: 'obst', kcal: 50, protein: 1, carbs: 10, fat: 0.5, fiber: 2, allergens: [], traces: [], allergenInfoKnown: true, animal: 'none', group: 'obst', prep: 'roh', source: 'Eigene Angabe', dataQuality: 'user', custom: true, ...over })
const ev = (a: Record<string, unknown>, s: AppState) => evaluate(a as never, s, TODAY)

describe('save_food', () => {
  it('legt ein Lebensmittel an und ändert es danach', () => {
    const s = st(), f = food()
    const r = ev({ type: 'save_food', food: f }, s); expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.next.foods.find(x => x.id === f.id)?.name).toBe('Testfrucht')
    const r2 = ev({ type: 'save_food', food: { ...f, kcal: 60 } }, r.next)
    expect(r2.ok && r2.next.foods.find(x => x.id === f.id)?.kcal).toBe(60)
    expect(r2.ok && r2.next.foods.length).toBe(r.next.foods.length)
  })
  it('lehnt unplausible Nährwerte und doppelte Namen ab', () => {
    const s = st()
    expect(ev({ type: 'save_food', food: food({ kcal: 5000 }) }, s).ok).toBe(false)
    expect(ev({ type: 'save_food', food: food({ name: s.foods[0].name }) }, s).ok).toBe(false)
  })
})

describe('save_recipe / delete_recipe / set_recipe_favorite', () => {
  const rec = (s: AppState): Recipe => ({ id: 'custom-r-1', name: 'Testbowl', slots: ['mittag'], minutes: 10, ingredients: [{ foodId: s.foods.find(f => f.category === 'gemuese')!.id, grams: 100 }], steps: ['Mischen'], tags: [], custom: true })
  it('speichert, favorisiert und löscht ein eigenes Rezept (mit Planbereinigung)', () => {
    const s = st(), r = rec(s)
    const a = ev({ type: 'save_recipe', recipe: r }, s); expect(a.ok).toBe(true); if (!a.ok) return
    const f = ev({ type: 'set_recipe_favorite', recipe_name: r.name, recipe_id: r.id, favorite: true }, a.next)
    expect(f.ok && f.next.recipes.find(x => x.id === r.id)?.favorite).toBe(true)
    const withPlan: AppState = { ...a.next, plan: { days: [{ date: TODAY, meals: [{ id: 'm1', slot: 'mittag', recipeId: r.id, portion: 1 }] }] } as never }
    const d = ev({ type: 'delete_recipe', recipe_name: r.name, recipe_id: r.id }, withPlan); expect(d.ok).toBe(true)
    if (d.ok) { expect(d.next.recipes.some(x => x.id === r.id)).toBe(false); expect(d.next.plan!.days[0].meals).toHaveLength(0) }
  })
  it('lehnt ungültige Rezepte ab', () => {
    const s = st()
    expect(ev({ type: 'save_recipe', recipe: { ...rec(s), ingredients: [] } }, s).ok).toBe(false)
    expect(ev({ type: 'save_recipe', recipe: { id: 'x' } }, s).ok).toBe(false)
  })
  it('Standardrezept: per Name abgelehnt, per recipe_id (Oberfläche) erlaubt', () => {
    const s = st(), std = s.recipes.find(r => !r.custom)!
    expect(ev({ type: 'delete_recipe', recipe_name: std.name }, s).ok).toBe(false)
    const d = ev({ type: 'delete_recipe', recipe_name: std.name, recipe_id: std.id }, s)
    expect(d.ok && d.next.recipes.some(r => r.id === std.id)).toBe(false)
  })
  it('unbekannte recipe_id wird abgelehnt', () => {
    expect(ev({ type: 'delete_recipe', recipe_name: 'x', recipe_id: 'gibt-es-nicht' }, st()).ok).toBe(false)
  })
})

describe('remove_food / update_food_preferences', () => {
  it('entfernt ein Lebensmittel samt Präferenzen per food_id', () => {
    const s = st(), f = food(); s.foods = [...s.foods, f]; s.prefs = { ...s.prefs, favoriteFoods: [f.id] }
    const r = ev({ type: 'remove_food', food_name: f.name, food_id: f.id }, s); expect(r.ok).toBe(true)
    if (r.ok) { expect(r.next.foods.some(x => x.id === f.id)).toBe(false); expect(r.next.prefs.favoriteFoods).not.toContain(f.id) }
  })
  it('lehnt unbekanntes Lebensmittel ab', () => {
    expect(ev({ type: 'remove_food', food_name: 'x', food_id: 'nix' }, st()).ok).toBe(false)
  })
  it('Ausschluss setzen und mit allowed aufheben', () => {
    const s = st(), f = s.foods.find(x => x.category === 'obst')!
    const a = ev({ type: 'update_food_preferences', food_name: f.name, food_id: f.id, preference: 'excluded' }, s); expect(a.ok).toBe(true); if (!a.ok) return
    expect(a.next.prefs.excludedFoods).toContain(f.id)
    const b = ev({ type: 'update_food_preferences', food_name: f.name, food_id: f.id, preference: 'allowed' }, a.next)
    expect(b.ok && b.next.prefs.excludedFoods).not.toContain(f.id)
  })
})
