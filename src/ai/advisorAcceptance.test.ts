import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CASE_TODAY as T, baseState } from './local/cases'
import { chatLocal } from './localModel/provider'
import { __setPluginForTests, type LocalLlmPlugin } from './localModel/bridge'
import { loadSettings, saveSettings } from './localModel/config'
import { resetHostForTests } from './localModel/nativeEngine'
import { PERSONA_NAME, PERSONA_PROMPT, ACK_CARD, ackKind, ackTarget, modelFacts, smallTalk, talkKind } from './persona'
import { HELP_TEXT, planInfo } from './local'
import { commit, evaluateBatch, undo } from './engine'
import { followUp, parseCommands } from './nlu'
import { verifyApplied } from './verify'
import { buildContext, dayTotals } from '../domain/planner'
import { kcalTarget } from '../domain/nutrition'
import { loadFromStorage, saveAndVerify, type KV } from '../domain/persistence'
import type { AppState } from '../domain/types'

/** Abnahme zum Auftrag „Ernährungsberater zuverlässig vervollständigen“: gleiche Persona in beiden Betriebsarten, Nährwerte nach Planänderungen. */
const s0 = baseState(), ctxOf = (s: AppState) => buildContext(s.foods, s.recipes, s.prefs)
const mem = new Map<string, string>()
const kvOf = (m: Map<string, string>): KV => ({ getItem: k => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v) }, removeItem: k => { m.delete(k) }, key: i => [...m.keys()][i] ?? null, get length() { return m.size } })
beforeEach(() => { mem.clear(); vi.stubGlobal('localStorage', kvOf(mem)); resetHostForTests(); saveSettings({ ...loadSettings(), enabled: true }) })
afterEach(() => { __setPluginForTests(null); resetHostForTests(); vi.unstubAllGlobals() })

describe('Persona: Gemma und Offline-Fallback sind dieselbe Person', () => {
  it('Gemma erhält Persona, Regeln und Profilfakten; der Fallback nennt dieselbe Identität', async () => {
    let sent = '', loaded = false
    const st = () => ({ supported: true, state: 'idle', loaded, modelPresent: true, modelBytes: 5e8, partialBytes: 0, freeDiskBytes: 1e10, availRamBytes: 4e9, totalRamBytes: 8e9, lowMemory: false })
    __setPluginForTests({ status: async () => st(), load: async () => { loaded = true; return st() }, unload: async () => st(), cancelGenerate: async () => undefined, addListener: async () => ({ remove: async () => undefined }),
      generate: async (a: { messages: { role: string; content: string }[] }) => { sent = a.messages.filter(m => m.role === 'system').map(m => m.content).join('\n'); return { text: 'Wie wäre es mit einem Gemüsecurry?', ms: 1 } } } as unknown as LocalLlmPlugin)
    const s: AppState = { ...s0, prefs: { ...s0.prefs, styles: ['vegetarisch'], restrictions: [{ allergen: 'nuesse', severity: 'allergy' } as never] } }
    expect(await chatLocal([{ role: 'user', content: 'Was koche ich heute?' }], undefined, modelFacts(s, ctxOf(s), T))).toMatch(/Gemüsecurry/)
    expect(sent).toContain(PERSONA_PROMPT); expect(sent).toMatch(/NIE vorschlagen: .*[Nn]üsse/); expect(sent).toMatch(/Vegetarisch/i); expect(sent).toMatch(/Heute im Plan:/); expect(sent).toMatch(/KEINE Zahlen/)
    for (const x of [PERSONA_PROMPT, PERSONA_NAME]) { expect(x).toMatch(/persönliche[r]? digitale[r]? Ernährungsberater/); expect(x).toMatch(/James Nutrition/) }
    for (const t of ['Hallo', 'Wer bist du?', 'Was kannst du für mich tun?']) expect(smallTalk(t, s, ctxOf(s), T)!.text, t).toContain(PERSONA_NAME)
  })
  it('Fallback duzt, verspricht nichts Medizinisches und wiederholt keine technischen Hinweise', () => {
    const all = ['Hallo', 'Guten Morgen', 'Guten Abend', 'Danke', 'Tschüss', 'Wer bist du?', 'Wie geht es dir?', 'Was kannst du für mich tun?', 'Was kannst du für mich planen?'].map(t => smallTalk(t, s0, ctxOf(s0), T)!.text)
    for (const x of [...all, HELP_TEXT]) { expect(x).not.toMatch(/\b(Ihnen|Ihre[nrm]?)\b|\b[Ss]agen Sie|\bSie (?:einfach|bitte|können|möchten)|garantier|heil(t|en)\b|Cloud|Modell|Fallback/); expect(x.length).toBeGreaterThan(15) }
    expect(new Set(all).size).toBe(all.length - 2)   // die drei Begrüßungen richten sich nach der Uhrzeit und sind gleich
  })
})

