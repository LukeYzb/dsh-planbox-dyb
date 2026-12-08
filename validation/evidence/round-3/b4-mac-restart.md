# B4 mac Desktop 受控重启实测（2026-12-08 13:19）

- 旧 boot：`38012:1796706218039`
- 新 boot：`38781:1796707159399`，pid 38781；`instance.json` 一致
- 日志链路：
  - 05:18:13 `session status running=false`
  - 05:18:16 `tick countdown restartAt=... seconds=60`（idle retry 生效）
  - 05:19:14 `session status running=true`
  - 05:19:14 `wake-window start`
  - 05:19:21 `ready (apply generation 1)`
  - 05:19:24 起新 boot `tick boot-in-flight`
- 窗口：最小化后 `min=true`，重启后 `min=false`（wake 还原成功）
- `auto-run.resumed=1`，自动续跑完成
- 结论：idle retry、mac wake 还原、Desktop bridge 重启、续跑四段全通。

> 测试用的 synthetic scan 项已清理；本次不是真实任务，仅验证运行时。
