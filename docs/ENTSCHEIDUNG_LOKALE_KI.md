# Architekturentscheidung: Lokale KI vorerst zurückgestellt

> **Update 2026-12-08:** Der Nutzer hat für die **native Android-App** ausdrücklich Gemma 3 1B Instruct über LiteRT-LM freigegeben (Umsetzung: `docs/LOKALE_KI_GEMMA3.md`). Die **WebGPU/WebLLM-Variante bleibt eingestellt**; `src/ai/local/*`, `src/bench/*`, `llm-bench.html` bleiben unverändert. FunctionGemma 270M bleibt eine nicht freigegebene Option.

Stand: 2026-12-06 (Entscheidung des Nutzers) · Status: **eingefroren, nicht gelöscht**.

## Entscheidung
Die Untersuchung lokaler Sprachmodelle über WebGPU/WebLLM wird eingestellt. Eine lokale KI ist **keine Voraussetzung** für die Funktionsfähigkeit der App. Es werden keine weiteren WebGPU-Messläufe durchgeführt. Eine native Integration findet **nicht** statt, solange der Nutzer sie nicht ausdrücklich freigibt.

## Begründung (belegt in den Berichten)
- Inferenz auf dem Galaxy S23 Ultra im Chrome: gemessen ≈ 0,5 Tokens/s (Qwen 2.5 1.5B Q4), fehlerhafte Ausgabe, wiederholte GPU-Fehler (`mapAsync … unmapped`, Device lost); danach ist die Engine im selben Kontext nicht mehr nutzbar. Details: `LLM_PROTOTYP_BERICHT.md` (Abschnitt 9–12), `WEBGPU_ANALYSE.md`.
- Die regelbasierte Erkennung (Tier 0) besteht alle 14 gemeinsamen Funktionstests (`src/ai/local/cases.ts`); freie Formulierungen übernimmt die Cloud-KI hinter derselben Action Engine.

## Was erhalten bleibt (optionaler zukünftiger Provider)
- Schnittstellen: `IntentProvider` (`src/ai/providers.ts`; `kind: 'local-model'` ist vorgesehen), strenger Parser/Schema/Auflösung (`src/ai/local/llmAction.ts`, `runner.ts`), Engine-Host mit Wiederherstellung (`host.ts`), gemeinsame Testfälle und Beurteilung (`cases.ts`).
- Das Messwerkzeug (`llm-bench.html`, `src/bench/*`, `scripts/build-bench.mjs`) und die Berichte bleiben als Nachweis im Repository. Es ist **nicht** in die App verdrahtet und wird nicht weiterentwickelt.
- Die Geschäftslogik hängt von **keinem** Modell ab: Provider liefern Absichten, die Action Engine prüft sie erneut.

## Dokumentierte spätere Option (nicht freigegeben)
**FunctionGemma 270M + LiteRT-LM** als lokale Intent-/Function-Calling-Lösung auf Android. Gründe: sehr kleines, auf Funktionsaufrufe trainiertes Modell; LiteRT-LM hat laut Google-Dokumentation ein Kotlin-SDK und unterstützt Funktionsaufrufe. Für Capacitor wurde in der Recherche kein fertiges Plugin gefunden (eigenes natives Plugin wäre nötig). **Eignung, Modellformat, Geschwindigkeit und Speicherbedarf auf dem S23 sind ungeprüft.**
Falls der Nutzer es ausdrücklich freigibt: **ein einziger, klar begrenzter nativer Machbarkeitstest** mit festen Kriterien –
1. Modell/Laufzeit laden (Ladezeit, RAM), 2. die 14 gemeinsamen Testfälle (Absicht, Parameter, gültiger Funktionsaufruf, Aktionsklasse, keine ungewollte Änderung), 3. zehn Aufrufe in Folge, 4. kontrollierter Fehler + Neuinitialisierung, 5. Akku/Latenz, 6. Wartungs-/Integrationsaufwand als Capacitor-Plugin. Danach Entscheidung; keine Migration der App.
Quellen der Recherche (Websuche 2026-12-06, vor Umsetzung gegen die offiziellen Seiten zu prüfen): LiteRT-LM-Überblick (developers.google.com/edge/litert-lm/overview), FunctionGemma/Mobile Actions (ai.google.dev/gemma/docs/mobile-actions).

## Wiederaufnahme
Nur auf ausdrückliche Anweisung des Nutzers; vorher keine Änderungen an `src/ai/local/*` und `src/bench/*`.
