import { Component, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { defaultState } from './domain/defaults'
import { clearAllStorage, loadFromStorage, saveAndVerify, type KV } from './domain/persistence'
import { analyzePlan, buildContext, type PlanAnalysis, type PlanContext } from './domain/planner'
import { kcalTarget } from './domain/nutrition'
import type { AppState } from './domain/types'
import { commit as engineCommit, localToday } from './ai/engine'
import { undo as engineUndoState } from './ai/engine'
import { cleanupPhotos } from './recipePhotos'

const storage = (): KV | null => { try { return window.localStorage } catch { return null } }

interface Store {
  state: AppState
  /** Ergebnis: true = gespeichert und nachgelesen. INTERN: nur Action-Engine-Pfade (Chat/Vorschau) – Seiten ändern den Zustand ausschließlich über `act`. */
  update: (fn: (s: AppState) => AppState) => boolean
  /** Einziger Schreibpfad der Oberfläche: Aktionen laufen durch die Action Engine (Validierung, Protokoll, Undo). */
  act: (commands: unknown[], source?: 'user' | 'assistant', opts?: { silent?: boolean }) => { ok: true; label: string } | { ok: false; reason: string }
  /** Letzte Änderung rückgängig machen (Engine-Undo). */
  undoLast: () => string | null
  replace: (s: AppState) => void
  /** Löscht alle lokalen Anwendungsdaten und schreibt nichts zurück */
  reset: () => string[]
  ctx: PlanContext
  analysis: PlanAnalysis | null
  target: number
  saveError: boolean
  warnings: string[]
  dismissWarnings: () => void
}
const Ctx = createContext<Store | null>(null)
export const useStore = () => { const c = useContext(Ctx); if (!c) throw new Error('Store fehlt'); return c }

export function StoreProvider({ children }: { children: ReactNode }) {
  const initial = useMemo(() => { const s = storage(); return s ? loadFromStorage(s) : { state: defaultState(), warnings: ['Der Browser-Speicher ist nicht zugänglich. Änderungen werden nicht gespeichert.'] } }, [])
  const [state, setState] = useState<AppState>(initial.state)
  const [warnings, setWarnings] = useState<string[]>(initial.warnings)
  const [saveError, setSaveError] = useState(false)
  const ref = useRef(initial.state)
  /** Speichert sofort und liest nach, BEVOR die Oberfläche neu zeichnet: „Übernommen“ kann so nie vor dem Speicherergebnis erscheinen. Nicht erreichbarer Speicher zählt als Fehler. */
  const write = useCallback((n: AppState): boolean => {
    const s = storage(), saved = !!s && saveAndVerify(s, n)
    ref.current = n; setSaveError(!saved); setState(n)
    return saved
  }, [])
  const update = useCallback((fn: (s: AppState) => AppState) => { const n = fn(ref.current); return n === ref.current ? true : write(n) }, [write])
  const replace = useCallback((s: AppState) => { write(s) }, [write])
  const act = useCallback<Store['act']>((commands, source = 'user', opts) => {
    const r = engineCommit(commands, ref.current, source, localToday())
    if (!r.ok) return r
    // silent: Ersteinrichtung – Engine-Validierung ja, aber kein Änderungsprotokoll-/Undo-Eintrag je Eingabe
    write(opts?.silent ? { ...r.state, changeLog: ref.current.changeLog } : r.state)
    const nav = commands.map(c => (c as { type?: string; page?: string })).find(c => c?.type === 'navigate')
    if (nav?.page) { try { location.hash = `#/${nav.page}` } catch { /* ohne Browser */ } }
    return { ok: true, label: r.label }
  }, [write])
  const undoLast = useCallback(() => { const u = engineUndoState(ref.current); if (!u) return null; write(u.state); return u.entry.label }, [write])
  const reset = useCallback(() => {
    const s = storage()
    const removed = s ? clearAllStorage(s) : []
    ref.current = defaultState(); setState(ref.current); setSaveError(false); setWarnings([])   // schreibt bewusst nichts zurück
    return removed
  }, [])
  // Nicht mehr benutzte Rezeptfotos beim Start entfernen – nur wenn die Daten einwandfrei geladen wurden
  useEffect(() => { if (!initial.warnings.length && typeof indexedDB !== 'undefined') void cleanupPhotos(ref.current).catch(() => undefined) }, [initial])
  const ctx = useMemo(() => buildContext(state.foods, state.recipes, state.prefs), [state.foods, state.recipes, state.prefs])
  const analysis = useMemo(() => (state.plan ? analyzePlan(state.plan, ctx, state.profile.mealCount) : null), [state.plan, ctx, state.profile.mealCount])
  const target = useMemo(() => kcalTarget(state.profile), [state.profile])
  const dismissWarnings = useCallback(() => setWarnings([]), [])
  return <Ctx.Provider value={{ state, update, act, undoLast, replace, reset, ctx, analysis, target, saveError, warnings, dismissWarnings }}>{children}</Ctx.Provider>
}

/** Fängt Laufzeitfehler ab, damit nie ein leerer weißer Bildschirm entsteht; Daten bleiben unangetastet. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) { return { error } }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div role="alert" style={{ maxWidth: 560, margin: '10vh auto', padding: 24, fontFamily: 'system-ui', lineHeight: 1.5 }}>
        <h1 style={{ color: '#f4f4f1' }}>Etwas ist schiefgelaufen</h1>
        <p>Die Anzeige ist auf einen Fehler gestoßen. Deine gespeicherten Daten wurden nicht verändert.</p>
        <p style={{ color: '#a1a6ab', fontSize: 14 }}>Technische Meldung: {this.state.error.message}</p>
        <button onClick={() => location.reload()} style={{ padding: '10px 20px', borderRadius: 999, background: '#fff', color: '#000', border: 0, marginRight: 8 }}>Neu laden</button>
        <button onClick={() => { try { const s = window.localStorage; const raw = s.getItem('ernaehrungsplan-state-v1'); if (raw) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([raw], { type: 'application/json' })); a.download = 'ernaehrungsplan-rohdaten.json'; a.click() } } catch { /* ignorieren */ } }}
          style={{ padding: '10px 20px', borderRadius: 999, border: '1px solid #34373c', background: '#1d1f23', color: '#f4f4f1' }}>Rohdaten sichern</button>
      </div>
    )
  }
}
