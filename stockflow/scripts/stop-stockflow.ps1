$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot

Set-Location $ProjectRoot

$env:COMPOSE_FILE = "docker-compose.yml;docker-compose.health.yml;docker-compose.env.yml"

Write-Host ""
Write-Host "====================================" -ForegroundColor Cyan
Write-Host " STOPPING STOCKFLOW SYSTEM" -ForegroundColor Cyan
Write-Host "====================================" -ForegroundColor Cyan

docker compose stop

if ($LASTEXITCODE -ne 0) {
    Write-Host "Failed to stop services." -ForegroundColor Red
    exit 1
}

docker compose ps -a

Write-Host ""
Write-Host "StockFlow stopped successfully!" -ForegroundColor Green
Write-Host "Database volumes preserved." -ForegroundColor Green
Write-Host "Redis volumes preserved." -ForegroundColor Green

exit 0