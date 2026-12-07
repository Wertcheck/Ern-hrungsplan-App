# Plattformentscheidung Android, Zielarchitektur und Funktionsübersicht

Stand: 2026-12-06 · Autor: Lead Orchestrator (Hauptsitzung) · Status der Entscheidung: **vorgeschlagen und begründet, Umsetzung nur nach Freigabe** (Installationen/Builds sind untersagt).
Qualitätsstufen siehe `CLAUDE.md` (geplant · implementiert · statisch geprüft · automatisiert getestet · auf realem Android-Gerät getestet · unabhängig geprüft · freigegeben).

## 1. Ausgangslage (aus dem Code, nicht aus Annahmen)
| Merkmal | Befund |
|---|---|
| Kernlogik | TypeScript, rein funktional und ohne DOM-Abhängigkeit: `src/domain` (Planer, Ernährungsregeln, BLS, Persistenz, Änderungsprotokoll; ≈ 3.000 Zeilen) und `src/ai` (Action Engine, Regel-NLU, Provider-Schnittstellen; ≈ 3.200 Zeilen). Dazu ca. 290 Vitest-Fälle. |
| UI | React 19 + Tailwind 4, mobil-first (Bottom-Navigation, Vollbild-Chat), PWA mit Service Worker. |
| Backend | FastAPI (OpenAI/Anthropic/Mock hinter gemeinsamer Provider-Schnittstelle), Kosten-/Rate-Limit, Redaktion von Schlüsseln. **Einzelnutzer, keine Authentifizierung**, lauscht nur auf `127.0.0.1`. |
| Daten | Gesamter Zustand im Browser (`localStorage`, versioniert, Migration v1→v2). Kein Server-Speicher für Nutzerdaten. |
| Gerät | S23 Ultra (Adreno, WebGPU vorhanden). Die lokale LLM-Inferenz im Browser war nicht tragfähig (siehe `ENTSCHEIDUNG_LOKALE_KI.md`); die **deterministische** Planung ist davon unabhängig. |

## 2. Optionen und Bewertung
Kriterien in der Reihenfolge deiner Vorgaben: Korrektheit/Sicherheit, Ernährungskern, Android-Erlebnis, KI, Sprache, Sync/Betrieb, PC.

| Kriterium | A) Kotlin/Compose nativ (Kern portieren) | **B) Capacitor um die bestehende React-App** | C) TWA (PWA in Chrome) | D) React Native |
|---|---|---|---|---|
| **Eine** Geschäftslogik, identisch auf Android/PC/Backend-Tests | ❌ zweite Implementierung von Planer, Engine, NLU, BLS (≈ 6.000 Zeilen + Tests); Abweichungsrisiko bei deterministischen Berechnungen | ✅ derselbe Code | ✅ | ⚠️ Kern wiederverwendbar, UI komplett neu |
| Determinismus nachweisbar (gleiche 287+ Tests) | ❌ Tests müssten portiert werden | ✅ | ✅ | ⚠️ |
| Aufwand bis „vollständig“ | sehr hoch | **gering–mittel** | gering | hoch |
| Natives Mikrofon / Push-to-talk, Berechtigungen | ✅ | ✅ (Plugin/WebView-Berechtigung, eigener Test nötig) | ⚠️ nur Web-APIs, Chrome-abhängig | ✅ |
| Sicherer Tokenspeicher (Android Keystore) | ✅ | ✅ (Plugin, z. B. Secure-Storage-Plugin – **Eignung vor Einsatz prüfen**) | ❌ nur Browser-Speicher | ✅ |
| Offline/Persistenz | ✅ | ✅ (Assets lokal im App-Paket, Daten lokal) | ✅ (Service Worker) | ✅ |
| Hintergrund-Sync, Benachrichtigungen | ✅ | ⚠️ über Plugins, begrenzt | ⚠️ | ✅ |
| Update-Weg | Play/APK | Play/APK, optional Web-Assets-Update | sofort (Web) | Play/APK |
| Design-Qualität/Konsistenz mit vorhandener UI | neu zu bauen | ✅ vorhanden | ✅ | neu zu bauen |
| PC-Nutzung | ❌ eigene Lösung | ✅ gleiche Web-App im Browser | ✅ | ❌ |
| Risiko | Doppelpflege, Regression | WebView-Eigenheiten (Tastatur, Zurück-Taste, Berechtigungen), Qualität nur mit Gerätetests belegbar | Abhängigkeit von Chrome/HTTPS-Hosting, wenig native Kontrolle | zusätzliches Framework |

