# mac · round 2 基线

- 时间: 2026-12-08 03:14
- 宿主: macOS DSH Desktop（profile desktop，插件 link 仓库）
- planbox bootId: `16371:1796661091168`
- instance.json: pid `16371` / bootId `16371:1796661091168`
- console-hm: Desktop `0.8.2` / Web `0.7.6`（不一致）
- 8899 监听: DSH\x20De 16371 lukeyuzhibin   34u  IPv4 0x1d7f97023e949e3b      0t0  TCP *:8899 (LISTEN)
- token: 81 bytes / sha256 前16 `4f311f726c231d37`
- Desktop Web 端点: http://127.0.0.1:64429（401，需登录态）
- Desktop 窗口当前不可见/最小化，UI 点按本轮无法自动执行；需用户唤起窗口后人工走查

## 待验证
- [ ] Desktop 从最小化到点唤醒并重启（B1）
- [ ] 旧实例只读 not-owner 日志（B1）
- [ ] 两个 profile console-hm 对齐 0.8.2 后手机重连（phone）
- [ ] Web 独立 DSH_PLANBOX_DIR 启动与验证
- [ ] 热重载不重启的监听残留（B2）

## 2026-12-08 08:13 PlanBox 重启后

- 新 bootId：`23616:1796688814094`；`instance.json` pid 23616；auto-run.resumed=1
- 8899 由 Desktop pid 23616 持有
- `npm test`：264 项通过（宿主 182、客户端 43、生命周期 37+2）
- CoreGraphics 可见两个 DSH Desktop 窗口（1347×805、500×500），但均不在当前屏幕/未置于前台；截图只有桌面壁纸
- 结论：Desired 进程与租约正常，但 mac Desktop 重启后窗口未被带回前台，无法进行面板/设置/倒计时 UI 走查
- 需要：用户点击 Dock/窗口唤出，或提供 56355 登录态
