/**
 * Nachprüfung bestätigter Planänderungen: „Übernommen“ darf nur erscheinen, wenn der Zustand NACH dem Commit die Wirkung
 * der Befehle tatsächlich enthält (Plan ausgelesen, nicht nur Engine-Rückgabe vertraut). Reine Funktion.
 */
import type { AppState } from '../domain/types'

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
        const dates = (c.dates as string[]) ?? []
        const ids = new Set((c.items as { food_name: string }[]).map(i => i.food_name.toLowerCase()))
        for (const dt of dates) {
          const d = day(after, dt)
          const ok = d?.meals.some(m => m.slot === c.slot && after.recipes.find(r => r.id === m.recipeId)?.id.startsWith('custom-slot-') && ids.size > 0)
          if (!ok) return `Am ${dt} fehlt die gewünschte Mahlzeit nach dem Speichern im Plan.`
        }
        break
      }
    }
  }
  return null
}
