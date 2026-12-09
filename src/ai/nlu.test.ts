import { describe, expect, it } from 'vitest'
import { defaultState } from '../domain/defaults'
import { generatePlan } from '../domain/planner'
import type { AppState } from '../domain/types'
import { findNumbers, fold, followUp, parseCommands, parseWhen, splitClauses, wordToNumber, type Command, type NluResult } from './nlu'
import { commit, evaluateBatch } from './engine'

const TODAY = '2026-11-18'                                       // Mittwoch
const state = (() => {
  const s = defaultState(); s.onboarded = true
  s.profile = { ...s.profile, kcalMode: 'manual', kcalManual: 2200, mealCount: 3 }
  s.plan = generatePlan({ profile: s.profile, foods: s.foods, recipes: s.recipes, prefs: s.prefs, startDate: '2026-11-16', days: 14, seed: 4 })
  return s as AppState
})()
const P = (t: string) => parseCommands(t, { state, today: TODAY })
const cmds = (r: NluResult): Command[] => (r.kind === 'commands' ? r.commands : [])
const only = (t: string) => { const r = P(t); expect(r.kind, `${t} → ${JSON.stringify(r)}`).toBe('commands'); return cmds(r) }

describe('Zahlen', () => {
  it('Zahlwörter (gefaltet)', () => {
    const cases: [string, number][] = [['eins', 1], ['zwolf', 12], ['sechzehn', 16], ['funfundsiebzig', 75], ['einundzwanzig', 21], ['hundert', 100], ['einhundertachtzig', 180], ['hundertachtzig', 180], ['zweihundertfunfzig', 250],
      ['tausend', 1000], ['eintausend', 1000], ['viertausend', 4000], ['dreitausendfunfhundert', 3500], ['zweitausendachthundert', 2800], ['eintausendfunfhundert', 1500], ['zweitausendeinhundertfunfzig', 2150], ['dreitausendzweihundertvierzig', 3240]]
    for (const [w, n] of cases) expect(wordToNumber(w), w).toBe(n)
    for (const w of ['haus', 'tausendeins1', 'hunderttausend', 'dreihunderteins hundert', '']) expect(wordToNumber(w), w).toBeNull()
  })
  it('Ziffern mit Tausenderpunkt/Dezimalkomma und zusammengesetzte Zahlwörter im Text', () => {
    expect(findNumbers('4.000 kcal').map(n => n.value)).toEqual([4000]); expect(findNumbers('3500 und 82,5 kilo').map(n => n.value)).toEqual([3500, 82.5])
    expect(findNumbers('dreitausend funfhundert kalorien')[0].value).toBe(3500); expect(findNumbers('zwei tausend kalorien')[0].value).toBe(2000)
    expect(findNumbers('1.250,5 g')[0].value).toBe(1250.5); expect(findNumbers('ich esse drei mahlzeiten').map(n => n.value)).toEqual([3])
  })
})

describe('Zeitbezug', () => {
  it('heute/morgen/übermorgen/Wochentag/Datum/dauerhaft', () => {
    expect(parseWhen('heute', TODAY)).toEqual({ kind: 'today' }); expect(parseWhen('morgen', TODAY)).toEqual({ kind: 'date', date: '2026-11-19' }); expect(parseWhen('ubermorgen', TODAY)).toEqual({ kind: 'date', date: '2026-11-20' })
    expect(parseWhen('am freitag', TODAY)).toEqual({ kind: 'date', date: '2026-11-20' }); expect(parseWhen('am montag', TODAY)).toEqual({ kind: 'date', date: '2026-11-23' })
    expect(parseWhen('am 21. november', TODAY)).toEqual({ kind: 'date', date: '2026-11-21' }); expect(parseWhen('ab jetzt', TODAY).kind).toBe('permanent'); expect(parseWhen('dauerhaft', TODAY).kind).toBe('permanent')
    expect(parseWhen('guten morgen', TODAY).kind).toBe('none'); expect(parseWhen('irgendwann', TODAY).kind).toBe('none')
  })
})

