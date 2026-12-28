import { existsSync, readdirSync, readFileSync, statSync } from 'fs'
import { describe, expect, it } from 'vitest'
import { BUILTIN_RECIPES } from './recipes'
import { RECIPE_IMAGES } from './recipeImages'
import { PEXELS_IMAGES } from './recipeImagesPexels'
import { FLICKR_IMAGES } from './recipeImagesFlickr'
import { OWN_IMAGES } from './recipeImagesOwn'
import { ALL_RECIPE_IMAGES, imageSource, isOwnImage } from './photos'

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
    for (const f of readdirSync('public/img/recipes')) expect(ALL_RECIPE_IMAGES[f.replace(/(-t)?\.webp$/, '')], f).toBeDefined()
    for (const [id, v] of entries) { const row = credits.split('\n').find(l => l.startsWith(`| ${id} |`))!; expect(row, id).toContain(v.author); expect(row, id).toContain(v.license) }
  })
})

describe('Pexels-Fotos (manuell geprüft) und Gesamtregister', () => {
  const px = Object.entries(PEXELS_IMAGES)
  const register = readFileSync('docs/ASSET_LICENSES.md', 'utf8')
  it('Pexels-Einträge: Pexels-Fotoseite, images.pexels.com-Datei, Fotograf mit Profil, Pexels License, Dateien vorhanden', () => {
    for (const [id, v] of px) {
      expect(v.page, id).toMatch(/^https:\/\/www\.pexels\.com\/(?:[a-z]{2}-[a-z]{2}\/)?photo\/[a-z0-9-]+-\d+\/$/)
      expect(v.source, id).toMatch(/^https:\/\/images\.pexels\.com\/photos\/\d+\//)
      expect(v.author.length, id).toBeGreaterThan(1)
      expect(v.authorUrl, id).toMatch(/^https:\/\/www\.pexels\.com\/.*@/)
      expect(v.license, id).toBe('Pexels License')
      expect(v.licenseUrl, id).toBe('https://www.pexels.com/license/')
      expect(existsSync(`public/img/recipes/${id}.webp`), id).toBe(true)
      expect(existsSync(`public/img/recipes/${id}-t.webp`), id).toBe(true)
    }
  })
  it('keine Rezept-ID gleichzeitig bei Commons und Pexels; jede Zuordnung im Register docs/ASSET_LICENSES.md', () => {
    for (const [id] of px) expect(RECIPE_IMAGES[id], id).toBeUndefined()
    for (const id of Object.keys(ALL_RECIPE_IMAGES)) expect(register, id).toContain(`| ${id} |`)
    expect(register).toContain('Rezepte ohne Bild (0)')
  })
})

describe('Jedes Rezept hat ein Bild', () => {
  it('alle mitgelieferten Rezepte: genau eine Quelle, Alternativtext, Hero und Vorschaubild im Größenbudget', () => {
    const sources = [RECIPE_IMAGES, PEXELS_IMAGES, FLICKR_IMAGES, OWN_IMAGES]
    for (const r of BUILTIN_RECIPES) {
      expect(sources.filter(s => s[r.id]).length, r.id).toBe(1)
      expect(ALL_RECIPE_IMAGES[r.id].alt.length, r.id).toBeGreaterThan(8)
      expect(statSync(`public/img/recipes/${r.id}.webp`).size, r.id).toBeLessThanOrEqual(90_000)
      expect(statSync(`public/img/recipes/${r.id}-t.webp`).size, r.id).toBeLessThanOrEqual(16_000)
    }
    expect(Object.keys(ALL_RECIPE_IMAGES).length).toBe(BUILTIN_RECIPES.length)
  })
  it('Flickr-Fotos: CC BY 2.0 mit Titel, Urheber, Seite, Prüfsumme; kein Foto doppelt verwendet', () => {
    const v = Object.entries(FLICKR_IMAGES)
    for (const [id, i] of v) {
      expect(i.license, id).toBe('CC BY 2.0'); expect(i.licenseUrl, id).toBe('https://creativecommons.org/licenses/by/2.0/'); expect(i.attribution, id).toBe(true)
      expect(i.page, id).toMatch(/^https:\/\/(www\.)?flickr\.com\//); expect(i.author.length, id).toBeGreaterThan(1); expect(i.title.length, id).toBeGreaterThan(1); expect(i.sha256, id).toMatch(/^[0-9a-f]{16}$/); expect(imageSource(i), id).toBe('Flickr')
    }
    expect(new Set(v.map(([, i]) => i.page)).size).toBe(v.length)
  })
  it('eigene 3D-Bilder sind als solche gekennzeichnet und geben sich nicht als Foto aus', () => {
    for (const [id, i] of Object.entries(OWN_IMAGES)) { expect(isOwnImage(i), id).toBe(true); expect(i.page, id).toBe(''); expect(i.author, id).toBe('James Nutrition') }
    for (const [id, i] of Object.entries({ ...RECIPE_IMAGES, ...FLICKR_IMAGES })) expect(isOwnImage(i), id).toBe(false)
  })
})
