import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useStore } from '../store'
import { STORAGE_PREFIX, parseState } from '../domain/persistence'
import type { AppState } from '../domain/types'
import { apiBase, subscribeConnection } from '../connection'
import { SyncClient, SyncError } from './client'
import { hashOf, mergeRemote, type SyncMeta } from './core'
import { runSync, upload } from './engine'

// Schlüssel mit Präfix „ernaehrungsplan-“ → „Alle Daten löschen“ entfernt sie mit
const META_KEY = `${STORAGE_PREFIX}sync-meta`, BACKUP_KEY = `${STORAGE_PREFIX}sync-backup`, CLIENT_KEY = `${STORAGE_PREFIX}client-id`, AUTO_KEY = `${STORAGE_PREFIX}sync-auto`
const ls = (): Storage | null => { try { return localStorage } catch { return null } }
const readMeta = (): SyncMeta | null => { try { const j = JSON.parse(ls()?.getItem(META_KEY) ?? 'null'); return j && typeof j.revision === 'number' && typeof j.hash === 'string' ? j : null } catch { return null } }
const writeMeta = (m: SyncMeta | null) => { try { if (m) ls()?.setItem(META_KEY, JSON.stringify(m)); else ls()?.removeItem(META_KEY) } catch { /* Speicher voll/gesperrt */ } }
const clientId = (): string => { const s = ls(); let id = s?.getItem(CLIENT_KEY) ?? ''; if (!/^[A-Za-z0-9._:-]{8,64}$/.test(id)) { id = `dev-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`; try { s?.setItem(CLIENT_KEY, id) } catch { /* ignorieren */ } } return id }

export type SyncStatus = 'idle' | 'syncing' | 'ok' | 'conflict' | 'error'
export interface Conflict { remoteRevision: number; remoteUpdatedAt: string; remoteState: unknown }
export interface SyncApi {
  configured: boolean; status: SyncStatus; message: string | null; lastAt: string | null; conflict: Conflict | null; auto: boolean; hasBackup: boolean
  setAuto: (v: boolean) => void; syncNow: () => Promise<void>; useServer: () => Promise<void>; useMine: () => Promise<void>; dismissConflict: () => void; removeServerData: () => Promise<void>; restoreBackup: () => void
}
const Ctx = createContext<SyncApi | null>(null)
export const useSync = () => { const c = useContext(Ctx); if (!c) throw new Error('SyncProvider fehlt'); return c }

