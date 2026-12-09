# Agentische Entwicklung: Rollen, Delegation, Workflow

Stand: 2026-12-06. Ziel: nachvollziehbare, wiederverwendbare Arbeitsweise für spätere Claude-Code-Sitzungen. **Es werden keine neuen Agenten, Commands, Skills oder Hooks eingeführt** – es gibt im Repository keine bestehende Agentenstruktur, und der Bedarf dafür ist nicht nachgewiesen. Die Regeln stehen in `CLAUDE.md` (wird automatisch geladen); diese Datei erklärt sie.

## 1. Vorhandene Mittel (nicht dupliziert)
| Mittel | Herkunft | Verwendung |
|---|---|---|
| Hauptsitzung = **Lead Orchestrator** | die laufende Claude-Code-Sitzung | plant, delegiert, integriert, prüft, dokumentiert, überwacht Freigaben |
| Agenten `Plan`, `Explore`, `general-purpose`, `claude-code-guide`, `web-fetch` | von der Plattform bereitgestellt | Planung, lesende Recherche im Code, abgegrenzte Teilaufgaben, Web-Lesen |
| Skills `code-review`, `security-review`, `simplify`, `claude-api` (variiert je Sitzung) | Plattform | **unabhängige** Prüfung, Sicherheitsprüfung, Vereinfachung, API-Wissen |
| Stop-Hook `~/.claude/stop-hook-git-check.sh` | Umgebung, **nicht** im Projekt | meldet ungetrackte/unveröffentlichte Änderungen. Er verlangt Commit/Push, ersetzt aber **nie** die Freigabe des Nutzers (siehe §5). |
| `npm`-Skripte, `e2e/*.cjs`, `backend/tests`, `scripts/` | Repository | reproduzierbare Prüfungen |

## 2. Lead Orchestrator (Pflichten)
1. Vor jedem Eingriff: Git-Status, Branch, HEAD, Upstream, Diffs prüfen; fremde Änderungen schützen.
2. Anforderungen in Arbeitspakete (AP) schneiden, Reihenfolge und Abhängigkeiten festlegen, Akzeptanzkriterien aufschreiben.
3. **Ein Schreiber je Datei.** Parallele Agenten nur mit getrennten Dateibereichen oder getrennten Worktrees; Ergebnisse werden vom Orchestrator integriert, nie blind übernommen (Bericht eines Agenten ist keine Prüfung).
4. QA-Nachweise einfordern und selbst prüfen (Code lesen, Prüfungen ausführen, wenn freigegeben).
5. Konflikte lösen, Risiken und offene Entscheidungen melden, Fortschritt in Berichten festhalten.
6. Git-, Sicherheits- und Freigabegrenzen nie umgehen.

## 3. Verantwortungsbereiche (Rollen als Zuständigkeit, keine eigenen Agenten)
| Bereich | Verantwortung | Dateibereiche (Schreibrecht) | Prüft / wird geprüft durch |
|---|---|---|---|
| Product Owner | Anforderungen, Roadmap, Akzeptanzkriterien | `docs/ARCHITEKTUR_PLATTFORM_ANDROID.md` (Funktionsübersicht), Berichte | Nutzer |
| Lead Architect | Systemarchitektur, Schnittstellen, Datenmodelle | `docs/*`, `src/domain/types.ts`, `src/ai/providers.ts` | `Plan`-Agent / Review |
| Backend Engineer | API, Datenhaltung, Provider | `backend/**` | `code-review`, `security-review` |
| Frontend Engineer | React, TS, PWA, Capacitor-Shell | `src/pages`, `src/ui`, `src/*.tsx`, `public/` | Review, E2E |
| AI Engineer | Provider, Routing, Action Engine, Function Calling | `src/ai/**` (außer `local/` eingefroren), `backend/ai`, `backend/services/action_validator.py` | unabhängiger Review, `cloudPolicy`-Synchrontest |
| Speech Engineer | STT/TTS, Push-to-talk, Einwilligung | (AP4) `src/ai/speech*`, `backend/api/transcribe*` | Privacy-Review |
| Nutrition Domain Expert | Nährwertlogik, Makros, Regeln, Datenqualität | `src/domain/**`, `src/data/**`, `scripts/bls/**` | Domänen-Tests; keine KI-Änderung an Nährwerten |
| Privacy & Security Engineer | Datenschutz, Schlüssel, Auth, Prüfungen | `docs/SICHERHEIT_AUTH_SYNC.md`, `SECURITY_REPORT.md`, Konfig | `security-review` |
| QA Engineer | Tests, Regression, Fehleranalyse | `*.test.ts`, `backend/tests`, `e2e/**` | unabhängig vom Autor der Funktion |
| UI/UX Engineer | Designsystem, Benutzerführung, Accessibility, Mobile UX | `src/ui`, `index.css` | Gerätetest, A11y-Prüfung |
| DevOps & Operations | Deployment, Monitoring, Backups, Betrieb | `docs/BETRIEB.md`, (später) CI/Deploy-Konfiguration | Freigabe vor jeder produktiven Änderung |
| Documentation Engineer | technische Doku, Betriebsanleitung, Änderungsnachweise | `docs/**`, `README.md`, `IMPLEMENTATION_STATUS.md` | Orchestrator |

