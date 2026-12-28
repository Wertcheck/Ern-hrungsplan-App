# Bildkonzept und Lizenznachweise (Rezeptbilder)

Stand: 2026-12-28 · Version 0.13.14-test. **Nutzerentscheidung (ersetzt die frühere „nur Fotos“-Regel):** Jedes Rezept bekommt ein Bild; wo kein passendes, frei nutzbares Foto verfügbar ist, wird eines selbst gebaut.

## Abdeckung: 115 von 115 Rezepten
| Quelle | Anzahl | Skript | Manifest |
|---|---|---|---|
| Wikimedia Commons | 15 | `scripts/images/build_recipe_images.py` | `src/data/recipeImages.ts` |
| Flickr, CC BY 2.0, über den Datensatz „Open Images“ | 84 | `scripts/images/build_open_images.py` | `src/data/recipeImagesFlickr.ts` |
| Eigene 3D-Bilder (Blender) | 16 | `scripts/images/blender/render_recipes.py`, `scripts/images/build_own.py` | `src/data/recipeImagesOwn.ts` |
| Pexels | 0 | `scripts/images/ingest_pexels.py` | `src/data/recipeImagesPexels.ts` |

- **Auswahl Flickr:** rund 1.500 Kandidaten nach Titel gesucht, als Kontaktbögen angesehen, die Auswahl nochmals im Zuschnitt. Verworfen wurden Fotos, die der Ernährungsweise widersprechen (z. B. Speck im vegetarischen Salat, Wurst in der Gemüsenudel-Sauce). Fotos, die nicht genau das Rezept zeigen, heißen in der App „ähnliches Gericht“.
- **Offen vor einer Veröffentlichung:** Titel, Urheber und Lizenz stammen aus Open Images (Stand 2018). Die Flickr-Seiten waren aus der Entwicklungsumgebung nicht erreichbar; jede Lizenz dort einzeln bestätigen.
- **Eigene 3D-Bilder:** vollständig prozedural, ohne fremde Modelle, Texturen oder Fotos; in der App steht darunter „Eigenes 3D-Bild, kein Foto“. Neu rendern: `pip install bpy` (Python 3.13), `python scripts/images/blender/render_recipes.py <Ordner>`, danach `python3 scripts/images/build_own.py <Ordner>`.
- **Einheitliches Color Grading (`scripts/images/grade.py`):** Alle Bilder werden im Lab-Farbraum auf gemeinsame Zielwerte für Helligkeit, Kontrast und Sättigung zubewegt, dazu vorsichtiger Weißabgleich und leichte Randabdunklung; tiefe Schatten bleiben dunkel. Die drei Build-Skripte wenden es automatisch auf die unbearbeitete Quelle an. Die 15 Commons-Bilder wurden aus den WebP-Fassungen des Commits 8626e88 bearbeitet. Der Änderungshinweis („Farben angepasst“) steht in der App.
- **Pexels:** Die API lehnte den hinterlegten Schlüssel ab (HTTP 401), daher ungenutzt.
- Tests: `src/data/recipeImages.test.ts` (jedes Rezept genau ein Bild, Nachweise vollständig, Größenbudget, Kennzeichnung).

_Die folgenden Abschnitte beschreiben den Commons- und Pexels-Weg und seinen Stand vom 2026-12-07._

## Quelle und Lizenzregeln
- **Quelle:** Wikimedia Commons (Metadaten über die öffentliche API: Lizenz, Urheber, Beschreibung, Original-URL).
- **Erlaubt (Allowlist im Build-Skript):** CC0, Public Domain / PDM, CC BY 2.0–4.0, CC BY-SA 2.0–4.0. **Ausgeschlossen:** NC, ND, unbekannte oder fehlende Lizenz, Dateien mit „Restrictions“-Vermerk (Marken, Persönlichkeitsrechte), fehlender Urheber bei Namensnennungspflicht, Vorschaubilder < 640 px breit.
- **Namensnennung:** im Rezept unter dem Foto (Urheber, Lizenz-Link, Quelle; bei „ähnlichem Gericht“ ausdrücklich so benannt) und gesammelt in der App unter Mehr → Bildnachweise sowie in `docs/BILDNACHWEISE.md`.
- **CC BY-SA:** Bedingungen gelten für das bearbeitete Foto (Namensnennung, Weitergabe unter gleicher Lizenz); der App-Code ist nicht betroffen, weil das Foto nur angezeigt, nicht in Code integriert wird. Eine rechtliche Prüfung für eine Veröffentlichung steht aus (Freigabe/Anwalt).
- **Fremde Marken, Wasserzeichen:** jedes Bild wurde von mir visuell geprüft und vom unabhängigen Review (15 von 19 damaligen Dateien angesehen) nicht beanstandet; Bilder mit Personen im Vordergrund, Logos oder Text wurden nicht gewählt.

## Technik
- Skript `scripts/images/build_recipe_images.py` (Eingabe `scripts/images/selection.json`; inkrementell, bricht bei unzulässiger Lizenz ab): lädt Bild (900 px), schneidet auf 720×450 (16:10, Hero) und 192×192 (Thumbnail) zu, speichert WebP (Hero ≤ 85 KB), hält SHA-256 der geladenen 900-px-Vorschau fest; Platzhalter-Urheber („Unknown author“, „Miscellaneous contributor“) werden abgelehnt, verwaiste Bilddateien gelöscht.
- Ausgabe: `public/img/recipes/<id>.webp` / `<id>-t.webp`, Manifest `src/data/recipeImages.ts` (generiert), `docs/BILDNACHWEISE.md`. Die Zuordnung Rezept → Foto steht in `selection.json` (Rezept-ID, Commons-Datei, Passung exakt/ähnlich, Alt-Text, Zuschnitt-Fokus).
- App: `src/ui/RecipePhoto.tsx` (lazy, async decoding, feste Größe gegen Layoutsprünge, Fallback auf Zutaten-Symbole bei fehlendem/ladefehlerhaftem Bild), `PhotoCredit` unter dem Foto.
- Test `src/data/recipeImages.test.ts`: jede Zuordnung braucht erlaubte Lizenz, Commons-Seite, Original-URL, Urheber (bei Pflicht), Prüfsumme, Datum, Alt-Text, vorhandene Dateien in Größenbudget und Eintrag in `docs/BILDNACHWEISE.md`.
- Service Worker: Bilder werden beim ersten Aufruf zur Laufzeit gecacht; in der APK liegen sie lokal im Paket.

