# Applies db/migrations/*.sql in filename order to the self-hosted Postgres
# (compose service `db`). Keeps a ledger in public.schema_migrations so
# re-runs apply only what is missing.
#
# Usage (from the repo root):
#   pwsh scripts/apply-migrations.ps1 -List       # show files + applied state
#   pwsh scripts/apply-migrations.ps1             # apply pending files
#   pwsh scripts/apply-migrations.ps1 -Baseline   # record existing files as
#                                                 # applied WITHOUT running
#                                                 # them (use once when the
#                                                 # database predates the ledger)
#
# Fresh database instead: load db/schema.sql first (it already contains every
# migration to date), then -Baseline so the files are not re-applied:
#   Get-Content -Raw db\schema.sql | docker exec -i travel-couriers-db-1 psql ...
#
# Requires: Docker engine running, `db` service up, POSTGRES_PASSWORD present
# in backend/.env (read by this script, never printed).

param(
    [string]$Container = "travel-couriers-db-1",
    [switch]$List,
    [switch]$Baseline
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$migDir = Join-Path $root "db\migrations"
$envFile = Join-Path $root "backend\.env"

$pwLine = Get-Content -LiteralPath $envFile -Encoding UTF8 |
    Where-Object { $_ -match "^POSTGRES_PASSWORD=" } |
    Select-Object -First 1
if (-not $pwLine) { throw "POSTGRES_PASSWORD not found in backend/.env" }
$env:PGPASSWORD = ($pwLine -replace "^POSTGRES_PASSWORD=", "").Trim().Trim('"').Trim("'")

function Invoke-Psql([string]$Sql) {
    # PowerShell 5.1 turns ANY native stderr line into a terminating error
    # under $ErrorActionPreference = "Stop" (even psql NOTICE noise), so scope
    # it down here and let the exit code decide. NOTICE lines are filtered
    # for clean output; real failures still throw below.
    $prev = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        $out = $Sql | docker exec -i -e PGPASSWORD $Container psql -U $dbUser -d $dbName -v ON_ERROR_STOP=1 -t -A 2>&1
    } finally {
        $ErrorActionPreference = $prev
    }
    if ($LASTEXITCODE -ne 0) { throw "psql failed: $out" }
    return @($out | Where-Object { "$_" -notmatch "^NOTICE:" })
}

# 0. Check container is reachable
$dbUser = docker exec $Container printenv POSTGRES_USER
$dbName = docker exec $Container printenv POSTGRES_DB
if ($LASTEXITCODE -ne 0 -or -not $dbName -or -not $dbUser) { throw "Database settings unavailable" }
$null = docker exec $Container pg_isready -U $dbUser -d $dbName 2>&1
if ($LASTEXITCODE -ne 0) {
    throw "Container '$Container' not reachable. Is the stack up? (docker ps)"
}

# 1. Ensure ledger table exists
Invoke-Psql @"
CREATE TABLE IF NOT EXISTS public.schema_migrations (
    version    TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
"@ | Out-Null

$applied = @(Invoke-Psql "SELECT version FROM public.schema_migrations ORDER BY version;")
$appliedSet = @{}
foreach ($v in $applied) { if ($v) { $appliedSet[$v.Trim()] = $true } }

# 2. Walk files in order
$files = Get-ChildItem $migDir -Filter *.sql | Sort-Object Name
$pendingCount = 0
foreach ($f in $files) {
    $name = $f.Name
    $isEmpty = [string]::IsNullOrWhiteSpace((Get-Content $f.FullName -Raw))
    $state = if ($appliedSet.ContainsKey($name)) { "APPLIED" }
             elseif ($isEmpty)                    { "EMPTY  " }
             else                                 { "PENDING" }
    if ($state -eq "PENDING") { $pendingCount++ }
    if ($List -or $Baseline) {
        Write-Host ("{0}  {1}" -f $state, $name)
    }
}

if ($Baseline) {
    foreach ($f in $files) {
        $null = Invoke-Psql "INSERT INTO public.schema_migrations (version) VALUES ('$($f.Name)') ON CONFLICT DO NOTHING;"
    }
    Write-Host "Baselined $($files.Count) file(s) without running them."
    exit 0
}

if ($List) { Write-Host "`n$pendingCount pending migration file(s)."; exit 0 }

foreach ($f in $files) {
    $name = $f.Name
    if ($appliedSet.ContainsKey($name)) { Write-Host "SKIP (applied): $name"; continue }
    if ([string]::IsNullOrWhiteSpace((Get-Content $f.FullName -Raw))) {
        Write-Host "SKIP (empty):   $name"
        $null = Invoke-Psql "INSERT INTO public.schema_migrations (version) VALUES ('$name');"
        continue
    }

    Write-Host "APPLY:          $name"
    $sql = Get-Content $f.FullName -Raw
    $sql += "`nINSERT INTO public.schema_migrations (version) VALUES ('$name');"
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        $result = $sql | docker exec -i -e PGPASSWORD $Container psql -U $dbUser -d $dbName -v ON_ERROR_STOP=1 2>&1
    } finally {
        $ErrorActionPreference = $prevPref
    }
    if ($LASTEXITCODE -ne 0) {
        Write-Host $result
        throw "Migration FAILED: $name (database may be partially migrated - inspect before retrying)"
    }
    Write-Host ($result | Select-Object -Last 5)
}

Write-Host "`nDone."
