# Gemeinsame Hilfen für die privaten Backend-Skripte (Windows PowerShell 5.1 oder PowerShell 7).
# Gibt niemals Schlüssel oder Token aus.
$ErrorActionPreference = 'Stop'
$Script:Repo     = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Script:DataDir  = Join-Path $Repo 'backend\data'          # liegt in .gitignore
$Script:TokenFile = Join-Path $DataDir 'private-token.txt'  # nur dieser Benutzer darf lesen (siehe Initialize-TokenFile)
$Script:PidFile  = Join-Path $DataDir 'backend.pid'
$Script:LogFile  = Join-Path $DataDir 'backend.log'
$Script:Port     = 8787
$Script:Venv     = Join-Path $Repo 'backend\.venv'
$Script:VenvPy   = Join-Path $Venv 'Scripts\python.exe'

function Write-Step([string]$m) { Write-Host "• $m" }
function Write-Ok([string]$m)   { Write-Host "  OK  $m" -ForegroundColor Green }
function Write-Warn2([string]$m){ Write-Host "  !!  $m" -ForegroundColor Yellow }
function Write-Fail([string]$m) { Write-Host "  FEHLER  $m" -ForegroundColor Red }

function Find-Tailscale {
    $c = Get-Command tailscale -ErrorAction SilentlyContinue
    if ($c) { return $c.Source }
    foreach ($p in @("$env:ProgramFiles\Tailscale\tailscale.exe", "${env:ProgramFiles(x86)}\Tailscale\tailscale.exe")) { if (Test-Path $p) { return $p } }
    return $null
}

# DNS-Name dieses PCs im Tailnet (z. B. mein-pc.tail1234.ts.net) – oder $null, wenn Tailscale fehlt/nicht angemeldet ist.
function Get-TailnetHost {
    $ts = Find-Tailscale
    if (-not $ts) { return $null }
    try {
        $j = & $ts status --json 2>$null | ConvertFrom-Json
        if ($j.BackendState -ne 'Running') { return $null }
        $n = [string]$j.Self.DNSName
        if ($n) { return $n.TrimEnd('.') }
    } catch { }
    return $null
}

# Token einmalig erzeugen und mit eingeschränkten Rechten ablegen (nur aktueller Benutzer). Wert wird nie ausgegeben.
function Initialize-TokenFile {
    if (-not (Test-Path $DataDir)) { New-Item -ItemType Directory -Path $DataDir | Out-Null }
    if (Test-Path $TokenFile) { return $false }
    $bytes = New-Object byte[] 32
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $tok = [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+','-').Replace('/','_')
    Set-Content -Path $TokenFile -Value $tok -NoNewline -Encoding ascii
    & icacls $TokenFile /inheritance:r /grant:r "$($env:USERNAME):(R,W)" | Out-Null
    return $true
}
function Get-Token { (Get-Content $TokenFile -Raw).Trim() }

function Test-Health([string]$url) {
    try { $r = Invoke-RestMethod -Uri $url -TimeoutSec 5; return ($r.ok -eq $true) } catch { return $false }
}
