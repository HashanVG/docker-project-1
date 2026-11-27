
param(

    [string]$BackupFile = ""

)

$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot

Set-Location $ProjectRoot

$BackupDirectory = Join-Path $ProjectRoot "backups"

$DatabaseService = "database"
$DatabaseUser = "stockflow_user"

$Timestamp = Get-Date -Format "yyyyMMdd_HHmmss_fff"

$RestoreDatabase = "stockflow_restore_$Timestamp"

$ContainerPath = "/tmp/restore_$Timestamp.dump"

function Assert-DockerSuccess {

    param([string]$Message)

    if ($LASTEXITCODE -ne 0) {
        throw $Message
    }
}

try {

    if ([string]::IsNullOrWhiteSpace($BackupFile)) {

        $LatestBackup = Get-ChildItem `
            -Path $BackupDirectory `
            -Filter "stockflow_*.dump" `
            -File |

            Sort-Object LastWriteTime -Descending |

            Select-Object -First 1

        if (!$LatestBackup) {
            throw "No backup files found."
        }

        $BackupFile = $LatestBackup.FullName
    }

    if (!(Test-Path $BackupFile -PathType Leaf)) {
        throw "Backup file does not exist."
    }

    $BackupFile = (Resolve-Path $BackupFile).Path

    Write-Host "Selected backup: $BackupFile" -ForegroundColor Cyan

    Write-Host "Recovery database: $RestoreDatabase" -ForegroundColor Cyan

    docker compose cp `
        "$BackupFile" `
        "${DatabaseService}:${ContainerPath}"

    Assert-DockerSuccess "Failed to copy backup."

    docker compose exec -T $DatabaseService pg_restore `
        --list $ContainerPath | Out-Null

    Assert-DockerSuccess "Invalid backup archive."

    docker compose exec -T $DatabaseService createdb `
        -U $DatabaseUser `
        $RestoreDatabase

    Assert-DockerSuccess "Failed to create recovery database."

    docker compose exec -T $DatabaseService pg_restore `
        -U $DatabaseUser `
        -d $RestoreDatabase `
        --no-owner `
        --no-privileges `
        --exit-on-error `
        --single-transaction `
        $ContainerPath

    Assert-DockerSuccess "Database restore failed."

    Write-Host "Database restored successfully." -ForegroundColor Green

    docker compose exec -T $DatabaseService psql `
        -U $DatabaseUser `
        -d $RestoreDatabase `
        -P pager=off `
        -c "\dt"

    Assert-DockerSuccess "Database verification failed."

    docker compose exec -T $DatabaseService psql `
        -U $DatabaseUser `
        -d $RestoreDatabase `
        -P pager=off `
        -c "SELECT COUNT(*) AS total_products FROM products;"

    Assert-DockerSuccess "Product verification failed."

    Write-Host "Recovery database: $RestoreDatabase" -ForegroundColor Green

    Write-Host "Original database was not modified." -ForegroundColor Green

}
catch {

    Write-Host "ERROR: $($_.Exception.Message)" -ForegroundColor Red

    exit 1

}
finally {

    docker compose exec -T $DatabaseService rm -f $ContainerPath
}
