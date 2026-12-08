#!/usr/bin/env bash
# 通过 launchd 托管重启 DSH Desktop：避免 nohup 子进程随 App 退出被一并杀掉。
# 用法：./restart-dsh-macos.sh
set -euo pipefail
APP="/Applications/DSH Desktop.app"
LABEL="com.dsh.planbox.restart"
launchctl remove "$LABEL" 2>/dev/null || true
launchctl submit -l "$LABEL" -- /bin/bash -c "sleep 2; pkill -TERM -f '$APP/Contents/MacOS/DSH Desktop' 2>/dev/null || true; sleep 4; open -a '$APP'; sleep 1; launchctl remove '$LABEL' 2>/dev/null || true"
echo "restart submitted via launchctl: $LABEL"
