# 发布前最小闭环运行时验证（2026-12-09 08:33）

- 旧 boot：`40675:1796709741531`
- 新 boot：`65848:1796776390507`，pid 65848
- 日志：`countdown 60s`（08:32:08）→ `ready (apply generation 1)`（08:33:13）→ `boot-in-flight` → 续跑
- 窗口：最小化 `min=true` → 重启后 `min=false`
- `auto-run.resumed=1`，`status=done`
- 代码：HEAD `330332c`；测试 269 项通过
- 结论：F1–F4/事务安装变更加载后宿主正常，重启续跑链路未回归；合成测试项已清理。
