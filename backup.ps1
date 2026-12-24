<#
.SYNOPSIS
Creates a safe, hot SQLite + FIPI pipeline data backup zip under ./backups/.
Safe to run while uvicorn is serving http://127.0.0.1:8000.
#>

$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$Timestamp = Get-Date -Format "yyyy-MM-dd_HH-mm-ss"
$BackupRoot = Join-Path $RootDir "backups"
$StageDir = Join-Path $BackupRoot "stage_$Timestamp"
$ZipPath = Join-Path $BackupRoot "ege_backup_$Timestamp.zip"

New-Item -ItemType Directory -Force -Path $StageDir | Out-Null

$DbSrc = Join-Path $RootDir "backend\data\app.db"
$DbDst = Join-Path $StageDir "app.db"
$VenvPython = Join-Path $RootDir "backend\.venv\Scripts\python.exe"
$PythonBin = if (Test-Path $VenvPython) { $VenvPython } else { "python" }

if (Test-Path $DbSrc) {
    $PyCode = @"
import sqlite3, sys
src = sqlite3.connect(sys.argv[1])
dst = sqlite3.connect(sys.argv[2])
with dst:
    src.backup(dst)
dst.close()
src.close()
"@
    & $PythonBin -c $PyCode $DbSrc $DbDst
    if ($LASTEXITCODE -ne 0) {
        throw "SQLite hot backup failed with exit code $LASTEXITCODE"
    }
}

foreach ($rel in @("backend\data\raw", "backend\data\labeled", "backend\static\fipi_images")) {
    $srcPath = Join-Path $RootDir $rel
    if (Test-Path $srcPath) {
        $dstPath = Join-Path $StageDir $rel
        New-Item -ItemType Directory -Force -Path (Split-Path -Parent $dstPath) | Out-Null
        Copy-Item -Path $srcPath -Destination $dstPath -Recurse -Force
    }
}

Compress-Archive -Path "$StageDir\*" -DestinationPath $ZipPath -Force
Remove-Item -Path $StageDir -Recurse -Force

$SizeKb = [math]::Round((Get-Item $ZipPath).Length / 1KB, 1)
Write-Host "Backup created: $ZipPath ($SizeKb KB)"
