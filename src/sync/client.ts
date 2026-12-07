import { apiBase, authHeader } from '../connection'

export class SyncError extends Error {
  constructor(public code: 'not_configured' | 'offline' | 'unreachable' | 'unauthorized' | 'conflict' | 'too_large' | 'invalid' | 'server', message: string, public serverRevision?: number) { super(message); this.name = 'SyncError' }
}
export interface RemoteState { revision: number; updated_at: string; data_version: number | null; state: unknown | null }

export class SyncClient {
  constructor(private f: typeof fetch = (...a) => fetch(...a), private online: () => boolean = () => (typeof navigator === 'undefined' ? true : navigator.onLine)) {}

  private async req<T>(method: string, body?: unknown): Promise<T | null> {
    const base = apiBase()
    if (base === null) throw new SyncError('not_configured', 'Es ist noch kein Server eingerichtet (Einstellungen → Server-Verbindung).')
    if (!this.online()) throw new SyncError('offline', 'Keine Internetverbindung. Der Abgleich wird später nachgeholt; alle Daten bleiben auf diesem Gerät.')
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 30_000)
    let res: Response
    try { res = await this.f(`${base}/sync/state`, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...authHeader() }, body: body !== undefined ? JSON.stringify(body) : undefined, signal: ctl.signal }) }
    catch { throw new SyncError('unreachable', 'Der Server ist nicht erreichbar. Die Daten bleiben unverändert auf diesem Gerät.') }
    finally { clearTimeout(t) }
    if (res.status === 204) return null
    if (res.ok) return (await res.json()) as T
    let code: string | undefined, msg = `Fehler ${res.status}`, rev: number | undefined
    try { const j = await res.json(); code = j?.error?.code; msg = String(j?.error?.message ?? msg).slice(0, 300); rev = j?.error?.server_revision } catch { /* kein JSON */ }
    if (res.status === 401) throw new SyncError('unauthorized', 'Der Server hat das Token abgelehnt. Bitte unter „Server-Verbindung“ prüfen.')
    if (res.status === 409 || code === 'conflict') throw new SyncError('conflict', 'Der Server-Stand hat sich inzwischen geändert.', rev)
    if (res.status === 413) throw new SyncError('too_large', 'Die Daten sind für den Abgleich zu groß.')
    if (res.status === 422) throw new SyncError('invalid', msg)
    throw new SyncError('server', res.status >= 500 ? 'Der Server hat einen Fehler gemeldet. Bitte später erneut versuchen.' : msg)
  }
  async get(): Promise<RemoteState> { return (await this.req<RemoteState>('GET')) as RemoteState }
  async put(baseRevision: number, clientId: string, state: unknown): Promise<{ revision: number; updated_at: string }> { return (await this.req<{ revision: number; updated_at: string }>('PUT', { base_revision: baseRevision, client_id: clientId, state })) as { revision: number; updated_at: string } }
  async remove(): Promise<void> { await this.req('DELETE') }
}
