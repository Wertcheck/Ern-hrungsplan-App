# UX-Konzept 0.10 – Ganzheitliches Mobile-Redesign

Stand: 2026-12-08. Ziel: ruhige, hochwertige Oberfläche für das Galaxy S23 Ultra (412 × 915 dp), Referenz sind die sechs früheren Designentwürfe (Creme-Flächen, Waldgrün, Serifen-Überschriften, Linien-Icons).

## Navigation
- Untere Leiste (5): **Übersicht · Plan · Rezepte · Einkauf · Mehr**. „Mehr“ führt zu Kühlschrank, Fortschritt, Lebensmittel, Profil/Ernährung, KI/Server, Daten.
- **Coach** ist kein Tab mehr, sondern ein runder, mittig über der Leiste schwebender Button (56 dp, Waldgrün, dezenter Schatten, Ring in Cremefarbe). Tipp öffnet die Chat-Ansicht als Vollbild (Zurück-Pfeil oben). Der Button liegt über der Leiste (Safe-Area berücksichtigt), blendet sich bei geöffnetem Chat und bei Tastatureingabe aus; Seiten haben unten genug Abstand (`pb-40`).
- Desktop: Seitenleiste unverändert; Coach-Button unten rechts, Chat als Seitenpanel.
- Symbol: eigenes „Coach“-Icon (Sprechblase mit Funken) ersetzt den Roboter. Alle Icons sind Linien-Icons aus `src/ui/Icon.tsx`.
- Der Eingabebereich des Coach hat Platz für eine spätere Mikrofon-Aktion (bestehende Push-to-talk-Funktion bleibt; keine neue Sprachfunktion).

## Textreduktion
- Dauerhafte Erklärtexte und Untertitel entfallen; Hinweise stehen kurz oder hinter einem Info-Symbol (`InfoTip`, nur bei Bedarf sichtbar).
- Sicherheits-, Datenschutz- und Fachhinweise (Allergien, keine medizinische Beratung, KI-Datenübertragung) bleiben vollständig vorhanden, teils kompakter.

## Visuelle Regeln
- Flächen: Creme/Papier, Primärfarbe Waldgrün, Serifen für Überschriften und große Zahlen, Sans für Inhalte.
- Karten kompakt, wenig Schatten, keine Dekoanimation. Mindest-Touchziel 44 dp.
- Keine Emojis als Icons in neuen Bereichen; Rezeptbilder nur mit geprüfter Lizenz, sonst einheitliches Zutaten-/Topf-Icon.

## Abgrenzung
Keine Änderung an Domain-/Nährwertlogik, Action Engine, Einwilligungen, Cloud-KI oder Server. Echte Geräte-Screenshots stehen nicht zur Verfügung; Visual-QA erfolgt per Playwright (412 × 915 @2×, Desktop 1280 × 800).
