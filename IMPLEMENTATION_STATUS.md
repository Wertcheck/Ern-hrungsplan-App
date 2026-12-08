# Implementierungsstatus

> **Hinweis (2026-12-06):** Neue Stufenskala siehe `CLAUDE.md` und `docs/AGENTIC.md`: geplant · implementiert · statisch geprüft · automatisiert getestet · auf realem Android-Gerät getestet · unabhängig geprüft · freigegeben. Die Tabelle unten stammt vom 15.11. (Stufen I/A/B/U); der Abschnitt „Stand 2026-12-06“ am Ende ergänzt den aktuellen Stand und nennt den Ausführungsstatus der Tests ehrlich.

Stand: 2026-11-15, Branch `claude/nutrition-planner-app-3ixfrf`.
Stufen: **I** implementiert · **A** automatisiert getestet (Vitest/pytest) · **B** im Browser geprüft (Playwright, Chromium) · **U** unabhängig geprüft (durch Dritte/echtes Gerät/echte Anbieter).
**Keine Funktion hat Stufe U** – es gab keine unabhängige Prüfung, kein echtes Android-Gerät und keine Live-Aufrufe echter KI-Anbieter.

| Bereich | I | A | B | Anmerkung |
|---|:-:|:-:|:-:|---|
| Profil, Kalorienziel (Mifflin-St Jeor, transparent) | ✓ | ✓ | ✓ | Untergrenze 1.200 kcal, max. ±10 % |
| Lebensmittelverwaltung (suchen/anlegen/ändern/löschen/Favorit/Ausschluss) | ✓ | ✓ | ✓ | |
| Lebensmittel-Datenmodell v2 (Gruppe, Zustand, Qualität, Spuren, Mikros, Quelle) | ✓ | ✓ | ✓ | |
| **BLS 4.0**: Import (reproduzierbar), 99 Standard-Lebensmittel, Volltext-Suche über 7.140 Einträge, Übernahme | ✓ | ✓ | ✓ | siehe `BLS_INTEGRATION.md` |
| Allergien/Unverträglichkeiten/Spuren, „Herkunft unbekannt“ | ✓ | ✓ | ✓ | keine Allergenfreiheits-Garantie |
| **12 Ernährungsweisen** als Registry + eigene Regeln + Konflikterkennung | ✓ | ✓ | ✓ | Carnivore, Vegan, Vegetarisch, Pescetarisch, Flexitarisch, Keto, Low Carb, High Protein, Paleo, Mediterran, Basisch, Mischkost |
| Öle/Fette (warm/kalt, Hauptöl, Ausschluss) | ✓ | ✓ | ✓ | |
| Planer v2 (Tageskombinationssuche + Portionslösung) | ✓ | ✓ | ✓ | siehe `ARCHITECTURE.md` |
| Pläne 7/14/21/30 Tage, Tag/Woche/Monat, Tausch, Löschen, Ergänzen, Portion | ✓ | ✓ | ✓ | |
| Rezepte (91 eingebaut), Portionsrechner, eigene Rezepte | ✓ | ✓ | ✓ | |
| Einkaufsliste (aggregiert, gruppiert, manuell, live) | ✓ | ✓ | ✓ | |
| Nährstoffbilanz (11 Mikronährstoffe + Ballaststoffe + Eiweiß), „Datenlage unzureichend“ | ✓ | ✓ | ✓ | Referenzwerte nicht gegen D-A-CH-Original verifiziert |
| Fortschritt (Gewicht, Einhaltung, Kalorien) | ✓ | – | ✓ | Berechnung nicht unit-getestet |
| Persistenz v2, Migration v1→v2, strenger Import, Löschen ohne Rückschreiben | ✓ | ✓ | ✓ | |
| PWA: Manifest, PNG-Icons, Precache-Service-Worker, Offline-Neuladen | ✓ | – | ✓ | Chromium-Desktop/-Mobile-Emulation, kein echtes Gerät |
| KI-Backend (FastAPI): OpenAI- + Anthropic-Adapter, Mock, Einstellungen, Kosten, Rate-Limit, Redaktion | ✓ | ✓ (140) | ✓ (Mock) | **echte Provider nie aufgerufen** |
| KI-Chat-UI (Sidebar/mobile Vollansicht), Streaming, Abbruch, Fehlerzustände | ✓ | ✓ | ✓ (Mock) | |
| Nutrition-Context (Datenminimierung), Datenvorschau, Einwilligung | ✓ | ✓ | ✓ | |
| Kontrollierte Aktionen (Vorschlag → Engine-Prüfung → Bestätigung → erneute Prüfung) | ✓ | ✓ | ✓ | |
| Lokaler Berater ohne KI (offline) | ✓ | ✓ | ✓ | |

