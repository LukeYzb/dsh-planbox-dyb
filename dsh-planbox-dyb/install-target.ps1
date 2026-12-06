# 把 dsh-planbox-dyb 以 link 方式接入一个 DSH profile。
# 只改 profile 的 package.json 和 node_modules 链接，不碰其它插件。
[CmdletBinding()]
param(
  [string]$ProfileName = 'web',
  [string]$SourceDir = $PSScriptRoot,
  [string]$ProfileDir = ''
)

$ErrorActionPreference = 'Stop'

if ([string]::IsNullOrWhiteSpace($SourceDir)) { $SourceDir = $PSScriptRoot }
$SourceDir = (Resolve-Path -LiteralPath $SourceDir).Path
$manifestPath = Join-Path $SourceDir 'package.json'
if (-not (Test-Path -LiteralPath $manifestPath)) {
  throw "找不到插件 manifest：$manifestPath"
}
$manifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding utf8 | ConvertFrom-Json
if ($manifest.name -ne 'dsh-planbox-dyb') {
  throw "包名不是 dsh-planbox-dyb：$($manifest.name)"
}
if (-not (Test-Path -LiteralPath (Join-Path $SourceDir 'cordis.patch.yml'))) {
  throw "缺少 cordis.patch.yml，安装后不会被 bundle 加载。"
}

if ([string]::IsNullOrWhiteSpace($ProfileDir)) {
  # 与 DSH 一致：优先 DSH_HOME，其次 ~/.dsh；不要硬编码 USERPROFILE。
  $dshHome = if (-not [string]::IsNullOrWhiteSpace($env:DSH_HOME)) { $env:DSH_HOME.Trim() } else { Join-Path $env:USERPROFILE '.dsh' }
  $ProfileDir = Join-Path $dshHome "profiles\$ProfileName"
}
$ProfileDir = (Resolve-Path -LiteralPath $ProfileDir).Path
if (-not (Test-Path -LiteralPath (Join-Path $ProfileDir 'package.json'))) {
  throw "profile 不存在或还没初始化：$ProfileDir（先启动一次 DSH web）"
}

$apply = Join-Path $PSScriptRoot 'apply-profile.mjs'
if (-not (Test-Path -LiteralPath $apply)) {
  throw "缺少 apply-profile.mjs（应与本脚本同目录）"
}

& node $apply $ProfileDir $SourceDir
if ($LASTEXITCODE -ne 0) {
  throw "安装失败（apply-profile.mjs 退出码 $LASTEXITCODE）"
}

Write-Host ''
Write-Host '安装完成。下一步：重启 DSH，然后浏览器 F5。'
Write-Host '验证：dsh --profile web --dump-config 应能看到 planbox-dyb。'
