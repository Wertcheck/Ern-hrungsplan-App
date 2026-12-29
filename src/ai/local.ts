/**
 * Lokaler Berater: beantwortet einfache Fragen deterministisch aus der Ernährungs-Engine – ohne KI, ohne Netz.
 * Alle Zahlen stammen aus der Engine. Vorschläge laufen über denselben Validierungspfad wie KI-Aktionen.
 */
import type { AppState, MealSlot } from '../domain/types'
import { SLOT_LABEL, STYLE_LABEL } from '../domain/types'
import { alternativesFor, dayTotals, type PlanAnalysis, type PlanContext } from '../domain/planner'
import { mealMacros, estimateKcal, macroShares } from '../domain/nutrition'
import { allDiets } from '../domain/diets'
import { analyzeGaps } from '../domain/nutrients'
import { macroTarget, recipeViolation } from '../domain/rules'
import { matchRecipes } from '../domain/pantry'
import type { Proposal } from './types'
import { fastingNowText, fastingText } from '../domain/fasting'
import { catalogInfo } from './catalogInfo'
import { smallTalk } from './persona'
import { fold as nfold, parseWhen } from './nlu'

export interface LocalAnswer { text: string; proposals: Proposal[]; /** true: nur die allgemeine Rückfallantwort (nichts Passendes gefunden) */ fallback?: boolean }
const has = (t: string, rx: RegExp) => rx.test(t.toLowerCase())
const SLOT_WORDS: [RegExp, MealSlot][] = [[/frühstück|fruehstueck/, 'fruehstueck'], [/mittag/, 'mittag'], [/abend/, 'abend'], [/snack|zwischenmahlzeit/, 'snack']]

export const HELP_TEXT = 'Ich bin dein persönlicher digitaler Ernährungsberater von James Nutrition und kann: Kalorien- und Makroziele erklären, Ernährungsweisen erläutern, Nährstoffbilanz zusammenfassen, Alternativen für eine Mahlzeit vorschlagen (z. B. „Tausche das Mittagessen heute“) und die Einkaufsliste zusammenfassen. Freie Fragen und Rezeptideen beantwortet das lokale Sprachmodell (Einstellungen › Lokale KI), wenn es geladen ist.'

/** Kurze, kontextbezogene Rückfallantwort (statt der langen Standarderklärung); die ausführliche Hilfe gibt es nur auf Nachfrage. */
export function fallbackText(mode?: { kind: 'local' | 'cloud' | 'error'; reason: string }): string {
  const why = mode?.kind === 'error' ? `Die Cloud-KI ist gerade nicht verfügbar (${mode.reason}).` : 'Freie Fragen beantwortet das lokale Sprachmodell (Einstellungen › Lokale KI), wenn es geladen ist.'
  return `Dazu habe ich gerade keine passende Antwort. ${why} Gern helfe ich dir zum Beispiel hiermit: „Tausche das Mittagessen“, „Was fehlt im Plan?“ oder „Wie läuft mein Fortschritt?“. Mit „Hilfe“ liste ich alles auf.`
}

