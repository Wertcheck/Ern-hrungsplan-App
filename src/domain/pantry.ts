/**
 * Kühlschrank/Vorrat: deterministische Zuordnung von Rezepten zu vorhandenen Lebensmitteln.
 * Keine KI, keine geschätzten Mengen: gezählt wird nur, ob ein Lebensmittel vorhanden ist (nicht wie viel).
 * Öle und Gewürze gelten als Grundausstattung und zählen weder als „vorhanden“ noch als „fehlend“.
 */
import type { Food, Ingredient, Recipe } from './types'
import { OIL_COLD, OIL_WARM } from './types'

export interface PantryMatch {
  recipe: Recipe
  /** Hauptzutaten (ohne Öle/Gewürze), die im Kühlschrank sind */
  have: Ingredient[]
  /** Hauptzutaten, die fehlen */
  missing: Ingredient[]
  /** Anteil vorhandener Hauptzutaten (0–1) */
  coverage: number
}

const STAPLE = new Set(['oele', 'gewuerze'])
export const isStaple = (f: Food | undefined): boolean => !f || STAPLE.has(f.category)

export function matchRecipes(recipes: Recipe[], foods: Map<string, Food>, pantry: string[], opts: { minHave?: number } = {}): PantryMatch[] {
  const have = new Set(pantry)
  const minHave = opts.minHave ?? 1
  const out: PantryMatch[] = []
  for (const recipe of recipes) {
    const main = recipe.ingredients.filter(i => i.foodId !== OIL_WARM && i.foodId !== OIL_COLD && !isStaple(foods.get(i.foodId)))
    if (!main.length) continue
    const h = main.filter(i => have.has(i.foodId)), m = main.filter(i => !have.has(i.foodId))
    if (h.length < minHave) continue
    out.push({ recipe, have: h, missing: m, coverage: h.length / main.length })
  }
  return out.sort((a, b) => b.coverage - a.coverage || a.missing.length - b.missing.length || a.recipe.name.localeCompare(b.recipe.name, 'de'))
}

/** Engine-Aktionen, die fehlende Zutaten auf die Einkaufsliste setzen (Mengen = Rezeptmengen in Gramm je Portion × Personen). */
export function missingToShoppingActions(match: PantryMatch, foods: Map<string, Food>, persons: number): { type: 'update_shopping_list'; op: 'add'; name: string; amount: string }[] {
  return match.missing.flatMap(i => {
    const f = foods.get(i.foodId)
    return f ? [{ type: 'update_shopping_list' as const, op: 'add' as const, name: f.name, amount: `${Math.round(i.grams * persons)} g` }] : []
  })
}
