import { describe, expect, it } from 'vitest'
import { defaultState } from '../domain/defaults'
import { CASE_TODAY, baseState } from '../ai/local/cases'
import { commit } from '../ai/engine'
import { SyncClient, SyncError } from './client'
import { decide, hashOf, isPristine, mergeRemote, payloadOf, type SyncMeta } from './core'
import { runSync, upload } from './engine'

/** In-Memory-Server nach dem Backend-Vertrag (GET/PUT/DELETE /api/sync/state, Revisionen, 409). */
function server(opts: { token?: string } = {}) {
  let rev = 0, state: unknown = null, at = '1970-01-01T00:00:00Z', calls = 0
  const f: typeof fetch = async (url, init) => {
    calls++
    const h = new Headers((init?.headers ?? {}) as HeadersInit)
    if (opts.token && h.get('Authorization') !== `Bearer ${opts.token}`) return new Response(JSON.stringify({ error: { code: 'unauthorized', message: 'x' } }), { status: 401 })
    const m = init?.method ?? 'GET'
    if (!String(url).endsWith('/api/sync/state')) return new Response('nf', { status: 404 })
    if (m === 'GET') return new Response(JSON.stringify({ revision: rev, updated_at: at, data_version: 1, state }), { status: 200 })
    if (m === 'DELETE') { rev = 0; state = null; return new Response(null, { status: 204 }) }
    const b = JSON.parse(String(init?.body))
    if (b.base_revision !== rev) return new Response(JSON.stringify({ error: { code: 'conflict', message: 'c', server_revision: rev, server_updated_at: at } }), { status: 409 })
    rev++; state = b.state; at = `2026-12-07T10:00:0${rev}Z`
    return new Response(JSON.stringify({ revision: rev, updated_at: at }), { status: 200 })
  }
  return { f, get rev() { return rev }, get state() { return state }, get calls() { return calls } }
}
const edited = (s = baseState()) => { const r = commit([{ type: 'update_shopping_list', op: 'add', name: 'Milch' }], s, 'user', CASE_TODAY); if (!r.ok) throw new Error(r.reason); return r.state }

describe('Abgleich-Kern', () => {
  it('Hash erkennt Inhaltsänderungen, ignoriert gerätespezifische KI-Daten', () => {
    const s = baseState(), h = hashOf(s)
    expect(hashOf({ ...s, ai: { ...s.ai, consent: true, chat: [{ id: '1', role: 'user', content: 'x', ts: 't' }] } })).toBe(h)
    expect(hashOf(edited(s))).not.toBe(h)
  })
  it('Payload enthält keinen Chat und keine Einwilligungen', () => {
    const p = payloadOf({ ...baseState(), ai: { consent: true, voiceConsent: true, share: { body: true, plan: true, shopping: true, progress: true, foodPrefs: true }, chat: [{ id: '1', role: 'user', content: 'geheim', ts: 't' }] } })
    expect(JSON.stringify(p)).not.toContain('geheim'); expect(p.ai.consent).toBe(false); expect(p.ai.voiceConsent).toBeUndefined()
  })
  const m = (revision: number, hash: string): SyncMeta => ({ revision, hash, at: null, clientId: 'c' })
  it.each([
    ['Server leer, Gerät mit Daten', null, 0, 'h', false, 'upload'], ['Server leer, Gerät leer', null, 0, 'h', true, 'noop'],
    ['neues Gerät ohne Daten, Server hat Daten', null, 3, 'h', true, 'download'], ['neues Gerät MIT Daten, Server hat Daten', null, 3, 'h', false, 'conflict'],
    ['gleich', m(3, 'h'), 3, 'h', false, 'noop'], ['nur lokal geändert', m(3, 'old'), 3, 'h', false, 'upload'],
    ['nur Server geändert', m(2, 'h'), 3, 'h', false, 'download'], ['beide geändert', m(2, 'old'), 3, 'h', false, 'conflict'],
    ['Server älter als Gerät kennt', m(5, 'h'), 3, 'h', false, 'conflict'],
  ] as const)('%s → %s', (_n, meta, rr, hash, pristine, exp) => { expect(decide(meta, rr, hash, pristine)).toBe(exp) })
  it('mergeRemote: übernimmt Server-Daten, behält lokale KI-Einstellungen, verwirft Ungültiges', () => {
    const local = { ...baseState(), ai: { ...baseState().ai, consent: true } }, remote = payloadOf(edited())
    const ok = mergeRemote(local, JSON.parse(JSON.stringify(remote))); if (!ok.ok) throw new Error(ok.error)
    expect(ok.state.ai.consent).toBe(true); expect(ok.state.shopping.manual.some(x => x.name === 'Milch')).toBe(true)
    expect(mergeRemote(local, { version: 2 }).ok).toBe(false); expect(mergeRemote(local, 'müll').ok).toBe(false)
  })
  it('isPristine', () => { expect(isPristine(defaultState())).toBe(true); expect(isPristine(baseState())).toBe(false) })
})

