# 0.9.6 宿主提问桥（console-hm 手机可见）验证记录（2026-12-18）

分支：`0.9.6`（从 `main` 的 `ca4980c` 分出；本文件记录 2026-12-18 的开发/验证过程；最终发布信息见 `docs/release-notes/0.9.6.md` 与 `RELEASE.md`）。
工作目录：`dsh-planbox-dyb/`。

## 1. 问题

- 静默模式（`chatNotice=false`）的倒计时确认卡是 PlanBox 页面合成的待交互
  （`uiSession.registerPendingInteraction` + `conversation.composer` 接管），
  只在打开的 DSH Web 页面渲染。
- console-hm 0.8.2 / 0.8.6 作为宿主插件只拦截 `approval/request`、
  `user-questions/request`，在手机端展示自己的审批/提问卡并推送；它看不到
  PlanBox 的客户端待交互。
- 因此手机端没有任何弹卡/推送；60 秒后倒计时照常由宿主执行。
- notify-me 的 Windows Toast 是另一条客户端链路，不能帮到手机。

## 2. 初版实现（agent scope；最终方案见 §21 的 root 默认）

> 本节保留初版 agent-scope 方案与当时的推断；最终方案是默认 root scope，见 §21。

- 新增 `src/countdown-question.js`：
  - `buildCountdownQuestion`：问题「将在 N 秒后自动重启 DSH（X 条待续任务）。现在立即重启吗？」
    + 英文，选项「是 / 否」；
  - `countdownDecisionFromAnswer`：把手机/宿主的 `AskUserQuestionAnswer` 映射为 `now` / `cancel` / 空；
  - `createCountdownQuestionBridge`：调用 `ctx.get('userQuestions').ask`，管理单个活动提问、
    AbortController、同一 deadline 只发一次。
- `index.js`：
  - 静默模式倒计时建立/指纹刷新/已 armed 巡检时调用 `armCountdownQuestion`；
  - 从待续项里选第一个**在线且非 subagent 的会话 Agent**（`ctx.get('agents').get(sessionId)`）；
    没有在线 Agent 时跳过宿主提问并只记一次日志；
  - 回调：`now` 复用抽取出的 `requestAutoRestartNow`（与 `/api/planbox/restart` 共用）；
    `cancel` 复用 `cancelRestartBatch`；
  - `cancelCountdownForActivity`、`performAutoRestartInner` 停止提问；
  - `/api/planbox/restart` 的 now/cancel 改走同一对 helper。
- `src/store.js`（`clearRestartState`）与 `src/restart.js`（`clearRestartWindow`、
  `disposeAutoRestartState`）停止提问。
- **带 live agent 发问**，并附带 `sessionId`。初版曾**不带 agent**（根作用域提问），
  2026-12-18 08:56:25 在本机实际倒计时中验证：
  - PlanBox 日志出现「倒计时宿主提问已发出（console-hm 等外部通道可见）」；
  - 但 `~/.dsh/dsh-console.log` 没有「[mp] 收到提问请求」记录，console-hm 没收到。
- 推断（后被 §21 的最终 root-scope 结果取代）：console-hm 的监听器只挂在作用域分发链上，根作用域提问送不到它。
  - 因此改为带 live agent，与工具提问走同一作用域分发路径。
- 带 agent 后 DSH Web 客户端也会收到 `user-questions/request` 并创建原生提问卡
  （`uiSession` 待交互 precedence：普通提问 1、plan-review 2）；为避免顶掉 PlanBox 的
  composer 仿审批卡，客户端 `registerPendingInteraction` 优先级提高到 **3**，
  桌面仍显示 PlanBox 卡；原生提问卡被“每会话最高优先级待交互”隐藏。
- `chatNotice=true`（默认）不参与本桥，仍只发会话提示。

## 3. 本地验证

- 最终计数（0.9.6）：**387** 项 = 宿主 276（274 通过 + 2 Windows 跳过）+ 客户端 55（含待交互优先级 3 断言）+ 生命周期 48 + 生命周期客户端 2 + 提问桥 6。
- 本记录的历史阶段曾记 384 / 385 / 386 项（对应不同中间提交）；最终以 387 与 `docs/evidence/2026-12-18-0.9.6-release-gates/README.md` 为准。
- 用本机 console-hm 0.8.2 的 `subscribeHostEvents` + `createPendingTracker` 做本地模拟：
  - bridge 发出的请求被 console-hm 认领，`tracker.snapshot().questions[0]` 带
    `sessionId`、问题文案、选项「是 / 否」；
  - 触发 `onPending` 推送（kind `question`）；
  - 调 `tracker.resolveQuestion({ rpcId, answers: [{ id, selected: ['是'] }] })`
    后 bridge 回调 `onNow` 执行，tracker 清空。
