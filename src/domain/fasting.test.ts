import { describe, expect, it } from 'vitest'
import { FASTING_CAUTION, clock, fastingEnd, fastingNow, fastingNowText, fastingText, mealTimes, skipFor, withFasting } from './fasting'
import { analyzePlan, buildContext, slotsFor } from './planner'
import { profileSchema } from './schemas'
import { defaultProfile } from './defaults'
import { parseState } from './persistence'
import { CASE_TODAY as T, baseState } from '../ai/local/cases'
import { commit, evaluate } from '../ai/engine'
import { profileCommands } from '../ai/profileCommands'
import { parseCommands } from '../ai/nlu'
import { planInfo } from '../ai/local'
import { buildAiContext } from '../ai/context'
import type { AppState, Fasting, Profile } from './types'

const F: Fasting = { start: '12:00', hours: 8 }, at = (h: number, m = 0) => new Date(2026, 11, 29, h, m)
const run = (text: string, s: AppState) => { const n = parseCommands(text, { state: s, today: T }); if (n.kind !== 'commands') throw new Error(`${text}: ${n.kind}`); const r = commit(n.commands, s, 'user', T); if (!r.ok) throw new Error(r.reason); return r.state }

describe('Intervallfasten: Zeiten', () => {
  it('Stand und nächster Wechsel, auch an den Grenzen und über Mitternacht', () => {
    expect(fastingNow(F, at(12))).toMatchObject({ eating: true, elapsed: 0, left: 480, until: '20:00' }); expect(fastingNow(F, at(19, 59))).toMatchObject({ eating: true, left: 1 })
    expect(fastingNow(F, at(20))).toMatchObject({ eating: false, elapsed: 0, left: 960, until: '12:00' }); expect(fastingNow(F, at(0, 30))).toMatchObject({ eating: false, elapsed: 270, left: 690 })
    const late = { start: '18:00', hours: 8 }; expect(fastingEnd(late)).toBe('02:00'); expect(fastingNow(late, at(1))).toMatchObject({ eating: true, left: 60 }); expect(fastingNow(late, at(3)).eating).toBe(false)
    expect(fastingNowText(F, at(6, 45))).toBe('Du fastest gerade: noch 5 Std. 15 Min. Essen kannst du ab 12:00 Uhr.'); expect(fastingText(F)).toBe('16:8 (Essen 12:00–20:00 Uhr)'); expect(clock(-15)).toBe('23:45')
  })
  it('Hauptmahlzeiten passend zum Fenster, mindestens eine bleibt', () => {
    expect(skipFor(F)).toEqual(['fruehstueck']); expect(skipFor({ start: '08:00', hours: 8 })).toEqual(['abend']); expect(skipFor({ start: '08:00', hours: 12 })).toEqual([])
    for (let h = 0; h < 24; h++) for (let w = 4; w <= 14; w++) expect(skipFor({ start: clock(h * 60), hours: w }).length, `${h}/${w}`).toBeLessThan(3)
  })
  it('Mahlzeiten liegen aufsteigend im Fenster', () => {
    expect(mealTimes(F, ['mittag', 'snack', 'abend'])).toEqual(['12:00', '15:30', '19:00']); expect(mealTimes(F, ['abend'])).toEqual(['19:00']); expect(mealTimes(F, [])).toEqual([])
    for (const hours of [4, 8, 14]) for (let n = 1; n <= 8; n++) { const t = mealTimes({ start: '06:00', hours }, Array(n).fill('snack')); expect([...t].sort()).toEqual(t); expect(new Set(t).size).toBe(n); expect(t[0] >= '06:00' && t[n - 1] < fastingEnd({ start: '06:00', hours })).toBe(true) }
  })
  it('kein Snack vor der ersten geplanten Hauptmahlzeit', () => { for (let n = 1; n <= 5; n++) expect(slotsFor({ mealCount: 2 + n, skipMeals: ['fruehstueck'] })[0].slot).toBe('mittag') })
})

