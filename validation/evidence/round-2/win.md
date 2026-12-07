# win · round 2

- commit: `ab918ea`（验证脚手架第 2 轮）
- 插件版本: 0.9.0（Web profile 链接仓库）
- 宿主切换: Desktop → Web（本轮在 Web 上执行）
- 时间: 2026-12-08 02:58（UTC+8）

## win-r2-tests（automated）

- `npm test`：通过（264 项：182/43/37/2，0 失败）
- `node --check index.js` / `client.js`：通过

## win-r2-web-ui（manual，部分）

- [x] 当前 Web 宿主：`dsh web`，pid 11488，端口 **3080**（Web UI）与 **8899**（console-hm）均由该 pid 持有
- [x] DSH Web 版本 0.2.2-rc.5；`DSH_PROFILE=web`；`DSH_HOME=C:\Users\[redacted]\.dsh`
- [x] planbox 0.9.0 已链接到仓库，策略提示已注入（本会话可见）
- [ ] 独立 `DSH_PLANBOX_DIR`：**未设置**，与 Desktop 共享 `~/.dsh/planbox`（协议要求隔离，本轮未满足）
- [ ] 面板/设置/重启器逐项点按：未做（无 GUI 操作）
- [ ] 旧标签页：未测

## win-r2-desktop-ui（manual，未执行）

- Desktop 宿主本轮已全部退出（`DSH Desktop` 进程数 = 0），无法在此状态做面板/双实例测试。
- 第 1 轮已覆盖：安装/倒计时/取消/桥/看门狗/租约一致；**双实例只读与唤醒当前窗口仍未验证**（B1 打开）。

## win-r2-console-hm（manual，部分）

- 切换前状态：Desktop 停在旧宿主（本轮开始时 Desktop 进程 0），Web 新宿主 02:54 启动。
- 8899 归属：**pid 11488（新 Web 宿主）**，不是旧 Desktop。
- console-hm 版本：
  - Desktop profile：**0.7.8**
  - Web profile：**0.8.0**
  - **两 profile 版本不一致**（文档建议均 0.8.2），属于手机重连的已知风险项。
- token：`dsh-console-token.json` 81 字节，sha256 前 16 位 `291D0A770546B300`（切换后记录，未打印内容）。
- 隧道：`dsh-console-tunnel.auto.json` enabled=true（公网模式开启）。
- 手机：设备记录更新时间 02:58:01（Mate 70 Pro 优享版，1 台），**是否实际重连成功需用户确认**。
- [ ] 手机重连实测、切换回 Desktop 的对称检查：未做。


## win-r2-desktop-ui（manual，2026-12-08 03:11 补充）

- [x] 切回 Desktop 宿主，插件 0.9.0（generation `b599d640c038` = `00d8674`）
- [x] 最小化当前窗口 → 触发倒计时 → 到点**窗口被自动唤回**并完成重启，续跑提示出现（resumed=1）
- [x] 双实例实测（本次重启后旧实例未退出）：
  - 旧实例：`03:09:42/43` 组仍存活；
  - 新实例：`03:10:51/56、03:11:03/21` 组；
  - `instance.json`：pid **2804**，bootId 与 `auto-run.bootId` 一致（新实例持有租约）；
  - 未观察到旧实例写状态或重复续跑：本次只收到一条续跑提示。
- [ ] 旧实例只读的**直接日志证据**（`not-owner`）未捕捉到：旧实例当前没有新事件触发 tick。
- [ ] 面板开关/关键词设置逐项点按仍未做。
- [ ] 旧标签页退役 UI 未在本轮重复走查。

**结论（B1）**：唤醒当前窗口已实测通过；租约归属正确；旧实例只读仍缺一条主动触发证据。

## 建议（给协调者）

1. 先把 Desktop / Web 两个 profile 的 console-hm 统一到同一版本（建议 0.8.2），再复测手机；
2. Web 验证需设置独立 `DSH_PLANBOX_DIR`，避免与 Desktop 共享状态；
3. B1 双实例（Desktop）仍需单独一轮：保留旧实例 + 最小化当前实例到点唤醒。

## 脱敏说明

本文件不含 token、设备密钥、隧道密钥、原始截图；仅记录哈希前缀与版本号。
