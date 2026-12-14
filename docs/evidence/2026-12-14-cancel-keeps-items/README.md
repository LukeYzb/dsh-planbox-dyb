# 真人取消保留待续项（2026-12-14，Windows Desktop 0.15.0 实测）

环境：DSH Desktop 0.15.0 / profile `desktop` / pid 31072 / 提交 `dd1263a`（安装目录 `index.js` 与仓库 SHA256 一致 `7023690A3C90`）。
数据目录：`~/.dsh/planbox`。本文件只记录真实链路观察到的日志与状态文件，不做合成数据。

## 触发

1. 用户发「重启后验证一下」（命中关键词第 1 条），扫描把它记成 user 来源的粘性发现：
   `scan-sticky.json` → `userSeq=38670`、`turn=514`、`anchor.at=1797240475858`、`triggerSource=user`。
2. 该回合结束、没有会话仍在运行时，巡检起 60 秒倒计时：

```
09:31:21.349 检测到新一轮真人发言（seq=38670），重置重启额度
09:31:21.356 tick {"action":"countdown","restartAt":1797240734349,"seconds":60}
```

`auto-run.json`：`restartBudgetUsed=true`、`restartBudgetUserSeq=38670`、`restartItems=[{session-dacac352…, userSeq 38670}]`。

## 用户取消（发「停」）

本机这次完整启动后 `session/event` 的 `user/message` 分支没有投递（全程无 `收到真人发言`），
取消由 `api-session/status` 回落时的兜底完成：

```
09:31:30.141 session status running=false      ← 起倒计时后那一轮（助手回话）结束；最新真人 seq 仍是 38670，不撤
09:31:35.927 session status running=true       ← 用户发「停」
09:31:52.195 session status running=false      ← 「停」这一轮结束
09:31:52.203 running=false 兜底检测到用户已发言，撤掉倒计时
09:31:59.229 清掉倒计时（user-limit）
09:31:59.230 tick {"action":"user-limit"}
```

- 到点时间是 `09:32:14.349`，实际在 **到点前 22 秒** 撤掉，没有走到「到点复核」；
- `auto-run.json.bak`（撤掉之后、用户关开关之前的状态）：`restartAt=0`、`restartItems=1`、`restartBudgetUsed=true`、`restartBudgetUserSeq=38670` → 取消保留待续项，且额度仍占着，不会立刻重起倒计时；
- `09:31:59.229` 的 quiet 巡检走 `user-limit` 分支，只清窗口、不重新计时，与「等下一次真人发言再判断」一致。

## 收尾

- 用户随后关闭「自动继续」开关（`config.json` 写入 `autoResume=false`，`09:32:04.789`），宿主记录 `清掉倒计时（disabled）` 并按设计清掉 `restartItems`；
- 同一窗口里 `session/event` 的助手触发分支正常：`scan-sticky.json` 中该发现的 `triggerSource` 仍是 `user`，没有被助手文本覆盖。