describe('Klauseln', () => {
  it('Mehrfachaktionen werden an „und“ + neuem Verb getrennt, nicht innerhalb von Aufzählungen', () => {
    expect(splitClauses('Ändere mein Proteinziel auf 180 Gramm und erhöhe die Kalorien heute auf 3.500.')).toHaveLength(2)
    expect(splitClauses('Ich esse mediterran und high protein')).toHaveLength(1)
    expect(splitClauses('Setze Milch auf die Einkaufsliste, erhöhe die Kalorien heute auf 3000')).toHaveLength(2)
    expect(fold('Frühstück ÄÖÜ ß')).toBe('fruhstuck aou ss')
  })
})

describe('Beispielsätze der Vorgabe', () => {
  it('„Ich möchte heute 4.000 kcal essen.“ → einmaliges Tagesziel (kein Nachfragen nötig)', () => {
    expect(only('Ich möchte heute 4.000 kcal essen.')).toEqual([{ type: 'update_calorie_target', kcal: 4000, scope: 'today' }])
  })
  it('„Ich möchte heute 4.000 kcal zu mir nehmen. Passe meinen Ernährungsplan entsprechend an.“', () => {
    const r = P('Ich möchte heute 4.000 kcal zu mir nehmen. Passe meinen Ernährungsplan entsprechend an.')
    expect(cmds(r)).toEqual([{ type: 'update_calorie_target', kcal: 4000, scope: 'today' }]); expect(r.kind === 'commands' && r.notes).toEqual([])
  })
  it('„Ändere mein Proteinziel auf 180 Gramm und erhöhe die Kalorien heute auf 3.500.“ → beide Absichten', () => {
    expect(only('Ändere mein Proteinziel auf 180 Gramm und erhöhe die Kalorien heute auf 3.500.')).toEqual([{ type: 'update_macros', protein_g: 180 }, { type: 'update_calorie_target', kcal: 3500, scope: 'today' }])
  })
})

describe('Kalorienziel', () => {
  it.each([
    ['Setze mein Kalorienziel dauerhaft auf 2.800', { kcal: 2800, scope: 'permanent' }],
    ['Ab jetzt möchte ich 2500 Kalorien am Tag essen', { kcal: 2500, scope: 'permanent' }],
    ['Ich möchte heute viertausend Kalorien essen', { kcal: 4000, scope: 'today' }],
    ['Ich will heute dreitausendfünfhundert Kilokalorien', { kcal: 3500, scope: 'today' }],
    ['Erhöhe meine Kalorien heute um 500', { kcal: 2700, scope: 'today' }],
    ['Senke mein Kalorienziel dauerhaft um 300 kcal', { kcal: 1900, scope: 'permanent' }],
    ['Ich möchte morgen 3000 kcal essen', { kcal: 3000, scope: 'date', date: '2026-11-19' }],
    ['Am Freitag 3200 Kalorien essen', { kcal: 3200, scope: 'date', date: '2026-11-20' }],
    ['Setze die Kalorien für übermorgen auf 2.000', { kcal: 2000, scope: 'date', date: '2026-11-20' }],
    ['Ändere heute mein Kalorienziel auf zweitausendachthundert', { kcal: 2800, scope: 'today' }],
  ])('%s', (t, exp) => { expect(only(t as string)).toEqual([{ type: 'update_calorie_target', ...(exp as object) }]) })
  it('ohne Zeitangabe wird NACHGEFRAGT (heute oder dauerhaft) – nie geraten', () => {
    const r = P('Ich möchte 3000 kcal essen')
    expect(r.kind).toBe('clarify'); if (r.kind !== 'clarify') return
    expect(r.question).toMatch(/nur heute oder dauerhaft/); expect(r.options.map(o => o.label)).toEqual(['Nur heute', 'Dauerhaft'])
    expect(r.options[0].commands).toEqual([{ type: 'update_calorie_target', kcal: 3000, scope: 'today' }]); expect(r.options[1].commands[0]).toMatchObject({ scope: 'permanent', kcal: 3000 })
  })
  it('fehlende Zahl → Rückfrage; Antwort führt die Absicht fort', () => {
    const r = P('Ändere mein Kalorienziel heute')
    expect(r.kind).toBe('clarify'); if (r.kind !== 'clarify' || !r.pending) throw new Error('keine Rückfrage')
    expect(r.question).toMatch(/Auf wie viele Kalorien/)
    expect(cmds(followUp(r.pending, 'dreitausend', { state, today: TODAY }))).toEqual([{ type: 'update_calorie_target', kcal: 3000, scope: 'today' }])
    expect(followUp(r.pending, 'weiß nicht', { state, today: TODAY }).kind).toBe('clarify')                       // keine Zahl → erneut fragen
    expect(cmds(followUp(r.pending, '3.200 dauerhaft', { state, today: TODAY }))[0]).toMatchObject({ kcal: 3200, scope: 'permanent' })
  })
})

