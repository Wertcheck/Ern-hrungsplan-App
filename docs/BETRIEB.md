# Betrieb: Verantwortlichkeiten, Abläufe, Ist-Stand und Lücken

Stand: 2026-12-06. **Ehrlich getrennt:** „Ist“ = im Repository vorhanden; „Soll“ = geplant. Keine automatische Veröffentlichung oder produktive Änderung ohne ausdrückliche Freigabe des Nutzers.

| Thema | Ist (belegt im Code) | Soll / Lücke | Verantwortung |
|---|---|---|---|
| Deployment/Konfiguration | Lokal: `npm run dev/preview`, Backend `python -m backend` auf `127.0.0.1:8787`; Vite leitet `/api` weiter. Kein Hosting, kein CI, keine Release-Prozedur, keine Tags | Hosting-Entscheidung (siehe `ARCHITEKTUR_PLATTFORM_ANDROID.md` §6), reproduzierbarer Build, Versionsnummer + Changelog je Release, Rollback = vorherigen Build/Tag wieder ausliefern | DevOps (Freigabe nötig) |
| Umgebungsvariablen/Secrets | `.env` (git-ignoriert), `python -m backend.check_env` zeigt nie Werte, Logs redigieren Schlüssel, Schlüssel nur im Backend (`AI_PROVIDER_GUIDE.md`) | Secret-Store beim Hosting, Rotation, Secret-Scan vor jedem Commit (manuell vorhanden, nicht automatisiert) | Security |
| Datenbankmigrationen | Frontend: Versionsfeld + Migration v1→v2, strenger Import. Backend: Datei-JSON (`backend/data/`) ohne Migrationen | Versionierung der Backend-Dateien/DB, Migrationsskripte + Tests, bei Sync Datenbankmigrationen | Backend |
| Backups/Wiederherstellung | Nutzer: manueller Export/Import im Browser. Backend-Daten (`backend/data`, git-ignoriert: Einstellungen, Nutzungsprotokoll) **ohne Backup** | regelmäßiges Backup der Backend-Daten + getesteter Restore; Hinweis zur Datensicherung in der App | DevOps |
| Logging/Ereignisse | Python-Logging, Redaktion von Schlüsseln (`security.py`), Nutzungsprotokoll (Tokens/Kosten) | strukturierte Logs ohne personenbezogene Inhalte, Aufbewahrungsfrist, Fehler-/Ereignisansicht | Backend |
| Monitoring/Health | `GET /api/health` → `{"ok": true}`; `GET /api/ai/status` | Health mit Abhängigkeitsprüfung (Schreibzugriff Datenverzeichnis, Provider-Konfiguration ohne Live-Aufruf), externe Überwachung, Alarmierung | DevOps |
| Provider-Ausfälle | Fallback-Anbieter, Wiederholungen, klare Fehlermeldungen, lokaler Berater/Regeln als Rückfall (vorhanden, mit Mock getestet) | Live-Ausfalltests mit echten Anbietern (nie durchgeführt), Statusanzeige | AI/Backend |
| Kostenkontrolle | Monatslimit, Rate-Limit, Nutzungsprotokoll; Preise nur für Anthropic hinterlegt, OpenAI bewusst leer → Kosten „unbekannt“ | Preise pflegen oder harte Aufruf-/Audio-Minuten-Limits; Kosten je Nutzer; Abgleich mit echter Abrechnung | Backend/Privacy |
| Datenschutz/Löschung | Lokal: Export, „Alles löschen“ (entfernt alle App-Schlüssel), Einwilligung für KI, Datenvorschau | Server-Löschung bei Sync, getrennte Einwilligungen (Audio, Sync), Datenschutzhinweis je Anbieter | Privacy |
| Sicherheitsupdates | keine Automatisierung | monatliche Abhängigkeitsprüfung (`npm audit`, `pip-audit` – Installation/Freigabe nötig), Update-Protokoll | Security |
| Incident-Management | – | Ablauf: erkennen → eindämmen (Schlüssel sperren/rotieren, KI abschalten – Schalter `enabled` vorhanden) → analysieren → wiederherstellen → Nachbericht in `docs/incidents/` | Orchestrator + Nutzer |
| Release-/Versionsdokumentation | `IMPLEMENTATION_STATUS.md`, Berichte | `CHANGELOG.md`, Semver, Release-Checkliste (Tests grün, Secret-Scan, Datenmigration getestet, Gerätetest, Freigabe) | Documentation |

## Standard-Checkliste vor jeder Veröffentlichung (Soll)
1. Git-Status sauber, Branch/HEAD dokumentiert. 2. Alle automatisierten Tests ausgeführt und grün (Zahlen im Bericht). 3. Secret-Scan ohne Treffer. 4. Migration alt→neu getestet. 5. Gerätetest S23 nach Plan. 6. Unabhängiger Review. 7. **Ausdrückliche Freigabe des Nutzers.** 8. Release-Notizen, Tag, Rollback-Pfad bekannt.
