import { useState } from 'react'
import { Btn, Notice, Sheet, cx } from '../ui/kit'
import { Icon } from '../ui/Icon'
import { useAi } from '../ai/AiProvider'
import type { useVoiceInput } from './useVoiceInput'

type Voice = ReturnType<typeof useVoiceInput>

/** Mikrofon-Taste (gedrückt halten zum Sprechen). Auch per Tastatur bedienbar (Leertaste/Enter halten). */
export function VoiceButton({ v, disabled }: { v: Voice; disabled?: boolean }) {
  const rec = v.status === 'recording' || v.status === 'requesting', busy = v.status === 'transcribing'
  return (
    <button type="button" data-testid="voice-btn" disabled={disabled || busy}
      aria-label={rec ? 'Aufnahme läuft – loslassen zum Beenden' : busy ? 'Sprache wird erkannt' : 'Sprachbefehl: gedrückt halten und sprechen'} aria-pressed={rec}
      onPointerDown={e => { e.currentTarget.setPointerCapture?.(e.pointerId); void v.press() }}
      onPointerUp={() => void v.release()} onPointerCancel={() => v.cancel()} onContextMenu={e => e.preventDefault()}
      onKeyDown={e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); void v.press() } }}
      onKeyUp={e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); void v.release() } }}
      className={cx('h-11 w-11 shrink-0 rounded-full grid place-items-center text-xl select-none touch-none transition', rec ? 'bg-danger text-white scale-110 animate-pulse' : 'bg-moss text-forest-dark', (disabled || busy) && 'opacity-50')}>
      {busy ? '…' : <Icon name="mic" size={20} />}
    </button>
  )
}

/** Statuszeile: Aufnahme/Erkennung/Fehler – damit nie unklar ist, ob das Mikrofon offen ist oder Daten gesendet werden. */
export function VoiceStatusLine({ v }: { v: Voice }) {
  if (v.status === 'recording' || v.status === 'requesting') return <p role="status" data-testid="voice-status" className="text-xs text-danger font-medium mb-1.5">● Aufnahme läuft – Taste loslassen zum Beenden (Mikrofon ist nur jetzt aktiv)</p>
  if (v.status === 'transcribing') return <p role="status" data-testid="voice-status" className="text-xs text-muted mb-1.5">Dein Audio wird zur Texterkennung an den Server gesendet …</p>
  if (v.error) return <div className="mb-1.5"><Notice level="warn"><div className="flex items-start justify-between gap-2"><span data-testid="voice-error">{v.error}</span><button className="underline text-xs shrink-0" onClick={v.clearError}>OK</button></div></Notice></div>
  return null
}

/** Erkannten Text prüfen und bearbeiten, bevor irgendetwas ausgeführt oder an die KI gesendet wird. */
export function TranscriptSheet({ v }: { v: Voice }) {
  const ai = useAi()
  const [busy, setBusy] = useState(false)
  if (v.transcript === null) return null
  const text = v.transcript
  const send = async () => { setBusy(true); const t = text.trim(); v.setTranscript(null); if (t) await ai.send(t); setBusy(false) }
  return (
    <Sheet title="Erkannter Text" onClose={() => v.setTranscript(null)}>
      <div className="space-y-3">
        <p className="text-sm text-muted">Bitte prüfen – besonders Zahlen und Einheiten (z. B. „4.000 kcal“, „nur heute“). Du kannst den Text ändern. Erst mit „Senden“ wird er wie eine getippte Nachricht verarbeitet; Änderungen am Plan brauchen danach wie immer deine Bestätigung.</p>
        <textarea aria-label="Erkannter Text" data-testid="transcript-text" rows={4} maxLength={4000} value={text} onChange={e => v.setTranscript(e.target.value)} className="w-full rounded-2xl border border-sand bg-white px-3.5 py-2.5 focus:border-forest outline-none" />
        <div className="flex gap-2"><Btn onClick={() => void send()} disabled={busy || !text.trim()}>Senden</Btn><Btn variant="ghost" onClick={() => v.setTranscript(null)}>Verwerfen</Btn></div>
      </div>
    </Sheet>
  )
}

/** Eigene Einwilligung für die Übertragung von Sprachaufnahmen – vor der ersten Aufnahme. */
export function VoiceConsentSheet({ v }: { v: Voice }) {
  if (!v.askConsent) return null
  return (
    <Sheet title="Sprachsteuerung aktivieren?" onClose={v.dismissConsent}>
      <div className="space-y-3 text-sm">
        <p>Für die Spracheingabe nimmst du <b>nur dann</b> auf, wenn du die Mikrofon-Taste gedrückt hältst. Das Audio wird <b>zur Texterkennung an deinen Server</b> gesendet und von dort an den dort eingestellten Spracherkennungs-Anbieter weitergeleitet (derzeit OpenAI). Das ist eine Cloud-Verarbeitung.</p>
        <ul className="list-disc pl-5 space-y-1 text-muted">
          <li>Die App speichert kein Audio; es liegt nur kurz im Arbeitsspeicher.</li>
          <li>Wie lange der Anbieter Daten aufbewahrt, regeln dessen Bedingungen und die Einstellungen deines Servers.</li>
          <li>Du siehst den erkannten Text, bevor er verarbeitet wird, und kannst ihn ändern.</li>
          <li>Ohne Einwilligung wird nie aufgenommen oder gesendet. Du kannst sie jederzeit unter Einstellungen → Server-Verbindung widerrufen.</li>
        </ul>
        <div className="flex gap-2"><Btn onClick={v.grantConsent}>Einverstanden</Btn><Btn variant="ghost" onClick={v.dismissConsent}>Nicht jetzt</Btn></div>
      </div>
    </Sheet>
  )
}
