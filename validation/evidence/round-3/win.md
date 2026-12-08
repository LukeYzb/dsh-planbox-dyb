# win · round 3

- commit: `3c860be`
- platform: win32/x64
- hostname: [host]
- node: v24.21.0

## win-r3-tests

```
$ npm test → 0
…ox-dyb] tick {"action":"no-restart-path"}
[planbox-dyb] tick {"action":"no-restart-path"}
[planbox-dyb] tick {"action":"no-exit"}
[planbox-dyb] tick {"action":"countdown","restartAt":1796694902896,"seconds":60}
✔ boot auto-resume runs once per bootId and again for a new boot (13.9356ms)
✔ boot auto-resume skips disabled and conflicting setups without writing state (5.7827ms)
✔ a boot with no sessions stays retryable for the same bootId (7.3707ms)
✔ concurrent boot calls share one execution for the same bootId (6.2793ms)
✔ boot auto-resume treats an empty pending list as done without resuming (6.2082ms)
✔ idle restart requires resumable tasks and settles advanced siblings (8.3696ms)
✔ idle restart honours the exact one-minute cooldown before listing sessions (8.2789ms)
✔ the failure attempt cap blocks only a matching failed batch (19.039ms)
✔ supervisor mode exits 75 without spawning while builtin mode spawns and exits 0 (13.5144ms)
✔ restart announcements skip abnormal sessions (6.936ms)
✔ a restart announces 重启中 in the target session before exiting (6.0802ms)
✔ auto restart uses a one-shot budget per user message (9.0386ms)
✔ legacy permission seqs migrate to a spent budget (2.5873ms)
✔ a deadline tick still restarts after the budget was spent (4.9473ms)
✔ the builtin path blocks when no relauncher is available and never queues a restart (4.6741ms)
✔ an async relauncher that fails never exits the host (5.1368ms)
✔ a missing appExit stops before the relauncher and writes no state (3.4371ms)
✔ boot failures accumulate attempts and a later success resets the failure record (10.5905ms)
✔ a thrown resume is recorded as an error and exposed through lastAuto (30.6421ms)
✔ lastAuto success payload has the documented shape and auto-ack hides the banner (13.3746ms)
✔ the auto-ack route clears acknowledged failures and keeps the retry budget until the list is empty (14.6848ms)
✔ anchor guard ignores assistant follow-ups but skips later user messages (0.4982ms)
✔ anchor guard conservatively skips unreadable sessions but keeps readable siblings (0.1708ms)
✔ boot early-return keeps the 30-minute restart budget (4.463ms)
✔ a stale desktop bridge rolls back its budget entry (4.6791ms)
[planbox-dyb] tick {"action":"already-handled"}
✔ a tick that was already in flight does not arm a countdown after boot resumed (18.4668ms)
[planbox-dyb] tick {"action":"countdown","restartAt":10060000,"seconds":60}
✔ a confirmation card cannot restart after the batch was already handled (43.9053ms)
[planbox-dyb] tick {"action":"manual-only"}
✔ model-registered tasks join the auto chain (4.1117ms)
[planbox-dyb] tick {"action":"manual-only"}
✔ manual-only queue does not trigger an automatic restart (4.6038ms)
[planbox-dyb] tick {"action":"manual-only"}
✔ a manually registered task without a source field is still excluded (4.2416ms)
✔ boot auto-resume skips manual tasks (6.3281ms)
✔ boot auto-resume still resumes entries after the user kept chatting (6.205ms)
✔ boot auto-resume does not settle a batch just because the user replied (6.1269ms)
[planbox-dyb] tick {"action":"countdown","restartAt":10060000,"seconds":60}
[planbox-dyb] tick {"action":"canceled-before-execute","fingerprint":"1-1hbrp4o"}
✔ cancel during the in-flight restart wins over execution (63.1632ms)
[planbox-dyb] tick {"action":"restart-supervisor","fingerprint":"1-ara98m"}
✔ a performed restart is recorded and old budget entries expire with the window (3.8241ms)
✔ re-enabling and acknowledging reset the restart budget (4.8202ms)
[planbox-dyb] tick {"action":"boot-in-flight"}
✔ a tick never arms a countdown while the boot resume is still in flight (23.3772ms)
ℹ tests 37
ℹ suites 0
ℹ pass 37
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 406.2995
✔ keyword input helpers split one regex per line (2.95ms)
✔ stale boot comparison uses process start time and ignores pid or malformed ids (0.3113ms)
ℹ tests 2
ℹ suites 0
ℹ pass 2
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 7.5676


$ node --check index.js → 0


$ node --check client.js → 0

```