## Nicht umgesetzt / offen
- **USDA-Verifizierung**: Zugriff durch die Netzwerkrichtlinie bzw. Berechtigungsprüfung blockiert; 9 Lebensmittel bleiben „Richtwert“ (Speck, Kurkuma, Zimt, Kreuzkümmel, Paprikapulver, Avocadoöl, Wasser, grüner Tee, Kaffee).
- **Lebensmittelfotografie**: nicht umgesetzt (keine lizenzgeprüfte Bildquelle erreichbar; es werden keine ungeprüften Bilder verwendet). Emoji-Kacheln bleiben.
- **Echte Anbieter-Tests, Kostenabgleich mit echter Abrechnung**: nicht durchgeführt (Schlüssel liegen auf deinem Rechner).
- **Android-Gerätetest**: nicht möglich (Cloud-Umgebung).
- **BLS-Allergene**: BLS enthält keine; Tags sind eigene Näherungen.
- **Git-Push**: HTTP 403 (GitHub-App nicht installiert), Commits liegen lokal.
- OpenAI-Preisliste leer (keine Preise erfunden); Kostenanzeige dann „nicht berechenbar“.


## Stand 2026-12-07 (Ergänzung, nach Android-Entwicklung)
Tatsächlich ausgeführt: Vitest **428/428**, pytest **210/210**, Browser-Tests app **88/88**, redesign **72/72**, actions **15/15**, ai **21/21**, android **17/17**, `tsc` 0 Fehler, Android-Lint 0 Fehler (16 Warnungen). Details: `docs/TESTBERICHT.md`.

**0.9.4-test (Ergänzung):** Planer ergänzt bei hohem Kalorienziel Zwischenmahlzeiten (Option im Profil, abschaltbar; einmalige Tagesziele wie bisher), neue Plan-Hinweise `extra-meals`/`macro-dev`, Portions-/Makrogewichtung angepasst (Tests in `src/domain/planIssues.test.ts`, `engine.test.ts`); 15 lizenzgeprüfte Rezeptfotos (`docs/BILDKONZEPT_LIZENZEN.md`, manueller Commons-Abgleich offen); `npm run qa:gate`; Ursachenanalyse der Stop-Blockaden `docs/AGENTIC.md` §5a. Stufe: automatisiert getestet (Vitest 408/408, pytest 210/210, Browser app 88/88, redesign 61/61, actions 15/15, ai 20/20, android 17/17), unabhängig gelesen (Planer, Bildlizenzen); **nicht auf dem Gerät geprüft**.