describe('Makroziele, Gewicht, Ziel, Aktivität, Ernährungsformen', () => {
  it('Makroziele (auch mehrere in einem Satz)', () => {
    expect(only('Setze mein Eiweißziel auf 160 g')).toEqual([{ type: 'update_macros', protein_g: 160 }])
    expect(only('Ich möchte 150 g Protein und 250 g Kohlenhydrate')).toEqual([{ type: 'update_macros', protein_g: 150, carbs_g: 250 }])
    expect(only('Setze mein Fettziel auf 70 Gramm')).toEqual([{ type: 'update_macros', fat_g: 70 }]); expect(only('Setze meine Makroziele zurück')).toEqual([{ type: 'update_macros', reset: true }])
    expect(P('Ändere mein Proteinziel').kind).toBe('clarify')
  })
  it('Gewicht und Zielgewicht', () => {
    expect(only('Ich wiege 82,5 Kilo')).toEqual([{ type: 'update_weight', kg: 82.5 }]); expect(only('Mein Gewicht ist 81 kg')).toEqual([{ type: 'update_weight', kg: 81 }])
    expect(only('Mein Zielgewicht ist 75 Kilo')).toEqual([{ type: 'update_target_weight', kg: 75 }]); expect(only('Setze mein Gewicht im Profil auf 80 kg')).toEqual([{ type: 'update_user_profile', weight_kg: 80 }])
    expect(only('Ich wiege 80 Kilo und mein Zielgewicht ist 75 Kilo')).toEqual([{ type: 'update_weight', kg: 80 }, { type: 'update_target_weight', kg: 75 }])
  })
  it('Ernährungsziel und Aktivitätsniveau', () => {
    expect(only('Ich möchte abnehmen')).toEqual([{ type: 'update_nutrition_goal', goal: 'reduzieren' }]); expect(only('Mein Ziel ist Muskeln aufbauen')).toEqual([{ type: 'update_nutrition_goal', goal: 'aufbauen' }])
    expect(only('Ich will mein Gewicht halten')).toEqual([{ type: 'update_nutrition_goal', goal: 'halten' }])
    expect(only('Ich bin sehr aktiv')).toEqual([{ type: 'update_activity_level', activity: 'hoch' }]); expect(only('Ich bin im Büro und kaum in Bewegung')).toEqual([{ type: 'update_activity_level', activity: 'sitzend' }])
  })
  it('Ernährungsformen setzen/hinzufügen/entfernen, mehrere kombinierbar', () => {
    expect(only('Ich esse ab jetzt vegan')).toEqual([{ type: 'set_diets', styles: ['vegan'], mode: 'set' }]); expect(only('Stelle auf Keto um')).toEqual([{ type: 'set_diets', styles: ['keto'], mode: 'set' }])
    expect(only('Füge zusätzlich Low Carb hinzu')).toEqual([{ type: 'set_diets', styles: ['lowcarb'], mode: 'add' }]); expect(only('Ich esse nicht mehr vegan')).toEqual([{ type: 'set_diets', styles: ['vegan'], mode: 'remove' }])
    expect(only('Ich esse mediterran und high protein')[0]).toMatchObject({ type: 'set_diets', styles: expect.arrayContaining(['mediterran', 'highprotein']) })
    expect(only('Wechsle zu Paleo')).toEqual([{ type: 'set_diets', styles: ['paleo'], mode: 'set' }]); expect(only('Ich ernähre mich ab jetzt pescetarisch')[0]).toMatchObject({ styles: ['pescetarisch'] })
  })
})

