<#
 Startet das FastAPI-Backend im Hintergrund, NUR an 127.0.0.1 gebunden (Tailscale Serve leitet dorthin weiter).
 Schlüssel kommen aus der vorhandenen .env (vom Backend selbst gelesen, nie angezeigt). Token aus backend\data\private-token.txt.
 Aufruf:  powershell -ExecutionPolicy Bypass -File scripts\windows\start-private-backend.ps1
#>
. "$PSScriptRoot\_common.ps1"
if (-not (Test-Path $VenvPy)) { Write-Fail 'Erst setup-private-backend.ps1 ausführen.'; exit 1 }
if (-not (Test-Path $TokenFile)) { Initialize-TokenFile | Out-Null }

if (Test-Path $PidFile) {
    $old = Get-Content $PidFile -ErrorAction SilentlyContinue
    if ($old -and (Get-Process -Id ([int]$old) -ErrorAction SilentlyContinue)) {
        if (Test-Health "http://127.0.0.1:$Port/api/health") { Write-Ok 'Backend läuft bereits.'; exit 0 }
    }
    Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
}

$hostName = Get-TailnetHost
$allowed = 'localhost,127.0.0.1'
if ($hostName) { $allowed = "$hostName,$allowed" } else { Write-Warn2 'Tailscale nicht verbunden – Backend startet trotzdem (nur lokal erreichbar).' }

# Umgebung nur für den Kindprozess; nichts wird dauerhaft gesetzt oder protokolliert.
$env:NUTRI_HOST = '127.0.0.1'
$env:NUTRI_PORT = "$Port"
$env:NUTRI_AUTH_TOKENS = "handy:$(Get-Token)"
$env:NUTRI_ALLOWED_HOSTS = $allowed
$env:NUTRI_CORS_ORIGINS = 'https://localhost'

$p = Start-Process -FilePath $VenvPy -ArgumentList @('-m', 'backend') -WorkingDirectory $Repo -WindowStyle Hidden -PassThru `
     -RedirectStandardOutput $LogFile -RedirectStandardError ($LogFile + '.err')
Set-Content -Path $PidFile -Value $p.Id -Encoding ascii
Remove-Item Env:NUTRI_AUTH_TOKENS -ErrorAction SilentlyContinue

$ok = $false
for ($i = 0; $i -lt 20; $i++) { Start-Sleep -Milliseconds 500; if (Test-Health "http://127.0.0.1:$Port/api/health") { $ok = $true; break } }
if ($ok) { Write-Ok "Backend läuft (PID $($p.Id), nur 127.0.0.1:$Port). Logs: $LogFile" } else { Write-Fail "Backend antwortet nicht. Siehe $LogFile.err (enthält keine Schlüssel)."; exit 1 }
if ($hostName) { Write-Host "  Private Adresse für die App: https://$hostName" }
