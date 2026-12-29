import { describe, expect, it } from 'vitest'
import { ADDED_IN_7, BUILTIN_DATA_VERSION, BUILTIN_FOODS } from '../data/foods'
import { CATEGORY_DEFAULTS, blankFood } from '../pages/FoodEditor'
import { CATEGORIES, type AppState, type Food } from './types'
import { foodViolation } from './rules'
import { parseState } from './persistence'
import { CASE_TODAY as T, baseState } from '../ai/local/cases'
import { commit, evaluate } from '../ai/engine'
import { findFood } from '../ai/actions'

const v6 = (change: (f: Food[]) => Food[]) => { const s = JSON.parse(JSON.stringify(baseState())) as AppState; s.dataVersion = 6; s.foods = change(s.foods.filter(f => !ADDED_IN_7.includes(f.id))); return s }
const load = (s: AppState) => { const r = parseState(JSON.parse(JSON.stringify(s)), 'load'); if (!r.ok) throw new Error(r.error); expect(r.warnings).toEqual([]); return r.state }

describe('Dinkelspaghetti im Katalog', () => {
  it('Werte aus BLS E632000, Gluten, Getreide, roh, eindeutig auffindbar', () => {
    const f = findFood(BUILTIN_FOODS, 'Dinkelspaghetti').food!; expect(f).toMatchObject({ id: 'dinkelspaghetti', kcal: 358, protein: 13.4, carbs: 69.53, fat: 1.4, fiber: 6.63, allergens: ['gluten'], group: 'getreide', prep: 'roh', animal: 'none', dataQuality: 'verified' })
    expect(findFood(BUILTIN_FOODS, 'Spaghetti').food?.id).toBe('spaghetti')
  })
  it('im Berater nutzbar: Mittagessen aus 100 g Dinkelspaghetti', () => {
    const r = evaluate({ type: 'set_slot_foods', slot: 'mittag', items: [{ food_name: 'Dinkelspaghetti', grams: 100 }], dates: [T] }, baseState(), T); expect(r.ok, r.ok ? '' : r.reason).toBe(true)
  })
  it('Update von Datenstand 6: neue Einträge kommen dazu, angepasste und gelöschte Standard-Lebensmittel bleiben so', () => {
    const s = load(v6(fs => fs.filter(f => f.id !== 'tomate').map(f => (f.id === 'gurke' ? { ...f, allergens: ['soja'] } : f)))), id = (x: string) => s.foods.find(f => f.id === x)
    for (const x of ADDED_IN_7) expect(id(x), x).toBeDefined(); expect(id('tomate')).toBeUndefined(); expect(id('gurke')!.allergens).toEqual(['soja']); expect(s.dataVersion).toBe(BUILTIN_DATA_VERSION); expect(load(s).foods).toEqual(s.foods)
  })
  it('gleichnamiges eigenes Lebensmittel hat Vorrang', () => {
    const own = { ...blankFood('Dinkelspaghetti (roh)'), id: 'custom-1', kcal: 350, protein: 13, carbs: 68, fat: 2, fiber: 6 }, s = load(v6(fs => [...fs, own])); expect(s.foods.filter(f => f.name === 'Dinkelspaghetti (roh)').map(f => f.id)).toEqual(['custom-1'])
  })
})

describe('Eigene Lebensmittel', () => {
  const fill = (f: Food): Food => ({ ...f, id: 'custom-x', kcal: 200, protein: 20, carbs: 5, fat: 11 })
  it('leere Nährwerte werden nie als 0 gespeichert', () => { const f = blankFood('  proteinriegel '); expect(f.name).toBe('Proteinriegel'); expect(evaluate({ type: 'save_food', food: { ...f, id: 'custom-x' } }, baseState(), T).ok).toBe(false) })
  it('Kategorie bestimmt die Herkunft: Fleisch, Fisch, Milch und Unklares sind nicht vegan', () => {
    const s = baseState(), prefs = { ...s.prefs, styles: ['vegan' as const] }
    for (const c of CATEGORIES) { const v = foodViolation({ ...fill(blankFood('X')), category: c, ...CATEGORY_DEFAULTS[c], allergenInfoKnown: true }, prefs); expect(!!v, c).toBe(!['gemuese', 'obst', 'getreide', 'nuesse', 'gewuerze'].includes(c)) }
  })
  it('anlegen, im Kühlschrank und Rezept verwenden, doppelter Name abgelehnt', () => {
    const f = fill(blankFood('Testkäse Spezial')), ok = (cmds: Record<string, unknown>[], s: AppState) => { const r = commit(cmds, s, 'user', T); if (!r.ok) throw new Error(r.reason); return r.state }
    let s = ok([{ type: 'save_food', food: f }], baseState()); s = ok([{ type: 'update_pantry', op: 'add', food_name: f.name }], s); expect(s.pantry).toContain('custom-x')
    s = ok([{ type: 'save_recipe', recipe: { id: 'custom-r', name: 'Testgericht', slots: ['mittag'], minutes: 5, ingredients: [{ foodId: 'custom-x', grams: 100 }], steps: [], tags: [], custom: true } }], s); expect(s.recipes.some(r => r.id === 'custom-r')).toBe(true)
    expect(commit([{ type: 'save_food', food: { ...f, id: 'custom-y' } }], s, 'user', T).ok).toBe(false); expect(commit([{ type: 'save_food', food: { ...f, id: 'custom-z', name: 'Z' } }], s, 'assistant', T).ok).toBe(false)
  })
})