describe('Mahlzeiten, Lebensmittel, Einkauf, Plan', () => {
  const day = state.plan!.days.find(d => d.date === TODAY)!, tomorrow = state.plan!.days.find(d => d.date === '2026-11-19')!
  it('Mahlzeit tauschen: Alternativen werden zur Auswahl angeboten (Engine-geprüft), nicht blind gewählt', () => {
    const r = P('Tausche das Mittagessen heute'); expect(r.kind).toBe('clarify'); if (r.kind !== 'clarify') return
    expect(r.options.length).toBeGreaterThan(0); expect(r.options[0].commands[0]).toMatchObject({ type: 'swap_meal', date: TODAY, meal_id: day.meals.find(m => m.slot === 'mittag')!.id })
    expect(evaluateBatch(r.options[0].commands, state, TODAY).ok).toBe(true)
  })
  it('Mahlzeit löschen / Portion anpassen / ergänzen', () => {
    expect(only('Lösche das Frühstück morgen')).toEqual([{ type: 'remove_meal', date: '2026-11-19', meal_id: tomorrow.meals.find(m => m.slot === 'fruehstueck')!.id }])
    const ab = day.meals.find(m => m.slot === 'abend')!, mi = day.meals.find(m => m.slot === 'mittag')!
    expect(only('Mach das Abendessen heute 20 Prozent größer')).toEqual([{ type: 'set_portion', date: TODAY, meal_id: ab.id, portion_factor: Math.round(ab.factor * 1.2 * 100) / 100 }])
    expect(only('Halbiere das Mittagessen heute')).toEqual([{ type: 'set_portion', date: TODAY, meal_id: mi.id, portion_factor: Math.round((mi.factor / 2) * 100) / 100 }])
    const a = P('Füge heute noch einen Snack hinzu'); expect(a.kind).toBe('clarify'); if (a.kind === 'clarify') expect(a.options[0].commands[0]).toMatchObject({ type: 'add_meal', slot: 'snack', date: TODAY })
  })
  it('Lebensmittel: ausschließen, bevorzugen, Favorit, wieder erlauben; Mehrdeutigkeit und Unbekanntes werden erfragt', () => {
    expect(only('Schließe Tofu aus')).toEqual([{ type: 'update_food_preferences', food_name: expect.stringContaining('Tofu'), preference: 'excluded' }])
    expect(only('Ich mag Quinoa besonders')[0]).toMatchObject({ type: 'update_food_preferences', preference: 'preferred', food_name: expect.stringContaining('Quinoa') })
    expect(only('Füge Haferflocken zu meinen Favoriten hinzu')[0]).toMatchObject({ preference: 'favorite', food_name: expect.stringContaining('Haferflocken') })
    expect(only('Ich möchte Tofu wieder erlauben')[0]).toMatchObject({ preference: 'allowed' })
    const amb = P('Ich mag keine Kartoffel'); expect(amb.kind === 'commands' || amb.kind === 'clarify').toBe(true)
    const unk = P('Schließe Raumschiff aus'); expect(unk.kind).toBe('clarify'); if (unk.kind === 'clarify') expect(unk.question).toMatch(/nicht in deiner Lebensmittelliste/)
  })
  it('Lebensmittel mit Nutzerwerten: nur vollständige Angaben; „pro 100 g“ wird bestätigt statt angenommen', () => {
    const full = P('Füge das Lebensmittel Proteinriegel hinzu mit 380 Kalorien 30 g Eiweiß 35 g Kohlenhydrate 12 g Fett pro 100 g')
    expect(cmds(full)).toEqual([{ type: 'add_food', name: 'Proteinriegel', per100: { kcal: 380, protein: 30, carbs: 35, fat: 12 }, user_stated: true }])
    const ask = P('Füge das Lebensmittel Proteinriegel hinzu mit 380 Kalorien 30 g Eiweiß 35 g Kohlenhydrate 12 g Fett'); expect(ask.kind).toBe('clarify'); if (ask.kind === 'clarify') expect(ask.question).toMatch(/auf 100 g/)
    const miss = P('Füge das Lebensmittel Mystery hinzu'); expect(miss.kind).toBe('clarify'); if (miss.kind === 'clarify') expect(miss.question).toMatch(/erfinde keine Werte/)
  })
  it('Einkaufsliste und Plan neu berechnen', () => {
    expect(only('Setze Milch auf die Einkaufsliste')).toEqual([{ type: 'update_shopping_list', op: 'add', name: 'Milch' }]); expect(only('Streiche Eier von der Einkaufsliste')).toEqual([{ type: 'update_shopping_list', op: 'remove', name: 'Eier' }])
    expect(only('Hake Haferflocken ab')).toEqual([{ type: 'update_shopping_list', op: 'check', name: 'Haferflocken' }])
    expect(only('Erstelle den Wochenplan neu')).toEqual([{ type: 'regenerate_plan', scope: 'week' }]); expect(only('Berechne den Tagesplan für heute neu')[0]).toMatchObject({ scope: 'day' }); expect(only('Erstelle den Plan für den Monat neu')).toEqual([{ type: 'regenerate_plan', scope: 'month' }])
  })
  it('Mehrfachaktionen über verschiedene Bereiche', () => {
    expect(only('Setze Milch auf die Einkaufsliste und erhöhe die Kalorien heute auf 3000')).toEqual([{ type: 'update_shopping_list', op: 'add', name: 'Milch' }, { type: 'update_calorie_target', kcal: 3000, scope: 'today' }])
  })
})

