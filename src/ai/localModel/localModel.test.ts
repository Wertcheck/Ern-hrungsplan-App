import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CASE_TODAY, baseState } from '../local/cases'
import { IntentRouter, RulesIntentProvider } from '../providers'
import { evaluateBatch } from '../engine'
import { __setPluginForTests, type LocalLlmPlugin, type NativeStatus } from './bridge'
import { MODEL, MIN_MODEL_BYTES, loadSettings, modelHealth, saveSettings } from './config'
import { getHost, releaseHost, resetHostForTests } from './nativeEngine'
import { LocalModelIntentProvider, alternateRoles, isPureQuestion, localModelUnavailableReason, chatLocal, guardChatText, numbersGrounded, parseWithAmount, systemPrompt } from './provider'

const state = baseState()
const st = (o: Partial<NativeStatus> = {}): NativeStatus => ({ supported: true, state: 'idle', loaded: false, modelPresent: true, modelBytes: 5e8, partialBytes: 0, freeDiskBytes: 1e10, availRamBytes: 4e9, totalRamBytes: 8e9, lowMemory: false, loadMs: null, lastError: null, ...o })

interface Mock extends LocalLlmPlugin { calls: { load: number; generate: number; unload: number }; replies: (string | Error)[]; loaded: boolean; lastMessages: { role: string; content: string }[] }
function mock(replies: (string | Error)[], o: { present?: boolean } = {}): Mock {
  const m = {
    calls: { load: 0, generate: 0, unload: 0 }, replies, loaded: false, lastMessages: [] as { role: string; content: string }[],
    status: async () => st({ modelPresent: o.present ?? true, loaded: m.loaded }),
    download: async () => ({ bytes: 1 }), cancelDownload: async () => undefined, deleteModel: async () => st(),
    load: async () => { m.calls.load++; m.loaded = true; return st({ loaded: true }) },
    unload: async () => { m.calls.unload++; m.loaded = false; return st() },
    generate: async (a: { messages: { role: string; content: string }[] }) => {
      m.calls.generate++; m.lastMessages = a.messages
      if (!m.loaded) throw Object.assign(new Error('nicht geladen'), { code: 'not_loaded' })
      const r = m.replies.shift(); if (r instanceof Error) throw r
      return { text: r ?? '{"type":"none"}', ms: 5 }
    },
    cancelGenerate: async () => undefined,
    addListener: async () => ({ remove: async () => undefined }),
  } as unknown as Mock
  return m
}
const enable = (enabled = true) => saveSettings({ ...loadSettings(), enabled })
const req = (text: string) => ({ text, state, today: CASE_TODAY })

const mem = new Map<string, string>()
vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v) }, removeItem: (k: string) => { mem.delete(k) }, clear: () => mem.clear() })
beforeEach(() => { localStorage.clear(); resetHostForTests(); enable(true) })
afterEach(() => { __setPluginForTests(null); resetHostForTests() })

describe('Modelldatei: fehlend, unvollständig, beschädigt', () => {
  it('Dateiname ist die vorgegebene SM8550-Variante', () => {
    expect(MODEL.file).toBe('Gemma3-1B-IT_multi-prefill-seq_q4_ekv4096.litertlm')
    expect(MODEL.defaultUrl.endsWith('/' + MODEL.file)).toBe(true)
  })
  it('modelHealth unterscheidet fehlend / unvollständig / verdächtig klein / ok', () => {
    expect(modelHealth({ modelPresent: false, modelBytes: 0, partialBytes: 0 })).toBe('missing')
    expect(modelHealth({ modelPresent: false, modelBytes: 0, partialBytes: 1e8 })).toBe('incomplete')
    expect(modelHealth({ modelPresent: true, modelBytes: 1024, partialBytes: 0 })).toBe('suspect')
    expect(modelHealth({ modelPresent: true, modelBytes: MIN_MODEL_BYTES, partialBytes: 0 })).toBe('ok')
  })
  it('abgeschnittene Datei gilt als nicht verfügbar (kein Ladeversuch)', async () => {
    const m = mock([]); m.status = async () => st({ modelPresent: true, modelBytes: 4096 })
    __setPluginForTests(m)
    expect(await new LocalModelIntentProvider().isAvailable()).toBe(false)
    expect(m.calls.load).toBe(0)
  })
  it('beschädigte Datei: Ladefehler des Plugins wird gemeldet, Router läuft weiter (keine Aktion)', async () => {
    const m = mock([]); m.load = async () => { throw Object.assign(new Error('Modell konnte nicht geladen werden'), { code: 'load_failed' }) }
    __setPluginForTests(m)
    const r = await new IntentRouter([new RulesIntentProvider(), new LocalModelIntentProvider()]).route(req('Mir ist heute nach etwas Besonderem zumute'))
    expect(JSON.stringify(r)).not.toMatch(/"commands"/)
  })
  it('unvollständiger Download: Teildatei, Modell nicht verfügbar', async () => {
    const m = mock([]); m.status = async () => st({ modelPresent: false, partialBytes: 3e8 })
    __setPluginForTests(m)
    expect(await new LocalModelIntentProvider().isAvailable()).toBe(false)
  })
})

