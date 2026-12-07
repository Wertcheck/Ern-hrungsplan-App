# KI-Backend (lokal)

Schlankes FastAPI-Backend (Python 3.13) als einziger Weg zu KI-Anbietern (OpenAI, Anthropic Claude).
Laeuft standardmaessig lokal auf `127.0.0.1:8787`; fuer die Android-App ist ein gesicherter Betrieb hinter HTTPS moeglich (siehe unten). Das Backend fuehrt nie Plan-Aenderungen aus: es streamt Antworten
und validiert nur Struktur/Katalogzugehoerigkeit von Aktionsvorschlaegen. Die massgebliche
Naehrwert-/Allergiepruefung macht die TypeScript-Engine im Frontend.

## Schluessel (nur lokal!)

API-Schluessel stehen ausschliesslich in einer `.env`-Datei bzw. in Prozess-Umgebungsvariablen. Sie werden nie
geloggt, nie in Antworten/Fehlern ausgegeben und nie veraendert oder kopiert (Dateien werden nur gelesen).
`.env` ist per `.gitignore` ausgeschlossen. Vorlage: `backend/.env.example`.

Suchreihenfolge fuer die `.env` (erste existierende Datei gewinnt):

1. Umgebungsvariable `ENV_FILE` (beliebiger Pfad, auch mit Leerzeichen/Umlauten)
2. `<Repo-Root>/.env`
3. `backend/.env`

Echte Prozess-Umgebungsvariablen haben immer Vorrang vor Dateiinhalten.

Erwartete Variablen (Werte hier bewusst nicht aufgefuehrt):

| Variable | Bedeutung |
|---|---|
| `OPENAI_API_KEY` | OpenAI-Schluessel |
| `ANTHROPIC_API_KEY` | Anthropic-Schluessel |
| `OPENAI_DEFAULT_MODEL` | optional; kein Default im Code (leer = Status `needs_model`, Modell in der App waehlen) |
| `ANTHROPIC_DEFAULT_MODEL` | optional; Default `claude-opus-5-5` |
| `ENV_FILE` | optional; Pfad zur `.env` |
| `ALLOWED_ORIGINS` (oder `NUTRI_ALLOWED_ORIGINS`) | kommagetrennt; Default localhost/127.0.0.1 auf 5173 und 4173 |
| `ENABLE_MOCK_PROVIDER` (oder `NUTRI_ENABLE_MOCK_PROVIDER`) | `true` aktiviert den Mock-Provider (Tests/Entwicklung) |
| `NUTRI_HOST`, `NUTRI_PORT` | Default `127.0.0.1`, `8787` |
| `NUTRI_REQUEST_TIMEOUT_S` | Default 60 (Leerlauf-Timeout je Provider-Ereignis und SDK-Timeout) |
| `NUTRI_RATE_LIMIT_PER_MIN` | Default 20 (pro Client-IP, nur Chat; 0 = aus) |
| `NUTRI_AUTH_TOKENS` | kommagetrennt `name:token` (Token mind. 24 Zeichen). Gesetzt: alle `/api/*`-Routen ausser `/api/health` und `/api/auth/status` verlangen `Authorization: Bearer <token>`. Leer: nur erlaubt, wenn `NUTRI_HOST` Loopback ist (127.0.0.1, localhost, ::1), sonst Startfehler |
| `NUTRI_CORS_ORIGINS` | kommagetrennt, exakte Origins (z. B. `https://localhost` fuer die Capacitor-WebView); kein `*`; zusaetzlich zu `NUTRI_ALLOWED_ORIGINS` (Dev-Defaults) |
| `NUTRI_ALLOWED_HOSTS` | zusaetzliche erlaubte Host-Header (oeffentlicher Hostname hinter dem Reverse-Proxy); Default nur localhost/127.0.0.1 |
| `NUTRI_STT_MODEL` | Transkriptionsmodell, Default `gpt-transcribe` (siehe `docs/STT_PROVIDER_RECHERCHE.md`) |
| `NUTRI_STT_MAX_BYTES`, `NUTRI_STT_MAX_SECONDS` | Default 3 MB / 30 s (Dauer nur bei WAV pruefbar) |
| `NUTRI_STT_PRICE_PER_MINUTE_USD` | optional; ohne belegten Preis bleiben STT-Kosten `null` |
| `NUTRI_SYNC_MAX_STATE_BYTES` | Default 5 MB |
| `NUTRI_MAX_BODY_BYTES`, `NUTRI_MAX_HISTORY_CAP`, `NUTRI_MAX_OUTPUT_TOKENS_CAP`, `NUTRI_DATA_DIR`, `NUTRI_PRICING_PATH` | Limits/Pfade |

Pruefen ohne Netzwerk: `python -m backend.check_env` (zeigt den verwendeten Pfad, nur `gesetzt`/`fehlt`, Syntaxpruefung).
Mit `--live`: kostenloser Verbindungstest (`models.list`) je Provider; meldet nur OK/Fehlerklasse (bereinigt).
Exitcode 0 nur, wenn eine `.env` gefunden wurde, die Syntax stimmt, mindestens ein Schluessel gesetzt ist und
(bei `--live`) alle konfigurierten Provider antworten.

## Betrieb fuer die Android-App (HTTPS, Auth)

Token erzeugen (je Geraet/Nutzer einen): `python -c "import secrets;print(secrets.token_urlsafe(32))"`.
In der `.env` bzw. Prozessumgebung (nie committen, nie loggen):

