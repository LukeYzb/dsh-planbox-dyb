#!/usr/bin/env bash
# 守护模式：用 scripts/planbox-supervise.sh web 启动 DSH。
# 插件请求重启时以退出码 75 退出，本脚本自动拉起；其它退出码原样返回。
set -u
export DSH_PLANBOX_SUPERVISOR=1
while :; do
  dsh "$@"
  code=$?
  if [ "$code" -ne 75 ]; then
    exit "$code"
  fi
  sleep 1
done
