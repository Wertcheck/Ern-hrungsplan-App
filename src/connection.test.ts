import { afterEach, describe, expect, it } from 'vitest'
import { apiBase, authHeader, getConnection, normalizeBaseUrl, saveConnection } from './connection'

describe('Server-Adresse', () => {
  const ok = (s: string) => { const r = normalizeBaseUrl(s); if (!r.ok) throw new Error(r.error); return r.url }
  const bad = (s: string) => { const r = normalizeBaseUrl(s); expect(r.ok, s).toBe(false); return r.ok ? '' : r.error }
  it('akzeptiert HTTPS, normalisiert Schrägstriche und Leerraum', () => {
    expect(ok(' https://ernaehrung.example/ ')).toBe('https://ernaehrung.example'); expect(ok('https://h.example:8443/pfad/')).toBe('https://h.example:8443/pfad')
  })
  it('http nur für localhost/127.0.0.1', () => { expect(ok('http://localhost:8787')).toBe('http://localhost:8787'); expect(ok('http://127.0.0.1:8787')).toBe('http://127.0.0.1:8787'); expect(bad('http://192.168.1.5:8787')).toMatch(/HTTPS/); expect(bad('http://example.org')).toMatch(/HTTPS/) })
  it('lehnt Müll, leere Eingaben und Zugangsdaten in der Adresse ab', () => { bad(''); bad('   '); bad('kein url'); bad('ftp://x.example'); expect(bad('https://user:pw@x.example')).toMatch(/Zugangsdaten/) })
})

describe('Verbindungszustand', () => {
  afterEach(async () => { await saveConnection(null, null) })
  it('Browser ohne Konfiguration: /api desselben Ursprungs, kein Authorization-Header', async () => { await saveConnection(null, null); expect(apiBase()).toBe('/api'); expect(authHeader()).toEqual({}) })
  it('konfiguriert: absolute API-Adresse und Bearer-Token', async () => {
    await saveConnection('https://s.example', 'tok-1234567890'); expect(apiBase()).toBe('https://s.example/api'); expect(authHeader()).toEqual({ Authorization: 'Bearer tok-1234567890' }); expect(getConnection().baseUrl).toBe('https://s.example')
  })
})
