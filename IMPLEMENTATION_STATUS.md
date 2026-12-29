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
| **BLS 4.0**: Import (reproduzierbar), 100 Standard-Lebensmittel, Volltext-Suche über 7.140 Einträge, Übernahme | ✓ | ✓ | ✓ | siehe `BLS_INTEGRATION.md` |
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

**0.12.0-test (Local-First: alle Seiten über die Action Engine, Gemma mit vollem Aktionsumfang):** Alle UI-Schreibzugriffe laufen über `act()` der Action Engine (Wächtertest `noDirectWrites`), neue Aktionen (`create_plan`, `update_food`, `save_food/recipe`, Öle, eigene Regeln, Allergien/Einwilligungen nur Nutzer, `navigate`, `set_eaten`, `shopping_reset`, Favorit, Löschen), Schutzklasse `USER_ONLY`. Gemma-Schema (`llmAction.ts`) deckt alle KI-fähigen Aktionen ab (Rückfragen, Mehrfachbefehle, Datumsangaben). Cloud-KI zurückgestellt (unverändert). Aktionsmatrix, Architektur, QA-Befunde: `docs/AKTIONSMATRIX.md`. Tatsächlich ausgeführt: Vitest 599/599, pytest 211/211, tsc, e2e:app 88/88, e2e:actions, e2e:ai 25/25, redesign 77/77, Android-Release, unabhängiger QA-Review (keine Blocker). **Offen:** S23-Gerätetest (Treffsicherheit des 1B-Modells, RAM, Temperatur).

**0.11.2 (KI bedient mehr von der App, Teil 1):** Neue Engine-Aktionen `set_eaten` (gegessen markieren), `shopping_reset` (entfernte Einträge zurück / Haken entfernen), `set_recipe_favorite`, `delete_recipe` (nur eigene Rezepte, Klasse B, Plan-Warnung), `delete_weight`; Regel-NLU-Sätze dafür, Vorschau + Bestätigung + Undo wie alle Aktionen. Cloud-KI darf sie **noch nicht** vorschlagen (cloudPolicy/Backend unverändert, Test sichert das). Nährwerte, Allergien, Profil und Datenlöschung bleiben für die KI gesperrt. Lokales Gemma-Schema (`llmAction.ts`) unverändert. Tatsächlich ausgeführt: Vitest 482/482 (9 neu), pytest 211/211, tsc, e2e:actions 15/15. **Offen (Teil 2):** UI-Seiten (Plan/Übersicht/Einkauf/Rezepte/Fortschritt/Lebensmittel) schreiben weiter direkt am Engine-Pfad vorbei; weitere Aktionen (create_plan, update_food, Öle, eigene Regeln, Navigation) und Cloud-Freigabe der risikoarmen Typen. Lückenmatrix: Ergebnis des Audits in dieser Sitzung.

**0.11.0-test (Lokale KI Gemma 3 1B, LiteRT-LM):** Neues natives Capacitor-Plugin `LocalLlm` (Kotlin, `litertlm-android` 0.20.1, Gemma 3 1B Instruct 4-Bit, Modelldatei separat per Download, nicht in der APK) + `src/ai/localModel/*` (Provider `local-model` im bestehenden `IntentRouter`, Adapter für den vorhandenen `LlmEngineHost`, Einstellungskarte mit Status/Fortschritt/Speicher/Laden/Entladen/Löschen, Entladen nach Inaktivität). Aktionen nur mit Vorschau + Bestätigung über die Action Engine; keine Nährwerte vom Modell (Zahlen-Guard); Eingaben bleiben auf dem Gerät. WebGPU/WebLLM bleibt eingestellt, `src/ai/local/*`/`src/bench/*`/`llm-bench.html` unverändert. Details, Lizenz (Gemma Terms of Use), Einschränkungen: `docs/LOKALE_KI_GEMMA3.md`. Tatsächlich ausgeführt: Vitest 473/473 (31 neu, Mock-Plugin, inkl. fehlende/unvollständige/abgeschnittene/beschädigte Modelldatei), pytest 211/211, tsc, qa:gate (bestanden), e2e:app 88/88, e2e:actions bestanden, e2e:ai 25/25 (HEAD 906fd08), JVM-Unit-Tests `ModelDownloaderTest` 11/11 (echter Download-Pfad gegen lokalen HTTP-Server: Prüfsumme, Range-Fortsetzung, Server ohne Range, abgeschnitten, falsche Prüfsumme, zu wenig Speicher, 404/403, Abbruch, unsichere Weiterleitung, Token-Header; `./gradlew :app:testDebugUnitTest`), `android:release` (APK 28 MB, signiert). **Nicht geprüft:** Modell-Download (Hugging Face aus der Cloud nicht erreichbar, vom Nutzer vorgegebener Dateiname `Gemma3-1B-IT_q4_ekv1280_sm8550.litertlm` aus der Cloud unverifiziert), reale Inferenz, RAM/Temperatur auf dem S23 (Abnahme O in `docs/ABNAHMETEST_S23.md`).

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

