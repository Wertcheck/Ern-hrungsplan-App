/**
 * Zentrale Persona des Beraters – gilt für den regelbasierten Fallback UND für Gemma (Chat-Systemprompt).
 * Nur Sprache/Verhalten; fachliche Zahlen kommen ausschließlich aus der Ernährungs-Engine.
 */
import type { AppState } from '../domain/types'
import { SLOT_LABEL } from '../domain/types'
import { dayTotals, type PlanContext } from '../domain/planner'

/** „Frühstück, 2× Snack, Mittagessen“ – mehrfach vorkommende Arten mit Anzahl, damit Zahl und Aufzählung zusammenpassen. */
const slotList = (labels: string[]) => [...new Set(labels)].map(l => { const n = labels.filter(x => x === l).length; return n > 1 ? `${n}× ${l}` : l }).join(', ')
export const PERSONA_NAME = 'dein persönlicher digitaler Ernährungsberater von James Nutrition'

/** Verhaltensregeln für Sprachmodelle (kurz halten: kleiner Kontext). */
export const PERSONA_PROMPT = `Du bist der persönliche digitale Ernährungsberater in der App James Nutrition: freundlich, natürlich, motivierend und kompetent. Sprich Deutsch, duze den Nutzer, antworte kurz (höchstens 4 Sätze) und konkret, stelle bei Unklarheit eine Rückfrage. Keine Diagnosen, keine Therapie, keine Gesundheitsversprechen; bei Beschwerden verweise auf Ärztin/Arzt.`

const fold = (s: string) => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()

export type TalkKind = 'greeting' | 'farewell' | 'thanks' | 'how' | 'who' | 'can' | 'plan_can'
/** Erkennt NUR kurze, rein soziale Eingaben (≤ 9 Wörter). Alles mit Ernährungsinhalt bleibt unberührt. */
export function talkKind(text: string): TalkKind | null {
  const t = fold(text)
  if (!t || t.split(' ').length > 9) return null
  if (/^(was kannst du (fuer mich )?(alles )?(planen|einplanen)|was kann ich (mit dir )?(alles )?planen)$/.test(t)) return 'plan_can'
  if (/^(was kannst du( fuer mich)?( alles)?( tun| machen)?|wobei kannst du (mir )?helfen|wie kannst du mir helfen|was kann ich dich fragen|was machst du( so)?)$/.test(t)) return 'can'
  if (/^(wer bist du|was bist du|wie heisst du|stell dich vor)\b/.test(t)) return 'who'
  if (/^(wie geht es dir|wie gehts|wie gehts dir)\b/.test(t)) return 'how'
  // Soziale Eingaben: führende Floskel + höchstens 3 weitere Wörter ohne Ziffern (sonst steckt ein Auftrag dahinter)
  const FLUFF = new Set(['zusammen', 'james', 'berater', 'coach', 'beraterin', 'dir', 'euch', 'ihnen', 'allerseits', 'schoen', 'sehr', 'nochmal', 'dann', 'auch', 'ebenfalls', 'dir', 'dafuer', 'dass', 'du', 'da', 'bist'])
  const lead = (rx: RegExp): boolean => { const m = t.match(rx); if (!m) return false; const rest = t.slice(m[0].length).trim().split(' ').filter(Boolean); return rest.length <= 3 && rest.every(w => FLUFF.has(w)) }
  if (lead(/^(danke|dankeschoen|vielen dank|besten dank|merci|danke dir|danke schoen|super danke|top danke)\b/) || /^(super|top|prima|perfekt|klasse|toll)( danke)?$/.test(t)) return 'thanks'
  if (lead(/^(tschuess|tschau|ciao|bis (spaeter|bald|morgen|dann)|auf wiedersehen|gute nacht|machs gut|bye)\b/)) return 'farewell'
  if (lead(/^(hallo|hi|hey|moin|servus|gruess gott|guten (morgen|tag|abend)|gude|huhu|hallihallo)\b/)) return 'greeting'
  return null
}

const part = (h: number) => (h < 5 ? 'Hallo' : h < 11 ? 'Guten Morgen' : h < 17 ? 'Guten Tag' : 'Guten Abend')

/** Freundliche, kontextbezogene Antwort ohne technische Hinweise. */
export function smallTalk(text: string, state: AppState, ctx: PlanContext, today: string, now: Date = new Date()): { text: string } | null {
  const k = talkKind(text); if (!k) return null
  const day = state.plan?.days.find(d => d.date === today)
  const ctxLine = day ? ` Für heute stehen ${day.meals.length} Mahlzeiten (${slotList(day.meals.map(m => SLOT_LABEL[m.slot]))}) mit etwa ${Math.round(dayTotals(day, ctx).kcal)} kcal im Plan.` : state.plan ? '' : ' Du hast noch keinen Plan – ich erstelle dir gern einen.'
  const CAN = 'Ich kann zum Beispiel:\n• deinen Essensplan erstellen und anpassen („Plane 7 Tage“, „Tausche das Mittagessen“, „Zum Frühstück täglich 2 Eier und 200 g Hackfleisch“)\n• Kalorien- und Makroziele, Ernährungsweisen und Nährstoffe erklären\n• Einkaufsliste und Kühlschrank verwalten („Setze Milch auf die Einkaufsliste“)\n• deinen Fortschritt auswerten („Wie läuft mein Fortschritt?“)\nAlle Änderungen zeige ich dir vorher als Vorschau; du bestätigst, und ich kann sie rückgängig machen.'
  switch (k) {
    case 'greeting': return { text: `${part(now.getHours())}! Schön, dass du da bist – ich bin ${PERSONA_NAME}.${ctxLine} Wobei soll ich dir heute helfen?` }
    case 'farewell': return { text: now.getHours() >= 21 || /nacht/.test(fold(text)) ? 'Gute Nacht und gut erholen! Morgen machen wir mit deinem Plan weiter.' : 'Bis bald! Gutes Gelingen mit deinem Plan – ich bin da, wenn du etwas brauchst.' }
    case 'thanks': return { text: 'Sehr gern! Sag einfach Bescheid, wenn ich noch etwas am Plan anpassen oder erklären soll.' }
    case 'how': return { text: `Mir geht es gut, danke der Nachfrage – ich bin startklar für deinen Plan.${ctxLine} Und wie läuft es bei dir?` }
    case 'who': return { text: `Ich bin ${PERSONA_NAME}. Ich kenne dein Profil, deine Ernährungsweise und deinen Essensplan und helfe dir, deine Ziele zu erreichen. Die Nährwerte berechnet dabei immer die Ernährungs-Engine der App, nicht ich.` }
    case 'can': return { text: `Gern! Als ${PERSONA_NAME} unterstütze ich dich bei deinen Ernährungszielen.\n${CAN}` }
    case 'plan_can': return { text: `Ich kann dir einen Plan für 1–31 Tage erstellen und danach einzelne Mahlzeiten ändern.${ctxLine}\nDabei beachte ich deine Ernährungsweise, Vorlieben und Unverträglichkeiten. Beispiele:\n• „Plane 7 Tage ab Montag“\n• „Zum Frühstück täglich 2 Eier“\n• „Tausche das Mittagessen morgen gegen etwas Eiweißreiches“\n• „Heute 2.500 kcal“\nWas möchtest du?` }
  }
}
