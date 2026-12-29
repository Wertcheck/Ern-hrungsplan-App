# Aktionsmatrix und Architektur: Local-First-KI mit zentraler Action Engine

Stand: 2026-12-09 (Version 0.12.0-test). Qualitätsstufe: automatisiert getestet (Vitest, pytest, Playwright-E2E, Android-Build). **Nicht auf dem S23 Ultra geprüft.**

## Architektur
- **Einzige Schreibinstanz:** `src/ai/engine.ts` (+ `src/ai/engineExt.ts`, gleiche Engine, nach Größe getrennt). Seiten ändern den Zustand nur über `act([...])` / `undoLast()` aus `src/store.tsx`. `update` ist ausschließlich dem `AiProvider` (Chat-Log, Anwendung bestätigter Engine-Ergebnisse) erlaubt; `replace`/`reset` nur den Systemoperationen Import, Sync, Datenbank zurücksetzen (jetzt mit Undo-Eintrag) und „Alle Daten löschen“. Der Wächtertest `src/noDirectWrites.test.ts` erzwingt das.
- **Schutzklassen:** `USER_ONLY` (`engineExt.ts`): sensible Profildaten, Allergien/Unverträglichkeiten/Spuren/Ausschlüsse, Einwilligungen, Nährwerte (save_food/add_food), Lebensmittel löschen, Rezept speichern, Onboarding-Abschluss. Diese Aktionen kann KI/Gemma nie erzeugen: dreifach gesichert (Gemma-Schema und `resolveLlmAction`, Vorschau im `AiProvider` mit Quelle `assistant`, `commit` lehnt `assistant` + `USER_ONLY` ab).
- **Klassen:** A direkt mit Rückgängig, B mit Vorschau und Bestätigung (Chat). Formulare lösen Klasse-B-Aktionen durch den bewussten Nutzerklick aus; Engine-Warnungen erscheinen dort nur bei Ablehnung (bekannte Entscheidung, Undo bleibt möglich).
- **Audit/Undo:** `recordChange` für profile, prefs, shopping, weights, eaten, pantry, plan, recipes, foods. **Bewusst nicht protokolliert:** Einwilligungen (`ai`), Onboarding-Abschluss, Navigation; die Ersteinrichtung (Profil-Eingaben) läuft über `act(..., {silent: true})` ohne Protokollrauschen.
- **Navigation** (`navigate`) ändert keinen Zustand; der Store setzt nur den Hash.
- **Gemma:** `src/ai/local/llmAction.ts` (Schema, Prompt, Auflösung), `src/ai/localModel/provider.ts` (Provider, Zahlen-Guard). Namen/IDs löst der Code auf, das Modell liefert keine Nährwerte oder IDs; Mehrdeutigkeit führt zu `clarify` (Rückfrage). Mehrfachbefehle: höchstens 5, nicht verschachtelt. Datumsangaben über `day_offset`, `weekday`, `date`.
- **Cloud:** zurückgestellt; `cloudPolicy.ts` und Backend-Allowlist unverändert.

## Aktionsmatrix
| Aktion | Klasse | KI-fähig | Cloud-Vorschlag | Gemma |
|---|---|---|---|---|
| `swap_meal` | B | ja | ja (zurückgestellt, unverändert) | swap_meal_request |
| `add_meal` | B | ja | ja (zurückgestellt, unverändert) | ja |
| `remove_meal` | B | ja | ja (zurückgestellt, unverändert) | ja |
| `set_portion` | A | ja | ja (zurückgestellt, unverändert) | ja |
| `create_recipe` | B | ja | ja (zurückgestellt, unverändert) | ja |
| `exclude_food` | A | ja | ja (zurückgestellt, unverändert) | über update_food_preferences |
| `add_shopping_item` | A | ja | ja (zurückgestellt, unverändert) | über update_shopping_list |
| `update_calorie_target` | B | ja | ja (zurückgestellt, unverändert) | ja |
| `update_macros` | B | ja | ja (zurückgestellt, unverändert) | ja |
| `update_nutrition_goal` | B | ja | ja (zurückgestellt, unverändert) | ja |
| `update_activity_level` | B | ja | ja (zurückgestellt, unverändert) | ja |
| `update_user_profile` | B | nur Nutzer | nein | nie |
| `update_weight` | A | ja | ja (zurückgestellt, unverändert) | ja |
| `update_target_weight` | A | ja | ja (zurückgestellt, unverändert) | ja |
| `add_food` | B | nur Nutzer | nein | nie |
| `remove_food` | B | nur Nutzer | nein | nie |
| `update_food_preferences` | A | ja | ja (zurückgestellt, unverändert) | ja (ohne „allowed“) |
| `set_diets` | B | ja | ja (zurückgestellt, unverändert) | ja |
| `regenerate_plan` | B | ja | ja (zurückgestellt, unverändert) | ja |
| `update_recipe` | B | ja | nein | ja |
| `set_calorie_mode` | B | nur Nutzer | nein | nie |
| `update_pantry` | A | ja | ja (zurückgestellt, unverändert) | ja |
| `update_shopping_list` | A | ja | ja (zurückgestellt, unverändert) | ja |
| `set_eaten` | A | ja | nein | ja |
| `shopping_reset` | A | ja | nein | ja |
| `set_recipe_favorite` | A | ja | nein | ja |
| `delete_recipe` | B | ja | nein | ja |
| `delete_weight` | A | ja | nein | ja |
| `create_plan` | A/B (siehe Engine) | ja | nein | ja |
| `update_food` | A/B (siehe Engine) | ja | nein | ja (nur Name/Kategorie) |
| `save_food` | A/B (siehe Engine) | nur Nutzer | nein | nie |
| `set_recipe_photo` (eigenes Foto, nur Bild) | A | nur Nutzer | nein | nie |
| `save_recipe` | A/B (siehe Engine) | nur Nutzer | nein | nie |
| `update_oil_preferences` | A/B (siehe Engine) | ja | nein | ja |
| `set_custom_rule` | A/B (siehe Engine) | ja | nein | ja |
| `set_restriction` | A/B (siehe Engine) | nur Nutzer | nein | nie |
| `set_strict_traces` | A/B (siehe Engine) | nur Nutzer | nein | nie |
| `custom_exclusion` | A/B (siehe Engine) | nur Nutzer | nein | nie |
| `set_consent` | A/B (siehe Engine) | nur Nutzer | nein | nie |
| `finish_onboarding` | A/B (siehe Engine) | nur Nutzer | nein | nie |
| `navigate` | A (kein Zustand) | ja | nein | ja |

