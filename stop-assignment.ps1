$ErrorActionPreference = 'SilentlyContinue'
$runtimeRoot = Join-Path $env:LOCALAPPDATA 'menaheriya-runtime'
foreach ($name in @('php.pid', 'mysql.pid')) {
    $pidFile = Join-Path $runtimeRoot $name
    if (Test-Path $pidFile) {
        $procId = Get-Content $pidFile | Select-Object -First 1
        if ($procId) {
            Stop-Process -Id ([int]$procId) -Force -ErrorAction SilentlyContinue
        }
        Remove-Item -Force $pidFile -ErrorAction SilentlyContinue
    }
}
Write-Host 'Local assignment servers stopped.'