Neue Rollen/Agenten **nur**, wenn wiederholt eine Aufgabe ohne sie scheitert oder zu viel Kontext verbraucht – dann mit schriftlichem Nachweis des Bedarfs in dieser Datei.

## 4. Workflow (Pflichtfolge)
1 Anforderung analysieren → 2 Code/Abhängigkeiten lesen → 3 Architektur/Umsetzung planen → 4 delegieren → 5 implementieren → 6 **unabhängiger Review** (anderer Agent/Skill als der Autor, mit `code-review`/`security-review`) → 7 Tests ausführen (nur mit Freigabe) → 8 Regression/Sicherheitsfolgen prüfen → 9 QA-Ergebnis dokumentieren (mit Stufe) → 10 Orchestrator bewertet → 11 Nutzerfreigabe, wo erforderlich.
**Kein Paket gilt als fertig**, wenn nur Plan oder ungetesteter Code vorliegt; der Bericht nennt dann ehrlich „implementiert“ bzw. „statisch geprüft“.

## 5. Git-, Sicherheits- und Freigabegrenzen (Stand 2026-12-07)
Erlaubt: Commit/Push (Entwicklungsbranch), Tests, lokale/Entwicklungs-Builds, Emulator, Installation von Entwicklungswerkzeugen, technische Entscheidungen im Projekt. **Gesperrt ohne ausdrückliche Freigabe:** kostenpflichtige Dienste/Verträge, produktive Infrastruktur, produktive Daten migrieren/löschen, Play-Store-Veröffentlichung, öffentliche Releases, iOS. Hooks und Agenten ändern daran nichts (Hooks sind nicht die Quelle von Freigaben, aber auch kein Verbot für erlaubte Schritte). Aufräumbefehle (`git clean`, `git reset --hard`, `rm -r`) nur mit konkretem Grund und Prüfung des Ziels; fremde Änderungen werden nie überschrieben.

### 5a. Stop-Hooks und /goal-Bedingungen (Ursachenanalyse „neun Blockaden“, 2026-12-07)
**Befund.** In der Sitzung gab es zwei verschiedene Stop-Mechanismen:
1. `~/.claude/stop-hook-git-check.sh` (verwaltete Umgebungskonfiguration, `/etc/claude-code/managed-settings.json`): blockiert nur bei uncommitteten/ungetrackten Änderungen oder unveröffentlichten Commits und meldet sich mit `stop_hook_active` höchstens einmal je Stopp. Er war **nicht** die Ursache; mit sauberem, gepushtem Baum beendet er mit Exit 0 (geprüft).
2. Die **sitzungsgebundene `/goal`-Bedingung** (ein modellbewerteter Stop-Hook, dessen Text die Zielbeschreibung wiederholt): Sie prüft nach jedem Antwortende anhand des Transkripts, ob das Ziel „marktreife App auf dem Galaxy S23 Ultra“ belegt ist. Dieses Kriterium ist in der Cloud-Umgebung **prinzipiell nicht erfüllbar** (kein Gerät, kein Emulator/KVM); jede ehrliche Abschlussmeldung musste deshalb erneut blockiert werden. Das ergab die neun gleichlautenden Rückmeldungen. Die Bedingung löscht sich erst, wenn sie erfüllt ist.

