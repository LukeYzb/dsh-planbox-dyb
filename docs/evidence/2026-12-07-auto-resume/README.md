# Windows 桌面端自动继续实机证据（2026-12-07）

- 平台：Windows 桌面端（DSH Desktop）
- 分支：`main`
- 提交：`1942568`
- 验证时间：2026-12-07T18:02:35+08:00
- 触发方式：空闲自动继续 + 内置重启器
- 结果：DSH 自动重启并自动续跑 1 条任务；当前会话收到 `[PlanBox] DSH 已重启，请继续这个会话里未完成的任务。`
- 旧进程：`31196`
- 新进程：`23040`
- 新 URL：`http://127.0.0.1:63031/?token=***`（日志已脱敏）
- 当前 `bootId`：`33612:1796637755366`

## 关键状态

`auto-run.post.json`：

```json
{
  "status": "done",
  "resumed": 1,
  "failed": 0,
  "pendingFingerprint": "1-1s1mu29",
  "restartAt": 0,
  "restartBudgetUsed": true
}
```

`pending.post.json`：`items: []`。

## 证据文件

- `config.json`：测试时配置（autoResume=true）
- `auto-run.post.json`：重启后续跑结果
- `pending.post.json`：续跑后的队列
- `relaunch.tail.log`：重启、`[planbox-dyb] ready`、新 URL 和 tick 日志
- `SHA256SUMS.txt`：以上文件哈希

## 注意

`relaunch.tail.log` 显示新进程的 `[planbox-dyb] host=cli`。本次自动重启实际走了内置重启器，不是 Desktop 专用重启桥；因此“Desktop 重启桥”路径仍未被这份证据覆盖。