- 真机验证（2026-12-18 09:09，完整重启后的宿主 pid 30884，代码 `d07c220`）：用户确认电脑与手机 console-hm 都看到了弹卡。
  - 01:09:55.241 PlanBox 日志「倒计时宿主提问已发出」；01:09:55.240 console-hm 日志「[mp] 收到提问请求 q-1」；
  - 01:10:03 云端推送失败（`no-token`）并回退本机，但手机已通过实时连接看到卡；
  - 01:10:07 手机侧兑现答案（answers=1），PlanBox 日志「倒计时提问回答取消」，验证了取消链路；
  - 09:27 再测（宿主 pid 30276，运行 `1736b22`）：01:27:54.922 扫描发现项 0→1，01:27:55.605 起倒计时（角标到倒计时 **0.68 秒**）；01:27:55.603 console-hm「收到提问请求 q-1」，01:27:55.944 云端推送成功到 1 台设备；01:28:04.697 手机「由手机侧兑现 answers=1」；01:28:04.704 PlanBox「倒计时提问回答取消」；`auto-run.json` 的 `restartAt=0`、`ackFingerprint=1-5db3xf`、`restartItems=[]`，随后 tick 返回 `acknowledged`；
  - 08:56 那次（旧的不带 agent 版本）：PlanBox 有「倒计时宿主提问已发出」，但 `~/.dsh/dsh-console.log` 没有「收到提问请求」/推送——初版根作用域提问送不到 console-hm。
- 弹卡延迟（用户反馈“角标出现好一阵子弹卡才出现”）已定位并修复：
  - 01:09:30.901 扫描发现项 0→1（角标）；01:09:31.427 tick 返回 `silence`；01:09:55.232 才起倒计时；
  - 根因：启动自动续跑写入 `lastResumedAt`（01:08:49）后的 60 秒 `AUTO_SILENCE_MS` 冷却，且冷却结束时没有安排下一次 tick；
  - 修复：记录 `lastResumeUserSeq`，扫描缓存候选项 `userSeq` 更大（续跑后用户又发了消息）就立即越过冷却；否则在冷却结束时 `scheduleSilenceRetry` 补一次 tick。新增测试后 **384** 项。
  - 重载到 `1736b22` 后现场验证（2026-12-18 09:21-09:22）：boot 自动续跑写入 `lastResumedAt=01:21:08.329`、`lastResumeUserSeq=59667`；01:21:09.271 tick `silence`；冷却结束后 **01:22:09.715** 自动补了一次 tick（约 60.4 秒后，符合 `AUTO_SILENCE_MS`），证明冷却到期的补 tick 生效。该窗口内没有新的真人触发消息，所以“新真人消息绕过冷却”只在单测覆盖，未做真机复现（需下次重启后 60 秒内发触发消息）。

## 4. 待做 / 回退方案

- 已验证：电脑与手机都能看到弹卡、手机点「否」可撤销。待继续确认：手机点「是」立即执行；桌面没有同时出现原生提问卡（用户目前只反馈看到弹卡）。
- 若 console-hm 后续收不到带 agent 的提问：需要在 console-hm 侧扩展（支持 PlanBox 状态或
  通用 pending 源），或检查其监听器的 scope 注册方式，不能靠 PlanBox 单方面修复。
- 若桌面同时出现原生提问卡（优先级没起作用）：需进一步降低/隐藏原生卡的
  `user-questions/request` 展示（例如客户端拦截），或改为复用原生提问卡渲染。
- 发版前：版本号已在 `0bcbf5d` bump 到 0.9.6（package.json / CLIENT_VERSION）；仍需把
  0.9.5/0.9.6 写进内嵌 `market/index.json` 后再 npm publish（避免 dshmarket 收录继续滞后）、
  更新 release notes / RELEASE / README / 证据、全量测试与打包、合并 `main`、打 `v0.9.6` tag。
