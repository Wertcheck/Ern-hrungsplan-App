import { describe, expect, it } from 'vitest'
import { BUILTIN_FOODS } from '../data/foods'
import { BUILTIN_RECIPES } from '../data/recipes'
import { defaultPrefs, defaultProfile } from './defaults'
import { profileSchema } from './schemas'
import { FACTOR_MAX, PREF_MAX, PREF_MIN, analyzePlan, buildContext, generatePlan } from './planner'

const run = (kcal: number, mealCount: 3 | 4 | 5, extraMeals = false) => {
  const prefs = defaultPrefs()
  const plan = generatePlan({ profile: { ...defaultProfile(), kcalMode: 'manual', kcalManual: kcal, mealCount, extraMeals }, foods: BUILTIN_FOODS, recipes: BUILTIN_RECIPES, prefs, startDate: '2026-11-16', days: 7, seed: 3 })
  const a = analyzePlan(plan, buildContext(BUILTIN_FOODS, BUILTIN_RECIPES, prefs), mealCount)
  return { plan, a, factors: plan.days.flatMap(d => d.meals.map(m => m.factor)) }
}

describe('Ursache von Kalorienabweichung und Portionen über 1,5×', () => {
  it('normales Ziel: Portionen im empfohlenen Bereich, kein Kalorien-/Portionshinweis', () => {
    const { a, factors } = run(2000, 3)
    expect(factors.filter(f => f >= PREF_MIN - 1e-9 && f <= PREF_MAX + 1e-9).length / factors.length).toBeGreaterThanOrEqual(0.9)
    expect(Math.max(...factors)).toBeLessThan(FACTOR_MAX)
    expect(a.issues.some(i => i.code === 'kcal-dev' || i.code === 'portion-range')).toBe(false)
  })
  it('unerreichbar hohes Ziel (7.000 kcal, 3 Mahlzeiten, ohne Zusatzmahlzeiten): Portionen werden hart bei 1,7× gedeckelt, die Abweichung bleibt ehrlich sichtbar', () => {
    const { a, factors } = run(7000, 3)
    expect(Math.max(...factors)).toBeLessThanOrEqual(FACTOR_MAX + 1e-9)
    expect(Math.max(...factors)).toBe(FACTOR_MAX)
    const dev = a.issues.find(i => i.code === 'kcal-dev')!
    expect(dev.level).toBe('error')
    expect(dev.detail).toMatch(/Ziel liegt bei Ø 7\.000 kcal/)
    expect(dev.detail).toMatch(/höchstens 1,7×/)
    expect(a.days.every(d => d.devPct < -5)).toBe(true) // Unterversorgung, nicht Überschreitung
    expect(a.issues.find(i => i.code === 'portion-range')?.detail).toBeTruthy()
  })
  it('mehr Mahlzeiten verringern die Abweichung (die im Hinweis genannte Abhilfe wirkt)', () => {
    const three = run(7000, 3).a, five = run(7000, 5).a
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
  it('hohes Ziel (3.600 kcal, 3 Mahlzeiten): Snacks werden ergänzt, Kalorienziel ≤ 3 % erreicht und der Anteil der Portionen außerhalb 0,75–1,5× sinkt deutlich (ohne Snacks > 20 %, mit Snacks weniger), Hinweis erklärt es', () => {
    const on = run(3600, 3, true), off = run(3600, 3, false)
    expect(maxDev(off.a)).toBeLessThanOrEqual(3)
    expect(maxDev(on.a)).toBeLessThanOrEqual(3)
    expect(outside(off.factors)).toBeGreaterThan(0.2)
    expect(outside(on.factors)).toBeLessThan(outside(off.factors))
    expect(on.plan.days.some(d => d.meals.length > 3)).toBe(true)
    expect(on.plan.days.every(d => d.meals.length <= 5)).toBe(true)
    const info = on.a.issues.find(i => i.code === 'extra-meals')!
    expect(info.level).toBe('info')
    expect(info.detail).toMatch(/zusätzliche|Snacks/)
  })
  it('Portionen verlassen den empfohlenen Bereich seltener als ohne Option und werden nie über die harte Grenze 1,7× hinaus gedehnt', () => {
    for (const kcal of [2800, 3200, 4000]) {
      const on = run(kcal, 3, true), off = run(kcal, 3, false)
      expect(outside(on.factors), String(kcal)).toBeLessThanOrEqual(outside(off.factors))
      if (kcal >= 4000) expect(outside(on.factors), String(kcal)).toBeLessThan(outside(off.factors))
      expect(Math.max(...on.factors)).toBeLessThanOrEqual(FACTOR_MAX + 1e-9)
    }
  })
  it('4.000 kcal ist mit den energiereichen Rezepten erreichbar (≤ 3 %), Portionen außerhalb des Bereichs bleiben aber gekennzeichnet und die harte Grenze 1,7× gilt', () => {
    const on = run(4000, 3, true), five = run(4000, 5, false)
    expect(maxDev(on.a)).toBeLessThanOrEqual(3); expect(maxDev(five.a)).toBeLessThanOrEqual(3)
    expect(on.a.issues.find(i => i.code === 'portion-range')!.detail).toMatch(/Größte geplante Portion/)
    expect(outside(five.factors)).toBeLessThan(0.3)          // mit 5 Mahlzeiten liegen mind. 70 % der Portionen im empfohlenen Bereich
    expect(Math.max(...on.factors, ...five.factors)).toBeLessThanOrEqual(FACTOR_MAX + 1e-9)
  })
  it('unerreichbares Ziel (7.000 kcal): Zusatzmahlzeiten senken die Abweichung, der Rest bleibt als Fehler sichtbar – keine künstlich exakte Zielerreichung', () => {
    const on = run(7000, 3, true)
    expect(on.a.issues.find(i => i.code === 'kcal-dev')?.level).toBe('error')
    expect(on.a.issues.some(i => i.code === 'portion-range')).toBe(true)
    expect(maxDev(on.a)).toBeLessThan(maxDev(run(7000, 3, false).a))
  })
  it('Option „aus“ erhält die gewählte Mahlzeitenzahl exakt (Schutz bestehender Einstellungen)', () => {
    expect(run(3600, 3, false).plan.days.every(d => d.meals.length === 3)).toBe(true)
  })
  it('Standardpfad: Profil ohne Feld verhält sich wie „an“; Schema akzeptiert true/false, lehnt Nicht-Boolean ab, altes Profil bleibt gültig', () => {
    const base = defaultProfile()
    expect('extraMeals' in base).toBe(false)
    expect(profileSchema.safeParse(base).success).toBe(true)
    expect(profileSchema.safeParse({ ...base, extraMeals: false }).success).toBe(true)
    expect(profileSchema.safeParse({ ...base, extraMeals: 'nein' }).success).toBe(false)
    expect(JSON.parse(JSON.stringify({ ...base, extraMeals: false })).extraMeals).toBe(false)
    const prefs = defaultPrefs(), p = { ...base, kcalMode: 'manual' as const, kcalManual: 4500, mealCount: 3 as const }
    const mk = (profile: typeof p) => generatePlan({ profile, foods: BUILTIN_FOODS, recipes: BUILTIN_RECIPES, prefs, startDate: '2026-11-16', days: 3, seed: 3 })
    expect(mk(p).days.map(d => d.meals.length)).toEqual(mk({ ...p, extraMeals: true } as typeof p).days.map(d => d.meals.length))
    expect(mk(p).days.some(d => d.meals.length > 3)).toBe(true)
  })
  it('Ausgangswert 4 Mahlzeiten: hohes Ziel ergänzt höchstens auf 5, nie mehr; bei 5 passiert nichts', () => {
    const a = run(3600, 4, true), b = run(3600, 4, false)
    expect(a.plan.days.every(d => d.meals.length >= 4 && d.meals.length <= 5)).toBe(true)
    expect(maxDev(a.a)).toBeLessThanOrEqual(maxDev(b.a))
    expect(run(3600, 5, true).factors).toEqual(run(3600, 5, false).factors)
  })
  it('kein Snack-Rezept zulässig: keine Eskalation, Plan bleibt vollständig und fehlerfrei', () => {
    const noSnack = BUILTIN_RECIPES.filter(r => !r.slots.includes('snack'))
    const prefs = defaultPrefs()
    const plan = generatePlan({ profile: { ...defaultProfile(), kcalMode: 'manual', kcalManual: 3600, mealCount: 3 }, foods: BUILTIN_FOODS, recipes: noSnack, prefs, startDate: '2026-11-16', days: 3, seed: 3 })
    expect(plan.days.every(d => d.meals.length === 3 && new Set(d.meals.map(m => m.recipeId)).size === 3)).toBe(true)
    expect(plan.days.every(d => d.meals.every(m => m.factor <= FACTOR_MAX + 1e-9))).toBe(true)
  })
  it('einmaliges Tagesziel eskaliert weiterhin (bisheriges Verhalten), auch wenn die Profil-Option aus ist', () => {
    const prefs = defaultPrefs()
    const plan = generatePlan({ profile: { ...defaultProfile(), kcalMode: 'manual', kcalManual: 2000, mealCount: 3, extraMeals: false }, foods: BUILTIN_FOODS, recipes: BUILTIN_RECIPES, prefs, startDate: '2026-11-16', days: 2, seed: 3, dayTargets: { '2026-11-16': 5000 } })
    expect(plan.days[0].meals.length).toBeGreaterThan(3)
    expect(plan.days[1].meals.length).toBe(3)
  })
  it('Makro-Hinweis: eigene, unerreichbare Makroziele erzeugen macro-dev mit Ist/Ziel-Werten (nur Information)', () => {
    const prefs = defaultPrefs()
    const profile = { ...defaultProfile(), kcalMode: 'manual' as const, kcalManual: 2000, macroGoals: { proteinG: 40, carbsG: 50, fatG: 190 } }
    const plan = generatePlan({ profile, foods: BUILTIN_FOODS, recipes: BUILTIN_RECIPES, prefs, startDate: '2026-11-16', days: 7, seed: 3 })
    const a = analyzePlan(plan, buildContext(BUILTIN_FOODS, BUILTIN_RECIPES, prefs), 3)
    const m = a.issues.find(i => i.code === 'macro-dev')
    expect(m?.detail).toMatch(/Zielanteile.*Im Plan-Durchschnitt/)
    expect(m?.level).toBe('info') // nie als Fehler/Warnung: Orientierung, keine Diagnose
    const std = run(2000, 3).a.issues.find(i => i.code === 'macro-dev')
    if (std) expect(std.level).toBe('info')
  })

  it('Entscheidung 0.9.7: harte Grenze 1,7×, bevorzugt 0,75–1,5×; 4.000 kcal mit 5 Mahlzeiten ≤ 1,7× und Überschreitungen > 1,5× werden gemeldet', () => {
    expect(FACTOR_MAX).toBe(1.7); expect(PREF_MAX).toBe(1.5)
    const prefs = defaultPrefs()
    const plan = generatePlan({ profile: { ...defaultProfile(), kcalMode: 'manual', kcalManual: 4000, mealCount: 5 }, foods: BUILTIN_FOODS, recipes: BUILTIN_RECIPES, prefs, startDate: '2026-11-16', days: 7, seed: 3 })
    const f = plan.days.flatMap(d => d.meals.map(m => m.factor))
    expect(Math.max(...f)).toBeLessThanOrEqual(1.7 + 1e-9)
    const a = analyzePlan(plan, buildContext(BUILTIN_FOODS, BUILTIN_RECIPES, prefs), 5)
    expect(Math.max(...a.days.map(d => Math.abs(d.devPct)))).toBeLessThanOrEqual(3)
    expect(f.some(x => x > PREF_MAX + 1e-9)).toBe(true)   // Seed 3: Ausnahmen existieren, also muss der Hinweis erscheinen
    expect(a.issues.some(i => i.code === 'portion-range' && /Ausnahmen \(vom Planer höchstens 1,7×\)/.test(i.text))).toBe(true)
    const three = generatePlan({ profile: { ...defaultProfile(), kcalMode: 'manual', kcalManual: 4000, mealCount: 3 }, foods: BUILTIN_FOODS, recipes: BUILTIN_RECIPES, prefs, startDate: '2026-11-16', days: 7, seed: 3 })
    const a3 = analyzePlan(three, buildContext(BUILTIN_FOODS, BUILTIN_RECIPES, prefs), 3)
    expect(Math.max(...three.days.flatMap(d => d.meals.map(m => m.factor)))).toBeLessThanOrEqual(1.7 + 1e-9)
    expect(a3.issues.find(i => i.code === 'portion-range')?.level).toBe('warn')   // 3 Mahlzeiten: >20 % außerhalb → Warnung statt stiller Überschreitung
  })

  it('0.9.8: manuell gesetzte Portion über 1,7× wird nie still akzeptiert (Warnung mit Hinweis auf die Planergrenze)', () => {
    const prefs = defaultPrefs()
    const plan = generatePlan({ profile: { ...defaultProfile(), kcalMode: 'manual', kcalManual: 2200, mealCount: 3 }, foods: BUILTIN_FOODS, recipes: BUILTIN_RECIPES, prefs, startDate: '2026-11-16', days: 7, seed: 3 })
    const ctx = buildContext(BUILTIN_FOODS, BUILTIN_RECIPES, prefs)
    expect(analyzePlan(plan, ctx, 3).issues.some(i => /Planergrenze/.test(i.text))).toBe(false)
    const edited = { ...plan, days: plan.days.map((d, k) => (k === 0 ? { ...d, meals: d.meals.map((m, j) => (j === 0 ? { ...m, factor: 2.5 } : m)) } : d)) }
    const w = analyzePlan(edited, ctx, 3).issues.find(i => /Planergrenze/.test(i.text))
    expect(w?.level).toBe('warn'); expect(w?.text).toMatch(/1,7×/)
  })
})
