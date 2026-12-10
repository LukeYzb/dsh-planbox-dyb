# 2026-12-10 自动续跑成功证据

- 分支：`main`
- 提交：`ac18c2d`
- 触发：手动重启后再次自动重启（内置重启器）
- 结果：**自动续跑 1 条，成功**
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