- 已知限制：没有在线 Agent 的会话不会发宿主提问（手机本次看不到）；console-hm 待办
  有效期由其 `DSH_MP_PENDING_TTL_MS`（默认 10 分钟）控制；倒计时到点仍以宿主计时为准。

## 5. Mac 设备手机看不到卡的排查顺序

Mac 端 2026-12-18 反馈“Win 验证无误、Mac 测试时手机端看不到弹卡”。先按下面顺序核对
（目前 Win 真机通过，Mac 尚未通过）：

1. **确认 Mac 实际加载的是 0.9.6 代码**。npm latest 仍是 0.9.5，0.9.6 只在 `0.9.6` 分支
   （未发布、未合并 `main`）。如果 Mac 是通过 npm / 市场安装的，它没有宿主提问桥，手机
   不可能看到卡。若是 link/git checkout：确认仓库在 `0.9.6` 最新提交（至少 `0bcbf5d`，
   当前最新 `3561474`），并且重开过 DSH。
2. **确认 Mac 的 PlanBox 设置 `chatNotice=false`**（设置里的
   「在对话里发送倒计时/重启中提示」要关闭）。默认是 `true`：此时倒计时只发会话消息，
   PlanBox 不显示 composer 卡，也不会发宿主提问，手机自然没有卡。可查 Mac 的
   `~/.dsh/planbox/config.json` 里的 `chatNotice`。
3. **确认 Mac 的 console-hm 插件已加载、手机已配对**，再看 Mac 的
   `~/.dsh/dsh-console.log` 是否出现 `[mp] 收到提问请求` 及 `push:` 结果。
4. **看 Mac 的 PlanBox 日志 `~/.dsh/planbox/plugin.log`**（0.9.6 的 `3561474` 起有更完整的
   诊断）：
   - `倒计时宿主提问已发出（session=...）` → PlanBox 已发送；
   - `倒计时宿主提问带 agent 未被接受（NO_PROVIDER），改用 root scope 重试` → 带 agent
     的提问没有被任何应答器（包括 console-hm）接住；之后若出现
     `倒计时宿主提问未被接管：NO_PROVIDER`，说明 console-hm 没在 Mac 的宿主事件链上；
   - `倒计时宿主提问跳过：没有在线可交互的会话 agent` → Mac 上该会话没有 live agent；
   - 若 PlanBox 发了、console-hm 也收到但手机无卡：查 console-hm 的推送/连接日志，
     或看 App 是否在线（云端推送失败会回退本机，App 后台时可能收不到通知）。
5. 若第 4 步卡在「带 agent 未被接受 / 未被接管」：需要拿 Mac 上 DSH/console-hm 版本、
   `plugin.log` 和 `dsh-console.log` 对应片段继续定位；目前 Windows 上带 agent 的提问可以
   被 console-hm 接住（q-1 收到并回传），而 root-scope 重试在 Windows 上未被 console-hm
   接住；`3561474` 的 root-scope 回退是诊断/兜底，不是 Mac 已验证修复。
## 7. 手机端弹卡取消链路实测（2026-12-18 11:15 本地，host 68684 / `3561474`）

在 `chatNotice=false`、`restartNoticeSeconds=180` 下，用户发送真实触发消息：

- `03:15:38.459Z` 扫描：发现项 0 → 1；
- `03:15:39.071Z` PlanBox：`倒计时宿主提问已发出（session=当前会话，console-hm 等外部通道可见）`；
- `03:15:39.070Z` console-hm：`[mp] 收到提问请求 q-1`；
- `03:15:39.278Z` console-hm：`提问卡通知已推送「session-f4cdf...」到 1 台设备（cloud）`；
- 用户确认电脑/手机可见弹卡并点「否」；
- `03:15:44.475Z` console-hm：`提问 q-1 由手机侧兑现：answers=1`；
- `03:15:44.479Z` PlanBox：`倒计时提问回答取消（1-1y8t1tl）`；
- `auto-run.json`：`restartAt=0`、`restartItems=[]`、`ackFingerprint=1-1y8t1tl`。

说明：

- 本次提问**没有触发 root scope 回退日志**，agent scope 路径直接成功；`3561474` 的 root 回退仍作为保留兜底。
- 本次 `chatNotice=false` 手机卡已可见；**「否」取消链路通过**。
- 「是」立即执行的手机端路径本轮未点，仍待单独确认。
- 测试 386 项；本机 console-hm 0.8.2，Mac DSH 0.15.1 / 0.2.3-alpha.4。

