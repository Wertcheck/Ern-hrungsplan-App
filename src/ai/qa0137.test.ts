import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CASE_TODAY as T, baseState } from './local/cases'
import { buildContext } from '../domain/planner'
import { HELP_TEXT, fallbackText, localAnswer, planInfo } from './local'
import { followUp, hasPlanWish, normAmounts, parseCommands } from './nlu'
import { forbiddenMentions, smallTalk, talkKind } from './persona'
import { guardChatText, interpretLocal, isPureQuestion, trimCut } from './localModel/provider'
import { __setPluginForTests, type LocalLlmPlugin } from './localModel/bridge'
import { NativeLlmEngine, releaseHost, resetHostForTests } from './localModel/nativeEngine'
import { commit, evaluate } from './engine'
import { foodFor } from './local/llmAction'
import { verifyApplied } from './verify'
import type { AppState, Preferences } from '../domain/types'

const s0 = baseState(), cx = buildContext(s0.foods, s0.recipes, s0.prefs)
const info = (t: string) => planInfo(t, s0, cx, T)
const plus = (n: number) => { const d = new Date(T + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const de = (iso: string) => `${iso.slice(8)}.${iso.slice(5, 7)}.`
const WD = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'], wd = (iso: string) => WD[new Date(iso + 'T00:00:00Z').getUTCDay()]
type R = { kind: string; question?: string; options?: { commands: { dates?: string[]; slot?: string }[] }[]; commands?: { type: string }[] }
const cmd = (t: string) => parseCommands(t, { state: s0, today: T } as never) as unknown as R
const prefs = (p: Partial<Preferences>): AppState => ({ ...s0, prefs: { ...s0.prefs, styles: [], restrictions: [], customExclusions: [], ...p } })
const al = (a: string) => prefs({ restrictions: [{ allergen: a as never, severity: 'intolerance' as never }] })

const SUGGESTIONS = [...readFileSync('src/ai/ChatPanel.tsx', 'utf8').matchAll(/icon: '\w+', text: '([^']+)'/g)].map(m => m[1])

describe('H1 Antworten werden nicht zerstört', () => {
  const list = `Gerne! Hier sind ein paar gute Ideen.\n${['Quark mit Beeren und Nüssen', 'Haferflocken mit Banane und Zimt', 'Vollkornbrot mit Avocado und Tomate'].map(x => `* ${x}`).join('\n')}`
  it('vollständige Listen bleiben, auch lange', () => { expect(trimCut(list)).toBe(list); const long = `${list}\n${'* Gemüsepfanne mit Tofu und Reis dazu\n'.repeat(8)}`.trim(); expect(trimCut(long)).toContain(long) })
  it('abgebrochener Text endet am echten Satzende', () => {
    const p = 'Quark mit Beeren schmeckt gut und ist schnell gemacht. '.repeat(8)
    expect(trimCut(`${p}Gut geeignet sind z. B. Linsen und Kichererb`)).toBe(p.trim()); expect(trimCut(`${p}Schau dir den 20.11. genauer an und tau`)).toBe(p.trim())
    expect(trimCut(`${'1. Reis mit Gemüse dazu\n'.repeat(17)}4.`)).not.toMatch(/\n4\.$/)
  })
})
describe('H2/M5 Vorschläge des Modells', () => {
  const mem = new Map<string, string>()
  const use = (reply: string) => __setPluginForTests({ status: async () => ({}), load: async () => ({}), unload: async () => ({}), generate: async () => ({ text: reply, ms: 1 }), cancelGenerate: async () => undefined, addListener: async () => ({ remove: async () => undefined }) } as unknown as LocalLlmPlugin)
  beforeEach(() => { vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v) }, removeItem: (k: string) => { mem.delete(k) } }); resetHostForTests() })
  afterEach(() => { __setPluginForTests(null); resetHostForTests(); vi.unstubAllGlobals() })
  const eggs = { type: 'set_slot_foods', slot: 'fruehstueck', items: [{ food_name: 'Ei', count: 2 }], scope: 'plan' }
  it('mehrere Wünsche führen nie zu einer Serie über den ganzen Plan', async () => {
    use(JSON.stringify({ type: 'multi', actions: [eggs, { type: 'update_shopping_list', op: 'add', name: 'Eier' }] }))
    for (const q of ['Pack mir heute und morgen zwei Eier aufs Frühstück', 'Pack mir zwei Eier aufs Frühstück und schreib Eier auf die Liste']) expect((await interpretLocal(q, s0, T)).kind, q).toBe('clarify')
  })
  it('Gemma-Vorschlag „Plan erstellen“ übergeht keinen Zusatzwunsch', async () => { use(JSON.stringify({ type: 'create_plan', days: 7 })); for (const q of ['Plane 7 Tage ab Montag vegan', 'Plane 7 Tage ab heute ohne Nüsse', 'Mach 7 Tage Plan, ich habe eine Nussallergie', 'Plane 7 Tage, ich habe Zöliakie', 'Plane 7 Tage, meide Nüsse', 'Plane 7 Tage, lass Milch weg', 'Plane 7 Tage halal', 'Plane 7 Tage für Diabetiker']) expect(await interpretLocal(q, s0, T), q).toMatchObject({ kind: 'clarify', options: [] }); for (const q of ['Könntest du 7 Tage planen', 'Erstelle mir einen Plan mit 7 Tagen', 'Ich möchte ab Montag einen neuen Plan für 7 Tage']) expect((await interpretLocal(q, s0, T)).kind, q).toBe('commands') })
  it('„keine Milch mehr“ sperrt den Einkaufswunsch nicht', async () => { use(JSON.stringify({ type: 'update_shopping_list', op: 'add', name: 'Milch' })); for (const [q, no] of [['Wir haben keine Milch mehr, pack die auf den Einkaufszettel', false], ['Schreib keine Milch auf die Liste', true]] as const) expect((await interpretLocal(q, s0, T)).kind === 'none', q).toBe(no) })
  it('„nicht weglassen“ entfernt nichts', async () => { use(JSON.stringify({ type: 'remove_meal', day: 'today', slot: 'fruehstueck' })); expect((await interpretLocal('Bitte das Frühstück nicht weglassen', s0, T)).kind).toBe('none') })
  it('Umschalten während einer Antwort wartet statt „busy“ zu melden', async () => {
    let n = 0; __setPluginForTests({ unload: async () => { if (n++ < 2) throw Object.assign(new Error('busy'), { code: 'busy' }); return {} } } as unknown as LocalLlmPlugin)
    await releaseHost(); expect(n).toBe(3)
  })
  it('Stopp beim Nachladen startet keine Erzeugung', async () => {
    const ac = new AbortController(); let gen = 0
    __setPluginForTests({ generate: async () => { gen++; throw Object.assign(new Error('x'), { code: 'not_loaded' }) }, load: async () => { ac.abort(); return {} }, cancelGenerate: async () => undefined } as unknown as LocalLlmPlugin)
    await expect(new NativeLlmEngine().chat([{ role: 'user', content: 'Hi' }], { maxTokens: 5, signal: ac.signal })).rejects.toBeTruthy(); expect(gen).toBe(1)
  })
})
describe('H3/M9 Allergiehinweise', () => {
  it.each([['gluten', 'Haferflocken Sojasauce Wrap Tortilla Bier Croissant Kekse Gnocchi'], ['eier', 'Hühnerei Mayo Carbonara Rührei Eier'], ['fruktose', 'Apfel Honig'], ['fisch', 'Anchovis Pangasius'], ['schalentiere', 'Austern Krebs Garnelen'], ['nuesse', 'Pesto Studentenfutter Walnüsse'], ['laktose', 'Pudding Tzatziki Butter']])('erkannt: %s', (a, ws) => { for (const w of ws.split(' ')) expect(forbiddenMentions(`Probier doch ${w} dazu.`, al(a)), w).toContain(w) })
  it.each([['eier', 'Feierabend feiern Schleier'], ['schalentiere', 'Krebsrisiko Brustkrebs'], ['laktose', 'Butternusskürbis Erdnusscreme Kakaobutter Pflanzenmilch'], ['gluten', 'Maisnudeln Linsennudeln']])('kein Fehlalarm: %s', (a, ws) => { for (const w of ws.split(' ')) expect(forbiddenMentions(`Das ist ${w} heute.`, al(a)), w).toEqual([]) })
  it('Ernährungsweise', () => {
    for (const w of ['Hühnchen', 'Ente', 'Gulasch', 'Schnitzel', 'Gelatine', 'Pute', 'Rinderhack']) expect(forbiddenMentions(`Nimm ${w} dazu`, prefs({ styles: ['vegan'] })), w).toEqual([w])
    expect(forbiddenMentions('Computer, Rinde, gehackte Petersilie, Fruchtfleisch, Honigmelone', prefs({ styles: ['vegan'] }))).toEqual([])
  })
  it('eigene Ausschlüsse', () => {
    const ex = (w: string) => prefs({ customExclusions: [w] })
    expect(forbiddenMentions('Eier und Rührei', ex('Ei'))).toEqual(['Eier', 'Rührei']); expect(forbiddenMentions('Milchreis und Rotkohl', ex('Reis'))).toEqual(['Milchreis'])
    expect(forbiddenMentions('Preise, Kreislauf, Reisen', ex('Reis'))).toEqual([]); expect(forbiddenMentions('Kohlenhydrate', ex('Kohl'))).toEqual([]); expect(forbiddenMentions('Rotkohl', ex('Kohl'))).toEqual(['Rotkohl']); expect(forbiddenMentions('Knoblauch', ex('Lauch'))).toEqual([]); expect(forbiddenMentions('Knoblauch', ex('Knoblauch'))).toEqual(['Knoblauch'])
  })
  it('Abraten ist keine Empfehlung', () => { for (const t of ['Nüsse solltest du meiden', 'Du kannst auf Nüsse verzichten', 'Das ist nussfrei']) expect(forbiddenMentions(t, al('nuesse')), t).toEqual([]) })
})
describe('M1/M2 Plan-Fragen', () => {
  it('mehrere Tage werden alle beantwortet, mit der richtigen Mahlzeit', () => {
    const a = info('Was esse ich heute und morgen')!; expect(a).toMatch(/^Heute/); expect(a).toMatch(/\nMorgen steht/)
    const b = info('Was esse ich heute zum Frühstück und morgen zum Abendessen')!; const [h, m] = b.split('\n\n'); expect(h).toMatch(/^Heute[^]*Frühstück/); expect(h).not.toMatch(/• Abendessen/); expect(m).toMatch(/^Morgen[^]*Abendessen/); expect(m).not.toMatch(/• Frühstück/)
    expect(info(`Was gibt es am ${wd(plus(2))} und ${wd(plus(3))}`)).toMatch(new RegExp(`Am ${de(plus(2)).replace(/\./g, '\\.')}[^]*Am ${de(plus(3)).replace(/\./g, '\\.')}`))
  })
  it('Tag ohne Monat, Monat ohne Tag', () => { expect(info(`Was gibt es am ${Number(plus(3).slice(8))}. zum Mittagessen`)).toMatch(new RegExp(`^Am ${plus(3).slice(8)}`)); expect(info('Wie sieht mein Plan im Dezember aus')).toMatch(/Nenne mir bitte einen Tag/) })
  it.each(['Zeig mir meinen Plan', 'Zeig mir meinen Essensplan für heute', 'Was gibt es heute alles', 'Wie sehen meine Mahlzeiten heute aus', 'Zeig mir den Speiseplan'])('erkannt: %s', t => { expect(info(t)).toMatch(/^Heute/) })
  it('morgen früh ist das Frühstück von morgen', () => { for (const t of ['Was gibt es morgen früh', 'Was gibt es morgen früh zum Frühstück']) { const r = info(t)!; expect(r).toMatch(/^Morgen/); expect(r).toMatch(/• Frühstück/); expect(r).not.toMatch(/• Mittag/) } })
  it.each(['Zeig mir Gerichte für das Abendessen', 'Welche Snacks gibt es'])('Ideenwunsch: %s', t => { expect(info(t)).toBeNull() })
})
describe('M3 Einzeltage', () => {
  const one = (t: string, date: string, slot = 'fruehstueck') => { const r = cmd(t); expect(r.kind, `${t}: ${r.question}`).toBe('clarify'); expect(r.options, `${t}: ${r.question}`).toHaveLength(1); expect(r.options![0].commands[0]).toMatchObject({ dates: [date], slot }) }
  it('gleicher Tag doppelt benannt', () => {
    one(`Trage am ${wd(plus(3))}, den ${de(plus(3))} zum Frühstück zwei Eier ein`, plus(3)); one(`Trage heute, ${wd(T)}, zum Frühstück zwei Eier ein`, T); one(`Trage morgen, also ${wd(plus(1))}, zum Frühstück zwei Eier ein`, plus(1))
    one(`Trage ${wd(plus(3))} Morgen zum Frühstück zwei Eier ein`, plus(3))
  })
  it('Tageszeit neben der Mahlzeit', () => { one('Trage heute Nachmittag als Snack zwei Eier ein', T, 'snack'); one('Trage morgen Abend als Snack zwei Eier ein', plus(1), 'snack'); one('Trage heute Abend als Snack zwei Eier ein', T, 'snack'); one('Trage morgen Mittag 200 g Lachs zum Abendessen ein', plus(1), 'abend'); one('Trage heute Abend zwei Eier ein', T, 'abend') })
  it('Mengen sind kein Datum', () => { const q = cmd('Trage heute zum Frühstück 0.5 kg Quark ein').question ?? ''; expect(q).not.toMatch(/mehrere bestimmte Tage/) })
  it('echte Mehrfachangaben fragen weiter nach', () => { for (const t of ['Trage heute und morgen zum Frühstück zwei Eier ein', 'Trage heute bis Freitag zum Frühstück zwei Eier ein', 'Trage morgen Mittag und Abend zwei Eier ein']) expect(cmd(t).question, t).toMatch(/mehrere/) })
})
describe('M4/M8/N1', () => {
  it('Aufträge gelten nicht als reine Frage', () => {
    for (const t of ['Kann ich das Mittagessen heute verdoppeln?', 'Kann ich das Frühstück morgen weglassen?', 'Kann ich Milch auf die Einkaufsliste schreiben?', 'Was hältst du von Lachs? Schreib ihn auf die Einkaufsliste', 'Hat das Abendessen Milch? Dann nimm es raus', 'Macht mir bitte einen Plan', 'Was ich nicht mag, sind Pilze']) expect(isPureQuestion(t), t).toBe(false)
    expect(isPureQuestion('Welche anderen Eiweißquellen gibt es?')).toBe(true)
  })
  it('Zahlen-Schutz: brauchbarer Teil bleibt, Warnungen nicht umgedreht', () => {
    expect(guardChatText('Haferflocken mit Beeren sind ein super Start in den Tag. Das sind nur 300 kcal.').text).toBe('Haferflocken mit Beeren sind ein super Start in den Tag.')
    for (const t of ['Über 100 g Leber ist schädlich. Leber ist ein sehr gutes Lebensmittel für dich.', 'Ab 50 g täglich wird Paranuss ungesund. Sie schmeckt aber wirklich sehr gut.']) expect(guardChatText(t).ok, t).toBe(false)
  })
  it('Nachprüfung bemerkt eine falsche Menge', () => { 
    const c = (count: number) => [{ type: 'set_slot_foods', slot: 'fruehstueck', dates: [T], items: [{ food_name: 'Hühnerei', count }] }]
    const r = commit(c(2) as never, s0, 'user', T); expect(r.ok).toBe(true); const after = (r as { state: AppState }).state
    expect(verifyApplied(c(2), after)).toBeNull(); expect(verifyApplied(c(3), after)).toMatch(/fehlt/)
  })
})

