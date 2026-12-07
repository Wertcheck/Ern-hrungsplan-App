/** Ablauf eines Abgleichs (ohne React): holt den Server-Stand, entscheidet (core.decide) und führt Upload/Download aus. */
import type { AppState } from '../domain/types'
import { SyncClient, SyncError } from './client'
import { hashOf, isPristine, decide, mergeRemote, payloadOf, type SyncMeta } from './core'

export type UploadOutcome = { status: 'uploaded'; meta: SyncMeta }
export type SyncOutcome =
  | UploadOutcome
  | { status: 'downloaded'; meta: SyncMeta; state: AppState }
  | { status: 'up-to-date' | 'empty'; meta: SyncMeta }
  | { status: 'conflict'; remoteRevision: number; remoteUpdatedAt: string; remoteState: unknown }

export async function runSync(client: SyncClient, local: AppState, meta: SyncMeta | null, clientId: string, now: () => string = () => new Date().toISOString()): Promise<SyncOutcome> {
  const remote = await client.get()
  // Leer = kein Datenstand (der Revisionszähler läuft nach „Server-Daten löschen“ weiter und wird nie wiederverwendet)
  const empty = remote.state == null, h = hashOf(local), d = decide(meta, empty ? 0 : remote.revision, h, isPristine(local))
  if (d === 'noop') return empty ? { status: 'empty', meta: meta ?? { revision: remote.revision, hash: h, at: null, clientId } } : { status: 'up-to-date', meta: { revision: remote.revision, hash: h, at: meta?.at ?? now(), clientId } }
  if (d === 'conflict') return { status: 'conflict', remoteRevision: remote.revision, remoteUpdatedAt: remote.updated_at, remoteState: remote.state }
  if (d === 'download') {
    const m = mergeRemote(local, remote.state)
    if (!m.ok) throw new SyncError('invalid', m.error)
    return { status: 'downloaded', state: m.state, meta: { revision: remote.revision, hash: hashOf(m.state), at: now(), clientId } }
  }
  return upload(client, local, remote.revision, clientId, now)
}

export async function upload(client: SyncClient, local: AppState, baseRevision: number, clientId: string, now: () => string = () => new Date().toISOString()): Promise<UploadOutcome> {
  const r = await client.put(baseRevision, clientId, payloadOf(local))
  return { status: 'uploaded', meta: { revision: r.revision, hash: hashOf(local), at: now(), clientId } }
}
