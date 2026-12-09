import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Wächter für Architekturregel 1: Die Action Engine ist die einzige Instanz, die den App-Zustand ändert.
 * Oberflächen nutzen `act(...)`/`undoLast()` aus dem Store; `update` (Engine-Anwendung im Chat) ist nur dem AiProvider erlaubt,
 * `replace`/`reset` (Import, Sync, „Alle Daten löschen“ – Systemoperationen) nur den hier genannten Dateien.
 */
const walk = (d: string): string[] => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(p) && !/\.test\./.test(p) ? [p] : [] })
const files = walk('src').filter(f => f !== join('src', 'store.tsx'))
const destructured = (src: string, name: string) => [...src.matchAll(/\{([^}]*)\}\s*=\s*useStore\(\)/g)].some(m => new RegExp(`\\b${name}\\b`).test(m[1]))
const ALLOW: Record<string, string[]> = { update: ['src/ai/AiProvider.tsx'], replace: ['src/sync/SyncProvider.tsx', 'src/pages/Settings.tsx'], reset: ['src/pages/Settings.tsx'] }

describe('Architekturregel: nur die Action Engine ändert den Zustand', () => {
  for (const name of Object.keys(ALLOW)) {
    it(`„${name}“ aus useStore() nur in erlaubten Dateien`, () => {
      const bad = files.filter(f => destructured(readFileSync(f, 'utf8'), name) && !ALLOW[name].includes(f.replace(/\\/g, '/')))
      expect(bad, `Direkte Schreibzugriffe (${name}) – stattdessen act()/undoLast() verwenden`).toEqual([])
    })
  }
  it('keine Umgehung über useStore().update/replace/reset oder Zuweisung an eine Variable', () => {
    const bad = files.filter(f => !/AiProvider|Settings|SyncProvider/.test(f) && (/useStore\(\)\s*\.(update|replace|reset)\b/.test(readFileSync(f, 'utf8')) || /=\s*useStore\(\)\s*;?\s*\n[^\n]*\b\w+\.(update|replace|reset)\(/.test(readFileSync(f, 'utf8'))))
    expect(bad).toEqual([])
  })
  it('keine direkten localStorage-Zustandsschreibzugriffe in Seiten', () => {
    const bad = files.filter(f => f.startsWith('src/pages') && /localStorage\.setItem\(\s*['"]ernaehrungsplan-state/.test(readFileSync(f, 'utf8')))
    expect(bad).toEqual([])
  })
})