**Entscheidung (Vorschlag): B – Capacitor um die bestehende React-Anwendung, mit verbindlichen Qualitätstoren.**
Begründung in einem Satz: Die Hauptleistung der App ist die deterministische Ernährungslogik; sie existiert, ist getestet und rein in TypeScript – sie ein zweites Mal in Kotlin zu bauen wäre die größte Fehlerquelle und widerspricht „gemeinsame Core-Module statt doppelter Geschäftslogik“.
**Keine bloße APK-Verpackung.** Verbindliche Zusätze, bevor von „fertiger Android-App“ gesprochen wird:
1. App-Shell: Zurück-Taste, Tastatur-/Safe-Area-Verhalten, Berechtigungsdialoge (Mikrofon), Offline-/Fehlerzustände, Datei-Export/Teilen über native Wege.
2. Sichere Ablage von Zugangsdaten/Token im Android Keystore (nicht in `localStorage`).
3. Push-to-talk als echte Bedienung (Halten/Loslassen, Abbruch, Aufnahmeanzeige) – siehe AP4.
4. Abnahme auf dem S23 Ultra nach festem Testplan (Abschnitt 7) – ohne diesen gilt höchstens „implementiert“.
**Fallback / Gegenprobe:** Zeigt sich im Gerätetest ein WebView-Problem, das nicht lösbar ist, bleibt die PWA (Chrome, Zum Startbildschirm hinzufügen) funktionsfähig; eine native Neuimplementierung (A) wird erst bei nachgewiesenem Bedarf neu bewertet.
**Nicht Teil dieser Entscheidung:** iOS (ausgeschlossen), lokale KI (zurückgestellt), Veröffentlichung im Play Store (Freigabe nötig).

## 3. Zielarchitektur
```
┌────────────────────────── Android-App (Capacitor) / Browser (PC, PWA) ───────────────────────────┐
│ UI (React)  ──►  Eingaben: Formular · Text · Sprache(Push-to-talk) ──►  IntentRouter (Regeln → Cloud)│
│                                   │                                                                │
│                                   ▼                                                                │
│              Action Engine (einzige Schreibstelle): validieren · Klasse A/B/C · Vorschau ·          │
│              Bestätigung · Änderungsprotokoll · Undo      ◄── deterministischer Kern (domain/)     │
│              Lokaler Speicher (versioniert, Migrationen) ◄── Export/Löschen                        │
└───────────────┬──────────────────────────────────────────────────────────────────────────────────┘
                │ HTTPS, Token (nach Freigabe/Entscheidung)
┌───────────────▼──────────────── Backend (FastAPI) ─────────────────────────────────────────────────┐
│ Auth · KI-Provider (OpenAI/Anthropic, Provider-Schnittstelle) · STT-Provider (AP4) · Kosten/Limits │
│ Aktionsvalidierung (Struktur/Katalog) · Sync-Endpunkte (geplant) · Logging ohne Geheimnisse        │
└────────────────────────────────────────────────────────────────────────────────────────────────────┘
```
Leitplanken: KI und Sprache liefern nur Text/Vorschläge; `engine.ts` entscheidet. Die Cloud darf nur Aktionstypen aus `src/ai/cloudPolicy.ts` vorschlagen (Mindestrechte; Backend-Liste wird per Test synchron gehalten). API-Schlüssel nur im Backend. Nährwerte kommen aus Daten (BLS) und werden deterministisch berechnet; die KI legt keine Nährwerte fest.

