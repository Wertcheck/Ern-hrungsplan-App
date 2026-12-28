# Designsystem James Nutrition

Stand: 2026-12-07. Richtung: die Referenzbilder des Auftraggebers (cremefarbene Flächen, dunkles Waldgrün, Serifen-Überschriften, runde Karten, Linien-Symbole, eine untere Hauptnavigation). Umgesetzt in `src/index.css` (Tokens), `src/ui/kit.tsx` (Komponenten), `src/ui/Icon.tsx` (Symbole, Logo).

## Tokens
| Zweck | Token | Wert |
|---|---|---|
| Hintergrund / Karte | `cream` / `paper` | #f8f4ea / #fffdf8 |
| Primär | `forest`, `forest-dark`, `leaf` | #2f5d2a, #1f3f1c, #3f7a34 |
| Fläche weich | `moss`, `sand`, `line` | #e3ead2, #e8dfc8, #ece4cf |
| Text / gedämpft | `ink` / `muted` | #1d2b1a / #6b705f |
| Warnung / Fehler | `warn` / `danger` | #b3641c / #a13a2e |
| Schatten | `--shadow-card`, `--shadow-lift` | zweilagig, grün getönt |
Schrift: Überschriften **Source Serif 4** (variabel, als npm-Paket `@fontsource-variable/source-serif-4` in die App gebündelt, funktioniert offline; SIL OFL), Text Systemschrift (auf dem S23 Ultra Samsung One). Zahlen mit `tnum`.

## Komponenten
`Card`, `Btn` (primary/soft/ghost/danger, ≥ 44 px), `Chip`, `Segmented` (Tag/Woche/Monat, Einstellungs-Bereiche), `Tile` (Schnellaktion), `MenuRow` (Mehr), `SectionHead`, `EmptyState`, `Sheet`, `Ring`, `PageTitle`; Symbole: 40 eigene Linien-Pfade (24 px, 1,8 px Strich) in `Icon.tsx`, Markenzeichen `Logo` (zwei Blätter wie das App-Icon).

## Navigation (mobil)
Seit 0.10.0 fünf Ziele: Übersicht · Plan · Rezepte · Einkauf · Mehr. Der **Coach** ist ein runder, mittig über der Leiste schwebender Button (56 px, Waldgrün, Ring in Cremefarbe, dezenter Schatten, eigenes Sprechblasen-Funken-Icon `coach`); er öffnet den Chat als Vollbild mit Zurück-Pfeil und blendet sich bei geöffnetem Chat und bei Tastatureingabe aus. Seiten haben unten `pb-40`. Details: `docs/UX_KONZEPT_0.10.md`.
Alle Ziele ≥ 44 px; Beschriftung 10,5 px; Leiste deckend (`bg-paper`). Kategorie-Symbole sind Linien-Icons (`CatIcon`), keine Emojis. Erklärungen stehen hinter `InfoTip` statt als Dauertext.

## Bilder
**Rezeptfotos (0.9.4):** ausschließlich Fotos mit nachweisbarer kommerzieller Nutzungslizenz (CC0/gemeinfrei, CC BY, CC BY-SA) von Wikimedia Commons; Stand: **15 von 115 Rezepten**. Rezepte ohne geprüftes Foto zeigen weiter Farbkachel + Zutaten-Symbole (kein erfundenes Bild). Ablauf, Quellen, Lizenzprüfung und vollständige Zuordnung: `docs/BILDKONZEPT_LIZENZEN.md`, Nachweise je Bild: `docs/BILDNACHWEISE.md` (auch in der App unter Mehr → Bildnachweise).