describe('Hinweis, warum die lokale KI nicht genutzt wird', () => {
  it('deaktiviert → Hinweis auf Einstellungen', async () => {
    __setPluginForTests(mock([])); enable(false)
    expect(await localModelUnavailableReason()).toMatch(/ausgeschaltet/)
  })
  it('Modell fehlt / Teildatei / zu klein / bereit', async () => {
    const m = mock([]); __setPluginForTests(m)
    m.status = async () => st({ modelPresent: false }); expect(await localModelUnavailableReason()).toMatch(/nicht heruntergeladen/)
    m.status = async () => st({ modelPresent: false, partialBytes: 1e8 }); expect(await localModelUnavailableReason()).toMatch(/unvollständig/)
    m.status = async () => st({ modelBytes: 100 }); expect(await localModelUnavailableReason()).toMatch(/zu klein/)
    m.status = async () => st(); expect(await localModelUnavailableReason()).toBeNull()
  })
})

describe('LocalModelIntentProvider – Verfügbarkeit und Datenschutz', () => {
  it('ist lokal deklariert (kein Datenabfluss) und vom Typ local-model', () => {
    const p = new LocalModelIntentProvider(); expect(p.sendsDataOffDevice).toBe(false); expect(p.kind).toBe('local-model')
  })
  it('nicht verfügbar, wenn deaktiviert, Modell fehlt oder keine native Plattform', async () => {
    const p = new LocalModelIntentProvider()
    expect(await p.isAvailable()).toBe(false)                               // kein Plugin (Browser)
    __setPluginForTests(mock([], { present: false })); expect(await p.isAvailable()).toBe(false)
    __setPluginForTests(mock([])); enable(false); expect(await p.isAvailable()).toBe(false)
    enable(true); expect(await p.isAvailable()).toBe(true)
  })
})

