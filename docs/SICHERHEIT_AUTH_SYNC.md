# Sicherheit, Authentifizierung, Datenschutz und Synchronisierung (Entwurf)

Stand: 2026-12-06 · Status (2026-12-08, per Code-Audit geprüft): **teilweise implementiert** – statische Bearer-Tokens (`NUTRI_AUTH_TOKENS`, kein JWT/Refresh), Snapshot-Sync mit Revision und Konflikt-Dialog, STT mit Audio-Einwilligung. **Abweichungen vom Entwurf unten:** Sync-Daten liegen als Klartext-JSON (Dateirechte 0600), nicht verschlüsselt; Monatslimit und KI-Einstellungen sind global (nur das Rate-Limit gilt je Nutzer); Einwilligungen gelten nur clientseitig (der Server kann sie nicht prüfen); der Geräteabgleich überträgt den gesamten Zustand (inkl. Allergien, Gewicht) und fragt einmalig per Dialog nach; der Chat-Verlauf (bis 12 Nachrichten) geht unabhängig von den Freigabe-Schaltern mit jeder KI-Anfrage mit. Der Rest dieses Dokuments ist der ursprüngliche Entwurf. Voraussetzung für Umsetzung: Entscheidungen aus `ARCHITEKTUR_PLATTFORM_ANDROID.md` Abschnitt 6 (Hosting, HTTPS, Auth-Verfahren).

## 1. Bedrohungsbild (kurz)
| Wert | Bedrohung | Maßnahme (Soll) |
|---|---|---|
| API-Schlüssel OpenAI/Anthropic | Abfluss, Missbrauch, Kosten | nur im Backend (`.env`/Secret-Store), nie im Frontend/Repo; Redaktion in Logs (vorhanden); Kostenlimit + Rate-Limit je Nutzer |
| Gesundheitsnahe Nutzerdaten (Gewicht, Allergien, Ernährung) | Abgriff bei Übertragung/Speicherung | HTTPS (TLS) Pflicht, Datenminimierung im KI-Kontext (vorhanden), Server-Daten verschlüsselt ruhend, Löschung auf Wunsch |
| Backend-Endpunkte | unbefugte Nutzung (KI-Kosten, Datenzugriff) | Authentifizierung + Autorisierung je Nutzer, Rate-Limit, Größenlimits (Audio!) |
| Prompt-Injection über Lebensmittel-/Rezeptnamen | KI schlägt Schaden vor | Kontext nur als Daten (vorhanden), Aktionstypen-Allowlist (`cloudPolicy.ts`), Engine-Prüfung + Bestätigung |
| Audio | Mitschnitt/Weitergabe | Aufnahme nur per Tipp, nie speichern, getrennte Einwilligung, Transkript vor Senden zeigen, Größen-/Zeitlimit |

## 2. Authentifizierung (Vorschlag, zu entscheiden)
Persönliche App mit wenigen Nutzern: **gerätegebundene Tokens** statt Passwörter. Ablauf: Einmal-Kopplung (Code im Backend erzeugt) → Gerät erhält langlebiges Refresh-Token + kurzlebiges Access-Token (JWT, signiert vom Backend) → Speicherung im **Android Keystore** (Capacitor-Plugin, Eignung vor Einsatz prüfen) bzw. im Browser als `HttpOnly`-Cookie. Widerruf je Gerät. Alternative: Passkeys/OAuth, falls öffentlicher Betrieb geplant ist. Alle `/api/*` außer `/api/health` verlangen ein gültiges Token; Nutzer-ID steuert Einstellungen, Kostenlimit, Sync-Daten (Mandantentrennung).

## 3. Datenschutz
Rechtsgrundlage/Einwilligungen als eigene Stufen: (1) Text-KI (vorhanden), (2) Audio/Sprache (neu, getrennt), (3) Sync/Server-Speicherung (neu). Export (vorhanden, lokal) und Löschung (lokal vorhanden; **serverseitig** mit Sync nachzuziehen: Konto löschen = alle Server-Daten löschen, bestätigt, protokolliert). Keine Weitergabe an Dritte außer den gewählten KI-/STT-Anbietern; Anbieter-Hinweise (Region, Speicherung) vor Aktivierung anzeigen.

### Eigener API-Schlüssel in der App (Versuchsbetrieb, 0.13.16)
- Eingabe nur durch den Nutzer; gespeichert im Android-Schlüsselspeicher (`secureStore`), im Browser nur in localStorage (Hinweis in der Karte). Nie in APK, App-Zustand, Export, Abgleich oder Protokoll; die Oberfläche zeigt ihn nie wieder an. „Alle Daten löschen“ entfernt ihn.
- Gesendet wird er nur an `api.anthropic.com`. Chat-Anfragen erst nach Einwilligung, mit demselben Minimal-Kontext wie über das Backend.
- Restrisiko: Wer das entsperrte Gerät oder die laufende App kontrolliert, kann den Schlüssel benutzen. Deshalb Ausgabenlimit in der Claude Console setzen. Für eine Veröffentlichung bleibt der Weg über das Backend vorgesehen.

## 4. Synchronisierung (Entwurf: local-first)
- **Prinzip:** Das Gerät bleibt führend und offline voll nutzbar. Der Server hält je Nutzer eine Kopie und verteilt Änderungen.
- **Einheit der Synchronisierung:** Das vorhandene **Änderungsprotokoll** (`changeLog`, Patches je Aktion) ist bereits ein Operationslog. Vorschlag: Server speichert pro Nutzer einen Snapshot (`AppState`, `dataVersion`) + eine monoton wachsende Revision; Clients senden `baseRevision` + Änderungen.
- **Konflikte:** (a) disjunkte Bereiche (Profil, Präferenzen, Einkaufsliste, Gewichtseinträge) werden bereichsweise zusammengeführt; (b) gleiche Felder: letzte Änderung gewinnt, **aber** Nutzer sieht den Konflikt (Dialog mit Wahl), nie stilles Überschreiben von Profilzielen; (c) Plan wird **nicht** gemergt: bei Konflikt wird er aus Profil + Präferenzen deterministisch neu berechnet (Planer ist deterministisch, Seeds im Plan).
- **Migrationen:** `dataVersion`/`version` bleiben die einzige Wahrheit; der Server lehnt zu alte/zu neue Clients mit klarem Fehler ab, statt zu raten.
- **Tests (vorzubereiten):** Zwei-Geräte-Simulation (Property-Tests: Reihenfolge der Änderungen beeinflusst das Ergebnis nicht, wo zugesichert), Offline-Änderungen und späterer Abgleich, Abbruch mitten im Sync, Migration alt→neu.
- **Nicht vorab bauen:** Sync erst nach Entscheidung zu Hosting/Auth; sonst Gefahr, zwei Lösungen zu pflegen.

## 5. Sicherheitsprüfungen (wiederkehrend, siehe `BETRIEB.md`)
Secret-Scan vor jedem Commit, Abhängigkeitsprüfung (npm/pip), Review der Aktionsallowlist bei jeder neuen Aktion, Datenschutzprüfung des KI-Kontexts bei jeder neuen Kontextangabe, Penetrationstest-Checkliste vor Freigabe (Auth, Größenlimits, Rate-Limit, Fehlermeldungen ohne Interna).
