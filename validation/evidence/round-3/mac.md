# mac · round 3

- commit: `3c860be`
- platform: darwin/arm64
- hostname: 192.168.10.179
- node: v24.21.0

## mac-r3-tests

```
$ npm test → 0
…:"no-restart-path"}
[planbox-dyb] tick {"action":"no-exit"}
[planbox-dyb] tick {"action":"countdown","restartAt":1796695063009,"seconds":60}
✔ boot auto-resume runs once per bootId and again for a new boot (7.642875ms)
✔ boot auto-resume skips disabled and conflicting setups without writing state (5.4665ms)
✔ a boot with no sessions stays retryable for the same bootId (2.623833ms)
✔ concurrent boot calls share one execution for the same bootId (1.900375ms)
✔ boot auto-resume treats an empty pending list as done without resuming (1.813708ms)
✔ idle restart requires resumable tasks and settles advanced siblings (4.217959ms)
✔ idle restart honours the exact one-minute cooldown before listing sessions (2.826291ms)
✔ the failure attempt cap blocks only a matching failed batch (5.727333ms)
✔ supervisor mode exits 75 without spawning while builtin mode spawns and exits 0 (3.087667ms)
✔ restart announcements skip abnormal sessions (2.047542ms)
✔ a restart announces 重启中 in the target session before exiting (2.773917ms)
✔ auto restart uses a one-shot budget per user message (2.901542ms)
✔ legacy permission seqs migrate to a spent budget (1.254917ms)
✔ a deadline tick still restarts after the budget was spent (1.700125ms)
✔ the builtin path blocks when no relauncher is available and never queues a restart (1.382167ms)
✔ an async relauncher that fails never exits the host (1.882375ms)
✔ a missing appExit stops before the relauncher and writes no state (1.505167ms)
✔ boot failures accumulate attempts and a later success resets the failure record (3.981ms)
✔ a thrown resume is recorded as an error and exposed through lastAuto (15.26475ms)
✔ lastAuto success payload has the documented shape and auto-ack hides the banner (5.844625ms)
✔ the auto-ack route clears acknowledged failures and keeps the retry budget until the list is empty (7.334583ms)
✔ anchor guard ignores assistant follow-ups but skips later user messages (0.436ms)
✔ anchor guard conservatively skips unreadable sessions but keeps readable siblings (0.103375ms)
✔ boot early-return keeps the 30-minute restart budget (2.0405ms)
✔ a stale desktop bridge rolls back its budget entry (1.566166ms)
[planbox-dyb] tick {"action":"already-handled"}
✔ a tick that was already in flight does not arm a countdown after boot resumed (8.671125ms)
[planbox-dyb] tick {"action":"countdown","restartAt":10060000,"seconds":60}
✔ a confirmation card cannot restart after the batch was already handled (32.714084ms)
[planbox-dyb] tick {"action":"manual-only"}
✔ model-registered tasks join the auto chain (3.065958ms)
[planbox-dyb] tick {"action":"manual-only"}
✔ manual-only queue does not trigger an automatic restart (7.954542ms)
[planbox-dyb] tick {"action":"manual-only"}
✔ a manually registered task without a source field is still excluded (2.713584ms)
✔ boot auto-resume skips manual tasks (1.975167ms)
✔ boot auto-resume still resumes entries after the user kept chatting (1.710417ms)
✔ boot auto-resume does not settle a batch just because the user replied (2.113542ms)
[planbox-dyb] tick {"action":"countdown","restartAt":10060000,"seconds":60}
[planbox-dyb] tick {"action":"canceled-before-execute","fingerprint":"1-1hbrp4o"}
✔ cancel during the in-flight restart wins over execution (54.542666ms)
[planbox-dyb] tick {"action":"restart-supervisor","fingerprint":"1-ara98m"}
✔ a performed restart is recorded and old budget entries expire with the window (2.354334ms)
✔ re-enabling and acknowledging reset the restart budget (2.504541ms)
[planbox-dyb] tick {"action":"boot-in-flight"}
✔ a tick never arms a countdown while the boot resume is still in flight (13.911625ms)
ℹ tests 37
ℹ suites 0
ℹ pass 37
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 226.046583
✔ keyword input helpers split one regex per line (2.386083ms)
✔ stale boot comparison uses process start time and ignores pid or malformed ids (1.145375ms)
ℹ tests 2
ℹ suites 0
ℹ pass 2
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 8.130583


$ node --check index.js → 0


$ node --check client.js → 0

```

## mac-r3-desktop-ui (manual)

- [ ] AX 面板/设置/自动继续确认（已部分完成，复验一次）
- [ ] 空闲回合触发 60s 倒计时，点取消，确认 restartAt=0
- [ ] 受控放行一次到点重启：窗口恢复、旧窗口退役、续跑
- [ ] 记录 bootId/PID/实例租约

## mac-r3-web-isolated (manual)

- [ ] 独立 DSH_HOME + DSH_PLANBOX_DIR + 64500 启动 dsh web
- [ ] 确认 host=cli、desktop:false、无共享 session 并发续跑
- [ ] 浏览器面板/设置/倒计时/重启/旧标签页
- [ ] 记录 host/bootId/端口/数据目录
