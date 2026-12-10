# 2026-12-10 自动续跑失败证据

- 分支：`main`
- 提交：`ac18c2d`
- 触发：手动重启后，PlanBox 自动重启并尝试续跑
- 结果：**失败**。`auto-run.json` 最终为 `status=empty`、`resumed=0`、`failed=1`
- 失败原因：`续跑提示发送失败：session "session-dacac352-6129-4cea-b70d-8f88d3984670" is already owned by an active write handle`
- 当前 `pending.json`：空
- 当前 `restartItems`：空
- `instance.json`：`bootId=13828:1796874121346`，`pid=13828`
- 端口 `63034` 实际持有者：PID `14608`
- `relaunch.log`：PID `14608` 自称持有租约，但随后记录 `not-owner`

这说明重启后至少存在两个宿主/租约代际交叉：新宿主尝试续跑时，目标会话已被活动写句柄占用；同时 `instance.json` 与端口持有者不一致。自动续跑未成功，不能标记为通过。