## 8. 手机端「是」立即执行实测（2026-12-18 11:34 本地，host 69685 → 70344 / `5abcf08`）

- `03:34:01.112Z` PlanBox：`倒计时宿主提问已发出（session=当前会话）`；3 分钟倒计时开始；
- `03:34:01.111Z` console-hm：`[mp] 收到提问请求 q-1`；
- `03:34:01.452Z` console-hm：提问卡通知已推送「session-f4cdf...」到 1 台设备；
- 用户确认手机端看到卡片并点「是」；
- `03:34:06.890Z` console-hm：`提问 q-1 由手机侧兑现：answers=1`；
- `03:34:07.781Z` PlanBox `autoRestarts` 新增 `via:desktop` 记录（立即执行，不等到倒计时结束）；
- `03:34:23.150Z` 旧 host 退出 `code null, signal SIGKILL`（2026-12-18 用户确认：是用户让 Trae 强制重启；不是 PlanBox/Desktop 自动路径的退出行为），新 boot `70344:1797564863217`；
- `03:34:26.000Z` 新 boot ready；`resumed=1 / failed=0`；`03:34:37.284Z` 发现项 1 → 0；`ackFingerprint=''`。

结论：**手机端「是」立即执行链路通过**。旧 host 的 SIGKILL 已确认是 Trae 强制重启造成，不属于 PlanBox 缺陷；本次功能链路和 `resumed=1` 成功。该样本夹带外部强制重启，缺少一次纯自动、旧 host `code 0` 退出的「是」立即执行样本（可选补充）。

## 9. 0.9.6 最终包与干净 profile 自验（2026-12-18 11:44 本地，HEAD `06cac39` / code `5abcf08`）

- `npm test`：**386 项通过**；`npm run ci`：通过；
- `npm pack`：**37 文件**，`shasum 6473a079…`，EOL 守卫 **30 个文本文件全部 LF**；
- 干净 `DSH_HOME` + 干净 `DSH_PLANBOX_DIR`，本地 0.9.6 tarball 安装后 3 次 `dsh web --port 0 --no-open` 启动：
  - 均 `ready (apply generation 1)`；
  - 安装到干净的 plugin 版本为 **0.9.6**；
  - 无启动/import 错误；
- 该最终包尚未 npm publish；0.9.6 发布动作（tag、market、GitHub Release）未执行。

## 10. 5abcf08 上「否」与「是」回归（2026-12-18 11:54–11:57 本地，host 71592 → 71817）

### 10.1 手机「否」（新代码取消结算）

- `03:54:21.574Z` PlanBox 发出宿主提问；
- `03:54:21.573Z` console-hm 收到 `q-1`，`03:54:22.569Z` 推送到 1 台设备；
- 用户手机点「否」；`03:55:12.224Z` console-hm `answers=1`；`03:55:12.231Z` PlanBox `倒计时提问回答取消（1-13y7f4s）`；
- `03:55:12.312Z` 扫描发现项 `1 → 0`；`restartAt=0`；
- 结论：`5abcf08` 的取消结算修复在新代码上通过，旧项未残留。

### 10.2 手机「是」（否取消后马上再触发）

- `03:55:29.486Z` 新触发重新出卡；console-hm 收到 `q-2`，`03:55:29.818Z` 推送到 1 台设备；
- 用户手机点「是」；`03:56:40.835Z` console-hm `answers=1`；
- `03:56:41.835Z` PlanBox `autoRestarts` 记录 `via:desktop`、fingerprint `1-14e1k3d`（立即执行）；
- 新 boot `71817:1797566217272`：`resumed=1 / failed=0`，`ackFingerprint=''`；
- 旧 host `71592` 在 `03:56:57.206Z` 以 `code null, signal SIGKILL` 退出；**用户随后确认本次没有使用 Trae 强制重启**。退出发生在 autoRestarts 后约 15.4 秒，符合 Desktop host 停止的 10 秒优雅 + 5 秒 SIGTERM 后 SIGKILL 上限。
- 结论：「否」后立即重新出卡、手机「是」立即执行、新 boot 续跑均已通过；**无 Trae 干预时旧 host 仍被 SIGKILL**，因此这是立即执行路径的真实残留问题（不是外部强制），干净 `code 0` 退出未达成。疑似原因：手机回答时宿主提问 provider 链尚未完全收尾，立即重启导致 host 优雅退出未完成；需进一步做 root-scope 或延后重启对照。

