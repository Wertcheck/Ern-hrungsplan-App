import { describe, expect, it } from 'vitest'
import { catalogInfo } from './catalogInfo'
import { baseState } from './local/cases'
import type { AppState } from '../domain/types'

const s0 = baseState(), free: AppState = { ...s0, prefs: { ...s0.prefs, restrictions: [], styles: [], excludedFoods: [], customExclusions: [], customRules: [] } }
const gluten = { ...free, prefs: { ...free.prefs, restrictions: [{ allergen: 'gluten' as const, severity: 'intolerance' as const }] } }
const q = (t: string, s = free) => catalogInfo(t, s)

describe('Katalogfragen', () => {
  it.each(['Befinden sich Dinkelspaghetti im Lebensmittelkatalog', 'Sind Dinkelspaghetti im Katalog', 'Hast du Dinkelspaghetti im Katalog?', 'Gibt es Dinkel Spaghetti in deiner Lebensmittelliste?', 'Sind im Katalog Dinkelspaghetti enthalten?', 'Enthält der Katalog Dinkelspaghetti?', 'Stehen Dinkelspaghetti in meinen Lebensmitteln?', 'Schau mal nach ob Dinkelspaghetti im Katalog sind'])('%s', t => {
    expect(q(t)).toMatch(/^Ja, „Dinkelspaghetti \(roh\)“ ist in deinem Katalog: 358 kcal/); expect(q(t)).not.toMatch(/gesperrt/)
  })
  it('gesperrtes Lebensmittel: vorhanden, mit Grund und Hinweis zur Änderung', () => expect(q('Sind Dinkelspaghetti im Katalog', gluten)).toMatch(/^Ja, .*gesperrt: enthält Gluten \(Unverträglichkeit\)\. Deshalb plane ich es nicht ein\.\n\nVerträgst du es trotz Unverträglichkeit/s))
  it('Oberbegriff listet Einträge, Unbekanntes wird ehrlich verneint', () => {
    expect(q('Gibt es Spaghetti im Katalog?')).toMatch(/Dinkelspaghetti/); expect(q('Welche'.replace('Welche', 'Sind') + ' Nudeln im Katalog?')).toMatch(/Vollkornnudeln/)
    expect(q('Ist Reis im Katalog?')).not.toMatch(/Preisel/); expect(q('Sind Drachenfrüchte im Katalog?')).toMatch(/^Nein, „Drachenfrüchte“/)
    expect(q('Sind Tomaten und Drachenfrüchte im Katalog?')).toMatch(/Ja, .*\n\nNein, /s)
  })
  it.each(['Füge Dinkelspaghetti zum Katalog hinzu', 'Sind Tomaten im Kühlschrank?', 'Was gibt es heute?', 'Heute Mittag 100 g Dinkelspaghetti', 'Was ist im Katalog?', 'Wie viele Lebensmittel sind im Katalog?', 'Sind Spaghetti gesund?', 'Kann ich Tofu im Katalog löschen?'])('keine Katalogfrage: %s', t => expect(q(t)).toBeNull())
})
