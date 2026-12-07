# mac · round 2

- commit: `39232a8`
- platform: darwin/arm64
- hostname: 192.168.10.179
- node: v24.21.0

## mac-r2-tests

```
$ npm test → 0
…tick {"action":"no-exit"}
[planbox-dyb] tick {"action":"countdown","restartAt":1796662359926,"seconds":60}
✔ boot auto-resume runs once per bootId and again for a new boot (20.524875ms)
✔ boot auto-resume skips disabled and conflicting setups without writing state (28.69025ms)
✔ a boot with no sessions stays retryable for the same bootId (16.649708ms)
✔ concurrent boot calls share one execution for the same bootId (18.756458ms)
✔ boot auto-resume treats an empty pending list as done without resuming (13.916125ms)
✔ idle restart requires resumable tasks and settles advanced siblings (12.706042ms)
✔ idle restart honours the exact one-minute cooldown before listing sessions (28.806083ms)
✔ the failure attempt cap blocks only a matching failed batch (48.106834ms)
✔ supervisor mode exits 75 without spawning while builtin mode spawns and exits 0 (34.369ms)
✔ restart announcements skip abnormal sessions (14.489667ms)
✔ a restart announces 重启中 in the target session before exiting (14.174833ms)
✔ auto restart uses a one-shot budget per user message (16.229083ms)
✔ legacy permission seqs migrate to a spent budget (14.605583ms)
✔ a deadline tick still restarts after the budget was spent (13.427583ms)
✔ the builtin path blocks when no relauncher is available and never queues a restart (19.049709ms)
✔ an async relauncher that fails never exits the host (24.640042ms)
✔ a missing appExit stops before the relauncher and writes no state (16.478583ms)
✔ boot failures accumulate attempts and a later success resets the failure record (19.432208ms)
✔ a thrown resume is recorded as an error and exposed through lastAuto (27.55425ms)
✔ lastAuto success payload has the documented shape and auto-ack hides the banner (18.133958ms)
✔ the auto-ack route clears acknowledged failures and keeps the retry budget until the list is empty (42.668125ms)
✔ anchor guard ignores assistant follow-ups but skips later user messages (0.398042ms)
✔ anchor guard conservatively skips unreadable sessions but keeps readable siblings (0.134583ms)
✔ boot early-return keeps the 30-minute restart budget (7.712542ms)
✔ a stale desktop bridge rolls back its budget entry (15.788875ms)
[planbox-dyb] tick {"action":"already-handled"}
✔ a tick that was already in flight does not arm a countdown after boot resumed (19.840667ms)
[planbox-dyb] tick {"action":"countdown","restartAt":10060000,"seconds":60}
✔ a confirmation card cannot restart after the batch was already handled (42.199042ms)
[planbox-dyb] tick {"action":"manual-only"}
✔ model-registered tasks join the auto chain (13.382291ms)
[planbox-dyb] tick {"action":"manual-only"}
✔ manual-only queue does not trigger an automatic restart (11.573375ms)
[planbox-dyb] tick {"action":"manual-only"}
✔ a manually registered task without a source field is still excluded (17.565834ms)
✔ boot auto-resume skips manual tasks (22.552792ms)
✔ boot auto-resume still resumes entries after the user kept chatting (11.169083ms)
✔ boot auto-resume does not settle a batch just because the user replied (34.220083ms)
[planbox-dyb] tick {"action":"countdown","restartAt":10060000,"seconds":60}
[planbox-dyb] tick {"action":"canceled-before-execute","fingerprint":"1-1hbrp4o"}
✔ cancel during the in-flight restart wins over execution (61.671292ms)
[planbox-dyb] tick {"action":"restart-supervisor","fingerprint":"1-ara98m"}
✔ a performed restart is recorded and old budget entries expire with the window (10.274292ms)
✔ re-enabling and acknowledging reset the restart budget (15.481916ms)
[planbox-dyb] tick {"action":"boot-in-flight"}
✔ a tick never arms a countdown while the boot resume is still in flight (29.459167ms)
ℹ tests 37
ℹ suites 0
ℹ pass 37
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 781.805333
✔ keyword input helpers split one regex per line (2.800959ms)
✔ stale boot comparison uses process start time and ignores pid or malformed ids (0.2155ms)
ℹ tests 2
ℹ suites 0
ℹ pass 2
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 5.898959


$ node --check index.js → 0


$ node --check client.js → 0

```

## mac-r2-desktop-ui (manual)

- [ ] 当前 DSH Desktop（profile link 到仓库）确认插件版本与 HEAD 一致
- [ ] 面板开关/关键词设置/倒计时取消
- [ ] Desktop bridge/看门狗：记录 bridgeReady/desktopBridge/日志
- [ ] 旧窗口退役；instance.json 与 auto-run.bootId 一致
- [ ] 记录 PID、bootId、截图路径

## mac-r2-web-ui (manual)

- [ ] 浏览器打开当前 Desktop 的 Web 端点（64429）验证 Web 客户端
- [ ] 如需 CLI Web：独立端口 + 独立 DSH_PLANBOX_DIR 启动，不共享当前数据目录
- [ ] 旧标签页关闭/遮罩、设置、倒计时取消
- [ ] 记录 URL、端口、数据目录、截图路径
