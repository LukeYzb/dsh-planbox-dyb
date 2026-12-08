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

## B1 可观测性缺口（2026-12-08 09:00 补充）

- 旧实例（03:09 组）仍在运行，但：
  - 其主窗口进程监听 43127；/api/planbox/state 需要 Web 登录态（401）；
  - 本地 mobile-remote/auth-token 不被 Web API 接受（query/header/cookie 均 401）。
- 代码层：autoRestartTick 的 not-owner 分支直接 return、不打日志；/api/planbox/state 也不暴露租约归属。
- 因此“旧实例只读”目前只能间接证明：租约 bootId 属于新实例 + 旧实例存活且未再写 auto-run.json。
- 建议协调者二选一：
  1. not-owner 分支打一行日志（低风险）；
  2. /api/planbox/state 增加 leaseOwner（或 readOnly）字段，便于面板/验证器读取。

## 最小化唤醒修复验证（2026-12-08 09:29）

- 根因：合并后 restart.js 丢失 spawn/fs/path/fileURLToPath 导入与 wakeScript/powershellExe 声明，wakeDesktopWindow 抛 ReferenceError 被静默 catch。
- 修复：恢复导入与声明，wake 入口打 start 日志，spawn 失败改为 warn（commit f141eb9）。
- 实测（窗口最小化）：
  - 01:28:19 countdown（deadline 01:29:19）
  - 01:29:19 wake-window start
  - 01:29:22 wake-window ok 3244ms
  - 01:29:24 launch（到点后约 5 秒，含唤醒耗时）
- 结论：Windows Desktop 最小化到点唤醒+重启修复生效；B1 的唤醒部分在 Windows 侧闭环。
- 剩余：旧实例只读的 not-owner 日志（需旧实例为可观测版本并触发一次巡检）。
