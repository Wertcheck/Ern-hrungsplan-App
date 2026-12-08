# Testbericht (Stand 2026-12-07, Commit e0e527d + Dokumentation)

Alle Zahlen stammen aus tatsächlich ausgeführten Läufen in der Entwicklungsumgebung (Linux, Chromium-Playwright, Mock-Anbieter, **kein echtes Android-Gerät, kein Emulator – `/dev/kvm` fehlt**).

| Prüfung | Ergebnis | Befehl |
|---|---|---|
| TypeScript statisch | 0 Fehler | `npx tsc --noEmit` |
| Vitest (Domäne, Engine, NLU, Provider, Sync, Sprache, Verbindung, Zurück-Taste) | **434 / 434 bestanden** (pytest 211/211; Browser: app 88/88, actions 15/15, ai 20/20, android 17/17, redesign 61/61) | `npm test` |
| pytest (Backend: Auth, CORS, Sync, STT, Chat, Provider, Kosten, Sicherheit) | **210 / 210 bestanden** | `npm run backend:test` |
| Browser-Test `app` (Desktop-/Mobil-Emulation, Offline/PWA, Persistenz, Export/Import/Löschen, Profil über Engine) | **88 / 88** | `npm run e2e:app` |
| Browser-Test `actions` (Beispiel „4.000 kcal“, Rückfrage, Verweigerung, Undo, Mehrfachaktion) | **15 / 15** | `npm run e2e:actions` |
| Browser-Test `ai` (Mock-Backend, Streaming, Aktionen, Ausfall) | **20 / 20** | `npm run e2e:ai` |
| Browser-Test `android` (Token, Einwilligung, Push-to-talk mit Fake-Mikrofon, Transkript, Engine-Pfad, Abgleich A→B, Offline-Hinweis; Viewport 412×915) | **17 / 17** | `TOKEN=… npm run e2e:android` |
| Android-Lint (Debug) | 0 Fehler, 16 Warnungen (u. a. Icon-Dichten) | `npm run android:lint` |
| Android-Unit-Tests (Vorlagentest) | bestanden | `./gradlew testDebugUnitTest` |
| Release-APK | gebaut, Signatur v2 verifiziert, nicht debuggable, `allowBackup=false`, kein Klartext | `npm run android:release` |

## Unabhängige Reviews (Agent, nur lesend)
1. AP2/AP3/AP6: 8 Befunde (u. a. Datenverlust-Risiko durch zu lange Chat-Zusammenfassungen, Prompt-Widerspruch zur Freigabe) → behoben.
2. Android/Backend/Sync: 13 Befunde, keinen Auth-Bypass; behoben: STT-Kostenlimit bei unbekannter Dauer, Revisionszähler nach „Server-Daten löschen“, stilles Überschreiben bei vollem Speicher, Token an geänderten Server, Token-Verlust bei vorübergehendem Keystore-Fehler, „Alle Daten löschen“ ließ Zugangsdaten zurück, Mikrofon-Race. **Nicht behoben, dokumentiert:** Start-Schutz greift nur über `python -m backend` (nicht bei `uvicorn … --host 0.0.0.0`); Sync-Sperre nur prozesslokal (Einzelprozess vorgesehen); `DELETE` ohne Revision (Absicht); Test-Schlüssel im Repository.

## Nicht geprüft (ehrlich)
- Alles auf dem **echten S23 Ultra** (Layout mit Systemleisten, WebView-Verhalten, Zurück-Taste, Mikrofon-Berechtigung, Keystore-Plugin, Performance).
- Echte Anbieter: OpenAI/Anthropic-Chat und OpenAI-Transkription (`gpt-transcribe`) wurden nie aufgerufen; nur Fake-Clients/Mock.
- Reverse-Proxy/TLS, Zugriff aus der App auf ein echtes HTTPS-Backend.
- Lasttests, Penetrationstest, Barrierefreiheit mit TalkBack.
Diese Punkte decken `docs/ABNAHMETEST_S23.md` (Praxistest) und die offenen Punkte in `IMPLEMENTATION_STATUS.md` ab.

## Nachtrag 0.9.9-test (Berater-Modi, 2026-12-08, tatsächlich ausgeführt)
Vitest 436/436 (neu: `src/ai/mode.test.ts` für Lokal/Cloud/Fehler, NLU-/Engine-Tests für Profilangaben und Öle), pytest 211/211, E2E ai 25/25 (neu: kurze lokale Antwort, Profilangabe erst nach Bestätigung, Fehlerzustand bei beendetem Backend), app 88/88, redesign 72/72, actions ohne Fehlschlag, `qa:gate` Exit 0. Geräteabnahme M1–M5 offen.