**0.11.0-test (Lokale KI Gemma 3 1B, LiteRT-LM):** Neues natives Capacitor-Plugin `LocalLlm` (Kotlin, `litertlm-android` 0.20.1, Gemma 3 1B Instruct 4-Bit, Modelldatei separat per Download, nicht in der APK) + `src/ai/localModel/*` (Provider `local-model` im bestehenden `IntentRouter`, Adapter für den vorhandenen `LlmEngineHost`, Einstellungskarte mit Status/Fortschritt/Speicher/Laden/Entladen/Löschen, Entladen nach Inaktivität). Aktionen nur mit Vorschau + Bestätigung über die Action Engine; keine Nährwerte vom Modell (Zahlen-Guard); Eingaben bleiben auf dem Gerät. WebGPU/WebLLM bleibt eingestellt, `src/ai/local/*`/`src/bench/*`/`llm-bench.html` unverändert. Details, Lizenz (Gemma Terms of Use), Einschränkungen: `docs/LOKALE_KI_GEMMA3.md`. Tatsächlich ausgeführt: Vitest 471/471 (29 neu, Mock-Plugin, inkl. fehlende/unvollständige/abgeschnittene/beschädigte Modelldatei), pytest 211/211, tsc, qa:gate (bestanden), e2e:app 88/88, e2e:actions bestanden, e2e:ai 25/25 (HEAD 906fd08), JVM-Unit-Tests `ModelDownloaderTest` 11/11 (echter Download-Pfad gegen lokalen HTTP-Server: Prüfsumme, Range-Fortsetzung, Server ohne Range, abgeschnitten, falsche Prüfsumme, zu wenig Speicher, 404/403, Abbruch, unsichere Weiterleitung, Token-Header; `./gradlew :app:testDebugUnitTest`), `android:release` (APK 28 MB, signiert). **Nicht geprüft:** Modell-Download (Hugging Face aus der Cloud nicht erreichbar, vom Nutzer vorgegebener Dateiname `Gemma3-1B-IT_q4_ekv1280_sm8550.litertlm` aus der Cloud unverifiziert), reale Inferenz, RAM/Temperatur auf dem S23 (Abnahme O in `docs/ABNAHMETEST_S23.md`).

**0.10.0-test (Mobile-UX-Redesign):** Fünf-Tab-Navigation (Übersicht, Plan, Rezepte, Einkauf, Mehr); Coach als runder, mittiger Schwebe-Button über der Leiste (eigenes Sprechblasen-Funken-Icon statt Roboter), Chat mobil als Vollbild; Textreduktion (Untertitel/Dauerhinweise entfernt, `InfoTip` für Details; Sicherheits- und Datenschutzhinweise bleiben); Kategorie-Emojis durch Linien-Icons ersetzt; Eingabebereich des Coach unverändert (Mikrofon-Platz vorhanden, keine neue Sprachfunktion). Konzept: `docs/UX_KONZEPT_0.10.md`. Tatsächlich ausgeführt: Vitest 442/442, E2E redesign 75/75, app 88/88, ai 25/25, actions alle PASS (Details im Abschlussbericht/`docs/TESTBERICHT.md`). Visual-QA nur per Playwright (412×915@2×, Desktop), **keine echten S23-Screenshots**; Geräteabnahme offen.

**0.9.10-test (Audit KI-/Server-Zustände, Datenschutz, Datenintegrität):** Per Code-Audit (zwei lesende Agenten + eigene Prüfung) belegt und behoben: Berater-Zustände „Kein Server eingerichtet“ und „letzte KI-Anfrage fehlgeschlagen“; UI-/Doku-Texte zur Datenübertragung an das tatsächliche Verhalten angepasst (Chat-Verlauf bis 12 Nachrichten geht unabhängig von den Freigaben mit, Freitext ungefiltert, Sync = gesamter Stand unverschlüsselt auf dem Server, Server kennt keine Einwilligungen); einmalige Bestätigung vor dem ersten Geräteabgleich; `scopeFor` ohne Fehltreffer („Alternativen“); Makroziele 0/0/0 abgelehnt (vorher NaN im Plan); Allergene/Ausschlüsse auf Einkaufsliste (KI und Chat) abgewiesen, im Formular mit Rückfrage; Öl-/Fett-Ausschluss („Butter: Nein“) gilt nun auch für Rezepte mit direkter Zutat. **Bekannt und offen (nicht behoben):** Vorrat/Kühlschrank wird nicht von der Einkaufsliste abgezogen (Vorrat hat keine Mengen); Einkaufsliste umfasst den ganzen Plan ohne Datums-/Gegessen-Filter, `checked/removed` bleiben bei Planänderungen bestehen; zwei Quellen für die Personenzahl (`plan.persons` vs. `profile.persons`) nach Import/Sync; manuell gesetzte Portionsfaktoren (UI 0,25–4×) umgehen Engine-Grenzen (werden vom Plan nur gewarnt); Makroziele werden bei späterer Kalorienänderung nicht neu validiert, UI-Grenzen uneinheitlich zu Schema/Engine; Allergie-Änderung im Formular berechnet den Plan nicht neu; Intoleranz-Regeln sind bewusst schwächer (Spuren/unbekannte Allergeninfo); Server-seitige Einwilligungsprüfung und Verschlüsselung des Sync-Speichers fehlen (Architekturentscheidung nötig). Tatsächlich ausgeführt: Vitest 442/442 (neu u. a. Integritäts-Tests in `engine.test.ts`, `mode.test.ts`, `ai.test.ts`). **Realer S23-Ultra-Test offen.**

