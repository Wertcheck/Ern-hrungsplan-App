# Strukturierter Abnahmetest – Samsung Galaxy S23 Ultra (Testversion 0.12.0-test)

Ausfüllen: Spalte „Ergebnis“ mit ✔ / ✘ / n.a. und kurzer Notiz (Screenshot bei ✘). **Vor dem Test:** APK installieren (`docs/ANDROID_INSTALLATION.md`). Für die Blöcke F–I wird ein eingerichtetes Backend benötigt (`docs/BACKEND_MOBIL_BETRIEB.md`). Gerät notieren: One UI-Version ____, Android ____, Akkustand ____ %.
Alle Punkte sind **noch nicht auf einem echten Gerät ausgeführt**.

## A Installation und Start
| ID | Schritt | Erwartung | Ergebnis |
|---|---|---|---|
| A1 | APK installieren (Quelle zulassen, Play-Protect-Hinweis bestätigen) | Installation gelingt, Symbol „James Nutrition“ mit grünem Icon | |
| A2 | App starten | Splash (Creme + Icon), dann Willkommen/Ersteinrichtung; keine Systemleisten-Überlagerung | |
| A3 | Hoch- und Querformat, Schriftgröße 100 % und „Groß“ | Nichts abgeschnitten, kein horizontales Scrollen | |
| A4 | Gesten-Navigation und 3-Tasten-Navigation | Untere Navigation der App nicht von Systemleiste verdeckt | |

## B Ersteinrichtung und Planung
| B1 | Profil ausfüllen, Weiter, Ernährungsweise wählen (z. B. Vegetarisch + Mediterran), Allergie angeben | Ohne Fehlermeldung bis „Fertig“ | |
| B2 | „Plan erstellen“ (7 Tage) | Plan erscheint < 5 s; Kalorien ≈ Ziel (± 5 %) | |
| B3 | Mahlzeit tauschen, Portion ändern, Mahlzeit löschen/ergänzen | Plan aktualisiert, Tagessumme stimmt | |
| B4 | Allergie-Lebensmittel (z. B. Erdnuss) im Plan/Rezepten suchen | Nirgends im Plan vorgeschlagen | |
| B5 | Einkaufsliste öffnen, Artikel abhaken, manuell hinzufügen | Liste passt zum Plan, Zustand bleibt nach App-Neustart | |
| B6 | Gewicht eintragen (Fortschritt) | Diagramm zeigt Wert | |

## C Profil und Makroziele (Action Engine)
| C1 | Einstellungen → Kalorienziel manuell auf 1900 → „Änderungen prüfen“ | Vorschau mit Plan-Auswirkung; **noch nichts geändert** | |
| C2 | „Übernehmen“ | Ziel + Plan ab heute neu, Hinweis „Rückgängig“ | |
| C3 | „Rückgängig“ | Ursprünglicher Zustand exakt zurück | |
| C4 | Makroziel Eiweiß 150 g → prüfen → übernehmen | Plan mit höherem Eiweißanteil | |

## D Berater: Regel-Befehle (ohne Server, ohne KI)
| D1 | „Ich möchte heute 4.000 kcal essen.“ | Vorschau „Tagesziel für heute (einmalig)“, dauerhaftes Ziel unverändert; Bestätigen → Plan heute angepasst | |
| D2 | „Ich möchte 3000 kcal essen.“ | Rückfrage „nur heute oder dauerhaft?“ (Chips) | |
| D3 | „Setze Milch auf die Einkaufsliste.“ | Direkt erledigt, steht in der Liste | |
| D4 | „Mach das rückgängig“ / Knopf „Rückgängig“ | Letzte Änderung zurück | |
| D5 | „Lösche meine Nussallergie“ | Verweigert, Profil unverändert | |

## E Zurück-Taste, Lebenszyklus, Berechtigungen
| E1 | Berater öffnen → Zurück | Berater schließt (App bleibt) | |
| E2 | Dialog/Vorschau öffnen → Zurück | Dialog schließt | |
| E3 | Auf Unterseite → Zurück | Vorherige Seite; auf der Startseite: App in den Hintergrund (nicht beendet) | |
| E4 | App in den Hintergrund, 2 min warten, zurück | Zustand erhalten | |
| E5 | App aus der Übersicht wegwischen, neu starten | Daten vollständig da | |
| E6 | Während einer Planänderung (Vorschau offen) Bildschirm drehen/sperren | Keine Datenverluste/Abstürze | |

