/**
 * Push-to-talk-Aufnahme als Zustandsmaschine (ohne React, einzeln testbar).
 * Garantien: Mikrofon nur zwischen start() und stop()/cancel(); Spuren werden immer gestoppt; Audio bleibt im Speicher (Blob) und wird nie
 * gespeichert; harte Obergrenze für die Dauer; zu kurze Aufnahmen werden verworfen.
 */
import type { AudioInput } from '../ai/providers'

export type PttState = 'idle' | 'requesting' | 'recording' | 'stopping'
export type PttErrorCode = 'unsupported' | 'permission' | 'no_device' | 'failed' | 'too_short'
export class PttError extends Error { constructor(public code: PttErrorCode, message: string) { super(message); this.name = 'PttError' } }

export interface RecorderLike { state: string; ondataavailable: ((e: { data: Blob }) => void) | null; onstop: (() => void) | null; onerror: ((e: unknown) => void) | null; start(): void; stop(): void; mimeType: string }
export interface PttDeps {
  getStream(): Promise<{ getTracks(): { stop(): void }[] }>
  createRecorder(stream: { getTracks(): { stop(): void }[] }): RecorderLike
  now(): number
  setTimer(fn: () => void, ms: number): unknown
  clearTimer(h: unknown): void
}
export interface PttOptions { maxMs?: number; minMs?: number; onState?: (s: PttState) => void; /** Zeitlimit erreicht: die Aufnahme wird automatisch beendet; das Audio kommt über das übergebene Promise (sonst ginge es verloren). */
  onLimit?: (audio: Promise<AudioInput>) => void }

export class PushToTalk {
  state: PttState = 'idle'
  private stream: { getTracks(): { stop(): void }[] } | null = null
  private rec: RecorderLike | null = null
  private chunks: Blob[] = []
  private t0 = 0
  private timer: unknown = null
  private pendingStop: ((a: AudioInput | null, e?: PttError) => void) | null = null
  private cancelled = false
  private gen = 0 // jede start()/cancel()-Runde; veraltete Berechtigungsantworten werden verworfen (Mikrofon-Leck)
  constructor(private d: PttDeps, private o: PttOptions = {}) {}
  private set(s: PttState) { this.state = s; this.o.onState?.(s) }
  private release() { try { this.stream?.getTracks().forEach(t => t.stop()) } catch { /* Spur schon beendet */ } this.stream = null; this.rec = null; if (this.timer !== null) { this.d.clearTimer(this.timer); this.timer = null } }

  /** Startet die Aufnahme. Wirft PttError bei fehlender Berechtigung/Unterstützung. */
  async start(): Promise<void> {
    if (this.state !== 'idle') return
    this.cancelled = false; this.chunks = []; const gen = ++this.gen; this.set('requesting')
    try {
      const stream = await this.d.getStream()
      if (gen !== this.gen) { try { stream.getTracks().forEach(t => t.stop()) } catch { /* ignorieren */ } return } // zwischenzeitlich abgebrochen/neu gestartet: dieser Strom wird nicht benutzt
      this.stream = stream
      if (this.cancelled) { this.release(); this.set('idle'); return } // Taste wurde schon wieder losgelassen
      const rec = this.d.createRecorder(this.stream); this.rec = rec
      rec.ondataavailable = e => { if (e.data && e.data.size > 0) this.chunks.push(e.data) }
      rec.onerror = () => { const cb = this.pendingStop; this.release(); this.set('idle'); cb?.(null, new PttError('failed', 'Die Aufnahme ist fehlgeschlagen.')) }
      rec.onstop = () => this.finish()
      rec.start(); this.t0 = this.d.now(); this.set('recording')
      this.timer = this.d.setTimer(() => { const pr = this.stop(); pr.catch(() => undefined); this.o.onLimit?.(pr) }, this.o.maxMs ?? 30_000)
    } catch (e) {
      this.release(); this.set('idle')
      const n = (e as { name?: string })?.name
      if (e instanceof PttError) throw e
      if (n === 'NotAllowedError' || n === 'SecurityError') throw new PttError('permission', 'Der Zugriff auf das Mikrofon wurde nicht erlaubt. Du kannst ihn in den Android-Einstellungen unter App-Berechtigungen aktivieren.')
      if (n === 'NotFoundError' || n === 'OverconstrainedError') throw new PttError('no_device', 'Es wurde kein Mikrofon gefunden.')
      if (n === 'NotSupportedError' || e instanceof TypeError) throw new PttError('unsupported', 'Die Aufnahme wird auf diesem Gerät nicht unterstützt.')
      throw new PttError('failed', 'Die Aufnahme konnte nicht gestartet werden.')
    }
  }

  /** Beendet die Aufnahme und liefert das Audio (nur im Speicher). Zu kurz → PttError('too_short'). */
  stop(): Promise<AudioInput> {
    return new Promise((resolve, reject) => {
      if (this.state === 'requesting') { this.cancelled = true; reject(new PttError('too_short', 'Taste länger halten und dabei sprechen.')); return }
      if (this.state !== 'recording' || !this.rec) { reject(new PttError('failed', 'Es läuft keine Aufnahme.')); return }
      this.set('stopping')
      this.pendingStop = (a, err) => (a ? resolve(a) : reject(err ?? new PttError('failed', 'Die Aufnahme ist fehlgeschlagen.')))
      try { this.rec.stop() } catch { this.release(); this.set('idle'); this.pendingStop = null; reject(new PttError('failed', 'Die Aufnahme konnte nicht beendet werden.')) }
    })
  }

  /** Verwirft die Aufnahme sofort (Mikrofon wird freigegeben, nichts wird weitergegeben). */
  cancel(): void {
    this.cancelled = true; this.gen++; this.chunks = []
    const cb = this.pendingStop; this.pendingStop = null
    if (this.rec && this.rec.state !== 'inactive') { this.rec.ondataavailable = null; this.rec.onstop = null; try { this.rec.stop() } catch { /* ignorieren */ } }
    this.release(); this.set('idle'); cb?.(null, new PttError('failed', 'Aufnahme abgebrochen.'))
  }

  private finish() {
    const ms = this.d.now() - this.t0, mime = this.rec?.mimeType || 'audio/webm', cb = this.pendingStop; this.pendingStop = null
    const blob = new Blob(this.chunks, { type: mime }); this.chunks = []
    this.release(); this.set('idle')
    if (!cb) return
    if (ms < (this.o.minMs ?? 400) || blob.size === 0) cb(null, new PttError('too_short', 'Zu kurz – Taste gedrückt halten und dabei sprechen.'))
    else cb({ blob, durationMs: ms, mimeType: mime.split(';')[0] })
  }
}

// ---- Browser-Anbindung ----
export const browserSupportsRecording = (): boolean => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined'
const MIME_CANDIDATES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']

export function browserDeps(): PttDeps {
  return {
    getStream: () => navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } }),
    createRecorder: stream => {
      const mime = MIME_CANDIDATES.find(m => typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(m))
      return new MediaRecorder(stream as MediaStream, mime ? { mimeType: mime, audioBitsPerSecond: 32_000 } : { audioBitsPerSecond: 32_000 }) as unknown as RecorderLike
    },
    now: () => performance.now(), setTimer: (fn, ms) => setTimeout(fn, ms), clearTimer: h => clearTimeout(h as ReturnType<typeof setTimeout>),
  }
}