describe('Absichtserkennung (strukturierte Daten für die Action Engine)', () => {
  it('lädt bei Bedarf, erkennt eine Absicht und verlangt IMMER Bestätigung', async () => {
    const m = mock(['{"type":"update_calorie_target","kcal":2600,"scope":"permanent"}']); __setPluginForTests(m)
    const r = await new LocalModelIntentProvider().interpret(req('Ich will dauerhaft 2600 kcal'))
    expect(m.calls.load).toBe(1)
    expect(r).toMatchObject({ kind: 'commands', confirm: true, commands: [{ type: 'update_calorie_target', kcal: 2600, scope: 'permanent' }] })
    if (r.kind !== 'commands') throw new Error()
    expect(evaluateBatch(r.commands, state, CASE_TODAY).ok).toBe(true)      // Engine prüft danach erneut
  })
  it('Menge bei der Einkaufsliste landet im Feld amount (Lebensmittel + Menge)', async () => {
    const m = mock(['{"type":"update_shopping_list","op":"add","name":"Hähnchenbrust","amount":"500 g"}']); __setPluginForTests(m)
    const r = await new LocalModelIntentProvider().interpret(req('Setz 500 g Hähnchenbrust auf die Liste'))
    expect(r).toMatchObject({ kind: 'commands', confirm: true, commands: [{ type: 'update_shopping_list', op: 'add', name: 'Hähnchenbrust', amount: '500 g' }] })
  })
  it('Prosa/ungültiges JSON → zweiter Versuch, danach „keine Aktion“; nie ein Zustandsänderungsbefehl', async () => {
    const m = mock(['Klar, mache ich!', '{"type":"drop_database"}']); __setPluginForTests(m)
    expect(await new LocalModelIntentProvider().interpret(req('mach was'))).toEqual({ kind: 'none' })
    expect(m.calls.generate).toBe(2)
  })
  it('„none“ des Modells → none (der Router fällt auf Cloud/lokalen Berater zurück)', async () => {
    __setPluginForTests(mock(['{"type":"none"}']))
    expect((await new LocalModelIntentProvider().interpret(req('Erkläre Keto'))).kind).toBe('none')
  })
  it('von der Engine abgelehnte Absicht → Ablehnung ohne Änderung (nie ein Befehl)', async () => {
    __setPluginForTests(mock(['{"type":"update_shopping_list","op":"remove","name":"Raumschiff"}']))
    const r = await new LocalModelIntentProvider().interpret(req('Entferne Raumschiff von der Liste'))
    expect(r.kind).toBe('refuse'); if (r.kind === 'refuse') expect(r.text).toMatch(/nichts geändert/i)
  })
  it('Wert außerhalb des Schemas (100 kcal) wird verworfen', async () => {
    __setPluginForTests(mock(['{"type":"update_calorie_target","kcal":100}', '{"type":"update_calorie_target","kcal":100}']))
    expect(await new LocalModelIntentProvider().interpret(req('100 kcal'))).toEqual({ kind: 'none' })
  })
  it('Inferenzfehler (z. B. zu wenig RAM) wird als Fehler gemeldet, der Router läuft weiter', async () => {
    __setPluginForTests(mock([Object.assign(new Error('OOM'), { code: 'no_memory' })]))
    const r = await new IntentRouter([new LocalModelIntentProvider()]).route(req('x'))
    expect(r.result).toEqual({ kind: 'none' }); expect(r.tried[0].outcome).toBe('error')
  })
  it('Entladen nach Inaktivität: not_loaded → einmal nachladen und wiederholen', async () => {
    const m = mock(['{"type":"none"}', '{"type":"undo_last"}']); __setPluginForTests(m)
    const p = new LocalModelIntentProvider(); await p.interpret(req('a'))
    m.loaded = false                                                         // Plugin hat das Modell selbst freigegeben
    await p.interpret(req('b')); expect(m.calls.load).toBe(2)
  })
  it('Router: Regeln zuerst – das Modell wird bei erkannten Sätzen nicht befragt', async () => {
    const m = mock([]); __setPluginForTests(m)
    const r = await new IntentRouter([new RulesIntentProvider(), new LocalModelIntentProvider()]).route(req('Ich möchte heute 4.000 kcal essen.'))
    expect(r.providerId).toBe('rules-de'); expect(m.calls.generate).toBe(0)
  })
  it('Prompt enthält das feste Schema und das Rechenverbot', () => { expect(systemPrompt()).toMatch(/Rechne nie selbst/); expect(systemPrompt()).toMatch(/amount/) })
})

