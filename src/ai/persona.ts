/**
 * Zentrale Persona des Beraters – gilt für den regelbasierten Fallback UND für Gemma (Chat-Systemprompt).
 * Nur Sprache/Verhalten; fachliche Zahlen kommen ausschließlich aus der Ernährungs-Engine.
 */
import { isTolerated } from '../domain/rules'
import type { Allergen, AppState } from '../domain/types'
import { ALLERGEN_LABEL, SLOT_LABEL, STYLE_LABEL } from '../domain/types'
import { dayTotals, type PlanContext } from '../domain/planner'

/** „Frühstück, 2× Snack, Mittagessen“ – mehrfach vorkommende Arten mit Anzahl, damit Zahl und Aufzählung zusammenpassen. */
const slotList = (labels: string[]) => [...new Set(labels)].map(l => { const n = labels.filter(x => x === l).length; return n > 1 ? `${n}× ${l}` : l }).join(', ')
export const PERSONA_NAME = 'dein persönlicher digitaler Ernährungsberater von James Nutrition'

/** Verhaltensregeln für Sprachmodelle (kurz halten: kleiner Kontext). */
export const PERSONA_PROMPT = `Du bist der persönliche digitale Ernährungsberater in der App James Nutrition: freundlich, natürlich, motivierend und kompetent. Sprich Deutsch, duze den Nutzer, antworte kurz (höchstens 3 Sätze) und konkret, stelle bei Unklarheit eine Rückfrage. Keine Diagnosen, keine Therapie, keine Gesundheitsversprechen; bei Beschwerden verweise auf Ärztin/Arzt.`