**0.12.4-test (Lokale KI als Berater, Stand 2026-12-12):** Standard-Modelldatei jetzt die CPU/GPU-fähige Variante `Gemma3-1B-IT_multi-prefill-seq_q4_ekv4096.litertlm` (die bisherige `*_sm8550.litertlm` ist ein AOT-NPU-Modell und startet auf CPU/GPU nicht; **Dateiname/URL aus der Cloud nicht verifizierbar** – Hugging Face gesperrt; in der App änderbar, Dateiname und Endung `.litertlm`/`.task` folgen der URL). Dreistufiger Status im Berater: „Lokales LLM aktiv“ / „Regelbasierter Fallback“ / „Modell nicht verfügbar“ (mit Grund). Neue Gemma-Aktion `ensure_food_in_slot` („jeden Tag zum Frühstück Eier“ → `add_meal` je Plan-Tag über die Engine; Zeitraum-Rückfrage, Vorschau, Bestätigung, Undo). Tatsächlich ausgeführt: Vitest 607/607, tsc. **Nicht** getestet: Modellstart und Inferenz auf dem S23 (offen, Nutzertest).

**0.12.5-test:** Der Eier-Beispielsatz („… jeden Tag … zum Frühstück … Eier essen“) wird jetzt auch ohne Modell von der Regel-Erkennung verstanden (Rückfrage Zeitraum → Vorschau → Bestätigung → Undo über die Engine); Gemma bleibt für freie Formulierungen zuständig. Vitest 607/607. S23-Test offen.

**0.12.6-test (Berater vervollständigt, Stand 2026-12-12):** Ursache „Übernommen, aber nicht im Plan“: Der Chat zeigte den Erfolg nach der Engine-Rückgabe an, ohne Wirkung/Speicherung zu prüfen, und die Regel-Erkennung nahm nur das letzte Lebensmittel („Hackfleisch“) und ergänzte eine zusätzliche Mahlzeit; Mengen („2 Eier“, „200 g“) wurden ignoriert. Behoben: `set_slot_foods` (Mengen, Ersetzen je Plan-Tag), Wirkungsprüfung `verifyApplied`, Rücklesen des Speichers `saveAndVerify`, Gesprächsfähigkeit/Persona offline (`persona.ts`: Begrüßung, Dank, Abschied, „Was kannst du …?“), gleiche Persona im Gemma-Chat-Prompt. Ausgeführt: Vitest 644/644, tsc, pytest 211/211, e2e:app 88, e2e:actions 15, e2e:ai 25/25, neu `e2e/advisor.cjs` (Browser: Begrüßung, Mengen-Satz, gespeicherter Plan jedes Tages, Planansicht, Undo). Gemma-Inferenz auf dem S23: **weiterhin ungetestet**.
Unabhängiger QA-Review (Agent) fand u. a.: verworfene Zutaten ohne Menge, Negation/Fragen, Suffix-Zuordnung („Milch“→Kokosmilch), Floskel-Fehlklassifikation – alle behoben und mit Regressionstests abgesichert. **Bekannt/offen:** keine Gesamtobergrenze je Mahlzeit (nur Warnung >5 % Tagesabweichung), `saveError`-Warnung gilt global für alle Übernommen-Karten, ersetzte, bereits als gegessen markierte Mahlzeit bleibt „gegessen“ (wie bei `swap_meal`).


## 0.12.7-test – Plan-Auskunft und Zahlwörter (Nachtrag)
- Auslöser (S23-Screenshot): „Bitte trage für mein Frühstück zwei Eier und zwei hundert Gramm Rinderhackfleisch ein. Das soll für jeden Tag gelten“ wurde nicht erkannt; „Was esse ich morgen zum Frühstück?“ blieb unbeantwortet.
- Änderungen: Regel-NLU erkennt „trage … ein/auf“ mit Wiederholung im Folgesatz und Zahlwörter („zwei hundert“, „zweihundert“); Offline-Plan-Auskunft (Mahlzeiten eines Tages mit kcal, geplantes Eiweiß der Woche, fehlende Zutaten laut Kühlschrank) – nur lesend.
- Nachweis (tatsächlich ausgeführt): tsc ohne Fehler; Vitest 648/648; E2E advisor 10, app 88, actions 15, ai 25 PASS; Gradle-JVM-Tests grün; APK 0.12.7-test gebaut.
- Offen: Abnahme auf dem echten S23 (echte Gemma-Inferenz, Mengen-Satz) durch den Nutzer.