## 0.10.0-test – Mobile-UX-Redesign (2026-12-08)
Tatsächlich ausgeführt: tsc sauber; Vitest 442/442; pytest 211/211; `qa:gate` 0; E2E redesign 75/75, app 88/88, ai 25/25 (Mock-Backend), actions alle PASS. E2E android nicht neu ausgeführt (Coach-Einstieg per Button angepasst, ungetestet). Unabhängiger Visual-QA-Agent (Playwright 412×915@2× und Desktop): 5-Tab-Nav, runder mittiger Coach-Button, Vollbild-Chat, kein Überlauf, keine Emojis bestätigt; Befunde (Desktop-Bodenabstand, 28-px-Info-Button) behoben; danach Nachbesserung: Touch-Ziele-Audit `e2e/touch.cjs` (412×915, 12 Seiten, alle interaktiven Elemente ≥ 44 px, Checkboxen über Label-Fläche) PASS auf allen Seiten; Schatten reduziert; Plan-Untertitel entfernt; Makro-Symbole/Prozent-Chip auf der Übersicht; Nachtest redesign 75/75, app 88/88, ai 25/25, actions 15 PASS/0 FAIL. Offen: Makroziel-Feldausrichtung (kosmetisch). **Keine echten S23-Screenshots, keine Geräteabnahme.** APK `James-Nutrition-0.10.0-test.apk`, SHA-256 `83797e83e55766132465d8bf86666da7227c65ae3b303c9a994a2fa74bc2a0a1`, apksigner verify ok.

**Nachbesserung 2 (Visual-QA gegen Referenzen):** Vorher/Nachher für alle 14 Ansichten (Übersicht, Plan, Rezepte, Einkauf, Mehr, Fortschritt, Kühlschrank, Lebensmittel, Einstellungen Profil/Ernährung/KI & Server/Daten, Rezept-Detail, Coach) mit `e2e/screens.cjs` (412×915@2×, Vorher = Stand `df4bbb5` in separatem Worktree gebaut). Verglichen per Sichtprüfung mit den Referenzen (Übersicht, Plan, Willkommen, Gesamtübersicht) – kein Pixelvergleich. Angeglichen: Plan-Karten (kcal-Chip oben rechts, Zutatenzeile, Chevron), Übersicht (farbige Makro-Symbole, Prozent-Chip), Einstellungen (Hilfetexte gekürzt bzw. hinter Info-Symbol, Makroziel-Felder gleich ausgerichtet). Nicht erreicht: Foto-Hintergründe/Illustrationen der Entwürfe, Foto-Kacheln im Plan (nur 15 lizenzierte Fotos vorhanden). Tests danach: Vitest 442/442, redesign 75/75, app 88/88, ai 25/25, actions 15 PASS, touch-Audit PASS.

**Nachbesserung 3:** Fortschritt mit Segmentschalter (Übersicht/Gewicht/Makros, wie in der Referenz); Coach-Button blendet beim Abwärtsscrollen aus (Inhalt wird nicht dauerhaft verdeckt), E2E-Check ergänzt (redesign 76/76). Zweite unabhängige Visual-QA (Agent, Playwright 412×915 und 1280×800, Sichtvergleich mit den Referenzen, kein Pixel-Diff): Palette/Serifen/Linien-Icons passen; Hauptabweichung bleibt die Bildsprache (keine Foto-Hintergründe/Hero/Mahlzeitenfotos); offene mittlere Befunde: Plan-Karten höher als Referenz, Meine-Lebensmittel dicht, Einkauf ohne einklappbare Gruppen, Profil als langes Formular mit nativen Selects. Nicht geprüft: echtes Gerät, Dark Mode, Schriftskalierung, Screens mit gefüllten Fortschrittsdaten.

**Nachbesserung 4:** Einkauf: Kategorien einklappbar (E2E redesign 77/77, app 88/88, touch-Audit PASS). Bewusst offen/unverändert: Foto-/Hero-Bildsprache der Entwürfe (keine lizenzierten Bilder), Plan-Karten höher als Referenz, Meine-Lebensmittel dicht, Profil mit nativen Auswahlfeldern.
