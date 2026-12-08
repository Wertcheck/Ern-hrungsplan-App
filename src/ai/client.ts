import { SseParser } from './sse'
import { apiBase, authHeader } from '../connection'
import type { AiSettings, AiStatus, ChatEvents, ChatRequestBody, ModelList, ProviderName, UsageSummary } from './types'

/** Fehlerklassen, die die UI unterscheiden muss (Offline ≠ Backend aus ≠ Anbieterfehler). */
export class AiError extends Error {
  constructor(public code: 'offline' | 'backend_unreachable' | 'http' | 'stream' | 'aborted', message: string, public status?: number, public apiCode?: string, public retryAfter?: number) { super(message) }
}

const sanitize = (s: string) => s.replace(/(sk-[A-Za-z0-9_-]{6,}|Bearer\s+\S+)/g, '[entfernt]').slice(0, 300)

export interface ClientOptions { baseUrl?: string; headers?: () => Record<string, string>; fetchImpl?: typeof fetch; online?: () => boolean; timeoutMs?: number }

/** Kommunikation ausschließlich mit dem lokalen Backend (/api). Es werden nie Schlüssel gelesen oder gesendet. */
export class AiClient {
  private fixedBase: string | null
  private extraHeaders: () => Record<string, string>
  private f: typeof fetch
  private online: () => boolean
  private timeoutMs: number
  constructor(o: ClientOptions = {}) {
    // Ohne feste Adresse gilt die konfigurierte Verbindung (Android: Server-URL aus den Einstellungen; Browser: /api desselben Ursprungs)
    this.fixedBase = o.baseUrl !== undefined ? o.baseUrl.replace(/\/$/, '') : null
    this.extraHeaders = o.headers ?? (o.baseUrl !== undefined ? () => ({}) : authHeader)
    this.f = o.fetchImpl ?? ((...a) => fetch(...a))
    this.online = o.online ?? (() => (typeof navigator === 'undefined' ? true : navigator.onLine))
    this.timeoutMs = o.timeoutMs ?? 15000
  }

  /** Aktuelle API-Basis; wirft eine verständliche Meldung, wenn in der Android-App noch kein Server eingerichtet ist. */
  private get base(): string {
    const b = this.fixedBase ?? apiBase()
    if (b === null) throw new AiError('backend_unreachable', 'Es ist noch kein Server eingerichtet (Einstellungen → Server-Verbindung). Die App arbeitet bis dahin vollständig lokal.')
    return b
  }