## Geprüfte Design-Skills (Stand 2026-12-07)
| Skill | Gelesen | Entscheidung |
|---|---|---|
| anthropics/skills – `frontend-design` | SKILL.md | Prinzipien angewendet (Typografie als Persönlichkeit, Material-/Domänenbezug, Zurückhaltung bei Bewegung, Selbstkritik per Screenshot). **Nicht installiert**: Der Skill ist Allgemeinwissen ohne Projektbezug; Regeln stehen hier. |
| nextlevelbuilder/ui-ux-pro-max-skill | SKILL.md, README | Checkliste (Barrierefreiheit, Touch ≥ 44 px, kein horizontales Scrollen, SVG statt Emoji als Symbole, Navigation) als Prüfmaßstab genutzt; Abweichungen: Emoji als Zutat-Illustration, 6 Tabs (siehe oben). **Nicht installiert** (bringt ein umfangreiches Daten-/Skriptpaket mit). |
| pbakaus/impeccable | README | Nur der Detektor `npx impeccable detect` auf `src/pages`, `src/ui`, `App.tsx`, `ChatPanel.tsx` ausgeführt: 0 Befunde (reine Muster-Regeln für TSX; Regeln für Kontrast/Textgröße laufen nur gegen eine gerenderte Seite und wurden nicht ausgeführt). **Nicht installiert**: Der Installer richtet Hooks ein, die außerhalb der Modellfreigabe laufen, lädt Binärdateien nach und kann Telemetrie senden – das ist für diese Umgebung eine Sicherheitsentscheidung, die beim Nutzer liegt. |
Es wurden keine Agenten, Skills, Hooks oder Commands hinzugefügt.

## Verfeinerung 0.9.3 (nach Screenshots vom S23 Ultra)
- **Planhinweise:** keine große rote Karte mehr. `src/ui/PlanStatus.tsx`: kleines Statussymbol (44 px, mit Anzahl) auf Übersicht und Plan; Antippen öffnet einen Dialog mit Hinweis, **Ursache** (gemessene Werte) und **Handlungsmöglichkeiten**. Alle `PlanIssue`s bleiben erhalten (Plan-Qualitätskarte unverändert).
- **Schnellaktionen:** kompakte Zeilenkacheln (≈ 56 px, Icon 32 px, Kurzbeschreibung).
- **Unverträglichkeiten:** Akkordeon-Zeile mit Anzahl; Einzelwerte mit Typ (Allergie/Unverträglichkeit) nach dem Öffnen.
- **Navigation:** Ursache der Doppelmarkierung war ein dauerhaft gefüllter Hintergrund des Berater-Tabs im Ruhezustand. Jetzt nur der aktive Bereich.
- **Rezeptbilder:** lizenzierte Fotos, wo geprüft vorhanden (15/91, `src/data/recipeImages.ts`); sonst Fallback ohne erfundene Gerichtsbilder. `src/ui/foodVisual.ts` zeigt Symbole der **tatsächlichen mengenmäßig größten Zutaten** (bis zu 3) mit Zutatennamen als Beschriftung.
- **Plan:** Rezeptnamen laufen über mehrere Zeilen (kein Abschneiden), Aktionen in eigener Zeile (44 px), Portionshinweis „empfohlen 0,75–1,5×“ bei Abweichung.
- **Berater:** Verbindungsstatus als kleiner Chip mit Statuspunkt; Details (Modus, Cloud/lokal, Ursache, Fallback) beim Antippen.

