import { useCallback, useEffect, useRef, useState } from 'react'
import { Btn, Card, Field, InfoTip, Notice, inputCls } from '../../ui/kit'
import { MODEL, activeFile, fileNameForUrl, loadSettings, saveSettings, subscribeSettings, type LocalModelSettings } from './config'
import { errorCode, errorText, isLocalModelSupported, plugin, type NativeStatus } from './bridge'
import { getHost, releaseHost } from './nativeEngine'
import { clearLocalRuntimeError } from './provider'

const mb = (b: number) => b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1).replace('.', ',')} GB` : `${Math.round(b / 1048576)} MB`
const STATE_LABEL: Record<string, string> = { idle: 'Bereit zum Laden', downloading: 'Lädt herunter …', loading: 'Wird geladen …', loaded: 'Geladen (im Speicher)', busy: 'Rechnet …', error: 'Fehler' }

/** Einstellungen der lokalen KI (nur Android-App): Download, Status, Speicher, Laden/Entladen, Löschen. Läuft komplett auf dem Gerät. */
export function LocalModelCard() {
  const supported = isLocalModelSupported()
  const [s, setS] = useState<LocalModelSettings>(loadSettings)
  const [st, setSt] = useState<NativeStatus | null>(null)
  const [prog, setProg] = useState<{ received: number; total: number } | null>(null)
  const [msg, setMsg] = useState<{ level: 'info' | 'error' | 'warn'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [token, setToken] = useState('')
  const alive = useRef(true)

  const refresh = useCallback(async () => { try { const r = await plugin().status({ file: activeFile() }); if (alive.current) setSt(r) } catch (e) { if (alive.current) setMsg({ level: 'error', text: errorText(e) }) } }, [])
  useEffect(() => {
    alive.current = true
    if (!supported) return
    void refresh()
    const h = plugin().addListener('downloadProgress', p => setProg(p))
    const u = plugin().addListener('unloaded', () => void refresh())
    const iv = window.setInterval(() => void refresh(), 4000)
    return () => { alive.current = false; window.clearInterval(iv); void h.then(x => x.remove()); void u.then(x => x.remove()) }
  }, [supported, refresh])

  useEffect(() => subscribeSettings(() => setS(loadSettings())), [])
  const set = (patch: Partial<LocalModelSettings>) => { const n = { ...s, ...patch }; setS(n); saveSettings(n) }
  const run = async (f: () => Promise<unknown>, ok?: string) => {
    setBusy(true); setMsg(null)
    try { await f(); if (ok) setMsg({ level: 'info', text: ok }) } catch (e) {
      const c = errorCode(e)
      setMsg({ level: c === 'cancelled' ? 'info' : 'error', text: errorText(e) })
    } finally { setBusy(false); setProg(null); void refresh() }
  }

  if (!supported) return (
    <Card>
      <h2 className="text-2xl mb-1">Lokale KI</h2>
      <p className="text-sm text-muted">Das lokale Sprachmodell (Gemma 3 1B) läuft nur in der Android-App.</p>
    </Card>
  )

  const present = !!st?.modelPresent, downloading = st?.state === 'downloading'
  const pct = prog && prog.total > 0 ? Math.min(100, Math.round((prog.received / prog.total) * 100)) : null
  const download = () => run(async () => {
    const url = s.url.trim()
    if (!url.startsWith('https://')) throw Object.assign(new Error('Nur HTTPS-Adressen sind erlaubt.'), { code: 'insecure_url' })
    const t = token.trim()
    const file = fileNameForUrl(url); set({ file })  // Endung (.litertlm/.task) bestimmt das Modellformat der Runtime
    try { await plugin().download({ file, url, ...(t ? { token: t } : {}), expectedBytes: 0 }) } finally { setToken('') }  // Token nie speichern
  }, 'Modell heruntergeladen.')

  return (
    <Card>
      <h2 className="text-2xl mb-1">Lokale KI (Gemma 3 1B)</h2>
      <p className="text-sm text-muted mb-3">Optional und offline nutzbar. Eingaben bleiben auf dem Gerät.
        <InfoTip label="Details, Lizenz, Datenschutz" className="ml-1">
          <span className="block">Modell: {MODEL.name}, {MODEL.quant}, Laufzeit {MODEL.runtime}. Die Datei (ca. {mb(MODEL.approxBytes)}) ist nicht in der APK, sondern wird einmalig separat geladen und kann hier aktualisiert oder gelöscht werden.</span>
          <span className="block mt-1">Lizenz: {MODEL.license} (<a className="underline" href={MODEL.licenseUrl} target="_blank" rel="noreferrer">ai.google.dev/gemma/terms</a>). Das Hugging-Face-Repository verlangt, die Lizenz mit einem Konto zu akzeptieren; ein Lesetoken wird nur für den Download verwendet und nicht gespeichert.</span>
          <span className="block mt-1">Das Modell erkennt Absichten und formuliert Text. Nährwerte, Kalorien und Makros berechnet allein die Ernährungs-Engine; jede Änderung braucht deine Bestätigung. Keine medizinische Beratung.</span>
        </InfoTip>
      </p>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm mb-3">
        <dt className="text-muted">Status</dt><dd>{present ? (STATE_LABEL[st?.state ?? 'idle'] ?? st?.state) : downloading ? STATE_LABEL.downloading : 'Nicht heruntergeladen'}</dd>
        <dt className="text-muted">Modellgröße</dt><dd>{present ? mb(st!.modelBytes) : `ca. ${mb(MODEL.approxBytes)}`}</dd>
        <dt className="text-muted">Freier Speicher</dt><dd>{st ? mb(st.freeDiskBytes) : '–'}</dd>
        <dt className="text-muted">Arbeitsspeicher frei</dt><dd>{st ? `${mb(st.availRamBytes)} von ${mb(st.totalRamBytes)}` : '–'}</dd>
        {st?.loadMs != null && st.loaded && <><dt className="text-muted">Ladezeit</dt><dd>{(st.loadMs / 1000).toFixed(1).replace('.', ',')} s</dd></>}
        {st?.loaded && st.backend && <><dt className="text-muted">Rechenwerk</dt><dd>{st.backend}</dd></>}
      </dl>
      {(downloading || prog) && (
        <div className="mb-3" aria-live="polite">
          <div className="h-2 rounded-full bg-moss overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? undefined} aria-label="Downloadfortschritt"><div className="h-full bg-forest transition-all" style={{ width: `${pct ?? 5}%` }} /></div>
          <p className="text-xs text-muted mt-1">{prog ? `${mb(prog.received)}${prog.total ? ` von ${mb(prog.total)}` : ''}${pct != null ? ` · ${pct} %` : ''}` : 'Verbindung wird aufgebaut …'}</p>
        </div>
      )}
      {st?.partialBytes ? <p className="text-xs text-muted mb-2">Teildatei vorhanden ({mb(st.partialBytes)}) – der Download wird fortgesetzt.</p> : null}
      {st?.lastError && !msg && <div className="mb-3"><Notice level="warn">{st.lastError}</Notice></div>}
      {msg && <div className="mb-3"><Notice level={msg.level}>{msg.text}</Notice></div>}

      <label className="flex items-center gap-2 min-h-11 font-medium">
        <input type="checkbox" className="h-5 w-5 accent-[#35e07a]" checked={s.enabled && present} disabled={!present} onChange={e => set({ enabled: e.target.checked })} />
        Lokale KI im Berater verwenden
      </label>
      <label className="flex items-center gap-2 min-h-11 font-medium">
        <input type="checkbox" className="h-5 w-5 accent-[#35e07a]" checked={!!s.gpu} disabled={!present || busy} onChange={e => { set({ gpu: e.target.checked }); void run(() => releaseHost(), e.target.checked ? 'GPU wird ab der nächsten Frage verwendet. Der erste Start dauert länger.' : 'CPU wird ab der nächsten Frage verwendet.') }} />
        GPU verwenden (Test)
      </label>
      <p className="text-xs text-muted mb-2">{st?.gpuCrashed ? 'Die GPU hat zuletzt nicht funktioniert, deshalb rechnet wieder die CPU.' : 'Kann Antworten beschleunigen. Stürzt die App dabei ab, wechselt sie automatisch zurück zur CPU.'}</p>
      {!present && <p className="text-xs text-muted mb-2">Erst nach dem Download aktivierbar.</p>}

      <div className="flex flex-wrap gap-2 mt-2">
        {!present && !downloading && <Btn disabled={busy} onClick={() => void download()}>{st?.partialBytes ? 'Download fortsetzen' : 'Modell herunterladen'}</Btn>}
        {downloading && <Btn variant="ghost" onClick={() => void plugin().cancelDownload()}>Download abbrechen</Btn>}
        {present && !st?.loaded && <Btn variant="soft" disabled={busy} onClick={() => void run(async () => { await getHost().load(activeFile()); clearLocalRuntimeError() }, 'Modell geladen.')}>Jetzt laden</Btn>}
        {present && st?.loaded && <Btn variant="soft" disabled={busy} onClick={() => void run(() => releaseHost(), 'Modell entladen, Speicher freigegeben.')}>Entladen</Btn>}
        {present && <Btn variant="danger" disabled={busy || downloading} onClick={() => { if (window.confirm('Modelldatei vom Gerät löschen?')) { set({ enabled: false }); void run(() => plugin().deleteModel({ file: activeFile() }), 'Modell gelöscht.') } }}>Modell löschen</Btn>}
      </div>

      <details className="mt-4">
        <summary className="cursor-pointer text-sm font-medium min-h-11 flex items-center">Erweitert (Quelle, Zugang, Speicherfreigabe)</summary>
        <div className="space-y-3 mt-2">
          <Field label="Download-Adresse (HTTPS)" hint="Standard: Hugging Face (litert-community/Gemma3-1B-IT). Der Dateiname ist nicht verifiziert – bei „nicht gefunden“ die Adresse der .litertlm-Datei eintragen oder die Datei auf einem eigenen Server bereitstellen.">
            <input className={inputCls} value={s.url} inputMode="url" autoCapitalize="none" spellCheck={false} onChange={e => set({ url: e.target.value })} />
          </Field>
          <Field label="Zugangstoken (optional)" hint="Hugging-Face-Lesetoken nach Lizenzannahme. Wird nur für diesen Download im Speicher gehalten und nicht gespeichert.">
            <input className={inputCls} type="password" autoComplete="off" value={token} onChange={e => setToken(e.target.value)} />
          </Field>
          <Field label="Nach Inaktivität entladen" hint="Gibt den Arbeitsspeicher frei; bei Bedarf wird das Modell neu geladen.">
            <select className={inputCls} value={s.idleSeconds} onChange={e => set({ idleSeconds: Number(e.target.value) })}>
              {[60, 300, 900, 1800].map(v => <option key={v} value={v}>{v / 60} Min.</option>)}
            </select>
          </Field>
        </div>
      </details>
    </Card>
  )
}