describe('Alltägliche Gespräche ohne Modell', () => {
  const talk: [string, string][] = [
    ['Hallo, wie geht es dir?', 'how'], ['Guten Morgen, wie geht es dir heute?', 'how'], ['Na, wie gehts?', 'how'], ['Mir geht es gut, danke! Und dir?', 'how'], ['Mir geht es gut', 'good'], ['Ich bin heute müde', 'bad'], ['Mir geht es heute nicht so gut', 'bad'],
    ['Danke für deine Hilfe', 'thanks'], ['Vielen lieben Dank', 'thanks'], ['Ok danke', 'thanks'], ['Danke dir, James!', 'thanks'], ['Vielen Dank für die schnelle Antwort', 'thanks'], ['Danke, das war sehr hilfreich', 'praise'], ['Das hast du gut gemacht', 'praise'],
    ['Bist du eine KI?', 'ai'], ['Bist du ein Mensch?', 'ai'], ['Stell dich bitte vor', 'who'], ['Hi, wer bist du eigentlich?', 'who'], ['Was kannst du alles für mich tun?', 'can'], ['Guten Tag, kannst du mir bei meiner Ernährung helfen?', 'can'], ['Was kannst du alles für mich planen?', 'plan_can'],
    ['Womit kannst du mir helfen?', 'can'], ['Kannst du mir weiterhelfen?', 'can'], ['Danke dir vielmals', 'thanks'], ['Das hat mir sehr geholfen', 'praise'], ['Ich habe schlecht geschlafen', 'bad'], ['Mir geht\'s super, danke der Nachfrage', 'good'],
    ['Schönen Abend noch', 'farewell'], ['Danke, bis morgen!', 'thanks'], ['Ich gehe jetzt schlafen, gute Nacht', 'farewell'], ['Moin Moin', 'greeting'], ['Hey, bist du da?', 'greeting'], ['Entschuldigung', 'sorry'],
  ]
  for (const [t, k] of talk) it(`„${t}“`, () => {
    expect(talkKind(t)).toBe(k); expect(parseCommands(t, { state: s0, today: T } as never).kind).toBe('none')
    const a = smallTalk(t, s0, ctxOf(s0), T)!.text; expect(a.length).toBeGreaterThan(15); expect(a).not.toMatch(/keine passende Antwort|Einstellungen|Cloud|garantier/)
  })
  it('jeder fachliche Zusatz bleibt Auftrag oder Frage', () => {
    for (const t of ['Hallo, plane 7 Tage', 'Danke, und jetzt tausche das Mittagessen', 'Mir geht es gut, ich wiege 80 kg', 'Guten Morgen, was gibt es heute zum Frühstück?', 'Danke für das Rezept, setze Milch auf die Einkaufsliste', 'Ich bin müde, was soll ich essen?', 'Kannst du mir bei Diabetes helfen?', 'Mir geht es schlecht, ich habe Bauchschmerzen', 'Bist du allergisch gegen Nüsse?', 'Ja', 'Ok', 'Heute', 'Gut', 'Bitte', 'Kannst du mir 2 Eier planen?', 'Was geht schnell?', 'Und morgen?', 'Und morgen', 'Morgen', 'Morgen bitte', 'Ja, morgen', 'Dann morgen', 'Sorry, morgen', 'Ist das gut?', 'War das gut?', 'Ist das so gut?', 'Ist das hilfreich?', 'Das ist gut?', 'Wie geht es dir? Plane 7 Tage', 'Wie gehts, was esse ich heute?', 'Wie geht es dir mit Keto?', 'Wie gehts weiter mit meinem Plan?', 'Was bist du? Ich habe Durchfall']) expect(talkKind(t), t).toBeNull()
  })
})

describe('Zustimmung und Folgefragen', () => {
  it('„Ja danke“ ist Zustimmung, keine Frage; „Und morgen?“ beantwortet der Plan', () => {
    for (const t of ['Ja', 'Ja danke', 'Ja, das ist gut', 'Ja, vielen Dank', 'Danke, ja', 'Einverstanden', 'Ok', 'Okay', 'Alles klar', 'Passt', 'Verstanden', 'Genau so']) { expect(ackKind(t), t).toBe('yes'); expect(followUp({ intent: 'food_per100', name: 'X', vals: {} } as never, t, { state: s0, today: T } as never).kind, t).toBe('commands') }
    for (const t of ['Nein', 'Nein danke']) expect(ackKind(t), t).toBe('no')
    for (const t of ['Ok?', 'Ja, plane 7 Tage', 'Ja, 2 Eier', 'Klar, tausche das Mittagessen', 'Nein, lieber Lachs', 'Danke']) expect(ackKind(t), t).toBeNull()
    const chat = [{ id: '1', role: 'user', content: 'Was gibt es heute?', ts: '' }, { id: '2', role: 'assistant', content: 'Heute …', ts: '' }] as never, s = { ...s0, ai: { ...s0.ai, chat } } as AppState
    expect(planInfo('Und morgen?', s, ctxOf(s), T)).toMatch(/^Morgen/)
  })
})