**Behebung (Ursache, nicht Grenzwert).**
- Abnahmekriterien für `/goal` werden so formuliert, dass sie **in der Umgebung belegbar** sind (Tests mit Zahlen, Build-Artefakt mit SHA-256, Screenshots, Git-Zustand). Eine Geräteabnahme ist ein **Nutzer-Meilenstein** (`docs/ABNAHMETEST_S23.md`), keine Stop-Bedingung der Cloud-Sitzung.
- Objektiver Nachweis in einem Lauf: `npm run qa:gate` (Git-Lage, `tsc`, Vitest, pytest; ausdrücklich ohne Geräteaussage).
- Der Orchestrator wiederholt bei einer unerfüllbaren Bedingung nicht dieselbe Abschlussmeldung, sondern benennt einmal klar den fehlenden Nutzernachweis und arbeitet an allem Belegbaren weiter.
- Nicht geändert: Hook-Konfiguration, Blockadegrenzen, Git-/Sicherheitsprüfungen. Eine laufende `/goal`-Bedingung kann nur der Nutzer mit `/goal clear` beenden oder durch eine belegbare Neufassung ersetzen.

## 6. Qualitätsstufen und Nachweise
| Stufe | Nachweis, der verlangt wird |
|---|---|
| geplant | Dokument/Aufgabe |
| implementiert | Code vorhanden, per Lesen geprüft |
| statisch geprüft | `tsc --noEmit` / `py_compile` ohne Fehler (Ausgabe genannt) |
| automatisiert getestet | tatsächlich ausgeführter Testlauf mit Zahlen (Vitest/pytest/E2E), reproduzierbar; Fehlschläge werden gemeldet |
| auf realem Android-Gerät getestet | Protokoll/Screenshot vom S23 Ultra nach Testplan |
| unabhängig geprüft | Review durch eine vom Autor unabhängige Rolle, Befunde dokumentiert |
| freigegeben | ausdrückliche Zustimmung des Nutzers |

**Nachtrag (Stand 0.12.0, 2026-12-09, zweite Serie von Blockaden):** Erneut blockierte nicht `~/.claude/stop-hook-git-check.sh` (Prüfung: Exit 0 bei sauberem, gepushtem Baum, auch mit `stop_hook_active` true/false), sondern die sitzungsgebundene, modellbewertete `/goal`-Bedingung „Local-First KI und vollständige App-Steuerung“. Ihre Begründung lautete jeweils, der Gerätetest auf dem S23 Ultra fehle und die Modelldatei sei unbestätigt. Beides ist ein dokumentierter, legitimer **Nutzer-Meilenstein** (`docs/ABNAHMETEST_S23.md` Abschnitt O, `docs/AKTIONSMATRIX.md` offene Punkte), die Bedingung verlangt ihn aber als Stop-Kriterium. Das ist ein Formulierungsproblem der Bedingung, kein Fehler im Code oder in der Hook-Konfiguration. Es gibt keine projektseitige Stelle, die sie lockern darf (Hooks/Grenzen dürfen laut `CLAUDE.md` nicht geändert werden, `CLAUDE_CODE_STOP_HOOK_BLOCK_CAP` bleibt unberührt). Behebung durch den Nutzer: `/goal clear` oder Neufassung mit Cloud-Kriterien (Vitest/pytest/tsc/E2E-Zahlen, Git-Stand, APK-Prüfsumme, Aktionsmatrix) und dem Zusatz „Geräteabnahme S23 bleibt als OFFEN dokumentiert und ist keine Stop-Bedingung“. Die Anwendungsfunktionalität wurde nicht verändert.

## 7. Eskalation
Entscheidungen, die Geld, Datenschutz, Sicherheit, Hosting, Veröffentlichung oder Architekturwechsel betreffen, gehen immer an den Nutzer. Blocker werden mit Ursache, Optionen und Empfehlung gemeldet; lösbare technische Details entscheidet der Orchestrator und dokumentiert sie.

**Nachtrag (Stand 0.9.5):** Die früheren Blockaden endeten, sobald die Zielbedingung beweisbar formuliert wurde. Die neue `/goal`-Bedingung trennt ausdrücklich *automatisierte QA* (in der Cloud belegbar) von der *externen Geräteabnahme* (K/L in `docs/ABNAHMETEST_S23.md`, offen). Das ist die dauerhafte Behebung: Ziele nur mit Kriterien formulieren, die im Transkript belegbar sind (`npm run qa:gate`, Testzahlen, Commit/Push, APK-Prüfsumme). Es wurde keine Blockadegrenze erhöht; weder `~/.claude/stop-hook-git-check.sh` noch Hooks/Agenten/Skills im Projekt wurden verändert. `npm run qa:gate` prüft Git-Zustand, tsc, Vitest und pytest und weist aus, was nicht abgedeckt ist (keine Geräte-/E2E-/Sicherheitsprüfung; Sicherheitsreview läuft über den Skill `security-review`).
