/**
 * Intervallfasten: tägliches Essensfenster (Beginn + Dauer). Reine Funktionen; Zeitangaben sind Ortszeit des Geräts.
 * Die App plant und zeigt nur das Fenster an – keine medizinische Bewertung oder Empfehlung.
 */
import { mealSetup } from './planner'
import { MAIN_SLOTS, type Fasting, type MainSlot, type MealSlot, type Profile } from './types'

/** Länge des Essensfensters in Stunden: mindestens 4 (20:4), höchstens 14 (10:14) */
export const WINDOW_MIN = 4
export const WINDOW_MAX = 14
/** Übliche Formen als Stunden des Essensfensters: 12:12, 14:10, 16:8, 18:6, 20:4 */
export const FASTING_PRESETS = [12, 10, 8, 6, 4] as const
export const DEFAULT_FASTING: Fasting = { start: '12:00', hours: 8 }
export const FASTING_CAUTION = 'Intervallfasten ist nicht für jeden geeignet: bitte nicht in Schwangerschaft oder Stillzeit, unter 18 Jahren oder bei Essstörungen. Bei Diabetes, Medikamenten oder Vorerkrankungen vorher ärztlich abklären.'

const DAY = 1440
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
export const clock = (min: number): string => { const m = ((Math.round(min) % DAY) + DAY) % DAY; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}` }
export const fastingRatio = (f: Fasting): string => `${24 - f.hours}:${f.hours}`
export const fastingEnd = (f: Fasting): string => clock(toMin(f.start) + f.hours * 60)
export const fastingText = (f: Fasting | undefined): string => (f ? `${fastingRatio(f)} (Essen ${f.start}–${fastingEnd(f)} Uhr)` : 'aus')
export const durationText = (min: number): string => { const h = Math.floor(min / 60), m = min % 60; return h ? `${h} Std.${m ? ` ${m} Min.` : ''}` : `${m} Min.` }

export interface FastingNow { eating: boolean; /** Minuten seit Beginn der laufenden Phase */ elapsed: number; total: number; left: number; /** Uhrzeit des nächsten Wechsels */ until: string }
export function fastingNow(f: Fasting, now: Date): FastingNow {
  const rel = (now.getHours() * 60 + now.getMinutes() - toMin(f.start) + DAY) % DAY, open = f.hours * 60, eating = rel < open
  return eating ? { eating, elapsed: rel, total: open, left: open - rel, until: fastingEnd(f) } : { eating, elapsed: rel - open, total: DAY - open, left: DAY - rel, until: f.start }
}
export function fastingNowText(f: Fasting, now: Date): string {
  const n = fastingNow(f, now)
  return n.eating ? `Dein Essensfenster ist offen: noch ${durationText(n.left)}, bis ${n.until} Uhr.` : `Du fastest gerade: noch ${durationText(n.left)} Essen kannst du ab ${n.until} Uhr.`
}

/** Übliche Essenszeiten der Hauptmahlzeiten (Minuten) – nur um vorzuschlagen, welche ins Fenster passen */
const USUAL: Record<MainSlot, [number, number]> = { fruehstueck: [360, 630], mittag: [660, 900], abend: [1020, 1260] }
/** Hauptmahlzeiten, deren übliche Zeit nicht (mind. 30 Min.) ins Essensfenster fällt. Mindestens eine bleibt übrig. */
export function skipFor(f: Fasting): MainSlot[] {
  const a = toMin(f.start), b = a + f.hours * 60
  const fit = MAIN_SLOTS.filter(s => [0, DAY].some(d => Math.min(b, USUAL[s][1] + d) - Math.max(a, USUAL[s][0] + d) >= 30))
  const keep: MainSlot[] = fit.length ? fit : ['abend']
  return MAIN_SLOTS.filter(s => !keep.includes(s))
}

/** Setzt/ändert/beendet das Fasten und passt die Hauptmahlzeiten an – eine selbst getroffene andere Auswahl bleibt erhalten. */
export function withFasting(p: Profile, f: Fasting | undefined): Profile {
  const cur = MAIN_SLOTS.filter(s => p.skipMeals?.includes(s)), auto = p.fasting ? skipFor(p.fasting) : []
  const skip = cur.join() === auto.join() ? (f ? skipFor(f) : []) : cur
  const next: Profile = { ...p, skipMeals: skip, mealCount: MAIN_SLOTS.length - skip.length + mealSetup(p).snacks }
  if (f) next.fasting = f; else delete next.fasting
  return next
}

/** Vorgeschlagene Uhrzeiten der Mahlzeiten eines Tages: gleichmäßig im Fenster, die letzte beginnt eine Stunde vor dem Ende. */
export function mealTimes(f: Fasting, slots: MealSlot[]): string[] {
  const a = toMin(f.start), span = f.hours * 60 - 60, n = slots.length
  if (n === 1) return [clock(slots[0] === 'abend' ? a + span : slots[0] === 'mittag' ? a + Math.min(span, 60) : a)]
  return slots.map((_, i) => clock(a + (i === n - 1 ? span : Math.round((span * i) / (n - 1) / 15) * 15)))
}
