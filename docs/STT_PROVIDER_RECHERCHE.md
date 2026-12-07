# STT-Anbieter-Recherche (Sprachsteuerung)

Abrufdatum: 2026-12-07. Zweck: Wahl des Standardmodells fuer `POST /api/ai/transcribe` (Backend, OpenAI-SDK, serverseitiger Schluessel).

## Einschraenkung der Recherche (ehrlich)

`developers.openai.com` war aus der Entwicklungsumgebung **nicht direkt abrufbar** (WebFetch: Host nicht aufloesbar / nicht freigegeben).
Die Angaben stammen aus **Websuche-Zusammenfassungen**, die auf die offiziellen Seiten verweisen, nicht aus dem vollstaendigen
Seitentext. Vor dem Produktivbetrieb bitte die Quellen unten einmal direkt gegenpruefen. Nicht Belegtes ist als "ungeprueft" markiert.

## Ergebnisse

| Thema | Angabe | Beleg / Status |
|---|---|---|
| Empfohlenes Modell | `gpt-transcribe` (Guide empfiehlt es fuer Dateitranskription) | Speech-to-text-Guide (Suchzusammenfassung), https://developers.openai.com/api/docs/guides/speech-to-text |
| Abkuendigung | `whisper-1`, `gpt-4o-transcribe`, `gpt-4o-mini-transcribe`, `gpt-4o-transcribe-diarize` und `/v1/audio/translations` sind deprecated, **Abschaltung 2027-02-26** | Speech-to-text-Guide und https://developers.openai.com/api/docs/deprecations (Suchzusammenfassung); ein weiterer Treffer nennt `gpt-transcribe` als "deprecated" in der API-Referenz: widerspruechlich, **ungeprueft** |
| Dateigroesse | max. **25 MB** je Datei | Speech-to-text-Guide (Suchzusammenfassung) |
| Formate (Guide) | mp3, mp4, mpeg, mpga, m4a, wav, webm; die API-Referenz nennt zusaetzlich flac und ogg | Guide/API-Referenz https://developers.openai.com/api/docs/api-reference/audio (Suchzusammenfassung) |
| Antwortformat | fuer `gpt-4o-transcribe`/`-mini` nur `json`; das Backend setzt kein `response_format` (Standard) | API-Referenz (Suchzusammenfassung) |
| Preismodell | Abrechnung je Audiominute; **ungeprueft**: 0,0045 USD/Minute fuer `gpt-transcribe` (nur Drittquellen, z. B. models.litellm.ai, costgoat.com; Stand Nov./Dez. 2026). Kein Preis auf der offiziellen Seite verifiziert. | Drittquellen, **nicht belegt** |
| Datenverarbeitung/Retention | Allgemeine Aussage laut "Your data": API-Daten werden standardmaessig nicht zum Training genutzt (ausser Opt-in); Abuse-Monitoring-Aufbewahrung und Zero Data Retention werden dort geregelt. Audio-spezifische Zeilen der Endpunkttabelle konnten **nicht** bestaetigt werden. | https://developers.openai.com/api/docs/guides/your-data (Suchzusammenfassung), **audio-spezifisch ungeprueft** |
| Anthropic | Keine Audio-Eingabe in der Claude-API bekannt (nicht erneut geprueft); das Backend liefert fuer `provider=anthropic` 501 `stt_not_supported`. | Kenntnisstand, **nicht neu belegt** |

## Folgen fuer die Umsetzung

- `NUTRI_STT_MODEL` Standard `gpt-transcribe`; jederzeit per Umgebungsvariable aenderbar (Abschaltung der Altmodelle 2027-02-26 beachten).
- Backend-Limit 3 MB / ca. 30 s ist deutlich unter dem 25-MB-Anbieterlimit. Dauer wird nur bei WAV serverseitig bestimmt; sonst begrenzt die App die Aufnahme auf 30 s.
- Kosten: es ist **kein Preis hinterlegt**. Nur wenn `NUTRI_STT_PRICE_PER_MINUTE_USD` gesetzt ist und die Dauer bekannt ist (Anbieter-Usage `duration` oder WAV), wird `cost_usd` berechnet; sonst bleibt es `null` (unbekannt). Monatslimit greift nur auf bekannte Kosten.
- Datenschutz: Audio wird nur im Speicher verarbeitet und nie gespeichert/geloggt; es geht an OpenAI. Die Einwilligung (`transcribeWithConsent`) liegt im Frontend. Vor Produktivnutzung die Retention-Angaben (Audio-Endpunkt) offiziell klaeren.

## Offene Pruefpunkte

1. Offizielle Seiten (Guide, Modellseite `gpt-transcribe`, Pricing, Deprecations, Your data) direkt lesen und diese Tabelle aktualisieren.
2. Echter Test mit Schluessel auf dem Zielgeraet (nicht Teil dieser Arbeit; nur Mock/Fake getestet).

## Verifizierung gegen die offiziellen Seiten (2026-12-07)
Direkt gelesen (HTML der offiziellen Seiten, nicht Suchzusammenfassungen):
- **Speech-to-text-Guide** (developers.openai.com/api/docs/guides/speech-to-text): „Start with `gpt-transcribe`. This is the recommended model for transcribing recorded speech in its original language.“ Die Modelle `whisper-1`, `gpt-4o-transcribe`, `gpt-4o-mini-transcribe`, `gpt-4o-transcribe-diarize` und `/v1/audio/translations` sind **deprecated, Abschaltung am 26.02.2027**.
- **Dateigrenze und Formate:** „Files can be up to 25 MB. Supported input formats include flac, mp3, mp4, mpeg, mpga, m4a, ogg, wav, and webm.“
- **Offizielles Python-Beispiel** (Guide): `client.audio.transcriptions.create(model="gpt-transcribe", file=audio_file)` – nur `model` und `file`; ein `language`-Parameter ist für `gpt-transcribe` dort **nicht dokumentiert** → das Backend sendet ihn für dieses Modell nicht.
- **Preis** (developers.openai.com/api/docs/models/gpt-transcribe): „Transcription audio duration – Per minute – Price $0.0045“ → Standardpreis 0,0045 USD/Minute (`NUTRI_STT_PRICE_PER_MINUTE_USD`, gilt nur für das Standardmodell).
- Der frühere Widerspruch („gpt-transcribe deprecated“) ist **ausgeräumt**: deprecated sind die älteren Modelle, `gpt-transcribe` ist das empfohlene.
**Weiterhin nicht belegt:** Datenaufbewahrung/Training für die Audio-API (auf den gelesenen Seiten nicht gefunden – Bedingungen des Anbieters beachten); ob Anthropic Audio-Eingabe anbietet (nur aus Drittquellen); echter API-Aufruf (nicht ausgeführt, kein Schlüssel hier).
