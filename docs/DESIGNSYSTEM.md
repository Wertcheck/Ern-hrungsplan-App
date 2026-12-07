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
Sechs Ziele: Übersicht · Plan · **Berater** (mittig, hervorgehoben) · Rezepte · Einkauf · Mehr. Fortschritt, Kühlschrank, Meine Lebensmittel und alle Einstellungen liegen unter „Mehr“ bzw. als Schnellaktion auf der Übersicht. Der Berater öffnet über dem Inhalt, die Navigation bleibt sichtbar (der Berater-Tab ist aktiv); bei offener Tastatur im Berater wird die Navigation ausgeblendet (`body[data-typing]`). Es gibt keine zweite Navigation: ab 1024 px ersetzt eine Seitenleiste die untere Leiste. Einstellungen sind in vier Bereiche gegliedert: `#/einstellungen/profil|ernaehrung|server|daten`.
Abweichung von der Faustregel „Bottom-Navigation ≤ 5 Ziele“ (ui-ux-pro-max): bewusst sechs, wie auf der Einkaufs-Referenz; alle Ziele ≥ 44 px breit (≈ 68 px), Beschriftung 10,5 px.

## Bilder
Es sind **keine Food-Fotos** eingebunden (keine lizenzierten Bilder vorhanden, keine Erzeugung möglich). Rezepte und Mahlzeiten zeigen illustrative Farbkacheln mit Emoji der Hauptzutat. Echte Fotos erfordern eine Lizenzentscheidung (siehe `DATENQUELLEN_LIZENZEN.md`) und gehören zu einem späteren Paket.

## Geprüfte Design-Skills (Stand 2026-12-07)
| Skill | Gelesen | Entscheidung |
|---|---|---|
| anthropics/skills – `frontend-design` | SKILL.md | Prinzipien angewendet (Typografie als Persönlichkeit, Material-/Domänenbezug, Zurückhaltung bei Bewegung, Selbstkritik per Screenshot). **Nicht installiert**: Der Skill ist Allgemeinwissen ohne Projektbezug; Regeln stehen hier. |
| nextlevelbuilder/ui-ux-pro-max-skill | SKILL.md, README | Checkliste (Barrierefreiheit, Touch ≥ 44 px, kein horizontales Scrollen, SVG statt Emoji als Symbole, Navigation) als Prüfmaßstab genutzt; Abweichungen: Emoji als Zutat-Illustration, 6 Tabs (siehe oben). **Nicht installiert** (bringt ein umfangreiches Daten-/Skriptpaket mit). |
| pbakaus/impeccable | README | Nur der Detektor `npx impeccable detect` auf `src/pages`, `src/ui`, `App.tsx`, `ChatPanel.tsx` ausgeführt: 0 Befunde (reine Muster-Regeln für TSX; Regeln für Kontrast/Textgröße laufen nur gegen eine gerenderte Seite und wurden nicht ausgeführt). **Nicht installiert**: Der Installer richtet Hooks ein, die außerhalb der Modellfreigabe laufen, lädt Binärdateien nach und kann Telemetrie senden – das ist für diese Umgebung eine Sicherheitsentscheidung, die beim Nutzer liegt. |
Es wurden keine Agenten, Skills, Hooks oder Commands hinzugefügt.

## Offene Punkte und Grenzen (Stand 0.9.2-test)
- Keine echten Fotos (keine lizenzierten Bilder); Lebensmittel-/Rezeptkacheln sind illustrative Farbflächen mit Symbol.
- Kühlschrank: nur manuelle Erfassung; keine Kamera-/Bilderkennung.
- Sechs statt höchstens fünf Navigationspunkte (bewusste Abweichung, Berater als eigener Tab).
- Kühlschrank-Abgleich „Fehlendes auf die Einkaufsliste“ prüft nur manuelle Einträge, nicht die aus dem Plan berechneten Mengen (mögliche Doppelung).
- Nicht auf dem echten S23 Ultra getestet; echte OpenAI/Anthropic-Aufrufe nicht ausgeführt (nur Test-Anbieter).
- Pantry-Inhalt geht an die KI nur mit Freigabe „Einkaufsliste und Kühlschrank-Inhalt“.
