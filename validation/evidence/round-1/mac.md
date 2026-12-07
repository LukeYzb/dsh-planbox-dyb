# mac · round 1

- commit: `97986b3`
- platform: darwin/arm64
- hostname: 192.168.10.179
- node: v24.21.0

## mac-r1-tests

```
$ npm test → 0
…on":"no-restart-path"}
[planbox-dyb] tick {"action":"no-exit"}
[planbox-dyb] tick {"action":"countdown","restartAt":1796660574727,"seconds":60}
✔ boot auto-resume runs once per bootId and again for a new boot (6.035458ms)
✔ boot auto-resume skips disabled and conflicting setups without writing state (4.714416ms)
✔ a boot with no sessions stays retryable for the same bootId (2.854791ms)
✔ concurrent boot calls share one execution for the same bootId (1.890958ms)
✔ boot auto-resume treats an empty pending list as done without resuming (2.191375ms)
✔ idle restart requires resumable tasks and settles advanced siblings (2.528917ms)
✔ idle restart honours the exact one-minute cooldown before listing sessions (3.885916ms)
✔ the failure attempt cap blocks only a matching failed batch (5.983458ms)
✔ supervisor mode exits 75 without spawning while builtin mode spawns and exits 0 (4.093958ms)
✔ restart announcements skip abnormal sessions (2.571416ms)
✔ a restart announces 重启中 in the target session before exiting (1.527792ms)
✔ auto restart uses a one-shot budget per user message (2.9695ms)
✔ legacy permission seqs migrate to a spent budget (1.825166ms)
✔ a deadline tick still restarts after the budget was spent (3.867833ms)
✔ the builtin path blocks when no relauncher is available and never queues a restart (1.937583ms)
✔ an async relauncher that fails never exits the host (1.040375ms)
✔ a missing appExit stops before the relauncher and writes no state (0.935542ms)
✔ boot failures accumulate attempts and a later success resets the failure record (2.542833ms)
✔ a thrown resume is recorded as an error and exposed through lastAuto (15.331458ms)
✔ lastAuto success payload has the documented shape and auto-ack hides the banner (3.921666ms)
✔ the auto-ack route clears acknowledged failures and keeps the retry budget until the list is empty (4.4365ms)
✔ anchor guard ignores assistant follow-ups but skips later user messages (0.851917ms)
✔ anchor guard conservatively skips unreadable sessions but keeps readable siblings (0.152167ms)
✔ boot early-return keeps the 30-minute restart budget (1.929084ms)
✔ a stale desktop bridge rolls back its budget entry (2.056417ms)
[planbox-dyb] tick {"action":"already-handled"}
✔ a tick that was already in flight does not arm a countdown after boot resumed (8.508417ms)
[planbox-dyb] tick {"action":"countdown","restartAt":10060000,"seconds":60}
✔ a confirmation card cannot restart after the batch was already handled (34.085709ms)
[planbox-dyb] tick {"action":"manual-only"}
✔ model-registered tasks join the auto chain (1.871125ms)
[planbox-dyb] tick {"action":"manual-only"}
✔ manual-only queue does not trigger an automatic restart (1.744708ms)
[planbox-dyb] tick {"action":"manual-only"}
✔ a manually registered task without a source field is still excluded (1.726041ms)
✔ boot auto-resume skips manual tasks (1.798042ms)
✔ boot auto-resume still resumes entries after the user kept chatting (2.243333ms)
✔ boot auto-resume does not settle a batch just because the user replied (1.86ms)
[planbox-dyb] tick {"action":"countdown","restartAt":10060000,"seconds":60}
[planbox-dyb] tick {"action":"canceled-before-execute","fingerprint":"1-1hbrp4o"}
✔ cancel during the in-flight restart wins over execution (53.10375ms)
[planbox-dyb] tick {"action":"restart-supervisor","fingerprint":"1-ara98m"}
✔ a performed restart is recorded and old budget entries expire with the window (4.409625ms)
✔ re-enabling and acknowledging reset the restart budget (2.177792ms)
[planbox-dyb] tick {"action":"boot-in-flight"}
✔ a tick never arms a countdown while the boot resume is still in flight (13.542ms)
ℹ tests 37
ℹ suites 0
ℹ pass 37
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 213.867416
✔ keyword input helpers split one regex per line (2.324708ms)
✔ stale boot comparison uses process start time and ignores pid or malformed ids (0.215625ms)
ℹ tests 2
ℹ suites 0
ℹ pass 2
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 6.0475


$ node --check index.js → 0


$ node --check client.js → 0

```

## mac-r1-ui (manual)

- [ ] Web：面板/设置/倒计时/旧标签页
- [ ] Desktop：面板/桥/看门狗/旧窗口
- [ ] 记录 DSH 版本、commit、PID、截图路径
