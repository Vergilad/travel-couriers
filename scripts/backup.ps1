# Nightly backup: Postgres custom-format dump + data/ volume zip.
#
# Usage (from the repo root):
#   pwsh scripts/backup.ps1                          # dump to ~/ViactorBackups, keep 14
#   pwsh scripts/backup.ps1 -OutDir D:\Backups -Keep 30
#
# Schedule nightly (runs as you, daily 03:00):
#   schtasks /create /tn "ViactorBackup" /tr "powershell -NoProfile -File C:\Users\Admin\travel-couriers\scripts\backup.ps1" /sc daily /st 03:00
#
# Restore is manual (never automatic): pg_restore into a scratch database
# first, verify, then switch over. Keeps a bad backup from eating the live DB.
#
# Requires: compose stack up, POSTGRES_PASSWORD in backend/.env (read here,
# never printed).

param(
    [string]$OutDir = (Join-Path $env:USERPROFILE "ViactorBackups"),
    [int]$Keep = 14,
    [string]$Container = "travel-couriers-db-1"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

$pwLine = Get-Content -LiteralPath (Join-Path $root "backend\.env") -Encoding UTF8 |
    Where-Object { $_ -match "^POSTGRES_PASSWORD=" } |
    Select-Object -First 1
if (-not $pwLine) { throw "POSTGRES_PASSWORD not found in backend/.env" }
$dbPassword = ($pwLine -replace "^POSTGRES_PASSWORD=", "").Trim().Trim('"').Trim("'")

$null = docker exec $Container pg_isready -U peregri -d peregri 2>&1
if ($LASTEXITCODE -ne 0) { throw "Container '$Container' not reachable. Is the stack up?" }

$stamp = Get-Date -Format "yyyyMMdd-HHmm"
New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
$dump = Join-Path $OutDir "peregri-$stamp.dump"
$zip = Join-Path $OutDir "data-$stamp.zip"

# pg_dump binary output: redirect via cmd so PowerShell never decodes it.
$prevPref = $ErrorActionPreference
$ErrorActionPreference = "Continue"
try {
    cmd /c "docker exec -e PGPASSWORD=$dbPassword -i $Container pg_dump -U peregri -d peregri -Fc > ""$dump""" 2>&1 | Out-Null
} finally {
    $ErrorActionPreference = $prevPref
}
if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $dump)) { throw "pg_dump failed" }

$dataDir = Join-Path $root "backend\data"
if (Test-Path -LiteralPath $dataDir) {
    Compress-Archive -LiteralPath $dataDir -DestinationPath $zip -Force
}

# Retention: keep newest $Keep of each kind.
foreach ($pattern in "peregri-*.dump", "data-*.zip") {
    $old = Get-ChildItem -LiteralPath $OutDir -Filter $pattern |
        Sort-Object LastWriteTime -Descending |
        Select-Object -Skip $Keep
    foreach ($f in $old) { Remove-Item -LiteralPath $f.FullName -Force }
}

$dumpSize = (Get-Item -LiteralPath $dump).Length
Write-Host "dump: $dump ($dumpSize bytes)"
if (Test-Path -LiteralPath $zip) { Write-Host "data: $zip ($((Get-Item -LiteralPath $zip).Length) bytes)" }
Write-Host "Done."
