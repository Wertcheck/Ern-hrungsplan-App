import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../store'
import { useAi } from '../ai/AiProvider'
import { AiError } from '../ai/client'
import { ConsentRequiredError, ProviderUnavailableError, transcribeWithConsent, type AudioInput } from '../ai/providers'
import { BackendSttProvider } from './cloudStt'
import { PushToTalk, PttError, browserDeps, browserSupportsRecording } from './pushToTalk'
import { apiBase, subscribeConnection } from '../connection'

export type VoiceStatus = 'idle' | 'requesting' | 'recording' | 'transcribing'

const friendly = (e: unknown): string => {
  if (e instanceof PttError) return e.message
  if (e instanceof ConsentRequiredError) return e.message
  if (e instanceof ProviderUnavailableError) return 'Die Spracherkennung ist gerade nicht verfügbar (Server nicht eingerichtet oder keine Verbindung). Tippen und Regel-Befehle funktionieren weiter.'
  if (e instanceof AiError) {
    if (e.status === 401) return 'Der Server hat das Token abgelehnt. Bitte in den Einstellungen unter „Server-Verbindung“ prüfen.'
    if (e.status === 403 && e.apiCode === 'ai_disabled') return 'Die KI ist auf dem Server noch nicht aktiviert (Einstellungen → KI-Berater). Ohne aktivierte KI ist keine Spracherkennung möglich.'
    if (e.status === 503 && e.apiCode === 'provider_not_configured') return 'Auf dem Server ist für die Spracherkennung kein OpenAI-Schlüssel hinterlegt.'
    if (e.status === 404 || e.status === 501) return 'Dieser Server bietet noch keine Spracherkennung an.'
    if (e.status === 413) return 'Die Aufnahme ist zu groß. Bitte kürzer sprechen.'
    return e.message
  }
  return 'Die Spracherkennung ist fehlgeschlagen.'
}

/**
 * Push-to-talk: Taste halten → sprechen → loslassen → Transkript prüfen/bearbeiten → senden.
 * Keine Aufnahme ohne Einwilligung; Aufnahme wird beim Verlassen der App sofort verworfen; Audio wird nie gespeichert.
 */
export function useVoiceInput() {
  const { state, update } = useStore()
  const ai = useAi()
  const consent = !!state.ai.voiceConsent
  const [pttState, setPttState] = useState<'idle' | 'requesting' | 'recording' | 'stopping'>('idle')
  const [transcribing, setTranscribing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [transcript, setTranscript] = useState<string | null>(null)
  const [askConsent, setAskConsent] = useState(false)
  const sttProvider = ai.status?.provider === 'mock' ? 'mock' : 'openai' // „mock“ nur, wenn das Backend ausdrücklich im Testmodus läuft
  const stt = useMemo(() => new BackendSttProvider(ai.client, undefined, () => sttProvider), [ai.client, sttProvider])
  const pttRef = useRef<PushToTalk | null>(null)
  const consentRef = useRef(consent); consentRef.current = consent
  const pressed = useRef(false) // Taste gerade gedrückt? (Loslassen während der Prüfung → keine Aufnahme starten)
  const [, rerender] = useState(0)
  useEffect(() => subscribeConnection(() => rerender(n => n + 1)), []) // Server-Einrichtung geändert → Verfügbarkeit neu bewerten

  const handleAudio = useCallback(async (get: () => Promise<AudioInput>) => {
    try {
      const audio = await get()
      setTranscribing(true)
      const t = await transcribeWithConsent(stt, audio, consentRef.current)
      if (!t.text) setError('Es wurde nichts erkannt. Bitte noch einmal deutlich sprechen.'); else setTranscript(t.text)
    } catch (e) { setError(friendly(e)) } finally { setTranscribing(false) }
  }, [stt])

  const ptt = useCallback(() => (pttRef.current ??= new PushToTalk(browserDeps(), {
    maxMs: 30_000, onState: setPttState,
    onLimit: audio => { setError('Höchstdauer von 30 Sekunden erreicht – die Aufnahme wurde beendet.'); void handleAudio(() => audio) },
  })), [handleAudio])

  const press = useCallback(async () => {
    pressed.current = true; setError(null)
    if (!consentRef.current) { setAskConsent(true); return }
    if (!(await stt.isAvailable())) { setError(friendly(new ProviderUnavailableError(stt.id))); return }
    if (!pressed.current) return
    try { await ptt().start() } catch (e) { setError(friendly(e)) }
  }, [ptt, stt])

  const release = useCallback(async () => {
    pressed.current = false
    const p = pttRef.current
    if (!p || (p.state !== 'recording' && p.state !== 'requesting')) return
    await handleAudio(() => p.stop())
  }, [handleAudio])

  const cancel = useCallback(() => { pttRef.current?.cancel() }, [])
  // App im Hintergrund / Komponente weg: Aufnahme sofort verwerfen, Mikrofon freigeben
  useEffect(() => {
    const h = () => { if (document.visibilityState === 'hidden') pttRef.current?.cancel() }
    document.addEventListener('visibilitychange', h)
    return () => { document.removeEventListener('visibilitychange', h); pttRef.current?.cancel() }
  }, [])

  const grantConsent = useCallback(() => { update(s => ({ ...s, ai: { ...s.ai, voiceConsent: true } })); setAskConsent(false) }, [update])
  const status: VoiceStatus = transcribing ? 'transcribing' : pttState === 'stopping' ? 'recording' : pttState
  return {
    status, error, clearError: () => setError(null), transcript, setTranscript, askConsent, dismissConsent: () => setAskConsent(false), grantConsent, consent,
    /** Anzeigen, wenn das Gerät aufnehmen kann und (Browser mit /api) oder (App mit eingerichtetem Server) */
    available: browserSupportsRecording() && apiBase() !== null,
    press, release, cancel,
  }
}