## 11. root-scope 对照实验（2026-12-18 13:12–13:13 本地，host 73456 → 73621 / `daf43d3`）

- 倒计时提问改为 **不带 agent 的 root scope**，日志确认：`倒计时宿主提问已发出（scope=root，session=当前会话）`；
- `05:12:17.245Z` console-hm **收到提问请求 q-1**，`05:12:18.222Z` 推送到 1 台设备；
- 用户手机点「是」；`05:13:11.483Z` console-hm `answers=1`；
- `05:13:12.437Z` PlanBox `autoRestarts` 记录 `via:desktop`（立即执行）；
- 新 boot `73621`：`resumed=1 / failed=0`；`ackFingerprint=''`；
- 旧 host `73456` 在 `05:13:27.857Z`（autoRestarts 后 15.4 秒）仍以 `code null, signal SIGKILL` 退出。

结论：

- **root scope 能送达 console-hm，手机端弹卡工作**；root-scope 不是导致收不到卡的原因（本次没有 Web 客户端 provider 参与）。
- **SIGKILL 仍然出现**，因此不应归因于 agent scope/Web provider 链悬挂；这是手机「是」立即执行路径或 DSH Desktop host 优雅退出的独立问题，仍未解决。
- 后续可在 root/agent 之间选择默认 scope，并单独验证：正常倒计时到点（不应答手机卡）时旧 host 是否也 SIGKILL，以及延迟立即重启是否能改善优雅退出。

## 12. 自然到点自动重启（手机不点击）对照 C（2026-12-18 13:20–13:23 本地，host 73621 → 73825 / `1e6dc51`）

- `05:20:07.876Z` root-scope 宿主提问发出（scope=root）；
- `05:20:07.875Z` console-hm 收到 `q-1`，推送到 1 台设备；
- 用户手机**不点击**；`05:23:07.916Z` 倒计时到点复核，执行重启；
- `05:23:07.919Z` console-hm 上 `q-1` 的 abort 通知；
- 新 boot `73825`：`resumed=1 / failed=0`；`ackFingerprint=''`；
- 旧 host `73621` 在 `05:23:24.177Z` 仍以 `code null, signal SIGKILL` 退出（到点后约 16.3 秒）。

结论：

- **自然到点也 SIGKILL**，与手机「是」立即执行无关；问题不是该立即路径特有的。
- 线索指向：当前 0.9.6 的倒计时宿主提问处于活动/未完成状态时，DSH host 的优雅退出无法在 Desktop 15 秒窗口内完成；需再做一次 **关闭宿主提问** 的对照（chatNotice=true）来确认是否由宿主提问链导致。

## 13. 关闭宿主提问对照 D（2026-12-18 13:30–13:33 本地，chatNotice=true，host 73825 → 74063 / `87e587f`）

- 临时将 `chatNotice` 设为 `true`，倒计时仅发会话提示，不发宿主提问；
- `05:30:25.654Z` 倒计时开始，3 分钟内无手机卡、用户不操作；
- `05:33:25.689Z` 到点复核，执行重启；
- console-hm 无提问请求；
- 新 boot `74063`：`resumed=1 / failed=0`；
- 旧 host `73825` 在 `05:33:46.278Z` 仍以 `code null, signal SIGKILL` 退出（到点后约 20.6 秒）；
- 测试后已恢复 `chatNotice=false`。

结论：

- **即使完全没有宿主提问、没有手机卡、没有手机点击，旧 host 仍被 SIGKILL。**
- 因此 SIGKILL 不是 PlanBox 的提问链、agent/root scope、手机立即执行或倒计时宿主问题导致；它属于当前 Mac 环境/DSH Desktop 自动重启时 host 未在 15 秒窗口内优雅退出的通用问题（Desktop 的 10 秒优雅 + 5 秒 SIGTERM + SIGKILL 上限）。
- 需要与 DSH Desktop/宿主层确认；PlanBox 功能链路（`resumed=1 / failed=0`）正常。

## 14. 实验后的默认值与 SIGKILL 处置决定（2026-12-18）

