import { describe, expect, it } from 'vitest'
import { BUILTIN_FOODS } from '../data/foods'
import { BUILTIN_RECIPES } from '../data/recipes'
import { defaultPrefs, defaultProfile } from './defaults'
import { macroShares, recipeMacros } from './nutrition'
import { FACTOR_MAX, PREF_MAX, PREF_MIN, analyzePlan, buildContext, dayTotals, generatePlan } from './planner'
import { recipeViolation } from './rules'
import type { Preferences, Profile } from './types'

/** Energiereiche Rezepte für hohe Kalorienziele (24) (Portion 1,0 ≈ 450–950 kcal). */
const HIGH = ['r-powerhafer', 'r-reichfruehstueck', 'r-quarknussbowl', 'r-erdnussshake', 'r-brotnusskaese', 'r-joghurtdattel', 'r-nudelhaehnchen', 'r-lachsreisbowl',
  'r-kartoffelrindpfanne', 'r-linsenkartoffeleintopf', 'r-burritobowl', 'r-puteerdnuss', 'r-thunfischpasta', 'r-tofuquinoamandel', 'r-forellekartoffel',
  'r-bananenpfannkuchen', 'r-skyrmuesli', 'r-garnelenkokosreis', 'r-bolognesenudeln', 'r-lachsrahmkartoffel', 'r-haehnchenkokoscurry', 'r-kichererbsencurry', 'r-linsenpasta', 'r-putesuesskartoffel']
const foods = new Map(BUILTIN_FOODS.map(f => [f.id, f]))
const oils = defaultPrefs().oils
const mk = (kcal: number, mealCount: 3 | 4 | 5, prefs: Preferences = defaultPrefs(), extra: Partial<Profile> = {}) => {
  const plan = generatePlan({ profile: { ...defaultProfile(), kcalMode: 'manual', kcalManual: kcal, mealCount, ...extra }, foods: BUILTIN_FOODS, recipes: BUILTIN_RECIPES, prefs, startDate: '2026-11-16', days: 7, seed: 3 })
  const ctx = buildContext(BUILTIN_FOODS, BUILTIN_RECIPES, prefs)
  return { plan, ctx, a: analyzePlan(plan, ctx, mealCount), factors: plan.days.flatMap(d => d.meals.map(m => m.factor)) }
}
const outside = (f: number[]) => f.filter(x => x < PREF_MIN - 1e-9 || x > PREF_MAX + 1e-9).length / f.length

describe('Energiereiche Rezepte: Plausibilität der Nährwerte (berechnet von der Engine, nicht von Hand gesetzt)', () => {
  it('alle 24 Rezepte existieren, haben Schritte, gültige Zutaten und eindeutige IDs', () => {
    const ids = BUILTIN_RECIPES.map(r => r.id); expect(new Set(ids).size).toBe(ids.length)
    for (const id of HIGH) {
      const r = BUILTIN_RECIPES.find(x => x.id === id)!; expect(r, id).toBeDefined()
      expect(r.steps.length, id).toBeGreaterThanOrEqual(1)
      for (const i of r.ingredients) if (!i.foodId.startsWith('oil:')) expect(foods.has(i.foodId), `${id}/${i.foodId}`).toBe(true)
    }
  })
  it('Kalorien je Portion realistisch (Frühstück/Snack 400–800, Hauptgericht 650–950) und Energie ≈ 4P+4K+9F (±12 %)', () => {
    for (const id of HIGH) {
      const r = BUILTIN_RECIPES.find(x => x.id === id)!, m = recipeMacros(r, foods, oils)
      const main = r.slots.includes('mittag') || r.slots.includes('abend')
      expect(m.kcal, id).toBeGreaterThanOrEqual(main ? 650 : 400); expect(m.kcal, id).toBeLessThanOrEqual(main ? 950 : 800)
      const atwater = 4 * m.protein + 4 * m.carbs + 9 * m.fat
      expect(Math.abs(atwater - m.kcal) / m.kcal, id).toBeLessThan(0.12)
      const s = macroShares(m)
      expect(s.protein, id).toBeGreaterThan(8); expect(s.fat, id).toBeLessThan(55)
    }
  })
  it('Hauptgerichte haben mindestens 25 g Protein, Zutatenmengen bleiben unter den Mahlzeit-Höchstwerten bei Faktor 1,5', () => {
    for (const id of HIGH.filter(i => !['r-erdnussshake', 'r-brotnusskaese', 'r-joghurtdattel', 'r-powerhafer', 'r-quarknussbowl', 'r-bananenpfannkuchen', 'r-skyrmuesli', 'r-kichererbsencurry', 'r-linsenpasta'].includes(i))) {
      expect(recipeMacros(BUILTIN_RECIPES.find(x => x.id === id)!, foods, oils).protein, id).toBeGreaterThanOrEqual(25)
    }
    const { ctx } = mk(4000, 5)
    for (const id of HIGH) { expect(ctx.maxFactor.has(id), id).toBe(true); expect(ctx.maxFactor.get(id)!, id).toBeGreaterThanOrEqual(PREF_MAX - 1e-9) }
  })
})

