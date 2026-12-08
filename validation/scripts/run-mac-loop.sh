#!/usr/bin/env bash
# macOS 无人值守轮询：自动拉取、执行本设备任务、推送结果。
# 用法：bash validation/scripts/run-mac-loop.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
node validation/scripts/validate-device.mjs --device mac --loop --push