### Fachliche Ursache: „2,00× Portion“ und Kalorienabweichung
Kein Darstellungsfehler. Der Planer (`src/domain/planner.ts`) begrenzt Portionsfaktoren hart auf 0,5–1,7× (Ausnahmebereich 1,5–1,7× wird gekennzeichnet) (`FACTOR_MAX`, zusätzlich Höchstmengen je Zutat in `plausibility.ts`); 0,75–1,5× ist nur der bevorzugte Bereich (weiche Strafe). Bei hohem Kalorienziel (Beispiel 4.000 kcal, 3 Mahlzeiten) liefern die Rezepte bei 1× nur ≈ 1.560 kcal/Tag; nötig wären ≈ 2,6×. Der Planer deckelt bei 1,7× (bis 0.9.6: 2,0×); bei 3 Mahlzeiten bleibt das Ziel dann stärker unerreicht – Abhilfe: 5 Mahlzeiten inkl. Snacks (4.000 kcal werden so mit ≤ 0,5 % Abweichung erreicht; Messwerte siehe `IMPLEMENTATION_STATUS.md`, die älteren Prozentangaben stammen aus dem 2,0×-Stand). Der Hinweis zeigt dies jetzt mit Zahlen (`PlanIssue.detail`) und Abhilfen (mehr Mahlzeiten, Ziel prüfen, eigene Rezepte). Test: `src/domain/planIssues.test.ts`. Die Planlogik selbst wurde **nicht** geändert.

## UI/UX-Optimierung 0.9.6 (visuelle Produktreife)
- **Ursache für „zu große“ Beschriftungen:** ein unlayered `button { font: inherit }` überschrieb in Tailwind v4 alle `text-*`/`font-*`-Utilities auf Buttons (Nav-Labels waren 16 px). Jetzt in `@layer base` – Utilities greifen wieder.
- **Übersicht:** Tagesfortschritt kompakt (Ring 112 px neben den Makrobalken, Prozent per `aria-label`).
- **Plan:** Mahlzeitenkarte kompakt – Name vollständig lesbar (Umbruch statt Abschneiden), Portionsangabe neben dem kcal-Chip, drei 44-px-Aktionen in einer Zeile.
- **Rezepte ohne Foto:** ruhige Icon-Kachel mit Zutatennamen statt Emoji-Collage; Fotos nur mit geprüfter Lizenz.
- **Einkauf:** einzeilige Eingabe (Produkt, Menge, Plus-Button), engere Listenzeilen.
- **Berater:** kompakte Einwilligungs- und Intro-Karten, Vorschläge als Chips, einzeiliger, wachsender Eingabebereich, Mikrofon als Icon.
- **Nicht geändert:** Action Engine, Nutrition Engine, Datenmodelle, Provider, Navigation (sechs Tabs, keine zusätzliche Leiste).
- **Prüfung:** Unit-Tests, E2E (app/redesign inkl. neuer Layout-Prüfungen/actions/ai/android) und Screenshots in Cloud-Chromium (412×915). **Echter S23-Ultra-Test: offen.**

## Feinschliff 0.9.8
- **Plan-Karte:** Zeile 1 kcal-Chip + „n× Portion“ (nowrap), rechts drei 44-px-Buttons; Hinweise (Ausnahme über 1,5×, manuell über Planergrenze 1,7×, kleine Portion, Einstellungsverletzung) als eigene Badge-Zeile darunter – nichts überlagert sich (e2e prüft 360 und 412 px).
- **Portionsregeln:** bevorzugt 0,75–1,5×, Ausnahme bis 1,7× gekennzeichnet; manuell gesetzte Werte über 1,7× erzeugen eine Planwarnung (`analyzePlan`) und rote Kennzeichnung – nie still regulär.
- **Berater:** Status („Lokal · keine Datenübertragung“ / „Cloud · Anbieter“) vollständig sichtbar (Avatar erst ab 440 px, Text umbrechbar). Container endet exakt über der Navigation, kein durchscheinender Seiteninhalt; Layout bleibt beim Tippen stabil (kein Sprung des Senden-Buttons).
- **Rezepte:** inkompatible Karten gedimmt, Grund als kleine Info-Zeile; Detailansicht zeigt den vollständigen Grund als Hinweis.
- **Übersicht/Mehr:** Schnellaktionen niedriger (48 px), Mehr-Untertitel einzeilig, Kopfkarte kompakter.
- **Prüfung:** Cloud-Chromium 412×915 (Screenshots `/tmp/screens/step4` → `r4`), kein echter S23-Test (**offen**).

