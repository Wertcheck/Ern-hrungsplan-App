import { describe, expect, it } from 'vitest'
import { CASE_TODAY as T, baseState } from './local/cases'
import { buildContext } from '../domain/planner'
import { planInfo } from './local'
import { forbiddenMentions, modelFacts } from './persona'
import { guardChatText } from './localModel/provider'
import type { AppState } from '../domain/types'

const s0 = baseState(), day = s0.plan!.days.find(d => d.date === T)!
const chat = (s: AppState, ...q: string[]): AppState => ({ ...s, ai: { ...s.ai, chat: q.map((content, i) => ({ id: String(i), role: 'user' as const, content, ts: '' })) } })
const info = (s: AppState, t: string) => planInfo(t, s, buildContext(s.foods, s.recipes, s.prefs), T)

describe('Gerätebefund 0.13.4: „Was gibt es noch“', () => {
  it('nach „Was gibt es zum Frühstück“ kommen die übrigen Mahlzeiten von heute', () => {
    const r = info(chat(s0, 'Was gibt es zum Frühstück', 'Was gibt es noch'), 'Was gibt es noch')!
    expect(r).toMatch(/^Heute steht außerdem/); expect(r).not.toMatch(/• Frühstück/); expect(r.match(/•/g)).toHaveLength(day.meals.filter(m => m.slot !== 'fruehstueck').length)
  })
  it('der Tag der vorigen Frage bleibt; „Und morgen?“ behält die Mahlzeit', () => {
    expect(info(chat(s0, 'Was gibt es morgen zum Frühstück'), 'Was gibt es noch?')).toMatch(/^Morgen steht außerdem/)
    const r = info(chat(s0, 'Was gibt es zum Frühstück'), 'Und morgen?')!; expect(r).toMatch(/^Morgen steht/); expect(r.match(/•/g)).toHaveLength(1); expect(r).toMatch(/• Frühstück/)
    expect(info(chat(s0, 'Was gibt es zum Frühstück'), 'Und zum Abendessen?')).toMatch(/• Abendessen/)
  })
  it('Gerätesatz „Wie sieht mein Mittagessen heute aus“: nur das Mittagessen, ohne Sprachmodell', () => {
    for (const t of ['Wie sieht mein Mittagessen heute aus', 'Zeig mir bitte mein Mittagessen', 'Wie sieht mein Plan heute aus?']) expect(info(s0, t), t).toMatch(/• Mittagessen/)
    expect(info(s0, 'Wie sieht mein Mittagessen heute aus')!.match(/•/g)).toHaveLength(1)
    expect(info(s0, 'Wie sieht ein gesundes Mittagessen aus')).toBeNull()
  })
  it('ohne Bezug keine falsche Deutung; Befehle bleiben Befehle', () => {
    expect(info(chat(s0, 'Danke'), 'Und morgen?')).toBeNull()
    for (const t of ['Tausche das Frühstück heute', 'Trage zum Frühstück zwei Eier ein', 'Was ist ein gutes Frühstück nach dem Sport', 'Hallo']) expect(info(s0, t), t).toBeNull()
  })
  it('kein doppeltes „Frühstück: Frühstück:“', () => {
    const id = day.meals.find(m => m.slot === 'fruehstueck')!.recipeId
    const s = { ...s0, recipes: s0.recipes.map(r => r.id === id ? { ...r, name: 'Frühstück: 2× Hühnerei 110 g' } : r) }
    expect(info(s, 'Was gibt es zum Frühstück')).toMatch(/• Frühstück: 2× Hühnerei 110 g \(/)
    expect(modelFacts(s, buildContext(s.foods, s.recipes, s.prefs), T)).toMatch(/Frühstück = Hühnerei/)
  })
})
describe('Gemma-Antwort: nur Zahlen entfernen, Text behalten', () => {
  it('Satz mit Nährwerten fällt weg, der Rest bleibt', () => {
    expect(guardChatText('Quark mit Beeren und Haferflocken passt gut nach dem Sport. Das liefert etwa 30 g Eiweiß. Magst du es lieber süß?')).toEqual({ ok: true, text: 'Quark mit Beeren und Haferflocken passt gut nach dem Sport. Magst du es lieber süß?' })
  })
  it('Mengen in Klammern und am Listenanfang', () => {
    const r = guardChatText('Hier sind passende Ideen für dich:\n* Haferflocken (50 g) mit Beeren\n* 200 g Magerquark mit Nüssen\n* Rührei, ca. 300 kcal').text
    expect(r).toBe('Hier sind passende Ideen für dich:\n* Haferflocken mit Beeren\n* Magerquark mit Nüssen')
  })
  it('nie bleibt eine Nährwertzahl stehen', () => { for (const t of ['Das hat ca. 450 kcal. Eiweiß: 30 g. Fett ca. 20 g.', 'Kalorien:\n450 kcal\nEiweiß:\n30 g']) expect(guardChatText(t).text).not.toMatch(/\d/) })
})
describe('Profil im Gespräch', () => {
  it('Fakten ohne Nährwertzahlen, Ausschlüsse genannt und in Antworten erkannt', () => {
    const s: AppState = { ...s0, prefs: { ...s0.prefs, restrictions: [{ allergen: 'laktose', severity: 'intolerance' }], customExclusions: ['Pilze'] } }
    const f = modelFacts(s, buildContext(s.foods, s.recipes, s.prefs), T)
    expect(f).toMatch(/NIE vorschlagen: .*Pilze/); expect(f.length).toBeLessThanOrEqual(600)
    expect(forbiddenMentions('Trink ein Glas Milch dazu.', s)).toContain('Milch'); expect(forbiddenMentions('Das geht gut ohne Milch.', s)).toEqual([])
    expect(forbiddenMentions('Hafermilch mit Beeren', s)).toEqual([])
    const n: AppState = { ...s0, prefs: { ...s0.prefs, restrictions: [{ allergen: 'nuesse', severity: 'allergy' }] } }
    expect(forbiddenMentions('Müsli mit Haselnüssen', n)).toContain('Haselnüssen')
  })
})