**0.9.9-test (Berater: Modus, Gesprächsführung, Profilangaben):** Ursache der Screenshot-Beobachtung: der Kopf zeigte für *jeden* Nicht-Cloud-Zustand „Lokal · keine Datenübertragung“ (auch bei nicht erreichbarem Backend, fehlendem Schlüssel/Modell, Kostenlimit), der Fallback war ein langer statischer Hilfetext, und „X und Y sind meine präferierten Öle“ wurde von keiner Regel erkannt. Jetzt drei getrennte Zustände (`src/ai/mode.ts`): **Lokal** (bewusst: keine Einwilligung / KI aus), **Cloud** (aktiv), **Fehler** („Cloud-KI nicht verfügbar · Grund“, Warnfarbe, Banner mit Link zu „KI & Server“, Hinweis in jeder Ersatzantwort). Lokale Antworten sind kurz und kontextbezogen (langer Text nur bei „Hilfe“). Persönliche Angaben („… sind meine bevorzugten Öle“, „ich esse gerne …“) werden als Profiländerung erkannt und **nur nach ausdrücklicher Bestätigung** gespeichert (bestehende Vorschau/Änderungsprotokoll/Undo, keine neue Architektur, keine neuen Aktionstypen); Öle landen zusätzlich in `prefs.oils.preferred` (Ölwahl des Planers). Erdnussöl als Lebensmittel ergänzt (`BUILTIN_DATA_VERSION` 5; Allergen Erdnuss). Cloud-Modus nutzt unverändert `toActions` (Pending → Bestätigung → Audit/Undo). Tatsächlich ausgeführt: Vitest 436/436, pytest 210/210, E2E ai 25/25 (alle drei Zustände, Backend beendet → Fehlerzustand), app 88/88, redesign 72/72, actions ohne Fehlschlag, qa:gate Exit 0. **Realer S23-Ultra-Test offen.**

**0.9.8-test (UI/UX-Feinschliff):** Plan-Karten ohne Überlagerung, Portions-Badges (Ausnahme >1,5×, manuell >1,7× mit Planwarnung), vollständiger Berater-Status, kein durchscheinender Inhalt über der Navigation, Grund-Anzeige bei inkompatiblen Rezepten, kompaktere Schnellaktionen/Mehr. Tatsächlich ausgeführt: Vitest 428/428, E2E app 88/88, redesign 72/72, ai 21/21, android 17/17, actions ohne Fehlschlag; unabhängige visuelle QA per Screenshots (2 Runden). **Realer S23-Ultra-Test offen.**

**0.9.7-test (Produktentscheidung Portionen):** Planer-Obergrenze 1,7× (`FACTOR_MAX`, vorher 2,0×); bevorzugt 0,75–1,5×; Portionen über 1,5× sind Ausnahmen und werden in Plan-Karte („Ausnahme · empfohlen …“) und Planhinweis `portion-range` gekennzeichnet. 4.000 kcal mit 5 Mahlzeiten (inkl. Snacks): Abweichung ≤ 0,5 %, max. 1,7×, 6–14 % der Portionen über 1,5× (Seeds 1/3/7); mit 3 Mahlzeiten 23–46 % (Hinweis „Warnung“, Alternative: 5 Mahlzeiten). Fehlende Food-Fotos bleiben beim Zutaten-Icon und blockieren nichts; Pexels-API bleibt aus, 15 lizenzdokumentierte Fotos erhalten. Geräteabnahme S23 Ultra weiterhin **extern offen**.