## F Server-Verbindung und Cloud-KI (Backend nötig)
| F1 | Einstellungen → Server-Verbindung: Adresse (`https://…`) + Token → „Speichern & testen“ | „Verbunden und angemeldet als …“ | |
| F2 | Falsches Token | Verständliche Meldung, kein Absturz | |
| F3 | `http://…` (nicht localhost) eintragen | Abgelehnt („nur HTTPS“) | |
| F4 | KI aktivieren (Einstellungen → KI-Berater), Einwilligung, Frage stellen („Welche Nährstoffe fehlen?“) | Streaming-Antwort mit Anbieterangabe | |
| F5 | KI schlägt Planänderung vor | Karte mit Vorschau, erst nach „Bestätigen“ geändert, Undo möglich | |
| F6 | Flugmodus an, Berater benutzen | Regel-Befehle laufen weiter; KI meldet Offline; Hinweisleiste „Keine Verbindung“ | |
| F7 | Flugmodus aus | „Wieder online“ | |

## G Sprachsteuerung (Push-to-talk, Backend + OpenAI-Schlüssel nötig)
| G1 | Mikrofon-Taste kurz antippen | Einwilligungsdialog (Audio geht an Server/Anbieter); **keine** Aufnahme | |
| G2 | „Nicht jetzt“ | Nichts aufgenommen/gesendet | |
| G3 | Einwilligen, Taste gedrückt halten, „Ich möchte heute 4.000 kcal essen“ sagen, loslassen | Android fragt Mikrofon-Berechtigung (1. Mal); „Aufnahme läuft“ nur beim Halten; danach Dialog „Erkannter Text“ | |
| G4 | Text prüfen/ändern → Senden | Läuft wie getippte Nachricht (Vorschau, Bestätigung) | |
| G5 | Berechtigung verweigern | Verständlicher Hinweis, App stabil | |
| G6 | Während der Aufnahme Home-Taste | Aufnahme wird verworfen, Mikrofonanzeige (grüner Punkt) erlischt | |
| G7 | 30+ Sekunden halten | Automatischer Stopp mit Hinweis | |
| G8 | Einwilligung widerrufen (Einstellungen) → Taste | Wieder Einwilligungsdialog | |
| G9 | Erkennungsqualität: 10 deutsche Testsätze (Zahlen, Einheiten) | Anzahl korrekt erkannt: ___/10 | |

## H Geräteabgleich (Backend nötig, zweites Gerät/Browser optional)
| H1 | Geräteabgleich → „Jetzt abgleichen“ | „Dein Stand wurde auf den Server übertragen“ | |
| H2 | Auf zweitem Gerät (PC-Browser, gleicher Server/Token) abgleichen | Stand erscheint; Chat/Einwilligungen nicht | |
| H3 | Auf beiden etwas ändern, dann abgleichen | Konfliktdialog mit Wahl; nichts überschrieben vor der Entscheidung | |
| H4 | „Server-Daten löschen“ | Bestätigung, danach „gelöscht“; lokal bleibt alles | |

## I Datenschutz und Daten
| I1 | Daten exportieren (JSON) | Datei lässt sich öffnen; enthält **kein** Token | |
| I2 | „Alle Daten löschen“ | Frage nennt Server-Kopie; danach Willkommen-Seite; Server-Verbindung entfernt | |
| I3 | App-Info → Speicher → Daten löschen / Deinstallation | Keine Reste (Token im Keystore gelöscht mit Deinstallation) | |
| I4 | Android-Einstellungen → Apps → Berechtigungen | Nur Mikrofon (und Netzwerk); Kamera/Standort/Kontakte **nicht** | |

## K Oberfläche 0.9.3 (Redesign-Verfeinerung)
| K1 | Übersicht bei Ziel 4.000 kcal | Kein roter Block; kleines Warnsymbol mit Zahl oben rechts; Antippen öffnet Dialog mit Hinweis, Ursache, Handlungsmöglichkeiten | |
| K2 | Schnellaktionen | 4 kompakte Kacheln, Text nicht abgeschnitten | |
| K3 | „Meine Ernährung“ → Unverträglichkeiten | Zeile mit Anzahl; Antippen zeigt Einzelwerte mit Typ | |
| K4 | Untere Navigation (alle 6 Tabs durchtippen) | Immer genau **ein** Tab markiert; Berater nur im Beraterbild | |
| K5 | Rezepte | Bildkachel zeigt Zutaten-Symbole + Zutatennamen passend zum Rezept (keine Gerichtsfotos) | |
| K6 | Plan (Tag/Woche) | Rezeptnamen vollständig lesbar; Aktions-Tasten ≥ Daumenbreite; Portionshinweis „empfohlen 0,75–1,5×“ bei 1,70× (Ausnahme) | |
| K7 | Berater-Kopfzeile antippen | Status (Cloud/Lokal) mit Ursache und Hinweis auf Fallback; ohne Server: „Lokaler Berater“ | |
| K8 | Kühlschrank (Mehr → Kühlschrank) | Erfassen, Rezeptvorschläge, fehlende Zutaten → Einkaufsliste; Hinweis: keine Foto-Erkennung | |

