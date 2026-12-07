import { describe, expect, it } from 'vitest'
import { BUILTIN_FOODS } from '../data/foods'
import { BUILTIN_RECIPES } from '../data/recipes'
import { defaultPrefs, defaultProfile } from './defaults'
import { FACTOR_MAX, PREF_MAX, PREF_MIN, analyzePlan, buildContext, generatePlan } from './planner'

const run = (kcal: number, mealCount: 3 | 4 | 5, extraMeals = false) => {
  const prefs = defaultPrefs()
  const plan = generatePlan({ profile: { ...defaultProfile(), kcalMode: 'manual', kcalManual: kcal, mealCount, extraMeals }, foods: BUILTIN_FOODS, recipes: BUILTIN_RECIPES, prefs, startDate: '2026-11-16', days: 7, seed: 3 })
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

describe('Zusätzliche Mahlzeiten bei hohem Kalorienziel (Planungsoption)', () => {
  const maxDev = (a: ReturnType<typeof run>['a']) => Math.max(...a.days.map(d => Math.abs(d.devPct)))
  const outside = (f: number[]) => f.filter(x => x < PREF_MIN - 1e-9 || x > PREF_MAX + 1e-9).length / f.length
  it('normales Ziel (2.000 kcal): Verhalten unverändert – gleiche Mahlzeitenzahl, identische Portionen mit und ohne Option', () => {
    const on = run(2000, 3, true), off = run(2000, 3, false)
    expect(on.plan.days.every(d => d.meals.length === 3)).toBe(true)
    expect(on.factors).toEqual(off.factors)
    expect(on.a.issues.some(i => i.code === 'extra-meals')).toBe(false)
  })
  it('hohes Ziel (3.600 kcal, 3 Mahlzeiten): Snacks werden ergänzt, Abweichung sinkt von >15 % auf ≤ 3 %, Hinweis erklärt es', () => {
    const on = run(3600, 3, true), off = run(3600, 3, false)
    expect(maxDev(off.a)).toBeGreaterThan(15)
    expect(maxDev(on.a)).toBeLessThanOrEqual(3)
    expect(on.plan.days.some(d => d.meals.length > 3)).toBe(true)
    expect(on.plan.days.every(d => d.meals.length <= 5)).toBe(true)
    const info = on.a.issues.find(i => i.code === 'extra-meals')!
    expect(info.level).toBe('info')
    expect(info.detail).toMatch(/zusätzliche|Snacks/)
  })
  it('Portionen verlassen den empfohlenen Bereich seltener als ohne Option und werden nie über die harte Grenze 2,0× hinaus gedehnt', () => {
    for (const kcal of [2800, 3200, 4000]) {
      const on = run(kcal, 3, true), off = run(kcal, 3, false)
      expect(outside(on.factors), String(kcal)).toBeLessThan(outside(off.factors))
      expect(Math.max(...on.factors)).toBeLessThanOrEqual(FACTOR_MAX + 1e-9)
    }
  })
  it('4.000 kcal bleibt ein ehrlich gekennzeichneter Zielkonflikt: Portionen außerhalb des Bereichs werden gemeldet, keine künstlich exakte Zielerreichung', () => {
    const on = run(4000, 3, true)
    expect(on.a.issues.some(i => i.code === 'portion-range')).toBe(true)
    expect(on.a.issues.find(i => i.code === 'portion-range')!.detail).toMatch(/Größte geplante Portion/)
    expect(maxDev(on.a)).toBeLessThan(maxDev(run(4000, 3, false).a))
  })
  it('Option „aus“ erhält die gewählte Mahlzeitenzahl exakt (Schutz bestehender Einstellungen)', () => {
    expect(run(3600, 3, false).plan.days.every(d => d.meals.length === 3)).toBe(true)
  })
})