## 0.12.8-test – Status-Fix und QA-Befunde (Nachtrag)
- Ursache „Modell nicht verfügbar“ trotz geladenem Modell: ein früherer Laufzeitfehler (alte NPU-Datei, NOT_FOUND) blieb gespeichert und wurde nach erfolgreichem Laden nicht gelöscht → wird jetzt beim Laden gelöscht.
- Unabhängiger QA-Agent (0.12.7): Browser-Lauf mit dem Screenshot-Satz bestanden (Plan 7/7 Tage, Planansicht, Undo, Plan-Auskunft ohne Zustandsänderung). Befunde behoben: Verneinung/Frage im Folgesatz, Kommaform („… ein, jeden Tag“), „Was esse ich heute?“, Bedingungsfragen. Offen/niedrig: Mengenangabe nach dem Namen („Hackfleisch zwei hundert Gramm“), „halbe Banane“, Altfehler: „Tausche … morgen“ in localAnswer nutzt ersten Plantag.
- Nachweis: tsc ohne Fehler, Vitest 652/652, E2E advisor 10, app 88, actions 15 PASS (ai.cjs unverändert seit 0.12.7: 25). S23-Abnahme offen.

## 0.12.9-test – Restlücken aus QA-Runde 2 (Nachtrag)
- Behoben: Menge nach dem Namen („Hackfleisch 200 g“), „halbe Banane“ (0,5), Verneinung → Rückfrage statt Cloud-Hinweis, „Tausche … morgen“ nutzt den genannten Tag, Plan-Auskunft sagt „Morgen“/„Am 14.12.“ statt ISO.
- Nachweis: tsc ohne Fehler, Vitest 656/656; E2E advisor/app/actions/ai und pytest, Gradle-JVM advisor 10, app 88, actions 15, ai 25 PASS; pytest 211; JVM grün. Offen: S23-Abnahme (Gemma-Inferenz, Status „Lokales LLM aktiv“ auf dem Gerät).


## 0.13.0-test – Dark-Look nach MCI-Vorbild
- Neues Corporate-Design (siehe `docs/DESIGNSYSTEM.md`): Dunkelmodus, Montserrat, weiße Pill-Buttons, Grün-Akzent, Makrofarben Orange/Violett/Türkis. Nur Darstellung; keine Logikänderung.
- Nachweis: tsc, Vitest 656/656, E2E app/advisor/actions (siehe Bericht), Screenshots Übersicht/Plan/Berater/Mehr. S23-Sichtprüfung offen.

## 0.13.1-test – QA-Befunde Dark-Look
- Unabhängige Browser-QA (412/360 px, Kontrastskript, alle Seiten): kein horizontales Scrollen, keine Seitenfehler, Berater-Regression bestanden (7/7 Plan-Tage, Undo). Befunde behoben: Kontrast „Alle Daten löschen“ (2,79:1 → dunkler Text), Legende Fortschritt („Grau“ statt „Beige“). Offen/niedrig: Kontrast deaktivierter Buttons (WCAG-Ausnahme), Hover/Focus nicht geprüft. S23-Sichtprüfung offen.

## 0.13.2-test – Gerätebeleg und Begrüßungstext
- Auf dem S23 (Nutzer-Screenshots 13:12/13:13, Version mit Dark-Look): Statuszeile „Lokales LLM aktiv“; „Hallo“ → Persona-Begrüßung offline; „Was esse ich morgen“ → korrekte Plan-Auskunft (5 Mahlzeiten mit kcal). Nicht belegt: Mengen-Satz mit Bestätigung/Undo auf dem Gerät, Gemma-Freitextantwort.
- Korrektur: Begrüßung nennt Mehrfach-Snacks mit Anzahl („2× Snack“), Persona „digitaler Ernährungsberater von James Nutrition“. Vitest 657/657.

## 0.13.3-test – Gemma-Fehlertext sichtbar
- Gerätebefund (Nutzer-Screenshot 13:13): freie Frage → Gemma wurde versucht, schlug fehl, Status fiel auf „Modell nicht verfügbar“; der Fehlertext ging verloren (catch ohne Meldung). Jetzt zeigt der Berater im Chat die konkrete Fehlermeldung des Modells und antwortet danach regelbasiert weiter. Ursache des Gemma-Fehlers auf dem S23: noch unbekannt – Fehlertext vom Gerät nötig.

