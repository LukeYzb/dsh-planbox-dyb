#!/usr/bin/env bash
# 启动与 Desktop 会话隔离的 Web 宿主：复制 profile 配置到临时 DSH_HOME + 链接 node_modules。
# 用法：DSH_BIN=<dsh bin> [DSH_HOME=<source harness>] ./start-web-isolated.sh [port]
set -euo pipefail
PORT="${1:-64500}"
SOURCE_HOME="${DSH_HOME:?set DSH_HOME to the DSH harness dir (contains profiles/web)}"
SOURCE_PROFILE="$SOURCE_HOME/profiles/web"
TMP_HOME="${TMP_HOME:-/tmp/dsh-home-web-$$}"
DATA_DIR="${DSH_PLANBOX_DIR:-/tmp/planbox-web-$$}"
mkdir -p "$TMP_HOME/profiles/web" "$DATA_DIR"
cp "$SOURCE_PROFILE/package.json" "$SOURCE_PROFILE/cordis.yml" "$SOURCE_PROFILE/cordis.patch.yml" "$TMP_HOME/profiles/web/" 2>/dev/null || true
ln -sfn "$SOURCE_PROFILE/node_modules" "$TMP_HOME/profiles/web/node_modules"
echo "DSH_HOME=$TMP_HOME"
echo "DSH_PLANBOX_DIR=$DATA_DIR"
echo "port=$PORT"
exec env -u DSH_INSTALL_DIR -u DSH_NODE_EXECUTABLE -u DSH_DESKTOP_PROFILE -u DSH_WEB_URL \
  DSH_HOME="$TMP_HOME" DSH_PLANBOX_DIR="$DATA_DIR" \
  "${DSH_BIN:?set DSH_BIN to the dsh CLI}" --profile web --port "$PORT" --no-open
