import { describe, expect, it } from 'vitest'
import { BUILTIN_FOODS } from '../data/foods'
import { BUILTIN_RECIPES } from '../data/recipes'
import { defaultPrefs, defaultProfile } from './defaults'
import { FACTOR_MAX, PREF_MAX, PREF_MIN, analyzePlan, buildContext, generatePlan } from './planner'

const run = (kcal: number, mealCount: 3 | 5) => {
  const prefs = defaultPrefs()
  const plan = generatePlan({ profile: { ...defaultProfile(), kcalMode: 'manual', kcalManual: kcal, mealCount }, foods: BUILTIN_FOODS, recipes: BUILTIN_RECIPES, prefs, startDate: '2026-11-16', days: 7, seed: 3 })
  const a = analyzePlan(plan, buildContext(BUILTIN_FOODS, BUILTIN_RECIPES, prefs), mealCount)
  return { plan, a, factors: plan.days.flatMap(d => d.meals.map(m => m.factor)) }
}

describe('Ursache von Kalorienabweichung und Portionen 2,00×', () => {
  it('normales Ziel: Portionen im empfohlenen Bereich, kein Kalorien-/Portionshinweis', () => {
    const { a, factors } = run(2000, 3)
    expect(factors.every(f => f >= PREF_MIN && f <= PREF_MAX)).toBe(true)
    expect(a.issues.some(i => i.code === 'kcal-dev' || i.code === 'portion-range')).toBe(false)
  })
  it('sehr hohes Ziel (4.000 kcal, 3 Mahlzeiten): Portionen werden hart bei 2,0× gedeckelt, die Abweichung bleibt ehrlich sichtbar', () => {
    const { a, factors } = run(4000, 3)
    expect(Math.max(...factors)).toBeLessThanOrEqual(FACTOR_MAX + 1e-9)
    expect(Math.max(...factors)).toBe(FACTOR_MAX)
    const dev = a.issues.find(i => i.code === 'kcal-dev')!
    expect(dev.level).toBe('error')
    expect(dev.detail).toMatch(/Ziel liegt bei Ø 4\.000 kcal/)
    expect(dev.detail).toMatch(/höchstens 2,0×/)
    expect(a.days.every(d => d.devPct < -5)).toBe(true) // Unterversorgung, nicht Überschreitung
    expect(a.issues.find(i => i.code === 'portion-range')?.detail).toBeTruthy()
  })
  it('mehr Mahlzeiten verringern die Abweichung (die im Hinweis genannte Abhilfe wirkt)', () => {
    const three = run(4000, 3).a, five = run(4000, 5).a
    const worst = (x: typeof three) => Math.max(...x.days.map(d => Math.abs(d.devPct)))
    expect(worst(five)).toBeLessThan(worst(three))
  })
})
