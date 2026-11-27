param(
    [switch]$Build
)

$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot

Set-Location $ProjectRoot

$env:COMPOSE_FILE = "docker-compose.yml;docker-compose.health.yml;docker-compose.env.yml"

Write-Host ""
Write-Host "====================================" -ForegroundColor Cyan
Write-Host " RESTARTING STOCKFLOW SYSTEM" -ForegroundColor Cyan
Write-Host "====================================" -ForegroundColor Cyan

docker compose config --quiet

if ($LASTEXITCODE -ne 0) {
    Write-Host "Invalid Docker configuration." -ForegroundColor Red
    exit 1
}

docker compose stop

if ($LASTEXITCODE -ne 0) {
    Write-Host "Unable to stop services." -ForegroundColor Red
    exit 1
}

$StartPath = Join-Path $PSScriptRoot "start-stockflow.ps1"

$StartArgs = @(
    "-NoProfile",
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    $StartPath
)

if ($Build) {
    $StartArgs += "-Build"
}

& powershell.exe @StartArgs

if ($LASTEXITCODE -ne 0) {
    Write-Host "StockFlow restart failed." -ForegroundColor Red
    exit 1
}

Write-Host ""
Write-Host "StockFlow restarted successfully!" -ForegroundColor Green

exit 0