- 用户决定：**恢复 agent scope 为默认**。代码已改为默认 agent，`DSH_PLANBOX_QUESTION_SCOPE=root` 仅作为可选实验开关；root-scope 实测能收到手机卡，但未改善 host 退出，因此不改为默认。
  - **2026-12-18 晚更新：此决定已被 §21 取代**——agent scope 在手机在线时仍多次丢卡（16:51、09:04），现默认改回 root scope（`e10a8aa`）；`DSH_PLANBOX_QUESTION_SCOPE=agent` 改为对照开关。
- 用户决定：**SIGKILL 不作为 DSH Desktop 或 host 层问题处理**。不再按 host/Desktop 缺陷继续追查，也不阻塞 0.9.6；功能链路（`resumed`/续跑）保持通过。相关对照（C/D）证据保留。
- 代码提交：`e41b977`（默认 agent scope 恢复）。
- 最终复验（agent 默认，`e41b977`）：
  - `npm test`：**387 项通过**；
  - `npm run ci`：通过；
  - `npm pack`：**37 文件 / 1,107,737 B**，`sha1 7dacdb2f…`；
  - 干净 `DSH_HOME` + 干净数据目录，本地 0.9.6 tarball 安装后 3 次 `dsh web --port 0 --no-open` 启动均 `ready (apply generation 1)`；
  - 干净 profile 插件版本 **0.9.6**，无启动/import 错误。
- 0.9.6 发布（tag / npm publish / market / GitHub Release）仍未执行；测试配置仍为 `chatNotice=false`、`autoResume=true`、180 秒。

## 15. 6905f0d 最终自验（2026-12-18 16:01 本地）

- 拉取后 HEAD `6905f0d`（默认倒计时 180 秒、agent scope 默认、取消结算修复）；
- host `76001` 已加载该版本；`chatNotice=false`、`autoResume=true`、`restartNoticeSeconds=180`；
- `npm test`：**387 项通过**；`npm run ci`：通过；
- `npm pack`：**37 文件 / 1,107,743 B**，`sha1 09507ee5…`；
- 干净 `DSH_HOME` + 干净数据目录：tarball 安装后 3 次启动均 `ready (apply generation 1)`，插件版本 `0.9.6`；
- 当前无活动倒计时、无发现项；未在 Mac 执行发布。

## 16. 6905f0d 手机卡再次丢失、自然到点（2026-12-18 16:20–16:24 本地，host 76001 → 77925）

- `08:20:53.109Z` 真实用户消息触发扫描 `0 → 1`；
- `08:20:53.728Z` 发出宿主提问，日志：`scope=agent`；
- console-hm 无 `收到提问请求`，手机端无卡，用户无法点「否」；
- `08:23:53.757Z` 倒计时到点复核，执行自动重启（原始倒计时行为）；
- 新 boot `77925`：`resumed=1 / failed=0`；
- 旧 host 76001 退出 `SIGKILL`（按用户决定不作为 host/DSH 问题追查）；
- 无 Trae 干预，无助手触发；本轮只由用户真实触发消息驱动。

结论：恢复 agent 默认后，手机弹卡在本轮再次丢失；完整「否」路径验证未通过，任务自然到点重启。之前 root scope 一次成功、agent scope 多次成功/失败，说明该 Mac 环境下的宿主提问接收仍不稳定。

## 17. 6905f0d 手机「否」成功（2026-12-18 16:27–16:28 本地，host 77925，agent scope）

- `08:27:54.143Z` 真实用户消息触发扫描 `0 → 1`；
- `08:27:54.758Z` 发出宿主提问：`scope=agent`；
- console-hm `08:27:54.757Z` 收到 `q-1`，`08:27:54.944Z` 推送到 1 台设备；
- 用户手机点「否」；`08:28:06.487Z` console-hm `answers=1`；
- `08:28:06.491Z` PlanBox `倒计时提问回答取消（1-14tkobe）`；
- `08:28:06.746Z` 扫描发现项 `1 → 0`；`restartAt=0`；无重启。
- 本轮由用户真实触发消息驱动，无助手触发、无 Trae 干预；手机卡片成功到达。

## 18. 6905f0d 手机「是」尝试未收到卡、到点重启（2026-12-18 16:30–16:33 本地，host 77925 → 78450）

