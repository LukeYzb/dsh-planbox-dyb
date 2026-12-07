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
