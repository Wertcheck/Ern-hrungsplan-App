/**
 * Ziel „Lokale KI als Ernährungsberater“: freie deutsche Sätze → (simulierte) Gemma-JSON-Ausgabe → Auflösung → ECHTE Action Engine
 * (Vorschau/Bestätigung/Änderungsprotokoll/Undo). Das Modell selbst läuft in der Cloud nicht (kein Gerät) – getestet wird alles danach.
 */
import { describe, expect, it, vi } from 'vitest'
import { CASE_TODAY, baseState } from '../local/cases'
import { parseModelOutput, resolveLlmAction, type Resolved } from '../local/llmAction'
import { commit, evaluateBatch, undo } from '../engine'
import { localAnswer } from '../local'
import { parseCommands } from '../nlu'
import { analyzePlan, buildContext } from '../../domain/planner'
import { kcalTarget } from '../../domain/nutrition'
import { fileNameForUrl, loadSettings, MODEL } from './config'
import type { AppState } from '../../domain/types'

const mem = new Map<string, string>()
vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v) }, removeItem: (k: string) => { mem.delete(k) }, clear: () => mem.clear(), key: () => null, length: 0 })
const T = CASE_TODAY
const base = baseState()
const res = (a: object, s: AppState = base): Resolved => { const p = parseModelOutput(JSON.stringify(a)); if (!p.ok) throw new Error(p.error); return resolveLlmAction(p.value, s, T) }
const EGG = 'Ich möchte zum Frühstück jeden Tag mindestens zwei Eier essen. Bitte trage das in meinen Essensplan ein.'

