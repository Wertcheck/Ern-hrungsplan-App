import { describe, expect, it } from 'vitest'
import { CASE_TODAY, baseState } from './local/cases'
import { commit, evaluateBatch, undo } from './engine'
import { macroCommands, macroEnergy, profileCommands } from './profileCommands'

const T = CASE_TODAY

describe('profileCommands', () => {
  const s = baseState(), p = s.profile
  it('Zwischenmahlzeiten-Option wird als update_user_profile übergeben', () => { expect(profileCommands(p, { ...p, extraMeals: false })).toEqual([{ type: 'update_user_profile', extra_meals: false }]) })
  it('keine Änderung → keine Befehle', () => { expect(profileCommands(p, { ...p })).toEqual([]) })
  it('Stammdaten werden zu EINEM update_user_profile mit nur den geänderten Feldern', () => {
    expect(profileCommands(p, { ...p, weightKg: 81, persons: 2, mealCount: 4 })).toEqual([{ type: 'update_user_profile', weight_kg: 81, persons: 2, meal_count: 4 }])
  })
  it('Ziel, Aktivität und Zielgewicht sind eigene Befehle', () => {
    expect(profileCommands(p, { ...p, goal: 'aufbauen', activity: 'hoch', targetWeightKg: 75 })).toEqual([
      { type: 'update_nutrition_goal', goal: 'aufbauen' }, { type: 'update_activity_level', activity: 'hoch' }, { type: 'update_target_weight', kg: 75 }])
  })
  it('Kalorienziel: manuell geändert → dauerhaft; Wechsel auf automatisch → set_calorie_mode; Wechsel auf manuell → dauerhaft mit Wert', () => {
    expect(profileCommands(p, { ...p, kcalManual: 2500 })).toEqual([{ type: 'update_calorie_target', kcal: 2500, scope: 'permanent' }])
    expect(profileCommands(p, { ...p, kcalMode: 'auto' })).toEqual([{ type: 'set_calorie_mode', mode: 'auto' }])
    const auto = { ...p, kcalMode: 'auto' as const }
    expect(profileCommands(auto, { ...auto, kcalMode: 'manual', kcalManual: 2300 })).toEqual([{ type: 'update_calorie_target', kcal: 2300, scope: 'permanent' }])
    expect(profileCommands(auto, { ...auto })).toEqual([])
  })
  it('ein geleertes Zielgewicht erzeugt keinen Befehl', () => { expect(profileCommands({ ...p, targetWeightKg: 80 }, { ...p, targetWeightKg: undefined })).toEqual([]) })
  it('Ende-zu-Ende über die Engine: Vorschau ändert nichts, Commit aktualisiert Profil UND Plan, Undo stellt exakt wieder her', () => {
    const next = { ...p, persons: 2, mealCount: 4 as const, kcalManual: 2400 }, cmds = profileCommands(p, next), snap = JSON.stringify(s)
    const b = evaluateBatch(cmds, s, T); expect(b.ok, JSON.stringify(b.items.map(i => i.ev))).toBe(true); expect(JSON.stringify(s)).toBe(snap)
    const c = commit(cmds, s, 'user', T); if (!c.ok) throw new Error(c.reason)
    expect(c.state.profile).toMatchObject({ persons: 2, mealCount: 4, kcalMode: 'manual', kcalManual: 2400 }); expect(c.state.plan!.kcalTarget).toBe(2400); expect(c.state.changeLog.length).toBe(1)
    const u = undo(c.state); if (!u) throw new Error('kein Undo'); expect(u.state.profile).toEqual(s.profile); expect(u.state.plan!.kcalTarget).toBe(2200)
  })
  it('Wechsel auf „automatisch“ wird von der Engine ausgeführt und ist rückgängig machbar', () => {
    const cmds = profileCommands(p, { ...p, kcalMode: 'auto' }), c = commit(cmds, s, 'user', T); if (!c.ok) throw new Error(c.reason)
    expect(c.state.profile.kcalMode).toBe('auto'); const u = undo(c.state); expect(u?.state.profile.kcalMode).toBe('manual')
    expect(evaluateBatch(profileCommands({ ...p, kcalMode: 'auto' }, { ...p, kcalMode: 'auto' }), s, T).ok).toBe(true)
    expect(evaluateBatch([{ type: 'set_calorie_mode', mode: 'manual' }], s, T).ok).toBe(false) // bereits manuell
  })
  it('ungültige Werte werden von der Engine abgelehnt, nichts wird geändert', () => {
    const b = evaluateBatch(profileCommands(p, { ...p, weightKg: 5 }), s, T); expect(b.ok).toBe(false); expect(b.next).toBe(s)
  })
})

describe('macroCommands', () => {
  it('unverändert → nichts; Wert gesetzt → ein update_macros; alles leer → Zurücksetzen', () => {
    expect(macroCommands(undefined, {})).toEqual([]); expect(macroCommands({ proteinG: 180 }, { proteinG: 180 })).toEqual([])
    expect(macroCommands(undefined, { proteinG: 180.4 })).toEqual([{ type: 'update_macros', protein_g: 180 }])
    expect(macroCommands({ proteinG: 180, fatG: 70 }, {})).toEqual([{ type: 'update_macros', reset: true }])
  })
  it('einzelnen Wert entfernen = Zurücksetzen + übrige neu setzen (so arbeitet update_macros)', () => {
    expect(macroCommands({ proteinG: 180, fatG: 70 }, { proteinG: 180 })).toEqual([{ type: 'update_macros', reset: true }, { type: 'update_macros', protein_g: 180 }])
  })
  it('Nachkommastellen im gespeicherten Stand erzeugen keine Scheinänderung', () => { expect(macroCommands({ proteinG: 150.5 }, { proteinG: 150.5 })).toEqual([]) })
  it('Energie 4/4/9', () => { expect(macroEnergy({ proteinG: 100, carbsG: 200, fatG: 50 })).toBe(100 * 4 + 200 * 4 + 50 * 9); expect(macroEnergy({})).toBe(0) })
  it('Ende-zu-Ende: Protein 180 g aktualisiert Plan-Makroanteile; Entfernen einzelner Werte funktioniert; Undo', () => {
    const s = baseState(), c1 = commit(macroCommands(undefined, { proteinG: 180, fatG: 70 }), s, 'user', T); if (!c1.ok) throw new Error(c1.reason)
    expect(c1.state.profile.macroGoals).toEqual({ proteinG: 180, fatG: 70 }); expect(c1.state.plan!.macroShare).toBeDefined(); expect(c1.state.plan!.macroShare).not.toEqual(s.plan!.macroShare)
    const c2 = commit(macroCommands(c1.state.profile.macroGoals, { proteinG: 180 }), c1.state, 'user', T); if (!c2.ok) throw new Error(c2.reason)
    expect(c2.state.profile.macroGoals).toEqual({ proteinG: 180 })
    const c3 = commit(macroCommands(c2.state.profile.macroGoals, {}), c2.state, 'user', T); if (!c3.ok) throw new Error(c3.reason)
    expect(c3.state.profile.macroGoals).toBeUndefined()
    const u = undo(c1.state); expect(u?.state.profile.macroGoals).toBeUndefined()
  })
  it('Engine lehnt unplausible Makroziele ab (Energie > 125 % des Ziels)', () => {
    expect(evaluateBatch(macroCommands(undefined, { proteinG: 300, carbsG: 400, fatG: 150 }), baseState(), T).ok).toBe(false)
  })
})
