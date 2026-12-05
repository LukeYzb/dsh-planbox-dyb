# Windows 桌面端自动继续实机证据（2026-12-05）

- 平台：Windows 桌面端（DSH Desktop）
- 分支：`0.9.0`
- 提交：`aebf224`
- 验证时间：2026-12-05T21:41:46+08:00
- 前置：`autoResume=true`、`idleMinutes=1`，`pending` 中有 1 条手动任务
- 触发方式：桌面端空闲后自动重启（内置重启器）
- 结果：DSH 自动重启并自动续跑 1 条任务；当前会话收到一条 `[自动继续]`；`pending` 事后为空
- 旧进程：`21444`
- 新进程：`16088`
- 新 URL：`http://127.0.0.1:52167/?token=***`（日志已脱敏）

## 关键状态

`auto-run.post.json`：

```json
{
  "bootId": "16088:1796478069445",
  "status": "done",
  "resumed": 1,
  "failed": 0,
  "pendingFingerprint": "",
  "restartAt": 0
}
```

`pending.post.json`：`items: []`。

## 证据文件

- `config.json`：测试时配置（autoResume=true）
- `auto-run.post.json`：重启后续跑结果
- `pending.post.json`：续跑后的队列
- `relaunch.tail.log`：重启 + `[planbox-dyb] ready` + 新 URL 行
- `SHA256SUMS.txt`：以上文件哈希

## 限制

- 该证据证明“启动后续跑一次成功”，不证明关闭开关后的 UI 行为；关闭开关的单元/路由测试已通过，真实 UI 走查仍需在桌面端完成。
- `relaunch.log` 历史中包含其它测试探针输出，本目录只截取最后 12 行；以本目录副本为准。