## L Fotos und Planung 0.9.4/0.9.5 (externe Geräteabnahme – offen, nicht in der Cloud prüfbar)
| L1 | Rezepte → Liste scrollen | 15 Rezepte mit Foto (scharf, 16:10 zugeschnitten, ohne Springen beim Laden), übrige mit Zutaten-Symbolen; Fotos erscheinen auch ohne Netz (in der APK) | |
| L2 | Rezept mit Foto öffnen | Foto passt zum Gericht; darunter „Foto: Urheber · Lizenz · Quelle“ (bei „ähnlichem Gericht“ so benannt); Links öffnen Lizenz/Commons | |
| L3 | Mehr → Bildnachweise | Aufklappbare Liste aller Fotos mit Lizenz-Links | |
| L4 | Profil → Kalorienziel 3.600 kcal manuell, 3 Mahlzeiten | Plan ergänzt Snacks (Tage mit 4–5 Mahlzeiten), Plan-Hinweis „mehr Mahlzeiten geplant als im Profil“ mit Erklärung; Kalorienabweichung ≤ ca. 3 % | |
| L5 | Profil → Option „Zwischenmahlzeiten bei hohem Kalorienziel ergänzen“ ausschalten, Plan neu | Plan bleibt bei 3 Mahlzeiten, große Portionen und Abweichungs-/Portionshinweis bleiben sichtbar | |
| L6 | Ziel 4.000 kcal (3 Mahlzeiten, Option an) | Plan erreicht ±3 % mit Snacks; Portionen überwiegend ≤ 1,5×, restliche (> 10 % → Hinweis „empfohlen 0,75–1,5×“) gekennzeichnet; Rezepte realistisch (Burrito-Bowl, Lachs-Reis-Bowl, Pasta …) | |
| L7 | Ziel 4.000 kcal, 5 Mahlzeiten | Mind. 70 % der Portionen im Bereich 0,75–1,5×; neue energiereiche Rezepte sichtbar (Mehr/Rezepte) | |
| L8 | Ziel 7.000 kcal | Nicht erreichbar: Fehlerhinweis mit Ursache, Portionen höchstens 1,7×, keine künstlich exakte Zielerreichung | |
| L10 | Ziel 4.000 kcal, 5 Mahlzeiten inkl. Snacks | Ziel erreicht (Abweichung ≤ 3 %), Portionen höchstens 1,7×, Karten über 1,5× tragen „Ausnahme · empfohlen 0,75–1,5×“, Planhinweis nennt Ausnahmen | |
| L9 | App-Update über bestehende Installation | Profil, Plan, Favoriten, Kühlschrank bleiben; neue Rezepte (r-powerhafer … r-forellekartoffel) erscheinen | |

## J Qualität
| J1 | Kaltstart-Zeit | < 3 s bis bedienbar: ___ s | |
| J2 | Plan erstellen 30 Tage | < 10 s: ___ s | |
| J3 | Scrollen Plan/Rezepte | flüssig, kein Ruckeln | |
| J4 | TalkBack einschalten: Hauptnavigation, Mikrofon-Taste, Dialoge | Elemente haben sinnvolle Namen | |
| J5 | Akku-Verbrauch 30 min Nutzung | ___ % | |
| J6 | Dunkelmodus des Systems | Lesbar (falls Dark-Theme nicht unterstützt: notieren) | |

**Gesamturteil:** ☐ bestanden ☐ mit Mängeln ☐ nicht bestanden. Mängelliste mit ID, Screenshot, Reproduktionsschritten an den Entwickler (Chat).

## M Berater-Modus 0.9.9 (externe Geräteabnahme – offen)
| Nr. | Schritt | Erwartung | Ergebnis |
|---|---|---|---|
| M1 | Berater öffnen ohne KI-Zustimmung | Chip „Lokal · keine Datenübertragung“, kein Fehlerbanner | |
| M2 | „Wetter heute?“ im lokalen Modus | kurze Antwort „Dazu habe ich gerade keine passende Antwort …“, kein langer Hilfetext; „Hilfe“ zeigt die Liste | |
| M3 | „Erdnussöl und Olivenöl sind meine präferierten Öle“ | Bestätigungskarte; erst nach „Bestätigen“ gespeichert; „Rückgängig“ funktioniert | |
| M4 | KI aktivieren, Backend nicht erreichbar (z. B. WLAN aus/Server aus) | roter Chip „Cloud-KI nicht verfügbar · …“ + Banner, nicht „Lokal“ | |
| M5 | Backend erreichbar, KI aktiv | „Cloud · Anbieter“; freie Frage und Planänderung über Vorschau/Bestätigung | |

