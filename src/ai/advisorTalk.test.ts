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

describe('QA-Befunde (unabhängiger Review) – Regressionen', () => {
  const nlu = (t: string) => parseCommands(t, { state: base, today: T } as never)
  it('Zutat ohne Menge wird nicht stillschweigend verworfen → Rückfrage', () => {
    const r = nlu('Ich möchte zum Frühstück immer 2 Eier und Haferflocken essen'); expect(r.kind).toBe('clarify')
    expect(JSON.stringify(r)).toMatch(/Wie viel/)
  })
  it('Negation und Fragen lösen keine Planänderung aus', () => {
    for (const t of ['Ich möchte zum Frühstück immer 2 Eier und 200 g Hackfleisch nicht essen', 'Darf ich zum Frühstück immer 2 Eier essen?', 'Soll ich zum Frühstück immer 2 Eier essen?']) expect(JSON.stringify(nlu(t))).not.toMatch(/set_slot_foods|Zeitraum/)
  })
  it('keine Suffix-Zuordnung: „Fleisch“/„Milch“ werden nicht still zu anderen Lebensmitteln', () => {
    const r = nlu('Ich möchte zum Frühstück immer 100 g Fleisch essen'); expect(JSON.stringify(r)).not.toMatch(/set_slot_foods/); expect(r.kind).toBe('clarify')
  })
  it('Zähl-/Zeitwörter sind keine Lebensmittel', () => { for (const t of ['Ich möchte zum Frühstück immer 2 mal essen', 'Ich möchte zum Frühstück immer 3 Stunden vorher essen']) expect(JSON.stringify(nlu(t))).not.toMatch(/finde ich nicht|set_slot_foods/) })
  it('„1 Ei“ wird erkannt', () => { expect(JSON.stringify(nlu('Ich möchte zum Frühstück immer 1 Ei essen'))).toMatch(/Zeitraum|set_slot_foods/) })
  it('andere Befehle im selben Satz werden nicht verschluckt', () => { expect(JSON.stringify(nlu('Setze Milch auf die Einkaufsliste, ich möchte immer zum Frühstück 2 Eier essen'))).toMatch(/update_shopping_list/) })
  it('Floskel + Auftrag wird NICHT als Smalltalk beantwortet', () => {
    for (const t of ['Guten Tag Plan erstellen', 'Hallo keto', 'Danke das war falsch', 'Alles klar', 'Was machst du heute Abend', 'Was kannst du mit Eiern machen', 'Bis später Plan löschen']) expect(talkKind(t), t).toBeNull()
    for (const t of ['Hallo James', 'Guten Morgen zusammen', 'Was kannst du?']) expect(talkKind(t), t).not.toBeNull()
  })
  it('verifyApplied erkennt ein falsches Rezept bei set_slot_foods', () => {
    const d = base.plan!.days.filter(x => x.date >= T).map(x => x.date)
    const mk = (food: string) => [{ type: 'set_slot_foods', slot: 'fruehstueck', items: [{ food_name: food, grams: 100 }], dates: d }]
    const c = commit(mk('Hühnerei'), base, 'user', T); if (!c.ok) throw new Error(c.reason)
    expect(verifyApplied(mk('Hühnerei'), c.state)).toBeNull()
    expect(verifyApplied(mk('Banane'), c.state)).toMatch(/fehlt/)
  })
})

