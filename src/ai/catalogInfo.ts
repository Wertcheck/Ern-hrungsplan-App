/** „Sind Dinkelspaghetti im Katalog?“ – Auskunft direkt aus den gespeicherten Lebensmitteln (liest nur, ohne Sprachmodell, ohne Netz). */
import type { AppState, Food } from '../domain/types'
import { foodViolation } from '../domain/rules'
import { foodFamily, foodFor } from './local/llmAction'
import { fold } from './nlu'

const PLACE = '(?:lebensmittel[\\s-]?katalog|katalog|lebensmittel[\\s-]?liste|lebensmittel[\\s-]?datenbank|lebensmittel[\\s-]?suche|lebensmitteln?)'
const IN = `(?:im|in (?:deinem|meinem|dem|unserem|der|deiner|meiner|den|deinen|meinen)|unter (?:den|meinen|deinen))`
const END = '(?: (?:drin|drinnen|enthalten|vorhanden|verfügbar|hinterlegt|gespeichert|dabei|zu finden))?'
const ASK: RegExp[] = [
  new RegExp(`^(?:befinde[nt] sich|befindet sich|sind|ist|gibt es|gibts|steh(?:t|en)|fehl(?:t|en)|hast du|habe ich|haben wir|findest du|finde ich|kennst du|siehst du) (.+?) ${IN} ${PLACE}${END}$`, 'i'),
  new RegExp(`^(?:gibt es|sind|ist|hast du|befinde[nt] sich|steh(?:t|en)) ${IN} ${PLACE} (?:auch )?(.+?)${END}$`, 'i'),
  new RegExp(`^(?:enthält|enthaelt|hat|kennt|führt) (?:der|dein|mein|die|deine|meine) ${PLACE} (.+?)$`, 'i'),
  new RegExp(`^(?:ob )?(.+?) ${IN} ${PLACE} (?:ist|sind|enthalten|vorhanden|steht|stehen)$`, 'i'),
]
const FILLER = /^(?:(?:auch|denn|eigentlich|schon|noch|jetzt|überhaupt|irgendwelche|welche|die|der|das|den|ein|eine|einen|normale|das lebensmittel|die lebensmittel|bereits) )+/i
const num = (n: number) => (Math.round(n * 10) / 10).toLocaleString('de-DE')

/** Alle Einträge, die mit dem genannten Namen gemeint sein können. */
function lookup(state: AppState, name: string): Food[] {
  for (const n of [name, name.replace(/[\s-]+/g, '')]) {
    const q = fold(n), exact = foodFor(state, n), fam = foodFamily(state, n)
    if (exact || fam.length) return [...new Set([...(exact ? [exact] : []), ...fam])]
    // „Nudeln“, „Öl“: Namensteil am Wortende, sonst längerer Namensteil
    const part = state.foods.filter(f => fold(f.name).split(/[^a-z0-9]+/).some(w => w.endsWith(q)) || (q.length >= 5 && fold(f.name).includes(q)))
    if (q.length >= 2 && part.length) return part
  }
  return []
}

export function catalogInfo(text: string, state: AppState): string | null {
  const t = text.replace(/[„“”"?!.,;:]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(?:hallo|hey|hi|ok|okay|und|sag mal|kannst du (?:mal )?(?:schauen|nachschauen|prüfen|nachsehen)|schau(?: mal)?(?: nach)?|prüfe?(?: mal)?(?: bitte)?|bitte)(?= ) /i, '')
  if (t.length > 160 || /hinzu|anleg|lösch|entfern|ergänz|aufnehm|\b(?:nicht|kein\w*|weil|damit|wenn)\b/i.test(t)) return null
  const raw = ASK.map(rx => rx.exec(t)?.[1]).find(Boolean)?.replace(FILLER, '').trim()
  if (!raw || /^(?:was|wie|wo|wann|warum|es|sie|er|alles|etwas|lebensmittel|viele)\b/i.test(raw)) return null
  const names = raw.split(/ (?:und|oder|sowie) /i).map(x => x.replace(FILLER, '').trim()).filter(Boolean).slice(0, 6)
  const one = (name: string): string => {
    const hits = lookup(state, name)
    if (!hits.length) return `Nein, „${name}“ finde ich nicht in deinem Katalog. Anlegen kannst du es unter „Meine Lebensmittel“: Name suchen und „selbst anlegen“ antippen.`
    const why = new Map<string, string>()
    for (const f of hits) { const v = foodViolation(f, state.prefs); if (v) why.set(f.id, v.startsWith(f.name) ? v.slice(f.name.length).replace(/^[:\s]+/, '') : v) }
    if (hits.length === 1) {
      const f = hits[0], v = why.get(f.id), miss = f.dataQuality === 'missing'
      return `Ja, „${f.name}“ ist in deinem Katalog${miss ? ' (Nährwerte fehlen noch)' : `: ${num(f.kcal)} kcal, ${num(f.protein)} g Eiweiß, ${num(f.carbs)} g Kohlenhydrate und ${num(f.fat)} g Fett pro 100 g`}.${v ? ` Für dich ist es aber gesperrt: ${v}. Deshalb plane ich es nicht ein.` : ''}`
    }
    return `Ja, zu „${name}“ gibt es in deinem Katalog ${hits.length} Einträge:\n${hits.slice(0, 8).map(f => `• ${f.name}${why.has(f.id) ? ` – für dich gesperrt: ${why.get(f.id)}` : ''}`).join('\n')}${hits.length > 8 ? `\n… und ${hits.length - 8} weitere.` : ''}`
  }
  const out = names.map(one).join('\n\n')
  return /gesperrt: [^\n]*\((?:Allergie|Unverträglichkeit)/.test(out) ? `${out}\n\nStimmt die Angabe nicht mehr, kannst du sie in den Einstellungen unter „Allergien & Unverträglichkeiten“ ändern.` : out
}
