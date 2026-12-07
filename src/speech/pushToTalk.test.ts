import { describe, expect, it } from 'vitest'
import { PushToTalk, PttError, type PttDeps, type RecorderLike } from './pushToTalk'

class FakeRec implements RecorderLike {
  state = 'inactive'; mimeType = 'audio/webm;codecs=opus'
  ondataavailable: ((e: { data: Blob }) => void) | null = null; onstop: (() => void) | null = null; onerror: ((e: unknown) => void) | null = null
  constructor(private bytes = 3000) {}
  start() { this.state = 'recording' }
  // wie das echte MediaRecorder: Daten und stop-Ereignis kommen asynchron nach stop()
  stop() { this.state = 'inactive'; queueMicrotask(() => { this.ondataavailable?.({ data: new Blob([new Uint8Array(this.bytes)]) }); this.onstop?.() }) }
}
function setup(o: { bytes?: number; getStreamError?: { name: string } | Error } = {}) {
  let t = 0; const timers = new Map<number, () => void>(); let id = 0, stopped = 0, streams = 0
  const rec = new FakeRec(o.bytes)
  const deps: PttDeps = {
    getStream: async () => { if (o.getStreamError) throw o.getStreamError; streams++; return { getTracks: () => [{ stop: () => { stopped++ } }] } },
    createRecorder: () => rec, now: () => t, setTimer: fn => { timers.set(++id, fn); return id }, clearTimer: h => { timers.delete(h as number) },
  }
  return { deps, rec, advance: (ms: number) => { t += ms }, fire: () => { for (const f of [...timers.values()]) f() }, get stopped() { return stopped }, get streams() { return streams }, timers }
}

describe('PushToTalk', () => {
  it('Normalfall: halten → loslassen → Audio im Speicher; Mikrofon freigegeben', async () => {
    const s = setup(), p = new PushToTalk(s.deps)
    await p.start(); expect(p.state).toBe('recording'); s.advance(1500)
    const a = await p.stop()
    expect(a.durationMs).toBe(1500); expect(a.mimeType).toBe('audio/webm'); expect(a.blob.size).toBeGreaterThan(0); expect(p.state).toBe('idle'); expect(s.stopped).toBe(1); expect(s.timers.size).toBe(0)
  })
  it('zu kurze Aufnahme wird verworfen (too_short) und das Mikrofon freigegeben', async () => {
    const s = setup(), p = new PushToTalk(s.deps); await p.start(); s.advance(150)
    await expect(p.stop()).rejects.toMatchObject({ code: 'too_short' }); expect(p.state).toBe('idle'); expect(s.stopped).toBe(1)
  })
  it('leere Aufnahme (0 Byte) → too_short', async () => { const s = setup({ bytes: 0 }), p = new PushToTalk(s.deps); await p.start(); s.advance(2000); await expect(p.stop()).rejects.toMatchObject({ code: 'too_short' }) })
  it('Berechtigung verweigert / kein Mikrofon / nicht unterstützt → verständliche Fehlercodes, kein hängender Zustand', async () => {
    for (const [name, code] of [['NotAllowedError', 'permission'], ['SecurityError', 'permission'], ['NotFoundError', 'no_device'], ['NotSupportedError', 'unsupported']] as const) {
      const s = setup({ getStreamError: { name } }), p = new PushToTalk(s.deps)
      await expect(p.start()).rejects.toMatchObject({ code }); expect(p.state).toBe('idle')
    }
    const s2 = setup({ getStreamError: new Error('x') }), p2 = new PushToTalk(s2.deps); await expect(p2.start()).rejects.toBeInstanceOf(PttError)
  })
  it('Zeitlimit beendet die Aufnahme automatisch und meldet das über onLimit', async () => {
    const s = setup(); let limit = 0, audio: Promise<{ durationMs: number }> | null = null
    const p = new PushToTalk(s.deps, { maxMs: 5000, onLimit: a => { limit++; audio = a } })
    await p.start(); s.advance(5000); s.fire()
    expect(limit).toBe(1); expect((await audio!).durationMs).toBe(5000) // das Audio geht beim automatischen Stopp nicht verloren
    expect(p.state).toBe('idle'); expect(s.stopped).toBe(1)
  })
  it('Abbrechen verwirft alles und gibt das Mikrofon frei; ausstehendes stop() schlägt fehl', async () => {
    const s = setup(), p = new PushToTalk(s.deps); await p.start(); s.advance(2000)
    const pending = p.stop().catch(e => e); p.cancel()
    expect(p.state).toBe('idle'); expect(s.stopped).toBe(1); expect(await pending).toBeInstanceOf(PttError)
  })
  it('Taste vor Ende der Berechtigungsabfrage losgelassen: kein Dauer-Lauschen', async () => {
    const s = setup(); let release!: (v: { getTracks(): { stop(): void }[] }) => void
    s.deps.getStream = () => new Promise(r => { release = r })
    const p = new PushToTalk(s.deps), started = p.start(); expect(p.state).toBe('requesting')
    await expect(p.stop()).rejects.toMatchObject({ code: 'too_short' })
    release({ getTracks: () => [{ stop: () => { /* */ } }] }); await started
    expect(p.state).toBe('idle')
  })
  it('Review-Befund: cancel() während der Berechtigungsabfrage + neues start(): der erste Strom wird freigegeben (kein Mikrofon-Leck)', async () => {
    const s = setup(); const resolvers: ((v: { getTracks(): { stop(): void }[] }) => void)[] = []; let stoppedA = 0, stoppedB = 0
    s.deps.getStream = () => new Promise(r => { resolvers.push(r) })
    const p = new PushToTalk(s.deps)
    const first = p.start(); p.cancel(); const second = p.start()
    resolvers[0]({ getTracks: () => [{ stop: () => { stoppedA++ } }] }); await first
    expect(stoppedA).toBe(1)   // veralteter Strom sofort beendet
    resolvers[1]({ getTracks: () => [{ stop: () => { stoppedB++ } }] }); await second
    expect(p.state).toBe('recording'); expect(stoppedB).toBe(0); p.cancel(); expect(stoppedB).toBe(1)
  })
  it('start() während laufender Aufnahme startet nichts doppelt', async () => { const s = setup(), p = new PushToTalk(s.deps); await p.start(); await p.start(); expect(s.streams).toBe(1) })
  it('stop() ohne Aufnahme → Fehler statt Absturz', async () => { const p = new PushToTalk(setup().deps); await expect(p.stop()).rejects.toMatchObject({ code: 'failed' }) })
})