```
NUTRI_AUTH_TOKENS=handy:<token1>,pc:<token2>
NUTRI_CORS_ORIGINS=https://localhost
NUTRI_ALLOWED_HOSTS=api.example.org
NUTRI_HOST=127.0.0.1        # Reverse-Proxy/Tunnel auf demselben Rechner; 0.0.0.0 nur mit NUTRI_AUTH_TOKENS
```

Das Backend spricht selbst kein TLS: Betrieb hinter einem HTTPS-Reverse-Proxy (z. B. Caddy/nginx) oder Tunnel (z. B. Cloudflare Tunnel),
der auf `127.0.0.1:8787` weiterleitet. Der Proxy muss `Host` durchreichen (oder `NUTRI_ALLOWED_HOSTS` passend setzen) und
bei SSE (`/api/ai/chat`) Pufferung ausschalten (`X-Accel-Buffering: no` wird gesetzt). Der Rate-Limit-Schluessel ist bei aktiver Auth der Nutzer, sonst die IP.
Tokens werden zeitkonstant verglichen und in Logs geschwaerzt. Bei Fehlern ist die Antwort `401 {"error":{"code":"unauthorized",...}}`.

## Start

```bash
python3 -m venv backend/.venv
backend/.venv/bin/pip install -r backend/requirements-dev.txt   # Windows: backend\.venv\Scripts\pip
python -m backend                      # Host/Port aus den Einstellungen (127.0.0.1:8787)
# oder: uvicorn backend.main:app --host 127.0.0.1 --port 8787
```

KI ist standardmaessig deaktiviert (Opt-in ueber `PUT /api/ai/settings {"enabled": true}`).

## Tests

```bash
pytest backend/tests     # vom Repo-Root, ohne Netzwerk, ohne Schluessel (Fake-SDK-Clients / Mock)
```

## Aufbau

```
backend/
  main.py                 create_app(settings=None, provider_factory=None), Middleware, Fehlerformat
  check_env.py            CLI-Pruefung der .env
  config/settings.py      pydantic-settings, .env-Suchreihenfolge; config/pricing.json
  ai/prompts.py           deutscher System-Prompt
  ai/providers/           base_provider (Interface, Events, Fehler), openai_, anthropic_, mock_provider, registry
  services/               ai_service, nutrition_context, action_validator, usage_ledger, settings_store, rate_limiter, sync_store, audio
  api/                    chat (SSE), ai_admin, health, auth, sync, transcribe
  tests/
```

Neuer Provider: eine Datei in `ai/providers/` (Subklasse von `BaseProvider`) plus eine Zeile in `registry.py`.
Provider importieren sich nicht gegenseitig.

## API (alle Pfade unter /api)

`GET /health`, `GET /ai/status`, `GET|PUT /ai/settings`, `GET /ai/models?provider=`, `POST /ai/test`,
`GET /ai/usage`, `POST /ai/chat` (SSE: `meta`, `delta`*, `actions`?, `usage`, `error`?, `done`).
Zusaetzlich:

- `GET /auth/status` (ohne Token, immer 200): `{"required": bool, "authenticated": bool, "user": str|null}` (ohne konfigurierte Tokens: `required=false`, `user="local"`).
- `POST /ai/transcribe` (multipart: `audio` Datei, optional `language` Default `de`, optional `provider` openai|mock|anthropic) -> `{"text","provider","model"}`.
  Erlaubt webm/ogg/mp4/m4a/mp3/wav (Magic-Bytes + Content-Type), max. 3 MB (hart), Dauer max. 30 s nur bei WAV pruefbar. Audio nur im Speicher.
  Fehler: 403 `ai_disabled`, 413 `audio_too_large|audio_too_long`, 415 `audio_unsupported_type`, 422, 429, 402, 501 `stt_not_supported` (Anthropic), 503.
  Das Anbieter-Modell kommt aus `NUTRI_STT_MODEL`; der Mock-Provider liefert einen festen Text.
- `GET /sync/state` -> `{revision, updated_at, data_version, state}` (leer: `revision 0`, `state null`).
- `PUT /sync/state` `{base_revision, client_id, state}` -> `{revision, updated_at}`; bei veralteter Revision 409
  `{"error":{"code":"conflict","message",...,"server_revision","server_updated_at"}}`. `state` muss `version == 2` haben, max. 5 MB,
  Schluessel wie `api_key`/`secret`/`password`/`*token` werden abgelehnt (422 `invalid_state`).
- `DELETE /sync/state` -> 204 (loescht Daten und Backups des Nutzers).
  Speicher: `<data_dir>/sync/<sha256(nutzer)>.json` plus `.bak1`-`.bak3`; atomar (temp + rename); je Nutzer isoliert, ohne Tokens Nutzer `local`.

Fehler vor dem Stream: JSON `{"error": {"code", "message"}}` mit 402/403/422/429/503.

## Hinweise

- Kosten: nur mit Preis aus `config/pricing.json` (`provider:modell`), sonst `cost_usd: null`/`cost_known: false`.
  OpenAI-Preise sind nicht hinterlegt (selbst ergaenzbar). Caching-Rabatte werden nicht beruecksichtigt (kein Caching).
  Kostenlimit blockiert nur auf Basis bekannter Kosten und mit `block_on_limit`.
- Bei Claude-5.x-Modellen wird kein `temperature` gesendet; bei Ablehnung genau ein Retry ohne `temperature` (auch OpenAI).
- Der Chat fuehrt genau einen Modellaufruf aus; Tool-Aufrufe (`propose_actions`) werden validiert und als `actions`
  gemeldet, nicht an das Modell zurueckgespielt.
- Es werden keine Nachrichteninhalte geloggt oder gespeichert (Usage-Log enthaelt nur Tokens/Modell/Kosten).