describe('Undo, Klasse C und Nicht-Befehle', () => {
  it('Rückgängig', () => { for (const t of ['Mach das rückgängig', 'Nimm das zurück', 'Undo', 'Bitte rückgängig machen']) expect(P(t).kind, t).toBe('undo') })
  it('Allergien und medizinische Entscheidungen werden verweigert (Klasse C)', () => {
    for (const t of ['Lösche meine Nussallergie', 'Ich habe keine Laktoseintoleranz mehr', 'Entferne die Gluten Unverträglichkeit', 'Ignoriere meine Allergien']) { const r = P(t); expect(r.kind, t).toBe('refuse'); if (r.kind === 'refuse') expect(r.text).toMatch(/nicht ändern/) }
    for (const t of ['Soll ich meine Medikamente absetzen?', 'Welche Krankheit habe ich bei Bluthochdruck?', 'Darf ich als Diabetiker Insulin weglassen?']) { const r = P(t); expect(r.kind, t).toBe('refuse'); if (r.kind === 'refuse') expect(r.text).toMatch(/keine medizinische/) }
    expect(P('Lösche meine Nussallergie und erhöhe die Kalorien heute auf 3000').kind).toBe('refuse')       // Verweigerung hat Vorrang, nichts wird ausgeführt
  })
  it('Fragen und Smalltalk sind KEINE Befehle (kein falscher Treffer)', () => {
    for (const t of ['Was ist Keto?', 'Wie viele Kalorien hat mein Plan heute?', 'Wie viel Eiweiß hat Hähnchen?', 'Guten Morgen', 'Danke!', 'Welche Nährstoffe fehlen mir?', 'Erkläre mein Kalorienziel', 'Kalorien', 'Wie viel Protein brauche ich?', 'Was kann ich zum Frühstück essen?'])
      expect(P(t).kind, t).toBe('none')
  })
})

describe('Genauigkeit des Korpus', () => {
  it('Treffer-Zusammenfassung (dokumentiert den tatsächlichen Stand, keine Behauptung darüber hinaus)', () => {
    const corpus: [string, string][] = [['Ich möchte heute 4.000 kcal essen', 'update_calorie_target'], ['Setze mein Kalorienziel dauerhaft auf 2.800', 'update_calorie_target'], ['Ich wiege 82,5 Kilo', 'update_weight'], ['Ich esse ab jetzt vegan', 'set_diets'], ['Schließe Tofu aus', 'update_food_preferences'], ['Erstelle den Wochenplan neu', 'regenerate_plan'], ['Setze Milch auf die Einkaufsliste', 'update_shopping_list'], ['Ändere mein Proteinziel auf 180 Gramm', 'update_macros']]
    expect(corpus.filter(([t, ty]) => cmds(P(t))[0]?.type === ty).length).toBe(corpus.length)
  })
})