## Frühere Abdeckung (Stand 0.9.5-test)
15 von 115 Rezepten haben ein geprüftes Foto. **Gründe für die Lücke:** (1) Wikimedia drosselt den Zugriff aus dieser Cloud-Umgebung stark (HTTP 429, etwa eine Anfrage alle 1–2 Minuten) – nur 48 von 91 Suchen liefen durch; (2) für viele Rezepte gibt es auf Commons kein Foto, das zum Gericht passt (z. B. Frittata, Tofu-Rührei, Rote-Bete-Salat): solche Rezepte bekommen kein Ersatzbild. Weitere Bilder: Suche in `scripts/images` ergänzen (Suchbegriffe je Rezept), Kandidaten visuell prüfen, Eintrag in `selection.json`, Skript ausführen, Tests laufen lassen.

## Ergebnis der unabhängigen Prüfung und offene Risiken
- Der Review (separater Agent) fand formal keine unzulässige Lizenz, konnte aber wegen der Wikimedia-Drosselung (HTTP 429) keine Stichprobe abgleichen. **Nachgeholt (2026-12-07, eine gebündelte Commons-API-Abfrage):** für alle 15 Dateien stimmen Lizenz (`LicenseShortName`) und Urheber mit dem Manifest überein, das Feld `Restrictions` ist bei allen leer. Nicht geprüft bleibt die inhaltliche Richtigkeit der Commons-Lizenzangaben selbst (Commons-Hochlader) und die rechtliche Bewertung; die Prüfung der Commons-Seiten durch einen Menschen vor einer Veröffentlichung bleibt empfohlen.
- Aufgrund des Reviews entfernt: Smoothie-Bowl (Urheber nur „Miscellaneous contributor“), Garnelen-Pfanne (Urheber „Unknown author“, Public-Domain-Status nur schwach belegt), Spargel-Ei (Schinken auf dem Foto, Rezept nicht), Hähnchen-Quinoa (paniertes Schnitzel statt Hähnchen). Kichererbsensalat auf „ähnlich“ umgestellt (schwarze Bohnen).
- Namensnennung enthält jetzt Titel, Urheber, Lizenz-Link, Quelle und den Hinweis „zugeschnitten und verkleinert“ (Rezeptdetail und Mehr → Bildnachweise).
- Offen: rechtliche Prüfung CC BY-SA (10 der 15 Fotos), Verhalten externer Links in der Capacitor-App auf dem Gerät, Bild-Fallback offline vor dem ersten Aufruf zeigt die Namensnennung auch ohne Bild.

Die vollständige Liste (Rezept, Passung, Urheber, Lizenz, Quelle) steht in `docs/BILDNACHWEISE.md`. „Ähnlich“ bedeutet: gleiches Gericht in anderer Zubereitung/Garnitur (z. B. Haferbrei mit Apfel und Mandeln), das Rezept wird dort als „ähnliches Gericht“ gekennzeichnet.

## Pexels (bevorzugte Quelle, manueller Intake – ohne API, ohne Schlüssel)
Entscheidung: Pexels ist die bevorzugte Bildquelle; die Pexels-API wird **vorerst nicht** genutzt (kein Schlüssel angefordert). Fotos werden manuell ausgewählt und heruntergeladen:
1. Foto auf pexels.com auswählen und prüfen (passt zum Rezept, keine identifizierbaren Personen, keine Marken/Logos/Fremdwerke/Schrift, Pexels-Lizenzhinweis auf der Fotoseite).
2. Originaldatei in `scripts/images/pexels_originals/` ablegen (nicht im Repository) und einen Eintrag in `scripts/images/pexels_intake.json` anlegen: `recipeId`, `file`, `title`, `photoUrl` (Fotoseite), `sourceUrl` (images.pexels.com), `photographer`, `photographerUrl`, `retrieved`, `match`, `alt`, `focus` und `checks` (fünf Prüfpunkte, alle `true`).
3. `python3 scripts/images/ingest_pexels.py` → Prüfung, WebP-Zuschnitt (Hero 720×450, Thumbnail 192×192), `src/data/recipeImagesPexels.ts` und das Gesamtregister `docs/ASSET_LICENSES.md`. Fehlt ein Nachweis, wird der Eintrag abgelehnt und das Rezept bleibt ohne Foto.
4. `npm test` (Tests in `src/data/recipeImages.test.ts`) und Build.

**Stand (keine Rechtsberatung):** 0 Pexels-Fotos integriert – in der Cloud-Umgebung konnten keine Pexels-Fotoseiten geprüft werden (Fotoseiten sind nicht freigegeben und werden nicht automatisiert abgerufen; die API ist laut Entscheidung ausgeschlossen). Die 100 Rezepte ohne Foto bleiben bewusst ohne Foto (Zutaten-Symbole). Das Register `docs/ASSET_LICENSES.md` führt alle Fotos mit Quelle, Urheber, Lizenz, Foto-URL, Datei-URL, Abrufdatum und Prüfsumme sowie die Liste der Rezepte ohne Foto.
