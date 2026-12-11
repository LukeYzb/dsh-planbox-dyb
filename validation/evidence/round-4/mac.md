# mac round-4 复验 5a57e89（2026-12-10）

- 仓库：main @ e8f65fc（代码 5a57e89）
- 设备：mac Desktop DSH 0.2.3-alpha.3

## 已完成

1. `npm test`：296 项通过（宿主 214 = 213 通过 + 1 跳过、客户端 43、生命周期 37 + 2）
2. `npm run ci`：通过
3. `node --check index.js`：通过
4. 回环防护：
   - `POST /api/planbox/config`，`Origin: http://evil.example` → **403**
   - 同请求 `Origin: http://127.0.0.1:<port>` → **401**（鉴权在插件之前，符合预期）
5. 取消语义（单测覆盖，全过）：
   - `session activity cancels the countdown immediately`
   - `deadline cancels the restart when the user keeps talking`
   - `negative phrase earlier in the tail does not cancel a later explicit trigger`
   - `a matching scan candidate survives a non-cancelling follow-up`
6. 瞬时锁/重试（单测覆盖，全过）：
   - `a transient unreadable read keeps the armed countdown`
   - `renameWithRetry retries transient locks and surfaces real errors`
   - `a boot with no sessions stays retryable for the same bootId`
7. Desktop 桥能力静态确认：
   - DSH Desktop app.asar 含 `restartHarness` 10 处；
   - 当前宿主版本 ≥0.2.3-alpha.3，具备桥接口。
   - 注意：当前运行进程仍加载 9259f9f，**尚未加载 5a57e89**。

## 未完成 / 待条件

- Desktop ≥0.2.3-alpha.3 的实时链路（倒计时→写桥→ack→重启→续跑）：需要重启加载 5a57e89 后用真实触发消息验证；
- 0.2.2-rc.x 的 hasBridge=false 降级：当前 mac 宿主不是该版本，N/A（需 Win/旧版宿主验证）；
- active write handle 实机重试：仅单测覆盖，未在忙会话上实测 `status=retry`；
- 角标 15 秒更新：代码已含 panel-closed refresh（45acfae/2dfcf17），未完成实机登记观察（AX 未找到“加入计划任务”按钮，无法注入真实任务）。

## 结论

- 代码与单测：**PASS**
- 实机链路：**PENDING**（需重启加载 5a57e89 后完成）
- 任务状态：保持 needs-human，不标记 done。

## 补充：实机桥链路（重启加载 5a57e89 后）

- 旧 boot：`7890:1796885364522`（pid 7890）
- 新 boot：`8029:1796885547319`（pid 8029）
- 日志：
  - 06:51:10 `tick {"action":"countdown","restartAt":1796885529074,"seconds":60}`
  - 06:52:26 `wake-window start`
  - 06:52:29 新 boot `ready (apply generation 1)`
- `auto-run.status=done`、`resumed=1`、`failed=0`
- `autoRestarts=[{"fingerprint":"1-1xcu1o6","via":"desktop"}]`
- 结论：Desktop ≥0.2.3-alpha.3 的 倒计时→写桥→ack→重启→续跑 **PASS**。

## 仍待验证

- active write handle 实机 `status=retry`；
- 角标 15 秒实机；
- 0.2.2-rc.x `hasBridge=false` 降级（本机 N/A）。

## 补充：加载 c13f383 后的回环/桥探测（2026-12-10 16:31）

- 新 PID 9185，boot `9185:1796891466487`
- `plugin.log`：`bridge-ping visible=true hasBridge=true desktop=true`（客户端桥能力探测通过）
- HTTP 探测：
  - `POST /api/planbox/config`，`Origin: http://evil.example` → **403**
  - 同请求 `Origin: dsh-app://app` → **403**（返回早于 PlanBox 日志，属宿主层拦截；插件 `loopbackGuard` 代码已允许 `dsh-app:`）
  - 同请求无 Origin、裸回环 Host → **401**（鉴权层，非回环拦截）
- 结论：非回环写操作被拒；dsh-app 放行在插件代码层成立，实机被宿主更外层 CSRF 先拦，需在客户端真实请求路径复验。

## 用户确认补充（2026-12-11）

- `active write handle` 实机 `status=retry`：用户确认已验证通过；
- 角标 5 秒实机：用户确认已验证通过；
- 0.2.2-rc.x `hasBridge=false` 降级：本机 N/A。

> 本节是用户口头确认的补充记录，未新增原始日志附件；原始日志以设备侧为准。
