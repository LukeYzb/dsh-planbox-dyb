# 守护模式（Windows）：pwsh scripts/planbox-supervise.ps1 web
# 插件请求重启时以退出码 75 退出，本脚本自动拉起；其它退出码原样返回。
$env:DSH_PLANBOX_SUPERVISOR = '1'
while ($true) {
  dsh @args
  $code = $LASTEXITCODE
  if ($code -ne 75) { exit $code }
  Start-Sleep -Seconds 1
}
