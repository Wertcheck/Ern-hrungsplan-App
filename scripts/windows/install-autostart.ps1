<# Richtet einen Autostart beim Windows-Login ein (Aufgabenplanung, nur für deinen Benutzer, ohne Adminrechte). -Remove entfernt ihn. #>
param([switch]$Remove)
. "$PSScriptRoot\_common.ps1"
$name = 'JamesNutritionPrivateBackend'
if ($Remove) { Unregister-ScheduledTask -TaskName $name -Confirm:$false -ErrorAction SilentlyContinue; Write-Ok 'Autostart entfernt'; exit 0 }
$a = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$PSScriptRoot\start-private-backend.ps1`""
$t = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
Register-ScheduledTask -TaskName $name -Action $a -Trigger $t -Settings $s -Description 'Startet das James-Nutrition-Backend (nur 127.0.0.1)' -Force | Out-Null
Write-Ok 'Autostart eingerichtet (beim Login). Entfernen: install-autostart.ps1 -Remove'