## 4. Funktionsübersicht (Soll laut Auftrag ↔ Ist)
Stufen: **P** geplant · **I** implementiert · **S** statisch geprüft (tsc/py_compile) · **T** automatisiert getestet (ausgeführt) · **D** auf realem Android-Gerät · **U** unabhängig geprüft · **F** freigegeben. Hier: „T“ = zuletzt am 2026-11-22 ausgeführt (287 Vitest, 140 pytest); neuere Änderungen sind nur **S**.

| Bereich | Stand | Lücke / Hinweis |
|---|---|---|
| Profil, Kalorienziel | I, T (bis 11-22) | Formular jetzt über Action Engine (AP6): **I, S**, E2E-Anpassung geschrieben, nicht ausgeführt |
| Makroziele (Gramm) | Datenmodell/Planer/Engine: I, T · Eingabefelder (AP6): **I, S** | Tests geschrieben (`profileCommands.test.ts`), nicht ausgeführt |
| Tages-/Wochen-/Monatsplanung, Tauschen, Portionen, Neuberechnung | I, T, Browser-geprüft (Desktop) | nicht auf Gerät |
| Lebensmittel (BLS 4.0), Rezepte (91), eigene Lebensmittel | I, T | Datenqualität: 9 Richtwerte unverifiziert |
| Allergien, Unverträglichkeiten, 12 Ernährungsformen (kombinierbar, erweiterbar) | I, T | Allergene = Näherungen, keine Garantie |
| Bevorzugte/ausgeschlossene Lebensmittel | I, T | |
| Einkaufsliste, Fortschritt/Gewicht | I, T (Fortschritt teils nur Browser) | Fortschritt: Berechnung nicht unit-getestet |
| Änderungshistorie + Undo | I, T (Engine/Chat) · Formulare: I, S | Historie-Ansicht als eigene Seite fehlt (nur „Rückgängig“-Knöpfe) |
| KI-Assistent (Cloud) | I, T (Mock) · Engine-Anbindung aller Typen (AP3): **I, S** | echte Provider nie aufgerufen |
| Regel-Erkennung (Tier 0, 14 Fälle) | I, T | Trefferquote bei freien Sätzen ungemessen |
| Sprachsteuerung (Push-to-talk, STT/TTS) | **P** (Schnittstellen I, S) | blockiert durch Erreichbarkeit/HTTPS/Auth (Abschnitt 6) und Prüfung der offiziellen STT-Doku |
| Export/Löschen persönlicher Daten (lokal) | I, T | Server-seitige Löschung erst mit Sync |
| Geräteübergreifende Synchronisierung | **P** (Entwurf `SICHERHEIT_AUTH_SYNC.md`) | Backend-Datenhaltung, Auth, Konfliktregeln fehlen |
| Android-App (Capacitor-Hülle) | **P** | Installation/Build nicht freigegeben |
| PC-Nutzung | PWA im Browser: I, im Desktop-Browser geprüft | Desktop-Layout vorhanden; kein eigenes Desktop-Paket |

