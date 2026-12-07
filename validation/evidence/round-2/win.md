# win · round 2

- commit: `02f273b`
- platform: win32/x64
- hostname: [host]
- node: v24.21.0

## win-r2-console-align (manual)

- [ ] Desktop 0.7.8 / Web 0.8.0 对齐到 0.8.2
- [ ] 切换前后记录 8899 PID、token 哈希、隧道状态
- [ ] 手机重连实测

## win-r2-b1-old-readonly (manual)

- [ ] 保留旧实例不关，触发一次 tick/状态事件
- [ ] 捕获取 action=not-owner 或 writeAutoRun 拒绝的日志证据
- [ ] 确认旧实例不写 bridge/续跑

## win-r2-b2-hot-reload (manual)

- [ ] 不重启进程，连续两次 install_bundle
- [ ] 检查日志是否出现两套监听/重复巡检
- [ ] 记录旧日志文案是否残留
