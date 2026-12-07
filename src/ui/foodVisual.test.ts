import { describe, expect, it } from 'vitest'
import { foodEmoji } from './foodVisual'

const e = (name: string, category = 'sonstige') => foodEmoji({ name, category } as never)
describe('Zutaten-Symbole (keine irreführenden Treffer)', () => {
  it('trifft das Richtige', () => {
    expect(e('Hühnerei')).toBe('🥚'); expect(e('Eier')).toBe('🥚'); expect(e('Süßkartoffel')).toBe('🍠'); expect(e('Kartoffel (geschält, roh)')).toBe('🥔')
    expect(e('Tofu natur')).toBe('🫘'); expect(e('Kokosmilch')).toBe('🥥'); expect(e('Haferflocken')).toBe('🌾'); expect(e('Haferdrink')).toBe('🥛'); expect(e('Walnüsse')).toBe('🥜')
  })
  it('keine Zufallstreffer mitten im Wort', () => {
    expect(e('Weißkohl', 'gemuese')).toBe('🥬'); expect(e('Weißbrot')).not.toBe('🥚'); expect(e('Preiselbeeren', 'obst')).not.toBe('🍚'); expect(e('Leberkäse', 'fleisch')).not.toBe('🧀')
    expect(e('Rote Bete', 'gemuese')).toBe('🥬'); expect(e('Apfelessig')).not.toBe('🍎')
  })
})
