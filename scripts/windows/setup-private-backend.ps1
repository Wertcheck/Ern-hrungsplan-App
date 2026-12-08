<#
 Einmalige Einrichtung des privaten Backends (Windows-PC) für die Nutzung vom Handy über Tailscale.
 Aufruf (PowerShell im Projektordner):  powershell -ExecutionPolicy Bypass -File scripts\windows\setup-private-backend.ps1
 Führt NICHT aus: Tailscale-Installation, Anmeldung, Freigaben im Tailscale-Adminbereich. Das machst du selbst (siehe docs/PRIVATES_BACKEND_TAILSCALE.md).
 Verwendet deine vorhandene .env (OPENAI_API_KEY / ANTHROPIC_API_KEY) – es wird nichts kopiert oder angezeigt.
#>
. "$PSScriptRoot\_common.ps1"
Write-Host "James Nutrition – privates Backend einrichten`n"

Write-Step 'Python und Abhängigkeiten'
$py = Get-Command python -ErrorAction SilentlyContinue
if (-not $py) { Write-Fail 'Python 3.11+ nicht gefunden (https://www.python.org/downloads/ – „Add to PATH“ aktivieren).'; exit 1 }
if (-not (Test-Path $VenvPy)) { & python -m venv $Venv }
& $VenvPy -m pip install --quiet -r (Join-Path $Repo 'backend\requirements.txt')
if ($LASTEXITCODE -ne 0) { Write-Fail 'pip install fehlgeschlagen.'; exit 1 }
Write-Ok 'Backend-Abhängigkeiten installiert'

Write-Step 'Schlüssel (nur gesetzt/fehlt, keine Werte)'
Push-Location $Repo
& $VenvPy -m backend.check_env
Pop-Location
Write-Host '  Hinweis: Fehlt ein Schlüssel, trage ihn in .env im Projektordner ein (OPENAI_API_KEY=… bzw. ANTHROPIC_API_KEY=…).'

Write-Step 'Zugangs-Token für das Handy'
if (Initialize-TokenFile) { Write-Ok "Neues Token erzeugt (Datei: $TokenFile, nur für deinen Benutzer lesbar)" } else { Write-Ok 'Token vorhanden (unverändert)' }
Write-Host '  Token für die App in die Zwischenablage kopieren:  scripts\windows\copy-token.ps1'

Write-Step 'Tailscale'
$ts = Find-Tailscale
if (-not $ts) {
    Write-Warn2 'Tailscale ist nicht installiert. Installation + Anmeldung bitte selbst durchführen (docs/PRIVATES_BACKEND_TAILSCALE.md, Schritt 1).'
    Write-Host '  Danach dieses Skript erneut ausführen.'; exit 0
}
$hostName = Get-TailnetHost
if (-not $hostName) { Write-Warn2 'Tailscale ist nicht angemeldet/verbunden. Anmelden (Tray-Symbol) und Skript erneut ausführen.'; exit 0 }
Write-Ok "Tailnet-Name dieses PCs: $hostName"
Write-Host '  Für HTTPS müssen im Tailscale-Adminbereich „MagicDNS“ und „HTTPS Certificates“ aktiviert sein (einmalig, durch dich).'

Write-Step 'Tailscale Serve (nur Tailnet, KEIN Funnel)'
Write-Host "  Dieser Befehl richtet die private HTTPS-Weiterleitung ein:  tailscale serve --bg --https=443 http://127.0.0.1:$Port"
$ans = Read-Host '  Jetzt ausführen? (j/N)'
if ($ans -match '^[jJyY]') {
    & $ts serve --bg --https=443 "http://127.0.0.1:$Port"
    if ($LASTEXITCODE -eq 0) { Write-Ok 'Serve eingerichtet' } else { Write-Fail 'tailscale serve fehlgeschlagen (HTTPS-Zertifikate im Adminbereich aktiviert?)' }
} else { Write-Host '  Übersprungen.' }
Write-Host "`nNächste Schritte: scripts\windows\start-private-backend.ps1, dann in der App Server-Adresse https://$hostName eintragen."
