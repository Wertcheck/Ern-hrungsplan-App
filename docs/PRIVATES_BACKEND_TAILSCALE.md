# Privates Backend auf dem eigenen Windows-PC (Tailscale Serve, kostenlos)

Stand: 2026-12-08. Ziel: Das vorhandene FastAPI-Backend läuft auf deinem Windows-PC; das Samsung S23 Ultra erreicht es nur innerhalb deines Tailnets per HTTPS. **Keine neue Architektur** – es gelten dieselben Backend-Einstellungen wie in `BACKEND_MOBIL_BETRIEB.md` (Variante B).

```
S23 (Tailscale-App, im Tailnet) ──HTTPS──► https://<pc>.<tailnet>.ts.net  (Tailscale Serve, Port 443, nur Tailnet)
                                                  │  lokale Weiterleitung
                                                  ▼
                                   http://127.0.0.1:8787  (FastAPI, nur Loopback)
                                   Schlüssel (OPENAI_/ANTHROPIC_API_KEY) nur in .env auf dem PC
```

## Sicherheitsschichten (gemeinsam, nichts abgeschwächt)
1. **Erreichbarkeit:** Nur Geräte in deinem Tailnet erreichen die Adresse (kein Funnel, keine Router-Portfreigabe). Das Backend lauscht ausschließlich auf `127.0.0.1`.
2. **Backend-Authentifizierung bleibt Pflicht:** Jede `/api`-Anfrage braucht das Bearer-Token (`NUTRI_AUTH_TOKENS`). Tailscale-Identitäts-Header (`Tailscale-User-Login`) werden **nicht** als Anmeldung akzeptiert (Test `test_private_tailnet_profile`).
3. **Host-/Origin-Schutz:** `NUTRI_ALLOWED_HOSTS` enthält nur den Tailnet-Namen des PCs (+ localhost); `NUTRI_CORS_ORIGINS=https://localhost` (Capacitor-App).
4. **Schlüssel:** bleiben in deiner vorhandenen `.env` (Projektordner oder `backend\.env`); die Skripte lesen/kopieren/zeigen sie nicht. `python -m backend.check_env` zeigt nur „gesetzt/fehlt“. Keine Schlüssel in der App, in Git oder in Logs (Log-Schwärzung des Backends bleibt aktiv).
5. **Token:** wird beim Setup erzeugt und liegt in `backend\data\private-token.txt` (von Git ausgeschlossen, Rechte nur für deinen Benutzer). Nicht anzeigen – `copy-token.ps1` legt es in die Zwischenablage.

