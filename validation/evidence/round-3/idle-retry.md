# 「发现」任务不重启：idle 重试修复

- 现象：用户消息命中触发词后计划箱出现「发现」，但没有倒计时/重启。
- 现场日志（2026-12-08 12:42）：
  - `session status running=false`
  - 连续 `tick {"action":"busy"}` ×3
  - 之后没有新的 tick，任务停在「发现」。
- 根因：turn/end 后的 tick 来得太早，`idleState` 因 `idleMinutes=1` 返回 `recent`；代码只 return busy，没有在空闲阈值到达后再巡检。
- 修复：
  - `idleState` 返回 `latest`；
  - `autoRestartTickInner` 在 `reason==='recent'` 且为真实巡检时，挂一个到 `latest + idleMinutes` 的一次性重试（unref）；
  - `clearIdleRetry()` 在新 tick/插件释放时清理，避免重复定时器。
- 验证：`npm test` 267 项通过；`idleState` 单测断言 latest/recent。
- 待验证：重启加载后，真实用户消息 → 「发现」→ 1 分钟后倒计时 → 重启。

## 外部重启失败记录（2026-12-08 12:49）

- 使用 `nohup bash -c 'kill App; sleep; open -a DSH Desktop'` 重启，App 退出后包装 shell 被一并终止，日志只有 `restart start`，`open` 未执行，需要用户手动启动。
- 结论：不要用 App 子进程的 nohup 做重启；应使用 PlanBox Desktop bridge，或 `validation/scripts/restart-dsh-macos.sh`（launchctl 托管，脱离 App 生命周期）。