## Offene Punkte und Grenzen (Stand 0.9.3-test)
- Fotos nur für 15 von 115 Rezepten (Rest: Symbole der Hauptzutaten); gemischte Listen sind bewusst in Kauf genommen, bis weitere Fotos lizenziert geprüft sind.
- Kühlschrank: nur manuelle Erfassung; keine Kamera-/Bilderkennung.
- Sechs statt höchstens fünf Navigationspunkte (bewusste Abweichung, Berater als eigener Tab).
- Kühlschrank-Abgleich „Fehlendes auf die Einkaufsliste“ überspringt Zutaten, die schon auf der Liste stehen (manuell oder aus dem Plan); Mengen werden nicht verrechnet.
- Dialoge (`Sheet`): Fokus-Trap und Fokus-Rückgabe (e2e geprüft). Kontraste rechnerisch geprüft (WCAG AA ≥ 4,5:1); Warn- und Mutedfarbe dafür abgedunkelt.
- Nicht auf dem echten S23 Ultra getestet; echte OpenAI/Anthropic-Aufrufe nicht ausgeführt (nur Test-Anbieter).
- Pantry-Inhalt geht an die KI nur mit Freigabe „Einkaufsliste und Kühlschrank-Inhalt“.

## Berater-Betriebszustände (0.9.9)
Drei getrennte, nie vermischte Zustände (Quelle: `deriveAiMode` in `src/ai/mode.ts`):
- **Lokal** (Punkt olivgrün, „Lokal · keine Datenübertragung“): bewusst – KI-Nutzung nicht bestätigt oder in den Einstellungen aus. Kein Fehler.
- **Cloud** (Punkt grün, „Cloud · Anbieter“): Einwilligung, Backend erreichbar, Schlüssel + Modell vorhanden, Limit nicht erreicht.
- **Fehler** (Punkt/Text rot, „Cloud-KI nicht verfügbar · Grund“, Banner mit „Prüfen“): Einwilligung vorhanden, aber Backend/Anbieter nicht nutzbar. Der lokale Berater antwortet als Ersatz und sagt das in der Antwort.
Persönliche Angaben (z. B. bevorzugte Öle) erzeugen eine Bestätigungskarte; erst „Bestätigen“ speichert (mit Änderungsprotokoll und Rückgängig).


## Dark-Look 0.13.0 (Vorbild: MCI-Screenshots des Auftraggebers)
- Richtung: nahezu schwarzer Hintergrund (#0b0b0c), dunkle Karten (#161719, Radius 1,5 rem), weißer Text, kräftige geometrische Sans-Serif (**Montserrat Variable**, npm `@fontsource-variable/montserrat`, offline gebündelt; ersetzt Source Serif 4), Primärbutton als weiße Pille mit schwarzem Text, Akzent leuchtendes Grün (#35e07a) für Fortschritt, Navigation und Auswahl.
- Makrofarben wie im Vorbild: Eiweiß Orange (#ff7a2f), Kohlenhydrate Violett (#a66bff), Fett Türkis (#19b5c4); Warnung Gelb (#ffb020), Fehler Koralle (#ff6b5e).
- Umsetzung über Design-Tokens (`src/index.css` `@theme`) – Token-Namen (cream/paper/forest/…) blieben, nur die Werte wechselten; Komponentenlogik, Action Engine und Nutrition Engine unverändert. Eingabefelder `bg-field`. Nur Dunkelmodus (kein Hell-Modus).
- Geprüft per Cloud-Chromium-Screenshots (412×915) und Tests; Prüfung auf dem echten S23: offen.
- **App-Icon (0.13.12):** Blatt-Logo der App (#35e07a / #1fa355) auf dunklem Verlauf (#1d1f23 → #0b0b0c); Startbildschirm dunkel statt Creme; einfarbige Ebene für Androids Themen-Symbole. Erzeugung: `node scripts/make-icons.cjs && python3 scripts/android-assets.py`.