/** Fakten für das lokale Modell (bleiben auf dem Gerät, ohne Zahlen): heutige Mahlzeiten, Ernährungsweise, Vorlieben, Ausschlüsse. */
export function modelFacts(state: AppState, ctx: PlanContext, today: string): string {
  const clean = (n: string) => n.replace(/^[^:]{3,14}: /, '').replace(/\d+(?:[.,]\d+)?\s*(?:×|%|(?:x|g|ml|l)(?![a-zäöü]))?/gi, '').replace(/\s+/g, ' ').trim().slice(0, 40)
  const foods = (ids: string[], n: number) => ids.map(i => ctx.foods.get(i)?.name).filter(Boolean).slice(0, n).join(', ')
  const day = state.plan?.days.find(d => d.date === today), p = state.prefs, out: string[] = []
  if (day) out.push(`Heute im Plan: ${day.meals.map(m => `${SLOT_LABEL[m.slot]} = ${clean(ctx.recipes.get(m.recipeId)?.name ?? '?')}`).join('; ')}.`)
  if (p.styles.length) out.push(`Ernährungsweise: ${p.styles.map(x => STYLE_LABEL[x]).join(', ')}.`)
  const goal = { reduzieren: 'abnehmen', halten: 'Gewicht halten', aufbauen: 'Muskeln aufbauen', ausgewogen: 'ausgewogen essen' }[state.profile.goal]; if (goal) out.push(`Ziel: ${goal}.`)
  const fav = foods([...p.favoriteFoods, ...p.preferredFoods], 5); if (fav) out.push(`Mag: ${fav}.`)
  const no = [...p.restrictions.map(r => ALLERGEN_LABEL[r.allergen]), ...p.customExclusions.slice(0, 5), foods(p.excludedFoods, 5)].filter(Boolean).join(', '); const tol = foods([...new Set((p.tolerated ?? []).filter(t => isTolerated(t.foodId, t.allergen, p)).map(t => t.foodId))], 5); if (no) out.unshift(`NIE vorschlagen: ${no}.${tol ? ` Erlaubte Ausnahme: ${tol}.` : ''}`)
  return out.join(' ').slice(0, 600)
}
const DAIRY = /milch|joghurt|jogurt|quark|käse|sahne|skyr|kefir|mozzarella|feta|parmesan|ricotta|schmand|cheddar|camembert|gouda|mascarpone|(?<!nuss|mandel|kokos|sonnen)creme|(?<!kakao|erdnuss|mandel|nuss|kokos|shea)butter(?!nu[sß])|molke|whey|pudding|tzatziki|zaziki|burrata|emmentaler/
const NUTS = /(?<!erd|kokos|muskat|ge|butter)n(?:uss|üss)|mandel|cashew|pistazie|macadamia|pekan|nutella|marzipan|nougat|studentenfutter|pesto|walnuss|(?<!ge)nuss(?:mus|creme)/
const EGGS = /^(ei|eier|eiern|eis?gelb|eiklar|eiweiß?pulver)$|^eier(?!n?$)|(?:hühner|wachtel|rühr|spiegel|frühstücks|bio|freiland|brat|oster|land|straußen)ei(?:er|ern|s)?$|omelett|eigelb|pfannkuchen|^mayo|carbonara|quiche|aioli|waffel/
const FISH = /fisch|lachs|forelle|kabeljau|hering|makrele|matjes|sushi|sardine|sardelle|dorsch|seelachs|zander|anchovis|pangasius|surimi|tilapia|kaviar/
const SEAFOOD = /garnele|shrimp|krabbe|hummer|muschel|scampi|meeresfr|^(?:fluss|taschen)?krebs(?:e|en|fleisch|suppe|schw[aä]nz\w*)?$|auster|languste|prawn|calamar|tintenfisch/
const MEAT = /(?<!frucht|kokos)fleisch(?!tomate)|^kalb|truthahn|bolognese|frikadelle|hackepeter|hähnchen|hühnchen|hühner(?!ei)|huhn|geflügel|(?<!com)pute(?!r)|^enten?(?:brust|keule)?$|gulasch|schnitzel|gelatine|chorizo|rind(?!en?$)|schwein|lamm|schinken|wurst|speck|salami|steak|hack(?!e|t)|gehacktes$|bacon/
/** Alltagswörter je Allergen (bewusst großzügig: lieber ein Hinweis zu viel als einer zu wenig; keine vollständige Liste). */
const COMMON: Partial<Record<Allergen, RegExp>> = {
  fruktose: /[aä]pfel|birne|honig(?!melone)|mango|traube|dattel|rosine|feige|agave|sirup|trockenobst|smoothie|saft$/,
  laktose: DAIRY, milch: DAIRY, nuesse: NUTS, erdnuesse: /erdnuss|erdnüss/, soja: /soja|tofu|tempeh|edamame|miso/, eier: EGGS, fisch: FISH, schalentiere: SEAFOOD,
  gluten: /(?<!buch)weizen|dinkel|roggen|gerste|couscous|bulgur|seitan|brot|brötchen|toast|(?<!reis|mais|linsen|glas|kichererbsen|zucchini|konjak)nudel|pasta|spaghetti|pizza|baguette|spätzle|grieß|lasagne|müsli|(?<!mandel|reis|mais|kokos|kartoffel)mehl|knödel|kuchen|wrap|tortilla|bier$|^hafer|croissant|keks|semmel|gnocchi|porridge|sojasauce|sojasoße|panier|filo|blätterteig/,
}
const PLANT_MILK = /^(pflanzen|hafer|mandel|soja|reis|kokos|erbsen|cashew)(milch|joghurt|jogurt|drink|sahne|creme)|^(kokosnuss|erdnussbutter|mandelbutter|nuss(mus|butter))/
/** Näherungsprüfung einer freien Modellantwort: genannte Lebensmittel, die laut Profil (Allergien, Ausschlüsse, Ernährungsweise) nicht passen. */
export function forbiddenMentions(reply: string, state: AppState): string[] {
  const p = state.prefs, hit = new Map<string, string>()
  // „ohne Milch“, „keine Haselnüsse oder Mandeln“, „verzichte auf die Nüsse“ sind keine Empfehlung
  const base = reply.toLowerCase().replace(/(?<![a-zäöüß])(ohne|keine?n?|statt|meide|vermeide|verzichte auf)\s+(?:(?:die|der|den|das)\s+)?[a-zäöüß]+(?:\s+oder\s+[a-zäöüß]+)*/g, ' ')
    .replace(/(?<![a-zäöüß])auf\s+[a-zäöüß]+(?:\s+(?:und|oder)\s+[a-zäöüß]+)?\s+(?:besser |lieber )?verzichte\w*(?![^.!?]*(?<![a-zäöüß])nicht(?![a-zäöüß]))/g, ' ')
    .replace(/(?<![a-zäöüß])[a-zäöüß]+\s+(?:solltest|musst|kannst)\s+du\s+(?:besser |lieber |unbedingt )?(?:ver)?meiden/g, ' ')
    .replace(/[a-zäöüß]*(?:nuss|milch|ei|soja|fisch)frei[a-zäöüß]*/g, ' ')
  const words = (free: RegExp | null) => (free ? base.replace(free, ' ') : base).split(/[^a-zäöüß]+/).filter(w => w.length > 1)
  const add = (ws: string[], rx: RegExp, skip?: RegExp) => { for (const w of ws) if (rx.test(w) && !skip?.test(w)) hit.set(w, w[0].toUpperCase() + w.slice(1)) }
  const VEG = /(?:vegane?[nrs]?|pflanzliche?[nrs]?)\s+[a-zäöüß]+/g
  for (const { allergen: a } of p.restrictions) {
    const free = a === 'laktose' ? /(?:vegane?[nrs]?|pflanzliche?[nrs]?|laktosefreie?[nrs]?)\s+[a-zäöüß]+|laktosefrei[a-zäöüß]*/g : a === 'gluten' ? /glutenfreie?[nrs]?\s+[a-zäöüß]+|reisnudel[a-zäöüß]*/g : a === 'milch' || a === 'eier' ? VEG : null
    const okWords = new Set(state.foods.filter(f => isTolerated(f.id, a, p)).map(f => f.name.split(/[\s,(/]+/)[0].toLowerCase()))
    const own = (r: RegExp | null) => words(r).filter(w => !okWords.has(w))
    if (COMMON[a]) add(own(free), COMMON[a]!, a === 'laktose' || a === 'milch' ? PLANT_MILK : undefined)
    // Lebensmittel der Datenbank mit diesem Allergen (z. B. „Hühnerei“, „Apfel“ bei Fruktose) – ergänzt die Wortliste
    const said = new Set(own(free).filter(w => w.length >= 4 && !PLANT_MILK.test(w)))
    for (const f of state.foods) { const w = f.name.split(/[\s,(/]+/)[0].toLowerCase(); if (said.has(w) && f.allergens.includes(a)) hit.set(w, w[0].toUpperCase() + w.slice(1)) }
    add(words(free), new RegExp(`^${ALLERGEN_LABEL[a].toLowerCase()}$`))
  }
  const veg = words(VEG)
  if (p.styles.some(x => x === 'vegan' || x === 'vegetarisch')) for (const rx of [MEAT, FISH, SEAFOOD]) add(veg, rx)
  if (p.styles.includes('pescetarisch')) add(veg, MEAT)
  if (p.styles.includes('vegan')) { add(veg, DAIRY, PLANT_MILK); add(veg, EGGS); add(veg, /^honig(?!melone)/) }
  // Eigene Ausschlüsse wörtlich (Wortstamm), auch wenn kein passendes Lebensmittel in der Datenbank steht
  for (const term of p.customExclusions) {
    const q = term.toLowerCase().trim(), stem = q.length > 4 ? q.replace(/(en|n|e|s)$/, '') : q
    if (stem.length < 2) continue
    if (/\s/.test(q)) { if (base.includes(q)) hit.set(q, term.trim()); continue }
    if (/^eie?r?n?$/.test(q)) { add(words(null), EGGS); continue }
    // Ausnahmen, damit „Kohl“ nicht „Kohlenhydrate“ und „Reis“ nicht „Preise“ trifft
    const same = (w: string) => stem.length < 4 ? w === stem : w.includes(stem) || w.replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').includes(stem.replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u'))
    for (const w of words(null)) if (same(w) && !(/^(reis|kohl|lauch|nuss|nüsse)$/.test(q) && /^(genuss|genüss|muskat|kohlen(hydr|s)|reisen?$|preis|kreis|beweis|knoblauch)/.test(w))) hit.set(w, w[0].toUpperCase() + w.slice(1))
  }
  const all = new Set(words(null))
  for (const id of [...p.excludedFoods, ...p.oils.excluded]) { const w = state.foods.find(f => f.id === id)?.name.split(/[\s,(/]+/)[0].toLowerCase(); if (w && w.length >= 3 && all.has(w)) hit.set(w, w[0].toUpperCase() + w.slice(1)) }
  return [...hit.values()].slice(0, 5)
}

const fold = (s: string) => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()

export type TalkKind = 'greeting' | 'farewell' | 'thanks' | 'how' | 'who' | 'can' | 'plan_can' | 'ai' | 'good' | 'bad' | 'praise' | 'sorry'
/** Bausteine sozialer Sätze. Ein Satz gilt nur als Gespräch, wenn er VOLLSTÄNDIG daraus besteht – jedes andere Wort (Lebensmittel, Zahl, Auftrag) gehört Regeln oder Modell. */
const YOU = '(?: denn| eigentlich| heute| so| gerade)*'
const PARTS: [TalkKind | null, RegExp][] = ([
  ['plan_can', `was (?:alles )?(?:kannst|koenntest) du(?: fuer mich| mir| alles| so)* (?:planen|einplanen)|(?:kannst|koenntest) du (?:fuer mich|mir)(?: etwas| was)? planen`],
  ['can', `was (?:alles )?(?:kannst|koenntest|kann) du(?: eigentlich| fuer mich| alles| so| denn)*(?: tun| machen)?|(?:wobei|womit) (?:kannst|koenntest) du(?: mir| mich)?(?: alles| so)* (?:helfen|unterstuetzen)|wie (?:kannst|koenntest) du (?:mir|mich)(?: denn)? (?:helfen|unterstuetzen)|(?:kannst|koenntest|wuerdest) du (?:mir|mich)(?: bitte| mal| kurz)*(?: bei (?:meiner|der) ernaehrung| beim abnehmen| bei meinen zielen| beim essen)? (?:helfen|weiterhelfen|unterstuetzen)|hilfst du mir|hilf mir|ich brauche (?:mal |bitte |deine )*hilfe|welche funktionen (?:hast du|gibt es)|was sind deine (?:aufgaben|funktionen)`],
  ['ai', `bist du(?: denn| eigentlich)? (?:eine? )?(?:echte?r? |richtige?r? )?(?:ki|kuenstliche intelligenz|mensch|roboter|bot|chatbot|computer|person|programm|echt)|(?:sprech|schreib|rede|chatte)e? ich(?: hier)? mit (?:einem|einer) (?:echten )?(?:ki|menschen?|roboter|bot|computer|person)`],
  ['who', `wer bist du${YOU}|wer sind sie|bist du james|was bist du${YOU}|wie heisst du${YOU}|wie ist dein name|hast du einen namen|stell(?:e)? dich(?: mir)?(?: bitte| doch| mal| kurz)* vor|(?:kannst|koenntest) du dich(?: bitte| mal| kurz)* vorstellen|erzaehl(?:e)?(?: mir)?(?: bitte| mal| etwas| was)* ueber dich`],
  ['how', `wie geht(?: es|s)?(?: es)? (?:dir|ihnen)${YOU}|wie gehts(?: dir)?${YOU}|wie geht s(?: dir)?${YOU}|wie laeufts(?: bei dir)?|wie laeuft es(?: bei dir)?|alles (?:gut|klar|ok|okay|fit)(?: bei dir)|na wie gehts|was geht(?: ab)?|und dir|und (?:wie geht es )?dir selbst`],
  ['bad', `(?:mir geht(?: es|s| s) |ich fuehle mich )(?:heute |leider |gerade |im moment )*(?:nicht (?:so |sehr |besonders )?(?:gut|toll)|schlecht|mies|schlapp|muede|bescheiden)|ich bin (?:heute |leider |gerade |so |echt |total |sehr )*(?:muede|schlapp|gestresst|erschoepft|unmotiviert|traurig|frustriert|kaputt)|(?:heute )?(?:leider )?nicht (?:so )?gut|ich habe (?:heute |leider )*schlecht geschlafen`],
  ['good', `(?:mir geht(?: es|s| s) |ich fuehle mich )(?:heute |auch |sehr |echt |richtig |ganz |wieder )*(?:gut|super|prima|toll|bestens|ok|okay|fit)|ich bin (?:heute |auch |sehr |echt |richtig )*(?:gut drauf|motiviert|zufrieden|gluecklich|fit)|alles (?:gut|bestens|super)|(?:auch )?gut und (?:dir|selbst)`],
  ['sorry', `(?:entschuldigung|entschuldige|sorry|tut mir leid|verzeihung)(?: bitte)?`],
  ['praise', `(?:das |du )(?:ist |war |bist |hast |machst )(?:du )?(?:das )?(?:wirklich |echt |sehr |richtig |so |ganz )*(?:gut|super|toll|klasse|prima|spitze|hilfreich|nett|lieb|freundlich|cool)(?: gemacht| geholfen| erklaert)?|gut gemacht|gute arbeit|(?:sehr )?hilfreich|ich mag dich|(?:du hast|das hat) mir (?:sehr |echt |wirklich )?(?:weiter)?geholfen|freut mich|schoen dich kennenzulernen|(?:sehr )?(?:cool|genial|wunderbar|grossartig)`],
  ['thanks', `(?:(?:ok|okay|super|top|toll|prima|perfekt|klasse|alles klar|gut|ja|nein|sehr gut|schon gut) )?(?:(?:ich )?danke? (?:dir|euch)|(?:vielen |besten |herzlichen |tausend |recht herzlichen )?(?:lieben )?dank|dankeschoen|danke(?: schoen| sehr| vielmals)?|merci|thx|lieben dank)(?: dir| euch)?(?: vielmals)?(?: der nachfrage)?(?: (?:fuer|fuers) (?:die |deine |den |deinen |das |dein |alles |schnelle |tolle |gute |super |nette )*(?:hilfe|unterstuetzung|tipps?|antwort(?:en)?|info(?:s)?|erklaerung|muehe|rat|vorschlag|vorschlaege|helfen|zuhoeren|alles)| dass du mir (?:hilfst|geholfen hast))?|ich bin dir dankbar`],
  ['farewell', `tschuess(?:i)?|tschau|ciao|bye(?: bye)?|auf wiedersehen|mach s? ?gut|machs gut|bis (?:spaeter|bald|dann|morgen|nachher|zum naechsten mal|gleich|die tage)|gute nacht|schlaf gut|(?:ich )?(?:wuensche dir )?(?:noch )?(?:einen )?schoene[nrs]? (?:abend|tag|nachmittag|feierabend|wochenende|sonntag)(?: noch)?(?: dir)?|das (?:war es|wars|war s)(?: fuer heute| erstmal| schon)?|ich (?:muss|gehe)(?: jetzt| dann)? (?:los|weg|schlafen|ins bett)|wir (?:sehen|hoeren|lesen) uns`],
  ['greeting', `hallo(?:chen)?|hi|hey|hej|na|moin(?: moin)?|servus|gruess (?:gott|dich)|guten (?:morgen|tag|abend|mittag)|mahlzeit|gude|huhu|hallihallo|tach|schoen(?:en)? (?:guten )?(?:morgen|tag)|ich bin (?:wieder )?da|bist du (?:da|wach)|da bin ich(?: wieder)?|jemand da`],
  [null, `james|berater|coach|zusammen|du|dir|euch|dir auch|ebenfalls|auch|gleichfalls|und|aber|also|dann|noch|nochmal|erstmal|sehr|bitte|ja|ok|okay|super|top|toll|prima|perfekt|klasse|gut|schoen|lieber?|mein|fuer heute|heute|jetzt|mal|schon|wieder|allerseits|ach|oh|so`],
] as [TalkKind | null, string][]).map(([k, x]) => [k, new RegExp(`^(?:${x})(?= |$)`)])
const RANK: TalkKind[] = ['plan_can', 'can', 'ai', 'who', 'bad', 'how', 'good', 'praise', 'thanks', 'sorry', 'farewell', 'greeting']
function composed(t: string): TalkKind | null {
  if (t.split(' ').length > 16) return null
  const kinds = new Set<TalkKind>()
  for (let rest = t; rest;) {
    // längster passender Baustein zuerst, damit „gut“ nicht „gut gemacht“ verdeckt
    let best = 0, kind: TalkKind | null = null
    for (const [k, rx] of PARTS) { const n = rest.match(rx)?.[0].length ?? 0; if (n > best) { best = n; kind = k } }
    if (!best) return null
    if (kind) kinds.add(kind)
    rest = rest.slice(best).trim()
  }
  return RANK.find(k => kinds.has(k)) ?? null
}
/** Erkennt NUR kurze, rein soziale Eingaben (≤ 9 Wörter). Alles mit Ernährungsinhalt bleibt unberührt. */
export function talkKind(text: string): TalkKind | null {
  const t = fold(text).replace(/^(?:hallo|hi|hey|moin|servus|guten (?:morgen|tag|abend))(?: james)? (?=was kannst|wobei|wie kannst|kannst du|wer bist)/, '')
  if (!t || t.split(' ').length > 9) return null
  if (/^(kannst du mir (bitte )?(mal )?helfen|ich brauche (deine )?hilfe|hilf mir( bitte)?)$/.test(t)) return 'can'
  if (/^(was kannst du (fuer mich )?(alles )?(planen|einplanen)|was kann ich (mit dir )?(alles )?planen)$/.test(t)) return 'plan_can'
  if (/^(was kannst du( fuer mich)?( alles)?( tun| machen)?|wobei kannst du (mir )?helfen|wie kannst du mir helfen|was kann ich dich fragen|was machst du( so)?)$/.test(t)) return 'can'
  // Soziale Eingaben: führende Floskel + höchstens 3 weitere Wörter ohne Ziffern (sonst steckt ein Auftrag dahinter)
  const FLUFF = new Set(['zusammen', 'james', 'berater', 'coach', 'beraterin', 'dir', 'euch', 'ihnen', 'allerseits', 'schoen', 'sehr', 'nochmal', 'dann', 'auch', 'ebenfalls', 'dir', 'dafuer', 'dass', 'du', 'da', 'bist'])
  const lead = (rx: RegExp): boolean => { const m = t.match(rx); if (!m) return false; const rest = t.slice(m[0].length).trim().split(' ').filter(Boolean); return rest.length <= 3 && rest.every(w => FLUFF.has(w)) }
  if (lead(/^(danke|dankeschoen|vielen dank|besten dank|merci|danke dir|danke schoen|super danke|top danke)\b/) || /^(super|top|prima|perfekt|klasse|toll)( danke)?$/.test(t)) return 'thanks'
  if (lead(/^(tschuess|tschau|ciao|bis (spaeter|bald|morgen|dann)|auf wiedersehen|gute nacht|machs gut|bye)\b/)) return 'farewell'
  if (lead(/^(hallo|hi|hey|moin|servus|gruess gott|guten (morgen|tag|abend)|gude|huhu|hallihallo)\b/)) return 'greeting'
  // „Ist das gut?“/„Das war gut?“ fragen nach einer Bewertung – kein Lob
  const k = composed(fold(text)); return k && /\?\s*$/.test(text) && /^(praise|good|bad|sorry)$/.test(k) ? null : k
}

/** Reine Zustimmung oder Ablehnung („Ja danke“, „Ok“, „Passt“) – keine Bestätigung einer Vorschau. */
export function ackKind(text: string): 'yes' | 'no' | null {
  if (/\?\s*$/.test(text)) return null
  const t = fold(text), rest = '(?: (?:danke|vielen|besten|lieben|dank|bitte|gern|gerne|das|ist|klingt|so|passt|mach|machen|wir|ok|okay|gut|super|prima|toll|perfekt|genau|klar|sehr|dir|dann|es))*$'
  if (new RegExp(`^(?:(?:danke|super|gut|ok|okay) )?(?:ja|jap|jawohl|jo|ok|okay|passt|genau|gern|gerne|einverstanden|mach das|in ordnung|alles klar|klar|verstanden|stimmt|richtig)${rest}`).test(t)) return 'yes'
  return /^(?:nein|nee|noe|lieber nicht)(?: (?:danke|lieber|nicht|jetzt|doch))*$/.test(t) ? 'no' : null
}

export const ACK_CARD = { yes: 'Noch ist nichts geändert. Tippe bitte bei der passenden Karte oben auf „Bestätigen“, dann übernehme ich es.', no: 'In Ordnung, es bleibt alles, wie es ist. Sag mir gern, was ich stattdessen vorschlagen soll.' }
const ACK_TEXT = { yes: 'Alles klar! Womit machen wir weiter? Du kannst zum Beispiel „Was gibt es heute?“ fragen oder „Tausche das Mittagessen“ sagen.', no: 'Kein Problem. Sag einfach Bescheid, wenn du etwas brauchst.' }
export const ackText = (k: 'yes' | 'no') => ACK_TEXT[k]
/**
 * Worauf antwortet „Ja“/„Nein“? Offene Karte der letzten Nachricht → Gemma-Nachricht → ältere offene Karte im jüngeren Verlauf → nichts Offenes.
 * Der eigene Hinweis (ACK_CARD) zählt nicht als Nachricht, damit ein zweites „Ja“ nicht wie eine Übernahme wirkt.
 */
export function ackTarget(chat: AppState['ai']['chat']): 'card' | 'model' | null {
  const said = chat.filter(m => m.role === 'assistant' && m.content !== ACK_CARD.yes && m.content !== ACK_CARD.no), last = said[said.length - 1]
  const open = (m: typeof last) => !!m?.actions?.some(a => a.status === 'pending')
  if (open(last)) return 'card'
  if (last && !last.error && (/^Gemma/.test(last.model ?? '') || (!!last.provider && last.provider !== 'local'))) return 'model'
  return said.slice(-6).some(open) ? 'card' : null
}

const part = (h: number) => (h < 5 ? 'Hallo' : h < 11 ? 'Guten Morgen' : h < 17 ? 'Guten Tag' : 'Guten Abend')

/** Freundliche, kontextbezogene Antwort ohne technische Hinweise. */
export function smallTalk(text: string, state: AppState, ctx: PlanContext, today: string, now: Date = new Date()): { text: string } | null {
  const k = talkKind(text); if (!k) return null
  const day = state.plan?.days.find(d => d.date === today)
  const ctxLine = day ? ` Für heute stehen ${day.meals.length} Mahlzeiten (${slotList(day.meals.map(m => SLOT_LABEL[m.slot]))}) mit etwa ${Math.round(dayTotals(day, ctx).kcal)} kcal im Plan.` : state.plan ? '' : ' Du hast noch keinen Plan – ich erstelle dir gern einen.'
  const CAN = 'Ich kann zum Beispiel:\n• deinen Essensplan erstellen und anpassen („Plane 7 Tage“, „Tausche das Mittagessen“, „Zum Frühstück täglich 2 Eier und 200 g Hackfleisch“)\n• Kalorien- und Makroziele, Ernährungsweisen und Nährstoffe erklären\n• Einkaufsliste und Kühlschrank verwalten („Setze Milch auf die Einkaufsliste“)\n• deinen Fortschritt auswerten („Wie läuft mein Fortschritt?“)\nGrößere Änderungen zeige ich dir vorher als Vorschau und warte auf deine Bestätigung; Änderungen kannst du rückgängig machen.'
  switch (k) {
    case 'greeting': return { text: `${part(now.getHours())}! Schön, dass du da bist – ich bin ${PERSONA_NAME}.${ctxLine} Wobei soll ich dir heute helfen?` }
    case 'farewell': return { text: now.getHours() >= 21 || /nacht/.test(fold(text)) ? 'Gute Nacht und gut erholen! Morgen machen wir mit deinem Plan weiter.' : 'Bis bald! Gutes Gelingen mit deinem Plan – ich bin da, wenn du etwas brauchst.' }
    case 'thanks': return { text: 'Sehr gern! Sag einfach Bescheid, wenn ich noch etwas am Plan anpassen oder erklären soll.' }
    case 'how': return { text: `Mir geht es gut, danke der Nachfrage – ich bin startklar für deinen Plan.${ctxLine} Und wie läuft es bei dir?` }
    case 'ai': return { text: `Ich bin kein Mensch, sondern ${PERSONA_NAME}. Vieles beantworte ich nach festen Regeln, freie Fragen übernimmt eine KI direkt auf deinem Gerät, wenn sie eingerichtet ist. Kalorien und Nährwerte berechnet immer die App selbst.` }
    case 'good': return { text: `Das freut mich!${ctxLine} Wollen wir etwas daran anpassen, oder hast du eine Frage?` }
    case 'bad': return { text: 'Das tut mir leid. Wir können es heute einfach halten: Ich tausche dir gern eine Mahlzeit gegen etwas Schnelles – sag zum Beispiel „Tausche das Abendessen“. Bei anhaltenden Beschwerden sprich bitte mit deiner Ärztin oder deinem Arzt.' }
    case 'praise': return { text: 'Das freut mich, danke! Wenn du möchtest, machen wir gleich mit deinem Plan weiter.' }
    case 'sorry': return { text: 'Kein Problem! Womit machen wir weiter?' }
    case 'who': return { text: `Ich bin ${PERSONA_NAME}. Ich kenne dein Profil, deine Ernährungsweise und deinen Essensplan und helfe dir, deine Ziele zu erreichen. Die Nährwerte berechnet dabei immer die Ernährungs-Engine der App, nicht ich.` }
    case 'can': return { text: `Gern! Als ${PERSONA_NAME} unterstütze ich dich bei deinen Ernährungszielen.\n${CAN}` }
    case 'plan_can': return { text: `Ich kann dir einen Plan für 1–31 Tage erstellen und danach einzelne Mahlzeiten ändern.${ctxLine}\nDabei beachte ich deine Ernährungsweise, Vorlieben und Unverträglichkeiten. Beispiele:\n• „Plane 7 Tage ab Montag“\n• „Zum Frühstück täglich 2 Eier“\n• „Tausche das Mittagessen morgen gegen etwas Eiweißreiches“\n• „Heute 2.500 kcal“\nWas möchtest du?` }
  }
}