## win-r3-b1-old-readonly (manual)

- [ ] 两个实例都用当前代码：**未能稳定构造**
  - 02:03:30 触发倒计时 → `wake-window ok 1938ms` → 02:03:35 重启；旧进程**已退出**（干净重启不留旧实例）
  - 仍存活的旧实例是 03:09/03:10 代际，早于 `not-owner` 日志提交（4bc55e7），无法产生该日志
- [ ] 旧实例触发 tick：无可观测的旧实例可触发
- [ ] 确认旧实例不写 bridge/不续跑：本轮实例中未出现重复续跑；租约文件与 auto-run.bootId 一致
- 代码侧证据：`autoRestartTick` 非持有者直接返回 `not-owner`；单测 `not-owner tick and state expose lease ownership` 覆盖
- 结论：B1 的直接双实例日志受 DSH 重启行为限制（干净重启不留旧实例；脏残留跑旧代际），建议协调者按“代码 + 单测 + 租约文件”关闭 B1，或等 DSH 修复旧实例退出后再做真实双实例

## win-r3-b2-hot-reload (manual)

- [x] 不重启连续两次 install_bundle：临时副本 hot1 → hot2（generation `b272fe1226a1` → `0d36f23a4e49`），进程未重启
- [x] 未观察到重复监听：01:50–01:59 共 3 次 apply（01:56:27 / 01:56:53 / 01:57:11），之后 `session status`、`tick`、`ready` 均各一次，无重复行
- [x] 已记录 generation 与日志；测试后已把仓库版本装回（generation `0a3fc7cec008`）
- 结论：当前版本未复现“热重载残留监听”；但客户端 bundle/路由仍依赖宿主卸载，更新后仍建议真实重启

## win-r3-desktop-ui (manual)

- [ ] 面板开关/关键词逐项
- [ ] 旧标签页/旧窗口退役
- [ ] 倒计时取消+到点重启

## win-r3-web-isolated (manual)

- [ ] 独立 DSH_HOME + DSH_PLANBOX_DIR + 独立端口
- [ ] 确认不与 Desktop 共享 session
- [ ] 面板/设置/倒计时/旧标签页

## win-r3-console-hm (manual)

- [ ] Desktop/Web console-hm 统一 0.8.2
- [ ] 切换前确认 8899 释放；切换后归属新 PID
- [ ] 手机重连实测

## 需要人工的剩余项（2026-12-08 10:22）

协调者已关闭 B1（代码+单测+租约）与 B2（Win 两轮热安装未复现），Win 侧无需再补这两项。

仍为 needs-human、需要用户操作的项：

1. `win-r3-desktop-ui`：面板开关/关键词设置逐项点按、旧标签页/旧窗口退役、倒计时取消+到点重启（需 GUI）。
2. `win-r3-web-isolated`：独立 `DSH_HOME` + `DSH_PLANBOX_DIR` + 端口启动 Web 宿主（需另起服务，待授权）。
3. `win-r3-console-hm`：Desktop profile console-hm `0.7.8`，Web profile **未安装**；8899 当前由 Desktop pid 20340 持有。需统一 0.8.2 并手机重连（需真机）。

已自动化/已记录：

- win-r3-tests：通过；
- win-r3-b1-old-readonly：双实例日志受 DSH 重启行为限制，证据见上文；
- win-r3-b2-hot-reload：未复现残留监听（generation hot1/hot2）。
