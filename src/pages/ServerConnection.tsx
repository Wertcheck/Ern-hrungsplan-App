import { useEffect, useState } from 'react'
import { Btn, Card, Field, Notice, inputCls } from '../ui/kit'
import { useAi } from '../ai/AiProvider'
import { useStore } from '../store'
import { AiError } from '../ai/client'
import { getConnection, normalizeBaseUrl, saveConnection, subscribeConnection } from '../connection'
import { isHardwareBacked } from '../secureStore'
import { isNative } from '../native'

/** Verbindung zum eigenen Backend (HTTPS-Adresse + Token). Ohne Server arbeitet die App vollständig lokal. */
export function ServerConnectionCard() {
  const ai = useAi()
  const { state, update } = useStore()
  const [conn, setConn] = useState(getConnection())
  const [url, setUrl] = useState(conn.baseUrl ?? ''), [token, setToken] = useState('')
  const [msg, setMsg] = useState<{ level: 'info' | 'warn' | 'error'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => subscribeConnection(() => { const c = getConnection(); setConn(c); setUrl(c.baseUrl ?? '') }), [])
  const native = isNative()

  const save = async () => {
    setMsg(null)
    const n = url.trim() ? normalizeBaseUrl(url) : null
    if (n && !n.ok) { setMsg({ level: 'error', text: n.error }); return }
    if (!n && native) { setMsg({ level: 'error', text: 'In der Android-App ist eine Server-Adresse nötig, sonst bleibt die Cloud-KI aus.' }); return }
    setBusy(true)
    try {
      // Ändert sich der Server (anderer Ursprung), wird ein gespeichertes Token NICHT mitgenommen: es darf nicht an einen neuen/vertippten Host gehen
      const sameServer = !!n && !!conn.baseUrl && new URL(n.url).origin === new URL(conn.baseUrl).origin
      const keep = n === null || sameServer ? conn.token : null
      if (!token.trim() && conn.token && !keep) setMsg({ level: 'warn', text: 'Die Server-Adresse wurde geändert: das gespeicherte Token wurde verworfen. Bitte das Token für den neuen Server eingeben.' })
      await saveConnection(n ? n.url : null, token.trim() ? token.trim() : keep)
      setToken('')
      const st = await ai.client.authStatus()
      if (st.required && !st.authenticated) setMsg({ level: 'warn', text: 'Der Server ist erreichbar, verlangt aber ein gültiges Token. Bitte Token prüfen.' })
      else setMsg({ level: 'info', text: st.required ? `Verbunden und angemeldet${st.user ? ` als „${st.user}“` : ''}.` : 'Verbunden (der Server verlangt kein Token – nur für lokale Entwicklung gedacht).' })
      await ai.refreshStatus()
    } catch (e) {
      const err = e as AiError
      setMsg({ level: 'error', text: err.code === 'offline' ? 'Keine Internetverbindung.' : err.message })
    } finally { setBusy(false) }
  }
  const clear = async () => { setBusy(true); try { await saveConnection(null, null); setToken(''); setMsg({ level: 'info', text: 'Verbindung entfernt. Die App arbeitet vollständig lokal.' }); await ai.refreshStatus() } finally { setBusy(false) } }

  return (
    <Card>
      <h2 className="text-2xl mb-1">Server-Verbindung</h2>
      <p className="text-sm text-muted mb-3">Für Cloud-KI, Sprachsteuerung und Geräteabgleich nutzt die App deinen eigenen Server (Backend) über HTTPS. KI-Schlüssel liegen ausschließlich dort, nie in der App. Ohne Server funktionieren Planung, Rezepte, Einkaufsliste, Fortschritt und Regel-Befehle vollständig lokal.</p>
      <div className="space-y-3">
        <Field label="Server-Adresse" hint="Beispiel: https://ernaehrung.meinserver.de – nur HTTPS (http nur für localhost)."><input className={inputCls} inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="https://…" value={url} onChange={e => setUrl(e.target.value)} /></Field>
        <Field label="Zugangs-Token" hint={conn.token ? `Ein Token ist gespeichert (${isHardwareBacked() ? 'verschlüsselt im Android-Schlüsselspeicher' : 'im Browser-Speicher – weniger geschützt'}). Leer lassen, um es zu behalten.` : 'Das Token erzeugst du auf dem Server (siehe Betriebsanleitung).'}>
          <input className={inputCls} type="password" autoComplete="off" autoCapitalize="off" spellCheck={false} value={token} onChange={e => setToken(e.target.value)} placeholder={conn.token ? '••••••••••••' : 'Token einfügen'} />
        </Field>
        {msg && <Notice level={msg.level}>{msg.text}</Notice>}
        <div className="flex flex-wrap gap-2">
          <Btn onClick={() => void save()} disabled={busy}>{busy ? 'Prüfe …' : 'Speichern & testen'}</Btn>
          {(conn.baseUrl || conn.token) && <Btn variant="ghost" onClick={() => void clear()} disabled={busy}>Verbindung entfernen</Btn>}
        </div>
        <label className="flex items-start gap-2 text-sm min-h-11"><input type="checkbox" className="mt-1" checked={!!state.ai.voiceConsent} onChange={e => update(s => ({ ...s, ai: { ...s.ai, voiceConsent: e.target.checked } }))} /><span><b>Spracheingabe erlauben</b> – Mikrofon-Aufnahmen (nur bei gedrückter Taste) werden zur Texterkennung an den Server gesendet. Jederzeit widerrufbar.</span></label>
        <p className="text-xs text-muted">Übertragen werden nur Chat-Anfragen mit dem von dir freigegebenen Minimal-Kontext (siehe KI-Einstellungen), Audio nur nach ausdrücklicher Einwilligung und – falls aktiviert – dein gesamter Datenstand (inkl. Allergien und Gewichtsverlauf) beim Geräteabgleich. Beim Start fragt die App den Server außerdem nach seinem Status (ohne Nutzerdaten).</p>
      </div>
    </Card>
  )
}
