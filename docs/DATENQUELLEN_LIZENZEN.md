# Nährwertquellen, Datenherkunft und Lizenzen

Stand: 2026-12-07. Was hier als „gelesen“ steht, wurde an diesem Tag auf den offiziellen Seiten nachgesehen. **Keine Rechtsberatung**; für eine kommerzielle Veröffentlichung sollte ein Jurist die Bedingungen prüfen.

| Quelle | Rolle | Lizenz (offizielle Angabe) | Pflichten | Stand in der App |
|---|---|---|---|---|
| **BLS 4.0** (Max Rubner-Institut) | primäre deutsche Quelle | CC BY 4.0 (siehe `BLS_INTEGRATION.md`, beim Import dokumentiert) | Quellenangabe (DOI 10.25826/Data20251217-134202-0, MRI 2025), Änderungen kenntlich machen | **integriert** (99 Standardlebensmittel, 7.140 durchsuchbar, Herkunft je Lebensmittel) |
| **USDA FoodData Central** | ergänzend | „Public domain … CC0 1.0 Universal; no permission needed“; Zitierung erbeten (fdc.nal.usda.gov, gelesen 2026-12-07) | keine zwingenden; Quellenangabe empfohlen; API-Schlüssel + Rate-Limit (Seite „API Guide“) | **nicht integriert** (frühere Zugriffe blockiert; 9 Lebensmittel bleiben „Richtwert“) |
| **Open Food Facts** | Marken-/Barcode-Produkte | Datenbank **ODbL**, Inhalte **DbCL 1.0**, Produktbilder **CC BY-SA** (world.openfoodfacts.org/terms-of-use, gelesen 2026-12-07); „Nutzung auch kommerziell erlaubt, unter Bedingungen: Namensnennung und Weitergabe abgeleiteter Werke unter gleichen Bedingungen“ | Quellenangabe; **Share-Alike** für abgeleitete Datenbanken (ODbL); API verlangt einen eigenen `User-Agent` im Format `AppName/Version (Kontakt)`; Lesezugriff ohne Anmeldung, Rate-Limits laut API-Doku (openfoodfacts.github.io/openfoodfacts-server/api) | **nicht integriert** (bewusst, siehe unten) |

## Datenherkunft in der App
Jedes Lebensmittel trägt Quelle und Datenqualität (z. B. „BLS 4.0“, „Richtwert (nicht verifiziert)“). Die Planung rechnet ausschließlich mit diesen gespeicherten Werten; die KI darf keine Nährwerte festlegen oder ändern (Aktionen `add_food`/`update_recipe` sind für die KI gesperrt, die Engine lehnt unbekannte Lebensmittel ab). Eigene Lebensmittel muss der Nutzer selbst mit Werten pro 100 g angeben („vom Nutzer angegeben“).

## Warum Open Food Facts noch nicht integriert ist (Entscheidung nötig)
1. **Share-Alike (ODbL):** Würden OFF-Produkte in einen eigenen, weitergegebenen Datenbestand übernommen, wäre das möglicherweise eine „abgeleitete Datenbank“ mit Pflicht zur Weitergabe unter ODbL. Bei Abruf **nur zur Anzeige/Nutzung durch den einzelnen Nutzer** (kein Weiterverteilen des Bestands) ist das Risiko geringer – das ist eine rechtliche Einschätzung, die ich nicht abschließend treffen kann.
2. **Technik:** Barcode-Scan braucht Kamera-Berechtigung und einen Scanner (Web: `BarcodeDetector` in Chrome/WebView nicht überall verfügbar; nativ: Plugin, Eignung zu prüfen) und einen Server-Abruf (am besten über das eigene Backend mit eigenem User-Agent, Zwischenspeicher und Rate-Limit).
3. **Datenqualität:** OFF-Werte sind Nutzer-/Herstellerangaben und teils unvollständig; sie müssten als „nicht verifiziert“ gekennzeichnet und bei fehlenden Makros abgelehnt werden (keine Schätzung).
**Vorschlag:** Abruf pro Produkt on demand über das Backend, Anzeige mit Quellenangabe + Link, Übernahme nur durch den Nutzer als *eigenes Lebensmittel* mit Vermerk „Quelle: Open Food Facts (ODbL)“, kein Massenimport. Umsetzung nach deiner Entscheidung zur Lizenzfrage.

## USDA
Integration möglich (CC0, API-Schlüssel nötig; Rate-Limit beachten). Für die deutsche Küche bleibt BLS vorrangig; USDA nur für Lücken (z. B. exotische Zutaten) mit Kennzeichnung „USDA FoodData Central (CC0)“. Noch nicht umgesetzt.
