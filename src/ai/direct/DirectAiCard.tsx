import { useSyncExternalStore, useState } from 'react'
import { useStore } from '../../store'
import { isHardwareBacked } from '../../secureStore'
import { Btn, Card, Chip, Field, InfoTip, Notice, fmt, inputCls } from '../../ui/kit'
import { DirectClaude } from './claude'
import { DIRECT_MODELS, checkKey, clearDirect, directKey, directSettings, directUsage, saveDirectKey, saveDirectSettings, subscribeDirect } from './config'

const snap = () => JSON.stringify([!!directKey(), directSettings(), directUsage()])

/** Cloud-KI mit eigenem API-Schlüssel, ohne Server. Der gespeicherte Schlüssel wird nie wieder angezeigt. */
export function DirectAiCard() {
  const { state, act } = useStore()
  useSyncExternalStore(subscribeDirect, snap)
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ level: 'info' | 'error' | 'warn'; text: string } | null>(null)
  const has = !!directKey(), s = directSettings(), u = directUsage()
  const test = async () => {
    setBusy(true); setMsg(null)
    try { await new DirectClaude().test(); setMsg({ level: 'info', text: 'Verbindung zu Claude steht.' }) } catch (e) { setMsg({ level: 'error', text: (e as Error).message }) } finally { setBusy(false) }
  }
  const save = async () => {
    const k = checkKey(input); if (!k.ok) return setMsg({ level: 'error', text: k.error })
    try { await saveDirectKey(k.key) } catch { return setMsg({ level: 'error', text: 'Der Schlüssel konnte nicht sicher gespeichert werden.' }) }
    setInput(''); await test()
  }
  const remove = async () => { if (!confirm('API-Schlüssel von diesem Gerät löschen?')) return; try { await clearDirect(); setMsg({ level: 'info', text: 'Schlüssel gelöscht.' }) } catch { setMsg({ level: 'error', text: 'Der Schlüssel konnte nicht gelöscht werden.' }) } }
  const agree = () => { const r = act([{ type: 'set_consent', key: 'ai', value: true }], 'user'); if (!r.ok) setMsg({ level: 'error', text: r.reason }) }
  return (
    <Card>
      <div data-testid="direct-ai">
      <h2 className="text-2xl mb-1">Cloud-KI mit API-Schlüssel</h2>
      <p className="text-sm text-muted mb-3">Claude antwortet, wenn die lokale KI nicht weiterkommt. Ohne eigenen Server; Kosten rechnet Anthropic mit dir ab.</p>
      <div className="space-y-3">
        <Field label="Claude-API-Schlüssel" hint={has ? `Gespeichert (${isHardwareBacked() ? 'verschlüsselt im Android-Schlüsselspeicher' : 'im Browser-Speicher – weniger geschützt'}).` : 'Aus der Claude Console (platform.claude.com), beginnt mit „sk-ant-“.'}>
          <input className={inputCls} type="password" autoComplete="off" autoCapitalize="off" spellCheck={false} value={input} onChange={e => setInput(e.target.value)} placeholder={has ? '••••••••••••' : 'Schlüssel einfügen'} />
        </Field>
        <div className="flex flex-wrap gap-2">
          {(!has || input.trim()) && <Btn onClick={() => void save()} disabled={busy || !input.trim()}>{busy ? 'Prüfe …' : 'Speichern & testen'}</Btn>}
          {has && !input.trim() && <Btn variant="soft" onClick={() => void test()} disabled={busy}>{busy ? 'Prüfe …' : 'Verbindung testen'}</Btn>}
          {has && <Btn variant="ghost" onClick={() => void remove()} disabled={busy}>Schlüssel löschen</Btn>}
        </div>
        {msg && <Notice level={msg.level}>{msg.text}</Notice>}
        {has && !state.ai.consent && <Notice level="warn"><span className="block mb-2">Noch aus: Für Antworten gehen deine Nachricht, Ernährungsregeln, Allergien und Ziele sowie der passende Planausschnitt an Anthropic (USA).</span><Btn onClick={agree}>Einverstanden, einschalten</Btn></Notice>}
        {has && <>
          <div><p className="text-sm font-medium mb-1">Wann Claude antwortet</p><div className="flex flex-wrap gap-2">
            <Chip active={s.use === 'fallback'} onClick={() => saveDirectSettings({ use: 'fallback' })}>Nur als Ersatz</Chip>
            <Chip active={s.use === 'always'} onClick={() => saveDirectSettings({ use: 'always' })}>Immer (ohne Gemma)</Chip>
          </div></div>
          <Field label="Modell"><select className={inputCls} value={s.model} onChange={e => saveDirectSettings({ model: e.target.value })}>{DIRECT_MODELS.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}</select></Field>
          <p className="text-sm text-muted">Diesen Monat: {fmt(u.requests)} Anfragen, geschätzt {fmt(u.usd, 3)} USD.</p>
        </>}
        <InfoTip label="Sicherheit und Kosten">Der Schlüssel bleibt auf diesem Gerät und wird nicht exportiert oder abgeglichen. Er wird nur an api.anthropic.com gesendet. Setze in der Claude Console ein Ausgabenlimit. Welche Angaben mitgehen, steuerst du unten bei der Datenfreigabe.</InfoTip>
      </div>
      </div>
    </Card>
  )
}
