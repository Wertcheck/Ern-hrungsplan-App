import { useMemo, useState } from 'react'
import { useStore } from '../store'
import { Btn, Notice, Sheet } from '../ui/kit'
import { commit, evaluateBatch, localToday } from '../ai/engine'
import type { EngineCommand } from '../ai/profileCommands'

/**
 * Vorschau und Bestätigung für Änderungen aus Formularen – derselbe Weg wie bei Chat und Sprache:
 * Engine prüft (Schema, Geschäftsregeln, Plausibilität) → Vorschau mit Warnungen → Bestätigung → erneute Prüfung gegen den aktuellen Zustand →
 * Änderungsprotokoll (Undo). Bei jeder Ablehnung wird nichts geändert.
 */
export function ActionPreviewSheet({ title, commands, onClose, onApplied }: { title: string; commands: EngineCommand[]; onClose: () => void; onApplied: (label: string) => void }) {
  const { state, update } = useStore()
  const today = localToday()
  const ev = useMemo(() => evaluateBatch(commands, state, today), [commands, state, today])
  const [error, setError] = useState<string | null>(null)
  const ok = ev.items.flatMap(i => (i.ev.ok ? [i.ev] : []))
  const reasons = ev.items.flatMap(i => (i.ev.ok ? [] : [i.ev.reason]))
  const confirm = () => {
    const r = commit(commands, state, 'user', today)
    if (!r.ok) { setError(r.reason); return }
    // Ergebnis der Prüfung direkt übernehmen, wenn sich der Zustand seitdem nicht geändert hat; sonst erneut gegen den aktuellen Zustand prüfen
    update(s => { if (s === state) return r.state; const c = commit(commands, s, 'user', today); return c.ok ? c.state : s })
    onApplied(r.label); onClose()
  }
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="space-y-3">
        {ok.map((e, i) => (
          <div key={i} className="rounded-2xl border border-sand bg-white/80 p-3 text-sm">
            <div className="font-semibold mb-1">{e.preview.title}</div>
            <ul className="space-y-0.5 text-[13px]">{e.preview.lines.map((l, j) => <li key={j}>{l}</li>)}</ul>
            {e.preview.warnings.map((w, k) => <div key={`${k}-${w}`} className="text-warn text-xs mt-1">⚠ {w}</div>)}
          </div>
        ))}
        {reasons.length > 0 && <Notice level="error">Das lässt sich so nicht umsetzen: {reasons.join(' ')} Es wird nichts geändert.</Notice>}
        {error && <Notice level="error">{error}</Notice>}
        <p className="text-xs text-muted">Die Änderung wird mit der Ernährungs-Engine geprüft, im Änderungsprotokoll festgehalten und kann rückgängig gemacht werden.</p>
        <div className="flex gap-2">
          <Btn onClick={confirm} disabled={!ev.ok || commands.length === 0}>Übernehmen</Btn>
          <Btn variant="ghost" onClick={onClose}>Verwerfen</Btn>
        </div>
      </div>
    </Sheet>
  )
}
