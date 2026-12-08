# 最终桌面端验证（2026-12-08 14:02）

- 起始 boot：`38781:1796707159399`（代码 2017eab）
- 新 boot：`40675:1796709741531`，pid 40675
- 日志：
  - 06:01:56 `tick countdown restartAt=... seconds=60`
  - 06:02:19 `wake-window start`
  - 06:02:23 新 boot `ready (apply generation 1)`
  - 06:02:26 起 `tick boot-in-flight`
- 窗口：最小化 `min=true` → 重启后 `min=false`
- `auto-run.resumed=1`，续跑完成
- 结论：桌面端唤醒/重启/续跑通过；测试合成任务已清理。