**0.9.6-test (UI/UX-Optimierung):** globaler CSS-Layer-Fehler behoben (Nav-Schrift), kompaktere Übersicht/Plan/Einkauf/Berater, Icon-Kacheln statt Emoji-Collagen, einheitliche Chips. Keine Änderung an Engine, Datenmodell oder Providern. Statisch geprüft und automatisiert getestet (Vitest 427/426, E2E app 88/88, redesign 68/68, actions, ai 20/20, android – tatsächlich ausgeführt); unabhängige visuelle QA siehe Bericht; **realer S23-Ultra-Test offen**.

**0.9.5-test (Ergänzung, Planung und Fotos):** 24 neue energiereiche Rezepte (5 Frühstücke, 3 Snacks, 16 Hauptgerichte; Nährwerte nur über die Engine aus den Zutaten berechnet; Rezeptbestand 91 → 115; `BUILTIN_DATA_VERSION` 4 → bestehende Installationen erhalten die Rezepte, Profile/Pläne/Favoriten bleiben), Eskalation auf Zusatzmahlzeiten schon bei geringer Portionsüberschreitung, Portionshinweis (`portion-range`) ab 10 % statt 20 % (Info), ab 20 % Warnung. Gemessen (Standardprofil, 7 Tage, Seed 3): **4.000 kcal** – 3 Mahlzeiten (≈ 3,6/Tag): Abweichung ≤ 0,3 %, 24 % der Portionen über 1,5× (vorher 74 %), max. 1,65×; 5 Mahlzeiten: 11 % über 1,5× (vorher 69 %), max. 1,7×, Hinweis `portion-range`. 4.500 kcal: ≤ 0,4 % Abweichung (vorher 18–22 %), 26–38 % über 1,5×, Warnung sichtbar. Obergrenze 1,5× unverändert empfohlen, hart 2,0×; Überschreitungen bleiben gekennzeichnet; als unerreichbar gilt z. B. 7.000 kcal. Hauptgerichte bleiben der Engpass (ein 1.280-kcal-Mittagessen bei 1,5× wäre unrealistisch). Tests: `src/domain/highcalorie.test.ts`, `planIssues`, `persistence`. Fotos: Pexels-Intake ohne API (`scripts/images/ingest_pexels.py`, Register `docs/ASSET_LICENSES.md`), **0 Pexels-Fotos** integriert (aus der Cloud nicht prüfbar), 15 von 115 Rezepten mit Commons-Foto, 100 bewusst ohne Foto. Geräteabnahme K/L **offen**.

| Bereich | Stufe | Anmerkung |
|---|---|---|
| Deterministische Planung, Rezepte, Einkaufsliste, Fortschritt, Persistenz | automatisiert getestet + Desktop-Browser | kein Gerätetest |
| Action Engine (Text/Regeln/Cloud/Formulare), Undo, Makroziele | automatisiert getestet + Desktop-Browser | |
| Provider-Schnittstellen, Cloud-Aktionsfreigabe (17 Typen, KI ohne Nährwert-/Stammdatenrechte) | automatisiert getestet | echte Anbieter nie aufgerufen |
| Backend: Bearer-Auth, CORS, Sync mit Backups/Revisionen, Transkription (`gpt-transcribe`, offiziell verifiziert) | automatisiert getestet (Fake/Mock) | Betrieb hinter HTTPS ungeprüft |
| Android-App (Capacitor 8): Build, Signatur, Manifest, Keystore-Plugin, Zurück-Taste (Logik) | **gebaut, statisch + automatisiert geprüft; nicht auf Gerät** | `James-Nutrition-0.9.4-test.apk` |
| Sprachsteuerung (Push-to-talk, Einwilligung, Transkript) | automatisiert getestet (Fake-Mikrofon, Mock-Transkription) | echte Erkennungsqualität/Mikrofon auf Gerät ungeprüft |
| Geräteabgleich (Konflikt, Sicherung, Löschkonzept) | automatisiert getestet | |
| Unabhängiger Review | 2 Durchläufe (Agent), Befunde behoben/dokumentiert | kein menschlicher Review |
| Open Food Facts / USDA-Integration, Barcode | geplant | Lizenzprüfung in `docs/DATENQUELLEN_LIZENZEN.md` |
| Auf realem Android-Gerät getestet / freigegeben | **nein** | Abnahmetest: `docs/ABNAHMETEST_S23.md` |
