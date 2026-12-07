import { existsSync, readdirSync, readFileSync, statSync } from 'fs'
import { describe, expect, it } from 'vitest'
import { BUILTIN_RECIPES } from './recipes'
import { RECIPE_IMAGES } from './recipeImages'

const ALLOWED = ['CC0 1.0', 'Public Domain', 'Public Domain Mark 1.0', 'CC BY 2.0', 'CC BY 2.5', 'CC BY 3.0', 'CC BY 4.0', 'CC BY-SA 2.0', 'CC BY-SA 2.5', 'CC BY-SA 3.0', 'CC BY-SA 4.0']
const entries = Object.entries(RECIPE_IMAGES)
const credits = readFileSync('docs/BILDNACHWEISE.md', 'utf8')

describe('Rezeptfotos: Lizenznachweis und Dateien', () => {
  it('jede Zuordnung gehört zu einem vorhandenen Rezept', () => {
    const ids = new Set(BUILTIN_RECIPES.map(r => r.id))
    for (const [id] of entries) expect(ids.has(id), id).toBe(true)
  })
  it('nur kommerziell nutzbare Lizenzen (keine NC/ND/unbekannten), Lizenz-URL passt zur Lizenz', () => {
    for (const [id, v] of entries) {
      expect(ALLOWED, id).toContain(v.license)
      expect(/NC|ND/.test(v.license), id).toBe(false)
      expect(v.licenseUrl, id).toMatch(/^https:\/\/creativecommons\.org\//)
    }
  })
  it('Herkunft nachvollziehbar: Commons-Seite, Original-URL, Urheber bei Namensnennungspflicht, Prüfsumme, Datum', () => {
    for (const [id, v] of entries) {
      expect(v.page, id).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/)
      expect(v.source, id).toMatch(/^https:\/\/upload\.wikimedia\.org\//)
      if (v.attribution) expect(v.author.length, id).toBeGreaterThan(1)
      expect(v.sha256, id).toMatch(/^[0-9a-f]{16}$/)
      expect(v.retrieved, id).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(v.alt.length, id).toBeGreaterThan(8)
      expect(['exakt', 'ähnlich']).toContain(v.match)
    }
  })
  it('Bilddateien vorhanden, klein genug (Hero ≤ 90 KB, Thumbnail ≤ 16 KB), und in docs/BILDNACHWEISE.md aufgeführt', () => {
    for (const [id] of entries) {
      for (const [f, max] of [[`public/img/recipes/${id}.webp`, 90_000], [`public/img/recipes/${id}-t.webp`, 16_000]] as const) {
        expect(existsSync(f), f).toBe(true)
        expect(statSync(f).size, f).toBeLessThanOrEqual(max)
      }
      expect(credits, id).toContain(`| ${id} |`)
    }
  })
  it('Urheber ist ein echter Name (keine Commons-Platzhalter), Lizenz-URL passt zur Lizenzversion, Namensnennungspflicht korrekt gesetzt', () => {
    for (const [id, v] of entries) {
      expect(v.author, id).not.toMatch(/unknown|miscellaneous|anonymous|various|unbekannt|^\W*$/i)
      const m = v.license.match(/^CC (BY(?:-SA)?) (\d\.\d)$/)
      if (m) { expect(v.licenseUrl, id).toBe(`https://creativecommons.org/licenses/${m[1].toLowerCase()}/${m[2]}/`); expect(v.attribution, id).toBe(true) }
    }
  })
  it('keine verwaisten Bilddateien ohne Manifest-Eintrag; Bildnachweise nennen Urheber und Lizenz je Eintrag', () => {
    for (const f of readdirSync('public/img/recipes')) expect(RECIPE_IMAGES[f.replace(/(-t)?\.webp$/, '')], f).toBeDefined()
    for (const [id, v] of entries) { const row = credits.split('\n').find(l => l.startsWith(`| ${id} |`))!; expect(row, id).toContain(v.author); expect(row, id).toContain(v.license) }
  })
})
