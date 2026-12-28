import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CASE_TODAY as T, baseState } from './local/cases'
import { buildContext } from '../domain/planner'
import { planInfo } from './local'
import { parseCommands } from './nlu'
import { forbiddenMentions, modelFacts } from './persona'
import { guardChatText, interpretLocal } from './localModel/provider'
import { __setPluginForTests, type LocalLlmPlugin } from './localModel/bridge'
import { NativeLlmEngine, resetHostForTests } from './localModel/nativeEngine'
import type { AppState, Preferences } from '../domain/types'

const s0 = baseState(), later = s0.plan!.days.filter(d => d.date > T)[2].date, de = `${Number(later.slice(8))}.${Number(later.slice(5, 7))}.`
const cx = (s: AppState) => buildContext(s.foods, s.recipes, s.prefs)
const chat = (...q: string[]): AppState => ({ ...s0, ai: { ...s0.ai, chat: q.map((content, i) => ({ id: String(i), role: 'user' as const, content, ts: '' })) } })
const info = (t: string, s = s0) => planInfo(t, s, cx(s), T)
type R = { kind: string; question?: string; options?: { commands: { dates?: string[] }[] }[]; commands?: { type: string }[] }
const cmd = (t: string) => parseCommands(t, { state: s0, today: T } as never) as unknown as R
const prefs = (p: Partial<Preferences>): AppState => ({ ...s0, prefs: { ...s0.prefs, styles: [], restrictions: [], customExclusions: [], ...p } })

