# mac · round 2 Web 宿主验证

- 时间：2026-12-08 08:10（UTC+8）
- 宿主：`dsh --profile web`，host=cli，端口 64500
- 数据目录：`DSH_PLANBOX_DIR=/tmp/planbox-web-validate`（隔离，未用 Desktop 的 `~/.dsh/planbox`）
- 插件：仓库链接（web profile 已从 00:00 的旧副本切换为 link 到 repo）
- 启动方式：显式 `env -u DSH_INSTALL_DIR -u DSH_NODE_EXECUTABLE ... ./node .bin/dsh --profile web`，否则会继承 Desktop 的 `DSH_INSTALL_DIR`，误报 `host=desktop`

## 已通过

- [x] Web 宿主启动，`/api/planbox/state` 返回 `desktop:false`，bootId 正常
- [x] 面板打开；设置页打开（纳入/排除词、保存/恢复默认可见）
- [x] 自动倒计时：`countdown 60s` → 到点 Web 宿主重启（pid 22328 → 22527）
- [x] 重启后新宿主继续监听 64500，页面可重新连接
- [x] 旧标签页修复：页面级 boot 轮询 + 轮询自退役；修复后旧标签页被关闭（CDP target 消失）

## 发现

1. **Web profile 之前是旧副本（00:00）**，导致线上 `client.js` 不含最新修复；已改为 link 到仓库并重启验证。
2. **设置页 textarea 默认 4 行**，6+6 正则时只显示前两行（可滚动）；属 UI 观感问题，不阻断功能。
3. **console-hm 在 Web profile 启动时报 `cordis.patch.yml` 缺失**，插件被跳过；手机连接不能在该 Web 宿主上验证。
4. 重启后旧页面曾不退役，根因是轮询只更新 bootId 不触发 `retireStaleTab`，且横幅未挂载时没有全局轮询；已修复（提交 `88ffd62`）。

## 未覆盖

- Web 宿主上 console-hm/手机重连（console-hm 未加载）；
- 面板开关逐项、关键词保存后行为；
- Windows Web 隔离宿主。
