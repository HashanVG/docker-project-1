
$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot

Set-Location $ProjectRoot

$BackupDirectory = Join-Path $ProjectRoot "backups"
$LogDirectory = Join-Path $ProjectRoot "logs"

$DatabaseName = "stockflow_db"
$DatabaseUser = "stockflow_user"
$DatabaseService = "database"

$RetentionDays = 30

$Timestamp = Get-Date -Format "yyyy-MM-dd_HH-mm-ss-fff"

$BackupName = "stockflow_$Timestamp.dump"
$BackupPath = Join-Path $BackupDirectory $BackupName
$PartialPath = "$BackupPath.partial"

$ContainerPath = "/tmp/$BackupName"

$LogFile = Join-Path $LogDirectory "database-backup.log"

New-Item -ItemType Directory -Force $BackupDirectory | Out-Null
New-Item -ItemType Directory -Force $LogDirectory | Out-Null

function Write-Log {

    param([string]$Message)

    $Entry = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') - $Message"

    Add-Content -Path $LogFile -Value $Entry

    Write-Host $Entry
}

function Assert-DockerSuccess {

    param([string]$Message)

    if ($LASTEXITCODE -ne 0) {
        throw $Message
    }
}

try {

    Write-Log "Starting StockFlow database backup."

    docker compose exec -T $DatabaseService pg_isready `
        -U $DatabaseUser `
        -d $DatabaseName

    Assert-DockerSuccess "PostgreSQL is not ready."

    docker compose exec -T $DatabaseService pg_dump `
        -U $DatabaseUser `
        -d $DatabaseName `
        -Fc `
        -f $ContainerPath

    Assert-DockerSuccess "Database backup failed."

    docker compose exec -T $DatabaseService pg_restore `
        --list $ContainerPath | Out-Null

    Assert-DockerSuccess "Backup archive verification failed."

    docker compose cp `
        "${DatabaseService}:${ContainerPath}" `
        "$PartialPath"

    Assert-DockerSuccess "Failed to copy backup."

    if (!(Test-Path $PartialPath)) {
        throw "Backup file was not created."
    }

    if ((Get-Item $PartialPath).Length -le 0) {
        throw "Backup file is empty."
    }

    Move-Item -LiteralPath $PartialPath -Destination $BackupPath

    $BackupSize = [math]::Round(
        (Get-Item $BackupPath).Length / 1KB,
        2
    )

    Write-Log "Backup completed: $BackupName"
    Write-Log "Backup size: $BackupSize KB"

    $ExpiryDate = (Get-Date).AddDays(-$RetentionDays)

    Get-ChildItem `
        -Path $BackupDirectory `
        -Filter "stockflow_*.dump" `
        -File |

        Where-Object {
            $_.LastWriteTime -lt $ExpiryDate
        } |

        ForEach-Object {

            Write-Log "Removing expired backup: $($_.Name)"

            Remove-Item -LiteralPath $_.FullName -Force
        }

    Write-Log "Backup process completed successfully."

}
catch {

    Write-Log "ERROR: $($_.Exception.Message)"

    exit 1

}
finally {

    docker compose exec -T $DatabaseService rm -f $ContainerPath

    if (Test-Path $PartialPath) {
        Remove-Item -LiteralPath $PartialPath -Force
    }
}
