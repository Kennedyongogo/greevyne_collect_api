# LODIT database backup.
# Uses the same PG* variables as src/config/config.js (PGHOST, PGPORT, PGDATABASE, PGUSER, PGPASSWORD).
# Requires pg_dump on PATH (PostgreSQL client tools).
#
# Usage:   powershell -ExecutionPolicy Bypass -File scripts\backup-db.ps1
# Options: -OutDir <folder> (default: backups next to lodit_api)  -KeepDays <n> (default 14)
#
# Schedule daily with Windows Task Scheduler, running the command above.

param(
  [string]$OutDir = (Join-Path $PSScriptRoot "..\backups"),
  [int]$KeepDays = 14
)

$ErrorActionPreference = "Stop"

$required = @("PGHOST", "PGDATABASE", "PGUSER")
foreach ($name in $required) {
  if (-not (Get-Item -Path "Env:$name" -ErrorAction SilentlyContinue)) {
    throw "Missing environment variable $name. Load your .env first."
  }
}

$pgDump = Get-Command pg_dump -ErrorAction SilentlyContinue
if (-not $pgDump) {
  throw "pg_dump was not found on PATH. Install PostgreSQL client tools."
}

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

$port = if ($env:PGPORT) { $env:PGPORT } else { "5432" }
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$file = Join-Path (Resolve-Path $OutDir) "lodit-$($env:PGDATABASE)-$stamp.dump"

Write-Host "Backing up $($env:PGDATABASE) on $($env:PGHOST):$port -> $file"
& pg_dump --format=custom --no-owner --file="$file" --host="$env:PGHOST" --port="$port" --username="$env:PGUSER" "$env:PGDATABASE"
if ($LASTEXITCODE -ne 0) {
  if (Test-Path $file) { Remove-Item $file -Force }
  throw "pg_dump failed with exit code $LASTEXITCODE"
}

$size = [math]::Round((Get-Item $file).Length / 1MB, 2)
Write-Host "Backup complete: $size MB"

# Retention: delete dumps older than KeepDays.
$cutoff = (Get-Date).AddDays(-$KeepDays)
Get-ChildItem -Path $OutDir -Filter "lodit-*.dump" |
  Where-Object { $_.LastWriteTime -lt $cutoff } |
  ForEach-Object {
    Write-Host "Removing old backup $($_.Name)"
    Remove-Item $_.FullName -Force
  }