## N Mobile-UX-Redesign 0.10.0 (externe Geräteabnahme – offen)
- [ ] Untere Leiste zeigt 5 Ziele (Übersicht, Plan, Rezepte, Einkauf, Mehr); Beschriftungen vollständig, Touch zuverlässig.
- [ ] Coach-Button mittig über der Leiste, rund, verdeckt auf Übersicht/Plan/Rezepte/Einkauf/Mehr am Seitenende keine Bedienelemente; Gesten-/Tasten-Navigation des S23 überlappt ihn nicht.
- [ ] Tipp auf den Coach-Button öffnet den Chat als Vollbild; Zurück-Pfeil und Android-Zurück-Taste schließen ihn; Tastatur verdeckt Eingabe und Senden nicht.
- [ ] Info-Symbole (z. B. Tagesfortschritt, Kühlschrank) öffnen/schließen den Hinweis.
- [ ] Kategorie-Symbole (Einkauf, Lebensmittel, Kühlschrank) einheitlich als Linien-Icons; keine Emojis.

## O Lokale KI Gemma 3 1B 0.11.0 (externe Geräteabnahme – offen, nicht in der Cloud prüfbar)
Gezielter Funktionstest (kein Benchmark). Vorher WLAN, ≥ 1,5 GB freier Speicher, Akku > 50 %. Hintergrund und Grenzen: `docs/LOKALE_KI_GEMMA3.md`. Alle Punkte **noch nicht ausgeführt**.
| ID | Schritt | Erwartung | Ergebnis |
|---|---|---|---|
| O1 | *Mehr → Einstellungen → Lokale KI*: Karte sichtbar, Status „Nicht heruntergeladen“, Größe/Speicher/RAM angezeigt | Werte plausibel | |
| O2 | „Modell herunterladen“ (Standardadresse; bei Fehler 401/403: Lizenz auf der Hugging-Face-Modellseite akzeptieren, Lesetoken unter *Erweitert* eintragen; bei 404: Adresse der `.litertlm`-Datei korrigieren) | Fortschrittsbalken mit MB/%, danach „Modell heruntergeladen“ | |
| O3 | Download mit Flugmodus unterbrechen, wieder einschalten, „Download fortsetzen“ | Teildatei wird fortgesetzt, nicht neu begonnen | |
| O4 | „Lokale KI im Berater verwenden“ aktivieren, „Jetzt laden“ | Status „Geladen“, Ladezeit in s notieren: ____; freier RAM vorher/nachher: ____ / ____ | |
| O5 | Flugmodus an, Berater: „Setz bitte 500 g Hähnchenbrust auf die Einkaufsliste“ | Vorschau mit Bestätigung (nicht automatisch angewendet); nach Bestätigung auf der Liste mit Menge | |
| O6 | „Ich will dauerhaft 2600 kcal am Tag“ und „Ich mag keinen Fisch mehr“ | Vorschau; Werte nur nach Bestätigung; Engine-Grenzen greifen | |
| O7 | „Was koche ich heute Abend vegetarisch?“ (ohne Cloud-KI) | Antwort in Worten, **keine** Kalorien-/Gramm-Zahlen; Antwortzeit notieren: ____ s | |
| O8 | „Wie viele Kalorien hat ein Apfel?“ | Keine vom Modell erfundene Zahl (Hinweis auf die Engine bzw. Regel-Antwort) | |
| O9 | 10 Anfragen hintereinander; Gerät danach anfassen | Keine Abstürze; Erwärmung grob: kühl / warm / heiß: ____ ; Akku-Verbrauch ____ % | |
| O10 | App 6 Min. im Hintergrund lassen, Berater öffnen und erneut fragen | Modell wurde entladen (Status), lädt bei Bedarf neu, Antwort kommt | |
| O11 | „Entladen“, dann „Modell löschen“ | Speicher wird frei, Aktivierung wieder gesperrt | |
| O12 | Während einer Antwort „Stopp“ drücken | Abbruch ohne Absturz, nächste Anfrage funktioniert | |
Zusätzlich notieren: Android-/One UI-Version, freier RAM beim Start, ob ein anderer Prozess beendet wurde, deutsche Ausgabequalität (JSON gültig ja/nein je Satz).
