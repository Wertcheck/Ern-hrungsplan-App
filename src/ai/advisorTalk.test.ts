import { describe, expect, it } from 'vitest'
import { CASE_TODAY, baseState } from './local/cases'
import { localAnswer } from './local'
import { talkKind, smallTalk, PERSONA_PROMPT } from './persona'
import { verifyApplied } from './verify'
import { commit, undo } from './engine'
import { parseCommands } from './nlu'
import { saveAndVerify, loadFromStorage, type KV } from '../domain/persistence'
import { buildContext, analyzePlan } from '../domain/planner'
import { kcalTarget } from '../domain/nutrition'

const T = CASE_TODAY, base = baseState()
const cx = buildContext(base.foods, base.recipes, base.prefs)
const ask = (t: string, s = base) => localAnswer(t, s, cx, s.plan ? analyzePlan(s.plan, cx, 4) : null, kcalTarget(s.profile), T)

describe('Gespräch ohne Modell (Offline-Fallback mit Persona)', () => {
  const cases: [string, ReturnType<typeof talkKind>][] = [
    ['Hallo', 'greeting'], ['hallo!', 'greeting'], ['Guten Morgen', 'greeting'], ['Guten Abend!', 'greeting'], ['Hi James', 'greeting'], ['Moin', 'greeting'],
    ['Danke', 'thanks'], ['Vielen Dank!', 'thanks'], ['Super, danke', 'thanks'], ['Tschüss', 'farewell'], ['Bis später', 'farewell'], ['Gute Nacht', 'farewell'],
    ['Was kannst du für mich tun?', 'can'], ['Was kannst du für mich planen?', 'plan_can'], ['Wer bist du?', 'who'], ['Wie geht es dir?', 'how'],
  ]
  for (const [t, k] of cases) it(`„${t}“ → ${k}`, () => {
    expect(talkKind(t)).toBe(k)
    const a = ask(t); expect(a.fallback).toBeFalsy(); expect(a.proposals).toEqual([]); expect(a.text.length).toBeGreaterThan(15)
    expect(a.text).not.toMatch(/Cloud|lokal nicht beantworten|ohne KI/)
  })
  it('Tageszeit wird beachtet, Plan-Kontext genannt, Persona genannt', () => {
    expect(smallTalk('Hallo', base, cx, T, new Date('2026-11-16T08:00:00'))!.text).toMatch(/^Guten Morgen/)
    expect(smallTalk('Hallo', base, cx, T, new Date('2026-11-16T19:00:00'))!.text).toMatch(/^Guten Abend/)
    expect(smallTalk('Hallo', base, cx, T)!.text).toMatch(/Ernährungsberater/); expect(smallTalk('Hallo', base, cx, T)!.text).toMatch(/Mahlzeiten/)
    expect(PERSONA_PROMPT).toMatch(/Ernährungsberater/)
  })
  it('wird nicht mit fachlichen Aktionen verwechselt', () => {
    for (const t of ['Tausche das Mittagessen heute', 'Hallo, setze Milch auf die Einkaufsliste', 'Danke, aber heute 3000 kcal', 'Ich möchte zum Frühstück jeden Tag Eier essen', 'Plane 7 Tage']) expect(talkKind(t)).toBeNull()
    expect(parseCommands('Hallo', { state: base, today: T } as never).kind).toBe('none')
  })
  it('Fachfrage bleibt der Fallback', () => { expect(ask('Wetter heute?').fallback).toBe(true) })
})

describe('Verifizierte Übernahme', () => {
  const d0 = base.plan!.days.find(d => d.date >= T)!, m0 = d0.meals[0]
  const other = base.recipes.find(r => r.slots.includes(m0.slot) && r.id !== m0.recipeId)!
  const cmds = [{ type: 'swap_meal', date: d0.date, meal_id: m0.id, recipe_id: other.id }]
  it('erfolgreicher Commit → Wirkung im Plan sichtbar', () => {
    const c = commit(cmds, base, 'user', T); expect(c.ok).toBe(true); if (!c.ok) return
    expect(verifyApplied(cmds, c.state)).toBeNull()
  })
  it('Wirkung fehlt im Zustand → konkrete Fehlerbeschreibung statt Erfolg', () => {
    expect(verifyApplied(cmds, base)).toMatch(/nicht im Plan sichtbar/)
    expect(verifyApplied([{ type: 'add_meal', date: d0.date, slot: 'snack', recipe_id: 'x' }], base)).toMatch(/fehlt/)
    expect(verifyApplied([{ type: 'remove_meal', date: d0.date, meal_id: m0.id }], base)).toMatch(/noch im Plan/)
  })
  it('Undo stellt den Plan wieder her', () => {
    const c = commit(cmds, base, 'user', T); if (!c.ok) throw new Error('x')
    expect(JSON.stringify(undo(c.state)!.state.plan)).toBe(JSON.stringify(base.plan))
  })
})

describe('Persistenz: Schreiben + erneutes Auslesen', () => {
  const mk = (): KV & { m: Map<string, string> } => { const m = new Map<string, string>(); return { m, getItem: k => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v) }, removeItem: k => { m.delete(k) }, key: i => [...m.keys()][i] ?? null, get length() { return m.size } } }
  it('erfolgreich: gespeicherter Plan entspricht dem Zustand und lässt sich laden', () => {
    const kv = mk(); expect(saveAndVerify(kv, base)).toBe(true)
    expect(JSON.stringify(loadFromStorage(kv).state.plan)).toBe(JSON.stringify(base.plan))
  })
  it('Speicher voll (setItem wirft) → false', () => { const kv = mk(); kv.setItem = () => { throw new Error('Quota') }; expect(saveAndVerify(kv, base)).toBe(false) })
  it('Speicher verwirft still (setItem ohne Wirkung) → false', () => { const kv = mk(); kv.setItem = () => undefined; expect(saveAndVerify(kv, base)).toBe(false) })
  it('veralteter Inhalt wird beim Auslesen erkannt → false', () => { const kv = mk(); kv.setItem = (k, v) => { kv.m.set(k, v.replace(/"changeLog":\[/, '"changeLog":[{"x":1},')) }; expect(saveAndVerify(kv, base)).toBe(false) })
})
