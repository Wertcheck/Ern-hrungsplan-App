import { describe, expect, it } from 'vitest'
import { CASE_TODAY as T, baseState } from '../ai/local/cases'
import { commit, evaluate } from '../ai/engine'
import { catalogInfo } from '../ai/catalogInfo'
import { buildAiContext } from '../ai/context'
import { forbiddenMentions } from '../ai/persona'
import { buildContext } from './planner'
import { foodViolation, safetyFor } from './rules'
import { parseState } from './persistence'
import type { AppState, Severity } from './types'

const b = baseState(), D = 'dinkelspaghetti'
const S = (severity: Severity): AppState => ({ ...b, prefs: { ...b.prefs, styles: ['mischkost'], excludedFoods: [], customExclusions: [], customRules: [], restrictions: [{ allergen: 'gluten', severity }] } })
const run = (c: Record<string, unknown>, s: AppState, src: 'user' | 'assistant' = 'user') => commit([c], s, src, T)
const must = (c: Record<string, unknown>, s: AppState) => { const r = run(c, s); if (!r.ok) throw new Error(r.reason); return r.state }
const viol = (s: AppState, id: string) => foodViolation(s.foods.find(f => f.id === id)!, s.prefs)
const set = { type: 'set_tolerated', food_id: D, value: true }, on = must(set, S('intolerance'))

describe('Ausnahme „Vertrage ich“', () => {
  it('gilt nur für dieses Lebensmittel; Mittagessen damit geht, andere Glutenquellen bleiben gesperrt', () => {
    expect(viol(S('intolerance'), D)).toMatch(/Gluten/); expect(viol(on, D)).toBeNull(); expect(viol(on, 'vollkornnudeln')).toMatch(/Gluten/); expect(viol(on, 'dinkelvollkornspaghetti')).toMatch(/Gluten/)
    const lunch = (n: string, s: AppState) => evaluate({ type: 'set_slot_foods', slot: 'mittag', items: [{ food_name: n, grams: 100 }], dates: [T] }, s, T).ok
    expect([lunch('Dinkelspaghetti', S('intolerance')), lunch('Dinkelspaghetti', on), lunch('Vollkornnudeln', on)]).toEqual([false, true, false])
    const foods = new Map(on.foods.map(f => [f.id, f])); expect(safetyFor([{ foodId: D, grams: 100 }], foods, on.prefs).status).not.toBe('contains'); expect(safetyFor([{ foodId: 'vollkornnudeln', grams: 1 }], foods, on.prefs).status).toBe('contains')
  })
  it('nie bei Allergie: Setzen abgelehnt, bestehende Ausnahme verfällt und kommt nicht zurück', () => {
    expect(run(set, S('allergy')).ok).toBe(false)
    const a = must({ type: 'set_restriction', allergen: 'gluten', severity: 'allergy' }, on); expect(viol(a, D)).toMatch(/Allergie/); expect(viol(must({ type: 'set_restriction', allergen: 'gluten', severity: 'intolerance' }, a), D)).toMatch(/Gluten/)
    expect(viol({ ...on, prefs: { ...on.prefs, restrictions: [{ allergen: 'gluten', severity: 'allergy' }] } }, D)).toMatch(/Allergie/)
  })
  it('gilt nicht für einen anderen Inhaltsstoff', () => expect(foodViolation({ ...on.foods.find(f => f.id === D)!, allergens: ['gluten', 'soja'] }, { ...on.prefs, restrictions: [...on.prefs.restrictions, { allergen: 'soja', severity: 'intolerance' }] })).toMatch(/Soja/))
  it('nur der Nutzer selbst; entfernen und Löschen des Lebensmittels räumen auf', () => {
    expect(run(set, S('intolerance'), 'assistant').ok).toBe(false); expect(viol(must({ ...set, value: false }, on), D)).toMatch(/Gluten/); expect(run({ ...set, food_id: 'tomate' }, on).ok).toBe(false)
  })
  it('übersteht Speichern/Laden', () => { const r = parseState(JSON.parse(JSON.stringify(on)), 'import'); expect(r.ok && r.state.prefs.tolerated).toEqual([{ foodId: D, allergen: 'gluten' }]) })
  it('KI-Kontext und Antwortprüfung kennen die Ausnahme', () => {
    const c = buildAiContext(on, buildContext(on.foods, on.recipes, on.prefs), 'Lebensmittel im Katalog', T, 2000).payload
    expect(JSON.stringify(c.custom_rules)).toMatch(/Dinkelspaghetti/); expect(c.food_catalog).toContain('Dinkelspaghetti (roh)'); expect(c.food_catalog).not.toContain('Vollkornnudeln (roh)')
    expect(forbiddenMentions('Iss Dinkelspaghetti mit Tomaten.', on)).toEqual([]); expect(forbiddenMentions('Iss Dinkelbrot.', on)).toHaveLength(1)
  })
  it('Chat zeigt den Weg, ändert nichts', () => {
    for (const t of ['Dinkelspaghettie vertragen gut und mache hier eine ausnahme', 'Dinkelspaghetti vertrage ich gut', 'Ich vertrage Dinkelspaghetti gut', 'Mache bei Dinkelspaghetti eine Ausnahme']) expect(catalogInfo(t, S('intolerance')), t).toMatch(/„Vertrage ich“/)
    expect(catalogInfo('Dinkelspaghetti vertrage ich gut', on)).toMatch(/schon gesetzt/); expect(catalogInfo('Dinkelspaghetti vertrage ich gut', S('allergy'))).toMatch(/keine Ausnahmen/)
    for (const t of ['Ich vertrage keine Dinkelspaghetti', 'Dinkelspaghetti vertrage ich nicht', 'Ich kann Tomaten essen']) expect(catalogInfo(t, on), t).toBeNull()
  })
})
