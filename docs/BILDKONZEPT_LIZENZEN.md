# Bildkonzept und Lizenznachweise (Rezeptfotos)

Stand: 2026-12-07 · Version 0.9.4-test. **Produktentscheidung:** James Nutrition zeigt ausschließlich Food-Fotos mit nachweisbarer kommerzieller Nutzungslizenz; keine kostenpflichtigen Bilddienste, keine erzeugten oder erfundenen Gerichtsbilder.

## Quelle und Lizenzregeln
- **Quelle:** Wikimedia Commons (Metadaten über die öffentliche API: Lizenz, Urheber, Beschreibung, Original-URL).
- **Erlaubt (Allowlist im Build-Skript):** CC0, Public Domain / PDM, CC BY 2.0–4.0, CC BY-SA 2.0–4.0. **Ausgeschlossen:** NC, ND, unbekannte oder fehlende Lizenz, Dateien mit „Restrictions“-Vermerk (Marken, Persönlichkeitsrechte), fehlender Urheber bei Namensnennungspflicht, Bilder < 640 px.
- **Namensnennung:** im Rezept unter dem Foto (Urheber, Lizenz-Link, Quelle; bei „ähnlichem Gericht“ ausdrücklich so benannt) und gesammelt in der App unter Mehr → Bildnachweise sowie in `docs/BILDNACHWEISE.md`.
- **CC BY-SA:** Bedingungen gelten für das bearbeitete Foto (Namensnennung, Weitergabe unter gleicher Lizenz); der App-Code ist nicht betroffen, weil das Foto nur angezeigt, nicht in Code integriert wird. Eine rechtliche Prüfung für eine Veröffentlichung steht aus (Freigabe/Anwalt).
- **Fremde Marken, Wasserzeichen:** jedes Bild wurde visuell geprüft; Bilder mit Personen im Vordergrund, Logos oder Text wurden nicht gewählt.

## Technik
- Skript `scripts/images/build_recipe_images.py` (Eingabe `scripts/images/selection.json`; inkrementell, bricht bei unzulässiger Lizenz ab): lädt Bild (900 px), schneidet auf 720×450 (16:10, Hero) und 192×192 (Thumbnail) zu, speichert WebP (Hero ≤ 85 KB), hält SHA-256 des Originals fest.
- Ausgabe: `public/img/recipes/<id>.webp` / `<id>-t.webp`, Manifest `src/data/recipeImages.ts` (generiert), `docs/BILDNACHWEISE.md`. Die Zuordnung Rezept → Foto steht in `selection.json` (Rezept-ID, Commons-Datei, Passung exakt/ähnlich, Alt-Text, Zuschnitt-Fokus).
- App: `src/ui/RecipePhoto.tsx` (lazy, async decoding, feste Größe gegen Layoutsprünge, Fallback auf Zutaten-Symbole bei fehlendem/ladefehlerhaftem Bild), `PhotoCredit` unter dem Foto.
- Test `src/data/recipeImages.test.ts`: jede Zuordnung braucht erlaubte Lizenz, Commons-Seite, Original-URL, Urheber (bei Pflicht), Prüfsumme, Datum, Alt-Text, vorhandene Dateien in Größenbudget und Eintrag in `docs/BILDNACHWEISE.md`.
- Service Worker: Bilder werden beim ersten Aufruf zur Laufzeit gecacht; in der APK liegen sie lokal im Paket.

## Abdeckung (Stand 0.9.4-test)
19 von 91 Rezepten haben ein geprüftes Foto. **Gründe für die Lücke:** (1) Wikimedia drosselt den Zugriff aus dieser Cloud-Umgebung stark (HTTP 429, etwa eine Anfrage alle 1–2 Minuten) – nur 48 von 91 Suchen liefen durch; (2) für viele Rezepte gibt es auf Commons kein Foto, das zum Gericht passt (z. B. Frittata, Tofu-Rührei, Rote-Bete-Salat): solche Rezepte bekommen kein Ersatzbild. Weitere Bilder: Suche in `scripts/images` ergänzen (Suchbegriffe je Rezept), Kandidaten visuell prüfen, Eintrag in `selection.json`, Skript ausführen, Tests laufen lassen.

## Zuordnung (Passung)
Die vollständige Liste (Rezept, Passung, Urheber, Lizenz, Quelle) steht in `docs/BILDNACHWEISE.md`. „Ähnlich“ bedeutet: gleiches Gericht in anderer Zubereitung/Garnitur (z. B. Haferbrei mit Apfel und Mandeln), das Rezept wird dort als „ähnliches Gericht“ gekennzeichnet.
