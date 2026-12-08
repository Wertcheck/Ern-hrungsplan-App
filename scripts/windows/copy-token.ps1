<# Kopiert das Zugangs-Token in die Zwischenablage (wird nicht angezeigt). In der App unter Einstellungen → Server-Verbindung einfügen. #>
. "$PSScriptRoot\_common.ps1"
if (-not (Test-Path $TokenFile)) { Write-Fail 'Noch kein Token – setup-private-backend.ps1 ausführen.'; exit 1 }
Get-Token | Set-Clipboard
Write-Ok 'Token in der Zwischenablage. Nach dem Einfügen in der App Zwischenablage leeren (Win+V).'
