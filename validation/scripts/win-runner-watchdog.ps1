# win-runner-watchdog.ps1
# 由 Windows 计划任务每 10 分钟运行：若 validation runner 不在，则清理残留锁并拉起。
# 由 DSH 重启/退出导致的 runner 消失会被自动补回。
$ErrorActionPreference = 'SilentlyContinue'

$root = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$lockFile = Join-Path $root 'validation\.lock-win'
$logFile = Join-Path $root 'validation\runner-watchdog.log'

function Write-WatchdogLog([string]$Text) {
    $line = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss') + ' ' + $Text
    Add-Content -LiteralPath $logFile -Value $line -Encoding utf8
}

$runner = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
    $_.CommandLine -and $_.CommandLine -like '*validate-device.mjs*' -and $_.CommandLine -like '*--device win*'
}

if ($runner) {
    exit 0
}

if (Test-Path $lockFile) {
    Remove-Item -LiteralPath $lockFile -Force
    Write-WatchdogLog 'removed stale lock'
}

Start-Process -FilePath 'node' `
    -ArgumentList 'validation\scripts\validate-device.mjs','--device','win','--loop','--push' `
    -WorkingDirectory $root `
    -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $root 'validation\runner-loop.out.log') `
    -RedirectStandardError (Join-Path $root 'validation\runner-loop.err.log')

Write-WatchdogLog 'started runner'
