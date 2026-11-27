$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot

Set-Location $ProjectRoot

$env:COMPOSE_FILE = "docker-compose.yml;docker-compose.health.yml;docker-compose.env.yml"

$Services = @(
    "database",
    "redis",
    "backend",
    "frontend",
    "nginx"
)

$Failed = 0

Write-Host ""
Write-Host "====================================" -ForegroundColor Cyan
Write-Host " STOCKFLOW INFRASTRUCTURE HEALTH" -ForegroundColor Cyan
Write-Host "====================================" -ForegroundColor Cyan

foreach ($Service in $Services) {

    $ContainerId = docker compose ps -q $Service

    if ($LASTEXITCODE -ne 0 -or !$ContainerId) {
        Write-Host "$Service : NOT RUNNING" -ForegroundColor Red
        $Failed++
        continue
    }

    $StateJson = docker inspect --format '{{json .State}}' $ContainerId

    if ($LASTEXITCODE -ne 0) {
        Write-Host "$Service : INSPECTION FAILED" -ForegroundColor Red
        $Failed++
        continue
    }

    $State = $StateJson | ConvertFrom-Json

    if (!$State.Running) {
        Write-Host "$Service : STOPPED" -ForegroundColor Red
        $Failed++
        continue
    }

    switch ($State.Health.Status) {

        "healthy" {
            Write-Host "$Service : HEALTHY" -ForegroundColor Green
        }

        "starting" {
            Write-Host "$Service : STARTING" -ForegroundColor Yellow
            $Failed++
        }

        "unhealthy" {
            Write-Host "$Service : UNHEALTHY" -ForegroundColor Red
            $Failed++
        }

        default {
            Write-Host "$Service : HEALTH CHECK MISSING" -ForegroundColor Yellow
            $Failed++
        }
    }
}

Write-Host ""
Write-Host "====================================" -ForegroundColor Cyan
Write-Host " STOCKFLOW HTTP ENDPOINTS" -ForegroundColor Cyan
Write-Host "====================================" -ForegroundColor Cyan

$Endpoints = [ordered]@{
    "Backend API" = "http://localhost:8080/api/health"
    "PostgreSQL"  = "http://localhost:8080/api/db-health"
    "Redis"       = "http://localhost:8080/api/redis-health"
    "Frontend"    = "http://localhost:8080/login"
}

foreach ($Name in $Endpoints.Keys) {

    try {
        $Response = Invoke-WebRequest `
            -Uri $Endpoints[$Name] `
            -UseBasicParsing `
            -TimeoutSec 15 `
            -ErrorAction Stop

        if ($Response.StatusCode -eq 200) {
            Write-Host "$Name : HTTP 200 - SUCCESS" -ForegroundColor Green
        }
        else {
            Write-Host "$Name : UNEXPECTED HTTP STATUS" -ForegroundColor Red
            $Failed++
        }
    }
    catch {
        Write-Host "$Name : FAILED" -ForegroundColor Red
        Write-Host $_.Exception.Message -ForegroundColor Yellow
        $Failed++
    }
}

Write-Host ""
Write-Host "====================================" -ForegroundColor Cyan

if ($Failed -eq 0) {
    Write-Host "ALL STOCKFLOW HEALTH CHECKS PASSED" -ForegroundColor Green
    exit 0
}
else {
    Write-Host "$Failed CHECK(S) REQUIRE ATTENTION" -ForegroundColor Red
    exit 1
}