const DAYW = 'heute|morgen|ubermorgen|gestern|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag'
const SLOTW = 'fruhstuck|mittags?|mittagessen|abends?|abendessen|snacks?|zwischenmahlzeit(?:en)?'
/** Nur Sätze, die ausschließlich aus diesen Wörtern bestehen, sind reine Plan-Fragen – jedes andere Wort (Befehl, Zusatzwunsch, Kühlschrank …) gehört Regeln oder Sprachmodell. */
const PLAN_WORD = new RegExp(`^(?:wie|sieht|sehen|alles|meinen|speiseplan|nachsten|kommenden|diesen|aus|zeig|zeige|mir|bitte|heutiges|meine|die|was|welche|welches|mahlzeit|mahlzeiten|gericht|gerichte|gibt|gibts|es|esse|ich|steht|stehen|koche|kommt|ist|sind|geplant|habe|denn|eigentlich|bitte|am|an|zum|zu|zur|im|in|auf|dem|den|der|das|meinem|mein|plan|essensplan|essen|und|als|beim|fur|${DAYW}|${SLOTW}|januar|februar|marz|april|mai|juni|juli|august|september|oktober|november|dezember|\\d{1,2}\\.(?:\\d{1,2}\\.?)?)$`)
/** Kurze Rückfragen im Gespräch: „Was gibt es noch?“, „Und morgen?“, „Und zum Abendessen?“ */
const MORE_Q = /^(und )?(was (gibt es|gibts|esse ich|steht|kommt|habe ich)( (heute|morgen|da|denn|sonst))* (noch|danach|sonst|sonst noch)( (heute|morgen|zu essen|auf dem plan|im plan))*|was (noch|sonst|danach)|sonst noch( was| etwas)?)$/
const AND_Q = new RegExp(`^und (?:was (?:gibt es |esse ich )?)?(?:(?:zum|zu|am|als|beim) )?(?:${DAYW}|${SLOTW}|\\d{1,2}\\.\\d{1,2}\\.?)(?: (?:zum |am )?(?:${DAYW}|${SLOTW}))?$`)
const slotsIn = (f: string): MealSlot[] => ([[/fruhstuck/, 'fruehstueck'], [/mittag/, 'mittag'], [/abend/, 'abend'], [/snack|zwischenmahlzeit/, 'snack']] as [RegExp, MealSlot][]).filter(([rx]) => rx.test(f)).map(([, x]) => x)
const isPlanQ = (f: string) => /^(was|welche|welches|wie sieht|wie sehen|zeige?)\b/.test(f) && f.split(' ').every(w => PLAN_WORD.test(w)) && /\b(sieht|sehen|zeige?|gibt|gibts|esse|steht|stehen|koche|kommt|ist|sind|habe)\b/.test(f)
  && (slotsIn(f).length > 0 || new RegExp(`\\b(?:${DAYW}|plan|essensplan|speiseplan|meine mahlzeiten|essen|geplant)\\b|\\d\\.`).test(f))
  // „Zeig mir Gerichte für das Abendessen“, „Welche Snacks gibt es“: Wunsch nach Ideen, keine Plan-Frage
  && !(/^(zeige?|welche)\b.*\b(gerichte?|snacks?)\b/.test(f) && !new RegExp(`\\b(?:${DAYW}|mein\\w*|speiseplan|essensplan|plan|geplant|habe|esse|steht|stehen)\\b|\\d\\.`).test(f))
/** Satzzeichen weg, Punkte in Datumsangaben („20.11.“) bleiben. */
const plainQ = (t: string, today: string) => nfold(t).replace(/[?!,;]+/g, ' ').replace(/(?<!\d)\.+/g, ' ').replace(/\bheute (morgen|fruh)\b/g, 'heute').replace(/\bmorgen fruh\b(?! zum)/g, 'morgen fruhstuck').replace(/\bmorgen fruh\b/g, 'morgen').replace(/\s+/g, ' ').trim()
  // „Freitag, den 27.11.“ und „heute, Montag“ meinen einen Tag
  .replace(/\b(?:montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag) (?:de[nm] )?(?=\d{1,2}\.)/g, '')
  .replace(/\b(heute|morgen|ubermorgen) (montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag)\b/g, (x, d: string, w: string) => { const p = parseWhen(d, today); return ['sonntag', 'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag'][new Date((p.date ?? today) + 'T00:00:00Z').getUTCDay()] === w ? d : x })