## Tests (tatsächlich ausgeführt, 2026-12-09)
- Vitest 599/599 (u. a. `gemmaActions.test.ts` 77 Tests gegen die echte Engine, `noDirectWrites`, `offline.test.ts`, Aktionstests je migrierter Seite), pytest 211/211, `tsc` sauber.
- Playwright: e2e:app 88/88, e2e:actions bestanden, e2e:ai 25/25, redesign 77/77, touch und screens ohne Fehler.
- Offline: `offline.test.ts` blockiert fetch/XHR/WebSocket und führt Gemma → Engine → Zustand aus (0 Netzwerkaufrufe).
- Android: Release-Build und `ModelDownloaderTest` (11 Tests).
- Unabhängiger QA-Review (eigener Agent): keine Blocker; mittlere Befunde M1 (zusätzliche Quelle `assistant` für Gemma-Vorschläge), M3 (Portionsgrenzen 0,5–3×, Fehlermeldung im Sheet), M4 (Gemma ohne „allowed“, Warnung beim Ausschalten einer Regel), M5 (delta_kcal im Zahlen-Guard), M6 (Datenbank zurücksetzen mit Undo) behoben; M2 (Formulare ohne Vorschau) und L7 (nicht protokollierte Aktionen) hier dokumentiert.

## Offene Punkte
- **S23-Gerätetest bleibt OFFEN** (`docs/ABNAHMETEST_S23.md`): Modell-Download, Laden, Treffsicherheit des 1B-Modells bei ~31 Aktionstypen (Prompt ca. 3,1k Zeichen bei ~1.280 Token Kontext), RAM/Temperatur.
- Namensbasierte Adressierung in Einkauf bei Namensdubletten (QA L2).
- Cloud-KI zurückgestellt.
- QA L5 behoben: „Füge Apfel hinzu … pro 100 g“ erzeugt `add_food` (Nutzerangabe, bestätigungspflichtig) statt eines Makroziels.

## Nachtrag 0.12.6: `set_slot_foods` (täglich feste Mahlzeit mit Mengen)
- **Engine-Aktion** (`engineExt.ts`, Klasse B, KI-fähig): `slot`, `items[{food_name, grams | count}]`, `dates[]`. Die Engine legt ein Rezept mit deterministischer ID (`custom-slot-<slot>-<hash>`) an – Stückzahl × `Food.unit.grams`, nie vom Modell –, prüft Ernährungsregeln/Allergien (`foodViolation`, `recipeViolation`) und Höchstmengen (`MEAL_CAP_G`), ersetzt die erste Mahlzeit dieses Typs je Tag (sonst ergänzt sie) und zeigt Nährwerte (Engine) sowie Abweichungen vom Tagesziel in der Vorschau. Undo über das Änderungsprotokoll.
- **Zugänge:** Regel-Erkennung (`nlu.ts`: „… zum Frühstück immer 2 Eier und 200 g Hackfleisch essen“) und Gemma (`llmAction.ts`: `set_slot_foods`, `ensure_food_in_slot`). Zeitraum wird erfragt (7 Tage / ganzer Plan).
- **Verifizierte Übernahme:** `verifyApplied` (`src/ai/verify.ts`) prüft nach dem Commit, dass die Wirkung im Plan steht; sonst „Nicht übernommen – …“, nichts wird geändert. Der Speicher wird nach dem Schreiben zurückgelesen (`saveAndVerify`); bei Abweichung zeigt der Chat statt „Übernommen“ eine Warnung.