describe('S23-Screenshot-Satz und Plan-Auskunft', () => {
  it('„trage … ein. Das soll für jeden Tag gelten“ mit „zwei hundert Gramm“', () => {
    const r = parseCommands('Bitte trage für mein Frühstück zwei Eier und zwei hundert Gramm Rinderhackfleisch ein. Das soll für jeden Tag gelten', { state: base, today: T } as never) as { kind: string; question?: string; options?: { commands: { type: string; items?: { grams?: number; count?: number }[] }[] }[] }
    expect(r.kind).toBe('clarify')
    const cmd = r.options![0].commands[0]
    expect(cmd.type).toBe('set_slot_foods')
    expect(cmd.items!.map(i => i.count ?? i.grams)).toEqual([2, 200])
  })
  it('„zweihundert Gramm“ zusammengeschrieben', () => {
    const r = parseCommands('Trage für das Mittagessen jeden Tag zweihundert Gramm Hackfleisch ein', { state: base, today: T } as never) as { kind: string; options?: { commands: { items?: { grams?: number }[] }[] }[] }
    expect(r.options?.[0].commands[0].items?.[0].grams).toBe(200)
  })
  it('Was esse ich morgen zum Frühstück? – Antwort aus dem Plan, keine Änderung', () => {
    const a = ask('Was esse ich morgen zum Frühstück?')
    expect(a.fallback).toBeFalsy()
    expect(a.text).toMatch(/Frühstück: .+kcal/)
  })
  it('Eiweiß diese Woche und fehlende Zutaten', () => {
    expect(ask('Wie viel Eiweiß habe ich diese Woche gegessen?').text).toMatch(/g Eiweiß geplant/)
    expect(ask('Welche Zutaten fehlen mir für meinen Plan?').fallback).toBeFalsy()
  })
})

describe('Status „Modell nicht verfügbar“ nach Laden', () => {
  it('Laufzeitfehler wird nach erfolgreichem Laden gelöscht', async () => {
    const { noteLocalRuntimeError, clearLocalRuntimeError, localLlmState } = await import('./localModel/provider')
    noteLocalRuntimeError(new Error('NOT_FOUND alte Datei'))
    clearLocalRuntimeError()
    // In Node ist das native Modell nicht unterstützt → ehrlich „Regelbasierter Fallback“, nie „nicht verfügbar“ durch Altfehler
    expect((await localLlmState()).kind).toBe('fallback')
  })
})

describe('QA-Befunde 0.12.7', () => {
  const P = (t: string) => parseCommands(t, { state: base, today: T } as never) as { kind: string }
  it('Verneinung in späterem Satz → keine Wiederholungs-Aktion', () => {
    expect((P('Trage zum Frühstück zwei Eier ein. Das soll nicht für jeden Tag gelten') as { options?: unknown[] }).options ?? []).toHaveLength(0)
    expect((P('Trage zum Frühstück zwei Eier ein. Jeden Tag? Nein') as { options?: unknown[] }).options ?? []).toHaveLength(0)
  })
  it('Kommaform wird erkannt', () => {
    expect(P('Trage zum Frühstück zwei Eier und 200 g Hackfleisch ein, jeden Tag').kind).toBe('clarify')
  })
  it('Plan-Auskunft: „Was esse ich heute?“ ja, Bedingungsfrage nein', () => {
    expect(ask('Was esse ich heute?').text).toMatch(/kcal/)
    expect(ask('Was esse ich zum Frühstück, wenn ich Eier nicht mag?').text).not.toMatch(/steht auf deinem Plan/)
  })
})

describe('Restlücken 0.12.9', () => {
  const P = (t: string) => parseCommands(t, { state: base, today: T } as never) as { kind: string; question?: string; options?: { commands: { items?: { grams?: number; count?: number }[] }[] }[] }
  it('Verneinung → Rückfrage statt Cloud-Hinweis', () => {
    const r = P('Trage zum Frühstück zwei Eier ein. Das soll nicht für jeden Tag gelten')
    expect(r.kind).toBe('clarify'); expect(r.question).toMatch(/ändere ich nichts/)
  })
  it('Menge nach dem Namen', () => {
    const r = P('Trage zum Frühstück Hackfleisch 200 g und Eier 2 ein, jeden Tag')
    expect(r.options?.[0].commands[0].items?.map(i => i.grams ?? i.count)).toEqual([200, 2])
  })
  it('halbe Banane', () => {
    const r = P('Trage zum Frühstück eine halbe Banane und 200 g Quark ein, jeden Tag')
    expect(r.kind).toBe('clarify')
  })
  it('„Tausche das Frühstück morgen“ nutzt morgen; Auskunft sagt „Morgen“', () => {
    expect(ask('Tausche mein Frühstück morgen').text).toContain('2026-11-17')
    expect(ask('Was esse ich morgen zum Frühstück?').text).toMatch(/^Morgen/)
  })
})