describe('Intervallfasten: Profil und Engine', () => {
  it('ein-/ausschalten passt die Mahlzeiten an, eigene Auswahl bleibt', () => {
    const p = defaultProfile(), a = withFasting(p, F); expect(a).toMatchObject({ skipMeals: ['fruehstueck'], mealCount: 2, fasting: F })
    expect(withFasting(a, undefined)).toMatchObject({ skipMeals: [], mealCount: 3 }); expect(withFasting(a, { start: '08:00', hours: 8 })).toMatchObject({ skipMeals: ['abend'], mealCount: 2 })
    const own = { ...a, skipMeals: [], mealCount: 4 }; expect(withFasting(own, { start: '13:00', hours: 6 })).toMatchObject({ skipMeals: [], mealCount: 4 })
  })
  it('Schema: Grenzen, Uhrzeit, erst ab 18', () => {
    const ok = (f: unknown, age = 30) => profileSchema.safeParse({ ...defaultProfile(), age, fasting: f }).success
    expect(ok(F)).toBe(true); for (const f of [{ start: '12:00', hours: 3 }, { start: '12:00', hours: 15 }, { start: '25:00', hours: 8 }, { start: '', hours: 8 }, { start: '12:00', hours: 7.5 }]) expect(ok(f)).toBe(false); expect(ok(F, 17)).toBe(false)
  })
  it('Vorschau mit Hinweis, Plan ohne Frühstück, 4.000 kcal erreichbar, Speichern/Laden, KI darf es nicht', () => {
    const s = baseState(); s.profile = { ...s.profile, kcalMode: 'manual', kcalManual: 4000, extraMeals: true }
    const cmds = profileCommands(s.profile, withFasting(s.profile, F)), e = evaluate(cmds[0], s, T); if (!e.ok) throw new Error(e.reason)
    expect(e.preview.lines.join('\n')).toMatch(/Intervallfasten: aus → 16:8 \(Essen 12:00–20:00 Uhr\)/); expect(e.preview.warnings).toContain(FASTING_CAUTION)
    const r = commit(cmds, s, 'user', T); if (!r.ok) throw new Error(r.reason); const days = r.state.plan!.days.filter(d => d.date >= T)
    expect(days.every(d => d.meals.every(m => m.slot !== 'fruehstueck'))).toBe(true)
    const a = analyzePlan({ ...r.state.plan!, days }, buildContext(s.foods, s.recipes, s.prefs), r.state.profile); expect(Math.max(...a.days.map(d => Math.abs(d.devPct)))).toBeLessThan(5)
    const l = parseState(JSON.parse(JSON.stringify(r.state)), 'import'); expect(l.ok && l.state.profile.fasting).toEqual(F)
    expect(commit(cmds, s, 'assistant', T).ok).toBe(false)
    expect((buildAiContext(r.state, buildContext(s.foods, s.recipes, s.prefs), 'Erkläre Paleo', T, 4000).payload.profile as Record<string, unknown>).fasting).toBe(fastingText(F))
  })
})

describe('Intervallfasten: Berater', () => {
  const s0 = baseState(), f = (t: string, s = s0): Profile['fasting'] => run(t, s).profile.fasting
  it('Einstellen, ändern, beenden', () => {
    expect(f('Stelle Intervallfasten 16:8 ein')).toEqual(F); expect(f('Ich möchte Intervallfasten 18:6 ab 13 Uhr machen')).toEqual({ start: '13:00', hours: 6 }); expect(f('Intervallfasten 14/10 ab 9:30')).toEqual({ start: '09:30', hours: 10 })
    expect(f('Setze mein Essensfenster von 11 bis 19 Uhr')).toEqual({ start: '11:00', hours: 8 }); expect(f('Ich will 16:8 fasten')).toEqual(F)
    const s1 = run('Intervallfasten 16:8', s0); expect(f('Mein Essensfenster soll ab 10 Uhr beginnen', s1)).toEqual({ start: '10:00', hours: 8 }); expect(f('Beende das Intervallfasten', s1)).toBeUndefined(); expect(run('Beende das Intervallfasten', s1).profile).toEqual(s0.profile)
  })
  it('ohne Form Rückfrage, Unmögliches abgelehnt, Fragen ändern nichts', () => {
    const k = (t: string) => parseCommands(t, { state: s0, today: T })
    const c = k('Ich möchte Intervallfasten machen'); expect(c.kind).toBe('clarify'); if (c.kind === 'clarify') expect(c.options.map(o => o.label)).toEqual(['14:10', '16:8', '18:6'])
    for (const t of ['Intervallfasten 23:1', 'Intervallfasten 16:9', 'Essensfenster von 12 bis 13 Uhr']) expect(k(t).kind, t).toBe('refuse')
    for (const t of ['Ist Intervallfasten 16:8 gesund?', 'Was ist Intervallfasten?', 'Soll ich Intervallfasten machen?', 'Hilft Intervallfasten beim Abnehmen?']) expect(k(t).kind, t).toBe('none')
  })
  it('Auskunft zum Stand', () => {
    const s1 = run('Intervallfasten 16:8', s0), cx = buildContext(s1.foods, s1.recipes, s1.prefs), q = (t: string, s = s1) => planInfo(t, s, cx, T)
    for (const t of ['Wann darf ich wieder essen?', 'Wie lange muss ich noch fasten?', 'Faste ich gerade?', 'Darf ich jetzt essen?', 'Wann endet mein Essensfenster?']) expect(q(t), t).toMatch(/16:8 \(Essen 12:00–20:00 Uhr\)/)
    expect(q('Wie lange muss ich noch fasten?', s0)).toMatch(/nicht eingestellt/); for (const t of ['Was ist Intervallfasten?', 'Was esse ich heute?', 'Kann ich Nüsse essen?']) expect(q(t) ?? '', t).not.toMatch(/16:8/)
  })
})