- `08:30:11.225Z` 真实用户消息触发扫描 `0 → 1`；
- `08:30:16.789Z` 发出宿主提问（`scope=agent`）；
- `08:30:16.985Z` console-hm `[wan] 心跳长连接被对端关闭（ECONNRESET），重试 1 次`；
- console-hm 无 `收到提问请求`；用户未看到手机卡，因此也没有任何「是」的兑现日志；
- `08:33:15.680Z` 倒计时到点复核，执行自动重启；
- 新 boot `78450`：`resumed=1 / failed=0`；`ackFingerprint=''`；
- 本轮完全是用户真实触发 + 原始倒计时到点；无助手触发、无 Trae 干预。

结论：手机端「是」路径在本轮未得到验证；手机卡再次丢失，且问题发生点伴随手机 WAN 心跳连接断开/重连。完整验证仍缺一次成功的手机「是」立即执行样本。

## 19. 6905f0d 完整验证：手机「是」立即执行成功（2026-12-18 16:35–16:36 本地，host 78450 → 78647，agent scope）

- `08:35:15.755Z` 真实用户消息触发扫描 `0 → 1`；
- `08:35:19.010Z` 发出宿主提问：`scope=agent`；console-hm 同一时刻收到 `q-1`，`08:35:19.211Z` 推送到 1 台设备；
- 手机点「是」；`08:36:20.364Z` console-hm `answers=1`；
- `08:36:20.881Z` PlanBox `autoRestarts` 记录 `via:desktop`、fingerprint `1-173l7ir`（立即执行，未等到点）；
- 新 boot `78647`：`resumed=1 / failed=0`；`ackFingerprint=''`；
- 旧 host 78450 仍 SIGKILL（按用户决定不作为 host/DSH 层问题处理）。

至此 6905f0d 的完整实机链路通过：真实触发扫描 → agent-scope 宿主提问 → console-hm → 手机卡片 → 「否」取消与清理 → 再次真实触发 → 手机「是」立即执行 → 新 boot 自动续跑。测试：387 项；CI / pack / 干净 profile 自验通过。

## 20. 6905f0d 不点卡、自然到点验证（2026-12-18 16:39–16:42 本地，host 78647 → 78824，agent scope）

- `08:39:28.830Z` 真实用户消息触发扫描 `0 → 1`；
- `08:39:29.440Z` 发出宿主提问：`scope=agent`；console-hm 收到 `q-1`，`08:39:29.614Z` 推送到 1 台设备；
- 用户不点击；`08:42:29.480Z` console-hm 上 `q-1` abort，`08:42:29.478Z` 倒计时到点复核执行；
- `08:42:30.410Z` PlanBox `autoRestarts` 记录 `via:desktop`；
- 新 boot `78824`：`resumed=1 / failed=0`；`ackFingerprint=''`；
- 旧 host 仍 SIGKILL（按用户决定不作为 host/DSH 层问题处理）。

至此 0.9.6（6905f0d）的实机验证覆盖：真实触发扫描、宿主提问、手机卡片、手机「否」、手机「是」立即执行、不点击自然到点、自动续跑均通过；旧 host 强制退出为已知、不处理项。

## 21. 改回 root scope 并真机通过（2026-12-18 17:23–17:24）

- 背景：本机（Windows 主机 pid 46936 / 21752）多次复现 agent-scope 丢卡：
  - 16:48:44 手机实时流断开（16:50:13 才重连），无效样本；
  - 16:51:01 手机实时流在线（16:50:13–16:51:19），PlanBox `scope=agent` 发出提问，console-hm 无 `收到提问请求`；
  - 14:08/14:10 agent scope 曾正常收到 q-1/q-2；16:51 之后即使 08:56 刚重开宿主，09:01:04、09:04:13 的 agent-scope 提问仍收不到（09:04:13 时手机流 09:02:25–09:04:25 在线）；
  - 09:18:57 试 root scope，日志 `scope=root` 后立即 `未被接管：NO_PROVIDER`；但手机实时流 09:17:50–09:19:00 断开，因此不是有效的 root-scope 结论。
