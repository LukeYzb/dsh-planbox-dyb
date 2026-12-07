# win · round 2

- commit: `ab918ea`
- platform: win32/x64
- hostname: [host]
- node: v24.15.0

## win-r2-tests

```
$ npm test → 0
…b] tick {"action":"no-restart-path"}
[planbox-dyb] tick {"action":"no-restart-path"}
[planbox-dyb] tick {"action":"no-exit"}
[planbox-dyb] tick {"action":"countdown","restartAt":1796669937180,"seconds":60}
✔ boot auto-resume runs once per bootId and again for a new boot (15.2458ms)
✔ boot auto-resume skips disabled and conflicting setups without writing state (6.3027ms)
✔ a boot with no sessions stays retryable for the same bootId (9.1871ms)
✔ concurrent boot calls share one execution for the same bootId (19.6416ms)
✔ boot auto-resume treats an empty pending list as done without resuming (8.3507ms)
✔ idle restart requires resumable tasks and settles advanced siblings (10.9532ms)
✔ idle restart honours the exact one-minute cooldown before listing sessions (9.1901ms)
✔ the failure attempt cap blocks only a matching failed batch (17.5899ms)
✔ supervisor mode exits 75 without spawning while builtin mode spawns and exits 0 (10.939ms)
✔ restart announcements skip abnormal sessions (5.1708ms)
✔ a restart announces 重启中 in the target session before exiting (5.653ms)
✔ auto restart uses a one-shot budget per user message (11.8478ms)
✔ legacy permission seqs migrate to a spent budget (4.7926ms)
✔ a deadline tick still restarts after the budget was spent (7.2401ms)
✔ the builtin path blocks when no relauncher is available and never queues a restart (5.7204ms)
✔ an async relauncher that fails never exits the host (7.1446ms)
✔ a missing appExit stops before the relauncher and writes no state (5.535ms)
✔ boot failures accumulate attempts and a later success resets the failure record (14.6444ms)
✔ a thrown resume is recorded as an error and exposed through lastAuto (41.0262ms)
✔ lastAuto success payload has the documented shape and auto-ack hides the banner (15.997ms)
✔ the auto-ack route clears acknowledged failures and keeps the retry budget until the list is empty (20.5832ms)
✔ anchor guard ignores assistant follow-ups but skips later user messages (1.193ms)
✔ anchor guard conservatively skips unreadable sessions but keeps readable siblings (0.3751ms)
✔ boot early-return keeps the 30-minute restart budget (7.7582ms)
✔ a stale desktop bridge rolls back its budget entry (8.0846ms)
[planbox-dyb] tick {"action":"already-handled"}
[planbox-dyb] tick {"action":"countdown","restartAt":10060000,"seconds":60}
✔ a tick that was already in flight does not arm a countdown after boot resumed (17.0241ms)
[planbox-dyb] tick {"action":"manual-only"}
[planbox-dyb] tick {"action":"manual-only"}
[planbox-dyb] tick {"action":"manual-only"}
[planbox-dyb] tick {"action":"countdown","restartAt":10060000,"seconds":60}
✔ a confirmation card cannot restart after the batch was already handled (43.5039ms)
✔ model-registered tasks join the auto chain (4.3356ms)
✔ manual-only queue does not trigger an automatic restart (4.2872ms)
✔ a manually registered task without a source field is still excluded (4.4189ms)
✔ boot auto-resume skips manual tasks (8.4966ms)
✔ boot auto-resume still resumes entries after the user kept chatting (6.7995ms)
✔ boot auto-resume does not settle a batch just because the user replied (5.6299ms)
[planbox-dyb] tick {"action":"canceled-before-execute","fingerprint":"1-1hbrp4o"}
[planbox-dyb] tick {"action":"restart-supervisor","fingerprint":"1-ara98m"}
✔ cancel during the in-flight restart wins over execution (61.0934ms)
✔ a performed restart is recorded and old budget entries expire with the window (4.6897ms)
✔ re-enabling and acknowledging reset the restart budget (7.2518ms)
[planbox-dyb] tick {"action":"boot-in-flight"}
✔ a tick never arms a countdown while the boot resume is still in flight (18.2947ms)
ℹ tests 37
ℹ suites 0
ℹ pass 37
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 465.2135
✔ keyword input helpers split one regex per line (3.6751ms)
✔ stale boot comparison uses process start time and ignores pid or malformed ids (2.8961ms)
ℹ tests 2
ℹ suites 0
ℹ pass 2
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 12.2491


$ node --check index.js → 0


$ node --check client.js → 0

```

## win-r2-desktop-ui (manual)

- [ ] 面板开关/关键词设置逐项点按
- [ ] 双实例：保留旧实例，触发倒计时，确认旧实例只读、唤醒当前窗口
- [ ] 旧标签页/旧窗口、instance.json、bootId
- [ ] 记录 ACL、generation、PID、日志

## win-r2-web-ui (manual)

- [ ] 独立端口 + 独立 DSH_PLANBOX_DIR 启动 Web
- [ ] 重启器、旧标签页、设置、倒计时
- [ ] 记录端口、数据目录、截图路径

## win-r2-console-hm (manual)

- [ ] 切换前：记录 8899 持有 PID、console-hm 版本、token 哈希
- [ ] 停旧宿主并确认 8899 释放；两个 profile 版本一致（建议 0.8.2）
- [ ] 分别启动 Desktop 与 Web（顺序、隔离数据目录/端口）
- [ ] 每次启动后检查 8899 由新 PID 持有、console-hm 面板正常
- [ ] 手机重连测试；失败按 validation/console-hm.md 对照表记录
- [ ] 结果写入 validation/evidence/round-2/<device>.md
