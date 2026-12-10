# 2026-12-10 自动续跑记录（人工重启后）

> **重要更正：这不是自动重启成功的证据。**
> 用户明确指出本轮自动重启失败并手动重启。`relaunch.tail.log` 也显示旧进程 `2232` 在 60 秒内未退出，启动器记录“放弃”后新宿主才启动。因此 `auto-run.status=done` 只能说明**人工重启后的 boot 续跑成功**，不能证明自动重启链路成功。

- 分支：`main`
- 提交：`ac18c2d`
- 触发：用户手动重启后，新宿主 boot 自动续跑 1 条
- `auto-run.json`：`status=done`、`resumed=1`、`failed=0`、`restartItems=[]`
- `pending.json`：空
- `instance.json`：`bootId=28776:1796874507085`、`pid=28776`
- 端口 `64106`：由 PID `28776` 持有，租约一致
- 当前会话收到一次 PlanBox 自动继续提示

## 关键状态

```json
{
  "bootId": "28776:1796874507085",
  "status": "done",
  "resumed": 1,
  "failed": 0,
  "pendingFingerprint": "1-3jznhq",
  "restartAt": 0,
  "restartItems": []
}
```

## 证据文件

- `auto-run.post.json`
- `pending.post.json`
- `instance.json`
- `relaunch.tail.log`
- `SHA256SUMS.txt`

## 注意事项

1. `relaunch.tail.log` 显示旧进程 `2232` 在 60 秒内未退出，启动器记录“放弃”后启动新宿主；当前旧 PID 不再监听端口，但这是一条重启卫生风险（需要确认没有残留进程）。
2. 本次日志为 `[planbox-dyb] host=cli`，走内置重启器，不是 Desktop 桥；Desktop 桥路径仍未由本轮证据覆盖。
3. 上一轮 `active write handle` 失败是首次自动续跑失败，本轮重试成功；不能把首次失败当成偶发忽略。
