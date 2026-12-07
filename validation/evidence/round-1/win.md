# win · round 1

- commit: `6ede5a8`
- platform: win32/x64
- hostname: [host]
- node: v24.21.0

## win-r1-tests

```
$ npm test → 0
…x-dyb] tick {"action":"no-restart-path"}
[planbox-dyb] tick {"action":"no-restart-path"}
[planbox-dyb] tick {"action":"no-exit"}
[planbox-dyb] tick {"action":"countdown","restartAt":1796660827000,"seconds":60}
✔ boot auto-resume runs once per bootId and again for a new boot (15.0045ms)
✔ boot auto-resume skips disabled and conflicting setups without writing state (6.8953ms)
✔ a boot with no sessions stays retryable for the same bootId (8.4819ms)
✔ concurrent boot calls share one execution for the same bootId (6.7552ms)
✔ boot auto-resume treats an empty pending list as done without resuming (6.9614ms)
✔ idle restart requires resumable tasks and settles advanced siblings (8.2499ms)
✔ idle restart honours the exact one-minute cooldown before listing sessions (9.4977ms)
✔ the failure attempt cap blocks only a matching failed batch (15.624ms)
✔ supervisor mode exits 75 without spawning while builtin mode spawns and exits 0 (8.4742ms)
✔ restart announcements skip abnormal sessions (6.6984ms)
✔ a restart announces 重启中 in the target session before exiting (5.7049ms)
✔ auto restart uses a one-shot budget per user message (10.08ms)
✔ legacy permission seqs migrate to a spent budget (3.8251ms)
✔ a deadline tick still restarts after the budget was spent (7.3237ms)
✔ the builtin path blocks when no relauncher is available and never queues a restart (6.3946ms)
✔ an async relauncher that fails never exits the host (6.2436ms)
✔ a missing appExit stops before the relauncher and writes no state (4.2113ms)
✔ boot failures accumulate attempts and a later success resets the failure record (17.1644ms)
✔ a thrown resume is recorded as an error and exposed through lastAuto (43.1852ms)
✔ lastAuto success payload has the documented shape and auto-ack hides the banner (16.826ms)
✔ the auto-ack route clears acknowledged failures and keeps the retry budget until the list is empty (20.0239ms)
✔ anchor guard ignores assistant follow-ups but skips later user messages (0.8409ms)
✔ anchor guard conservatively skips unreadable sessions but keeps readable siblings (0.3094ms)
✔ boot early-return keeps the 30-minute restart budget (7.3149ms)
✔ a stale desktop bridge rolls back its budget entry (8.5201ms)
[planbox-dyb] tick {"action":"already-handled"}
✔ a tick that was already in flight does not arm a countdown after boot resumed (26.114ms)
[planbox-dyb] tick {"action":"countdown","restartAt":10060000,"seconds":60}
✔ a confirmation card cannot restart after the batch was already handled (42.1984ms)
[planbox-dyb] tick {"action":"manual-only"}
✔ model-registered tasks join the auto chain (3.8407ms)
[planbox-dyb] tick {"action":"manual-only"}
✔ manual-only queue does not trigger an automatic restart (3.5474ms)
[planbox-dyb] tick {"action":"manual-only"}
✔ a manually registered task without a source field is still excluded (3.8249ms)
✔ boot auto-resume skips manual tasks (6.7084ms)
✔ boot auto-resume still resumes entries after the user kept chatting (5.9829ms)
✔ boot auto-resume does not settle a batch just because the user replied (5.5102ms)
[planbox-dyb] tick {"action":"countdown","restartAt":10060000,"seconds":60}
[planbox-dyb] tick {"action":"canceled-before-execute","fingerprint":"1-1hbrp4o"}
✔ cancel during the in-flight restart wins over execution (65.8459ms)
[planbox-dyb] tick {"action":"restart-supervisor","fingerprint":"1-ara98m"}
✔ a performed restart is recorded and old budget entries expire with the window (5.1577ms)
✔ re-enabling and acknowledging reset the restart budget (6.2882ms)
[planbox-dyb] tick {"action":"boot-in-flight"}
✔ a tick never arms a countdown while the boot resume is still in flight (18.8423ms)
ℹ tests 37
ℹ suites 0
ℹ pass 37
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 451.9806
✔ keyword input helpers split one regex per line (3.1072ms)
✔ stale boot comparison uses process start time and ignores pid or malformed ids (0.4427ms)
ℹ tests 2
ℹ suites 0
ℹ pass 2
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 8.6146


$ node --check index.js → 0


$ node --check client.js → 0

```

## win-r1-desktop (manual)

- [ ] 安装/升级 0.9.0 到 Desktop profile
- [ ] 面板/开关/倒计时/取消/桥/看门狗
- [ ] 双实例：旧实例只读、唤醒当前窗口
- [ ] 记录 ACL、bootId、instance.json

## win-r1-web (manual)

- [ ] 独立端口/独立 DSH_PLANBOX_DIR 启动 Web
- [ ] 重启器/旧标签页/设置
- [ ] 记录端口、数据目录、日志