describe('4.000 kcal: erreichbar mit realistischen Mahlzeiten, Portionsgrenzen und Makros', () => {
  it('3 und 5 Mahlzeiten: Tagesziel ≤ 3 % Abweichung, nie über der harten Grenze 2,0×', () => {
    for (const mc of [3, 4, 5] as const) {
      const { plan, ctx, factors } = mk(4000, mc)
      for (const d of plan.days) expect(Math.abs(dayTotals(d, ctx).kcal - 4000) / 4000, `${mc}`).toBeLessThanOrEqual(0.03)
      expect(Math.max(...factors)).toBeLessThanOrEqual(FACTOR_MAX + 1e-9)
    }
  })
  it('Obergrenze 1,5× bleibt Zielbereich: 5 Mahlzeiten → ≥ 70 % der Portionen im Bereich (vorher ≈ 31 %), Rest ist ausgewiesen', () => {
    const five = mk(4000, 5)
    expect(outside(five.factors)).toBeLessThan(0.3)
    if (outside(five.factors) > 0.1) expect(five.a.issues.some(i => i.code === 'portion-range')).toBe(true)   // keine stille Überschreitung
  })
  it('Zusatzmahlzeiten werden bei 3 Mahlzeiten geplant und ausgewiesen; Option „aus“ erhält 3 Mahlzeiten', () => {
    const on = mk(4000, 3), off = mk(4000, 3, defaultPrefs(), { extraMeals: false })
    expect(on.plan.days.some(d => d.meals.length > 3)).toBe(true)
    expect(on.a.issues.some(i => i.code === 'extra-meals')).toBe(true)
    expect(off.plan.days.every(d => d.meals.length === 3)).toBe(true)
    expect(outside(on.factors)).toBeLessThan(outside(off.factors))
  })
  it('Makros: Anteile summieren sich auf ≈ 100 %, Protein ≥ 12 %, Fett ≤ 52 %; Tagessumme = Summe der Mahlzeiten (Engine als einzige Rechenstelle)', () => {
    const { plan, ctx } = mk(4000, 5)
    for (const d of plan.days) {
      const t = dayTotals(d, ctx), s = macroShares(t)
      expect(Math.abs(s.protein + s.carbs + s.fat - 100)).toBeLessThan(1.5)
      expect(s.protein).toBeGreaterThanOrEqual(12); expect(s.fat).toBeLessThanOrEqual(52)
      expect(Math.abs(4 * t.protein + 4 * t.carbs + 9 * t.fat - t.kcal) / t.kcal).toBeLessThan(0.1)
    }
  })
  it('unerreichbares Ziel (8.000 kcal) bleibt ein gekennzeichneter Zielkonflikt, keine künstliche Zielerreichung', () => {
    const { a, plan, ctx } = mk(8000, 5)
    expect(a.issues.find(i => i.code === 'kcal-dev')?.level).toBe('error')
    expect(Math.max(...plan.days.map(d => Math.abs(dayTotals(d, ctx).kcal - 8000) / 8000))).toBeGreaterThan(0.05)
  })
})

describe('Regression: Allergien, Unverträglichkeiten und Ernährungsweisen gelten auch bei hohen Zielen', () => {
  const cases: [string, Preferences][] = [
    ['Nussallergie', { ...defaultPrefs(), restrictions: [{ allergen: 'nuesse', severity: 'allergy' }] }],
    ['Laktoseunverträglichkeit', { ...defaultPrefs(), restrictions: [{ allergen: 'laktose', severity: 'intolerance' }] }],
    ['Glutenallergie', { ...defaultPrefs(), restrictions: [{ allergen: 'gluten', severity: 'allergy' }] }],
    ['vegan', { ...defaultPrefs(), styles: ['vegan'] }],
    ['vegetarisch', { ...defaultPrefs(), styles: ['vegetarisch'] }],
  ]
  for (const [name, prefs] of cases) {
    it(`${name} bei 4.000 kcal: kein unzulässiges Rezept, Portionen ≤ 2,0×, Abweichung erreicht oder gemeldet`, () => {
      const { plan, ctx, a, factors } = mk(4000, 5, prefs)
      for (const d of plan.days) for (const m of d.meals) expect(recipeViolation(ctx.recipes.get(m.recipeId)!, ctx.foods, prefs, plan.oils), `${name}/${m.recipeId}`).toBeNull()
      expect(Math.max(...factors)).toBeLessThanOrEqual(FACTOR_MAX + 1e-9)
      const worst = Math.max(...plan.days.map(d => Math.abs(dayTotals(d, ctx).kcal - 4000) / 4000))
      if (worst > 0.05) expect(a.issues.some(i => i.code === 'kcal-dev')).toBe(true)
    })
  }
  it('Normalziel 2.200 kcal (3 Mahlzeiten) bleibt unverändert: 3 Mahlzeiten pro Tag, Portionen im Bereich, kein Zusatzmahlzeiten-Hinweis', () => {
    const { plan, a, factors } = mk(2200, 3)
    expect(plan.days.every(d => d.meals.length === 3)).toBe(true)
    expect(outside(factors)).toBeLessThanOrEqual(0.1)
    expect(a.issues.some(i => i.code === 'extra-meals' || i.code === 'kcal-dev')).toBe(false)
  })
})