## 0.13.4-test – Gemma-Kontext, Dauersperre, einmalig/dauerhaft
- **Gerätebefund (S23, 13:13–13:15):** freie Frage → „Die lokale KI lässt sich nicht wiederherstellen“. Wahrscheinliche Ursache (Code + Längenschätzung, auf dem Gerät noch nicht bestätigt): Modell wurde mit 1024 Token Gesamtkontext geladen, der Aktions-Prompt braucht grob 1000–1300 plus Antwort. Danach sperrte der Wiederherstellungszähler bis zum App-Neustart.
- **Korrekturen:** Laden mit 2048 Token (vom Plugin auf den Kontext der Datei begrenzt); nach Fehler frisches Laden; „busy“ nach Stopp wird abgewartet; Abbruch gilt nicht als Modellfehler; konkreter Fehlertext im Chat; kein Cloud-Verweis im Fallback-Text.
- **Unabhängige QA (Agent) auf Zwischenstand:** Befund „heute … ein“ bot 7/14 Tage an → behoben (nur der genannte Tag), gleicher Schutz für Gemma-Vorschläge (Einzeltag, Verneinung); Fragen lösen keine Änderung aus. Die Korrekturen selbst sind durch Tests, nicht durch einen zweiten QA-Lauf geprüft.
- **UI:** Hinweis unter der Chat-Eingabe auf Nutzerwunsch entfernt (Hinweis unter „Mehr“ bleibt).
- **Ausgeführt:** tsc ohne Fehler, Vitest 679/679, pytest 211/211, JVM-Tests grün, E2E app 88, actions 15, advisor 10, ai 25, APK 0.13.4-test (versionCode 30).
- **Offen:** Gemma-Antwort sowie Bestätigen/Undo auf dem S23.

## 0.13.5-test – Gemma läuft auf dem S23; Rückfragen und Antwortqualität
- **Gerätebeleg (S23, Nutzer-Screenshot 15:15):** Status „Lokales LLM aktiv“, Antwort mit Kennzeichnung „Gemma 3 1B (lokal auf dem Gerät)“ (Inferenz läuft); Frühstück im gespeicherten Plan ist „2× Hühnerei 110 g“ (bestätigte Planänderung angekommen). Nicht belegt: Undo auf dem Gerät, inhaltlich gute freie Gemma-Antwort.
- **Befunde behoben:** Zahlen-Schutz ersetzte die ganze Gemma-Antwort durch einen Standardtext → entfernt jetzt nur Mengen bzw. Sätze mit Zahlen; „Was gibt es noch“/„Und morgen?“ werden aus dem Verlauf aufgelöst (`planInfo`); reine Plan-Fragen ohne Umweg über Gemma; doppeltes „Frühstück: Frühstück:“.
- **Neu:** Gemma kennt heutige Mahlzeiten, Ernährungsweise, Ziel, Vorlieben und Ausschlüsse (nur auf dem Gerät, ohne Zahlen); Warnhinweis, wenn eine Antwort laut Profil Ausgeschlossenes nennt (Näherung, keine Garantie).
- **Ausgeführt:** tsc ohne Fehler, Vitest 687/687, E2E app 88, actions 15, advisor 11, ai 25, APK (versionCode 31). pytest/JVM nicht wiederholt (dort keine Änderung). Kein erneuter unabhängiger QA-Lauf.

## 0.13.6-test – Befunde der unabhängigen QA zu 0.13.5 behoben
- **Hoch (behoben):** Plan-Fragen mit Datum zeigten heute; `planInfo` fing Befehle und freie Fragen ab (jetzt nur Sätze aus reinem Plan-Vokabular); zwei Mahlzeiten in einem Satz → Rückfrage; `guardChatText` verwirft die ganze Antwort, wenn ein entfernter Satz eine Grenze/Warnung enthält; `forbiddenMentions` deutlich erweitert (Allergene, eigene Ausschlüsse, Ernährungsweise).
- **Mittel (behoben):** mehrere Tage → Rückfrage statt Kürzung; Meinungsfragen ändern nichts; Zeitraum einer Serie wählt immer der Nutzer, nicht Gemma; Stopp während „busy“ startet nichts mehr; Ausschlüsse stehen in den Modell-Fakten vorn.
- **Bekannt offen:** Mengen in ml („250 ml Milch“) werden nicht erkannt; Allergie-Hinweis bleibt eine Näherung.
- **Ausgeführt:** tsc ohne Fehler, Vitest 738/738 (51 neue Tests in `src/ai/qa0135.test.ts`), E2E app 88, actions 15, advisor 11, ai 25, APK (versionCode 32). Die Korrekturen sind durch Tests geprüft, nicht durch einen weiteren QA-Lauf.