## Was du selbst tun musst (nicht automatisiert)
1. **Tailscale installieren und anmelden** (PC und Handy): https://tailscale.com/download – dasselbe Konto auf beiden Geräten.
2. **Adminbereich** (https://login.tailscale.com/admin/dns): **MagicDNS** aktivieren und unter „HTTPS Certificates“ **Enable HTTPS** (einmalig; der Gerätename wird dabei im öffentlichen Zertifikatsregister (Certificate Transparency) sichtbar – der Inhalt deiner Daten nicht).
3. **Python 3.11+** installieren („Add python to PATH“).
4. Deine **API-Schlüssel** stehen bereits in der `.env` (sonst dort eintragen, nie in Chats/Screenshots).

## Einrichtung (PowerShell im Projektordner)
```powershell
powershell -ExecutionPolicy Bypass -File scripts\windows\setup-private-backend.ps1   # venv, Abhängigkeiten, Schlüssel-Check, Token, Tailnet-Name, optional `tailscale serve`
powershell -ExecutionPolicy Bypass -File scripts\windows\start-private-backend.ps1   # Backend im Hintergrund (127.0.0.1:8787)
powershell -ExecutionPolicy Bypass -File scripts\windows\status-private-backend.ps1  # lokal, Tailscale, Serve, HTTPS-Check
powershell -ExecutionPolicy Bypass -File scripts\windows\copy-token.ps1              # Token → Zwischenablage
powershell -ExecutionPolicy Bypass -File scripts\windows\install-autostart.ps1       # optional: Start beim Windows-Login (-Remove entfernt)
powershell -ExecutionPolicy Bypass -File scripts\windows\stop-private-backend.ps1    # stoppen (-ServeOff entfernt zusätzlich die Weiterleitung)
```
Der von `setup` vorgeschlagene Serve-Befehl lautet: `tailscale serve --bg --https=443 http://127.0.0.1:8787`. **Nie** `tailscale funnel` verwenden (macht den Dienst öffentlich); `status` erinnert daran, `tailscale funnel status` zu prüfen.

## In der Android-App
1. Tailscale-App auf dem S23 öffnen, verbunden sein.
2. James Nutrition → Mehr → Einstellungen → **Server-Verbindung**: Adresse `https://<pc>.<tailnet>.ts.net` (genau die vom Skript genannte), Token einfügen → „Speichern & testen“.
3. Einstellungen → **KI-Berater**: KI aktivieren, Anbieter und Modell wählen, Einwilligung setzen. Der Berater zeigt dann „Cloud · Anbieter“.

## Fehlerfälle (so verhält sich die App)
| Situation | Anzeige |
|---|---|
| Kein Server eingetragen | „Lokal“ – Hinweis „Kein Server eingerichtet“, kein Fehler |
| PC aus / Backend gestoppt / Tailscale auf dem Handy getrennt | roter Berater-Status „Cloud-KI nicht verfügbar · KI-Backend nicht erreichbar“, lokaler Berater antwortet, restliche App voll nutzbar |
| Kein Internet am Handy | „Offline“, lokaler Berater |
| Falsches/fehlendes Token | Server-Verbindung: „Server erreichbar, verlangt gültiges Token“ |
| Kein Schlüssel / Modell / Kostenlimit | roter Status mit Grund (Einstellungen → KI-Berater) |
Der Windows-PC darf nicht im Ruhezustand sein (Energieoptionen: Ruhezustand bei Netzbetrieb aus), sonst ist das Backend nicht erreichbar.

## Datenschutz-Hinweis
Chat-Anfragen (Minimal-Kontext, Chatverlauf bis 12 Nachrichten) gehen von deinem PC an den gewählten KI-Anbieter (OpenAI/Anthropic) – das ist keine rein lokale Verarbeitung. Der Geräteabgleich legt deinen Datenstand unverschlüsselt in `backend\data\` auf dem PC ab (Windows-Benutzerrechte; Festplattenverschlüsselung/BitLocker empfohlen). Siehe `SICHERHEIT_AUTH_SYNC.md`.

## Testnachweis (ehrlich)
| Prüfung | Ergebnis |
|---|---|
| Backend mit dem Profil (Loopback, Tailnet-Host, Token, CORS), Mock-Anbieter, Linux-Cloud-Umgebung | **ausgeführt:** Health mit Tailnet-Host 200; falscher Host 400; ohne/falsches Token 401; mit Token 200; Preflight der App-Origin erlaubt, fremde Origin abgelehnt; Chat-Stream (SSE) liefert Antwort; Token nicht im Log |
| pytest | 211/211 (neu: `test_private_tailnet_profile`) |
| **PowerShell-Skripte** | **nicht ausgeführt** (kein Windows/PowerShell in der Cloud-Umgebung) – nur sorgfältig geschrieben, bitte beim ersten Lauf Rückmeldung bei Fehlern |
| Tailscale Serve / HTTPS / Zugriff vom S23 | **nicht getestet** (kein Tailscale, kein Gerät) |
| Echte KI-Anfrage mit OpenAI/Anthropic | **nicht ausgeführt** (keine Schlüssel in der Cloud-Umgebung, bewusst nicht angefordert) – mit Mock-Anbieter geprüft; echter Test: `python -m backend.check_env --live` auf dem PC, dann Frage im Berater |
