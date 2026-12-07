import type { Food, Recipe } from '../domain/types'

/** Symbol je Lebensmittel (Schlüsselwörter, erster Treffer gewinnt). Es sind Zutaten-Symbole, keine Gerichtsfotos. */
const RULES: [RegExp, string][] = [
  [/hähnchen|huhn|pute/i, '🍗'], [/rind|steak|hack/i, '🥩'], [/schwein|schinken|speck/i, '🥓'], [/lachs|forelle|dorsch|kabeljau|thunfisch|sardine|fisch/i, '🐟'], [/garnele/i, '🦐'],
  [/ei\b|hühnerei/i, '🥚'], [/skyr|joghurt|quark|frischkäse|sahne/i, '🥛'], [/feta|parmesan|gouda|käse/i, '🧀'],
  [/hafer(flocken)?$|haferflocken|hirse|quinoa|buchweizen/i, '🌾'], [/reis/i, '🍚'], [/nudel/i, '🍝'], [/brot/i, '🍞'],
  [/linse|kichererbse|bohne|erbse/i, '🫘'], [/tofu/i, '🧈'], [/drink|milch/i, '🥛'],
  [/walnuss|mandel|haselnuss|macadamia|nuss/i, '🥜'], [/chia|lein|sonnenblumen|kürbiskern/i, '🌱'], [/erdnuss/i, '🥜'],
  [/blaubeere|himbeere|erdbeere|beere/i, '🫐'], [/apfel/i, '🍎'], [/birne/i, '🍐'], [/banane/i, '🍌'], [/mango/i, '🥭'], [/kiwi/i, '🥝'], [/zitrone/i, '🍋'], [/rosine/i, '🍇'], [/avocado/i, '🥑'],
  [/tomate|passata/i, '🍅'], [/gurke/i, '🥒'], [/paprika/i, '🫑'], [/brokkoli|blumenkohl|zucchini|lauch|fenchel|spargel|spinat|rucola|feldsalat/i, '🥦'],
  [/karotte/i, '🥕'], [/kartoffel/i, '🥔'], [/süßkartoffel/i, '🍠'], [/zwiebel|knoblauch/i, '🧅'], [/champignon|pilz/i, '🍄'], [/aubergine/i, '🍆'], [/kürbis/i, '🎃'], [/rote bete/i, '🫜'],
  [/kokos/i, '🥥'], [/oliven/i, '🫒'], [/honig|ahorn/i, '🍯'],
]
const BY_CATEGORY: Record<string, string> = { gemuese: '🥬', obst: '🍎', fleisch: '🍗', fisch: '🐟', milch: '🥛', getreide: '🌾', nuesse: '🥜', sonstige: '🍽️', getraenke: '🥛' }
/** Zutaten, die ein Gericht nicht prägen (Würze, Öl, Brühe …). */
const MINOR = /öl\b|essig|sojasauce|brühe|tomatenmark|kurkuma|zimt|kreuzkümmel|paprikapulver|basilikum|petersilie|schnittlauch|ingwer|honig|ahorn|zitrone|knoblauch|zwiebel/i

export const foodEmoji = (f: Pick<Food, 'name' | 'category'>): string => RULES.find(([re]) => re.test(f.name))?.[1] ?? BY_CATEGORY[f.category] ?? '🍽️'

/** Bis zu drei verschiedene Symbole der mengenmäßig größten Hauptzutaten eines Rezepts samt Namen (für Beschriftung). */
export function recipeVisual(r: Recipe, foods: Map<string, Food>): { emoji: string[]; names: string[]; cat: string } {
  const rows = r.ingredients.map(i => ({ f: foods.get(i.foodId), g: i.grams })).filter((x): x is { f: Food; g: number } => !!x.f && x.f.category !== 'oele' && x.f.category !== 'gewuerze' && !MINOR.test(x.f.name))
    .sort((a, b) => b.g - a.g)
  const emoji: string[] = [], names: string[] = []
  for (const { f } of rows) { const e = foodEmoji(f); if (emoji.includes(e)) continue; emoji.push(e); names.push(f.name.replace(/\s*\(.*\)/, '')); if (emoji.length === 3) break }
  return { emoji: emoji.length ? emoji : ['🍽️'], names, cat: rows[0]?.f.category ?? 'sonstige' }
}
