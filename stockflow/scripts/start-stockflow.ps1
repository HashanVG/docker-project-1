param(
    [switch]$Build
)

$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot

Set-Location $ProjectRoot

$env:COMPOSE_FILE = "docker-compose.yml;docker-compose.health.yml;docker-compose.env.yml"

Write-Host ""
Write-Host "====================================" -ForegroundColor Cyan
Write-Host " STARTING STOCKFLOW SYSTEM" -ForegroundColor Cyan
Write-Host "====================================" -ForegroundColor Cyan

$RequiredFiles = @(
    ".env",
    "docker-compose.yml",
    "docker-compose.health.yml",
    "docker-compose.env.yml"
)

foreach ($File in $RequiredFiles) {
    if (!(Test-Path $File)) {
        Write-Host "Missing file: $File" -ForegroundColor Red
        exit 1
    }
}

docker info --format '{{.ServerVersion}}' | Out-Null

if ($LASTEXITCODE -ne 0) {
    Write-Host "Docker Desktop is not available." -ForegroundColor Red
    exit 1
}

docker compose config --quiet

if ($LASTEXITCODE -ne 0) {
    Write-Host "Invalid Docker configuration." -ForegroundColor Red
    exit 1
}

$ComposeArgs = @("compose", "up", "-d")

if ($Build) {
    $ComposeArgs += "--build"
}

& docker @ComposeArgs

if ($LASTEXITCODE -ne 0) {
    Write-Host "Container startup failed." -ForegroundColor Red
    docker compose ps -a
    exit 1
}

Write-Host "Refreshing Nginx upstream connections..." -ForegroundColor Cyan

docker compose restart nginx

if ($LASTEXITCODE -ne 0) {
    Write-Host "Nginx restart failed." -ForegroundColor Red
    exit 1
}

Write-Host "Waiting for healthy services..." -ForegroundColor Cyan

docker compose up -d --wait --wait-timeout 300

if ($LASTEXITCODE -ne 0) {
    Write-Host "Services did not become healthy." -ForegroundColor Red
    docker compose ps -a
    exit 1
}

docker compose ps

Write-Host ""
Write-Host "StockFlow started successfully!" -ForegroundColor Green
Write-Host "Application: http://localhost:8080" -ForegroundColor Cyan

exit 0