## 5. Fehlende Funktionen und technische Schulden (priorisiert)
1. **Korrektheit/Sicherheit:** (a) Backend ohne Authentifizierung/HTTPS; (b) `localStorage`-Daten unverschlüsselt (auf Android in der App-Sandbox; Token gehören in den Keystore); (c) Ausführung der neuen Tests/E2E steht aus; (d) OpenAI-Preise nicht hinterlegt → Kostenlimit greift ohne Preis nicht.
2. **Ernährungskern:** Fortschrittsberechnung ohne Unit-Tests; Nährstoff-Referenzwerte nicht gegen D-A-CH-Original verifiziert; 9 Lebensmittel nur „Richtwert“.
3. **Android-Erlebnis:** Capacitor-Shell, Zurück-Taste, Mikrofon-Berechtigung, Gerätetest; Änderungsverlauf-Seite; Offline-Hinweise für KI.
4. **KI:** echte Provider-Tests, Kosten-Abgleich; Aktionsvalidierung wurde um 10 Typen erweitert (AP3), Wirkung nur mit Mock getestet.
5. **Sprache:** AP4 (Aufnahme-Zustandsmaschine, STT-Backend, Einwilligung, Transkript-Bestätigung, TTS).
6. **Sync/Betrieb:** Auth, Nutzer-/Datenmodell im Backend, Sync-Protokoll, Backups, Monitoring, Deployment, Rollback (siehe `BETRIEB.md`).
7. **PC:** Feinschliff der Desktop-Oberfläche; kein eigenes Paket vorgesehen.
Technische Schulden: `AiProvider.tsx` bündelt Chat-, Regel- und Aktionslogik (Aufteilung sinnvoll, wenn Sprache dazukommt); `forms.tsx` ist groß; Legacy-Pfad für alte, gespeicherte Chat-Aktionen (`confirmProposal`) bleibt bis zum Auslaufen alter Chats bestehen.

## 6. Voraussetzungen für Sprache, Sync und produktiven Betrieb (Blocker/Entscheidungen)
| Thema | Befund | Benötigt |
|---|---|---|
| Mobile Backend-Erreichbarkeit | Backend lauscht auf `127.0.0.1` | Entscheidung zu Hosting (eigener Server/Rechner im Heimnetz mit HTTPS-Zertifikat, Tunnel oder Cloud-Hosting) |
| HTTPS | Mikrofonzugriff und Token-Übertragung brauchen eine sichere Verbindung | gültiges Zertifikat auf der gewählten Backend-URL |
| Authentifizierung | nicht vorhanden | Verfahren festlegen (Entwurf in `SICHERHEIT_AUTH_SYNC.md`) |
| Offizielle STT-Dokumentation | Websuche (2026-12-06): OpenAI empfiehlt `gpt-transcribe`; ältere Modelle (`whisper-1`, `gpt-4o-*-transcribe`) laut Doku zum 26.02.2027 abgekündigt; Anthropic bietet nach gefundenen (nicht offiziellen) Quellen keine Audio-Eingabe | vor der Umsetzung gegen die **offiziellen** Seiten prüfen; Preise nicht erfinden |

Diese Punkte sind **Voraussetzung für AP4** und werden vor dessen Start geprüft.

## 7. Abnahmeplan Android (Testfälle, noch nicht ausgeführt)
Auf dem S23 Ultra (Release-ähnlicher Build, ausdrückliche Freigabe nötig): Installation/Start; Ersteinrichtung; Profil/Makroziele ändern → Plan aktualisiert, Undo; Plan-Tausch, Portion; Einkaufsliste; Gewicht; Export/Löschen; Zurück-Taste auf jeder Seite; Tastatur verdeckt keine Felder; Hoch-/Querformat, Schriftgrößen 100/130 %; Flugmodus → App bleibt nutzbar, KI meldet Ausfall; Mikrofon verweigert/erteilt (AP4); Prozess-Kill während Speichern → keine Datenverluste; App-Update behält Daten (Migration). Pro Punkt Nachweis (Screenshot/Protokoll) und Stufe D.

## 8. Roadmap (Reihenfolge)
AP1 (dieses Dokument) → AP2 ✔ (Code) → AP3 ✔ (Code) → AP6 ✔ (Code) → **Ausführung der vorbereiteten Tests (Freigabe)** → Capacitor-Shell (Freigabe für Installation) → AP4 Sprache (nach Klärung Abschnitt 6) → Auth/Sync → Gerätetests → unabhängige Prüfung → Freigabe.