/** Reine Plan-Auskunft inkl. Rückfragen aus dem Gesprächsverlauf (liest nur). null = keine Plan-Frage. */
export function planInfo(text: string, state: AppState, ctx: PlanContext, today: string): string | null {
  // Intervallfasten: Stand aus Uhrzeit und Einstellung
  const q = nfold(text)
  if (/^(?:und )?(?:wann|ab wann|bis wann|wie lange) (?:darf|kann|muss|soll|faste|geht|endet|beginnt|startet|lauft|ist)\b.*\b(?:essen|fasten|faste|fastenzeit|essensfenster|intervallfasten)\b|^(?:faste ich (?:gerade|noch|jetzt)|(?:darf|kann) ich (?:jetzt|gerade|schon|noch) (?:was |etwas )?essen|wie (?:ist|steht|lauft) (?:es mit )?(?:mein|meinem|das|dem) (?:intervall)?fasten)\b/.test(q) && (state.profile.fasting || /fast|essensfenster/.test(q)))
    return state.profile.fasting ? `${fastingNowText(state.profile.fasting, new Date())} Eingestellt ist ${fastingText(state.profile.fasting)}.` : 'Intervallfasten ist gerade nicht eingestellt. Du kannst es unter Einstellungen › Profil einschalten oder mir zum Beispiel sagen: „Stelle Intervallfasten 16:8 ab 12 Uhr ein“.'
  const f = plainQ(text, today), more = MORE_Q.test(f), and = AND_Q.test(f)
  if (!more && !and && !isPlanQ(f)) return null
  let slots = slotsIn(f), skip: MealSlot[] = [], whenText = f
  if (more || and) {
    // Bezug: zusammenhängende Kette eigener Plan-Fragen direkt davor
    const mine = state.ai.chat.filter(m => m.role === 'user').map(m => plainQ(m.content, today))
    if (mine.at(-1) === f) mine.pop()
    let i = mine.length - 1; while (i >= 0 && (MORE_Q.test(mine[i]) || AND_Q.test(mine[i]))) i--
    const root = i >= 0 && isPlanQ(mine[i])
    let refWhen = '', refSlots: MealSlot[] = []
    if (root) for (const q of mine.slice(i)) { if (parseWhen(q, today).kind !== 'none' || /\d\./.test(q)) refWhen = q; const x = slotsIn(q); if (x.length) refSlots = x }
    if (and && !root) return null
    if (more && !root && !/\b(heute|morgen|plan|essen)\b/.test(f)) return null
    if (parseWhen(f, today).kind === 'none') whenText = refWhen
    if (more) { skip = refSlots; slots = [] } else if (!slots.length) slots = refSlots
  }
  if (!state.plan) return 'Du hast noch keinen Plan. Soll ich dir einen erstellen? Sag z. B. „Plane 7 Tage“.'
  const de = (d: string) => `${d.slice(8)}.${d.slice(5, 7)}.`
  const range = `dein Plan reicht vom ${de(state.plan.days[0].date)} bis ${de(state.plan.days.at(-1)!.date)}`
  const DAYT = new RegExp(`\\b(?:${DAYW})\\b|\\b\\d{1,2}\\.(?: ?\\d{1,2}\\b\\.?| (?:januar|februar|marz|april|mai|juni|juli|august|september|oktober|november|dezember))?`, 'g')
  const word = (x: MealSlot) => ({ fruehstueck: 'fruhstuck', mittag: 'mittagessen', abend: 'abendessen', snack: 'snack' })[x]
  const ask = (d: string, ss: MealSlot[]) => planInfo(`was gibt es ${d} ${ss.map(word).join(' ')}`, state, ctx, today)
  if (more || and) {
    // Rückfrage zu einer Frage mit mehreren Tagen: alle Tage behalten statt still einen zu wählen
    const ds = whenText === f ? [] : whenText.match(DAYT) ?? []
    if (ds.length > 1) return and ? ask(ds.join(' und '), slots) : 'Für welchen Tag meinst du das? Frag z. B. „Was gibt es morgen?“.'
  } else {
    // Mehrere Tage: jeden einzeln beantworten. Mahlzeiten gelten für den Teil, in dem sie stehen; vor dem ersten oder nur beim letzten Tag genannt gelten sie für alle.
    const groups: string[] = []
    for (const x of f.split(' und ')) { const prev = groups.at(-1); if (prev !== undefined && (!x.match(DAYT) || !prev.match(DAYT))) groups[groups.length - 1] = `${prev} und ${x}`; else groups.push(x) }
    const all = f.match(DAYT) ?? []
    const at = (d: string) => { const w = parseWhen(d, today); return w.kind === 'today' ? today : w.date ?? d }
    if (new Set(all.map(at)).size > 1) {
      const own = groups.map(slotsIn), before = slotsIn(f.slice(0, f.search(new RegExp(DAYT.source))))
      const shared = before.length ? before : own.slice(0, -1).every(x => !x.length) ? own.at(-1)! : []
      const parts = groups.flatMap((g, i) => (g.match(DAYT) ?? []).map(d => ask(d, own[i].length ? own[i] : shared)))
      return parts.filter(Boolean).map(x => x!.replace(/\nÄndern geht[^\n]*$/, '')).join('\n\n')
    }
    if (/\b(januar|februar|marz|april|mai|juni|juli|august|september|oktober|november|dezember)\b/.test(f) && !/\d\./.test(f)) return `Nenne mir bitte einen Tag, ${range}.`
  }
  let w = parseWhen(whenText, today)
  const only = w.kind === 'none' ? whenText.match(/\b(\d{1,2})\./) : null   // „am 20.“ ohne Monat: nächster passender Tag im Plan
  if (only) { const d = state.plan.days.find(x => x.date >= today && Number(x.date.slice(8)) === Number(only[1])); if (!d) return `Für den ${only[1]}. gibt es keinen Plan (${range}).`; w = { kind: 'date', date: d.date } }
  const date = w.kind === 'date' && w.date ? w.date : today
  const day = state.plan.days.find(d => d.date === date)
  if (!day) return `Für den ${de(date)} gibt es keinen Plan (${range}).`
  const ms = day.meals.filter(m => (!slots.length || slots.includes(m.slot)) && !skip.includes(m.slot))
  const tm = new Date(today + 'T00:00:00Z'); tm.setUTCDate(tm.getUTCDate() + 1)
  const when = date === today ? 'Heute' : date === tm.toISOString().slice(0, 10) ? 'Morgen' : `Am ${de(date)}`
  if (!ms.length) return slots.length ? `${when} ist nichts als ${slots.map(x => SLOT_LABEL[x]).join(' oder ')} geplant.` : skip.length ? `${when} steht sonst nichts mehr auf deinem Plan.` : `${when} ist nichts geplant.`
  const name = (id: string, l: string) => { const n = ctx.recipes.get(id)?.name ?? '?'; return n.startsWith(`${l}: `) ? n.slice(l.length + 2) : n }
  const ref = when === 'Heute' ? 'heute' : when === 'Morgen' ? 'morgen' : `am ${de(date)}`
  return `${when} steht ${skip.length ? 'außerdem ' : ''}auf deinem Plan:\n${ms.map(m => `• ${SLOT_LABEL[m.slot]}: ${name(m.recipeId, SLOT_LABEL[m.slot])} (≈ ${Math.round(mealMacros(m, ctx.recipes, ctx.foods, ctx.oils).kcal)} kcal)`).join('\n')}\nÄndern geht z. B. mit „Tausche das ${SLOT_LABEL[slots[0] ?? ms.find(m => m.slot === 'mittag')?.slot ?? ms[0].slot]} ${ref}“.`
}

