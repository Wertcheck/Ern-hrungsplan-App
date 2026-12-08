<# Zeigt den Zustand: Backend lokal, Tailscale, Serve, HTTPS-Erreichbarkeit. Gibt keine Geheimnisse aus. #>
. "$PSScriptRoot\_common.ps1"
if (Test-Health "http://127.0.0.1:$Port/api/health") { Write-Ok "Backend lokal erreichbar (127.0.0.1:$Port)" } else { Write-Fail 'Backend lokal NICHT erreichbar (start-private-backend.ps1).' }
$ts = Find-Tailscale
if (-not $ts) { Write-Warn2 'Tailscale nicht installiert.'; exit 0 }
$hostName = Get-TailnetHost
if (-not $hostName) { Write-Warn2 'Tailscale nicht verbunden/angemeldet.'; exit 0 }
Write-Ok "Tailnet-Name: $hostName"
Write-Host '  Serve-Konfiguration:'; & $ts serve status
if (Test-Health "https://$hostName/api/health") { Write-Ok 'HTTPS über Tailscale erreichbar (dieser PC)' } else { Write-Warn2 'HTTPS-Adresse antwortet nicht (Serve eingerichtet? HTTPS-Zertifikate im Adminbereich aktiv?)' }
Write-Host '  Hinweis: „Funnel“ darf NICHT aktiv sein (öffentlich). Prüfen:  tailscale funnel status'