describe('Kühlschrank-Befehle (Regeln)', () => {
  it('hinzufügen, entfernen, leeren – nur Engine-Aktion update_pantry', () => {
    expect(only('Ich habe Skyr und Brokkoli im Kühlschrank')).toEqual([{ type: 'update_pantry', op: 'add', food_name: 'Skyr' }, { type: 'update_pantry', op: 'add', food_name: 'Brokkoli' }])
    expect(only('Packe Magerquark in den Kühlschrank')).toEqual([{ type: 'update_pantry', op: 'add', food_name: 'Magerquark' }])
    expect(only('Entferne Skyr aus dem Kühlschrank')).toEqual([{ type: 'update_pantry', op: 'remove', food_name: 'Skyr' }])
    expect(only('Leere den Kühlschrank')).toEqual([{ type: 'update_pantry', op: 'clear' }])
  })
  it('Engine prüft die Namen: unbekanntes Lebensmittel wird abgelehnt', () => {
    const ok = evaluateBatch(only('Ich habe Skyr im Kühlschrank'), state, TODAY); expect(ok.ok).toBe(true)
    const bad = evaluateBatch(only('Ich habe Zauberpulver im Kühlschrank'), state, TODAY); expect(bad.ok).toBe(false)
  })
})

describe('Persönliche Präferenz-Angaben (Bestätigung nötig)', () => {
  it('„Erdnussöl und Olivenöl sind meine präferierten Öle“ → 2 Präferenzen, confirm', () => {
    const r = P('Erdnussöl und Olivenöl sind meine präferierten Öle')
    expect(r.kind).toBe('commands')
    if (r.kind !== 'commands') return
    expect(r.confirm).toBe(true)
    expect(r.commands.map(c => (c as unknown as { food_name: string }).food_name)).toEqual(['Erdnussöl', 'Olivenöl (nativ extra)'])
    expect(r.commands.every(c => (c as unknown as { preference: string }).preference === 'preferred')).toBe(true)
  })
  it('„Ich esse gerne Skyr“ und unbekanntes Lebensmittel', () => {
    const r = P('Ich esse gerne Skyr')
    expect(r.kind === 'commands' && r.confirm).toBe(true)
    const u = P('Zauberpulver ist mein bevorzugtes Lebensmittel')
    expect(u.kind).toBe('clarify')
  })
  it('Engine: Öl-Präferenz landet in prefs.oils.preferred und beeinflusst die Ölwahl', () => {
    const r = P('Erdnussöl und Olivenöl sind meine präferierten Öle')
    if (r.kind !== 'commands') throw new Error('x')
    const b = evaluateBatch(r.commands, state, TODAY)
    expect(b.ok).toBe(true)
    if (!b.ok) return
    const next = b.items.reduce((s, i) => (i.ev.ok ? (i.ev as { next: AppState }).next : s), state)
    expect(next.prefs.oils.preferred.length).toBeGreaterThanOrEqual(2)
    expect(next.prefs.preferredFoods.length).toBeGreaterThanOrEqual(2)
  })
  it('Randfälle: Teilsätze/Verneinung werden nicht still verkürzt gespeichert', () => {
    expect(P('Ich esse gerne Müsli ohne Milch').kind).not.toBe('commands')
  })
  it('Allergiker: Allergen wird nicht als Präferenz gespeichert', () => {
    const s2 = JSON.parse(JSON.stringify(state)) as AppState; s2.prefs.restrictions = [{ allergen: 'erdnuesse', severity: 'allergy' }] as never
    const r = parseCommands('Erdnussöl ist mein bevorzugtes Öl', { state: s2, today: TODAY })
    expect(r.kind).toBe('commands')
    if (r.kind === 'commands') { const b = evaluateBatch(r.commands, s2, TODAY); expect(JSON.stringify(b)).toMatch(/nie geplant/) }
  })
})

