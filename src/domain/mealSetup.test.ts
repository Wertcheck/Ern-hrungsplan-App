import { describe, expect, it } from 'vitest'
import { analyzePlan, buildContext, generatePlan, mealSetup, slotsFor } from './planner'
import { profileSchema } from './schemas'
import { defaultPrefs, defaultProfile } from './defaults'
import { BUILTIN_FOODS } from '../data/foods'
import { BUILTIN_RECIPES } from '../data/recipes'
import { MAIN_SLOTS, type MainSlot, type Profile } from './types'
import { CASE_TODAY as T, baseState } from '../ai/local/cases'
import { commit } from '../ai/engine'
import { profileCommands } from '../ai/profileCommands'
import { parseState } from './persistence'

const ctx = buildContext(BUILTIN_FOODS, BUILTIN_RECIPES, defaultPrefs())
const prof = (skipMeals: MainSlot[], snacks: number, kcalManual = 2200, extraMeals = false): Profile => ({ ...defaultProfile(), kcalMode: 'manual', kcalManual, extraMeals, skipMeals, mealCount: 3 - skipMeals.length + snacks })
const gen = (p: Profile, days = 7, recipes = BUILTIN_RECIPES) => generatePlan({ profile: p, foods: BUILTIN_FOODS, recipes, prefs: defaultPrefs(), startDate: '2026-12-28', days, seed: 3 })
const skips: MainSlot[][] = [[], ['fruehstueck'], ['mittag'], ['abend'], ['fruehstueck', 'mittag'], ['fruehstueck', 'abend'], ['mittag', 'abend']]

describe('Mahlzeiten individuell wählen', () => {
  it('bisherige Aufteilungen 3/4/5 sind unverändert', () => {
    expect(slotsFor(3)).toEqual([{ slot: 'fruehstueck', share: 0.25 }, { slot: 'mittag', share: 0.4 }, { slot: 'abend', share: 0.35 }])
    expect(slotsFor(4)).toEqual([{ slot: 'fruehstueck', share: 0.25 }, { slot: 'mittag', share: 0.35 }, { slot: 'snack', share: 0.1 }, { slot: 'abend', share: 0.3 }])
    expect(slotsFor(5)).toEqual([{ slot: 'fruehstueck', share: 0.22 }, { slot: 'snack', share: 0.08 }, { slot: 'mittag', share: 0.32 }, { slot: 'snack', share: 0.08 }, { slot: 'abend', share: 0.3 }])
  })
  it('alle Kombinationen: genau die gewählten Mahlzeiten, kein Gericht doppelt am Tag, Anteile ergeben 1', () => {
    for (const skip of skips) for (let n = 0; n <= 5; n++) {
      const p = prof(skip, n), name = `ohne ${skip.join('+') || 'nichts'}, ${n} Snacks`
      expect(profileSchema.safeParse(p).success, name).toBe(true); expect(slotsFor(p).reduce((a, x) => a + x.share, 0), name).toBeCloseTo(1, 9)
      for (const d of gen(p, 3).days) {
        expect(d.meals.map(m => m.slot).filter(s => s !== 'snack'), name).toEqual(MAIN_SLOTS.filter(s => !skip.includes(s)))
        expect(d.meals.filter(m => m.slot === 'snack').length, name).toBe(n); expect(new Set(d.meals.map(m => m.recipeId)).size, name).toBe(d.meals.length)
      }
    }
  })
  it('6 bis 8 Mahlzeiten: Ziel wird getroffen, 30 Tage bleiben schnell', () => {
    for (const n of [3, 4, 5]) { const t = performance.now(), p = prof([], n, 3000), a = analyzePlan(gen(p, 30), ctx, p), ms = performance.now() - t; expect(Math.max(...a.days.map(d => Math.abs(d.devPct))), `${n} Snacks`).toBeLessThan(5); expect(ms, `${n} Snacks`).toBeLessThan(8000) }
  })
  it('Weggelassene Mahlzeit gilt nicht als fehlend; zu wenige Snack-Rezepte werden gemeldet statt leerer Tage', () => {
    const only = BUILTIN_RECIPES.filter(r => !r.slots.includes('fruehstueck')), c = buildContext(BUILTIN_FOODS, only, defaultPrefs()), p = prof(['fruehstueck'], 1)
    expect(analyzePlan(gen(p, 3, only), c, p).issues.some(i => i.code === 'slot-missing')).toBe(false)
    let k = 0; const few = BUILTIN_RECIPES.filter(r => !r.slots.includes('snack') || k++ < 2), q = prof([], 5), pl = gen(q, 3, few)
    expect(pl.days.every(d => d.meals.length >= 4)).toBe(true); expect(analyzePlan(pl, buildContext(BUILTIN_FOODS, few, defaultPrefs()), q).issues.map(i => i.text).join()).toMatch(/Für 5 Snacks .* nur 2 passende Rezepte/)
  })
  it('hohes Kalorienziel: Ergänzung nur mit Snacks, nie mit einer weggelassenen Hauptmahlzeit', () => {
    const d = gen(prof(['fruehstueck'], 0, 4000, true)).days; expect(d.some(x => x.meals.length > 2)).toBe(true); expect(d.every(x => x.meals.every(m => m.slot !== 'fruehstueck') && x.meals.length <= 4)).toBe(true)
  })
  it('ungültige Zusammenstellungen werden abgelehnt', () => {
    for (const x of [{ mealCount: 0 }, { mealCount: 2 }, { mealCount: 9 }, { mealCount: 8, skipMeals: ['abend'] }, { mealCount: 1, skipMeals: ['fruehstueck', 'mittag', 'abend'] }, { mealCount: 3.5 }]) expect(profileSchema.safeParse({ ...defaultProfile(), ...x }).success, JSON.stringify(x)).toBe(false)
  })
  it('Profiländerung: Vorschau verständlich, Plan ab heute neu, Speichern/Laden, wieder zurück', () => {
    const s = baseState(), next: Profile = { ...s.profile, skipMeals: ['fruehstueck'], mealCount: 4 }
    const r = commit(profileCommands(s.profile, next), s, 'user', T); if (!r.ok) throw new Error(r.reason)
    expect(mealSetup(r.state.profile)).toEqual({ mains: ['mittag', 'abend'], snacks: 2, count: 4 })
    expect(r.state.plan!.days.filter(d => d.date >= T).every(d => d.meals.every(m => m.slot !== 'fruehstueck') && d.meals.length === 4)).toBe(true)
    const l = parseState(JSON.parse(JSON.stringify(r.state)), 'import'); expect(l.ok).toBe(true); if (l.ok) expect(l.state.profile.skipMeals).toEqual(['fruehstueck'])
    const b = commit(profileCommands(r.state.profile, { ...r.state.profile, skipMeals: [], mealCount: 3 }), r.state, 'user', T); if (!b.ok) throw new Error(b.reason); expect(b.state.profile).toEqual(s.profile)
  })
})
