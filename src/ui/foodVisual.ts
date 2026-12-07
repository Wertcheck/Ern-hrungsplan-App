import type { Food, Recipe } from '../domain/types'

/** Symbol je Lebensmittel (Schlüsselwörter, erster Treffer gewinnt). Es sind Zutaten-Symbole, keine Gerichtsfotos. */
/** Wortanfang (Umlaute/ß zählen als Buchstaben): „reis“ trifft Reis/Reisnudeln, nicht Preiselbeeren. */
const W = (src: string) => new RegExp(`(?<![a-zäöüß])(?:${src})`, 'i')
const RULES: [RegExp, string][] = [
  [W('kokos'), '🥥'], [W('[a-zäöüß]*drink|[a-zäöüß]*milch'), '🥛'], [W('süßkartoffel'), '🍠'], [W('kartoffel'), '🥔'], [W('melone'), '🍈'], [W('tofu|sojadrink|sojabohne'), '🫘'],
  [W('hähnchen|huhn|pute'), '🍗'], [W('rind|steak|hack'), '🥩'], [W('schwein|schinken|speck'), '🥓'], [W('lachs|forelle|dorsch|kabeljau|thunfisch|sardine|fisch'), '🐟'], [W('garnele'), '🦐'],
  [W('(hühner)?ei(er|gelb|klar|weiß)?(?![a-zäöüß])'), '🥚'], [W('skyr|joghurt|quark|frischkäse|sahne'), '🥛'], [W('feta|parmesan|gouda|käse'), '🧀'],
  [W('hafer|hirse|quinoa|buchweizen'), '🌾'], [W('reis'), '🍚'], [W('nudel'), '🍝'], [W('roggen|brot'), '🍞'],
  [W('linse|kichererbse|bohne|erbse'), '🫘'],
  [W('walnuss|walnüsse|mandel|haselnuss|haselnüsse|macadamia|nuss|nüsse|pistazie|erdnuss|erdnüsse'), '🥜'], [W('chia|lein|sonnenblumen|kürbiskern'), '🌱'],
  [W('blaubeere|himbeere|erdbeere|beere'), '🫐'], [W('apfel(?!essig)'), '🍎'], [W('birne'), '🍐'], [W('banane'), '🍌'], [W('mango'), '🥭'], [W('kiwi'), '🥝'], [W('zitrone'), '🍋'], [W('rosine'), '🍇'], [W('avocado'), '🥑'],
  [W('tomate|passata'), '🍅'], [W('gurke|zucchini'), '🥒'], [W('paprika(?!pulver)'), '🫑'], [W('brokkoli|blumenkohl'), '🥦'],
  [W('karotte'), '🥕'], [W('zwiebel|knoblauch'), '🧅'], [W('champignon|pilz'), '🍄'], [W('aubergine'), '🍆'], [W('kürbis(?!kern)'), '🎃'],
  [W('oliven'), '🫒'], [W('honig|ahorn'), '🍯'],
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