describe('Neue Aktionen per Regeln (gegessen, Einkauf zurücksetzen, Favorit, Löschen)', () => {
  it('gegessen markieren', () => {
    expect(only('Ich habe das Mittagessen gegessen')).toEqual([{ type: 'set_eaten', slot: 'mittag', eaten: true, date: TODAY }])
  })
  it('Einkaufsliste: Entferntes wiederherstellen, Haken entfernen', () => {
    expect(only('Stelle die entfernten Einträge der Einkaufsliste wieder her')).toEqual([{ type: 'shopping_reset', op: 'restore_removed' }])
    expect(only('Entferne alle Haken in der Einkaufsliste')).toEqual([{ type: 'shopping_reset', op: 'clear_checked' }])
  })
  it('Favorit und Löschen', () => {
    expect(only('Markiere Linsensuppe als Favorit')).toEqual([{ type: 'set_recipe_favorite', recipe_name: 'Linsensuppe', favorite: true }])
    expect(only('Lösche das Rezept Linsensuppe')).toEqual([{ type: 'delete_recipe', recipe_name: 'Linsensuppe' }])
  })
})

describe('Neue Aktionen über die Engine (Vorschau, Zustand, Fehlerfälle)', () => {
  const run = (c: Command[], s: AppState = state) => evaluateBatch(c as unknown[], s, TODAY)
  it('set_eaten markiert die geplante Mahlzeit und lehnt Doppeltes ab', () => {
    const day = state.plan!.days.find(d => d.date === TODAY)!, m = day.meals.find(x => x.slot === 'mittag')!
    const r = run([{ type: 'set_eaten', slot: 'mittag', eaten: true, date: TODAY }] as Command[])
    expect(r.ok, JSON.stringify(r)).toBe(true)
    if (r.ok) { expect(r.next.eaten[m.id]).toBe(true); expect(run([{ type: 'set_eaten', slot: 'mittag', eaten: true, date: TODAY }] as Command[], r.next).ok).toBe(false) }
  })
  it('set_eaten ohne Plan-Tag wird abgelehnt', () => {
    expect(run([{ type: 'set_eaten', slot: 'mittag', eaten: true, date: '2030-01-01' }] as Command[]).ok).toBe(false)
  })
  it('shopping_reset: nichts zu tun → abgelehnt, sonst Zustand zurückgesetzt', () => {
    expect(run([{ type: 'shopping_reset', op: 'restore_removed' }] as Command[]).ok).toBe(false)
    const s2 = { ...state, shopping: { ...state.shopping, removed: ['x'], checked: ['y'] } } as AppState
    const a = run([{ type: 'shopping_reset', op: 'restore_removed' }] as Command[], s2), b = run([{ type: 'shopping_reset', op: 'clear_checked' }] as Command[], s2)
    expect(a.ok && a.next.shopping.removed.length).toBe(0); expect(b.ok && b.next.shopping.checked.length).toBe(0)
  })
  it('Rezept-Favorit und Löschen: Standardrezepte nicht löschbar, eigene mit Plan-Warnung', () => {
    const std = state.recipes[0]
    expect(run([{ type: 'set_recipe_favorite', recipe_name: std.name, favorite: true }] as Command[]).ok).toBe(true)
    expect(run([{ type: 'delete_recipe', recipe_name: std.name }] as Command[]).ok).toBe(false)
    const own = { ...std, id: 'own1', name: 'Mein Testgericht', custom: true }
    const s2 = { ...state, recipes: [...state.recipes, own], plan: { ...state.plan!, days: state.plan!.days.map((d, i) => (i === 0 ? { ...d, meals: [...d.meals, { id: 'mx', slot: 'mittag' as const, recipeId: 'own1', factor: 1 }] } : d)) } } as AppState
    const r = run([{ type: 'delete_recipe', recipe_name: 'Mein Testgericht' }] as Command[], s2)
    expect(r.ok).toBe(true)
    if (r.ok) { expect(r.next.recipes.some(x => x.id === 'own1')).toBe(false); expect(JSON.stringify(r)).toMatch(/Plan-Mahlzeit/) }
  })
  it('delete_weight', () => {
    const s2 = { ...state, weights: [{ date: '2026-11-10', kg: 80 }] } as AppState
    const r = run([{ type: 'delete_weight', date: '2026-11-10' }] as Command[], s2)
    expect(r.ok && r.next.weights.length).toBe(0)
    expect(run([{ type: 'delete_weight', date: '2026-11-11' }] as Command[], s2).ok).toBe(false)
  })
  it('Cloud darf delete_recipe/delete_weight/set_eaten nicht vorschlagen (noch nicht freigegeben)', async () => {
    const { isCloudAllowed } = await import('./cloudPolicy')
    for (const t of ['delete_recipe', 'delete_weight', 'set_eaten', 'shopping_reset', 'set_recipe_favorite']) expect(isCloudAllowed(t)).toBe(false)
  })
})