describe('Worauf bezieht sich „Ja“?', () => {
  const m = (content: string, model = '', status?: string) => ({ id: content, role: 'assistant', content, ts: '', model, ...(status ? { actions: [{ status }] } : {}) }), u = { id: 'u', role: 'user', content: 'Ja', ts: '' }, GEMMA = 'Gemma 3 1B (lokal auf dem Gerät) · 5 s'
  it('Karte, Modellfrage, ältere Karte, nichts', () => {
    const t = (...c: unknown[]) => ackTarget(c as never)
    expect(t(m('Vorschau', '', 'pending'), u)).toBe('card'); expect(t(m('Vorschau', '', 'pending'), u, m(ACK_CARD.yes), u)).toBe('card')
    expect(t(m('Möchtest du ein Curry?', GEMMA), u)).toBe('model'); expect(t(m('Vorschau', '', 'pending'), m('Möchtest du ein Curry?', GEMMA), u)).toBe('model')
    const cloud = { ...m('Möchtest du ein Curry?', 'x'), provider: 'mock' }; expect(t(cloud, u)).toBe('model'); expect(t(m('Vorschau', '', 'pending'), cloud, u)).toBe('model'); expect(t({ ...cloud, error: 'x' }, u)).toBeNull()
    expect(t(m('alt', '', 'pending'), m('neu', '', 'applied'), u)).toBe('card'); expect(t(m('neu', '', 'applied'), u)).toBeNull(); expect(t(m('x', '', 'dismissed'), u)).toBeNull(); expect(t(u)).toBeNull()
  })
})

describe('Nährwerte nach einer Planänderung (eigene Rechnung gegen Engine und gespeicherten Stand)', () => {
  const KEYS = ['kcal', 'protein', 'carbs', 'fat'] as const
  const egg = s0.foods.find(f => f.name === 'Hühnerei')!, beef = s0.foods.find(f => f.name.startsWith('Rinderhackfleisch'))!
  const hand = Object.fromEntries(KEYS.map(k => [k, egg[k] * 1.1 + beef[k] * 2])) as Record<typeof KEYS[number], number>   // 2 Eier = 110 g, 200 g Hackfleisch
  const r = parseCommands('Ich möchte jeden Tag zum Frühstück zwei Eier und 200 g Hackfleisch essen. Bitte passe meinen Plan entsprechend an.', { state: s0, today: T } as never)
  const opts = (r as unknown as { options: { label: string; commands: never[] }[] }).options, cmds = opts.find(o => /Ganzer Plan/.test(o.label))!.commands
  it('Vorschau nennt kcal und Makros der Mahlzeit und warnt genau bei Abweichung über 5 %', () => {
    const b = evaluateBatch(cmds, s0, T); if (!b.ok) throw new Error('Vorschau abgelehnt')
    const pv = (b.items[0].ev as unknown as { preview: { lines: string[]; warnings: string[] } }).preview, txt = pv.lines.join(' ')
    for (const [k, l] of [['kcal', 'kcal'], ['protein', 'E'], ['carbs', 'KH'], ['fat', 'F']] as const) { const m = l === 'kcal' ? txt.match(/([\d.]+) kcal/) : txt.match(new RegExp(`· ${l} ([\\d.]+) g`)); expect(Math.abs(Number(m![1].replace('.', '')) - hand[k]), `${k}: ${txt}`).toBeLessThanOrEqual(0.51) }
    const c = commit(cmds, s0, 'user', T); if (!c.ok) throw new Error('x')
    const goal = kcalTarget(s0.profile), off = c.state.plan!.days.filter(d => d.date >= T && Math.abs(dayTotals(d, ctxOf(c.state)).kcal / goal - 1) > 0.05).length
    expect(off).toBeGreaterThan(0); expect(pv.warnings.join(' ')).toMatch(new RegExp(`An ${off} Tag`))
  })
  it('gespeicherter und neu geladener Plan: jeder Tag = übrige Mahlzeiten + neue Mahlzeit; Ziel unverändert; Undo stellt die Summen her', () => {
    const c = commit(cmds, s0, 'user', T); if (!c.ok) throw new Error('x')
    expect(verifyApplied(cmds, c.state)).toBeNull(); const kv = kvOf(new Map()); expect(saveAndVerify(kv, c.state)).toBe(true)
    const re = loadFromStorage(kv).state, days = re.plan!.days.filter(d => d.date >= T); expect(days.length).toBeGreaterThan(6)
    for (const d of days) {
      const old = s0.plan!.days.find(x => x.date === d.date)!, a = dayTotals(d, ctxOf(re)), rest = dayTotals({ ...old, meals: old.meals.filter(m => m.slot !== 'fruehstueck') }, ctxOf(s0))
      for (const k of KEYS) expect(a[k], `${d.date} ${k}`).toBeCloseTo(rest[k] + hand[k], 4)
    }
    expect(kcalTarget(re.profile)).toBe(kcalTarget(s0.profile))
    const u = undo(c.state)!.state; for (const d of s0.plan!.days) expect(dayTotals(u.plan!.days.find(x => x.date === d.date)!, ctxOf(u))).toEqual(dayTotals(d, ctxOf(s0)))
  })
})
