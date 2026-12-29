import { describe, expect, it } from 'vitest'
import { CASE_TODAY as T, baseState } from './local/cases'
import { followUp, parseCommands, type NluResult } from './nlu'
import { commit } from './engine'
import { verifyApplied } from './verify'

const s = baseState(), p = (t: string) => parseCommands(t, { state: s, today: T })
const items = (r: NluResult) => (r.kind === 'clarify' ? (r.options[0]?.commands[0] as { items?: unknown[]; dates?: string[]; slot?: string }) : undefined)

describe('Mahlzeit als Aussage (S23-Befund 29.12.)', () => {
  it('Originalsatz der Spracheingabe: Mengen, Zahlwörter und Verhörer', () => {
    const r = p('Als Snack nehme ich hundert Gramm Maiscorn Flex und fünfzig Gramm Wildheiden Mit Circa hundert fünfzig Milliliter Mandelmilch'), c = items(r)!
    expect(c).toMatchObject({ slot: 'snack', dates: [T], items: [{ food_name: 'Cornflakes (ungesüßt)', grams: 100 }, { food_name: 'Blaubeeren', grams: 50 }, { food_name: 'Mandeldrink (ungesüßt)', grams: 155 }] })
    if (r.kind === 'clarify') { expect(r.notes.join(' ')).toMatch(/Verstanden als: .*maiscorn flex.*Cornflakes.*wildheiden.*Blaubeeren/); expect(r.question).toMatch(/den Snack/) }
    const done = commit([c], s, 'user', T); expect(done.ok, JSON.stringify(done).slice(0, 200)).toBe(true)
    if (done.ok) expect(verifyApplied([c], done.state)).toBeNull()
  })
  it('ohne Mengen: gezielte Rückfrage, die Antwort in Reihenfolge genügt', () => {
    const r = p('Mein heutiger Snack sind Mais Cornflakes mit Wildheidelbeeren und Mandelmilch')
    expect(r.kind).toBe('clarify'); if (r.kind !== 'clarify') return
    expect(r.question).toMatch(/Cornflakes, Blaubeeren, Mandeldrink/); expect(r.options).toEqual([]); expect(r.pending).toMatchObject({ intent: 'slot_amounts', slot: 'snack', date: T })
    for (const a of ['100 g, 50 g und 150 ml', 'hundert Gramm, fünfzig Gramm und hundert fünfzig Milliliter', '100 g Cornflakes, 50 g Blaubeeren und 150 ml Mandelmilch'])
      expect(items(followUp(r.pending!, a, { state: s, today: T })), a).toMatchObject({ items: [{ grams: 100 }, { grams: 50 }, { grams: 155 }] })
    expect(followUp(r.pending!, '100 g', { state: s, today: T })).toMatchObject({ kind: 'clarify', pending: r.pending })
    expect(followUp(r.pending!, 'Ist Keto gesund', { state: s, today: T }).kind).toBe('none')
  })
  const ok: [string, string, object[]][] = [
    ['Als Snack esse ich heute 100 g Haferflocken und 50 g Blaubeeren mit 150 ml Mandeldrink', 'snack', [{ grams: 100 }, { grams: 50 }, { grams: 155 }]],
    ['Zum Snack heute 100 g Haferflocken und 50 g Blaubeeren', 'snack', [{ grams: 100 }, { grams: 50 }]],
    ['Ich hatte heute zum Snack 100 g Haferflocken', 'snack', [{ grams: 100 }]],
    ['Heute zum Frühstück 2 Eier und 100 g Lachs', 'fruehstueck', [{ count: 2 }, { grams: 100 }]],
    ['Zum Abendessen gibt es 200 g Kartoffeln und 150 g Lachs', 'abend', [{ grams: 200 }, { grams: 150 }]],
    ['Ich esse 2 Eier zum Frühstück', 'fruehstueck', [{ count: 2 }]],
  ]
  for (const [t, slot, it2] of ok) it(`„${t}“`, () => { const c = items(p(t)); expect(c, JSON.stringify(p(t)).slice(0, 300)).toMatchObject({ slot, dates: [T], items: it2 }) })
  it('keine Mahlzeit erfinden: Meinungen, Fragen, Verneinung, Serien bleiben unberührt', () => {
    for (const t of ['Mein Snack ist langweilig', 'Als Snack nehme ich was Süßes', 'Als Snack nehme ich keine Cornflakes', 'Ist mein Snack mit Cornflakes gesund?', 'Zum Frühstück esse ich gerne Eier', 'Mein Frühstück ist immer Haferflocken'])
      expect(items(p(t))?.dates ?? [], t).not.toEqual([T])
  })
  it('unbekanntes Lebensmittel: Rückfrage statt Raten', () => { const r = p('Als Snack nehme ich 50 g Gummibärchen und 100 g Blaubeeren'); expect(r).toMatchObject({ kind: 'clarify', options: [] }) })
  it('„hundert fünfzig“ getrennt = 150, „hundert“ allein bleibt 100', () => {
    expect(items(p('Als Snack nehme ich hundert Gramm Haferflocken'))).toMatchObject({ items: [{ grams: 100 }] })
  })
})