## 0.13.7-test – Tempo und Speicher der lokalen KI
- **Gerätebefund (S23, 15:50):** Gemma antwortet frei, aber ca. 10 s; Start erst nach Schließen anderer Apps (1244 MB frei, 1257 MB verlangt); auf „Wie sieht mein Mittagessen heute aus“ wurde der Snack fälschlich dem Mittagessen zugeordnet.
- **Geändert:** Wissensfragen lösen nur noch einen Modelllauf aus (vorher zusätzlich der lange Aktions-Prompt); Antworten kürzer (130 statt 220 Token); solche Plan-Fragen beantwortet die App ohne Modell; Speicherreserve 300 statt 700 MB plus Android-Warnzustand; GPU-Betrieb als Test-Schalter (Einstellungen › Lokale KI, Standard aus) mit Rückfall auf CPU nach Absturz; Antwortzeit steht unter jeder Gemma-Antwort.
- **Nicht belegt:** tatsächlicher Tempogewinn, GPU-Betrieb und Verhalten bei knappem Speicher auf dem S23.
- **Ausgeführt:** tsc ohne Fehler, Vitest 742/742, JVM-Tests grün, E2E app 88, actions 15, advisor 11, ai 25, APK (versionCode 33). Kein weiterer unabhängiger QA-Lauf.

## 0.13.8-test – Korrekturen aus der unabhängigen Prüfung
- **Unabhängige QA:** drei Durchgänge (0.13.7, dann zweimal der Zwischenstand von 0.13.8). Die Korrekturen nach dem dritten Durchgang sind nur durch eigene Tests geprüft (`src/ai/qa0137.test.ts`).
- **Behoben:** gekürzte Listenantworten; Serie über den ganzen Plan bei mehreren Wünschen; fehlende Allergiehinweise (u. a. Haferflocken, Sojasauce, Hühnerei); falscher Tag bei mehreren Tagen in einer Plan-Frage; Einzeltage als „mehrere Tage“ gedeutet; Mahlzeit im Nebensatz geändert; Mengen-Grenzwerte in Modellantworten; Nachprüfung vergleicht jetzt die Menge; GPU-Schalter und Absturzschutz.
- **Offen:** „ml“-Mengen, „1.5 Bananen“ und „heute und in 2 Tagen“ werden nicht richtig verstanden; „ohne Nüsse und Mandeln“ löst einen überflüssigen Hinweis aus; wird die App während einer GPU-Antwort beendet, gilt das als Absturz. Allergiehinweise bleiben eine Näherung.
- **Entscheidung des Nutzers:** Lokale KI zuerst; Cloud-KI nur, wenn es lokal keinen ausreichend schnellen Weg gibt. Dann darf der Schlüssel zu Versuchszwecken in der App eingegeben werden.
- **Nicht belegt (S23):** Antwortzeit, GPU-Betrieb, Speicherverhalten, Undo.
- **Ausgeführt:** tsc ohne Fehler, Vitest 799/799, JVM-Tests grün, E2E app 88, actions 15, advisor 11, ai 25, APK (versionCode 34).

## 0.13.9-test (versionCode 35)
- **Speichern:** Der Store speichert und liest zurück, bevor die Oberfläche die Änderung zeigt. Bei vollem oder blockiertem Speicher erscheint in Chat, Formularen und auf jeder Seite eine Warnung, nie „Übernommen“ oder „✓ Erledigt“.
- **Chat:** Eigene Nachrichten bleiben bei Direktbefehlen und Rückgängig erhalten; Begrüßung/Hilfe vor der Absichtserkennung; eine offene Kalorien-Rückfrage blockiert keine anderen Befehle.
- **Regel-NLU:** richtige Mahlzeit bei „gegessen und …“, „nicht … sondern …“, „nicht nur … sondern auch …“; Kurzform „Zum Frühstück täglich 2 Eier“; „Plane N Tage (ab Datum)“ über `create_plan` (Klasse B). Zusatzwünsche in diesem Satz („ohne Nüsse“, „vegan“) lösen die Regel bewusst nicht aus; ein neuer oder neu berechneter Plan wird nur angeboten, wenn die ganze Nachricht nichts anderes enthält (auch bei Gemma-Vorschlägen). Sonst werden erkannte Einstellungen ausgeführt und der Plan bleibt mit Hinweis offen. Vergangene und ungültige Startdaten werden abgelehnt; Daten ohne Jahr meinen das nächstliegende Jahr.
- **Lokaler Berater ohne Gemma:** Fortschritt, „Was fehlt im Plan?“ und Rezepte aus dem Kühlschrank (Ausschlüsse/Allergien geprüft). Ein Test prüft alle Beispielsätze des Beraters und der Vorschlagsknöpfe.
- **Offen:** physische S23-Abnahme (Antwortzeit, GPU, Speicherverhalten).

## 0.13.22-test (2026-12-29): Ausnahme „Vertrage ich“ je Lebensmittel

