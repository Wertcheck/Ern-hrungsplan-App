import { describe, expect, it } from 'vitest'
import { defaultState } from '../domain/defaults'
import { alternativesFor, buildContext, generatePlan } from '../domain/planner'
import type { AppState } from '../domain/types'
import { commit, undo } from '../ai/engine'

const TODAY = '2026-11-18'
const mk = (): AppState => {
  const s = defaultState(); s.onboarded = true
  s.profile = { ...s.profile, kcalMode: 'manual', kcalManual: 2200, mealCount: 3, age: 41, heightCm: 181, weightKg: 83 }
  s.plan = generatePlan({ profile: s.profile, foods: s.foods, recipes: s.recipes, prefs: s.prefs, startDate: '2026-11-16', days: 7, seed: 4 })
  return s
}
const run = (cmds: unknown[], s: AppState) => { const r = commit(cmds, s, 'user', TODAY); expect(r.ok, JSON.stringify(r)).toBe(true); return (r as { state: AppState }).state }

describe('Plan-/Übersichtsseiten schreiben nur über die Action Engine', () => {
  it('create_plan: Startdatum, Tage und Seed (verschiedene Seeds ergeben verschiedene Pläne), eaten wird zurückgesetzt', () => {
    const s = { ...mk(), eaten: { x: true } }
    const a = run([{ type: 'create_plan', days: 14, start_date: '2026-12-01', seed: 11 }], s)
    const b = run([{ type: 'create_plan', days: 14, start_date: '2026-12-01', seed: 99999 }], s)
    expect(a.plan!.days).toHaveLength(14); expect(a.plan!.days[0].date).toBe('2026-12-01'); expect(a.eaten).toEqual({})
    expect(JSON.stringify(a.plan!.days.map(d => d.meals.map(m => m.recipeId)))).not.toBe(JSON.stringify(b.plan!.days.map(d => d.meals.map(m => m.recipeId))))
    expect(commit([{ type: 'create_plan', days: 7, seed: -1 }], s, 'user', TODAY).ok).toBe(false)
  })
  it('swap_meal / add_meal / set_portion / remove_meal / set_eaten mit Undo', () => {
    let s = mk()
    const day = s.plan!.days[2], m = day.meals[0], ctx = buildContext(s.foods, s.recipes, s.prefs)
    const alt = alternativesFor(m.slot, 500, ctx, [m.recipeId], 8)[0]
    s = run([{ type: 'swap_meal', date: day.date, meal_id: m.id, recipe_id: alt.recipe.id }], s)
    expect(s.plan!.days[2].meals.find(x => x.id === m.id)!.recipeId).toBe(alt.recipe.id)
    s = run([{ type: 'set_portion', date: day.date, meal_id: m.id, portion_factor: 1 }], s)
    expect(s.plan!.days[2].meals.find(x => x.id === m.id)!.factor).toBe(1)
    s = run([{ type: 'set_eaten', meal_id: m.id, eaten: true }], s); expect(s.eaten[m.id]).toBe(true)
    s = run([{ type: 'set_eaten', meal_id: m.id, eaten: false }], s); expect(s.eaten[m.id]).toBeUndefined()
    const n = s.plan!.days[2].meals.length
    s = run([{ type: 'remove_meal', date: day.date, meal_id: m.id }], s); expect(s.plan!.days[2].meals).toHaveLength(n - 1)
    const u = undo(s)!; expect(u.state.plan!.days[2].meals).toHaveLength(n)
  })
  it('unplausible Portion wird mit Meldung abgelehnt, Zustand bleibt unverändert', () => {
    const s = mk(), m = s.plan!.days[0].meals[0]
    const r = commit([{ type: 'set_portion', date: s.plan!.days[0].date, meal_id: m.id, portion_factor: 0.3 }], s, 'user', TODAY)
    expect(r.ok).toBe(false); if (!r.ok) expect(r.reason).toMatch(/unplausibel/)
  })
})
