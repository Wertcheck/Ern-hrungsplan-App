/**
 * Übersetzt Änderungen in Profil-Formularen in Action-Engine-Befehle (AP6). Formulare schreiben den Zustand nie direkt, sondern erzeugen
 * Befehle, die wie Chat-/Sprachbefehle validiert, mit Vorschau bestätigt, protokolliert und rückgängig gemacht werden können.
 * Reine Funktionen (ohne React/DOM) – einzeln testbar.
 */
import type { MacroGoals, Profile } from '../domain/types'

export type EngineCommand = Record<string, unknown> & { type: string }

export function profileCommands(prev: Profile, next: Profile): EngineCommand[] {
  const cmds: EngineCommand[] = []
  const up: EngineCommand = { type: 'update_user_profile' }
  if (next.age !== prev.age) up.age = next.age
  if (next.heightCm !== prev.heightCm) up.height_cm = next.heightCm
  if (next.weightKg !== prev.weightKg) up.weight_kg = next.weightKg
  if (next.sex !== prev.sex) up.sex = next.sex
  if (next.persons !== prev.persons) up.persons = next.persons
  if (next.mealCount !== prev.mealCount) up.meal_count = next.mealCount
  if (JSON.stringify(next.skipMeals ?? []) !== JSON.stringify(prev.skipMeals ?? [])) up.skip_meals = next.skipMeals ?? []
  if (JSON.stringify(next.fasting ?? null) !== JSON.stringify(prev.fasting ?? null)) up.fasting = next.fasting ?? null
  if ((next.extraMeals !== false) !== (prev.extraMeals !== false)) up.extra_meals = next.extraMeals !== false
  if (Object.keys(up).length > 1) cmds.push(up)
  if (next.goal !== prev.goal) cmds.push({ type: 'update_nutrition_goal', goal: next.goal })
  if (next.activity !== prev.activity) cmds.push({ type: 'update_activity_level', activity: next.activity })
  // Ein gelöschtes Zielgewicht lässt sich über die Engine nicht „leeren“; leere Eingabe bedeutet deshalb: unverändert.
  if (next.targetWeightKg !== undefined && Number.isFinite(next.targetWeightKg) && next.targetWeightKg !== prev.targetWeightKg) cmds.push({ type: 'update_target_weight', kg: next.targetWeightKg })
  if (next.kcalMode === 'manual') {
    if (prev.kcalMode !== 'manual' || next.kcalManual !== prev.kcalManual) cmds.push({ type: 'update_calorie_target', kcal: next.kcalManual, scope: 'permanent' })
  } else if (prev.kcalMode === 'manual') cmds.push({ type: 'set_calorie_mode', mode: 'auto' })
  return cmds
}

export interface MacroDraft { proteinG?: number; carbsG?: number; fatG?: number }
const grams = (x: number | undefined) => (x !== undefined && Number.isFinite(x) ? Math.round(x) : undefined)

/** Makroziele in Gramm. Einzelne Werte zu entfernen geht nur über „zurücksetzen“ + Neusetzen der übrigen (so verhält sich `update_macros`). */
export function macroCommands(prev: MacroGoals | undefined, next: MacroDraft): EngineCommand[] {
  const n = { p: grams(next.proteinG), c: grams(next.carbsG), f: grams(next.fatG) }
  const o = { p: grams(prev?.proteinG), c: grams(prev?.carbsG), f: grams(prev?.fatG) } // gerundet wie der Entwurf (Chat/Cloud können Nachkommastellen setzen)
  if (n.p === o.p && n.c === o.c && n.f === o.f) return []
  const anyNew = n.p !== undefined || n.c !== undefined || n.f !== undefined
  const hadAny = o.p !== undefined || o.c !== undefined || o.f !== undefined
  if (!anyNew) return [{ type: 'update_macros', reset: true }]
  const set: EngineCommand = { type: 'update_macros', ...(n.p !== undefined ? { protein_g: n.p } : {}), ...(n.c !== undefined ? { carbs_g: n.c } : {}), ...(n.f !== undefined ? { fat_g: n.f } : {}) }
  const removed = (o.p !== undefined && n.p === undefined) || (o.c !== undefined && n.c === undefined) || (o.f !== undefined && n.f === undefined)
  return removed && hadAny ? [{ type: 'update_macros', reset: true }, set] : [set]
}

/** Energie aus Makrogrammen (4/4/9 kcal pro g) – nur für die Anzeige im Formular; verbindlich rechnet die Engine. */
export const macroEnergy = (d: MacroDraft): number => (grams(d.proteinG) ?? 0) * 4 + (grams(d.carbsG) ?? 0) * 4 + (grams(d.fatG) ?? 0) * 9
