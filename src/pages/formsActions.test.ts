import { describe, expect, it } from 'vitest'
import { CASE_TODAY, baseState } from '../ai/local/cases'
import { commit, undo } from '../ai/engine'
import { defaultState } from '../domain/defaults'

const T = CASE_TODAY
const run = (cmds: unknown[], s = baseState(), src: 'user' | 'assistant' = 'user') => commit(cmds, s, src, T)
const must = (r: ReturnType<typeof run>) => { if (!r.ok) throw new Error(r.reason); return r }

describe('Formulare → Action Engine (Ernährungsweise, Regeln, Öle, Allergien, Onboarding)', () => {
  it('set_diets {mode:set}: Ernährungsweise wechseln, Undo stellt wieder her', () => {
    const s = baseState(), r = must(run([{ type: 'set_diets', styles: ['vegetarisch'], mode: 'set' }], s))
    expect(r.state.prefs.styles).toEqual(['vegetarisch'])
    expect(undo(r.state)!.state.prefs.styles).toEqual(s.prefs.styles)
  })
  it('set_diets: leere Liste wird abgelehnt', () => { expect(run([{ type: 'set_diets', styles: [], mode: 'set' }]).ok).toBe(false) })

  it('set_custom_rule add/toggle/remove', () => {
    const rule = { id: 'rule-x', name: 'Kein Koriander', kind: 'exclude_term', value: 'Koriander', enabled: true }
    const a = must(run([{ type: 'set_custom_rule', op: 'add', rule }]))
    expect(a.state.prefs.customRules.map(r => r.id)).toContain('rule-x')
    const t = must(run([{ type: 'set_custom_rule', op: 'toggle', id: 'rule-x' }], a.state))
    expect(t.state.prefs.customRules.find(r => r.id === 'rule-x')!.enabled).toBe(false)
    const d = must(run([{ type: 'set_custom_rule', op: 'remove', id: 'rule-x' }], t.state))
    expect(d.state.prefs.customRules.some(r => r.id === 'rule-x')).toBe(false)
  })
  it('set_custom_rule: Fehlerfälle (ungültige Regel, doppelte ID, unbekannte ID)', () => {
    expect(run([{ type: 'set_custom_rule', op: 'add', rule: { id: 'x', name: '', kind: 'bogus', value: 1, enabled: true } }]).ok).toBe(false)
    const rule = { id: 'rule-y', name: 'A', kind: 'exclude_term', value: 'abc', enabled: true }
    const a = must(run([{ type: 'set_custom_rule', op: 'add', rule }]))
    expect(run([{ type: 'set_custom_rule', op: 'add', rule }], a.state).ok).toBe(false)
    expect(run([{ type: 'set_custom_rule', op: 'remove', id: 'gibt-es-nicht' }]).ok).toBe(false)
  })

  it('update_oil_preferences: setzen; unverändert → Fehler; Hauptöl null', () => {
    const r = must(run([{ type: 'update_oil_preferences', preferred: ['x'], excluded: [], main: null, warm: null, cold: null }]))
    expect(r.state.prefs.oils.preferred).toEqual(['x'])
    expect(run([{ type: 'update_oil_preferences', preferred: ['x'] }], r.state).ok).toBe(false)
    expect(run([{ type: 'update_oil_preferences', preferred: 'kein-array' }]).ok).toBe(false)
  })

  it('set_restriction / set_strict_traces / custom_exclusion (nur Nutzer)', () => {
    const a = must(run([{ type: 'set_restriction', allergen: 'gluten', severity: 'allergy' }]))
    expect(a.state.prefs.restrictions).toContainEqual({ allergen: 'gluten', severity: 'allergy' })
    const b = must(run([{ type: 'set_restriction', allergen: 'gluten', severity: null }], a.state))
    expect(b.state.prefs.restrictions.some(r => r.allergen === 'gluten')).toBe(false)
    expect(must(run([{ type: 'set_strict_traces', value: true }])).state.prefs.strictTraces).toBe(true)
    const c = must(run([{ type: 'custom_exclusion', op: 'add', term: 'Kürbis' }]))
    expect(c.state.prefs.customExclusions).toContain('Kürbis')
    expect(run([{ type: 'custom_exclusion', op: 'add', term: 'kürbis' }], c.state).ok).toBe(false)
    expect(must(run([{ type: 'custom_exclusion', op: 'remove', term: 'Kürbis' }], c.state)).state.prefs.customExclusions).not.toContain('Kürbis')
    expect(run([{ type: 'custom_exclusion', op: 'remove', term: 'nix' }]).ok).toBe(false)
  })
  it('ungültige Werte werden abgelehnt (Allergen unbekannt, Schweregrad ungültig, Ausschluss zu lang/leer)', () => {
    expect(run([{ type: 'set_restriction', allergen: 'pizza', severity: 'allergy' }]).ok).toBe(false)
    expect(run([{ type: 'set_restriction', allergen: 'gluten', severity: 'egal' }]).ok).toBe(false)
    expect(run([{ type: 'custom_exclusion', op: 'add', term: 'x'.repeat(61) }]).ok).toBe(false)
    expect(run([{ type: 'custom_exclusion', op: 'add', term: '' }]).ok).toBe(false)
  })
  it('KI-Quelle wird für Nur-Nutzer-Aktionen abgelehnt, ohne Zustandsänderung', () => {
    const s = baseState(), snap = JSON.stringify(s)
    for (const cmd of [
      { type: 'set_restriction', allergen: 'gluten', severity: 'allergy' }, { type: 'set_strict_traces', value: true },
      { type: 'custom_exclusion', op: 'add', term: 'Kürbis' }, { type: 'finish_onboarding' }, { type: 'update_user_profile', age: 40 },
    ]) {
      const r = run([cmd], s, 'assistant'); expect(r.ok, cmd.type).toBe(false)
      if (!r.ok) expect(r.reason).toContain('nur der Nutzer')
    }
    expect(JSON.stringify(s)).toBe(snap)
  })

  it('finish_onboarding: setzt onboarded; zweimal → Fehler', () => {
    const s = defaultState()
    const r = must(run([{ type: 'finish_onboarding' }], s))
    expect(r.state.onboarded).toBe(true)
    expect(run([{ type: 'finish_onboarding' }], r.state).ok).toBe(false)
  })

  it('Ersteinrichtung ohne Plan: update_user_profile über die Engine, ungültiger Wert abgelehnt', () => {
    const s = defaultState()
    const r = must(run([{ type: 'update_user_profile', age: 41, height_cm: 180, weight_kg: 82, sex: 'm' }], s))
    expect(r.state.profile).toMatchObject({ age: 41, heightCm: 180, weightKg: 82, sex: 'm' })
    expect(r.state.plan).toBeNull()
    expect(run([{ type: 'update_user_profile', age: 5 }], s).ok).toBe(false)
  })
})
