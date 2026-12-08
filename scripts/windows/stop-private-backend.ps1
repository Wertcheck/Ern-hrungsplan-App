<#
 Stoppt das Backend. Mit -ServeOff wird zusätzlich die Tailscale-Serve-Weiterleitung entfernt.
#>
param([switch]$ServeOff)
. "$PSScriptRoot\_common.ps1"
if (Test-Path $PidFile) {
    $id = Get-Content $PidFile -ErrorAction SilentlyContinue
    if ($id -and (Get-Process -Id ([int]$id) -ErrorAction SilentlyContinue)) { Stop-Process -Id ([int]$id) -Force; Write-Ok "Backend (PID $id) gestoppt" } else { Write-Host '  Kein laufender Prozess zur PID-Datei.' }
    Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
} else { Write-Host '  Backend war nicht (über diese Skripte) gestartet.' }
if ($ServeOff) {
    $ts = Find-Tailscale
    if ($ts) { & $ts serve --https=443 off; Write-Ok 'Tailscale Serve (443) entfernt' } else { Write-Warn2 'Tailscale nicht gefunden.' }
}
