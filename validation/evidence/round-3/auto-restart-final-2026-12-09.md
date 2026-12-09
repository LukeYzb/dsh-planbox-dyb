# 自动重启最终验证（HEAD 9bed73a，2026-12-09）

- 旧 boot：`92115:1796829586243`（pid 92115）
- 触发：真实用户消息“重启验证”命中目录，候选保留修复生效
- 日志链路：
  - 15:27:04 `tick {"action":"countdown","restartAt":1796830083528,"seconds":60}`
  - 15:28:03 `wake-window start`
  - 15:28:09 新 boot `92366:1796830086664` `ready (apply generation 1)`
- 窗口：最小化 `min=true` → 重启后 `min=false`
- `auto-run.status=done`、`resumed=1`、`failed=0`
- `autoRestarts=[{"fingerprint":"1-smrw5r","via":"desktop"}]`
- 结论：真实 scan 候选 → 倒计时 → 横幅不撤销 → 唤醒最小化窗口 → Desktop bridge 重启 → 续跑，全链路通过。
