import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

// Produktidentität: James Nutrition, eigenständiges Produkt (de.jamesnutrition.app)
const ROOT = process.cwd()
const OLD = new RegExp('lex' + 'ono', 'i')
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')

function walk(dir: string, skip: (p: string) => boolean, out: string[] = []): string[] {
  for (const n of readdirSync(join(ROOT, dir))) {
    const rel = join(dir, n)
    if (skip(rel)) continue
    if (statSync(join(ROOT, rel)).isDirectory()) walk(rel, skip, out)
    else out.push(rel)
  }
  return out
}

describe('Produktidentität James Nutrition', () => {
  it('Application ID, Namespace, App-Name und Version sind konsistent', () => {
    expect(read('capacitor.config.ts')).toContain("appId: 'de.jamesnutrition.app'")
    expect(read('capacitor.config.ts')).toContain("appName: 'James Nutrition'")
    const g = read('android/app/build.gradle')
    expect(g).toContain('namespace = "de.jamesnutrition.app"')
    expect(g).toContain('applicationId "de.jamesnutrition.app"')
    expect(g).toContain('versionName "0.13.14-test"')
    expect(read('android/app/src/main/res/values/strings.xml')).toContain('<string name="app_name">James Nutrition</string>')
    expect(read('android/app/src/main/java/de/jamesnutrition/app/MainActivity.java')).toContain('package de.jamesnutrition.app;')
    expect(read('android/app/src/main/java/de/jamesnutrition/app/SecureStorePlugin.java')).toContain('package de.jamesnutrition.app;')
    expect(JSON.parse(read('package.json')).name).toBe('james-nutrition')
    expect(JSON.parse(read('public/manifest.webmanifest')).name).toBe('James Nutrition')
  })

  it('Speicher-Kennungen tragen das neue Präfix', () => {
    expect(read('src/secureStore.ts')).toContain("'james-secret-'")
    expect(read('src/connection.ts')).toContain('james-backend-url-v1')
  })

  it('kein Verweis auf den früheren Namen in Quellen, Android-Quellen, Skripten, Tests und Doku', () => {
    const skip = (p: string) => /node_modules|\.venv|\.git$|\/build$|dist|assets\/public|\.gradle|bls40\.json|\.png$|\.jks$|\.webp$/.test(p) || p.endsWith('/__pycache__')
    const files = [
      ...walk('src', skip), ...walk('docs', skip), ...walk('backend', skip), ...walk('scripts', skip), ...walk('e2e', skip),
      ...walk('android/app/src/main', skip), ...walk('public', skip),
      'README.md', 'CLAUDE.md', 'IMPLEMENTATION_STATUS.md', 'package.json', 'capacitor.config.ts', 'index.html', 'android/app/build.gradle',
    ].filter((f) => !/\.(pyc|ico|jpg)$/.test(f))
    const hits = files.filter((f) => OLD.test(read(f)) || OLD.test(f))
    expect(hits).toEqual([])
  })
})
