import { useRef, useState } from 'react'
import { useStore } from '../store'
import { parseJsonText } from '../domain/persistence'
import { Btn, Card, Notice, PageTitle, Segmented } from '../ui/kit'
import { OilForm, ProfileForm, RestrictionForm, RulesForm, StyleForm } from './forms'
import { ServerConnectionCard } from './ServerConnection'
import { SyncCard } from './SyncCard'
import { saveConnection } from '../connection'
import { recordChange } from '../domain/changelog'
import { defaultState } from '../domain/defaults'
import { backupPhotos, clearPhotos, restorePhotos, splitBackup } from '../recipePhotos'
import { AiSettingsCard } from '../ai/AiSettings'
import { DirectAiCard } from '../ai/direct/DirectAiCard'
import { clearDirect } from '../ai/direct/config'
import { LocalModelCard } from '../ai/localModel/LocalModelCard'

type Section = 'profil' | 'ernaehrung' | 'server' | 'daten'
const SECTIONS: { id: Section; label: string }[] = [{ id: 'profil', label: 'Profil' }, { id: 'ernaehrung', label: 'Ernährung' }, { id: 'server', label: 'KI & Server' }, { id: 'daten', label: 'Daten' }]

export function SettingsPage({ section, go }: { section?: string; go?: (p: string) => void }) {
  const sec: Section = SECTIONS.some(x => x.id === section) ? (section as Section) : 'profil'
  const setSec = (x: Section) => go?.(`einstellungen/${x}`)
  const { state, replace, reset, saveError } = useStore()
  const file = useRef<HTMLInputElement>(null)
  const [msg, setMsg] = useState<{ level: 'info' | 'error'; text: string } | null>(null)
  const exportData = async () => {
    let photos: Record<string, string>
    try { photos = await backupPhotos(state) } catch { return setMsg({ level: 'error', text: 'Export abgebrochen: Die Rezeptfotos konnten nicht gelesen werden.' }) }
    const blob = new Blob([JSON.stringify(Object.keys(photos).length ? { ...state, photos } : state, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob); a.download = `ernaehrungsplan-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    setMsg({ level: 'info', text: 'Export erstellt.' })
  }
  const importData = async (f: File) => {
    if (f.size > 200 * 1024 * 1024) return setMsg({ level: 'error', text: 'Datei ist zu groß (max. 200 MB).' })
    // Fotos getrennt behandeln; die übrigen Daten prüft der strenge Import wie bisher
    let text = await f.text(), photos: { id: string; blob: Blob }[] = [], bad = 0
    try { const b = splitBackup(JSON.parse(text)); ({ photos, bad } = b); if (photos.length || bad) text = JSON.stringify(b.state) } catch { /* ungültiges JSON meldet der Import selbst */ }
    const r = parseJsonText(text, 'import')
    if (!r.ok) return setMsg({ level: 'error', text: `Import abgelehnt: ${r.error} Deine aktuellen Daten wurden nicht verändert.` })
    if (!confirm('Aktuelle Daten durch die Sicherung ersetzen?')) return
    let lost = bad
    try { await restorePhotos(photos) } catch { lost += photos.length }
    replace(r.state); setMsg(lost ? { level: 'error', text: `Sicherung importiert, aber ${lost} Rezeptfoto(s) fehlen.` } : { level: 'info', text: 'Sicherung importiert.' })
  }
  const wipe = () => {
    if (!confirm('Wirklich ALLE Daten auf diesem Gerät (Profil, Lebensmittel, Rezepte mit Fotos, Plan, Gewichtsverlauf, Server-Verbindung, Token und API-Schlüssel) unwiderruflich löschen?\n\nEine Kopie auf deinem Server bleibt bestehen – lösche sie vorher unter „Geräteabgleich → Server-Daten löschen“, wenn du das willst.')) return
    const removed = reset()
    void clearDirect().catch(() => undefined)
    void clearPhotos().catch(() => setMsg({ level: 'error', text: 'Die Rezeptfotos konnten nicht gelöscht werden. Bitte versuch es erneut.' }))
    void saveConnection(null, null) // Zugangsdaten gehören zu „allen Daten“; verhindert außerdem, dass ein Auto-Abgleich den gelöschten Stand sofort zurückholt
    setMsg({ level: 'info', text: `Alle Daten wurden gelöscht (${removed.length} Speichereinträge entfernt; Server-Verbindung, Token und API-Schlüssel entfernt).` })
  }
  const restoreDb = () => {
    if (!confirm('Lebensmittel- und Rezeptdatenbank auf den Auslieferungszustand zurücksetzen? Eigene Einträge gehen verloren.')) return
    const d = defaultState()
    // Systemoperation (wie Import), aber mit Änderungsprotokoll-Eintrag: über „Rückgängig“ wiederherstellbar
    replace(recordChange(state, { ...state, foods: d.foods, recipes: d.recipes, plan: null, eaten: {} }, 'Datenbank zurückgesetzt', 'user'))
    setMsg({ level: 'info', text: 'Datenbank zurückgesetzt, Plan entfernt.' })
  }
  return (
    <div className="space-y-5">
      <PageTitle title="Einstellungen" />
      <div className="overflow-x-auto no-scrollbar -mx-1 px-1"><Segmented label="Bereich" value={sec} onChange={setSec} options={SECTIONS} /></div>
      {saveError && <Notice level="error">Speichern im Browser fehlgeschlagen (Speicher voll oder blockiert). Bitte exportiere deine Daten.</Notice>}
      {sec === 'profil' && <>
      <Card><h2 className="text-2xl mb-3">Persönliches Profil</h2><ProfileForm /></Card>
      <Notice level="info">Profiländerungen (Kalorienziel, Makroziele, Gewicht, Mahlzeiten …) übernimmst du nach einer Vorschau; der Plan wird dann ab heute neu berechnet und die Änderung lässt sich rückgängig machen. Änderungen gelten für neu erzeugte Pläne. Ein bestehender Plan wird auf Regelverstöße geprüft und bei Bedarf markiert – er wird nicht automatisch verändert. Zum Anwenden im Plan „Neu generieren“.</Notice>
      </>}
      {sec === 'ernaehrung' && <>
      <Card><h2 className="text-2xl mb-3">Ernährungsweise</h2><StyleForm /></Card>
      <Card><h2 className="text-2xl mb-3">Eigene Regeln</h2><RulesForm /></Card>
      <Card><h2 className="text-2xl mb-3">Allergien &amp; Unverträglichkeiten</h2><RestrictionForm /></Card>
      <Card><h2 className="text-2xl mb-3">Öle &amp; Fette</h2><OilForm /></Card>
      </>}
      {sec === 'server' && <>
      <LocalModelCard />
      <DirectAiCard />
      <ServerConnectionCard />
      <SyncCard />
      <AiSettingsCard />
      </>}
      {sec === 'daten' && <>
      <Card>
        <h2 className="text-2xl mb-1">Daten &amp; Datenschutz</h2>
        <p className="text-sm text-muted mb-3">Alle Nutzerdaten liegen standardmäßig nur auf diesem Gerät (nur eine Statusabfrage beim Server ohne Nutzerdaten ist möglich). Trägst du einen Claude-API-Schlüssel ein und stimmst zu, gehen Chat-Anfragen mit Minimal-Kontext direkt an Anthropic. Nur wenn du einen eigenen Server einrichtest, gehen Chat-Anfragen (mit Minimal-Kontext), Sprachaufnahmen (nur mit deiner Einwilligung) und – falls du den Abgleich nutzt – dein Datenstand an diesen Server und die dort eingestellten KI-Anbieter. Keine Konten bei uns, kein Tracking.</p>
        <div className="flex flex-wrap gap-2">
          <Btn variant="soft" onClick={() => void exportData()}>Daten exportieren (JSON)</Btn>
          <Btn variant="ghost" onClick={() => file.current?.click()}>Sicherung importieren</Btn>
          <Btn variant="ghost" onClick={restoreDb}>Datenbank zurücksetzen</Btn>
          <Btn variant="danger" onClick={wipe}>Alle Daten löschen</Btn>
        </div>
        <input ref={file} type="file" accept="application/json" hidden onChange={e => { const f = e.target.files?.[0]; if (f) importData(f); e.target.value = '' }} />
        {msg && <div className="mt-3"><Notice level={msg.level}>{msg.text}</Notice></div>}
      </Card>
      <Card className="text-sm text-muted">
        <h2 className="text-xl text-ink mb-1">Hinweise</h2>
        <p>Nährwerte der meisten Standard-Lebensmittel stammen aus dem Bundeslebensmittelschlüssel (BLS 4.0, Max Rubner-Institut, CC BY 4.0; DOI 10.25826/Data20251217-134202-0). Lebensmittel ohne BLS-Zuordnung sind als „Richtwert (nicht verifiziert)“ gekennzeichnet, eigene Angaben als „Eigene Angabe“. Kalorienziele sind grobe Schätzungen. Diese App ersetzt keine ärztliche oder ernährungsmedizinische Beratung; bei Allergien immer Produktetiketten prüfen.</p>
      </Card>
      </>}
    </div>
  )
}