describe('Begrüßung: Mahlzeitenzahl passt zur Aufzählung', () => {
  it('mehrfach vorkommende Mahlzeitenarten mit Anzahl', () => {
    const s = structuredClone(base); const d = s.plan!.days.find(x => x.date >= T)!
    d.meals.push({ ...d.meals.find(m => m.slot === 'snack') ?? d.meals[0], id: 'dup-snack', slot: 'snack' }, { ...d.meals[0], id: 'dup-snack2', slot: 'snack' })
    const t = ask('Hallo', s).text
    expect(t).toMatch(/\d+× Snack/); expect(t).toMatch(/digitaler Ernährungsberater von James Nutrition/)
  })
})

describe('Gerätesatz „täglichen Frühstück. Standardmässig zwei Eier ein“', () => {
  it('wird als wiederkehrende Frühstücksänderung erkannt', () => {
    const r = parseCommands('Bitte trage in meinem täglichen Frühstück. Standardmässig zwei Eier ein', { state: base, today: T } as never) as { kind: string; options?: { commands: { items?: { count?: number }[] }[] }[] }
    expect(r.kind).toBe('clarify'); expect(r.options?.[0].commands[0].items?.[0].count).toBe(2)
  })
})

describe('QA 0.13.4: einmalig bleibt einmalig, Fragen ändern nichts', () => {
  type R = { kind: string; options?: { commands: { type: string; dates: string[]; items: { count?: number }[] }[] }[] }
  const p = (t: string) => parseCommands(t, { state: base, today: T } as never) as unknown as R
  it.each(['Trage heute in mein tägliches Frühstück zwei Eier ein', 'Trage nur heute in meinem täglichen Frühstück zwei Eier ein', 'Trage heute zum Frühstück zwei Eier ein', 'Trage heute zwei Eier zum Frühstück ein', 'Ich möchte heute zum Frühstück zwei Eier essen'])('nur heute: %s', t => {
    const r = p(t); expect(r.options).toHaveLength(1); expect(r.options![0].commands[0]).toMatchObject({ type: 'set_slot_foods', dates: [T], items: [{ count: 2 }] })
  })
  it('morgen: genau ein Tag, nicht heute', () => { const d = p('Trage morgen zum Frühstück zwei Eier ein').options![0].commands[0].dates; expect(d).toHaveLength(1); expect(d[0] > T).toBe(true) })
  it('gestern: keine Änderung', () => { expect(p('Trage gestern in mein tägliches Frühstück zwei Eier ein').options ?? []).toHaveLength(0) })
  it.each(['Trage täglich zwei Eier zum Frühstück ein', 'Ich möchte jeden Morgen zum Frühstück zwei Eier essen', 'Kannst du jeden Tag zum Frühstück zwei Eier eintragen?'])('Serie bleibt Serie: %s', t => {
    const r = p(t); expect(r.options).toHaveLength(2); expect(r.options![1].commands[0].dates.length).toBeGreaterThan(1)
  })
  it.each(['Ist es gesund, täglich zum Frühstück 2 Eier zu essen?', 'Ist es gesund standardmäßig zum Frühstück zwei Eier zu essen', 'Wäre es gut täglich zum Frühstück zwei Eier zu essen', 'Trage in meinem täglichen Frühstück nicht zwei Eier ein', 'Trage zum Frühstück zwei Eier ein, aber nicht standardmäßig'])('keine Änderung: %s', t => {
    const r = p(t); expect(r.kind).not.toBe('commands'); expect(r.options ?? []).toHaveLength(0)
  })
})