- Trotz Unverträglichkeit lässt sich ein einzelnes Lebensmittel erlauben („Meine Lebensmittel“ › „Vertrage ich“, Liste zum Entfernen in den Einstellungen). Gespeichert als `prefs.tolerated` (Lebensmittel + Inhaltsstoff, optional, keine Migration nötig).
- Grenzen: nie bei Allergie, gilt nur für das eine Lebensmittel und den einen Inhaltsstoff, verfällt beim Ändern auf Allergie. Nur der Nutzer selbst (`set_tolerated` ist für KI gesperrt); der Chat zeigt den Weg.
- **Nachweise:** Vitest 943/943, pytest 212/212, JVM-Tests bestanden, E2E app 89, actions 15, advisor 30, ai 26, direct 18, photos 17, meals 7, fasting 12, foods 13. Auf dem echten S23 nicht geprüft.

## 0.13.21-test (2026-12-29): Berater kennt den Lebensmittelkatalog

- Anlass: S23-Screenshot, die Cloud-KI antwortete auf „Sind Dinkelspaghetti im Katalog“ mit „kann ich nicht einsehen“. Ursache: Die Frage ging ohne Lebensmittelliste an das Sprachmodell; die Liste enthält ohnehin nur erlaubte Lebensmittel.
- Katalogfragen beantwortet jetzt die App selbst (`src/ai/catalogInfo.ts`), in jeder Betriebsart und ohne Anfrage an den Anbieter: vorhanden/nicht vorhanden, Nährwerte, Sperrgrund (z. B. Unverträglichkeit), Hinweis zum Anlegen.
- Bei anderen Fragen mit „Katalog“/„Lebensmittel“ geht die Liste erlaubter Lebensmittel als Kontext mit.
- **Nachweise:** Vitest 935/935, pytest 212/212, JVM-Tests bestanden, E2E app 89, actions 15, advisor 30, ai 26, direct 18, photos 17, meals 7, fasting 12, foods 10. Auf dem echten S23 nicht geprüft.

## 0.13.20-test (2026-12-29): Dinkelspaghetti, eigene Lebensmittel

- Katalog: Dinkelspaghetti (BLS E632000), Dinkel-Vollkornspaghetti (E632200), Spaghetti (E401000); `mapped.json` byte-identisch mit einem frischen Import aus dem Originalarchiv. Datenstand 7 ergänzt nur diese drei, angepasste oder gelöschte Standard-Lebensmittel bleiben unverändert.
- Eigene Lebensmittel direkt bei der Suche anlegen: „Meine Lebensmittel“, Kühlschrank, Rezept-Editor (Name übernommen, Datenbank-Vorschläge). Formular gekürzt, Seltenes unter „Weitere Angaben“.
- Behoben: Bei neuen Lebensmitteln folgten Gruppe und tierische Herkunft nicht der Kategorie (Fleisch konnte als pflanzlich gelten); leere Nährwerte galten als 0; „Zurück“ schloss bei gestapelten Blättern beide.
- Lebensmittel erscheinen erst über ein Rezept im automatischen Plan.
- **Nachweise:** Vitest 917/917, pytest 212/212, BLS-Import 10/10, JVM-Tests bestanden, E2E app 89, actions 15, advisor 30, ai 26, direct 17, photos 17, meals 7, fasting 12, foods 10. Auf dem echten S23 nicht geprüft.

## 0.13.19-test (2026-12-29): Intervallfasten

- Profil: 12:12, 14:10, 16:8, 18:6, 20:4 oder eigenes Essensfenster (4 bis 14 Std.) mit frei wählbarem Beginn; Profilfeld `fasting` (optional, keine Migration nötig). Hauptmahlzeiten außerhalb des Fensters werden abgewählt, eine eigene Auswahl bleibt erhalten. Hinweistext, erst ab 18 Jahren.
- Übersicht: Karte mit laufendem Stand und nächstem Wechsel; Uhrzeiten je Mahlzeit in Übersicht und Plan (Vorschläge, gleichmäßig im Fenster).
- Berater (Regeln, ohne KI): einstellen, ändern, beenden (mit Bestätigung) und Auskunft „Wie lange muss ich noch fasten?“. Cloud-Kontext beidseitig um `profile.fasting` ergänzt.
- Planer: automatische Snacks bei hohem Kalorienziel jetzt bis insgesamt 5 Mahlzeiten, auch wenn Hauptmahlzeiten fehlen; Snacks nie vor der ersten geplanten Hauptmahlzeit.
- Nicht enthalten: Benachrichtigungen, Protokoll einzelner Fastentage.
- **Nachweise:** Vitest 910/910, pytest 212/212, JVM-Tests bestanden, E2E app 89, actions 15, advisor 30, ai 26, direct 17, photos 17, meals 7, fasting 12. Auf dem echten S23 nicht geprüft.

## 0.13.18-test (2026-12-29): Mahlzeiten pro Tag frei zusammenstellen