- 修改 `e10a8aa`：默认 root scope（仍带最新待续项的 `sessionId`、要求有在线 agent）；`DSH_PLANBOX_QUESTION_SCOPE=agent` 可切回；测试 387 项与 `npm run ci` 通过。
- 有效真机验证（09:23，host pid 21752，`e10a8aa`；手机从 09:19:12 起在线）：
  - `09:23:45.615Z` 扫描发现项 0→1；`09:23:46.332Z` 检测到真人发言 seq=61385 重置额度；`09:23:46.341Z` PlanBox `倒计时宿主提问已发出（scope=root，session=session-dacac352-…）`；`09:23:46.342Z` 起 180 秒倒计时（角标到倒计时 **0.73 秒**）；
  - `09:23:46.340Z` console-hm `[mp] 收到提问请求 q-1`；`09:23:46.733Z` `提问卡通知已推送…到 1 台设备（cloud）`；用户确认手机出现弹卡并点「否」；
  - `09:24:00.770Z` console-hm `提问 q-1 由手机侧兑现：answers=1`；`09:24:00.781Z` PlanBox `倒计时提问回答取消（1-1t8wri1）`；`restartAt=0`、`restartItems=[]`、`ackFingerprint=1-1t8wri1`；`09:24:08.367Z` 扫描发现项 1→0。
- 结论：当前 DSH 0.2.3-alpha.4 + console-hm 0.8.3 上，**root scope + 手机 App 在线**能让手机收到弹卡并回传「否」；agent scope 在相同条件下多次送不到 console-hm。因此 0.9.6 默认改为 root scope。
- 操作前提：触发倒计时时手机 App 必须在线（本机 16:48、09:18 的失败样本都发生在手机实时流断开时；09:18 的 root scope 直接 `NO_PROVIDER`）。手机离线时 root scope 也无法生成手机卡。

## 22. root 默认版本手机「否」验证（2026-12-18 17:38 本地，host 79780 / `d9887ea`）

- `09:38:03.921Z` 真实用户消息触发扫描 `0 → 1`；
- `09:38:04.534Z` 发出宿主提问：`scope=root`；console-hm 收到 `q-1`，`09:38:04.756Z` 推送到 1 台设备；
- 手机点「否」；`09:38:15.279Z` console-hm `answers=1`；
- PlanBox 记录 `倒计时提问回答取消（1-tgpflj）`，`restartAt=0`；`09:38:16.529Z` 扫描 `1 → 0`；
- 无重启；本轮由真实用户消息驱动，无助手触发/无 Trae 干预。

## 23. root 默认版本手机「是」验证（2026-12-18 17:40–17:41 本地，host 79780 → 80060 / `317a737`）

- `09:40:29.195Z` 真实用户消息触发扫描 `0 → 1`；
- `09:40:32.659Z` 发出宿主提问：`scope=root`；console-hm 收到 `q-2`，`09:40:33.020Z` 推送到 1 台设备；
- 手机点「是」；`09:41:38.118Z` console-hm `answers=1`；
- `09:41:38.895Z` PlanBox `autoRestarts` 记录 `via:desktop`、fingerprint `1-ubmeeo`（立即执行）；
- 新 boot `80060`：`resumed=1 / failed=0`；`ackFingerprint=''`；
- 旧 host 仍 SIGKILL（按用户决定不作为 host/DSH 层问题处理）。

至此 root 默认版本（d9887ea / 317a737）手机「否」「是」两条路径均验证通过；本轮由真实用户触发消息驱动，无助手触发、无 Trae 干预。

## 24. 0.9.6 最终发布（2026-12-18）

- main 发布提交 `c526ec7`；annotated tag `v0.9.6` 对象 `b64feaa49e6681eb2b2aa850ef7a709ab16328cc` 已推 origin 与 GitHub；
- npm `dsh-planbox-dyb@0.9.6` 发布：`2026-12-18T10:08:02.098Z`（`publishTimestamp=1797588482`，`gitHead=c526ec7…`，37 文件 / 1,101,059 B packed / 1,671,196 B unpacked / shasum `2c8adeb1…`）；
- 最终门禁（测试 387、Node 20.5、CI、pack、干净 profile 3 次启动）、市场索引回填与发布后待办见 `docs/evidence/2026-12-18-0.9.6-release-gates/README.md`；
- macOS 0.9.6 已验证通过（用户确认，2026-12-18）；GitHub Release `v0.9.6` 已发布（2026-12-18T10:19:44Z），历史 `v0.9.5`、`v0.9.4` 也已于 2026-12-18 补建。
