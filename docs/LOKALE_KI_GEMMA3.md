# Lokale KI: Gemma 3 1B Instruct über LiteRT-LM (Android)

Stand: 2026-12-08 · Version 0.11.0-test (Code 14) · Qualitätsstufe: **implementiert, statisch geprüft, automatisiert getestet (Mock-Plugin), Android-Build erfolgreich – NICHT auf einem realen Gerät geprüft** (kein Modell-Download und keine Inferenz in der Cloud-Umgebung möglich, siehe „Einschränkungen“).

Auftrag (Nutzer, 2026-12-08): Gemma 3 1B Instruct (4-Bit) als lokales Modell für das Galaxy S23 Ultra (8 GB RAM) mit Google LiteRT-LM. Löst für die **native** App die Zurückstellung aus `ENTSCHEIDUNG_LOKALE_KI.md` ab; die **WebGPU/WebLLM-Variante bleibt eingestellt** (`src/ai/local/*`, `src/bench/*`, `llm-bench.html` unverändert).

## 1. Modellartefakt, Runtime, Lizenz
| | |
|---|---|
| Modell | Google **Gemma 3 1B Instruct** (`google/gemma-3-1b-it`) |
| Artefakt | `litert-community/Gemma3-1B-IT` (Hugging Face), 4-Bit-Quantisierung, LiteRT-LM-Format (`.litertlm`). Dateiname in der App (vom Nutzer vorgegeben, SM8550/Snapdragon 8 Gen 2, 4 Bit, ekv1280): `Gemma3-1B-IT_q4_ekv1280_sm8550.litertlm`; Größe ca. 0,5–0,6 GB (Näherung). **Existenz, Größe und Prüfsumme sind NICHT aus der Cloud verifiziert** (Hugging Face dort gesperrt); die Download-Adresse ist in der App änderbar. Die App prüft lokal Vollständigkeit (Teildatei, Mindestgröße 200 MB, optional SHA-256). Das Repository führt außerdem `.task`-Dateien (MediaPipe-Format) – für LiteRT-LM wird die `.litertlm`-Datei benötigt. |
| Runtime | **LiteRT-LM** `com.google.ai.edge.litertlm:litertlm-android:0.20.1` (Apache-2.0, gepinnt; Google-Maven). Native Bibliotheken nur `arm64-v8a`. CPU-Backend (Standard); GPU-Backend im Plugin vorbereitet, nicht aktiviert. |
| Modell-Lizenz | **Gemma Terms of Use** (https://ai.google.dev/gemma/terms) inkl. Prohibited-Use-Policy. Das Hugging-Face-Repository ist „gated“: Lizenz mit Konto akzeptieren. Weitergabe: Das Modell wird **nicht** in die APK eingebettet und nicht vom Projekt verteilt; jeder Nutzer lädt es selbst unter eigener Lizenzannahme. Bei einer Weitergabe der Datei wären die Weitergabebedingungen (Terms-Hinweis, Nutzungsbeschränkungen weiterreichen) einzuhalten – rechtliche Bewertung durch den Nutzer. |
| Runtime-Lizenz | Apache-2.0 (LiteRT-LM, im AAR mitgeliefert: `LICENSE`, `THIRD_PARTY_NOTICE.txt`) |
| Öffentliche Benchmarks | Keine eigene Benchmark-Kampagne (Vorgabe). Herstellerangaben/Modellkarten sind Grundlage; konkrete Messwerte auf dem S23 stehen aus. |

## 2. Architektur (keine Parallelstruktur)
```
Berater-Chat (ChatPanel/AiProvider)  ── bestehend
   └─ IntentRouter [ RulesIntentProvider (Tier 0) → LocalModelIntentProvider (neu, kind 'local-model') ]
        └─ interpretLocal() → NativeLlmEngine → LlmEngineHost (bestehend, src/ai/local/host.ts)
             └─ Capacitor-Plugin LocalLlm (Kotlin, neu) → LiteRT-LM Engine/Conversation → Modelldatei (filesDir/models)
   Ergebnis: NluResult (commands, confirm: true) → Vorschau/Bestätigung → Action Engine (evaluate/commit, Klassen A/B/C, Undo)
```
- **Wiederverwendet:** `IntentProvider/IntentRouter`, `LlmEngineHost` (Lebenszyklus, Zeitlimit, Abbruch, Wiederherstellung), Schema/Parser/Auflösung (`llmAction.ts`: strenges JSON, Zod, Auflösung deterministisch in Engine-Befehle), `toOutcome` (Engine-Prüfung), Action Engine, Chat-Panel. Kein zweites Chat-System, keine zweite Action Engine.
- **Neu:** `android/.../LocalLlmPlugin.kt`; `src/ai/localModel/` (`bridge`, `config`, `nativeEngine`, `provider`, `LocalModelCard`); Einstellungskarte „Lokale KI (Gemma 3 1B)“ unter *Mehr → Einstellungen*.
- **Erweiterung außerhalb der gesperrten Pfade:** zusätzliche Prompt-Beispiele und das optionale Feld `amount` (Menge) bei `update_shopping_list` (die Engine kennt `amount` bereits); `LocalAnswer.fallback` in `src/ai/local.ts`.

## 3. Verhalten
- **Aufgaben:** (a) Absichtserkennung für freie deutsche Formulierungen (Kalorien-/Makroziele, Ernährungsweisen, Lebensmittelpräferenzen, Mahlzeit tauschen, Einkaufsliste mit Menge) → strukturierte Daten; (b) freies Gespräch (Ernährungsfragen, Rezept-/Mahlzeitenideen **in Worten ohne Mengen**), nur im lokalen Modus (ohne Cloud-KI) und nur, wenn der regelbasierte Berater nichts Passendes hat.
- **Reihenfolge:** Regeln zuerst (deterministisch, Klasse C wird dort abgelehnt) → lokales Modell (nur wenn aktiviert **und** heruntergeladen) → Cloud (nur mit eigener Freigabe, wie bisher) → regelbasierter Berater.
- **Bestätigung:** Jede vom Modell erkannte Aktion wird mit `confirm: true` weitergegeben: Vorschau und ausdrückliche Bestätigung, auch bei Klasse A. Danach prüft die Action Engine erneut; Modell-„undo“ wird ignoriert (Rückgängig nur über Regeln/Button).
- **Keine Nährwerte vom Modell:** Das Intent-Schema enthält keine Nährwerte; `chatLocal` verwirft Antworten mit Zahlen + Einheit (kcal, g, mg, %, …) und verweist auf die Ernährungs-Engine (`guardChatText`, getestet). Medizinische Fragen: Prompt verweist auf Fachpersonen, Allergien sind Klasse C (keine Aktion).
- **Datenschutz:** Inferenz vollständig auf dem Gerät; das Plugin hat **keinen** Netzzugriff außer dem vom Nutzer ausgelösten Modell-Download (nur HTTPS, Weiterleitungen nur auf HTTPS). Ein optionales Zugangstoken (Hugging-Face-Lesetoken) wird nur im Speicher für diesen Download gehalten, nur an den ursprünglichen Host gesendet, nie gespeichert oder geloggt. Keine API-Schlüssel im Client/Modell.
- **Lebenszyklus/Speicher:** Download mit Fortschritt, Fortsetzung (Range), Speicherprüfung (Modell + 150 MB Reserve), optionaler SHA-256-Vergleich, Teildatei bleibt für Fortsetzung. Laden bei Bedarf mit RAM-Prüfung (Modellgröße + ca. 700 MB); Entladen nach Inaktivität (Standard 5 Min., einstellbar 1–30 Min.), manuell, bei Fehlern und beim Beenden. Inferenz mit Zeitlimit (Watchdog → `cancelProcess`), Abbruch durch Nutzer; Fehler (kein RAM, Inferenzfehler, Zeitüberschreitung) beenden kontrolliert, entladen das Modell und fallen auf den regelbasierten Berater zurück. Die Modelldatei liegt in `filesDir/models` (kein Cloud-Backup: `allowBackup=false`).
- **Anzeige:** Status, Downloadfortschritt, Modellgröße, freier Speicher/RAM, Ladezeit, Fehler; Aktionen: herunterladen/fortsetzen/abbrechen, laden, entladen, löschen, Quelle/Token/Inaktivitätszeit (Erweitert).

## 4. Tests (tatsächlich ausgeführt, Cloud-Umgebung)
- `src/ai/localModel/localModel.test.ts`: 29 Tests mit Mock-Plugin (Modelldatei fehlend/Teildatei/zu klein/Ladefehler, Verfügbarkeit, Deaktiviert/ohne Modell, Absicht → Engine-Befehle mit `confirm`, Menge in `amount`, ungültiges JSON/Prosa/Schema-Verstoß, Engine-Ablehnung, Inferenzfehler im Router, Nachladen nach Inaktivität, Regeln-zuerst, Nährwertzahlen-Guard, Konfiguration). Gesamt: Vitest 471/471, pytest 211/211, `tsc` sauber, `npm run qa:gate` bestanden.
- Android: `npm run android:release` erfolgreich (Kotlin kompiliert, R8/Lint-Vital ok), APK `James-Nutrition-0.11.0-test.apk` signiert (apksigner), enthält `libliterlm_jni.so`/`libLiteRt.so` (arm64-v8a), **keine** Modelldatei.
- **Nicht getestet:** reale Inferenz, Download vom echten Server, RAM/Temperatur/Akku, Latenz, Qualität der deutschen Ausgabe, Absturzverhalten – nur auf dem S23 möglich (Abschnitt O in `ABNAHMETEST_S23.md`).

### Unabhängiger Review (Agent, nur Code-Lektüre) und Nachbesserung
Befunde, behoben und getestet bzw. kompiliert: „Entladen“ machte die lokale KI bis zum Neustart unbrauchbar (Host `disposed`); Stopp löste den Fallback aus; doppelte Nutzernachricht/nicht alternierende Rollen im Modellverlauf; Race in `load`, Ressourcenleck bei fehlgeschlagenem `initialize`, `close()` auf dem Main-Thread, `unload`/`delete`/`download` während der Inferenz; Nutzerabbruch/Eingabefehler entluden das Modell; Download ohne `Accept-Encoding: identity`/`Content-Range`-Prüfung; Lücken im Zahlen-Guard; vom Modell erfundene Zahlenwerte (jetzt nur akzeptiert, wenn sie im Nutzertext stehen); parallele Sendungen (Sperre per Ref).
**Bewusst offen:** Download ohne feste SHA-256/Größe (Wert nicht verifizierbar, solange das Repository nicht erreichbar ist; Plugin unterstützt `sha256`/`expectedBytes`); Modell prüft jeden freien Satz zuerst (Latenz im Cloud-Modus ungemessen); Kotlin ohne Unit-Tests; Google-Maven-Spiegel für Maven Central im Build (nur Cloud-Drosselung, gleiche Artefakte).

## 5. Einschränkungen und offene Punkte (ehrlich)
1. **Modell-Download ungeprüft:** Dateiname/Größe unverifiziert; HF-Repository ist lizenzpflichtig (Konto, Lizenzannahme, ggf. Lesetoken). Alternative: `.litertlm`-Datei auf eigenem HTTPS-Server (z. B. dem privaten Backend) bereitstellen und die Adresse eintragen.
2. **Funktion auf dem S23 offen:** Ob Gemma 3 1B die deutschen Beispielsätze zuverlässig als gültiges JSON liefert, ist unbekannt. Die Absicherung (strenges Schema, Wiederholung, Engine-Prüfung, Bestätigung) verhindert falsche Änderungen, aber nicht „keine Erkennung“. LiteRT-LM-Plugin-API wurde gegen das AAR kompiliert, nicht ausgeführt.
3. **Kein Streaming** in der Oberfläche (Antwort erscheint am Stück); kein Tool-Calling (bewusst: Schema-JSON statt Tools).
4. **APK-Größe** wuchs von ≈ 4,8 MB auf ≈ 28 MB (native Bibliotheken); Mindest-Android bleibt 7 (SDK 24), die lokale KI benötigt in der Praxis ein aktuelles 64-Bit-Gerät mit ≥ 4 GB freiem RAM.
5. GPU/NPU-Beschleunigung nicht aktiviert (CPU, vorhersagbarer); Gerätevergleich ausdrücklich nicht Teil des Auftrags.
6. Maven Central drosselt in der Cloud-Umgebung (HTTP 429); `android/build.gradle` nutzt zusätzlich den Google-Spiegel `maven-central.storage-download.googleapis.com` (gleiche Artefakte).
7. Play-Store-Veröffentlichung ausdrücklich nicht vorgesehen (Gemma-Lizenzprüfung vorher nötig).

## 6. Bedienung
*Mehr → Einstellungen → Lokale KI (Gemma 3 1B)* → „Modell herunterladen“ (WLAN, ca. 0,5–0,6 GB frei halten) → „Lokale KI im Berater verwenden“ aktivieren. Berater: freie Sätze wie „Setz bitte 500 g Hähnchenbrust auf die Einkaufsliste“ → Vorschau → bestätigen.


## Download-Tests (JVM)
`ModelDownloader.kt` (reines JVM, aus dem Plugin ausgelagert) wird von `ModelDownloaderTest` (11 Tests, `./gradlew :app:testDebugUnitTest`) gegen einen lokalen HTTP-Server geprüft: vollständiger Download mit SHA-256, Fortsetzung per Range, Server ohne Range, abgeschnittener Stream (Fehler, Teildatei bleibt, keine Zieldatei), falsche Prüfsumme (Datei verworfen), zu wenig Speicher, HTTP 404/403, Abbruch, unsichere Weiterleitung, Bearer-Token. **Nicht** getestet: echter Hugging-Face-Download, Engine-Laden/Inferenz (nur auf dem Gerät).

## Fehler „Failed to create engine: NOT_FOUND“ (S23-Befund, 0.12.1-test)

**Befund vom Gerät:** Modell (658 MB) heruntergeladen, `Engine.initialize()` scheitert mit `LiteRtlLmJniException: Failed to create engine: NOT_FOUND`.

**Was belegt ist (Analyse der eingebundenen `litertlm-android` 0.20.1, nur Cloud):** Die native Bibliothek erzeugt `NOT_FOUND` u. a. mit den Meldungen „model container has no matching TFLiteWeights section“, „ExecutorMetadata not found in the model file“ und „model file not found in task bundle“. Die Runtime kann außerdem Metadaten aus der Datei lesen (`ModelInfo`: Typ, unterstützte Backends je Modalität, NPU-Marke, SoC, Mindest-Runtime, Kontextlänge). Die App lud bisher ausschließlich mit `Backend.CPU()`/`GPU()`. Die Dateiendung `_sm8550` weist auf eine für die Qualcomm-NPU (SM8550 = Snapdragon 8 Gen 2) vorbereitete Variante hin.

**Was NICHT belegt ist:** Welche der Ursachen tatsächlich zutrifft (NPU-only-Artefakt ohne CPU-Teil, fehlender Bestandteil, Runtime-Version), lässt sich ohne die Datei nicht entscheiden (Hugging Face aus der Cloud gesperrt, Datei nicht vorhanden). Es wurde deshalb weder Runtime noch Modellformat geändert.

**Korrektur (Diagnose + sauberes Verhalten, nicht geraten):**
- `ModelDiagnosis.kt` (reine JVM-Logik): liest vor dem Start die Modellmetadaten (`probeModel`), wählt nur Backends, die die Datei laut Metadaten unterstützt (CPU/GPU, Reihenfolge nach Wunsch), und probiert sie nacheinander. Ist die Datei nur für NPU ausgelegt, wird das klar gemeldet (Code `model_backend`) statt nativ abzustürzen.
- Verständliche deutsche Fehlermeldung statt abgeschnittenem Native-Stacktrace; sie nennt die gelesenen Modelleigenschaften (z. B. „Backends NPU, SoC sm8550“) und die gekürzte Rohmeldung. Diese Zeile bitte aus der App (Einstellungen → Lokale KI) zurückmelden – sie entscheidet die Ursache.
- Download und Initialisierung bleiben getrennt; ein Ladefehler löscht die Datei nie, der Download-Knopf erscheint bei vorhandener Datei nicht erneut; Löschen nur über „Modell löschen“ mit Bestätigung.
- Tests: `ModelDiagnosisTest` (8 JVM-Tests: Backend-Auswahl, NPU-only, NOT_FOUND-Text, Kürzung, OOM/Beschädigung). Auf dem Gerät **nicht** geprüft.
- Mögliche Folge je Gerätebefund: Meldet die App „nur NPU“, ist eine CPU-fähige `.litertlm`-Datei (Download-Adresse unter „Erweitert“) nötig; ein NPU-Betrieb bräuchte die Qualcomm-Laufzeitbibliotheken im APK und ist hier nicht umgesetzt.

### Gerätebefund 2 (S23 Ultra, 0.12.1-test) und Analyse (0.12.2-test)

**Beleg vom Gerät (Screenshot):** Datei 658 MB vorhanden; die Runtime liest aus der Datei: Typ LLM, Backends **CPU/GPU/NPU**, SoC **SM8550**, NPU-Marke **QUALCOMM**. Der Start auf CPU und GPU scheitert trotzdem mit `NOT_FOUND`. Die zusätzliche Anzeige war durch `errorText` auf 300 Zeichen abgeschnitten („Kon“) – behoben (700).

**Belegte Schlüsse (Quellcode `google-ai-edge/LiteRT-LM`, Stand 2026-12-11, und gelesene Bibliothek 0.20.1):**
- Die Backend-Angabe in `ModelInfo` ist eine in der Datei hinterlegte Deklaration (`c/model_info.cc`), kein Nachweis, dass für jedes Backend ein Modellteil vorhanden ist.
- `NOT_FOUND` entsteht beim Auflösen von Modellteilen (`ModelResourcesLitertLm::GetTFLiteModel`/`GetTFLiteModelSectionBuffer`: „<teil> not found in the model“), bei Tokenizer, LlmMetadata oder ExecutorMetadata. Welcher Teil fehlt, ist ohne die Datei nicht belegbar.
- `litertlm-android` 0.20.1 ist die **neueste** veröffentlichte Version (Google Maven: 0.17.0 … 0.20.1); ein Runtime-Upgrade ist keine Option.
- Die Datei trägt den Zusatz `_sm8550` (SoC-spezifisch, für den NPU-Pfad gebaut). Die App nutzt Backend.CPU/GPU; NPU braucht die Qualcomm-Dispatch-Bibliotheken (`Backend.NPU(nativeLibraryDir)`), die nicht im APK sind. NPU wird deshalb nicht automatisch gewählt.

**Nicht belegt:** dass genau der NPU-Zusatz den CPU/GPU-Start verhindert. Dazu fehlt der Inhalt der Datei.

**Umsetzung 0.12.2-test:** `ModelDiagnosis.headerParts` liest aus den ersten 1 MB des Dateikopfs nur Bezeichner von Modellteilen/Backends (z. B. `tf_lite_prefill_decode`, `tokenizer`, `backend_constraint`, `npu`, `sm8550`; keine Inhalte) und zeigt sie in der Fehlermeldung („Dateiteile …“). Meldung gekürzt und nicht mehr abgeschnitten. Tests: 23 JVM-Tests (11 Diagnose inkl. Kopfbezeichner, 11 Download, 1 Beispiel). Gerät: nicht geprüft.

**Nächster Schritt mit der Meldung:** Zeigt „Dateiteile“ nur NPU-/sm8550-Teile (kein CPU/GPU-Prefill/Decode), ist die Datei NPU-only → eine CPU-fähige `.litertlm` (unter „Erweitert“ per HTTPS-Adresse) verwenden. Fehlt dagegen `tokenizer`/`metadata`, ist der Download unvollständig/falsch.

### Gerätebefund 3 (S23 Ultra, 0.12.2-test): Ursache eingegrenzt (0.12.3-test)

**Beleg vom Gerät (Screenshot):** Kontext 1280; Dateiteile `tf_lite_prefill_decode`, `tf_lite_aux`, `tf_lite_embedder`, `npu`, `constra…` (Zeile war rechts abgeschnitten – Umbruch behoben, bis 24 Bezeichner).

**Beleg aus dem LiteRT-LM-Quellcode (Stand 2026-12-11):**
- `tf_lite_aux` wird als NPU-Zusatzmodell klassifiziert (`schema/model_info/model_info.cc`, `SectionKind::kNpuAux`) und schaltet in den Metadaten „NPU“ ein – daher die Anzeige „CPU/GPU/NPU“.
- `litert_compiled_model_executor_utils.cc`: „AOT NPU models carry a non-empty TF_LITE_AUX“; Modelle ohne `TF_LITE_AUX` sind die generischen CPU/GPU-Modelle.
- `llm_litert_compiled_model_executor_factory.cc`: Der NPU-Pfad braucht `TF_LITE_AUX` und `Backend.NPU(nativeLibraryDir)` mit herstellerspezifischen Bibliotheken.

**Schluss (belegt durch Gerät + Quellcode):** Die Datei `Gemma3-1B-IT_q4_ekv1280_sm8550.litertlm` ist ein vorab für die Qualcomm-NPU (SM8550) kompiliertes AOT-Modell. Die App startet nur CPU/GPU (`Backend.CPU/GPU`), beides scheitert mit `NOT_FOUND`. Für den NPU-Pfad fehlen im APK die Qualcomm-Laufzeitbibliotheken; NPU wird deshalb nicht aktiviert (Vorgabe: nur bei nachweislicher Kompatibilität, keine automatische Wahl nicht unterstützter Backends).
**Nicht belegt:** welcher einzelne Teil die native Meldung auslöst, und ob eine bestimmte generische Datei (z. B. `gemma3-1b-it-int4.litertlm`, im LiteRT-LM-Repository als Testdatei genannt; Name im Hugging-Face-Repository unverifiziert, Zugriff aus der Cloud gesperrt) auf dem S23 läuft.

**Umsetzung 0.12.3-test:** `ModelProbe.aotNpu` (aus `tf_lite_aux`); bei `NOT_FOUND` zeigt die App eine eindeutige Meldung („vorab für die NPU kompiliertes Modell … CPU/GPU-fähige .litertlm verwenden“). Download und Initialisierung bleiben getrennt, die Datei wird nicht gelöscht. 24 JVM-Tests (12 Diagnose, 11 Download, 1 Beispiel). Gerät: nicht geprüft.

**RAM/Stabilität:** Vor dem Laden wird `freier RAM ≥ Dateigröße + 700 MB` geprüft (sonst kontrollierter Abbruch `no_memory`); OutOfMemoryError und native Fehler werden abgefangen; Entladen nach Inaktivität (Standard 300 s, `idleSeconds`). Gerätemessung steht aus (S23 zeigte 2,0 GB von 6,9 GB frei).

**Nächster Schritt (Nutzer):** Eine CPU/GPU-fähige Gemma-3-1B-`.litertlm`-Datei von Hugging Face (litert-community/Gemma3-1B-IT; Datei **ohne** `_sm8550`-Zusatz) per HTTPS-Adresse unter „Erweitert“ laden. Der Dateiname der App bleibt dabei unverändert; die vorhandene NPU-Datei wird dabei überschrieben, sonst bleibt sie unangetastet.

**Nachtrag Dateinamen (Websuche, nicht aus der Cloud verifizierbar):** Laut Suchergebnissen listet `litert-community/Gemma3-1B-IT` generische Dateien als `.task` (z. B. `Gemma3-1B-IT_multi-prefill-seq_q4_block128_ekv1280.task`); SoC-spezifische `.litertlm`-Dateien (`…_sm8550`) gibt es in der Modellfamilie als NPU-Varianten. Ob eine generische `.litertlm`-Datei für Gemma 3 1B existiert und ob die Runtime 0.20.1 die `.task`-Datei startet, ist **nicht geprüft**. Der Standard-Dateiname der App wurde deshalb nicht geändert; die App akzeptiert beide Endungen (`.litertlm`, `.task`).

**Gerätebestätigung (S23 Ultra, 0.12.3-test, Screenshot des Nutzers):** Die App zeigt für die vorhandene Datei (658 MB, SM8550) die Meldung „vorab für die NPU kompiliertes Modell (enthält tf_lite_aux, SoC SM8550) … startet auf CPU/GPU nicht … Datei bleibt erhalten“; Arbeitsspeicher frei 2,2 GB von 6,9 GB. Damit ist die **Diagnose** auf dem Gerät bestätigt; ein erfolgreicher Modellstart mit einer CPU/GPU-fähigen Datei steht aus.

## Nachtrag 0.12.4: Berater mit lokalem LLM (2026-12-12)
- **Modell:** Standard ist jetzt `Gemma3-1B-IT_multi-prefill-seq_q4_ekv4096.litertlm` (ohne SoC-Suffix = CPU/GPU-fähig, NPU wird nicht vorausgesetzt). Die Datei/URL konnte aus der Cloud **nicht geprüft** werden (Hugging Face gesperrt). Alternative: die offizielle `.task`-Datei (z. B. `Gemma3-1B-IT_multi-prefill-seq_q4_block128_ekv1280.task`) in Einstellungen › Lokale KI als URL eintragen. Die App speichert mit dem Dateinamen aus der URL; die Endung bestimmt das Format der Runtime (`file_format_util.cc`). Die alte NPU-Datei wird nicht automatisch gelöscht („Modell löschen“ in der Karte).
- **Status im Berater** (`localLlmState()`): *Lokales LLM aktiv* (aktiviert, Datei ok, kein Startfehler), *Modell nicht verfügbar* (Datei fehlt/unvollständig/aus/Startfehler, mit Begründung), *Regelbasierter Fallback* (kein LLM-Betrieb möglich, z. B. Web). Die Regel-Erkennung wird nie als KI bezeichnet.
- **Neue Aktion `ensure_food_in_slot`:** „Ich möchte zum Frühstück jeden Tag mindestens zwei Eier essen“ → Gemma liefert Lebensmittel+Slot(+Zeitraum); die App wählt vorhandene Rezepte mit dem Lebensmittel, fragt nach Zeitraum (7 Tage/ganzer Plan) und erzeugt `add_meal`-Befehle je Plan-Tag über die Engine (Vorschau, Bestätigung, Änderungsprotokoll, Undo). Mengen („zwei“) ergeben sich aus dem Rezept; das Modell legt keine Zahlen fest.
- **Tests (Cloud, ausgeführt):** `src/ai/localModel/advisorGoal.test.ts` (Eier-Beispiel inkl. Undo, Tausch proteinreich, vegetarisch, Fragen ohne Zustandsänderung, Dateinamen-Logik). **Offen:** echter Modellstart und Treffsicherheit auf dem S23.

## Gerätebefund 4 (S23 Ultra, 0.13.15-test): „Conversation roles must alternate“ (0.13.16-test)
- Ursache: `chatLocal` kürzte einen Verlauf aus 7 Einträgen auf 6; der Rest begann mit „assistant“. Das Chat-Template von Gemma verlangt user/assistant im Wechsel ab user. Danach wurde das Modell unnötig entladen („Modell nicht verfügbar“).
- Behebung: `alternateRoles` in `provider.ts`, zusätzlich `PromptHistory.kt` im Plugin; Vorlagenfehler entladen das Modell nicht mehr. Tests: `localModel.test.ts`, `PromptHistoryTest.kt`. Auf dem Gerät noch nicht bestätigt.
- Kommt Gemma nicht weiter, übernimmt Claude, falls ein eigener API-Schlüssel eingetragen und die Nutzung freigegeben ist (`src/ai/direct/*`).