- Statt „3/4/5“: Frühstück, Mittag- und Abendessen einzeln an-/abwählbar (mindestens eine), dazu 0–5 Snacks (1–8 Mahlzeiten). Profilfeld `skipMeals`; `mealCount` bleibt die Gesamtzahl, alte Profile brauchen keine Migration.
- Planer: Aufteilung für 3/4/5 Mahlzeiten unverändert; ab drei Snacks eine gemeinsame Kandidatenliste (begrenzte Rechenzeit). Fehlen passende Snack-Rezepte, wird mit weniger Snacks geplant und das gemeldet. Automatische Ergänzung bei hohem Kalorienziel weiterhin bis 2 Snacks, nie mit einer abgewählten Hauptmahlzeit.
- **Nachweise:** Vitest 900/900, pytest 212/212, JVM-Tests bestanden, E2E app 89, actions 15, advisor 30, ai 26, direct 17, photos 17, meals 7. Auf dem echten S23 nicht geprüft.

## 0.13.17-test (2026-12-29): eigene Rezeptfotos

- Foto per Kamera oder Galerie für neue und bestehende Rezepte (auch Standardrezepte), austauschbar, entfernbar („Originalbild“) und rückgängig machbar. Aktion `set_recipe_photo` (Klasse A, nur Nutzer).
- Bilddaten in IndexedDB (`src/recipePhotos.ts`), im Zustand nur die Foto-ID. Verkleinert auf max. 1280 px, JPEG, ohne Metadaten. Kein Geräteabgleich, keine Übergabe an KI. In der JSON-Sicherung enthalten.
- Android: `<queries>` für die Kamera-App, keine Kamera-Berechtigung; alte Vollbild-Aufnahmen im App-Ordner werden beim Start gelöscht.
- **Nachweise:** Vitest 893/893, pytest 212/212, JVM-Tests bestanden, E2E app 89, actions 15, advisor 30, ai 26, direct 17, photos 17.
- **Nicht geprüft:** Kamera und Galerie auf dem echten S23. **Verdacht (Code-Lektüre):** Der Datei-Export (JSON) dürfte in der Android-App wirkungslos sein, weil die WebView keinen Download-Empfänger hat; im Browser funktioniert er.

## 0.13.16-test (2026-12-29): lokale KI repariert, Claude direkt per API-Schlüssel

S23-Befund: „Failed to apply template: Conversation roles must alternate“ und nutzlose Rückfrage „Was soll ich ändern?“.
- **Ursache Gemma-Fehler:** Der Verlauf wurde auf 6 Einträge gekürzt und begann ab der vierten Nachricht mit einer Antwort. Jetzt `alternateRoles` (TS) und `PromptHistory` (Kotlin): strikt abwechselnd, Start und Ende beim Nutzer. Ein Vorlagenfehler entlädt das Modell nicht mehr.
- **Mahlzeit als Aussage** (`mealStatement` in `nlu.ts`): „Als Snack nehme ich …“, „Mein heutiger Snack ist …“ ohne KI, mit Vorschau. Fehlende Mengen werden gezielt erfragt. Übliche Namen und Hörfehler („Maiscorn Flex“, „Wildheiden“, „Mandelmilch“) werden zugeordnet und angezeigt. Neu: Cornflakes (BLS C515400).
- **Claude direkt** (`src/ai/direct/*`): eigener API-Schlüssel in der App (Versuchsbetrieb), Reihenfolge „Nur als Ersatz“ (Voreinstellung) oder „Immer“. Vorschläge laufen unverändert durch die Action Engine. `set_slot_foods` ist für die Cloud freigegeben (Frontend und Backend).
- **Nachweise:** Vitest 887/887, pytest 212/212, JVM-Tests bestanden, E2E app 89, actions 15, advisor 30, ai 26, direct 17 (Anbieter simuliert).
- **Nicht geprüft:** Gemma auf dem echten S23, echte Antworten von Claude (kein Schlüssel in der Entwicklungsumgebung; geprüft ist nur, dass die API die Anfrageform bis zur Schlüsselprüfung annimmt und CORS den Aufruf aus der App erlaubt).

## 0.13.15-test (automatisiert getestet, nicht auf dem S23 geprüft)
- **Statusleiste:** Beim Scrollen läuft der Seiteninhalt nicht mehr hinter Uhrzeit und Akku durch (feste Leiste in Hintergrundfarbe, `src/index.css`).

## 0.13.14-test (automatisiert getestet, nicht auf dem S23 geprüft)
- **Einheitlicher Bildlook:** gemeinsames Color Grading aller 115 Rezeptbilder (`scripts/images/grade.py`); mittlere Helligkeit der mittleren 80 % der Bilder jetzt 51–59 statt 40–66 (Lab L).
- Bilder unpassender Rezepte werden in der Liste nicht mehr abgedunkelt; der Grund steht weiter auf der Karte.