describe('H1/H2/M5 planInfo', () => {
  it('Datum wird beachtet', () => { expect(info(`Was gibt es am ${de} zum Mittagessen`)).toMatch(new RegExp(`Am ${later.slice(8)}\\.${later.slice(5, 7)}\\.`)); expect(info(`Was gibt es am ${de} zum Mittagessen`)).not.toMatch(/^Heute/) })
  it.each(['Was gibt es zum Abendessen? Streiche das Abendessen', 'Was gibt es zum Abendessen, mach es rückgängig', 'Was gibt es zum Frühstück? Ich wiege heute 80 kg', 'Was gibt es zum Frühstück? Ich esse jetzt vegan',
    'Was gibt es für eiweißreiche Snacks?', 'Was gibt es für Alternativen zum Frühstück', 'Was gibt es statt Brot zum Frühstück', 'Was gibt es zum Frühstück für jemanden mit Nussallergie', 'Was gibt es beim Essen zu beachten',
    'Was esse ich am besten vor dem Training zum Frühstück', 'Was habe ich noch im Kühlschrank zum Essen', 'Was steht auf der Einkaufsliste für das Abendessen', 'Was gibt es nächste Woche zum Frühstück'])('nicht abfangen: %s', t => { expect(info(t)).toBeNull() })
  it('Rückfrage ohne Plan-Bezug bleibt frei', () => { expect(info('Was gibt es noch?', chat('Was ist an Haferflocken gesund?'))).toBeNull(); expect(info('Was noch?', chat('Danke'))).toBeNull() })
  it('verkettete Rückfragen behalten Tag und Mahlzeit; zwei Mahlzeiten', () => {
    const r = info('Und morgen', chat('Was gibt es zum Frühstück', 'Und zum Abendessen?'))!; expect(r).toMatch(/^Morgen/); expect(r).toMatch(/• Abendessen/); expect(r).not.toMatch(/• Frühstück/)
    expect(info('Was gibt es noch', chat('Was gibt es zum Frühstück', 'Und morgen?'))).toMatch(/^Morgen steht außerdem/)
    const b = info('Was gibt es zum Mittagessen und Abendessen')!; expect(b).toMatch(/• Mittagessen/); expect(b).toMatch(/• Abendessen/)
  })
})
describe('H3/M1/M2 Regeln', () => {
  it.each(['Trage heute zum Frühstück zwei Eier und zum Mittagessen 200 g Lachs ein', 'Trage heute und morgen zum Frühstück zwei Eier ein', 'Trage Dienstag und Donnerstag zum Frühstück zwei Eier ein', 'Trage jeden Montag zum Frühstück zwei Eier ein',
    'Trage ab morgen zum Frühstück zwei Eier ein', 'Trage ab morgen täglich zum Frühstück zwei Eier ein', 'Trage von heute bis Freitag zum Frühstück zwei Eier ein', 'Trage jeden Tag außer morgen zum Frühstück zwei Eier ein'])('Rückfrage statt stiller Kürzung: %s', t => {
    const r = cmd(t); expect(r.kind).toBe('clarify'); expect(r.options).toHaveLength(0); expect(r.question).toMatch(/mehrere/)
  })
  it.each(['Kannst du mir sagen ob ich heute zum Frühstück zwei Eier essen soll?', 'Würdest du heute zum Frühstück zwei Eier essen?', 'Kannst du mir sagen, ob ich täglich zum Frühstück zwei Eier essen soll', 'Meinst du ich sollte täglich zum Frühstück zwei Eier essen'])('Frage: %s', t => { const r = cmd(t); expect(r.kind).not.toBe('commands'); expect(r.options ?? []).toHaveLength(0) })
  it('Datum und Tageszeit', () => {
    expect(cmd(`Trage am ${de} zum Frühstück zwei Eier ein`).options![0].commands[0].dates).toEqual([later])
    expect(cmd('Trage heute Morgen zum Frühstück zwei Eier ein').options![0].commands[0].dates).toEqual([T])
    expect(cmd('Trage jeden Morgen zum Frühstück zwei Eier ein').options).toHaveLength(2)
  })
})
describe('H4 Zahlen-Schutz verfälscht nichts', () => {
  it.each(['Bei Gicht iss maximal 100 g Fleisch. Ansonsten gerne Fleisch, Wurst und Innereien.', 'Achtung: Bei Nierenproblemen maximal 50 g Eiweiß. Sonst kannst du gern viel Fleisch und Quark essen.',
    'Iss auf keinen Fall weniger als 1200 kcal. Weniger zu essen ist für viele verlockend und einfach.', 'Du darfst Nüsse essen. Aber nicht mehr als 30 g am Tag. Sie schmecken gut.', 'Nüsse sind lecker und gesund für dich (höchstens 30 g).'])('ganz verworfen: %s', t => { const r = guardChatText(t); expect(r.ok).toBe(false); expect(r.text).toMatch(/Ernährungs-Engine/) })
  it('weitere Zahlenformen, keine Reste', () => {
    for (const t of ['Das sind 450 Kilojoule', 'Dein Kalorienbedarf liegt bei 2000 am Tag', 'Tagesbedarf: 2000']) expect(guardChatText(t).ok, t).toBe(false)
    expect(guardChatText('Du hast 450 Kalorien übrig. Also kannst du naschen. Quark mit Beeren schmeckt richtig gut.').text).toBe('Quark mit Beeren schmeckt richtig gut.')
    expect(guardChatText('Gute Ideen für dich sind:\n1. Quark mit Beeren und Honig\n2. Rührei mit 20 g Käse').text).toBe('Gute Ideen für dich sind:\n1. Quark mit Beeren und Honig')
  })
})
describe('H5/M6 Allergene und Ausschlüsse', () => {
  const al = (a: string) => prefs({ restrictions: [{ allergen: a as never, severity: 'allergy' }] })
  it.each([['nuesse', 'Nussmus Haselnusscreme Mandelmus Mandelmilch Cashewkerne Macadamia Nutella Marzipan Nougat'], ['milch', 'Käsebrot Milchreis Milchshake Sahnesauce Ricotta Schmand Cheddar Molke Whey'], ['eier', 'Eierkuchen Pfannkuchen Mayonnaise Eiersalat Eigelb Eier'],
    ['gluten', 'Spaghetti Pizza Baguette Spätzle Grieß Lasagne Müsli Vollkornbrot'], ['fisch', 'Fischstäbchen Fischfilet Thunfischsalat Fische Sushi Matjes'], ['schalentiere', 'Meeresfrüchte Garnelenspieß Krebs'], ['soja', 'Räuchertofu Miso Sojamilch'], ['erdnuesse', 'Erdnussbutter Erdnüsse']])('%s', (a, ws) => { for (const w of ws.split(' ')) expect(forbiddenMentions(`Probier doch ${w} dazu.`, al(a)), w).toContain(w) })
  it('Ernährungsweise und eigene Ausschlüsse', () => {
    expect(forbiddenMentions('Iss Käse, Lachs und Eier', prefs({ styles: ['vegan'] }))).toEqual(expect.arrayContaining(['Käse', 'Lachs', 'Eier']))
    for (const w of ['Pilze', 'Koriander', 'Schweinefleisch']) expect(forbiddenMentions(`Nimm ${w} dazu`, prefs({ customExclusions: [w] })), w).toEqual([w])
  })
  it('keine typischen Fehlalarme', () => {
    for (const t of ['Ein echter Genuss', 'Verzichte auf Nüsse', 'keine Haselnüsse oder Mandeln', 'ohne die Nüsse', 'Kokosnuss']) expect(forbiddenMentions(t, al('nuesse')), t).toEqual([])
    for (const t of ['laktosefreie Milch', 'Hafermilch', 'veganer Käse']) expect(forbiddenMentions(t, al('laktose')), t).toEqual([])
    for (const t of ['Glutenfreies Brot', 'Reisnudeln', 'Buchweizen']) expect(forbiddenMentions(t, al('gluten')), t).toEqual([])
    expect(forbiddenMentions('laktosefreie Milch', al('milch'))).toEqual(['Milch'])
  })
  it('Ausschlüsse stehen in den Fakten vorn und werden nie abgeschnitten', () => {
    const s = { ...al('erdnuesse'), recipes: s0.recipes.map(r => ({ ...r, name: `Milch 1,5 % Fett ${'Langer Rezeptname '.repeat(5)}` })) }
    const f = modelFacts(s, cx(s), T); expect(f).toMatch(/^NIE vorschlagen: Erdnüsse/); expect(f).not.toMatch(/\d/)
  })
})
describe('M3/M4 lokales Modell', () => {
  const mem = new Map<string, string>()
  beforeEach(() => { vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v) }, removeItem: (k: string) => { mem.delete(k) } }); resetHostForTests() })
  afterEach(() => { __setPluginForTests(null); resetHostForTests(); vi.unstubAllGlobals() })
  const run = (t: string, j: string) => { __setPluginForTests({ load: async () => ({}), unload: async () => ({}), cancelGenerate: async () => undefined, generate: async () => ({ text: j, ms: 1 }) } as unknown as LocalLlmPlugin); return interpretLocal(t, s0, T) as unknown as Promise<R> }
  const J = '{"type":"set_slot_foods","slot":"fruehstueck","items":[{"food_name":"Ei","count":2}],"scope":"plan"}'
  it.each(['Sind zwei Eier zum Frühstück gesund?', 'Lass die zwei Eier beim Frühstück weg'])('kein Vorschlag: %s', async t => { expect((await run(t, J)).kind).toBe('none') })
  it('ohne Zeitraum wählt der Nutzer', async () => { const r = await run('Pack mir zwei Eier aufs Frühstück', J); expect(r.kind).toBe('clarify'); expect(r.options).toHaveLength(2) })
  it('Verneinung', async () => {
    expect((await run('Ich will keine 2000 kcal', '{"type":"update_calorie_target","kcal":2000}')).kind).toBe('none')
    expect((await run('Ich will nicht mehr als 2000 kcal', '{"type":"update_calorie_target","kcal":2000}')).kind).not.toBe('none')
    expect((await run('Bitte nicht das Frühstück entfernen', '{"type":"remove_meal","slot":"fruehstueck"}')).kind).toBe('none')
  })
  it('Stopp beim Warten auf „busy“ startet keine verwaiste Erzeugung', async () => {
    let n = 0; __setPluginForTests({ cancelGenerate: async () => undefined, generate: async () => { n++; throw Object.assign(new Error('b'), { code: 'busy' }) } } as unknown as LocalLlmPlugin)
    const c = new AbortController(), p = new NativeLlmEngine().chat([{ role: 'user', content: 'x' }], { maxTokens: 5, signal: c.signal }).catch(() => undefined)
    setTimeout(() => c.abort(), 100); await p; await new Promise(r => setTimeout(r, 400)); expect(n).toBe(1)
  })
})