describe('Review-Nachbesserungen', () => {
  it('Entladen und danach wieder Laden funktioniert (Host wird erneuert, nicht „disposed“)', async () => {
    const m = mock(['{"type":"none"}', '{"type":"none"}']); __setPluginForTests(m)
    const p = new LocalModelIntentProvider(); await p.interpret(req('a'))
    await releaseHost(); expect(m.calls.unload).toBeGreaterThan(0)
    expect(await p.interpret(req('b'))).toEqual({ kind: 'none' }); expect(m.calls.generate).toBe(2)
  })
  it('Abbruch (Signal) liefert „keine Aktion“ statt Fehler/Fallback', async () => {
    const m = mock([]); __setPluginForTests(m)
    m.generate = (async () => { await new Promise(r => setTimeout(r, 30)); return { text: '{"type":"none"}', ms: 1 } }) as never
    const ctl = new AbortController(); const pr = new LocalModelIntentProvider().interpret({ ...req('x'), signal: ctl.signal })
    setTimeout(() => ctl.abort(), 5)
    expect(await pr).toEqual({ kind: 'none' }); expect(getHost().state).toBe('ready')
  })
  it('vom Modell erfundene Zahlen (nicht im Nutzertext) werden verworfen', async () => {
    __setPluginForTests(mock(['{"type":"update_calorie_target","kcal":1500,"scope":"permanent"}', '{"type":"update_calorie_target","kcal":1500,"scope":"permanent"}']))
    expect(await new LocalModelIntentProvider().interpret(req('Ich will abnehmen'))).toEqual({ kind: 'none' })
  })
  it('numbersGrounded: Ziffern, Tausenderpunkte und Zahlwörter', () => {
    expect(numbersGrounded({ type: 'update_calorie_target', kcal: 3000 }, 'Ich will 3.000 kcal')).toBe(true)
    expect(numbersGrounded({ type: 'update_calorie_target', kcal: 2600 }, 'Ich will 2600 kcal')).toBe(true)
    expect(numbersGrounded({ type: 'update_macros', protein_g: 150 }, 'Ich will 120 g Eiweiß')).toBe(false)
    expect(numbersGrounded({ type: 'update_calorie_target', delta_kcal: 300 }, 'erhöhe um dreihundert')).toBe(true)
    expect(numbersGrounded({ type: 'update_calorie_target', kcal: 3000 }, 'dreitausend Kalorien')).toBe(true)
  })
  it('Zahlen-Guard erkennt weitere Einheiten und Formulierungen', () => {
    for (const t of ['Etwa 450 Kilokalorien', '1 kg Mehl', '250 ml Milch', '2 EL Öl', '3 Stück', 'Kalorien: ca. 450', 'Das sind fünfhundert Kalorien']) expect(guardChatText(t).ok, t).toBe(false)
  })
})

describe('parseWithAmount', () => {
  it('Standard-JSON unverändert', () => { expect(parseWithAmount('{"type":"none"}')).toEqual({ ok: true, value: { type: 'none' } }) })
  it('amount nur bei update_shopping_list, gekürzt und bereinigt', () => {
    expect(parseWithAmount('```json\n{"type":"update_shopping_list","op":"add","name":"Milch","amount":"<b>1 l</b>"}\n```')).toMatchObject({ ok: true, amount: 'b 1 l /b' })
    expect(parseWithAmount('{"type":"update_macros","protein_g":100,"amount":"x"}').ok).toBe(false)
  })
})

describe('Gespräch: keine erfundenen Nährwerte', () => {
  it('Zahlen mit Nährwert-/Mengeneinheiten werden verworfen', () => {
    for (const t of ['Das hat etwa 450 kcal.', 'Iss 200 g Quark', 'ca. 12,5 g Eiweiß', '30 % Fett'])
      expect(guardChatText(t).ok).toBe(false)
    expect(guardChatText('Ein Linseneintopf mit Karotten ist eine gute Idee.')).toEqual({ ok: true, text: 'Ein Linseneintopf mit Karotten ist eine gute Idee.' })
    expect(guardChatText('   ').ok).toBe(false)
  })
  it('chatLocal gibt die geprüfte Antwort zurück und sendet nur Verlauf + Systemprompt an das Plugin', async () => {
    const m = mock(['Wie wäre es mit einem Gemüsecurry?']); __setPluginForTests(m)
    expect(await chatLocal([{ role: 'user', content: 'Was koche ich heute?' }])).toBe('Wie wäre es mit einem Gemüsecurry?')
    expect(m.lastMessages[0].role).toBe('system'); expect(m.lastMessages.length).toBe(2)
  })
  it('chatLocal ersetzt eine Antwort mit Nährwertzahlen durch den Hinweis auf die Engine', async () => {
    __setPluginForTests(mock(['Das sind 600 kcal.']))
    expect(await chatLocal([{ role: 'user', content: 'Kalorien?' }])).toMatch(/Ernährungs-Engine/)
  })
})