describe('Gegenprüfung 0.13.8: Rückschritte', () => {
  const chat = (q: string): AppState => ({ ...s0, ai: { ...s0.ai, chat: [{ id: '1', role: 'user' as const, content: q, ts: '' }] } })
  const next = (q: string, f: string) => planInfo(f, chat(q), cx, T)!
  const meal = (d: string, slot: string) => s0.plan!.days.find(x => x.date === d)!.meals.find(m => m.slot === slot)!.id
  it('R1 Nebensatz ändert nicht die Mahlzeit', () => {
    const ids = (t: string) => JSON.stringify(cmd(t))
    const a = ids('Halbiere das Mittagessen heute weil ich zum Abendessen eingeladen bin'); expect(a).toContain(meal(T, 'mittag')); expect(a).not.toContain(meal(T, 'abend'))
    const b = ids('Lösche das Frühstück heute weil ich zum Mittagessen eingeladen bin'); expect(b).toContain(meal(T, 'fruehstueck')); expect(b).not.toContain(meal(T, 'mittag'))
  })
  it('R2 zwei Tage bleiben zwei Tage', () => { for (const t of [`Trage heute und ${wd(T)} zum Frühstück zwei Eier ein`, `Trage heute und nächsten ${wd(T)} zum Frühstück zwei Eier ein`, `Trage am ${wd(plus(3))} und am ${de(plus(10))} zum Frühstück zwei Eier ein`, 'Trage heute Mittag 200 g Lachs und heute Abend 100 g Reis ein']) expect(cmd(t).question, t).toMatch(/mehrere/) })
  it.each(['Erlaubt sind nur 50 g Nüsse am Tag. Nüsse sind lecker und gesund für dich.', 'Bei einer Nierenerkrankung reichen 50 g Eiweiß. Fleisch und Quark sind sonst sehr gute Quellen.', 'Bei Typ-2-Diabetes iss 30 g Zucker. Kuchen ist sonst eine sehr leckere Sache.', 'Bei Reizdarm iss 50 g Zwiebeln. Zwiebeln sind sonst sehr gesund für dich.'])('R3 verworfen: %s', t => { expect(guardChatText(t).ok).toBe(false) })
  it('R3 harmlose Sätze bleiben', () => { expect(guardChatText('Quark hilft dir bei Muskelaufbau, etwa 30 g Eiweiß. Er schmeckt gut mit frischen Beeren.').text).toBe('Er schmeckt gut mit frischen Beeren.') })
  it('R5 drei Tage und Rückfragen', () => {
    const r = info('Was gibt es heute, morgen und übermorgen')!; expect(r.split('\n\n')).toHaveLength(3); expect(r).toMatch(/\nMorgen steht/)
    const n = next('Was esse ich heute und morgen', 'Und zum Abendessen?'); expect(n).toMatch(/^Heute[^]*\nMorgen/); expect(n).not.toMatch(/• Mittag/)
    expect(next(`Was gibt es am ${Number(plus(3).slice(8))}.`, 'Und zum Mittagessen?')).toMatch(new RegExp(`^Am ${plus(3).slice(8)}`))
    const m = info('Was gibt es heute Mittag und morgen')!.split('\n\n'); expect(m[0].match(/•/g)).toHaveLength(1); expect(m[1].match(/•/g)!.length).toBeGreaterThan(1)
    for (const q of ['Was esse ich heute und morgen zum Frühstück', 'Was gibt es zum Frühstück heute und morgen']) expect(info(q)!.match(/•/g), q).toHaveLength(2)
    expect(info(`Was gibt es am ${wd(plus(3))}, den ${de(plus(3))}`)!.split('\n\n')).toHaveLength(1)
    expect(info('Was sind Mahlzeiten')).toBeNull()
  })
  it('R8 Wortlisten', () => {
    expect(forbiddenMentions('Preiselbeersauce', prefs({ customExclusions: ['Preiselbeeren'] }))).toEqual(['Preiselbeersauce'])
    for (const [a, w] of [['eier', 'Ostereier'], ['eier', 'Landeier'], ['milch', 'Butternudeln'], ['gluten', 'Malzbier'], ['gluten', 'Haferbrei'], ['fruktose', 'Äpfel']]) expect(forbiddenMentions(`Nimm ${w} dazu`, al(a)), w).toContain(w)
    for (const w of ['Kalbsbraten', 'Truthahn', 'Bolognese']) expect(forbiddenMentions(`Nimm ${w} dazu`, prefs({ styles: ['vegetarisch'] })), w).toEqual([w])
  })
  it('Mahlzeit im Nebensatz: die zuerst genannte zählt', () => { const x = JSON.stringify(cmd('Halbiere das Abendessen heute weil ich zum Frühstück viel hatte')); expect(x).toContain(meal(T, 'abend')); expect(x).not.toContain(meal(T, 'fruehstueck')) })
  it.each(['Bei Gallensteinen sind 20 g Fett in Ordnung.', 'Bei hohem Cholesterin sind 20 g Butter in Ordnung.', 'Bei Kindern reicht 1 Tasse.', 'Empfohlen sind nur 30 g am Tag.', 'Für dich sind nur 50 g sinnvoll.', '30 g am Tag sind genug.', 'Am besten bleibst du unter 30 g.'])('Grenze ohne Krankheitsliste: %s', t => { expect(guardChatText(`${t} Das Lebensmittel schmeckt gut und ist gesund für dich.`).ok).toBe(false) })
  it('Wochentag mit Datum ist ein Tag, auch in mehr als einer Woche', () => {
    const d = plus(10), D = new RegExp(`^Am ${d.slice(8)}\\.${d.slice(5, 7)}`)
    for (const q of [`Was gibt es am ${wd(d)}, den ${de(d)}`, `Was gibt es am ${wd(d)} dem ${Number(d.slice(8))}. zum Mittagessen`]) { const x = info(q)!; expect(x, q).toMatch(D); expect(x.split('\n\n'), q).toHaveLength(1) }
    expect(next(`Was gibt es am ${wd(d)}, den ${de(d)}`, 'Und zum Mittagessen?')).toMatch(D)
    expect(info(`Was gibt es heute, ${wd(T)}`)!.split('\n\n')).toHaveLength(1)
  })
  it('kurze Ausschlüsse in Zusammensetzungen; doppelte Verneinung', () => {
    expect(forbiddenMentions('Rotweinsauce', prefs({ customExclusions: ['Wein'] }))).toEqual(['Rotweinsauce'])
    expect(forbiddenMentions('Auf Nüsse verzichtest du besser nicht', al('nuesse'))).toEqual(['Nüsse'])
  })
  it('Abnahme 0.13.8: vorangestellter Nebensatz, „sondern“, Tageszeit bei „gegessen“', () => {
    const hit = (t: string, slot: string, not: string) => { const x = JSON.stringify(cmd(t)); expect(x, t).toContain(meal(T, slot)); expect(x, t).not.toContain(meal(T, not)) }
    hit('Zum Frühstück hatte ich viel, halbiere das Abendessen heute', 'abend', 'fruehstueck'); hit('Ich bin zum Mittagessen eingeladen lösche das Abendessen heute', 'abend', 'mittag')
    expect(JSON.stringify(cmd('Lösche nicht das Frühstück, sondern das Mittagessen heute'))).not.toContain(meal(T, 'fruehstueck'))
    expect(cmd('Ich habe heute Mittag das Frühstück gegessen')).toMatchObject({ commands: [{ type: 'set_eaten', slot: 'fruehstueck' }] }); expect(cmd('Ich habe heute Mittag gegessen')).toMatchObject({ commands: [{ slot: 'mittag' }] })
  })
  it('Hilfe-Varianten und Umlaut-Mehrzahl', () => {
    for (const t of ['Kannst du mir helfen?', 'Hallo, was kannst du für mich tun?']) expect(talkKind(t), t).toBe('can')
    expect(forbiddenMentions('Nüsse sind ein Genuss', prefs({ customExclusions: ['Nuss'] }))).toEqual(['Nüsse'])
  })
  it('Prüfung 0.13.9: gegessen + weiterer Befehl, „sondern“, offene Kalorien-Rückfrage', () => {
    for (const [t, slot] of [['Ich habe das Frühstück gegessen und halbiere das Mittagessen', 'fruehstueck'], ['Ich habe gefrühstückt, halbiere das Mittagessen', 'fruehstueck'], ['Ich habe schon das Mittagessen gegessen bitte halbiere das Abendessen', 'mittag']]) expect(cmd(t).commands!.filter(c => c.type === 'set_eaten'), t).toEqual([expect.objectContaining({ slot, eaten: true })])
    expect(cmd('Ich habe das Frühstück gegessen und halbiere das Mittagessen').commands!.map(c => c.type)).toEqual(['set_eaten', 'set_portion'])
    expect(cmd('Ich habe nicht das Frühstück, sondern das Mittagessen gegessen').commands).toEqual([expect.objectContaining({ slot: 'fruehstueck', eaten: false }), expect.objectContaining({ slot: 'mittag', eaten: true })])
    const p = { intent: 'calorie_value', scope: 'permanent' } as never, i = { state: s0, today: T } as never
    expect(followUp(p, 'Setze Milch auf die Einkaufsliste', i)).toMatchObject({ commands: [{ type: 'update_shopping_list' }] }); expect(followUp(p, 'Rückgängig', i).kind).toBe('undo'); expect(followUp(p, '2300', i)).toMatchObject({ commands: [{ type: 'update_calorie_target', kcal: 2300 }] })
    expect(followUp(p, 'Jeden Tag zum Frühstück 200 g Hackfleisch essen', i)).toMatchObject({ kind: 'clarify', options: [{}, {}] }); expect(followUp(p, 'weiß nicht', i)).toMatchObject({ kind: 'clarify', pending: p })
  })
  it('alle Beispielsätze, die der Berater selbst nennt, funktionieren ohne Gemma', () => {
    const say = (t: string) => smallTalk(t, s0, cx, T)!.text
    const ex = new Set([...`${say('Was kannst du für mich tun?')} ${say('Was kannst du für mich planen?')} ${HELP_TEXT} ${fallbackText()} „${SUGGESTIONS.join('“ „')}“`.matchAll(/„([^“]+)“/g)].map(m => m[1])); expect(ex.size).toBeGreaterThan(8)
    for (const t of ex) { const r = cmd(t); expect(r.kind !== 'none' && !(r.kind === 'clarify' && !r.options?.length) || !localAnswer(t, s0, cx, null, 2000, T).fallback, `${t}: ${r.kind} ${r.question ?? ''}`).toBe(true) }
  })
  it('Kurzform, ausgelassene Teile, „nicht nur“', () => {
    for (const t of ['Zum Frühstück täglich 2 Eier und 200 g Hackfleisch', 'Täglich zum Frühstück zwei Eier']) expect(cmd(t), t).toMatchObject({ kind: 'clarify', options: [{ commands: [{ type: 'set_slot_foods', slot: 'fruehstueck' }] }, {}] })
    for (const t of ['Zum Frühstück täglich 2 Eier?', 'Zum Frühstück täglich 2 Eier waren zu viel']) expect(JSON.stringify(cmd(t)), t).not.toContain('set_slot_foods')
    expect((cmd('Zum Frühstück täglich 2 Eier und halbiere das Abendessen') as unknown as { notes: string[] }).notes.join()).toMatch(/noch nicht ausgeführt/)
    expect(cmd('Ich habe nicht nur das Frühstück, sondern auch das Mittagessen gegessen').commands).toEqual([expect.objectContaining({ slot: 'fruehstueck', eaten: true }), expect.objectContaining({ slot: 'mittag', eaten: true })])
  })
  it('Plan erstellen ohne Gemma', () => {
    for (const [t, days] of [['Plane 7 Tage', 7], ['Erstelle mir einen Plan für 2 Wochen', 14], ['Mach mir bitte einen Wochenplan', 7], ['Plane die nächsten drei Tage', 3]] as const) expect(cmd(t).commands, t).toEqual([{ type: 'create_plan', days }])
    const mon = [...Array(7)].map((_, i) => plus(i + 1)).find(d => wd(d) === 'Montag'); expect(cmd('Plane 7 Tage ab Montag').commands).toEqual([{ type: 'create_plan', days: 7, start_date: mon }])
    expect(cmd('Erstelle einen Plan')).toMatchObject({ kind: 'clarify', options: [{}, {}] }); expect(cmd('Plane 90 Tage').question).toMatch(/höchstens 31/)
    for (const t of ['Plane 7 Tage ohne Pilze', 'Plane heute neu', 'Plane 2 Eier zum Frühstück ein', 'Erstelle ein Rezept']) expect(JSON.stringify(cmd(t)), t).not.toContain('create_plan')
  })
  it('Fortschritt, Nährstoffe und Kühlschrank ohne Gemma, mit echten Daten', () => {
    const a = (t: string, s: AppState) => localAnswer(t, s, cx, null, 2000, T).text
    const s1 = { ...s0, weights: [{ date: plus(-10), kg: 84 }, { date: T, kg: 82.5 }], profile: { ...s0.profile, targetWeightKg: 80 }, eaten: { [meal(T, 'fruehstueck')]: true } } as AppState
    const p = a('Wie läuft mein Fortschritt?', s1); expect(p).toContain('82,5 kg, −1,5 kg'); expect(p).toContain('2,5 kg'); expect(p).toMatch(/1 von \d+ als gegessen/)
    expect(a('Wie läuft mein Fortschritt?', { ...s0, weights: [], eaten: {} })).toMatch(/zu wenig Daten/)
    expect(a('Was fehlt im Plan?', s0)).toMatch(/Orientierung/)
    expect(a('Was kochen mit dem Kühlschrank?', { ...s0, pantry: [] })).toMatch(/noch leer/)
    const all = s0.foods.map(f => f.id); expect(a('Was kochen mit dem Kühlschrank?', { ...s0, pantry: all })).toMatch(/alles da/)
  })
  it('Plan erstellen: Zusätze nie still weglassen, kein Start in der Vergangenheit', () => {
    for (const t of ['Plane 7 Tage ab heute ohne Nüsse', 'Plane 7 Tage ab heute ohne Milch', 'Plane 7 Tage ab Montag vegan', 'Plane 7 Tage ab 20.11. ohne Fisch', 'Erstelle einen Plan ab morgen ohne Eier', 'Plane 7 Tage ab morgen mit 2000 kcal', 'Plane 7 Tage ab Montag und Dienstag']) expect(JSON.stringify(cmd(t)), t).not.toContain('create_plan')
    expect(cmd('Plane 7 Tage ab 1.11.')).toMatchObject({ kind: 'clarify', options: [] })
    for (const [t, days, start_date] of [['Plane 7 Tage ab morgen', 7, plus(1)], ['Erstelle einen Plan ab morgen für 7 Tage', 7, plus(1)], ['Plane 7 Tage ab 20.11.', 7, '2026-11-20'], ['Plane 7 Tage ab 5. Dezember', 7, '2026-12-05'], ['Plane neun Tage ab übermorgen!', 9, plus(2)]] as const) expect(cmd(t).commands, t).toEqual([{ type: 'create_plan', days, start_date }])
  })
  it('freie Fragen zu Kühlschrank und Fortschritt gehen an die KI', () => {
    const fb = (t: string) => !!localAnswer(t, s0, cx, null, 2000, T).fallback
    for (const t of ['Wie lange hält gekochtes Ei im Kühlschrank?', 'Kann ich gekochten Reis im Kühlschrank aufbewahren?', 'Wie mache ich mehr Fortschritt beim Abnehmen?', 'Mein Mann macht keinen Fortschritt']) expect(fb(t), t).toBe(true)
    for (const t of ['Was kann ich mit meinem Kühlschrank kochen?', 'Was kochen mit dem Kühlschrank?', 'Was kann ich heute aus dem Kühlschrank kochen', 'Zeig mir meinen Fortschritt', 'Wie ist mein Fortschritt?', 'Wie sieht mein Fortschritt aus?']) expect(fb(t), t).toBe(false)
  })
  it('neuer Plan übergeht nie einen Teil des Wunsches', () => {
    for (const t of ['Ich bin allergisch gegen Nüsse. Erstelle einen Plan.', 'Ich habe eine Nussallergie, erstelle mir einen Plan', 'Plane 7 Tage. Ich vertrage keine Milch.', 'Plane 7 Tage, ohne Nüsse', 'Erstelle einen Plan und beachte meine Glutenunverträglichkeit']) expect(JSON.stringify(cmd(t)), t).not.toContain('create_plan')
    expect(cmd('Hallo. Plane 7 Tage').commands).toEqual([{ type: 'create_plan', days: 7 }])
    for (const [t, types] of [['Plane 7 Tage und schließe Lachsfilet aus', ['update_food_preferences']], ['Ich wiege 80 kg und bin allergisch gegen Nüsse. Plane 7 Tage.', ['update_weight']], ['Ich bin allergisch gegen Nüsse, heute 3000 kcal und plane 7 Tage', ['update_calorie_target']], ['Ernähre mich vegan. Erstelle einen Plan', ['set_diets']]] as const) { const r = cmd(t) as unknown as { commands?: { type: string }[]; notes: string[] }; expect(r.commands?.map(c => c.type), t).toEqual(types); expect(r.notes.join(), t).toMatch(/noch nicht erstellt/) }
    for (const t of ['Plane die Woche ohne Nüsse neu', 'Berechne den Plan vegan neu', 'Berechne den Plan neu, ich bin allergisch gegen Nüsse', 'Ich möchte abnehmen und habe eine Nussallergie. Plane 7 Tage', 'Ich will vegan essen und vertrage keine Nüsse, plane 7 Tage']) expect(JSON.stringify(cmd(t)), t).not.toMatch(/create_plan|regenerate_plan/)
    for (const t of ['Plane die Woche neu', 'Plane heute neu']) expect(cmd(t).commands!.map(c => c.type), t).toEqual(['regenerate_plan'])
  })
  it('Jahreswechsel, genanntes Jahr, ungültige Tage', () => {
    const at = (t: string, today: string) => parseCommands(t, { state: s0, today }) as { kind: string; question?: string; commands?: { start_date?: string }[] }
    for (const [t, today, d] of [['Plane 3 Tage ab 1.1.', '2026-12-28', '2027-01-01'], ['Plane 3 Tage ab 5. Januar', '2026-12-28', '2027-01-05'], ['Plane 3 Tage ab 5. Januar 2027', '2026-12-28', '2027-01-05'], ['Plane 3 Tage ab 05.01.2027', '2026-12-28', '2027-01-05']] as const) expect(at(t, today).commands, t).toEqual([expect.objectContaining({ start_date: d })])
    for (const t of ['Plane 7 Tage ab 31.12.2026', 'Plane 7 Tage ab 31.12.']) expect(at(t, '2027-01-02').question, t).toMatch(/Vergangenheit/)
    for (const t of ['Plane 7 Tage ab 31.2.', 'Plane 7 Tage ab 32.1.']) expect(at(t, '2027-01-02').question, t).toMatch(/gibt es nicht/)
    expect(at('5. Januar 2500 kcal', '2026-12-28').commands).toEqual([expect.objectContaining({ date: '2027-01-05', kcal: 2500 })]); expect(at('5. Januar 2050 kcal', '2026-12-28').commands).toEqual([expect.objectContaining({ date: '2027-01-05', kcal: 2050 })])
  })
  it('vergangene und künftige Daten', () => {
    expect(JSON.stringify(cmd('Plane 7 Tage und heute 3000 kcal'))).toMatch(/create_plan|nicht erstellt/)
    expect((cmd('Hey James, plane 7 Tage') as unknown as { notes: string[] }).notes).toEqual([])
    for (const t of ['Lösche den Gewichtseintrag vom 1.5.', 'Ich habe am 1.5. das Frühstück gegessen']) expect(JSON.stringify(cmd(t)), t).toContain('2026-05-01')
    for (const t of ['Am 20.11. habe ich Besuch: 2500 kcal', 'Halbiere das Mittagessen am 20.11. weil ich abends Besuch habe']) expect(JSON.stringify(cmd(t)), t).toContain('2026-11-20')
    expect(planInfo('Was habe ich am 20.11. zum Mittagessen?', s0, cx, T)).toMatch(/kcal/)
  })
  it('Planauftrag: Zahlen ohne Dauer sind Wünsche, übliche Einleitungen nicht', () => {
    for (const t of ['Berechne den Plan neu mit 1800', 'Plane die Woche neu mit 3000', 'Berechne den Wochenplan für vier neu', 'Berechne den Plan neu mit 40/30/30', 'Plane 7 Tage mit 2000']) { expect(hasPlanWish(t), t).toBe(true); expect(JSON.stringify(cmd(t)), t).not.toMatch(/create_plan|regenerate_plan/) }
    for (const t of ['Ja, berechne den Plan neu', 'Super, erstelle einen Plan für 7 Tage', 'Okay, erstelle einen Plan', 'Ok, plane 7 Tage', 'Plane 3 Tage ab diesen Sonntag', 'Plane 7 Tage ab 5.1.2027', 'Plane 7 Tage ab 20.11.', 'Berechne den heutigen Tag neu', 'Erstelle mir einen Plan für zwei Wochen']) { expect(hasPlanWish(t), t).toBe(false); expect(JSON.stringify(cmd(t)), t).toMatch(/create_plan|regenerate_plan/) }
    for (const t of ['Plane alles neu', 'Plane mein Essen neu', 'Plane zwölf Tage']) expect(hasPlanWish(t), t).toBe(false)
  })
  it('Neuberechnung trifft genau den genannten Zeitraum, im Plan nachgewiesen', () => {
    const run = (t: string, st = s0) => { const c = cmd(t).commands!; expect(c?.length, `${t} ${JSON.stringify(cmd(t))}`).toBe(1); const e = commit(c as never, st, 'user', T); if (!e.ok) throw new Error(`${t}: ${e.reason}`); const ch = e.state.plan!.days.filter((d, i) => JSON.stringify(d) !== JSON.stringify(st.plan!.days[i])).map(d => d.date); return { ch, e } }
    const days = s0.plan!.days.map(d => d.date).filter(d => d >= T), fri = days.find(d => wd(d) === 'Freitag')!, mon = days.slice(1).find(d => wd(d) === 'Montag')!
    for (const [t, exp] of [['Berechne die nächsten 7 Tage neu', days.slice(0, 7)], ['Plane 3 Tage neu', days.slice(0, 3)], ['Berechne den Plan für 2 Wochen neu', days.slice(0, 14)], ['Berechne den Plan ab Freitag neu', days.filter(d => d >= fri)], ['Berechne 3 Tage ab Freitag neu', days.filter(d => d >= fri).slice(0, 3)], ['Berechne die nächste Woche neu', days.filter(d => d >= mon).slice(0, 7)], ['Plane heute neu', days.slice(0, 1)], ['Berechne den Plan für Freitag neu', [fri]]] as const) {
      const { ch } = run(t); expect(ch.every(d => exp.includes(d)), `${t}: ${ch}`).toBe(true); expect(ch.length, t).toBeGreaterThanOrEqual(Math.ceil(exp.length * 0.6)); const ev = evaluate(cmd(t).commands![0], s0, T); expect(ev.ok && ev.preview.lines[0], t).toContain(`${exp.length} Tag(e): ${exp[0]}`)
    }
    expect(cmd('Berechne den Plan neu').options!.map(o => (o.commands[0] as { days?: number }).days)).toEqual([1, 7, days.length])
    for (const t of ['Berechne heute und morgen neu, den Plan', 'Plane 50 Tage neu', 'Berechne den Plan ab 1.11. neu', 'Berechne den Plan ab 31.11. neu']) expect(cmd(t), t).toMatchObject({ kind: 'clarify', options: [] })
    const long = evaluate({ type: 'regenerate_plan', scope: 'month', days: 31 }, s0, T); expect(long.ok && long.preview.warnings.join()).toMatch(/Gewünscht waren 31 Tage/)
  })
  it('Milliliter, Dezimalmengen und Mehrzahl bis in den Plan', () => {
    const go = (t: string) => { const r = cmd(t); if (!r.options?.length) throw new Error(`${t}: ${JSON.stringify(r)}`); const c = r.options[0].commands; const e = commit(c as never, s0, 'user', T); if (!e.ok) throw new Error(`${t}: ${e.reason}`); expect(verifyApplied(c, e.state), t).toBeNull(); const m = e.state.plan!.days.find(d => d.date === T)!.meals.find(x => x.slot === 'fruehstueck')!; return e.state.recipes.find(x => x.id === m.recipeId)!.ingredients.map(i => [e.state.foods.find(f => f.id === i.foodId)!.name.split(' ')[0], i.grams]) }
    for (const [t, exp] of [['Trage heute zum Frühstück 250 ml Haferdrink ein', [['Haferdrink', 258]]], ['Trage heute zum Frühstück 250ml Haferdrink ein', [['Haferdrink', 258]]], ['Jeden Tag zum Frühstück 0,2 l Haferdrink und 2 Eier essen', [['Haferdrink', 206], ['Hühnerei', 110]]], ['Jeden Tag zum Frühstück einen halben Liter Wasser trinken', [['Wasser', 500]]], ['Trage heute zum Frühstück 10 ml Olivenöl ein', [['Olivenöl', 9]]], ['Zum Frühstück täglich 1.5 Bananen', [['Banane', 180]]], ['Trage heute zum Frühstück 1.5 Bananen ein', [['Banane', 180]]], ['Trage heute zum Frühstück 1,5 Bananen ein', [['Banane', 180]]], ['Trage heute zum Frühstück anderthalb Bananen ein', [['Banane', 180]]], ['Trage heute zum Frühstück 2 Äpfel ein', [['Apfel', 300]]], ['Zum Frühstück täglich 2 Eier und 200 g Hackfleisch', [['Hühnerei', 110], ['Rinderhackfleisch', 200]]]] as const) expect(go(t), t).toEqual(exp)
    expect((cmd('Trage heute zum Frühstück 250 ml Haferdrink ein') as unknown as { notes: string[] }).notes.join()).toContain('250 ml Haferdrink ≈ 258 g')
    expect(cmd('Trage heute zum Frühstück 200 ml Haferflocken ein')).toMatchObject({ kind: 'clarify', options: [] })
    for (const t of ['Trage heute zum Frühstück 250 ml Milch ein', 'Trage heute zum Frühstück 10 ml Öl ein', 'Trage heute zum Frühstück 30 g Nüsse ein']) expect(cmd(t), t).toMatchObject({ kind: 'clarify', options: [], question: expect.stringContaining('Meine Lebensmittel') })
    for (const [t, n] of [['1.500 g', '1500 g'], ['am 1.5. gegessen', 'am 1.5. gegessen'], ['am 20.11 Eier', 'am 20.11 Eier'], ['20.11 zum Frühstück', '20.11 zum Frühstück'], ['82.5 kg', '82,5 kg'], ['5.1.2027', '5.1.2027']]) expect(normAmounts(t)).toBe(n)
  })
  it('Datum ohne Schlusspunkt bleibt ein Datum, Jahreszahl ist kein Kalorienwert', () => {
    for (const t of ['Frühstück 20.11 halbieren', 'Halbiere 20.11 Frühstück', 'Halbiere Mittagessen 20.11 bitte', 'Frühstück 20.11 löschen', '20.11 Frühstück löschen', 'Montag 20.11 Mittagessen tauschen', '1.5 Frühstück löschen', 'Frühstück 14.11 gegessen', 'Plan ab 20.11 neu']) expect(normAmounts(t), t).toBe(t)
    for (const t of ['Halbiere 20.11 Frühstück', 'Halbiere Mittagessen 20.11 bitte', 'Frühstück 20.11 löschen']) expect(JSON.stringify(cmd(t)), t).toContain('2026-11-20')
    for (const t of ['Am 20.11.2026 2500 kcal', 'Kalorienziel am 20.11.2026: 2500 kcal', 'Am 20. November 2026 2500 kcal']) expect(cmd(t).commands, t).toEqual([expect.objectContaining({ type: 'update_calorie_target', kcal: 2500, date: '2026-11-20' })])
  })
  it('Lebensmittel: Ein-/Mehrzahl richtig, Oberbegriffe und andere Erzeugnisse nie still', () => {
    const f = (n: string) => foodFor(s0, n)?.name
    for (const [n, w] of [['Tomaten', 'Tomate'], ['Walnuss', 'Walnüsse'], ['Bananen', 'Banane'], ['Eier', 'Hühnerei'], ['Ei', 'Hühnerei'], ['Hackfleisch', 'Rinderhackfleisch (roh)'], ['Lachs', 'Lachsfilet'], ['Kartoffeln', 'Kartoffel (geschält, roh)'], ['Haferflocken', 'Haferflocken'], ['Joghurt', 'Naturjoghurt (3,5 %)'], ['Tomatenmark', 'Tomatenmark'], ['Butter', 'Butter'], ['Thunfisch', 'Thunfisch (Dose, im eigenen Saft)'], ['Mandeln', 'Mandeln']]) expect(f(n), n).toBe(w)
    for (const n of ['Nüsse', 'Nüssen', 'Nuss', 'Säfte', 'Saft', 'Öl', 'Gemüse', 'Huhn', 'Weizen', 'Milch', 'Brot', 'Käse', 'Fisch', 'Kokos']) expect(f(n), n).toBeUndefined()
    expect(JSON.stringify(cmd('Ich mag kein Gemüse').commands ?? [])).not.toContain('Gemüsebrühe')
    const both = JSON.stringify(cmd('Jeden Tag zum Frühstück 2 Eier essen und 200 ml Haferdrink trinken')); expect(both).toContain('Hühnerei'); expect(both).toContain('Haferdrink')
  })
  it('Neuberechnung ohne laufenden Plan bietet nur Mögliches an', () => {
    const P2 = (st: AppState) => parseCommands('Berechne den Plan neu', { state: st, today: T }) as unknown as { options: { commands: never[] }[] }
    const late = { ...s0, plan: { ...s0.plan!, days: s0.plan!.days.filter(d => d.date > plus(3)) } } as AppState
    for (const st of [late, { ...s0, plan: null } as unknown as AppState]) for (const o of P2(st).options) { const e = commit(o.commands, st, 'user', T); expect(e.ok, JSON.stringify(o)).toBe(true) }
  })
  it('Ausschlüsse: alle genannten Lebensmittel oder Rückfrage, nie nur ein Teil', () => {
    const names = (c: { type: string }[] | undefined) => (c as unknown as { food_name: string }[] | undefined)?.map(x => x.food_name).sort()
    for (const [t, w] of [['Ich mag keinen Lachs und keine Bananen', ['Banane', 'Lachsfilet']], ['Schließe Eier und Lachs aus', ['Hühnerei', 'Lachsfilet']], ['Ich esse keine Eier und keinen Lachs', ['Hühnerei', 'Lachsfilet']], ['Schließe Gurken, Zucchini und Brokkoli aus', ['Brokkoli', 'Gurke', 'Zucchini']], ['Schließe Lachsfilet aus', ['Lachsfilet']]] as const) { expect(cmd(t).kind, t).toBe('commands'); expect(names(cmd(t).commands), t).toEqual(w) }
    const opt = (t: string) => { const r = cmd(t); expect(r.kind, t).toBe('clarify'); return names(r.options![0]?.commands as never) ?? [] }
    expect(opt('Ich esse kein Rind')).toEqual(['Rind Hüfte / Rumpsteak (roh)', 'Rinderhackfleisch (roh)']); expect(opt('Schließe Schwein aus')).toEqual(['Kochschinken', 'Schweinefilet', 'Speck (roh)'])
    expect(opt('Ich mag keine Tomaten')).toEqual(['Tomate', 'Tomatenmark']); expect(names(cmd('Ich mag keine Bohnen und keine Linsen').commands)).toEqual([expect.stringMatching(/Kidneybohnen/), expect.stringMatching(/Linsen/)]); expect(opt('Ich mag keine Nüsse')).toEqual(expect.arrayContaining(['Walnüsse', 'Haselnüsse', 'Mandeln', 'Macadamia-Nüsse', 'Erdnussmus']))
    for (const t of ['Schließe Eier und Raumschiffe aus', 'Ich mag kein Gemüse', 'Ich mag keinen Saft']) expect(cmd(t), t).toMatchObject({ kind: 'clarify', options: [] })
    for (const t of ['Gibt es ein Rezept ohne Eier?', 'Kann ich Kuchen ohne Eier backen?']) expect(cmd(t).kind, t).toBe('none')
    for (const t of ['Heute Frühstück ohne Eier', 'Ich esse keine Eier zum Frühstück', 'Ich möchte einen Kuchen ohne Eier']) expect(opt(t), t).toEqual(['Hühnerei'])
    for (const t of ['Ich mag keine Nüsse', 'Ich esse kein Fleisch', 'Ich mag keine Milchprodukte']) { const e = commit(cmd(t).options![0].commands as never, s0, 'user', T); expect(e.ok, `${t} ${e.ok ? '' : e.reason}`).toBe(true) }
    const k = JSON.stringify(cmd('Jeden Tag zum Frühstück 2 Eier essen, 200 ml Haferdrink trinken')); expect(k).toContain('Hühnerei'); expect(k).toContain('Haferdrink')
    expect((parseCommands('Erstelle mir einen neuen Wochenplan', { state: { ...s0, plan: null } as unknown as AppState, today: T }) as { commands?: unknown[] }).commands).toEqual([{ type: 'create_plan', days: 7 }])
  })
  it('Vorlieben: weder/noch, volle Listennamen, Eigenschaftswörter', () => {
    const cs = (t: string) => cmd(t).commands as unknown as { food_name: string; preference: string }[]
    for (const t of ['Ich mag weder Eier noch Lachs', 'Ich esse weder Eier noch Lachs']) expect(cs(t)?.map(c => [c.food_name, c.preference]), t).toEqual([['Hühnerei', 'excluded'], ['Lachsfilet', 'excluded']])
    for (const t of ['Ich mag Eier nicht', 'Ich mag Lachs?', 'Ich mag Lachs nicht besonders']) expect(JSON.stringify(cmd(t)), t).not.toContain('preferred')
    for (const f of s0.foods) for (const [t, p] of [[`Schließe ${f.name} aus`, 'excluded'], [`Bevorzuge ${f.name}`, 'preferred'], [`Setze ${f.name} auf die Favoriten`, 'favorite'], [`Ich möchte ${f.name} wieder erlauben`, 'allowed']]) {
      const r = cmd(t), all = [...(r.commands ?? []), ...(r.options ?? []).flatMap(o => o.commands)] as unknown as { food_name: string; preference: string }[]
      expect(all.some(c => c.food_name === f.name && c.preference === p), `${t}: ${JSON.stringify(r).slice(0, 200)}`).toBe(true); if (r.commands) expect(all.map(c => c.food_name), t).toEqual([f.name])
    }
    const o = (t: string) => cmd(t).options!.map(x => (x.commands as unknown as { food_name: string }[]).map(c => c.food_name))
    expect(o('Ich mag keine rote Paprika')).toContainEqual(['Paprika (rot)']); expect(o('Ich mag keine rote Paprika').flat()).not.toContain('Rote Bete'); expect(o('Ich mag keine frischen Tomaten').flat()).not.toContain('Frischkäse (Doppelrahmstufe)')
    expect(cs('Ich mag keine roten Linsen').map(c => c.food_name)).toEqual(['Rote Linsen (trocken, roh)']); expect(cs('Bevorzuge Haferflocken zum Frühstück').map(c => c.food_name)).toEqual(['Haferflocken'])
    expect(o('Bevorzuge Rind').length).toBe(2); expect(o('Schließe alle Nüsse aus')[0].length).toBeGreaterThan(3)
  })
  it('Verneinte Befehle ändern nichts; nach Mahlzeit oder Klammer fällt nichts weg', () => {
    for (const neg of ['keine', 'keinen', 'weder']) for (const f of ['Schließe % Lachs aus', 'Streiche % Lachs aus dem Plan', 'Sperre % Lachs aus dem Plan', 'Nimm % Lachs in die Favoriten', 'Entferne % Lachs aus meinen bevorzugten Lebensmitteln', '% Lachs wieder erlauben', 'Bevorzuge % Lachs']) { const t = f.replace('%', neg); expect(cmd(t).commands, t).toBeUndefined(); expect(cmd(t).options ?? [], t).toEqual([]) }
    for (const t of ['Schließe Lachs nicht aus', 'Schließe weder Eier noch Lachs aus', 'Ich mag Lachs (nicht)', 'Ich mag keine Eier (außer im Kuchen)']) expect(cmd(t).commands, t).toBeUndefined()
    const all = (t: string) => { const r = cmd(t); return [...new Set([...(r.commands ?? []), ...(r.options?.[0]?.commands ?? [])].map(c => (c as unknown as { food_name: string }).food_name))].sort() }
    expect(all('Ich mag keine Eier zum Frühstück und keinen Lachs')).toEqual(['Hühnerei', 'Lachsfilet']); expect(all('Bevorzuge Lachs zum Frühstück und Tofu zum Abendessen')).toEqual(['Lachsfilet', 'Tofu natur'])
    for (const t of ['Ich mag heute Lachs', 'Ich mag keine gekochten Eier', 'Ich mag keinen gebratenen Lachs']) expect(cmd(t).kind, t).toBe('clarify')
    for (const t of ['Ich mag keine Eier', 'Ich esse keinen Lachs mehr', 'Alles ohne Lachs', 'Schließe Lachs aus']) expect(cmd(t).kind, t).toBe('commands')
  })
  it('Favoriten und Wieder-Erlauben: natürliche Formen wirken auf das Lebensmittel', () => {
    const lachs = s0.foods.find(f => f.name === 'Lachsfilet')!, ei = s0.foods.find(f => f.name === 'Hühnerei')!
    const st = prefs({ favoriteFoods: [lachs.id], excludedFoods: [lachs.id, ei.id], preferredFoods: [] })
    const run = (t: string, s: AppState = st) => { const r = parseCommands(t, { state: s, today: T } as never) as unknown as R; expect(r.kind, `${t}: ${JSON.stringify(r).slice(0, 200)}`).toBe('commands'); const e = commit(r.commands as never, s, 'user', T); expect(e.ok, `${t} ${e.ok ? '' : e.reason}`).toBe(true); return (e as { state: AppState }).state.prefs }
    for (const t of ['Entferne Lachs aus meinen Favoriten', 'Nimm Lachs aus den Favoriten', 'Nimm Lachs von den Favoriten', 'Entferne Lachs als Favorit']) expect(run(t).favoriteFoods, t).toEqual([])
    for (const t of ['Markiere Lachs als Favorit', 'Setze Lachs auf die Favoriten', 'Füge Lachs zu meinen Favoriten hinzu']) expect(run(t, prefs({ favoriteFoods: [] })).favoriteFoods, t).toEqual([lachs.id])
    for (const t of ['Erlaube Lachs wieder', 'Bitte erlaube Lachs wieder', 'Lass Lachs wieder zu', 'Lachs wieder erlauben', 'Lachs nicht mehr ausschließen', 'Schließe Lachs nicht mehr aus', 'Schließe keinen Lachs mehr aus']) expect(run(t).excludedFoods, t).toEqual([ei.id])
    expect(run('Keine Eier mehr ausschließen').excludedFoods).toEqual([lachs.id]); expect(run('Erlaube Eier und Lachs wieder').excludedFoods).toEqual([])
    expect(evaluate({ type: 'update_food_preferences', food_name: 'Lachsfilet', preference: 'allowed' }, st, T)).toMatchObject({ cls: 'B' })
    expect(run('Schließe Lachs aus, weil ich ihn nicht mag', prefs({ excludedFoods: [] })).excludedFoods).toEqual([lachs.id])
    for (const t of ['Entferne keinen Lachs aus meinen Favoriten', 'Entferne Lachs nicht aus meinen Favoriten', 'Erlaube keinen Lachs wieder', 'Erlaube Lachs nicht wieder', 'Markiere Lachs nicht als Favorit']) { const r = parseCommands(t, { state: st, today: T } as never) as unknown as R; expect(r.commands, t).toBeUndefined() }
    const nuts = prefs({ excludedFoods: s0.foods.filter(f => /^(Walnüsse|Mandeln)$/.test(f.name)).map(f => f.id) }), al2 = parseCommands('Erlaube Nüsse wieder', { state: nuts, today: T } as never) as unknown as R; const done = commit(al2.options![0].commands as never, nuts, 'user', T); expect(done.ok && done.state.prefs.excludedFoods).toEqual([])
    expect(JSON.stringify(cmd('Lass das wieder'))).not.toContain('„“')
    const rec = s0.recipes[0]; expect(cmd(`Markiere das Rezept ${rec.name} als Favorit`).commands).toMatchObject([{ type: 'set_recipe_favorite' }]); expect(cmd(`Entferne ${rec.name} aus meinen Favoriten`).commands).toMatchObject([{ type: 'set_recipe_favorite', favorite: false }])
  })
})