  private async req<T>(path: string, init: RequestInit = {}): Promise<T> {
    if (!this.online()) throw new AiError('offline', 'Keine Internetverbindung. Die KI ist offline nicht erreichbar; alle übrigen Funktionen der App arbeiten weiter.')
    const base = this.base // vor dem try: eine fehlende Server-Einrichtung soll ihre eigene Meldung behalten
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), this.timeoutMs)
    let res: Response
    try { res = await this.f(`${base}${path}`, { ...init, signal: init.signal ?? ctl.signal, headers: { 'Content-Type': 'application/json', ...this.extraHeaders(), ...(init.headers ?? {}) } }) }
    catch (e) { throw new AiError((e as Error).name === 'AbortError' ? 'aborted' : 'backend_unreachable', 'Das KI-Backend ist nicht erreichbar (PC aus, Tailscale getrennt oder Backend gestoppt?). Die restliche App ist nicht betroffen.') }
    finally { clearTimeout(t) }
    if (!res.ok) throw await this.httpError(res)
    return (await res.json()) as T
  }

  private async httpError(res: Response): Promise<AiError> {
    let code: string | undefined, msg = `Fehler ${res.status}`
    try { const j = await res.json(); code = j?.error?.code; msg = sanitize(String(j?.error?.message ?? msg)) } catch { /* kein JSON (z. B. Proxy-Fehler wenn Backend aus ist) */ }
    if (res.status >= 502 && !code) return new AiError('backend_unreachable', 'Das KI-Backend ist nicht erreichbar. Die restliche App ist nicht betroffen.', res.status)
    return new AiError('http', msg, res.status, code, Number(res.headers.get('Retry-After')) || undefined)
  }

  /** Sprache → Text über das Backend (Schlüssel bleiben dort). Das Audio wird nur im Speicher gehalten und nie gespeichert. */
  async transcribe(audio: Blob, language = 'de', signal?: AbortSignal, provider: 'openai' | 'mock' = 'openai'): Promise<{ text: string; provider: string; model: string }> {
    if (!this.online()) throw new AiError('offline', 'Keine Internetverbindung. Die Spracherkennung braucht den Server; Tippen und Regel-Befehle funktionieren weiter.')
    const base = this.base
    const form = new FormData(); form.append('audio', audio, `aufnahme.${audio.type.includes('mp4') ? 'm4a' : audio.type.includes('ogg') ? 'ogg' : 'webm'}`); form.append('language', language); form.append('provider', provider) // Spracherkennung läuft über OpenAI (Anthropic bietet keine Audio-Eingabe), unabhängig vom Chat-Anbieter; „mock“ nur für Tests
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 40_000)
    signal?.addEventListener('abort', () => ctl.abort(), { once: true })
    let res: Response
    try { res = await this.f(`${base}/ai/transcribe`, { method: 'POST', headers: this.extraHeaders(), body: form, signal: ctl.signal }) } // kein Content-Type setzen: der Browser ergänzt die Multipart-Grenze
    catch (e) { throw new AiError((e as Error).name === 'AbortError' ? 'aborted' : 'backend_unreachable', (e as Error).name === 'AbortError' ? 'Zeitüberschreitung bei der Spracherkennung.' : 'Der Server ist nicht erreichbar. Die Spracherkennung ist derzeit nicht möglich.') }
    finally { clearTimeout(t) }
    if (!res.ok) throw await this.httpError(res)
    return (await res.json()) as { text: string; provider: string; model: string }
  }

  /** Ohne Anmeldung abrufbar: ist ein Token nötig, und ist das gespeicherte gültig? */
  authStatus() { return this.req<{ required: boolean; authenticated: boolean; user: string | null }>('/auth/status') }
  status() { return this.req<AiStatus>('/ai/status') }
  getSettings() { return this.req<AiSettings>('/ai/settings') }
  updateSettings(patch: Partial<Omit<AiSettings, 'models'>> & { models?: Partial<AiSettings['models']> }) { return this.req<AiSettings>('/ai/settings', { method: 'PUT', body: JSON.stringify(patch) }) }
  models(provider: Exclude<ProviderName, 'mock'>) { return this.req<ModelList>(`/ai/models?provider=${provider}`) }
  test(provider: ProviderName) { return this.req<{ ok: boolean; provider: string; latency_ms: number; detail: string | null }>('/ai/test', { method: 'POST', body: JSON.stringify({ provider }) }) }
  usage() { return this.req<UsageSummary & { recent: unknown[] }>('/ai/usage') }

  /** Streamt eine Antwort. Abbruch über `signal`. Rückgabe: true, wenn `done` empfangen wurde. */
  async chat(body: ChatRequestBody, ev: ChatEvents, signal?: AbortSignal): Promise<boolean> {
    if (!this.online()) throw new AiError('offline', 'Keine Internetverbindung. Die KI ist offline nicht erreichbar; alle übrigen Funktionen der App arbeiten weiter.')
    const base = this.base
    let res: Response
    try { res = await this.f(`${base}/ai/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...this.extraHeaders() }, body: JSON.stringify(body), signal }) }
    catch (e) { throw new AiError((e as Error).name === 'AbortError' ? 'aborted' : 'backend_unreachable', (e as Error).name === 'AbortError' ? 'Abgebrochen.' : 'Das KI-Backend ist nicht erreichbar. Die restliche App ist nicht betroffen.') }
    if (!res.ok) throw await this.httpError(res)
    if (!res.body) throw new AiError('stream', 'Der Browser unterstützt keine Streaming-Antworten.')
    const reader = res.body.getReader(), dec = new TextDecoder(), p = new SseParser()
    let done = false
    try {
      for (;;) {
        const { value, done: end } = await reader.read()
        if (end) break
        for (const e of p.push(dec.decode(value, { stream: true }))) {
          const d = e.data as never
          if (e.event === 'meta') ev.meta?.(d)
          else if (e.event === 'delta') ev.delta?.((d as { text: string }).text)
          else if (e.event === 'actions') ev.actions?.(d)
          else if (e.event === 'usage') ev.usage?.(d)
          else if (e.event === 'error') ev.error?.(d)
          else if (e.event === 'done') done = true
        }
      }
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw new AiError('aborted', 'Abgebrochen.')
      throw new AiError('stream', 'Die Verbindung wurde während der Antwort unterbrochen. Bereits erhaltener Text bleibt erhalten.')
    } finally { try { reader.releaseLock() } catch { /* ignorieren */ } }
    return done
  }
}