describe('Konfiguration', () => {
  it('Standard: deaktiviert, HTTPS-Quelle, Modelldatei separat (nicht in der APK)', () => {
    localStorage.clear(); const s = loadSettings()
    expect(s.enabled).toBe(false); expect(s.url.startsWith('https://')).toBe(true); expect(MODEL.file).toMatch(/\.litertlm$/)
  })
  it('weist unsichere Adressen und Unsinnswerte beim Laden zurück', () => {
    localStorage.setItem('james-local-model', JSON.stringify({ enabled: true, idleSeconds: 1, url: 'http://evil' }))
    const s = loadSettings(); expect(s.url).toBe(MODEL.defaultUrl); expect(s.idleSeconds).toBe(30)
    localStorage.setItem('james-local-model', 'kaputt'); expect(loadSettings().enabled).toBe(false)
  })
})

describe('Gerätebefund 0.13.1: Kontext zu klein, danach Dauersperre', () => {
  const eng = (m: string) => Object.assign(new Error(m), { code: 'inference_failed' })
  /** Wie die native Runtime: Prompt + Antwort müssen in den beim Laden gewählten Kontext passen (vorsichtig 2,5 Zeichen je Token). */
  const limited = (replies: string[]) => {
    const m = mock(replies); let ctx = 1024; const load = m.load, gen = m.generate
    m.load = async o => { ctx = o.maxTokens ?? 1024; return load(o) }
    m.generate = async o => { if (o.messages.reduce((n, x) => n + x.content.length, 0) / 2.5 + (o.maxTokens ?? 200) > ctx) throw eng('Input token ids are too long'); return gen(o) }
    return m
  }
  it('Aktions-Prompt und Gespräch passen in den geladenen Kontext', async () => {
    const m = limited(['{"type":"none"}', 'Quark mit Beeren und Haferflocken passt gut.']); __setPluginForTests(m)
    expect(await new LocalModelIntentProvider().interpret(req('Ich hätte gern etwas Leichtes'))).toEqual({ kind: 'none' })
    expect(await chatLocal([{ role: 'user', content: 'Was ist ein gutes Frühstück nach dem Sport' }])).toMatch(/Quark/)
  })
  it('auch mit vollem Verlauf (6 lange Nachrichten)', async () => {
    const m = limited(['Gern.']); __setPluginForTests(m)
    const h = Array.from({ length: 7 }, (_, i) => ({ role: (i % 2 ? 'assistant' : 'user') as 'user' | 'assistant', content: 'x'.repeat(900) }))
    expect(await chatLocal(h)).toBe('Gern.')
  })
  it('nach vielen Fehlern keine Dauersperre: die nächste Anfrage lädt frisch und antwortet', async () => {
    const m = mock([]); __setPluginForTests(m)
    for (let i = 0; i < 5; i++) { m.replies.push(eng('kaputt')); await expect(chatLocal([{ role: 'user', content: 'Hi' }])).rejects.toThrow(/kaputt/) }
    m.replies.push('Wieder da.')
    expect(await chatLocal([{ role: 'user', content: 'Hi' }])).toBe('Wieder da.')
  })
})

describe('QA 0.13.4: Gemma-Vorschlag reicht nie weiter als der Satz', () => {
  const J = '{"type":"set_slot_foods","slot":"fruehstueck","items":[{"food_name":"Ei","count":2}],"scope":"plan"}'
  const run = async (t: string) => { __setPluginForTests(mock([J])); return await new LocalModelIntentProvider().interpret(req(t)) as unknown as { kind: string; options?: { commands: { dates: string[] }[] }[] } }
  it('einzelner Tag → nur dieser Tag', async () => { const r = await run('Pack mir heute zwei Eier aufs Frühstück'); expect(r.options).toHaveLength(1); expect(r.options![0].commands[0].dates).toEqual([CASE_TODAY]) })
  it('Verneinung → keine Aktion', async () => { expect((await run('Pack mir täglich bloß nicht zwei Eier aufs Frühstück')).kind).toBe('none') })
  it('nach Stopp: „busy“ wird abgewartet, kein Modellfehler', async () => {
    const m = mock([Object.assign(new Error('beschäftigt'), { code: 'busy' }), 'Gern.']); __setPluginForTests(m)
    expect(await chatLocal([{ role: 'user', content: 'Hi' }])).toBe('Gern.'); expect(m.calls.load).toBe(1)
  })
})