export function localAnswer(text: string, state: AppState, ctx: PlanContext, analysis: PlanAnalysis | null, target: number, today: string, mode?: { kind: 'local' | 'cloud' | 'error'; reason: string }): LocalAnswer {
  const t = text.toLowerCase()
  const talk = smallTalk(text, state, ctx, today); if (talk) return { text: talk.text, proposals: [] }
  if (has(t, /^\s*(hilfe|help|befehle)\b/)) return { text: HELP_TEXT, proposals: [] }

  // 0b) Plan-Auskunft (nur lesen): „Was esse ich morgen zum Frühstück?“, „Wie viel Eiweiß diese Woche?“, „Welche Zutaten fehlen?“
  {
    const f = nfold(text)
    const info = catalogInfo(text, state) ?? planInfo(text, state, ctx, today); if (info) return { text: info, proposals: [] }
    if (/\beiweiss\b|\bprotein\b/.test(f) && /\b(diese woche|woche|insgesamt)\b/.test(f) && /\b(wie viel|wieviel|wie viele)\b/.test(f)) {
      if (!state.plan) return { text: 'Du hast noch keinen Plan, daher kann ich kein Eiweiß auswerten.', proposals: [] }
      const days = state.plan.days.filter(d => d.date >= today).slice(0, 7)
      if (!days.length) return { text: 'Im Plan gibt es keine kommenden Tage.', proposals: [] }
      const tot = days.reduce((a, d) => a + dayTotals(d, ctx).protein, 0)
      return { text: `Für die nächsten ${days.length} Tage sind insgesamt ${Math.round(tot)} g Eiweiß geplant (Ø ${Math.round(tot / days.length)} g pro Tag, berechnet von der Ernährungs-Engine). Das ist die geplante Menge – ob du alles gegessen hast, wertet die App über „gegessen“-Markierungen aus.`, proposals: [] }
    }
    if (/\b(zutaten|lebensmittel)\b/.test(f) && /\b(fehlen|fehlt|brauche|brauchen|besorgen|kaufen)\b/.test(f)) {
      if (!state.plan) return { text: 'Du hast noch keinen Plan – daher gibt es auch keine fehlenden Zutaten.', proposals: [] }
      const need = new Map<string, number>()
      for (const d of state.plan.days.filter(x => x.date >= today)) for (const m of d.meals) for (const i of ctx.recipes.get(m.recipeId)?.ingredients ?? []) {
        const id = i.foodId === 'oil:warm' ? state.plan.oils.warm : i.foodId === 'oil:cold' ? state.plan.oils.cold : i.foodId
        const fd = id ? ctx.foods.get(id) : undefined; if (fd && !state.pantry.includes(fd.id)) need.set(fd.name, (need.get(fd.name) ?? 0) + i.grams * m.factor * state.profile.persons)
      }
      const top = [...need].sort((a, b) => b[1] - a[1]).slice(0, 8)
      return { text: top.length ? `Für deinen Plan (ab heute) fehlen dir laut Kühlschrank noch ${need.size} Zutaten. Die größten Posten: ${top.map(([n, g]) => `${n} (${Math.round(g)} g)`).join(', ')}. Mit „Setze … auf die Einkaufsliste“ übernehme ich sie.` : 'Alle Zutaten deines Plans sind laut Kühlschrank vorhanden.', proposals: [] }
    }
  }

  // 0c) Fortschritt und Kühlschrank (nur lesen, Zahlen aus gespeicherten Daten)
  if (/^(?:und )?(?:wie (?:lauft|ist|sieht|steht)(?: es)?(?: mit| um)? (?:mein|meinem|meinen|der) fortschritt(?: aus)?|(?:zeig|zeige)(?: mir)?(?: bitte)? (?:meinen|den) fortschritt|mein fortschritt|fortschritt)(?: (?:bisher|gerade|aktuell|bitte|an))?$/.test(nfold(text).replace(/[?!.\s]+$/, ''))) {
    const kg = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 1 }), ws = [...state.weights].sort((a, b) => a.date.localeCompare(b.date)), out: string[] = []
    const last = ws.at(-1), goal = state.profile.targetWeightKg
    if (ws.length > 1) { const d = Math.round((last!.kg - ws[0].kg) * 10) / 10; out.push(`Gewicht: ${kg(last!.kg)} kg, ${d === 0 ? 'unverändert' : `${d > 0 ? '+' : '−'}${kg(Math.abs(d))} kg`} seit ${ws[0].date.slice(8)}.${ws[0].date.slice(5, 7)}.`) }
    else if (last) out.push(`Gewicht: ${kg(last.kg)} kg. Für einen Verlauf fehlt noch ein zweiter Eintrag.`)
    if (last && goal) { const d = Math.round(Math.abs(last.kg - goal) * 10) / 10; out.push(d === 0 ? 'Dein Zielgewicht ist erreicht.' : `Bis zum Zielgewicht (${kg(goal)} kg): ${kg(d)} kg.`) }
    const meals = (state.plan?.days ?? []).filter(d => d.date <= today).flatMap(d => d.meals), eaten = meals.filter(m => state.eaten[m.id]).length
    if (meals.length) out.push(`Mahlzeiten bis heute: ${eaten} von ${meals.length} als gegessen markiert.`)
    if (!last && !eaten) return { text: 'Noch gibt es zu wenig Daten für deinen Fortschritt. Trag dein Gewicht ein („Ich wiege 80 kg“) und markiere Mahlzeiten als gegessen, dann kann ich es dir sagen.', proposals: [] }
    return { text: `Dein Fortschritt:\n${out.map(x => `• ${x}`).join('\n')}`, proposals: [] }
  }
  if (/^(?:was|welche[sn]? (?:rezepte?|gerichte?|essen))(?: (?:kann|konnen|konnte|soll))?(?: (?:ich|wir|man))?(?: (?:heute|jetzt|morgen))?(?: (?:kochen|machen|zubereiten))? (?:mit|aus) (?:dem|meinem|den) (?:(?:sachen|zutaten|lebensmitteln|vorraten) (?:aus|in|im) ?(?:dem |meinem )?)?kuhlschrank(?:inhalt)?(?: (?:kochen|machen|zubereiten))?$/.test(nfold(text).replace(/[?!.\s]+$/, ''))) {
    if (!state.pantry.length) return { text: 'Dein Kühlschrank ist in der App noch leer. Trag unter „Kühlschrank“ ein, was du da hast, dann schlage ich dir passende Rezepte vor.', proposals: [] }
    const ms = matchRecipes(state.recipes.filter(x => !recipeViolation(x, ctx.foods, state.prefs, ctx.oils)), ctx.foods, state.pantry).slice(0, 3)
    if (!ms.length) return { text: 'Mit dem, was in deinem Kühlschrank steht, passt gerade kein Rezept zu deinen Einstellungen.', proposals: [] }
    return { text: `Das passt zu deinem Kühlschrank:\n${ms.map(m => `• ${m.recipe.name}${m.missing.length ? ` (es fehlt: ${m.missing.slice(0, 4).map(x => ctx.foods.get(x.foodId)?.name ?? '?').join(', ')}${m.missing.length > 4 ? ' …' : ''})` : ' (alles da)'}`).join('\n')}\nAlle Vorschläge erfüllen deine Ausschluss- und Allergieregeln.`, proposals: [] }
  }

  // 1) Ernährungsweise erklären
  const diet = allDiets().find(d => t.includes(d.label.toLowerCase()) || t.includes(String(d.id)) || (d.id === 'lowcarb' && /low.?carb/.test(t)) || (d.id === 'highprotein' && /high.?protein/.test(t)) || (d.id === 'keto' && /keto/.test(t)))
  if (diet && has(t, /erklär|was ist|regel|bedeutet|unterschied|darf|erlaubt/)) {
    return { text: `**${diet.label}** – ${diet.summary}\n\nIn dieser App gelten folgende Regeln:\n${diet.definition.map(x => `• ${x}`).join('\n')}${diet.gapNotes?.length ? `\n\nAllgemeine Hinweise (keine Diagnose):\n${diet.gapNotes.map(x => `• ${x}`).join('\n')}` : ''}`, proposals: [] }
  }

  // 2) Kalorien / Makros
  if (has(t, /kalorie|kcal|makro|eiweiß|kohlenhydrat|fett|berechn|grundumsatz/)) {
    const est = estimateKcal(state.profile), mt = macroTarget(state.prefs.styles)
    const day = state.plan?.days.find(d => d.date >= today)
    const lines = [`Dein Tagesziel: ${Math.round(target)} kcal (${state.profile.kcalMode === 'manual' ? 'manuell festgelegt' : 'automatisch geschätzt'}).`]
    if (state.profile.kcalMode === 'auto') lines.push(...est.notes.slice(0, 3).map(x => `• ${x}`))
    lines.push(`Orientierung für die Energieverteilung: ${mt.protein} % Eiweiß, ${mt.carbs} % Kohlenhydrate, ${mt.fat} % Fett (Eiweiß/Kohlenhydrate je 4 kcal, Fett 9 kcal pro Gramm).`)
    if (day) { const m = dayTotals(day, ctx), s = macroShares(m); lines.push(`Geplant für ${day.date}: ${Math.round(m.kcal)} kcal – ${Math.round(s.protein)} % Eiweiß, ${Math.round(s.carbs)} % Kohlenhydrate, ${Math.round(s.fat)} % Fett.`) }
    lines.push('Das sind Orientierungswerte und keine medizinische Empfehlung.')
    return { text: lines.join('\n'), proposals: [] }
  }

  // 3) Nährstofflücken
  if (has(t, /nährstoff|naehrstoff|vitamin|mineral|lücke|luecke|mangel|versorg|ballaststoff|was fehlt( mir)?( noch)? (im|in meinem|meinem|am) (essens|ernährungs)?plan/)) {
    if (!state.plan) return { text: 'Es gibt noch keinen Plan, aus dem ich eine Nährstoffbilanz berechnen könnte.', proposals: [] }
    const rep = analyzeGaps(state.plan, ctx, state.profile, state.prefs)
    const low = rep.rows.filter(r => r.status === 'low' || r.status === 'borderline'), unk = rep.rows.filter(r => r.status === 'unknown')
    const out = [low.length ? `Unter dem Orientierungswert (Ø pro Tag, aus den Rezepten berechnet):\n${low.map(r => `• ${r.label}: ${Math.round(r.pct)} %`).join('\n')}` : 'Alle berechenbaren Nährstoffe liegen im Plan im Orientierungsbereich.']
    if (unk.length) out.push(`Datenlage unzureichend (keine Aussage möglich): ${unk.map(r => r.label).join(', ')}.`)
    for (const d of rep.dietNotes) out.push(`${d.diet}: ${d.notes.join(' ')}`)
    out.push(rep.basis)
    return { text: out.join('\n\n'), proposals: [] }
  }

  // 4) Mahlzeit austauschen
  if (has(t, /tausch|ersetz|alternativ|statt|anders/)) {
    if (!state.plan) return { text: 'Es gibt noch keinen Plan. Erstelle zuerst einen Ernährungsplan.', proposals: [] }
    const w4 = parseWhen(nfold(text), today)
    const day = (w4.kind === 'date' && w4.date ? state.plan.days.find(d => d.date === w4.date) : undefined) ?? state.plan.days.find(d => d.date >= today) ?? state.plan.days[0]
    const slot = SLOT_WORDS.find(([rx]) => rx.test(t))?.[1]
    const meal = (slot ? day.meals.find(m => m.slot === slot) : undefined) ?? day.meals.find(m => m.slot === 'mittag') ?? day.meals[0]
    if (!meal) return { text: 'Für diesen Tag gibt es keine Mahlzeit zum Austauschen.', proposals: [] }
    const kc = mealMacros(meal, ctx.recipes, ctx.foods, ctx.oils).kcal
    const alts = alternativesFor(meal.slot, kc, ctx, [meal.recipeId], 3)
    if (!alts.length) return { text: `Mit deinen Einstellungen gibt es keine passende Alternative für ${SLOT_LABEL[meal.slot]}.`, proposals: [] }
    return { text: `Alternativen für ${SLOT_LABEL[meal.slot]} am ${day.date} (aktuell: ${ctx.recipes.get(meal.recipeId)?.name}, ${Math.round(kc)} kcal). Alle Vorschläge erfüllen deine Allergie- und Ausschlussregeln:\n${alts.map(a => `• ${a.recipe.name} (${a.factor}× Portion, ≈ ${Math.round(a.kcal)} kcal)`).join('\n')}\n\nÜbernimm einen Vorschlag unten – die Engine prüft ihn vor dem Speichern erneut.`,
      proposals: alts.map(a => ({ type: 'swap_meal' as const, date: day.date, meal_id: meal.id, recipe_id: a.recipe.id, reason: 'Alternative gleicher Kalorienhöhe' })) }
  }

  // 5) Einkaufsliste
  if (has(t, /einkauf|kaufen/)) {
    if (!state.plan) return { text: 'Es gibt noch keinen Plan – daher auch keine Einkaufsliste.', proposals: [] }
    const tot = new Map<string, number>()
    for (const d of state.plan.days) for (const m of d.meals) for (const i of ctx.recipes.get(m.recipeId)?.ingredients ?? []) {
      const id = i.foodId === 'oil:warm' ? state.plan.oils.warm : i.foodId === 'oil:cold' ? state.plan.oils.cold : i.foodId
      const f = id ? ctx.foods.get(id) : undefined; if (f) tot.set(f.name, (tot.get(f.name) ?? 0) + i.grams * m.factor * state.profile.persons)
    }
    const top = [...tot].sort((a, b) => b[1] - a[1]).slice(0, 5)
    return { text: `Die Einkaufsliste enthält ${tot.size} verschiedene Zutaten für ${state.plan.days.length} Tage und ${state.profile.persons} Person(en). Die mengenmäßig größten Posten: ${top.map(([n, g]) => `${n} (${Math.round(g)} g)`).join(', ')}.\nFür eine KI-gestützte Optimierung (z. B. weniger Reste) aktiviere die KI in den Einstellungen.`, proposals: [] }
  }

  if (analysis && has(t, /plan.*(gut|bewert|analys)|bewert|analys/)) {
    return { text: `Plan-Qualität: ${Math.round(analysis.score.total)}/100.\n${analysis.issues.length ? analysis.issues.map(i => `• ${i.text}`).join('\n') : 'Keine Auffälligkeiten.'}\nAktive Ernährungsweisen: ${state.prefs.styles.map(x => STYLE_LABEL[x]).join(', ')}.`, proposals: [] }
  }
  return { text: fallbackText(mode), proposals: [], fallback: true }
}
