/**
 * Nachprüfung bestätigter Planänderungen: „Übernommen“ darf nur erscheinen, wenn der Zustand NACH dem Commit die Wirkung
 * der Befehle tatsächlich enthält (Plan ausgelesen, nicht nur Engine-Rückgabe vertraut). Reine Funktion.
 */
import type { AppState } from '../domain/types'
import { findFood } from './actions'

type Cmd = Record<string, unknown> & { type?: string }
const day = (s: AppState, d: unknown) => s.plan?.days.find(x => x.date === d)

/** null = alle Wirkungen sichtbar; sonst konkrete Fehlerbeschreibung. */
export function verifyApplied(commands: unknown[], after: AppState): string | null {
  for (const raw of commands) {
    const c = raw as Cmd
    switch (c.type) {
      case 'add_meal': {
        const d = day(after, c.date)
        if (!d?.meals.some(m => m.slot === c.slot && m.recipeId === c.recipe_id)) return `Die Mahlzeit fehlt nach dem Speichern im Plan (${String(c.date)}).`
        break
      }
      case 'swap_meal': {
        const m = day(after, c.date)?.meals.find(x => x.id === c.meal_id)
        if (!m || m.recipeId !== c.recipe_id) return `Der Austausch ist nach dem Speichern nicht im Plan sichtbar (${String(c.date)}).`
        break
      }
      case 'remove_meal':
        if (day(after, c.date)?.meals.some(x => x.id === c.meal_id)) return `Die Mahlzeit steht nach dem Speichern noch im Plan (${String(c.date)}).`
        break
      case 'set_portion': {
        const m = day(after, c.date)?.meals.find(x => x.id === c.meal_id)
        if (!m || Math.abs(m.factor - Number(c.portion_factor)) > 0.06) return `Die Portion wurde nicht wie gewünscht gespeichert (${String(c.date)}).`
        break
      }
      case 'set_slot_foods': {
        const want = ((c.items as { food_name: string; grams?: number; count?: number }[]) ?? []).map(i => {
          const food = findFood(after.foods, i.food_name).food
          return { id: food?.id, grams: i.grams ?? (i.count !== undefined && food?.unit ? Math.round(i.count * food.unit.grams) : undefined) }
        })
        for (const dt of (c.dates as string[]) ?? []) {
          const ok = day(after, dt)?.meals.some(m => {
            if (m.slot !== c.slot) return false
            const r = after.recipes.find(x => x.id === m.recipeId)
            return !!r && r.id.startsWith('custom-slot-') && r.ingredients.length === want.length && want.every(x => x.id && r.ingredients.some(i => i.foodId === x.id && (x.grams === undefined || Math.abs(i.grams - x.grams) < 1)))
          })
          if (!ok) return `Am ${dt} fehlt die gewünschte Mahlzeit nach dem Speichern im Plan.`
        }
        break
      }
    }
  }
  return null
}
