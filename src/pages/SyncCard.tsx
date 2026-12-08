import { useState } from 'react'
import { Btn, Card, Notice, Sheet } from '../ui/kit'
import { useSync } from '../sync/SyncProvider'

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : 'noch nie')

/** Geräteabgleich: Daten bleiben auf dem Gerät führend; der Server hält eine Kopie. Nichts wird still überschrieben. */
const ACK_KEY = 'james-sync-ack-v1'
/** Einmalige ausdrückliche Bestätigung vor dem ersten Hochladen des gesamten Datenstands (inkl. Gesundheits-/Allergiedaten). */
function ackSync(): boolean {
  try { if (localStorage.getItem(ACK_KEY) === '1') return true } catch { /* Speicher gesperrt */ }
  const ok = confirm('Geräteabgleich: Dein gesamter Datenstand (u. a. Profil, Allergien/Unverträglichkeiten, Plan, Gewichtsverlauf) wird auf deinen Server hochgeladen und dort unverschlüsselt als Datei gespeichert. Chat-Verlauf und KI-Einwilligungen werden nicht übertragen.\n\nFortfahren?')
  if (ok) { try { localStorage.setItem(ACK_KEY, '1') } catch { /* ignorieren */ } }
  return ok
}

export function SyncCard() {
  const s = useSync()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const lvl = s.status === 'error' ? 'error' : s.status === 'conflict' ? 'warn' : 'info'
  return (
    <Card>
      <h2 className="text-2xl mb-1">Geräteabgleich</h2>
      <p className="text-sm text-muted mb-3">Gleicht deinen Stand (den gesamten Datenstand: Profil, Allergien/Unverträglichkeiten, Präferenzen, Lebensmittel, Rezepte, Plan, Einkaufsliste, Vorrat, Gewichtsverlauf, Änderungsprotokoll) mit deinem Server ab, z. B. zwischen Handy und PC. Die Daten liegen dort als unverschlüsselte Datei (nur Dateirechte schützen sie) – nutze den Abgleich nur mit einem Server, dem du vertraust. <b>Nicht</b> übertragen werden Chat-Verlauf und KI-Einwilligungen. Die App funktioniert auch ohne Abgleich und offline vollständig.</p>
      {!s.configured ? <Notice level="info">Für den Abgleich zuerst oben die Server-Verbindung einrichten.</Notice> : (
        <div className="space-y-3">
          <p className="text-sm">Letzter Abgleich: <b data-testid="sync-last">{when(s.lastAt)}</b></p>
          {s.message && <Notice level={lvl}><span data-testid="sync-msg">{s.message}</span></Notice>}
          <div className="flex flex-wrap gap-2">
            <Btn onClick={() => { if (ackSync()) void s.syncNow() }} disabled={s.status === 'syncing'} data-testid="sync-now">{s.status === 'syncing' ? 'Gleiche ab …' : 'Jetzt abgleichen'}</Btn>
            <Btn variant="ghost" onClick={() => setConfirmDelete(true)}>Server-Daten löschen</Btn>
            {s.hasBackup && <Btn variant="ghost" onClick={s.restoreBackup}>Sicherung vor Übernahme wiederherstellen</Btn>}
          </div>
          <label className="flex items-start gap-2 text-sm min-h-11"><input type="checkbox" className="mt-1" checked={s.auto} onChange={e => { if (!e.target.checked || ackSync()) s.setAuto(e.target.checked) }} /><span>Automatisch abgleichen (beim Start, bei Wiederverbindung und kurz nach Änderungen)</span></label>
        </div>
      )}
      {s.conflict && (
        <Sheet title="Unterschiedliche Stände" onClose={s.dismissConflict}>
          <div className="space-y-3 text-sm">
            <p>Dieses Gerät und der Server wurden seit dem letzten Abgleich <b>beide</b> geändert (Server-Stand vom {when(s.conflict.remoteUpdatedAt)}). Es wird nichts überschrieben, bevor du entscheidest:</p>
            <div className="flex flex-col gap-2">
              <Btn onClick={() => void s.useServer()} data-testid="sync-use-server">Server-Stand übernehmen</Btn>
              <Btn variant="soft" onClick={() => void s.useMine()} data-testid="sync-use-mine">Meinen Stand hochladen</Btn>
              <Btn variant="ghost" onClick={s.dismissConflict}>Später entscheiden</Btn>
            </div>
            <p className="text-xs text-muted">Beim Übernehmen des Server-Stands bleibt dein bisheriger Stand als Sicherung auf diesem Gerät. Beim Hochladen behält der Server die letzten drei Vorversionen.</p>
          </div>
        </Sheet>
      )}
      {confirmDelete && (
        <Sheet title="Server-Daten löschen?" onClose={() => setConfirmDelete(false)}>
          <div className="space-y-3 text-sm">
            <p>Alle für dein Konto auf dem Server gespeicherten Daten (inklusive der Vorversionen) werden gelöscht. Die Daten auf diesem Gerät bleiben erhalten. Das kann nicht rückgängig gemacht werden.</p>
            <div className="flex gap-2"><Btn variant="danger" onClick={() => { setConfirmDelete(false); void s.removeServerData() }}>Endgültig löschen</Btn><Btn variant="ghost" onClick={() => setConfirmDelete(false)}>Abbrechen</Btn></div>
          </div>
        </Sheet>
      )}
    </Card>
  )
}
