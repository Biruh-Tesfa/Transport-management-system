# Starts PHP and MariaDB, imports the database if needed, and opens the site.

$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'

$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $projectRoot) { $projectRoot = (Get-Location).Path }
$assignmentDir = Join-Path $projectRoot 'assignment'
if (-not (Test-Path (Join-Path $assignmentDir 'index.php'))) {
    throw "Could not find the assignment folder next to this script."
}

$runtimeRoot = Join-Path $env:LOCALAPPDATA 'menaheriya-runtime'
$phpDir      = Join-Path $runtimeRoot 'php'
$mariaDir    = Join-Path $runtimeRoot 'mariadb'
$dataDir     = Join-Path $runtimeRoot 'mysql-data'
$logDir      = Join-Path $runtimeRoot 'logs'
$phpExe      = Join-Path $phpDir 'php.exe'
$mariaExe    = Join-Path $mariaDir 'bin\mariadbd.exe'
$mariaClient = Join-Path $mariaDir 'bin\mariadb.exe'
$mariaInit   = Join-Path $mariaDir 'bin\mysql_install_db.exe'
$phpZip      = Join-Path $runtimeRoot 'php.zip'
$mariaZip    = Join-Path $runtimeRoot 'mariadb.zip'
$dbPort      = 3307
$phpPort     = 8000
$dbReadyFlag = Join-Path $runtimeRoot 'db-ready.flag'
$dbSchemaVersion = '2'
$phpPidFile  = Join-Path $runtimeRoot 'php.pid'
$dbPidFile   = Join-Path $runtimeRoot 'mysql.pid'

$phpUrl   = 'https://windows.php.net/downloads/releases/php-8.4.29-nts-Win32-vs17-x64.zip'
$mariaUrl = 'https://archive.mariadb.org/mariadb-11.8.9/winx64-packages/mariadb-11.8.9-winx64.zip'

New-Item -ItemType Directory -Force -Path $runtimeRoot, $logDir | Out-Null

function Test-PortOpen([int]$Port) {
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $async = $client.BeginConnect('127.0.0.1', $Port, $null, $null)
        if ($async.AsyncWaitHandle.WaitOne(250)) {
            $client.EndConnect($async)
            return $true
        }
    } catch { }
    finally { $client.Close() }
    return $false
}

function Get-FreePort([int]$StartPort) {
    for ($p = $StartPort; $p -lt ($StartPort + 40); $p++) {
        if (-not (Test-PortOpen $p)) { return $p }
    }
    throw "No free port found starting at $StartPort"
}

function Download-File([string]$Url, [string]$Destination) {
    if (Test-Path $Destination) { return }
    $tmp = "$Destination.part"
    if (Test-Path $tmp) { Remove-Item -Force $tmp }
    Write-Host "Downloading $([System.IO.Path]::GetFileName($Destination)) ..."
    $old = $ProgressPreference
    $ProgressPreference = 'SilentlyContinue'
    try {
        Invoke-WebRequest -Uri $Url -OutFile $tmp -UseBasicParsing -TimeoutSec 900
    } finally {
        $ProgressPreference = $old
    }
    Move-Item -Force $tmp $Destination
}

function Expand-ZipClean([string]$ZipPath, [string]$Destination) {
    if (Test-Path $Destination) { Remove-Item -Recurse -Force $Destination }
    Expand-Archive -Path $ZipPath -DestinationPath $Destination -Force
}

if (-not (Test-Path $phpExe)) {
    Download-File $phpUrl $phpZip
    $tmpDir = Join-Path $runtimeRoot 'php-extract'
    Expand-ZipClean $phpZip $tmpDir
    Remove-Item -Recurse -Force $phpDir -ErrorAction SilentlyContinue
    if (Test-Path (Join-Path $tmpDir 'php.exe')) {
        Move-Item $tmpDir $phpDir
    } else {
        $inner = Get-ChildItem $tmpDir -Directory | Select-Object -First 1
        if (-not $inner -or -not (Test-Path (Join-Path $inner.FullName 'php.exe'))) {
            throw "Unexpected PHP archive layout."
        }
        Move-Item $inner.FullName $phpDir
        Remove-Item -Recurse -Force $tmpDir -ErrorAction SilentlyContinue
    }
}

if (-not (Test-Path $mariaExe)) {
    Download-File $mariaUrl $mariaZip
    $tmpDir = Join-Path $runtimeRoot 'mariadb-extract'
    Expand-ZipClean $mariaZip $tmpDir
    $found = Get-ChildItem $tmpDir -Recurse -Filter 'mariadbd.exe' -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $found) { throw "Could not find mariadbd.exe in the downloaded archive." }
    $mariaRoot = Split-Path -Parent (Split-Path -Parent $found.FullName)
    Remove-Item -Recurse -Force $mariaDir -ErrorAction SilentlyContinue
    Move-Item $mariaRoot $mariaDir
    Remove-Item -Recurse -Force $tmpDir -ErrorAction SilentlyContinue
}

$iniPath = Join-Path $phpDir 'php.ini'
if (-not (Test-Path $iniPath)) {
    $ini = @'
[PHP]
extension_dir = "ext"
date.timezone = Africa/Addis_Ababa
display_errors = Off
log_errors = On
error_reporting = E_ALL
session.cookie_httponly = 1
session.use_strict_mode = 1
extension=pdo_mysql
extension=mysqli
extension=curl
extension=mbstring
extension=openssl
extension=fileinfo
extension=sodium
'@
    Set-Content -Path $iniPath -Value $ini -Encoding ASCII
}