describe('Gerätebefund 0.13.6: zu langsam, zu viel Speicher', () => {
  it('Fragen: nur ein Modelllauf (Aktions-Prompt entfällt), Aufträge weiterhin mit Absichtserkennung', async () => {
    const m = mock(['Quark mit Beeren passt gut.']); __setPluginForTests(m)
    expect(await new LocalModelIntentProvider().interpret(req('Was ist ein gutes Frühstück nach dem Sport?'))).toEqual({ kind: 'none' }); expect(m.calls.generate).toBe(0)
    await chatLocal([{ role: 'user', content: 'Was ist ein gutes Frühstück nach dem Sport?' }]); expect(m.calls.generate).toBe(1)
    for (const q of ['Wie gesund ist Quark', 'Warum brauche ich Eiweiß', 'Sind Eier gesund']) expect(isPureQuestion(q), q).toBe(true)
    for (const q of ['Kannst du das Frühstück tauschen?', 'Pack mir zwei Eier aufs Frühstück', 'Kann ich das Mittagessen tauschen', 'Welche Mahlzeit soll ich streichen']) expect(isPureQuestion(q), q).toBe(false)
  })
  it('GPU nur auf Wunsch; nach Absturz automatisch zurück auf CPU', async () => {
    const m = mock(['a', 'b']); const seen: unknown[] = [], load = m.load; let crashed = false
    m.load = async o => { seen.push(o.gpu); return { ...(await load(o)), gpuCrashed: crashed } }
    __setPluginForTests(m); await chatLocal([{ role: 'user', content: 'Hi' }]); expect(seen).toEqual([undefined])
    saveSettings({ ...loadSettings(), gpu: true }); await releaseHost(); crashed = true
    await chatLocal([{ role: 'user', content: 'Hi' }]); expect(seen).toEqual([undefined, true])
    expect(loadSettings().gpu ?? false).toBe(false)
  })
  it('abgeschnittener letzter Satz wird entfernt', async () => {
    __setPluginForTests(mock([`${'Quark mit Beeren schmeckt gut und ist schnell gemacht. '.repeat(8)}Dazu passt noch etwas`]))
    expect(await chatLocal([{ role: 'user', content: 'Hi' }])).toMatch(/gemacht\.$/)
  })
})

describe('Rollenfolge für das Gemma-Template (S23-Befund „Conversation roles must alternate“)', () => {
  const u = (c: string) => ({ role: 'user' as const, content: c }), a = (c: string) => ({ role: 'assistant' as const, content: c })
  const strict = (msgs: { role: string }[]) => { const r = msgs.filter(m => m.role !== 'system').map(m => m.role); if (r.some((x, i) => x !== (i % 2 ? 'assistant' : 'user')) || r.at(-1) !== 'user') throw Object.assign(new Error('Failed to apply template: Conversation roles must alternate'), { code: 'inference_failed' }) }
  it('jeder Verlauf beginnt und endet mit user und wechselt ab', () => {
    for (let n = 1; n <= 12; n++) { const h = Array.from({ length: n }, (_, i) => (i % 2 ? a(`a${i}`) : u(`u${i}`))); if (n % 2 === 0) h.push(u('neu')); strict(alternateRoles(h)); strict(alternateRoles([a('Hallo'), ...h.slice(1), u('x')])) }
    expect(alternateRoles([a('x')])).toEqual([])
  })
  it('langes Gespräch: chatLocal schickt dem Plugin nur gültige Verläufe', async () => {
    const m = mock(Array(8).fill('Trink regelmäßig Wasser und iss abwechslungsreich.')), gen = m.generate; m.generate = async x => { strict(x.messages); return gen(x) }
    __setPluginForTests(m)
    const h: { role: 'user' | 'assistant'; content: string }[] = []
    for (let i = 0; i < 6; i++) { h.push(u(`Frage ${i}`)); const r = await chatLocal(h.slice(-7)); expect(r).toMatch(/Wasser/); h.push(a(r)) }
  })
  it('nachgeplapperte Beispiel-Rückfrage „Was soll ich ändern?“ wird bei ausführlichen Sätzen verworfen', async () => {
    __setPluginForTests(mock(['{"type":"clarify","question":"Was soll ich ändern?"}']))
    expect((await new LocalModelIntentProvider().interpret(req('Als kleine Stärkung gibt es bei mir gleich etwas mit Beeren'))).kind).toBe('none')
  })
})