describe('Beispiel 1: Eier zum Frühstück (wiederkehrende Präferenz)', () => {
  it('ohne Zeitraum: Rückfrage mit zwei Optionen, jede Option besteht aus add_meal-Befehlen mit Eier-Rezepten', () => {
    const r = res({ type: 'ensure_food_in_slot', food_name: 'Eier', slot: 'fruehstueck' })
    expect(r.kind).toBe('clarify'); if (r.kind !== 'clarify') return
    expect(r.question).toMatch(/Zeitraum/)
    expect(r.options.map(o => o.label.replace(/ \(.*/, ''))).toEqual(['Nächste 7 Tage', 'Ganzer Plan'])
    for (const o of r.options) expect(o.commands.every(c => c.type === 'add_meal' && c.slot === 'fruehstueck')).toBe(true)
  })
  it('mit Zeitraum: Vorschau (evaluateBatch) → Bestätigung ändert den Plan → Undo stellt ihn wieder her', () => {
    const r = res({ type: 'ensure_food_in_slot', food_name: 'Eier', slot: 'fruehstueck', scope: 'week' })
    // genau ein Eier-Frühstücksrezept ODER Auswahl – beides ist ein gültiger, bestätigungspflichtiger Ablauf
    const cmds = r.kind === 'commands' ? r.commands : r.kind === 'clarify' ? r.options[0].commands : []
    expect(cmds.length).toBeGreaterThan(0)
    const ev = evaluateBatch(cmds, base, T); expect(ev.ok, JSON.stringify(ev.items.map(i => i.ev))).toBe(true)
    const before = JSON.stringify(base.plan)
    const c = commit(cmds, base, 'user', T); expect(c.ok).toBe(true); if (!c.ok) return
    expect(JSON.stringify(c.state.plan)).not.toBe(before)
    const eggRecipes = new Set(base.recipes.filter(x => x.ingredients.some(i => i.foodId === 'ei')).map(x => x.id))
    const days = c.state.plan!.days.filter(d => d.date >= T && d.date <= '2026-11-22')
    expect(days.every(d => d.meals.some(m => m.slot === 'fruehstueck' && eggRecipes.has(m.recipeId)))).toBe(true)
    const u = undo(c.state); expect(u).not.toBeNull(); expect(JSON.stringify(u!.state.plan)).toBe(before)
  })
  it('unbekanntes Lebensmittel oder fehlendes Rezept → Rückfrage, keine Änderung', () => {
    expect(res({ type: 'ensure_food_in_slot', food_name: 'Drachenfrucht-Elixier', slot: 'fruehstueck', scope: 'plan' }).kind).toBe('clarify')
    const noPlan = { ...base, plan: null } as AppState
    expect(res({ type: 'ensure_food_in_slot', food_name: 'Eier', slot: 'fruehstueck', scope: 'plan' }, noPlan).kind).toBe('clarify')
  })
  it('auch OHNE Modell: die Regel-Erkennung versteht den Originalsatz → Zeitraum-Rückfrage, dann Engine-Befehle', () => {
    const r = parseCommands(EGG, { state: base, today: T } as never)
    expect(r.kind).toBe('clarify'); if (r.kind !== 'clarify') return
    expect(r.options.length).toBe(2)
    const ev = evaluateBatch(r.options[0].commands, base, T); expect(ev.ok).toBe(true)
  })
})

describe('Weitere Beispielsätze', () => {
  it('„Ersetze das Mittagessen durch eine proteinreiche Alternative.“ → eiweißreiche Tauschoptionen (swap_meal) über die Engine', () => {
    const r = res({ type: 'swap_meal_request', slot: 'mittag', focus: 'protein' })
    expect(r.kind).toBe('clarify'); if (r.kind !== 'clarify') return
    expect(r.options.length).toBeGreaterThan(0)
    const ev = evaluateBatch(r.options[0].commands, base, T); expect(ev.ok).toBe(true)
    expect(r.options[0].commands[0].type).toBe('swap_meal')
  })
  it('„Plane mir morgen fünf vegetarische Mahlzeiten.“ → Ernährungsweise vegetarisch gilt dauerhaft: Rückfrage statt stiller Änderung', () => {
    const r = res({ type: 'set_diets', styles: ['vegetarisch'], mode: 'add', day_offset: 1 })
    expect(r.kind).toBe('clarify')
  })
  it('„Wie viel Eiweiß habe ich diese Woche gegessen?“ / „Welche Zutaten fehlen …?“ ändern nie den Zustand (Antwort kommt aus der Engine, nicht vom Modell)', () => {
    const cx = buildContext(base.foods, base.recipes, base.prefs), an = base.plan ? analyzePlan(base.plan, cx, 4) : null
    for (const q of ['Wie viel Eiweiß habe ich diese Woche gegessen?', 'Welche Zutaten fehlen mir für meinen Plan?']) {
      const a = localAnswer(q, base, cx, an, kcalTarget(base.profile), T)
      expect(a.text.length).toBeGreaterThan(10); expect(a.proposals).toEqual([])
    }
  })
})

describe('Modelldatei: CPU/GPU-Variante statt NPU-Datei', () => {
  it('Standard ist keine SoC-/NPU-Datei und die Endung bleibt erhalten', () => {
    expect(MODEL.file).not.toMatch(/sm\d{4}/i); expect(MODEL.file).toMatch(/\.(litertlm|task)$/)
    expect(loadSettings().file).toBe(MODEL.file)
    expect(fileNameForUrl('https://example.org/x/Gemma3-1B-IT_q4_block128_ekv1280.task')).toBe('Gemma3-1B-IT_q4_block128_ekv1280.task')
    expect(fileNameForUrl('https://example.org/x/evil.exe')).toBe(MODEL.file)
    expect(fileNameForUrl('kein url')).toBe(MODEL.file)
  })
})

describe('Mengen: „2 Eier und 200 g Hackfleisch“ zum Frühstück (set_slot_foods über die Engine)', () => {
  const TXT = 'Ich möchte In meinem Plan zum Frühstück immer 2 Eier und 200 G Hackfleisch essen. Bitte anpassen für jeden Tag'
  it('Regel-Erkennung: beide Lebensmittel mit Menge, Zeitraum-Rückfrage', () => {
    const r = parseCommands(TXT, { state: base, today: T } as never)
    expect(r.kind).toBe('clarify'); if (r.kind !== 'clarify') return
    const c = r.options[1].commands[0] as { type: string; items: { food_name: string; grams?: number; count?: number }[]; dates: string[] }
    expect(c.type).toBe('set_slot_foods')
    expect(c.items).toEqual([{ food_name: 'Hühnerei', count: 2 }, { food_name: expect.stringMatching(/hackfleisch/i), grams: 200 }])
    expect(c.dates.length).toBe(base.plan!.days.filter(d => d.date >= T).length)
  })
  it('Engine: Rezept mit den Mengen wird angelegt, JEDER Tag hat das Frühstück, Nährwerte von der Engine, Undo stellt alles her', () => {
    const r = parseCommands(TXT, { state: base, today: T } as never) as { options: { commands: Record<string, unknown>[] }[] }
    const cmds = r.options[1].commands
    const ev = evaluateBatch(cmds, base, T); expect(ev.ok, JSON.stringify(ev.items.map(i => i.ev))).toBe(true)
    const prev = (ev.items[0].ev as { preview: { lines: string[] } }).preview.lines.join(' ')
    expect(prev).toMatch(/Berechnet von der Engine/)
    const before = JSON.stringify(base)
    const c = commit(cmds, base, 'user', T); expect(c.ok).toBe(true); if (!c.ok) return
    const rec = c.state.recipes.find(x => x.id.startsWith('custom-slot-fruehstueck'))!
    expect(rec.ingredients.map(i => i.grams).sort((a, b) => a - b)[1]).toBe(200)
    for (const d of c.state.plan!.days.filter(x => x.date >= T)) expect(d.meals.some(m => m.slot === 'fruehstueck' && m.recipeId === rec.id)).toBe(true)
    const u = undo(c.state); expect(u).not.toBeNull(); expect(JSON.stringify({ ...u!.state, changeLog: base.changeLog })).toBe(before.replace(/"changeLog":\[[^\]]*\]/, '"changeLog":' + JSON.stringify(base.changeLog)))
  })
  it('unbekanntes Lebensmittel / fehlende Stückangabe / absurde Menge → Rückfrage bzw. Engine-Ablehnung, kein Zustand', () => {
    const d = base.plan!.days.map(x => x.date)
    expect(res({ type: 'set_slot_foods', slot: 'fruehstueck', items: [{ food_name: 'Einhornfleisch', grams: 100 }], scope: 'plan' }).kind).toBe('clarify')
    const cmd = { type: 'set_slot_foods', slot: 'fruehstueck', items: [{ food_name: 'Hühnerei', grams: 100000 }], dates: d.slice(0, 1) }
    expect(evaluateBatch([cmd], base, T).ok).toBe(false)
    expect(evaluateBatch([{ type: 'set_slot_foods', slot: 'fruehstueck', items: [{ food_name: 'Hühnerei' }], dates: d.slice(0, 1) }], base, T).ok).toBe(false)
  })
})
