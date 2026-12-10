# 自动重启延后自锁修复验证（2026-12-10）

- 旧 boot：`2996:1796867613164`
- 新 boot：`3298:1796867824677`，pid 3298
- 代码：`9259f9f`
- 日志链路：
  - 01:54:52 `tick {"action":"countdown","restartAt":1796867751259,"seconds":60}`
  - 01:57:03 `wake-window start`
  - 01:57:06 新 boot `ready (apply generation 1)`
- `auto-run.status=done`、`resumed=1`、`failed=0`
- `autoRestarts=[{"fingerprint":"1-161z7lt","via":"desktop"}]`
- 结论：延后提示不再自开回合；活动回合结束后成功写桥并完成重启、续跑。