## 0.13.13-test (automatisiert getestet, nicht auf dem S23 geprüft)
- **Jedes der 115 Rezepte hat ein Bild:** 15 Fotos von Wikimedia Commons (wie bisher), 84 neue Flickr-Fotos (CC BY 2.0, Nachweise aus „Open Images“) und 16 selbst in Blender gebaute 3D-Bilder, in der App als solche gekennzeichnet. Details: `docs/BILDKONZEPT_LIZENZEN.md`, Register: `docs/ASSET_LICENSES.md`.
- **Offen:** Lizenzen der Flickr-Fotos vor einer Veröffentlichung einzeln auf Flickr bestätigen; viele Fotos zeigen ein ähnliches, nicht genau dasselbe Gericht (in der App so benannt).

## 0.13.12-test (automatisiert getestet, nicht auf dem S23 geprüft)
- App-Icon und Startbildschirm an die dunkle Gestaltung angepasst (Details: `docs/DESIGNSYSTEM.md`). Keine Änderung an der App-Logik.

## 0.13.11-test (automatisiert getestet, nicht auf dem S23 geprüft)
- **Favoriten und Wieder-Erlauben:** „Entferne Lachs aus meinen Favoriten“, „Erlaube Lachs wieder“, „Keine Eier mehr ausschließen“ wirken auf das Lebensmittel (Wieder-Erlauben mit Bestätigung); Rezepte weiter mit dem Wort „Rezept“ oder ihrem genauen Namen. Eine Begründung mit „nicht“ löst keine Rückfrage mehr aus.
- **Gespräch ohne Modell:** Alltagssätze werden aus Bausteinen erkannt („Hallo, wie geht es dir?“, „Danke für deine Hilfe“, „Bist du eine KI?“, „Ich bin heute müde“). Enthält der Satz irgendetwas anderes, geht er wie bisher an Regeln oder Modell.
- **Zustimmung im Text:** „Ja danke“ beantwortet zuerst die offene Rückfrage; bei offener Vorschau sagt der Berater, dass noch nichts geändert ist und „Bestätigen“ nötig bleibt (auch beim zweiten „Ja“). Auf eine Rückfrage von Gemma geht „Ja“/„Nein“ direkt mit Verlauf ans Modell (im Browser mit simuliertem Plugin geprüft).
- **Abnahmetests** `src/ai/advisorAcceptance.test.ts` und `e2e/advisor.cjs`: Gespräch ohne Netz und ohne Modell, gleiche Persona für Gemma (simuliertes Plugin) und Fallback, kcal/Makros nach Planänderung und Undo gegen eine eigene Rechnung – in Vorschau, gespeichertem Stand und Planansicht.

## 0.13.10-test (versionCode 36)
- **Neuberechnung:** `regenerate_plan` hat ein optionales Feld `days` (1–31). „Berechne die nächsten 7 Tage neu“, „für 2 Wochen“, „ab Freitag“ und „nächste Woche“ treffen genau diesen Zeitraum; „Berechne den Plan neu“ fragt nach dem Zeitraum; reicht der Plan nicht so weit, warnt die Vorschau.
- **Mengen:** ml, cl und Liter werden für Flüssigkeiten in Gramm umgerechnet (Näherungswerte in `gramsPerMl`, Umrechnung wird angezeigt); feste Lebensmittel in ml führen zur Rückfrage. „1.5 Bananen“, „anderthalb“, „½“, „1.500 g“ und Mehrzahlformen („Bananen“, „Äpfel“) werden erkannt.
- **Lebensmittelnamen:** gemeinsame Auflösung `foodFor` für Mahlzeiten und Vorlieben. „Tomaten“ → Tomate (nicht Tomatenmark), „Walnuss“ → Walnüsse (nicht Öl); Oberbegriffe („Öl“, „Nüsse“, „Gemüse“) führen zur Rückfrage.
- **Ausschlüsse:** Aufzählungen („Eier und Lachs“) werden vollständig aufgelöst; ist etwas unklar, wird nichts ausgeführt. Oberbegriffe und verwandte Produkte („Rind“, „Tomaten“) führen zur Auswahl „Alle …“/„Nur …“; Fragen und Wünsche für einen Tag oder eine Mahlzeit ändern nie ungefragt etwas dauerhaft.
- **Datum:** „20.11“ ohne Schlusspunkt bleibt ein Datum; die Jahreszahl in „am 20.11.2026 2500 kcal“ ist kein Kalorienwert.
- **Offen:** physische S23-Abnahme (Antwortzeit, GPU, Speicherverhalten). Kuhmilch ist nicht in der Standardliste und muss aus der BLS-Datenbank übernommen werden.
