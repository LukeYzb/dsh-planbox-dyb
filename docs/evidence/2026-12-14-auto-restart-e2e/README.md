# 0.9.1 端到端自动重启（2026-12-14，Windows Desktop 0.15.0 实测）

验证「真人回合结束后触发 → 60 秒倒计时 → 到点自动重启 → boot 续跑」这条完整链路在新语义
（不再按空闲时长，改为回合结束触发）下可用。环境同 `2026-12-14-cancel-keeps-items`。

## 触发

用户先手动重启一次 DSH（新进程 pid 13768 / `bootId=13768:1797241698008`）让 0.9.1 代码生效，
随后在会话里发「已重启，验证第七项」——命中关键词第 1 条，并被扫描记成 user 来源的重启要求
（`userSeq=39683`、turn 520）。用户再打开「自动继续」开关：

```
09:49:03.838 自动继续开关：关 → 开
09:49:12.561 检测到新一轮真人发言（seq=39683），重置重启额度
09:49:12.570 tick {"action":"countdown","restartAt":1797241805042,"seconds":60}
09:49:26.574 倒计时进行中，指纹更新为 1-1fjetwg（窗口保留）
```

`auto-run.json`：`restartAt=1797241805042`、`restartBootId=13768:1797241698008`（绑定当前代际）、
`restartBudgetUserSeq=39683`、`restartItems=1`。

## 到点执行

倒计时期间用户没有再发消息（助手回合不影响判定）：

```
09:50:05.092 到点复核：无新发言，执行（armed seq=39683）
09:50:14.414 wake-window ok 589ms                       ← 唤醒窗口，准备重启
09:50:15.591 Harness process exited (code 0, signal null)
09:50:15.654 launch requested (startup)                  ← 桌面重新拉起
```

页面在读到 `desktopBridge` 后调 `dshDesktop.restartHarness()`（并回写 `bridge-ack`），
进程以 code 0 干净退出，没有退出确认弹窗。

## boot 续跑

新进程 pid 35184 / `bootId=35184:1797241815706`：

```
09:50:23.880 [planbox-dyb] ready (apply generation 1)
09:50:27.631 tick {"action":"boot-in-flight"}
...（5 次 boot-in-flight，等待启动续跑）
09:50:36.426 session status running=true
09:50:38.012 tick {"action":"silence"}                  ← 续跑后的冷却，符合设计
```

`auto-run.json`：`status=done`、`resumed=1`、`failed=0`、`ranAt=1797241836441`、
`restartItems=0`（已消费）、`fingerprint=1-1fxrwtn`。
本会话收到续跑提示「DSH 已重启。请接着处理本会话里此前标注“等重启后继续”的任务…」，
即 `resumed=1` 对应的就是这条会话。

## 结论

- 回合结束触发倒计时、到点复核、桌面桥重启、干净退出、桌面拉起、boot 续跑、续跑后冷却，全链路一次通过；
- 与 `2026-12-14-cancel-keeps-items` 合起来，0.9.1 的「到点执行」与「真人取消」两条路径都已在实机走通。
