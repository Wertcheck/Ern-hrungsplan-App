# CLAUDE.md – Arbeitsregeln für James Nutrition (Ernährungsplan-App)

Diese Datei wird in jeder Claude-Code-Sitzung geladen. Details: `docs/AGENTIC.md` (Rollen/Workflow), `docs/ARCHITEKTUR_PLATTFORM_ANDROID.md` (Plattformentscheidung, Funktionsübersicht), `docs/BETRIEB.md`, `docs/SICHERHEIT_AUTH_SYNC.md`, `docs/ENTSCHEIDUNG_LOKALE_KI.md`, `docs/DESIGNSYSTEM.md` (UI-Regeln, Navigation, Bildstand).

## Ziel
Fertige, produktionsvorbereitende **Android-App** (Priorität 1, Samsung Galaxy S23 Ultra); PC-Nutzung nachrangig über dieselbe Web-App/Backend. Kein iOS. Vorgeschlagene Plattform: Capacitor um die bestehende React-App (Begründung in der Architektur-Datei).

## Verbindliche Grenzen (Nutzerregeln, Stand 2026-12-07 – ersetzen die früheren, strengeren)
- **Selbstständig erlaubt:** Codeänderungen, Commit und Push (Feature-/Entwicklungsbranch, nachvollziehbare Nachrichten), automatisierte Tests, lokale Builds, Android-Entwicklungsbuilds, Emulator-Tests, Installation von Entwicklungswerkzeugen/Paketen in der Entwicklungsumgebung, technische Architekturentscheidungen im Projekt, Dokumentation.
- **Weiterhin gesperrt (ausdrückliche Freigabe nötig):** kostenpflichtige externe Dienste/Verträge aktivieren, produktive Infrastruktur verändern, produktive Daten migrieren oder löschen, Play-Store-Veröffentlichung, öffentliche Releases, iOS-Entwicklung.
- Vor jedem Eingriff: `git status`, Branch, HEAD, Upstream prüfen; fremde/ungetrackte Änderungen nie überschreiben oder bereinigen (kein `git clean`); keine destruktiven Git-Befehle ohne konkreten Grund. Stop-Hooks/Agenten/Skills ändern nichts an diesen Grenzen; Hooks, Commands, Agents, Skills nicht ohne Auftrag ändern.
- Keine Schlüssel/`.env`-Werte ausgeben, committen oder an Dritte senden. Keine personenbezogenen Daten an externe Dienste. API-Schlüssel nur im Backend. Ausnahme (Nutzerfreigabe 2026-12, Versuchsbetrieb): Der Nutzer trägt seinen eigenen Claude-Schlüssel in der App ein (`src/ai/direct/*`, nur im Android-Schlüsselspeicher; nie in APK, Zustand, Export oder Log).
- Lokale KI über WebGPU/WebLLM bleibt **eingestellt**; nichts in `src/ai/local/*`, `src/bench/*`, `llm-bench.html` ändern. Die native Integration von **Gemma 3 1B über LiteRT-LM** (Schema in `src/ai/local/llmAction.ts` darf seit 2026-12-09 erweitert werden, Matrix: `docs/AKTIONSMATRIX.md`) ist seit 2026-12-08 vom Nutzer freigegeben (`docs/LOKALE_KI_GEMMA3.md`, Code in `src/ai/localModel/*` und `LocalLlmPlugin.kt`); FunctionGemma nur als dokumentierte Option.
- Keine Gerätekompatibilität behaupten, die nicht auf dem echten S23 Ultra geprüft wurde.

## Stop-Hooks / /goal
Stop-Bedingungen nur mit in der Cloud belegbaren Kriterien formulieren; Geräteabnahme ist Nutzer-Meilenstein. Objektiver Nachweis: `npm run qa:gate`. Ursachenanalyse: `docs/AGENTIC.md` §5a. Hooks/Grenzen nicht ändern.

## Qualitätsstufen (immer ehrlich angeben)
geplant → implementiert → statisch geprüft → automatisiert getestet (**tatsächlich ausgeführt**, Zahlen nennen) → auf realem Android-Gerät getestet → unabhängig geprüft → freigegeben. Keine Aussage „funktioniert“ ohne Nachweis; Fehlschläge nie verschweigen.