export function SyncProvider({ children, client }: { children: ReactNode; client?: SyncClient }) {
  const { state, replace } = useStore()
  const cl = useMemo(() => client ?? new SyncClient(), [client])
  const stateRef = useRef<AppState>(state); stateRef.current = state
  const [status, setStatus] = useState<SyncStatus>('idle')
  const [message, setMessage] = useState<string | null>(null)
  const [lastAt, setLastAt] = useState<string | null>(() => readMeta()?.at ?? null)
  const [conflict, setConflict] = useState<Conflict | null>(null)
  const [auto, setAutoState] = useState<boolean>(() => ls()?.getItem(AUTO_KEY) === '1')
  const [configured, setConfigured] = useState(() => apiBase() !== null)
  const [hasBackup, setHasBackup] = useState(() => !!ls()?.getItem(BACKUP_KEY))
  const busy = useRef(false)
  useEffect(() => subscribeConnection(() => setConfigured(apiBase() !== null)), [])

  /** Sicherung des lokalen Stands vor dem Überschreiben. Gelingt sie nicht (Speicher voll), wird NICHT überschrieben. */
  const backupLocal = (s: AppState): boolean => { try { ls()?.setItem(BACKUP_KEY, JSON.stringify(s)); setHasBackup(true); return true } catch { return false } }
  const NO_BACKUP = 'Der Server-Stand wurde nicht übernommen: Auf diesem Gerät ist zu wenig Speicher für die Sicherheitskopie deines aktuellen Stands. Exportiere deine Daten (Einstellungen) und versuche es erneut.'
  const fail = useCallback((e: unknown) => { setStatus('error'); setMessage(e instanceof SyncError ? e.message : 'Der Abgleich ist fehlgeschlagen. Die Daten auf diesem Gerät sind unverändert.') }, [])

  const syncNow = useCallback(async () => {
    if (busy.current) return
    busy.current = true; setStatus('syncing'); setMessage(null)
    const local = stateRef.current, h0 = hashOf(local)
    try {
      const o = await runSync(cl, local, readMeta(), clientId())
      if (o.status === 'conflict') { setConflict({ remoteRevision: o.remoteRevision, remoteUpdatedAt: o.remoteUpdatedAt, remoteState: o.remoteState }); setStatus('conflict'); setMessage('Dieses Gerät und der Server wurden unterschiedlich geändert. Bitte entscheide, welcher Stand gelten soll.'); return }
      if (o.status === 'downloaded') {
        if (hashOf(stateRef.current) !== h0) { setStatus('error'); setMessage('Während des Abgleichs wurde etwas geändert. Bitte noch einmal abgleichen.'); return }
        if (!backupLocal(local)) { setStatus('error'); setMessage(NO_BACKUP); return }
        replace(o.state)
      }
      writeMeta(o.meta); setLastAt(o.meta.at); setStatus('ok')
      setMessage(o.status === 'uploaded' ? 'Dein Stand wurde auf den Server übertragen.' : o.status === 'downloaded' ? 'Der Server-Stand wurde übernommen.' : o.status === 'empty' ? 'Auf dem Server liegen noch keine Daten.' : 'Alles aktuell.')
    } catch (e) { fail(e) } finally { busy.current = false }
  }, [cl, replace, fail])

  const useServer = useCallback(async () => {
    if (!conflict) return
    const m = mergeRemote(stateRef.current, conflict.remoteState)
    if (!m.ok) { setStatus('error'); setMessage(m.error); return }
    if (busy.current) return
    if (!backupLocal(stateRef.current)) { setStatus('error'); setMessage(NO_BACKUP); return }
    replace(m.state)
    const meta: SyncMeta = { revision: conflict.remoteRevision, hash: hashOf(m.state), at: new Date().toISOString(), clientId: clientId() }
    writeMeta(meta); setLastAt(meta.at); setConflict(null); setStatus('ok'); setMessage('Der Server-Stand wurde übernommen. Dein bisheriger Stand liegt als Sicherung auf diesem Gerät.')
  }, [conflict, replace])

  const useMine = useCallback(async () => {
    if (!conflict || busy.current) return
    busy.current = true; setStatus('syncing')
    try { const o = await upload(cl, stateRef.current, conflict.remoteRevision, clientId()); writeMeta(o.meta); setLastAt(o.meta.at); setConflict(null); setStatus('ok'); setMessage('Dein Stand wurde auf den Server übertragen (der Server behält die letzten drei Vorversionen als Sicherung).') }
    catch (e) { if (e instanceof SyncError && e.code === 'conflict') { setConflict(null); setStatus('idle'); setMessage('Der Server wurde zwischenzeitlich erneut geändert. Bitte noch einmal abgleichen.') } else fail(e) }
    finally { busy.current = false }
  }, [conflict, cl, fail])

  const removeServerData = useCallback(async () => {
    if (busy.current) return
    busy.current = true; setStatus('syncing')
    try { await cl.remove(); writeMeta(null); setLastAt(null); setConflict(null); setStatus('ok'); setMessage('Alle Daten dieses Kontos wurden auf dem Server gelöscht. Die Daten auf diesem Gerät bleiben erhalten.') } catch (e) { fail(e) } finally { busy.current = false }
  }, [cl, fail])

  const restoreBackup = useCallback(() => {
    try { const raw = ls()?.getItem(BACKUP_KEY); if (!raw) return; const r = parseState(JSON.parse(raw), 'import'); if (!r.ok) { setMessage('Die Sicherung ist beschädigt und wurde nicht wiederhergestellt.'); return } replace(r.state); ls()?.removeItem(BACKUP_KEY); setHasBackup(false); setStatus('idle'); setMessage('Die Sicherung wurde wiederhergestellt. Ein erneuter Abgleich meldet ggf. einen Konflikt.') } catch { setMessage('Die Sicherung konnte nicht gelesen werden.') }
  }, [replace])

  const setAuto = useCallback((v: boolean) => { setAutoState(v); try { ls()?.setItem(AUTO_KEY, v ? '1' : '0') } catch { /* ignorieren */ } }, [])

  // Automatisch (nur wenn eingeschaltet und Server eingerichtet): beim Start, bei Wiederverbindung, verzögert nach Änderungen
  useEffect(() => { if (!auto || !configured) return; const t = setTimeout(() => void syncNow(), 3000); return () => clearTimeout(t) }, [auto, configured, syncNow])
  useEffect(() => { if (!auto || !configured) return; const on = () => void syncNow(); window.addEventListener('online', on); return () => window.removeEventListener('online', on) }, [auto, configured, syncNow])
  const h = useMemo(() => hashOf(state), [state])
  useEffect(() => { if (!auto || !configured || conflict) return; const m = readMeta(); if (m && m.hash === h) return; const t = setTimeout(() => void syncNow(), 20_000); return () => clearTimeout(t) }, [h, auto, configured, conflict, syncNow])

  const api: SyncApi = { configured, status, message, lastAt, conflict, auto, hasBackup, setAuto, syncNow, useServer, useMine, dismissConflict: () => { setConflict(null); setStatus('idle') }, removeServerData, restoreBackup }
  return <Ctx.Provider value={api}>{children}</Ctx.Provider>
}
