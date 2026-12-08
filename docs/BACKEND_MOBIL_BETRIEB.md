# Backend für die Handy-Nutzung betreiben (HTTPS, Token, Betrieb)

Stand: 2026-12-07. **Nicht getestet** in diesem Kapitel: Reverse-Proxy/TLS und der Zugriff aus der echten Android-App (in der Entwicklungsumgebung gab es nur lokale Läufe mit Mock-Anbieter). Das Backend selbst ist mit 206 Tests geprüft (Auth, CORS, Sync, Transkription gegen Fake-Clients).

## Warum HTTPS?
Die App überträgt ein Token, Chat-Anfragen und (nur nach Einwilligung) Audio. Android blockiert Klartext-HTTP in der App (`usesCleartextTraffic=false`); die App akzeptiert nur `https://` (oder `http://localhost`).

## Variante A – Eigener Server mit Domain (Caddy, automatisches Zertifikat)
Voraussetzung: ein Server (VPS/Heim-Server mit Portfreigabe) und eine Domain, die darauf zeigt.
```
# /etc/caddy/Caddyfile
ernaehrung.example.org {
    reverse_proxy 127.0.0.1:8787
}
```
Backend (ohne öffentlich erreichbaren Port 8787; nur der Proxy spricht mit ihm):
```bash
python3 -m venv backend/.venv && backend/.venv/bin/pip install -r backend/requirements.txt
export NUTRI_AUTH_TOKENS="ich:$(python3 -c 'import secrets;print(secrets.token_urlsafe(32))')"   # Token notieren!
export NUTRI_CORS_ORIGINS="https://localhost"            # Origin der Android-App (Capacitor, androidScheme https)
export NUTRI_ALLOWED_HOSTS="ernaehrung.example.org"      # sonst antwortet der Host-Schutz hinter dem Proxy mit 400
export OPENAI_API_KEY=...  ANTHROPIC_API_KEY=...         # nur auf dem Server, nie in der App (besser: .env mit Rechten 600)
backend/.venv/bin/python -m backend                      # 127.0.0.1:8787
```
Erster Schritt danach in der App: Einstellungen → Server-Verbindung → `https://ernaehrung.example.org` + Token; dann „KI aktivieren“ (Einstellungen → KI-Berater), Anbieter/Modell wählen.

## Variante B – Privates Netz (z. B. Tailscale) ohne öffentliche Domain – **Schritt-für-Schritt für den Windows-PC: `PRIVATES_BACKEND_TAILSCALE.md`**
Backend im Heimnetz/auf einem Rechner, Handy im selben privaten Netz (VPN). HTTPS-Zertifikate liefert das Werkzeug (z. B. `tailscale serve --https=443 8787`, erzeugt eine `*.ts.net`-Adresse). Das ist ein externer Dienst (Konto nötig; für private Nutzung kostenlose Tarife existieren – **Konditionen selbst prüfen**, nicht von mir verifiziert). `NUTRI_ALLOWED_HOSTS` auf den vergebenen Hostnamen setzen.

## Betrieb
- **Token:** je Gerät/Person ein eigener Eintrag in `NUTRI_AUTH_TOKENS` (`name:token,name2:token2`); Token ändern = Eintrag ersetzen, Backend neu starten (alte Token sofort ungültig).
- **Daten auf dem Server:** `backend/data/` (KI-Einstellungen, Nutzungsprotokoll, Sync-Stände je Nutzer mit 3 Vorversionen). **Backup** dieses Ordners (z. B. nächtlich `rsync`/`tar`, Rechte 700) und einen Restore-Test einplanen – automatisiert ist das noch nicht.
- **Gesundheit:** `GET /api/health` (ohne Token) → `{"ok": true}` für Überwachung; `GET /api/auth/status` zeigt, ob ein Token nötig/gültig ist.
- **Kosten:** Monatslimit und Rate-Limit je Nutzer (siehe `AI_COST_CONTROL.md`); Spracherkennung zählt mit 0,0045 USD/Minute laut offizieller Modellseite (Stand 2026-12-07).
- **Löschen:** In der App „Server-Daten löschen“ (löscht Sync-Stand und Vorversionen). Chat-/KI-Protokolle enthalten keine Gesprächsinhalte (nur Zähler/Kosten).
- **Updates:** `git pull`, `pip install -r backend/requirements.txt`, Backend neu starten; Abhängigkeiten monatlich mit `pip-audit` prüfen (Installation nötig).
- **Vorfall (Schlüssel/Token abgeflossen):** Token-Eintrag entfernen → Neustart; Provider-Schlüssel beim Anbieter widerrufen und ersetzen; KI in den Einstellungen deaktivieren.
- **Rollback:** vorherigen Git-Stand auschecken, Backend neu starten; Sync-Daten bleiben kompatibel (Datenversion 2).