describe('Abgleich-Ablauf mit In-Memory-Server', () => {
  const cid = 'dev-a'
  it('Gerät A lädt hoch; Gerät B (neu) übernimmt; Änderung auf B kommt per Abgleich zu A; beide ändern → Konflikt', async () => {
    const srv = server(), A = new SyncClient(srv.f, () => true), B = new SyncClient(srv.f, () => true)
    let a = baseState(), metaA: SyncMeta | null = null
    const r1 = await runSync(A, a, metaA, cid); expect(r1.status).toBe('uploaded'); if (r1.status !== 'uploaded') return; metaA = r1.meta; expect(srv.rev).toBe(1)
    let b = defaultState(), metaB: SyncMeta | null = null
    const r2 = await runSync(B, b, metaB, 'dev-b'); expect(r2.status).toBe('downloaded'); if (r2.status !== 'downloaded' || !r2.state) return
    b = r2.state; metaB = r2.meta; expect(b.plan?.days.length).toBe(a.plan?.days.length); expect(b.onboarded).toBe(true)
    b = edited(b); const r3 = await runSync(B, b, metaB, 'dev-b'); expect(r3.status).toBe('uploaded'); if (r3.status !== 'uploaded') return; metaB = r3.meta; expect(srv.rev).toBe(2)
    const r4 = await runSync(A, a, metaA, cid); expect(r4.status).toBe('downloaded'); if (r4.status !== 'downloaded' || !r4.state) return
    a = r4.state; metaA = r4.meta; expect(a.shopping.manual.some(x => x.name === 'Milch')).toBe(true)
    // beide ändern
    a = commit([{ type: 'update_shopping_list', op: 'add', name: 'Eier' }], a, 'user', CASE_TODAY).ok ? (commit([{ type: 'update_shopping_list', op: 'add', name: 'Eier' }], a, 'user', CASE_TODAY) as { state: typeof a }).state : a
    b = (commit([{ type: 'update_shopping_list', op: 'add', name: 'Brot' }], b, 'user', CASE_TODAY) as { state: typeof b }).state
    const rb = await runSync(B, b, metaB, 'dev-b'); expect(rb.status).toBe('uploaded'); expect(srv.rev).toBe(3)
    const ra = await runSync(A, a, metaA, cid); expect(ra.status).toBe('conflict')
    // Nutzer wählt „meinen Stand hochladen“: Server-Revision bleibt Basis → kein stilles Überschreiben ohne Wahl
    if (ra.status !== 'conflict') return
    const up = await upload(A, a, ra.remoteRevision, cid); expect(up.status).toBe('uploaded'); expect(srv.rev).toBe(4)
  })
  it('veraltete Basis-Revision beim Upload → conflict-Fehler (kein Überschreiben)', async () => {
    const srv = server(), c = new SyncClient(srv.f, () => true); await upload(c, baseState(), 0, cid)
    await expect(upload(c, edited(), 0, cid)).rejects.toMatchObject({ code: 'conflict', serverRevision: 1 })
  })
  it('offline: verständlicher Fehler, kein Netzzugriff, lokaler Stand unverändert', async () => {
    const srv = server(), c = new SyncClient(srv.f, () => false), local = baseState(), snap = JSON.stringify(local)
    await expect(runSync(c, local, null, cid)).rejects.toMatchObject({ code: 'offline' }); expect(srv.calls).toBe(0); expect(JSON.stringify(local)).toBe(snap)
  })
  it('Server nicht erreichbar / 401', async () => {
    const down = new SyncClient((async () => { throw new TypeError('network') }) as typeof fetch, () => true); await expect(down.get()).rejects.toMatchObject({ code: 'unreachable' })
    const srv = server({ token: 'x'.repeat(30) }), c = new SyncClient(srv.f, () => true); await expect(c.get()).rejects.toBeInstanceOf(SyncError); await expect(c.get()).rejects.toMatchObject({ code: 'unauthorized' })
  })
  it('Löschen auf dem Server (Löschkonzept) setzt Revision zurück', async () => {
    const srv = server(), c = new SyncClient(srv.f, () => true); await upload(c, baseState(), 0, cid); await c.remove(); expect(srv.rev).toBe(0); expect(srv.state).toBeNull()
  })
})