## Architekturregeln
1. **Eine Geschäftslogik:** `src/domain` (deterministische Ernährungs-/Plan-Logik) und `src/ai/engine.ts` (Action Engine). UI, Chat, Sprache und Formulare ändern Zustand **nur** über die Action Engine (`evaluate`/`evaluateBatch`/`commit`, Klassen A/B/C, Vorschau, Bestätigung, Änderungsprotokoll, Undo). Seiten schreiben nur über `act()`/`undoLast()` des Stores (Wächtertest `src/noDirectWrites.test.ts`); die Ersteinrichtung nutzt `act(..., {silent:true})`.
2. **KI legt keine Nährwerte oder Berechnungsergebnisse fest.** Die Cloud darf nur Aktionstypen aus `src/ai/cloudPolicy.ts` vorschlagen; Backend-Liste `ACTION_TYPES` (`backend/services/action_validator.py`) muss identisch bleiben (Test `cloudPolicy.test.ts`). Allergien/Unverträglichkeiten sind Klasse C: keine Aktion.
3. **Provider-unabhängig:** Absichtserkennung über `IntentProvider`/`IntentRouter` (Regeln zuerst, Cloud nur mit Freigabe), Sprache über `SpeechToTextProvider`/`TextToSpeechProvider` mit `transcribeWithConsent` (kein Audio ohne Einwilligung). OpenAI/Anthropic nur im Backend hinter `base_provider.py`; API-Schlüssel nur dort.
4. Datenminimierung im KI-Kontext (`src/ai/context.ts` ↔ `backend/services/nutrition_context.py`, `extra=forbid` – beide Seiten gemeinsam ändern).
5. Medizinische Aussagen nie als Diagnose/Therapie; Allergie-/Spurenangaben sind Näherungen.
6. Nährwert-Herkunft bleibt nachvollziehbar (BLS 4.0, Datenqualität je Lebensmittel).

## Projektstruktur (Kurz)
`src/domain` Kern · `src/ai` Engine, Regel-NLU, Provider, Chat · `src/pages`/`src/ui` UI · `backend/` FastAPI (KI, Kosten, Validierung) · `e2e/*.cjs` Browser-Tests (Playwright) · `scripts/bls` BLS-Import · `docs/` und Root-`*.md` Dokumentation.
Android: `npm run android:release` (APK → `dist-android/`), `npm run android:lint`; Voraussetzung `ANDROID_HOME=$HOME/android-sdk` (SDK 36, Build-Tools 36.0.0, JDK 21). `npm run e2e:android` braucht Backend mit `NUTRI_AUTH_TOKENS=tester:<TOKEN>` und `TOKEN=<TOKEN>`. Kein Emulator in der Cloud-Umgebung (kein KVM).
Befehle: `npm test` (Vitest) · `npm run typecheck` · `npm run backend:test` · `npm run e2e:app|e2e:actions|e2e:ai` (brauchen `npm run build && npm run preview`, Backend mit `NUTRI_ENABLE_MOCK_PROVIDER=1`).

## Arbeitsweise (Lead Orchestrator = Hauptsitzung)
Anforderung → Code lesen → planen → delegieren (vorhandene Agenten `Plan`/`Explore`/`general-purpose`, Skills `code-review`/`security-review`) → implementieren → **unabhängiger Review** → Tests (mit Freigabe) → Regression/Sicherheit → QA-Bericht mit Stufe → Orchestrator bewertet → Freigabe holen. Ein Schreiber je Datei. Nach jedem Arbeitspaket Bericht (Git-Ausgangslage, Änderungen, Nachweise, offene Punkte, nötige Freigaben).

## Prioritäten
1 Korrektheit/Sicherheit · 2 Ernährungskern · 3 Android-Erlebnis · 4 KI · 5 Sprache · 6 Sync/Betrieb · 7 PC. Reihenfolge der Pakete: AP1 → AP2 → AP3 → AP6 → AP4 (Sprache; erst nach Klärung von mobiler Backend-Erreichbarkeit, Authentifizierung, HTTPS und offizieller STT-Dokumentation).

## Bekannte Stolpersteine
- Service Worker (`public/sw.js`): eigenständige `.html`-Werkzeugseiten dürfen nicht als App-Hülle gecacht werden; bei Änderungen am Caching `VERSION` erhöhen.
- Zustand liegt in `localStorage` (`ernaehrungsplan-state-v1`, `AppState` v2, `dataVersion`); Import ist streng, Änderungen am Modell brauchen Migration + Schema + Tests.
- `README.md`/`IMPLEMENTATION_STATUS.md` nach jeder Änderung des Testumfangs aktualisieren (Zahlen nur nach tatsächlichem Lauf).
