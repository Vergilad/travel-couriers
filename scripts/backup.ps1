# Nightly backup: Postgres custom-format dump + data/ volume zip.
#
# Usage (from the repo root):
#   pwsh scripts/backup.ps1                          # dump to ~/PortamiBackups, keep 14
#   pwsh scripts/backup.ps1 -OutDir D:\Backups -Keep 30
#
# Schedule nightly (runs as you, daily 03:00):
#   schtasks /create /tn "PortamiBackup" /tr "powershell -NoProfile -File C:\Users\Admin\travel-couriers\scripts\backup.ps1" /sc daily /st 03:00
#
# Restore is manual (never automatic): pg_restore into a scratch database
# first, verify, then switch over. Keeps a bad backup from eating the live DB.
#
# Requires a running Compose database.

param(
    [string]$OutDir = (Join-Path $env:USERPROFILE "PortamiBackups"),
    [int]$Keep = 14,
    [string]$Container = "travel-couriers-db-1"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

$dbUser = docker exec $Container printenv POSTGRES_USER
$dbName = docker exec $Container printenv POSTGRES_DB
if ($LASTEXITCODE -ne 0 -or -not $dbName -or -not $dbUser) { throw "Database settings unavailable" }
$null = docker exec $Container pg_isready -U $dbUser -d $dbName 2>&1
if ($LASTEXITCODE -ne 0) { throw "Container '$Container' not reachable. Is the stack up?" }

$stamp = Get-Date -Format "yyyyMMdd-HHmm"
New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
$dump = Join-Path $OutDir "portami-$stamp.dump"
$zip = Join-Path $OutDir "data-$stamp.zip"

# Copy the binary dump without passing credentials through the host shell.
$remote = "/tmp/portami-$([guid]::NewGuid()).dump"
try {
    docker exec $Container pg_dump -U $dbUser -d $dbName -Fc -f $remote
    if ($LASTEXITCODE -ne 0) { throw "pg_dump failed" }
    docker cp "${Container}:$remote" $dump
    if ($LASTEXITCODE -ne 0 -or (Get-Item -LiteralPath $dump).Length -eq 0) { throw "Copy failed" }
} finally {
    docker exec $Container rm -f -- $remote
}

$dataDir = Join-Path $root "backend\data"
if (Test-Path -LiteralPath $dataDir) {
    Compress-Archive -LiteralPath $dataDir -DestinationPath $zip -Force
}

# Retention: keep newest $Keep of each kind.
foreach ($pattern in "portami-*.dump", "data-*.zip") {
    $old = Get-ChildItem -LiteralPath $OutDir -Filter $pattern |
        Sort-Object LastWriteTime -Descending |
        Select-Object -Skip $Keep
    foreach ($f in $old) { Remove-Item -LiteralPath $f.FullName -Force }
}

$dumpSize = (Get-Item -LiteralPath $dump).Length
Write-Host "dump: $dump ($dumpSize bytes)"
if (Test-Path -LiteralPath $zip) { Write-Host "data: $zip ($((Get-Item -LiteralPath $zip).Length) bytes)" }
Write-Host "Done."