if (-not (Test-Path (Join-Path $dataDir 'mysql'))) {
    Write-Host 'Preparing local database ...'
    New-Item -ItemType Directory -Force -Path $dataDir | Out-Null
    & $mariaInit --datadir="$dataDir" --port=$dbPort 2>&1 |
        Out-File -Encoding UTF8 (Join-Path $logDir 'maria-init.log')
    if ($LASTEXITCODE -ne 0) {
        throw "Database initialization failed. See $logDir\maria-init.log"
    }
}

$dbRunning = $false
if (Test-Path $dbPidFile) {
    $oldPid = Get-Content $dbPidFile -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($oldPid) { $dbRunning = [bool](Get-Process -Id ([int]$oldPid) -ErrorAction SilentlyContinue) }
}
if (-not $dbRunning -and (Test-PortOpen $dbPort)) { $dbRunning = $true }

if (-not $dbRunning) {
    Write-Host 'Starting local MySQL (MariaDB) server ...'
    $mariaArgs = @(
        "--basedir=`"$mariaDir`"",
        "--datadir=`"$dataDir`"",
        "--port=$dbPort",
        '--bind-address=127.0.0.1',
        '--character-set-server=utf8mb4',
        '--collation-server=utf8mb4_unicode_ci',
        '--console'
    )
    $dbProc = Start-Process -FilePath $mariaExe -ArgumentList $mariaArgs -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput (Join-Path $logDir 'mysql-out.log') `
        -RedirectStandardError (Join-Path $logDir 'mysql-err.log')
    Set-Content -Path $dbPidFile -Value $dbProc.Id -Encoding ASCII
}

$dbUp = $false
for ($i = 0; $i -lt 80; $i++) {
    & $mariaClient --protocol=TCP --skip-ssl -h 127.0.0.1 -P $dbPort -u root -e "SELECT 1" *> $null
    if ($LASTEXITCODE -eq 0) { $dbUp = $true; break }
    Start-Sleep -Milliseconds 500
}
if (-not $dbUp) {
    throw "The local database did not start. See $logDir\mysql-err.log"
}

$importedSchemaVersion = ''
if (Test-Path $dbReadyFlag) {
    $importedSchemaVersion = [string](Get-Content $dbReadyFlag -ErrorAction SilentlyContinue | Select-Object -First 1)
}
if ($importedSchemaVersion -ne $dbSchemaVersion) {
    Write-Host 'Importing database schema and sample data ...'
    $schema = Join-Path $assignmentDir 'database\schema.sql'
    $seed   = Join-Path $assignmentDir 'database\seed.sql'
    & $mariaClient --protocol=TCP --skip-ssl -h 127.0.0.1 -P $dbPort -u root --default-character-set=utf8mb4 -e "SOURCE $($schema -replace '\\','/')"
    if ($LASTEXITCODE -ne 0) { throw 'Schema import failed.' }
    & $mariaClient --protocol=TCP --skip-ssl -h 127.0.0.1 -P $dbPort -u root --default-character-set=utf8mb4 -e "SOURCE $($seed -replace '\\','/')"
    if ($LASTEXITCODE -ne 0) { throw 'Seed import failed.' }
    Set-Content -Path $dbReadyFlag -Value $dbSchemaVersion -Encoding ASCII
}

$phpRunning = $false
$existingPort = 0
if (Test-Path (Join-Path $runtimeRoot 'web-port.txt')) {
    $existingPort = [int](Get-Content (Join-Path $runtimeRoot 'web-port.txt') | Select-Object -First 1)
}
if (Test-Path $phpPidFile) {
    $oldPid = Get-Content $phpPidFile -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($oldPid -and (Get-Process -Id ([int]$oldPid) -ErrorAction SilentlyContinue)) {
        if ($existingPort -gt 0 -and (Test-PortOpen $existingPort)) {
            $phpPort = $existingPort
            $phpRunning = $true
        }
    }
}

if (-not $phpRunning) {
    if (Test-PortOpen $phpPort) { $phpPort = Get-FreePort 8000 }
    Write-Host 'Starting local web server ...'
    $env:DB_HOST = '127.0.0.1'
    $env:DB_PORT = [string]$dbPort
    $env:DB_NAME = 'menaheriya_assignment'
    $env:DB_USER = 'root'
    $env:DB_PASS = ''
    $env:APP_TIMEZONE = 'Africa/Addis_Ababa'
    $phpArgs = @('-S', "127.0.0.1:$phpPort", '-t', "`"$assignmentDir`"")
    $phpProc = Start-Process -FilePath $phpExe -ArgumentList $phpArgs -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput (Join-Path $logDir 'php-out.log') `
        -RedirectStandardError (Join-Path $logDir 'php-err.log')
    Set-Content -Path $phpPidFile -Value $phpProc.Id -Encoding ASCII
    Set-Content -Path (Join-Path $runtimeRoot 'web-port.txt') -Value $phpPort -Encoding ASCII

    $webUp = $false
    for ($i = 0; $i -lt 40; $i++) {
        if (Test-PortOpen $phpPort) { $webUp = $true; break }
        Start-Sleep -Milliseconds 250
    }
    if (-not $webUp) {
        throw "The local web server did not start. See $logDir\php-err.log"
    }
}

$url = "http://127.0.0.1:$phpPort/"
Write-Host ''
Write-Host 'Menaheriya - Bahirdar Terminal is running:'
Write-Host "  $url"
Write-Host ('  Admin: http://127.0.0.1:' + $phpPort + '/admin/login.php')
Write-Host '  Admin login: admin@menaheriya.et / Admin@123'
Write-Host ''
Start-Process $url