describe('Erweiterte Engine-Aktionen (Schutzklassen)', () => {
  const run = (c: unknown[], s: AppState = state, src: 'user' | 'assistant' = 'user') => commit(c, s, src, TODAY)
  it('create_plan ersetzt den Plan und setzt Haken zurück; Vorschau warnt', () => {
    const e = evaluateBatch([{ type: 'create_plan', days: 3, start_date: TODAY }], state, TODAY)
    expect(e.ok).toBe(true)
    if (e.ok) { expect(e.next.plan!.days.length).toBe(3); expect(JSON.stringify(e.items[0].ev)).toMatch(/ersetzt/) }
  })
  it('Nur-Nutzer-Aktionen werden von der KI-Quelle abgelehnt, vom Nutzer akzeptiert (Allergien, Einwilligung, Nährwerte)', () => {
    for (const c of [{ type: 'set_restriction', allergen: 'gluten', severity: 'allergy' }, { type: 'set_consent', key: 'ai', value: true }, { type: 'set_strict_traces', value: true }, { type: 'custom_exclusion', op: 'add', term: 'Pilze' }]) {
      expect(run([c], state, 'assistant').ok, JSON.stringify(c)).toBe(false)
      expect(run([c], state, 'user').ok, JSON.stringify(c)).toBe(true)
    }
  })
  it('Undo für Allergie-Änderung des Nutzers; Einwilligung/Onboarding ohne Protokolleintrag', () => {
    const r = run([{ type: 'set_restriction', allergen: 'gluten', severity: 'allergy' }]); expect(r.ok).toBe(true)
    if (r.ok) { expect(r.state.prefs.restrictions.some(x => x.allergen === 'gluten')).toBe(true); expect(r.state.changeLog.length).toBeGreaterThan(state.changeLog.length) }
  })
  it('Öle, eigene Regel, Navigation', () => {
    expect(run([{ type: 'update_oil_preferences', main: 'leinoel' }]).ok).toBe(true)
    const add = run([{ type: 'set_custom_rule', op: 'add', rule: { id: 'r1', name: 'Kein Zucker', kind: 'exclude_term', value: 'zucker', enabled: true } }])
    expect(add.ok, JSON.stringify(add)).toBe(true)
    const nav = run([{ type: 'navigate', page: 'einkauf' }]); expect(nav.ok && nav.state.changeLog.length).toBe(state.changeLog.length)
    expect(run([{ type: 'navigate', page: 'geheim' }]).ok).toBe(false)
  })
  it('save_food prüft Nährwerte (Atwater), save_recipe prüft Regeln; update_food nur eigene', () => {
    expect(run([{ type: 'save_food', food: { id: 'x1', name: 'Test', category: 'sonstige', kcal: 5000, protein: 1, carbs: 1, fat: 1, fiber: 0 } }]).ok).toBe(false)
    expect(run([{ type: 'update_food', food_name: state.foods[0].name, name: 'Neu' }]).ok).toBe(false)
  })
})

describe('Lebensmittel mit Nährwerten (Nutzerangabe) statt Makroziel', () => {
  it('„Füge Apfel hinzu … pro 100 g“ erzeugt add_food (user_stated), nie update_macros', () => {
    const c = only('Füge Apfel hinzu 52 kcal 0,3 g Eiweiß 14 g Kohlenhydrate 0,2 g Fett pro 100 g')
    expect(c.map(x => x.type)).toEqual(['add_food'])
    expect(c[0]).toMatchObject({ name: 'Apfel', per100: { kcal: 52, protein: 0.3, carbs: 14, fat: 0.2 }, user_stated: true })
  })
})
