<#
.SYNOPSIS
  DSH 插件安全升级工具（planbox 专用，也可改 PluginName 复用）。

.DESCRIPTION
  教训来源：docs/INCIDENT-2026-12-09-live-self-upgrade.md
  - 同版本重装会被插件管理器判成 already-installed，新 generation 变孤儿，下次开机会被 sweep 掉。
  - 所以在活动会话里"装一下试试"等于白装，还可能连带把会话搞坏。

  本脚本只做**预检/校验**，不调用 plugin_manager，不动 profile 的任何有效引用：
    Preflight（默认）：快照 → 一致性检查 → 打包 → 校验产物（含加固标记）
    Verify          ：安装后校验「清单指向的 generation 就是你刚构建的那份」

.EXAMPLE
  pwsh -File validation/safe-plugin-upgrade.ps1
  pwsh -File validation/safe-plugin-upgrade.ps1 -Mode Verify
  pwsh -File validation/safe-plugin-upgrade.ps1 -Mode Preflight -Version 0.9.1
#>
[CmdletBinding()]
param(
  [ValidateSet('Preflight', 'Verify')]
  [string]$Mode = 'Preflight',

  # 期望升级到的版本；只用于提示，不改文件
  [string]$Version = '',

  [string]$PluginName = 'dsh-planbox-dyb',

  # 插件源码目录；默认 <repo>/dsh-planbox-dyb
  [string]$PluginDir = '',

  # profile 目录；默认 $env:DSH_PROFILE_DIR
  [string]$ProfileDir = '',

  # 加固标记：安装产物里必须能搜到
  [string]$GuardMarker = 'selfInstallMissing'
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path $PSScriptRoot -Parent
if (-not $PluginDir) { $PluginDir = Join-Path $repoRoot 'dsh-planbox-dyb' }
if (-not $ProfileDir) {
  if ($env:DSH_PROFILE_DIR) { $ProfileDir = $env:DSH_PROFILE_DIR }
  else { $ProfileDir = Join-Path $env:APPDATA 'dsh-desktop\harness\profiles\desktop' }
}
$genRoot = Join-Path (Split-Path $ProfileDir -Parent) '.generations'
$liveDir = Join-Path $genRoot 'live'
$desiredPath = Join-Path $genRoot 'desired.json'
$manifestPath = Join-Path $ProfileDir 'package.json'
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backupDir = Join-Path $PSScriptRoot "backups\profile-$stamp"

$warnings = New-Object System.Collections.ArrayList
function Warn([string]$m) { [void]$warnings.Add($m); Write-Host ('  ! ' + $m) -ForegroundColor Yellow }
function Ok([string]$m) { Write-Host ('  ok ' + $m) -ForegroundColor DarkGreen }
function Head([string]$m) { Write-Host ''; Write-Host ('== ' + $m + ' ==') -ForegroundColor Cyan }

function ReadJson([string]$p) {
  if (-not (Test-Path $p)) { return $null }
  try { return (Get-Content $p -Raw -Encoding UTF8 | ConvertFrom-Json) } catch { return $null }
}
function Sha16([string]$p) {
  if (-not (Test-Path $p)) { return '' }
  return (Get-FileHash $p -Algorithm SHA256).Hash.Substring(0, 16)
}

$manifest = ReadJson $manifestPath
if (-not $manifest) { throw "读不到 profile 清单：$manifestPath" }
$deps = $manifest.dependencies
$bundles = @($manifest.dsh.profile.bundles)
$installedVersion = if ($deps -and $deps.$PluginName) { [string]$deps.$PluginName } else { '' }
$genId = ''
try { $genId = [string]$manifest.dsh.desktop.generationProjection.plugins.$PluginName.generationId } catch { $genId = '' }

Head "环境"
Write-Host ("  插件源码 : " + $PluginDir)
Write-Host ("  profile  : " + $ProfileDir)
Write-Host ("  已装版本 : " + ($(if ($installedVersion) { $installedVersion } else { '(未安装)' })))
Write-Host ("  清单 gen : " + ($(if ($genId) { $genId } else { '(无)' })))

# ---------------------------------------------------------------- Preflight
if ($Mode -eq 'Preflight') {
  Head '1. 快照（出事先有得回）'
  New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
  foreach ($f in @('package.json', 'cordis.patch.yml', 'cordis.yml')) {
    $src = Join-Path $ProfileDir $f
    if (Test-Path $src) { Copy-Item $src (Join-Path $backupDir $f) -Force }
  }
  if (Test-Path $desiredPath) { Copy-Item $desiredPath (Join-Path $backupDir 'desired.json') -Force }
  $liveSnapshot = Join-Path $backupDir 'live-generations.txt'
  Get-ChildItem $liveDir -Force -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Name |
    Set-Content -Path $liveSnapshot -Encoding UTF8
  Ok ("快照写入 " + $backupDir)

  Head '2. 一致性检查'
  if ($bundles -contains $PluginName) { Ok ('bundles 含 ' + $PluginName) } else { Warn ('bundles 不含 ' + $PluginName + ' —— 清单已被重建过？') }
  if ($installedVersion) { Ok ('dependencies 有 ' + $PluginName + '@' + $installedVersion) } else { Warn ('dependencies 没有 ' + $PluginName) }
  if ($genId) {
    $genPath = Join-Path $liveDir $genId
    if (Test-Path $genPath) { Ok ('清单指向的 generation 在 live 里：' + $genId) } else { Warn ('清单指向 ' + $genId + '，但 live 里没有（sweep 过？）') }
  } else { Warn '清单没有 generationProjection 记录' }
  $desired = @()
  if (Test-Path $desiredPath) {
    try {
      $raw = Get-Content $desiredPath -Raw -Encoding UTF8 | ConvertFrom-Json
      $desired = @($raw | ForEach-Object { [string]$_ } | Where-Object { $_ -ne '' })
    } catch { $desired = @() }
  }
  if ($desired.Count -gt 0) {
    if ($genId -and ($desired -contains [string]$genId)) { Ok ('desired.json 与清单一致（' + $desired.Count + ' 项）') }
    else { Warn ('desired.json 与清单不一致：desired=' + ($desired -join ', ')) }
    $extra = @(Get-ChildItem $liveDir -Force -ErrorAction SilentlyContinue | Where-Object { $desired -notcontains $_.Name })
    if ($extra.Count -gt 0) {
      Warn ('live 里有未引用 generation（下次开机会被 sweep）：' + (($extra | ForEach-Object { $_.Name }) -join ', '))
    } else {
      Ok 'live 里没有未引用 generation'
    }
  } else {
    Warn 'desired.json 读不出来，跳过 live 引用检查'
  }

  Head '3. 打包'
  $pkg = ReadJson (Join-Path $PluginDir 'package.json')
  if (-not $pkg) { throw "读不到插件 package.json：$PluginDir" }
  $srcVersion = [string]$pkg.version
  Write-Host ("  源码版本 : " + $srcVersion + "   产物目录 : " + $backupDir)
  if ($installedVersion -and $srcVersion -eq $installedVersion) {
    Warn ("源码版本与已装版本相同（" + $srcVersion + "）：同版本重装会被判 already-installed → 新 generation 变孤儿 → 开机会被扫掉。" +
          "升级前先把 package.json 版本提到 " + $(if ($Version) { $Version } else { '0.9.1' }) + "。")
  }
  Push-Location $PluginDir
  $prevEap = $ErrorActionPreference
  try {
    # npm 的 prepack 会把进度写到 stderr，这里不能按 Stop 处理，否则会被当成终止性错误
    $ErrorActionPreference = 'Continue'
    $packOut = & cmd /c "npm pack --pack-destination `"$backupDir`" 2>&1" | Out-String
  } finally {
    $ErrorActionPreference = $prevEap
    Pop-Location
  }
  $tgzPath = Get-ChildItem $backupDir -Filter '*.tgz' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if (-not $tgzPath) { Warn 'npm pack 没产出 tgz'; Write-Output $packOut } else { Ok ('tgz: ' + $tgzPath.FullName + ' (' + $tgzPath.Length + ' 字节)') }

  Head '4. 校验产物内容'
  if ($tgzPath) {
    $tmp = Join-Path $env:TEMP ('pkgcheck-' + $stamp)
    Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
    New-Item -ItemType Directory -Force -Path $tmp | Out-Null
    & tar -xzf $tgzPath.FullName -C $tmp
    $tgzIndex = Join-Path $tmp 'package\index.js'
    if (Test-Path $tgzIndex) {
      $repoIndex = Join-Path $PluginDir 'index.js'
      $same = (Sha16 $tgzIndex) -eq (Sha16 $repoIndex)
      if ($same) { Ok 'tgz 里的 index.js 与源码 HEAD 一致' } else { Warn 'tgz 里的 index.js 与源码 HEAD 不一致（打包前 node_modules/产物没更新？）' }
      $hit = (Select-String -Path $tgzIndex -Pattern $GuardMarker -SimpleMatch | Measure-Object).Count
      if ($hit -gt 0) { Ok ('tgz 内含加固标记 ' + $GuardMarker + '（' + $hit + ' 处）') } else { Warn ('tgz 里没有 ' + $GuardMarker + ' —— 这份装上去也没有防自移除守卫') }
    } else {
      Warn 'tgz 里没有 package/index.js'
    }
    Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
  }

  Head '5. 下一步（不要在本会话里对宿主插件 install_bundle）'
  Write-Host '  1) 确认版本号已递增（见上面 warnings），再打包一次'
  Write-Host '  2) 在没有活动会话的窗口，用 Plugin Manager 安装：'
  Write-Host ('     plugin_manager install_bundle target=' + $(if ($tgzPath) { $tgzPath.FullName } else { '<tgz>' }))
  Write-Host '  3) 安装后跑：pwsh -File validation/safe-plugin-upgrade.ps1 -Mode Verify'
  Write-Host '  4) 需要生效再重启；重启后 planbox_list 冒烟，并试着打开老会话'
}

# ---------------------------------------------------------------- Verify
if ($Mode -eq 'Verify') {
  Head '1. 清单指向的 generation'
  if (-not $genId) { Warn '清单里没有 generationProjection'; }
  else {
    Write-Host ('  generationId = ' + $genId)
    $genPath = Join-Path $liveDir $genId
    if (Test-Path $genPath) { Ok 'generation 目录存在' } else { Warn 'generation 目录不存在（清单与 live 脱节）' }
  }

  Head '2. 运行中插件是否真的带加固'
  $livePlugin = $null
  if ($genId) { $livePlugin = Join-Path $liveDir ($genId + '\node_modules\' + $PluginName) }
  if ($livePlugin -and (Test-Path $livePlugin)) {
    $liveIndex = Join-Path $livePlugin 'index.js'
    $hit = (Select-String -Path $liveIndex -Pattern $GuardMarker -SimpleMatch | Measure-Object).Count
    if ($hit -gt 0) { Ok ('live index.js 含 ' + $GuardMarker) } else { Warn ('live index.js 不含 ' + $GuardMarker + ' —— 跑的还是旧构建') }
    $repoIndex = Join-Path $PluginDir 'index.js'
    Write-Host ('  live index.js sha16 = ' + (Sha16 $liveIndex) + '   repo = ' + (Sha16 $repoIndex))
  } else {
    Warn ('找不到 live 插件目录：' + $livePlugin)
  }

  Head '3. 清单完整性'
  if ($bundles -contains $PluginName) { Ok 'bundles 含插件' } else { Warn 'bundles 不含插件' }
  if ($installedVersion) { Ok ('dependencies = ' + $installedVersion) } else { Warn 'dependencies 缺项' }
  try {
    $ov = $manifest.pnpm.overrides.$PluginName
    if ($ov) { Ok ('pnpm.overrides = ' + $ov) } else { Warn 'pnpm.overrides 缺项' }
  } catch { Warn 'pnpm.overrides 读不到' }

  Head '4. 数据目录'
  $planboxData = Join-Path $env:USERPROFILE '.dsh\planbox'
  if (Test-Path $planboxData) {
    $files = Get-ChildItem $planboxData -File | Select-Object -ExpandProperty Name
    Write-Host ('  ' + $planboxData + ' → ' + ($files -join ', '))
    foreach ($need in @('pending.json', 'auto-run.json', 'config.json')) {
      if ($files -notcontains $need) { Warn ('缺 ' + $need + '（0.9.0 起写盘保留 .bak，可看同名 .bak）') }
    }
  } else { Warn 'planbox 数据目录不存在' }
}

Head '结果'
if ($warnings.Count -eq 0) {
  Write-Host '  全部通过。' -ForegroundColor Green
  exit 0
}
Write-Host ('  ' + $warnings.Count + ' 条告警，逐条确认后再动 profile。') -ForegroundColor Yellow
exit 2
