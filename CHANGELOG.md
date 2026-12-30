# 更新日志

格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号用语义化：
开发中的改动记在 `-dev` 下，两台设备以版本号判断对方装的是哪一份。

## [1.0.0] — 未发布

### 排除词否定近邻与迁移修复（2026-12-30）

- 默认排除词新增：触发词前后 3 字内出现「没有/没/无/未/不/别/勿/莫」等否定词时不登记，避免“没有等待重启后执行，继续……”被误判为「发现」。
- 配置迁移（CONFIG_VERSION 6）：0.9.9 的 6 条默认排除词自动迁移到新的 8 条；迁移时保留 `autoResume`、`chatNotice`、`idleMinutes`、`restartNoticeSeconds`、`injectPolicy` 等用户开关，自定义排除词保留。
- 测试：新增近邻否定边界、旧默认迁移、v5 配置迁移保留开关与扫描层正反例；当前 418 项（宿主 294、客户端 58、生命周期 53、生命周期客户端 2、提问桥 11）。

## [0.9.9] — 2026-12-25

### 「否」取消改为「取消但保留」（2026-12-25）

- 点「否」/接口 cancel 只撤掉当前倒计时窗口：不写 consumed/settled，发现项留在面板并继续参与自动链；本轮预算保持已用，取消不再把本批指纹写进 ack，避免同一发现被永久压住。
- 下一句真人消息统一按新一轮处理（包括发消息撤掉正在跑的倒计时，取消「叫停不退款」）：释放本轮预算并清掉取消状态；该回合回复完成后，只要还有任意 scan「发现」，就重新起倒计时（默认 180 秒，期间还能再点「否」）。预算与巡检保持全局。
- 取消后的发现仍按普通「发现」展示，不再显示此前实现的「本轮已取消」标签。
- 倒计时提示同步说明「先撤本轮，该回合结束后若仍有待续任务会再次倒计时」。
- **宿主提问失败后重试**（2026-12-25）：倒计时宿主提问收到空回答或 `NO_PROVIDER` 后，提问桥每 5 秒重试同一提问，直到倒计时截止；不重置倒计时，明确「是/否」、取消、执行或插件停止会结束重试。日志记录重试次数、剩余秒数和空回答形态，便于区分手机离线与提问未送达。新增 4 个提问桥重试 / stop / 窗口截止用例。
- **提问分发诊断**：倒计时首次发出宿主提问时记录 `user-questions/request` 的当前监听顺序（所属插件、global/prepend、是否已移除），用于定位 console-hm 为什么没有进入提问链；只写日志，不改变提问行为。
- 已把 console-hm 0.9.3 漏卡问题记录到 [docs/evidence/2026-12-25-0.9.9-console-hm-listener/README.md](docs/evidence/2026-12-25-0.9.9-console-hm-listener/README.md)：监听链在手机 `mp-ws` 断线后缺少 console-hm 的 `claimed` 监听；PlanBox 侧重试正常，修复方向在 console-hm 的监听生命周期。
- 测试：更新/新增取消保留、取消后的预算、下一轮释放与发现保留用例；当前 414 项（宿主 290、客户端 58、生命周期 53、生命周期客户端 2、提问桥 11）。Mac 与 Windows 实机验证记录见 [docs/release-notes/0.9.9.md](docs/release-notes/0.9.9.md)。

## [0.9.8] — 2026-12-24

### 维护补丁（2026-12-24）

- **Node 20 CI 失败修复**：`startScanTracked` 的扫描硬超时守卫定时器此前调用 `unref()`，在 Node 20 的 `node:test` 下测试进程提前收尾，`host.test.mjs` 挂起用例被判取消并连坐取消后续用例（退出码 1）。移除该 `unref()`（`tracked.finally()` 已有 `clearTimeout`），Node 20 五个测试文件与 Node 24 `npm run ci` 全部通过；GitHub Actions Node 20/24 矩阵恢复 success。分析见 `docs/evidence/2026-12-24-0.9.7-ci-node20-failure/README.md`。

## [0.9.7] — 2026-12-24

### 界面截图更新（2026-12-23）

- 以当前面板交互重渲 6 张 3200×1800 截图（中英各 3 张）：任务行带可编辑备注框；行内动作统一为「建议 / 详情 / 忽略」；中断恢复只保留底部「中断恢复 (N)」；成功场景只展示参与自动继续的「发现」任务；失败提示放到展开行内，不再画第二条整宽横幅。
- `normal` 增加 0.9.7 的恢复等待提示；倒计时判断卡/宿主问询卡属于 composer 状态，保留在图注范围说明中，不混入纯面板图。
- 同步 `screenshots.json`、根/包 README 图注、`mockup/market-v2/README.md`、`RELEASE.md` 截图数量说明；`pure6/` 备用图同步为同源 3200×1800 版本。
- 2026-12-24 复核修订：按当前面板把标题恢复为「计划箱 / PlanBox」且去掉数量角标；分组行隐藏重复标题并显示分组条数；恢复提示改成当前 `.dpb-notice` 样式；meta 统一锚点在前；`screenshots.json` 升至 version 4。

### 维护补丁（2026-12-23）

- **自定义回答的安全解析**：宿主提问的自定义文本回答（`selected` 为空、`custom` 非空）现在先做全句否定判断，再只接受由明确肯定词组成的短回答；`not now`、`do not restart`、`don't restart`、`这个不太好`、`重启不太方便` 等不再被误判为立即重启。点选「是/否」的逻辑保持不变。
- **取消后立即刷新**：取消倒计时批次后主动让扫描缓存失效（保留逐会话缓存），不再等 `/pending` 的 10 秒缓存到期才撤下旧项。
- **倒计时到点后的提示与刷新**：静默判断卡（composer 与页面浮层）在 `restartAt` 已过期时显示「倒计时已到点，会在当前回合结束后自动重启」而不是 0 秒；`RestartBanner` 不再对过期截止时间按 500ms 重复请求 `/state`，并忽略慢的旧响应，避免已取消的卡被乱序恢复。
- **测试环境隔离**：生命周期测试在加载时清掉外部可能设置的 `DSH_PLANBOX_QUESTION_SCOPE`；agent scope 用例改用 `try/finally` 恢复环境，失败也不会污染后续默认 root 用例。
- **跨会话重启额度误阻塞**：重启额度改为按时间基线判断；预算占用后，任意会话的新真人消息（事件时间晚于预算时间；事件丢失时对所有会话尾部最多 200 条核对）都会释放额度，不再拿不同会话的 `userSeq` 互相比较；旧状态在加载时补齐 `restartBudgetAt` 时间基线。
- **取消倒计时后误重启**：用户叫停倒计时的那句话现在同步推进 `restartBudgetAt` 与 seq 水位（状态回落取消路径也带出消息时间），不再被时间兜底当成新一轮；新增同会话/跨会话取消、取消后更晚新消息、status 回落与 apply 事件接线回归用例。
- **扫描与到点核对加固**：tick 挂倒计时前复查 `scanEpoch`，失效批次改为按最新状态重算；全量扫描增加硬超时并提升代际防止迟到结果回写；到点/状态回落核对用户发言时，除倒计时绑定的会话外，还按预算时间检查有更新的其他会话；预算时间兜底写入前重读状态，避免覆盖并发取消。
- **异常中断恢复不再“投递即默认完成”**：中断恢复改用与目标回合绑定的内存 attempt；投递成功不再写 dismissed，也不再用旧 `userSeq` 的 consumed/pending 压制异常项；只有目标回合的 `turn/end` 才能结算，旧或无关回合结束会被忽略。失败、再次中断、宿主退出或 attempt TTL 到期后释放，中断项重新出现；正常完成后旧缓存的中断项也不会被 2 分钟保底复活。恢复成功后面板提示正在等待本轮结果。
- **客户端细节**：恢复等待提示只在本次确有异常中断项恢复成功时显示；`RestartBanner` 的 focus/visibility 刷新增加 500ms 去重且隐藏时不刷新；宿主侧倒计时待交互的 title 改为动态读取，到点后自动切换延迟文案。
- **安全加固**：`/api/planbox/client-error` 按实际读取字节限制请求体（覆盖无 `Content-Length`/流式请求）；脱敏新增 `Authorization: Token`、`X-Api-Key` 与 JSON 敏感字段形态；日志去除 Unicode 行分隔与双向控制字符；README/OPERATIONS 补充 Windows ACL 与日志分享脱敏说明。
- 测试调整：新增自定义否定/肯定回答用例、扫描缓存失效断言、RestartBanner 延迟/时序门与双语文案断言；新增异常中断恢复 attempt、旧回合/旧 consumed、`userSeq=0`、TTL、进程重启与重复投递、取消倒计时回归、跨会话核对、扫描硬超时/失效批次、apply 预算接线与流式请求体超限的 host 用例。当前测试数见 `RELEASE.md` 的 0.9.7 小节。

## [0.9.6] — 2026-12-18

### 宿主提问默认改为 root scope（2026-12-18）

- 现象：agent scope 下 PlanBox 日志有 `倒计时宿主提问已发出`，手机实时流在线（如 16:51、09:04），但 console-hm 始终没有 `收到提问请求`，手机无卡；09:01/09:04 在刚重开的宿主上仍复现。
- 根因：DSH 0.2.3-alpha.4 的 `user-questions/request` 按 scope 过滤；agent-scope 提问没有进入 console-hm 的 root 级宿主监听链（手机在线时 root-scope 提问能送达，见下）。手机离线时 root scope 会以 `NO_PROVIDER` 结束（09:18 实测），验证时必须保证手机 App 在线。
- 修改：`armCountdownQuestion` 默认改为 **root scope**（不带 agent；仍从最新在线会话项取 `sessionId`，无在线 agent 时跳过）；需要对照时设 `DSH_PLANBOX_QUESTION_SCOPE=agent`。默认倒计时为 180 秒。
- 真机验证（09:23，host pid 21752，`e10a8aa`）：扫描发现项到起倒计时 **0.73 秒**；PlanBox 日志 `scope=root`；console-hm 收到 `收到提问请求 q-1` 并 0.39 秒推送到手机；用户确认手机弹卡并点「否」；09:24:00.770 手机侧兑现 `answers=1`，PlanBox 记录 `倒计时提问回答取消`，`auto-run.json` 的 `restartAt=0`、`ackFingerprint=1-1t8wri1`。测试 **387** 项与 `npm run ci` 通过。

### 默认倒计时改为 180 秒（2026-12-18）

- 用户要求：自动重启倒计时默认值从 60 秒改为 180 秒（与新用户预期和 Mac 验证口径一致；旧配置已手改 `config.json` 的保持原值）。
- 改动：`src/config.js` 的 `DEFAULT_CONFIG.restartNoticeSeconds` 60 → 180；`src/restart.js` 的 `AUTO_RESTART_NOTICE_MS` 60s → 180s（缺省回退与文案分钟数来源）；`index.js` 注释同步；`restartNoticeSeconds` 仍可在配置里调（0–600 秒，0 = 立即）。
- 文档/测试：README、market 描述同步「180 秒/180-second」；`test/host.test.mjs` 默认值与提示文案断言更新（`normalizeConfig({})` = 180、倒计时提示「将在 3 分钟后自动重启」）。

### 取消倒计时后旧发现项继续压住新触发（2026-12-18）

- 现象：手机点「否」取消后，面板仍显示旧的用户触发发现项；之后助手发送触发句，倒计时/弹卡迟迟不来，只能等事件兜底重扫或用户再发一次触发。
- 根因：`cancelRestartBatch()` 只写 `ackFingerprint` 并清 `restartItems`，没有结算这批扫描项；旧用户项 `userSeq` 仍在 consumed/pending 水位之上，被 `isStaleScanItem` 判为 live，后续新助手触发被“保留旧用户项”逻辑压住。
- 修复：`cancelRestartBatch()` 取消时按 `restartItems` 结算（有 userSeq 的 scan/abnormal 项 `markScanConsumed`，无 userSeq 的 `markScanSettled`）；新增回归断言。测试 386 项、CI 通过。

### 宿主提问 provider/scope 回退与诊断（2026-12-18）

- 现象：手机端仍收不到倒计时卡；PlanBox `倒计时宿主提问已发出`，但 console-hm 无 `收到提问请求`；电脑端 PlanBox 仿审批卡正常（客户端本地渲染）。
- 处理：`countdown-question` 在带 agent 的 `userQuestions.ask` 以 `NO_PROVIDER` 拒绝时，去掉 agent 用同一问题在 root scope 重试一次；`onRetry`/`onError` 记录回退与最终拒绝码，不再静默吞掉 `NO_PROVIDER`；新增回退单测（386 项）。
- 背景：DSH 0.15.1 / alpha.4 的用户提问按 `scopeTarget(agent, agent)` 派发；console-hm 0.8.2 的监听为 root 级 `global:false`。此前 d07c220 的 live 证据在本机 console-hm 日志中找不到对应 `收到提问请求`，需在 386 版本上重新实机验证。

### 多会话倒计时提问选错会话（2026-12-18）

- 现象：静默模式倒计时有两项待续时（当前会话 + 旧会话），PlanBox 日志 `倒计时宿主提问已发出`，但 console-hm 日志没有 `收到提问请求`，手机端看不到卡。
- 根因：提问桥分别取「第一个有在线 agent 的项」和「第一项的 sessionId」；两项顺序不同或首项 agent 不在线时会话归属错位，旧会话项还可能优先被选中，console-hm 的当前会话收不到。另无多会话回归测试。
- 修复：`countdownQuestionTarget` 选择最近待续项（`userSeq` 降序、`updatedAt` 降序）的在线非子智能体 agent，并与同一项的 `sessionId` 成对传给提问；日志带 `session=...`；新增多会话回归测试，测试 385 项。

### 判断卡兼容 console-hm：宿主提问桥（2026-12-18）

- 背景：静默模式（`chatNotice=false`）的倒计时确认卡是 PlanBox 页面合成的待交互（`uiSession.registerPendingInteraction` + `conversation.composer` 接管），只在打开的 DSH Web 页面里渲染；console-hm 手机端只查看宿主级 `approval/request` / `user-questions/request`，所以手机看不到卡、收不到推送；notify-me 的 Windows Toast 是客户端另一条链路，帮不到手机。
- 新增 `src/countdown-question.js`：倒计时开始时宿主调用 `ctx.userQuestions.ask` 发一条普通提问（“将在 N 秒后自动重启 DSH（X 条待续任务）。现在立即重启吗？”，选项「是 / 否」）；console-hm 的宿主监听会捕获、推送到手机并在手机端显示问答卡。手机答案经 waterfall 返回后映射为「立即重启」（复用 `/api/planbox/restart now` 的执行逻辑）或「取消」（写 ack、清倒计时窗口）。倒计时仍由宿主计时，到点自动执行，不等待回答。
- 初版必须带 live agent（后续最终版已改为默认 root scope，见本页 [0.9.6] 顶部条目）：初版不带 agent（根作用域提问）在 2026-12-18 08:56 的本机实测中 console-hm 没有收到（`dsh-console.log` 无「收到提问请求」），因此改为从待续会话里取一个在线、非子智能体的 Agent 发问；没有在线 Agent 时跳过并只记一次日志。带 agent 时 DSH Web 客户端也会收到 `user-questions/request` 并创建原生提问卡（uiSession 待交互优先级 1、plan-review 2），所以 PlanBox 的 `registerPendingInteraction` 优先级提高到 3，桌面仍显示 composer 仿审批卡；仍额外携带 `sessionId` 供 console-hm 关联会话标题。`chatNotice=true`（默认）模式不参与，仍只发会话提示。
- 生命周期：倒计时取消（卡片、手机回答、接口、用户发言）、到点执行、配置关闭、状态清理、插件卸载都会 abort 宿主提问；同一次倒计时只发一次；等待手机回答期间不阻塞巡检。
- 测试：**383** 项（宿主 276 = 274 通过 + 2 项 Windows 跳过、客户端 55、生命周期 45、生命周期客户端 2、提问桥单测 5）；用 console-hm 0.8.2 的 `subscribeHostEvents` + `createPendingTracker` 本地模拟确认：手机待办帧带 `sessionId`、`question/requested` 推送触发、「是」→ 决定 now、「否」→ cancel；另覆盖无在线 agent 时跳过宿主提问、客户端待交互优先级 3。
- 后续进展：最终 0.9.6 已完成手机端（root scope，需手机 App 在线）与 Windows / Mac 验证，默认倒计时 180 秒，测试 387 项，2026-12-18 发布；详见 `docs/release-notes/0.9.6.md` 与 `RELEASE.md`。

### 判断卡延迟：续跑冷却期间有新真人消息立即放行（2026-12-18）

- 现象：计划箱角标先出现，弹卡晚一阵。实测 01:09:30.901 扫描到发现项（角标），01:09:55.232 才起倒计时（弹卡），中间 tick 在 01:09:31.427 返回 `silence`。
- 根因：启动自动续跑写入 `lastResumedAt`（01:08:49），`AUTO_SILENCE_MS`（60 秒）只挡扫描类任务；角标来自扫描，但冷却期内不能起倒计时，且冷却结束时没有排下一次 tick，只能等下一次随机事件/兜底扫描，所以弹卡额外延迟。
- 修复：`autoResumeOnBoot` 记录当时的真人消息水位 `lastResumeUserSeq`；`autoRestartTickInner` 冷却时用扫描缓存/粘性发现候选项的 `userSeq` 与它比较，若有更新的真人消息（用户已重新参与）就立即越过冷却；若没有，则用 `scheduleSilenceRetry` 在冷却结束时补一次 tick（插件卸载时清理定时器），避免冷却到期后继续等随机事件。手动队列仍不受冷却影响。
- 测试：**384** 项（宿主 276 = 274 通过 + 2 项 Windows 跳过、客户端 55、生命周期 46、生命周期客户端 2、提问桥单测 5）；新增“续跑后有更新真人消息时冷却被绕过”的回归测试。

### 中断恢复提示改为“修复中断异常然后继续”（2026-12-18）

- 异常中断项恢复时不再只发 `继续 / continue`，改为发送 `修复中断异常然后继续`，并附英文 `(Fix the interruption and continue.)`，中英文会话都适用；完整上下文仍在原会话里。
- 客户端「中断恢复」确认文案（中 / 英）、README / USAGE / DESIGN 与宿主测试同步更新；按钮文案与自动续跑逻辑不变。

## [0.9.5] — 2026-12-17

### 0.9.5 收尾：长回合文本、额度节流、备注清理、死代码与 CI（2026-12-17）

- `tailMessages` 的截断规则收窄：只在自动续跑提示、倒计时提示、PlanBox 提示处截断 `turnAssistantText`；同一回合内夹入 `time-context` / `runtime-context` 注入时，前后助手文本都参与触发词扫描（修复长回合只扫到最后一段的边界）；真实用户消息仍是硬边界。
- 重启额度兜底的会话尾部读取加 15 秒节流（`BUDGET_FALLBACK_MIN_MS`），避免用户沉默时每个 tick 都读一次事件；`userSeq=0` 且 `events()` 也不可用时仍会维持 `user-limit`（保留的限制）。
- 扫描发现已删除会话时清理 `notes.json` 里对应的 `scan:*` / `abnormal:*` 备注（`store.pruneNotes`），不再长期残留。
- 清理已停用的 `armCountdownPrompt` / `abortRestartPrompt` / `restartRuntime.prompt` 死代码（静默模式判断卡已由客户端 composer takeover 渲染）。
- 修复 Node 20 下推流测试被取消：SSE 心跳 interval 不再 `unref()`（连接本身保持事件循环，断开时仍会清理）；Node 20.5 与 Node 24 均跑通。
- 新增 GitHub Actions（`.github/workflows/ci.yml`）：Ubuntu + Windows × Node 20 / 24，执行 `npm test` 与 `npm run ci`。
- 测试：**376**（宿主 276 = 274 通过 + 2 项 Windows 跳过、客户端 55、生命周期 43、生命周期客户端 2）；Node 20.5 与 Node 24.21 均通过。

### 打包换行统一为 LF + 发布守卫（2026-12-17）

- 0.9.4 的 npm tarball 在 Windows 上打出 4 个 CRLF 文本文件：`LICENSE`、`scripts/planbox-supervise.sh`、`scripts/planbox-supervise.ps1`、`scripts/wake-window.ps1`；其中 `.sh` 带 CR 在 POSIX 上有执行风险，且与 Mac pack 的换行不一致（0.9.3 同样存在，属于既有打包问题）。
- 修复：`.gitattributes` 明确 `LICENSE` 与 `dsh-planbox-dyb/scripts/*.ps1` 为 LF（`*.sh` / `*.js` / `*.md` / `*.json` / `*.yml` 原已是 LF）；工作区这 4 个文件重新规范为 LF；新增 `scripts/verify-pack-eol.mjs`，按 `package.json` 的 `files` 清单 + npm 必带文件检查所有打包文本文件不得含 CR，接入 `prepack` 和 `npm run ci`。
- 验证：`verify-pack-eol` → 29 个打包文本文件全 LF；`npm pack --ignore-scripts`（36 文件，新增守卫脚本）解包后仅 PNG 二进制含 0x0D 字节，文本文件 0 个 CRLF；测试 **376** 项 + `npm run ci` 通过。
- 0.9.4 已发布不可回改，修复随 0.9.5。

### 判断卡兼容 notify-me 的 Windows 快捷审批（2026-12-17）

- 背景：notify-me 只给 `kind === 'approval'` 且带 `answer(outcome)` 的待交互生成「同意 / 拒绝」快捷按钮；PlanBox 之前的 `kind: 'planbox-restart'` 被当作未知类型，Windows Toast 只有通用「需要你操作」提示。
- 兼容层（不改 notify-me）：PlanBox 发布的待交互改为 `kind: 'approval'`，同时保留 `planboxKind: 'restart'` 供页内识别；新增 `answer(outcome)`：`allowed-once` → 立即重启，`rejected` → 取消；补 `title`（倒计时问题）供 notify-me 的 Toast 正文使用。
- 页内 composer 接管改为匹配 `planboxKind === 'restart'`，卡片仍显示「等待审批 + 否 / 是」；Windows Toast 上 notify-me 的按钮文案固定为「同意 / 拒绝」，语义分别对应「是 / 否」。
- 测试：客户端新增 approval kind、planboxKind、answer 映射与 title 断言。

### 判断卡加宽到与输入框同宽（2026-12-17）

- 反馈：composer takeover 生效，输入框已被替换；但卡片视觉上比输入框窄一点。
- 原因：卡片最大宽度用的是 `--dsh-chat-content-width`，两侧留白按审批卡规则用了 `clearance + 16px`；审批卡故意比输入卡窄 32px。
- 调整：判断卡最大宽度改用 `--dsh-composer-card-max-width`（回退 912px），外层左右留白由 `clearance + 16px` 收窄为 `clearance`，并给外层补 `box-sizing: border-box`；其余视觉不变。现在卡片与输入卡同宽。

### 判断卡改挂输入区（composer takeover），真正盖住输入框（2026-12-17）

- 反馈：上一版判断卡是页面底部的固定浮层，遮不住输入框，位置和结构也不像审批卡。
- 改为通过 ui-session 的 `registerPendingInteraction` 发布 `kind: 'planbox-restart'` 待交互（按 `restartItems` 的会话 id 各挂一份），并在 `conversation.composer` 链注册 `select` 接管输入区；`CountdownApprovalCard` 渲染与审批卡同结构的卡片（等待审批 / 否 / 是）。输入框被替换，位置、结构和样式与 DSH 审批卡一致。
- `/api/planbox/state` 新增 `restartSessions`（去重后的待续会话 id），供页面把判断卡挂到对应会话的输入区。
- 原有固定浮层保留为回退：拿不到 ui-session 或没有待续会话 id 时才使用。
- 测试：客户端新增 composer 槽、待交互 kind、`restartSessions` 与回退浮层断言；宿主新增 `/state.restartSessions` 断言；`apply` 注册槽测试同步覆盖 `conversation.composer`。

### 静默模式判断卡改为仿审批卡样式（「等待审批」，否 / 是）（2026-12-17）

- 背景：DSH 桌面端 `userQuestions.ask` 渲染的是通用提问卡，不是截图里的「等待审批」审批卡；`AskUserQuestionIntent.approval` 只有 CUA 前端识别，桌面端忽略；真正的审批服务要求回合进行中，且按钮固定为「拒绝 / 允许一次」，不能改成「是 / 否」。
- 静默模式（`chatNotice=false`）倒计时改由页面按 `/api/planbox/state` 渲染判断卡：橙色状态点 + 警告色标题条「等待审批」、正文「将在 N 秒后自动重启 DSH（X 条待续任务）。现在立即重启吗？」、左侧「否」（outline）/ 右侧「是」（primary）；配色、圆角、阴影、按钮尺寸复用 DSH 主题变量与审批卡布局，每秒刷新剩余秒数。
- 两个按钮走既有 `POST /api/planbox/restart`（`cancel` / `now`）：取消写 ack 并清倒计时，立即重启在 30ms 后检查状态再执行；错误显示在卡内。
- 宿主在静默模式不再调用 `armCountdownPrompt`（该函数保留未启用）；默认 `chatNotice=true` 仍只发会话聊天提示。
- 测试：客户端新增仿审批卡结构/文案/按钮/时钟断言；生命周期测试改为「静默模式不调 DSH 提问卡、不发会话提示」与「默认模式仍发会话提示」。

### 判断问答卡改为「是 / 否」（2026-12-17）

- 静默模式倒计时问答卡的问题改为「将在 N 分钟后自动重启 DSH（X 条待续任务）。现在立即重启吗？」；选项直接给「是」「否」（说明仍保留中英双语：是=立刻重启并续跑，否=这次不重启、任务保留）。旧的「立即重启 / Restart now」「取消 / Cancel」「确认 / Confirm」等选项值仍被识别，兼容已有回答。

### 发现项结算/额度兜底统一 + chatNotice 设置开关（2026-12-17）

- **发现项结算（助手触发且 `userSeq=0`）**：`isStaleScanItem` 对没有 `userSeq` 的助手触发项改用结算时间水位判断（未结算仍显示，`updatedAt <= settledAt` 即失效）；新增 `store.markScanSettled(sessionId, at)` 只推进 `consumedAt` 时间；`resumeSelected` 的跳过/投递成功分支以及启动携带续跑（`resumeCarriedSessions`）里，对 `userSeq<=0` 的 scan 项调用它，续跑后不再残留。
- **余额/额度兜底**：
  - 真人发言时正在倒计时：`cancelCountdownForActivity` 撤倒计时，并用新增的 `rememberRestartBudgetSeq` 推进 `restartBudgetUserSeq`（本轮额度保持已用，避免兜底把同一句发言当成新一轮而立刻再起倒计时）；
  - 真人发言时没有活动倒计时：`releaseRestartBudgetForUser` 重置额度（上一提交已有）；
  - `autoRestartTick` 在 `restartBudgetUsed` 且待续项是 `userSeq<=0` 的助手触发项时，直接读会话尾部最新真实用户 seq 兜底；占额度时 `restartBudgetUserSeq` 取状态值与待续项中的最大值，防止同一句发言再次释放额度。
- **`chatNotice` 设置开关**：设置弹窗新增复选框（中英文案）：打开设置时读取 `config.chatNotice`，保存时提交；「恢复默认」只重置关键词/排除词，不再重置该项。`chatNotice=false` 即静默模式（判断问答卡），`true` 恢复会话提示。
- 测试：**375**（宿主 275 = 273 通过 + 2 项 Windows 跳过、客户端 55、生命周期 43、生命周期客户端 2）；新增时间水位结算、额度水位/事件兜底、设置开关断言。

### 修复「重启后续跑完成但发现项不消失」与有发现项不再起倒计时（2026-12-17）

- **根因 1（误报发现项）**：`tailMessages` 的 `turnAssistantText` 原本一直累积到「上一条真实用户消息」为止；手动重启后的自动续跑提示不算真实用户消息，于是**重启前**旧助手回复里的触发句（已消费的 `重启需求：是`）被带进重启后的 `turnAssistantText` 再次匹配，09:18:04 生成了新的误报「发现」（`userSeq=0`；旧的那条在重启续跑时已 `1 → 0` 清掉）。修复：向前扫描遇到任何非真实用户消息（自动续跑/倒计时提示/注入上下文）就停止累积助手文本；`detectCandidate` 在没有新助手回复时不再回退到上一回合的 `lastAssistantText`。
- **根因 2（有发现项却没倒计时/弹窗）**：重启后 `restartBudgetUsed` 仍为 `true`，而误报项 `userSeq=0` 满足不了 `maxUserSeq > restartBudgetUserSeq`，tick 反复返回 `user-limit`，不会起倒计时。修复：`session/event` 收到真人发言且当前没有活动倒计时时调用 `releaseRestartBudgetForUser` 重置额度（有倒计时时仍走 `cancelCountdownForActivity` 并保留额度，避免「取消 → 立刻再弹」）。
- 测试：**371**（宿主 273 = 271 通过 + 2 项 Windows 跳过、客户端 54、生命周期 42、生命周期客户端 2）；新增 `turnAssistantText` 自动提示/注入边界、`detectCandidate` 不回退旧助手消息、重启额度释放单测。

### 判断问答卡取代自绘弹窗；发现/中断默认展示自动介绍（2026-12-17）

- **倒计时弹窗改为 DSH 原生判断问答卡**：静默模式（`chatNotice=false`）下用 `ctx.get('userQuestions').ask({ questions, agent, signal })`（绑定目标会话的 live agent）弹判断题：问题「将在 N 分钟后自动重启 DSH（X 条待续任务）。现在立即重启，还是取消这一次？」；选项「立即重启 / Restart now」「取消 / Cancel」。确认 → 立刻执行；取消 → 撤销倒计时并记 ack；不回答 → 到点照常执行；不产生模型回合。问答服务/agent 不可用时回退为会话提示（保证可见）；默认模式（`chatNotice=true`）仍只发会话提示。
- 新增 `abortRestartPrompt()`（`restartRuntime.prompt` 保存 controller）：`clearRestartWindow`（用户发言撤销等）、到点执行（`performAutoRestartInner`）、`/restart cancel`、插件卸载都会撤掉未回答的问答卡。
- **客户端不再渲染自绘倒计时弹窗**：删除 `.dpb-countdown*` 样式/文案、本地 1 秒时钟、取消/立即重启按钮；`RestartBanner` 回到只负责接桌面桥的 sentinel（`/state` 的 `chatNotice`/`restartCount` 字段保留）。
- **发现/中断任务输入框默认取自动生成的介绍**：与手动任务一致，所有任务的备注框默认有文本（手动 = `note || prompt`，发现/中断 = `note || snippet`）；下方展开详情仍保留 `snippet` + 锚点时间；清空备注后回退默认介绍。
- 测试：**369**（宿主 271 = 269 通过 + 2 项 Windows 跳过、客户端 54、生命周期 42、生命周期客户端 2）；新增问答卡弹出/取消/确认/无服务回退、输入框默认介绍断言。

### 所有任务统一可编辑备注 + 倒计时改为判断弹窗（2026-12-17）

- **所有任务行都按手动任务的格式渲染**：顶部是统一的 `.dpb-note-input` 可编辑备注框（最多 3 行滚动、不可调整大小、失焦或 Enter 保存、忙碌时只读）；手动任务默认取续跑说明 `prompt`，发现/中断默认空（显示 placeholder）；下方展开详情保留自动生成的 `snippet` 介绍 + 锚点时间（三种类型一致）。
- 备注保存（`POST /api/planbox/note`）按任务 id 分流：队列任务仍写 `pending.json` 的 `note`（`store.update`，建议文本优先用备注）；发现 `scan:*` / 中断 `abnormal:*` 写新增的 `notes.json`（`store.setNote`，单条上限 2000 字、最多 500 条、随数据目录 0600 权限收紧，清空即删除）；`collectPending` 返回前给所有项合并 `note` 字段；无法识别的 id 仍 404。
- **倒计时弹窗改成与判断题弹窗一致的模态框**（`.dpb-modal-backdrop` + `.dpb-modal.dpb-countdown-modal`，portal 到 body）：标题「DSH 即将自动重启」、正文显示剩余秒数与待续条数、提示行、复用 `.dpb-modal-actions` / `.dpb-modal-btn` 的「取消自动重启」「立即重启」按钮；仍自动倒数、到点执行（不要求点确认）；本地 1 秒时钟仅倒计时期间运行，仅 `chatNotice=false` 时显示。
- 测试：**367**（宿主 271 = 269 通过 + 2 项 Windows 跳过、客户端 54、生命周期 40、生命周期客户端 2）；新增发现/中断备注保存与 `/pending` 合并、发现/中断 Row 备注框与详情断言、弹窗复用模态框类名断言。

### 静默通知模式：倒计时/「重启中」提示不再进会话，改页面弹窗（2026-12-17）

- 新配置 `chatNotice`（默认 `true`；`false` = 静默）：
  - `announceCountdown` 不再往会话发倒计时提示；`announceRestarting` 不再发「重启中 / restarting」提示；桌面自动重启也跳过为这条提示准备的 750ms 等窗（`anyRunningSessions` 兜底仍在）。每次自动重启可少 2 个通知类模型回合（倒计时 1 个 + 重启中 1 个），自动续跑的续跑指令仍正常投递。
  - 倒计时仍 60 秒（`restartNoticeSeconds`）、真人发任意消息仍会撤销（按用户消息 seq 检测，与提示消息无关）；`/restart cancel` / `now` 语义不变。
  - `/api/planbox/state` 增加 `chatNotice` 与 `restartCount` 字段；配置 POST 允许保存 `chatNotice`，`normalizeConfig` 默认 `true`。
  - 客户端 `shell.overlay` 的 `RestartBanner` 在 `chatNotice === false && restartAt > 0` 时渲染纯前端倒计时弹窗（`.dpb-countdown`）：显示剩余秒数 + 待续条数、本地 1 秒时钟仅倒计时期间运行、提供「取消自动重启」（POST `/restart {action:'cancel'}`）与「立即重启」（POST `/restart {action:'now'}`）按钮；默认模式（`chatNotice=true`）仍只用宿主会话消息，不显示弹窗。
- 本机配置已设 `chatNotice: false`（用户选择静默模式）。
- 测试：**366**（宿主 270 = 268 通过 + 2 项 Windows 跳过、客户端 54、生命周期 40、生命周期客户端 2）；新增静默模式倒计时/重启中不发消息、`/state` 暴露字段、弹窗渲染与按钮接口断言。

### 手动任务：可编辑备注 + 自动摘要移到详情（2026-12-17）

- 面板里手动登记（`source === 'queue'`）的任务，上方原来是自动生成的对话摘要（`snippet`），展开后的下方是续跑说明（`prompt`）。现在两者互换：**上方是可编辑的备注输入框**（默认显示续跑说明 `prompt`，已有 `note` 时显示 `note`；失焦或按 Enter 保存，shift+Enter 换行），**下方详情保留自动生成的对话摘要** + 锚点时间。
- 备注保存在 `pending.json` 的 `note` 字段（上限 2000 字）；新增 `POST /api/planbox/note`（loopback 校验，缺 id/任务不存在分别 400/404）；建议文本（`suggestionFor` / `resumeTextRaw`）在 `note` 非空时改用备注，清空备注退回原续跑说明；原 `prompt` 字段保留。
- 发现/中断项行为不变（仍显示 `snippet`，不显示备注框）；忙碌时备注框只读。
- 备注框样式（2026-12-17 追加）：不可拖拽调整大小（`resize:none`），默认最多显示 3 行（`max-height:61px`，短内容按 `field-sizing:content` 收缩），超出部分在框内滚动查看；点击即可编辑。
- 测试：宿主新增 note 编辑/校验/清空退回建议用例，客户端新增 Row 备注框默认值/失焦保存/未变不保存/发现项不变用例；全量 **363**（宿主 269 = 267 通过 + 2 项 Windows 跳过、客户端 53、生命周期 39、生命周期客户端 2）。

## [0.9.4] — 2026-12-17

### 中断判定覆盖宿主销毁 + 自动链路只处理「发现」（2026-12-17）

- 异常中断判定补齐 DSH 的「优雅销毁」形态：`turn/end {kind:'aborted', reason:{kind:'disposed'}}` 现在也算异常「中断」（`tailTurnState` 新增 `cause` 字段，`isAbnormalTurn` 识别 `aborted + disposed`）。与 DSH 官方 `dsh-session-auto-resume` 的 interrupted 判定口径一致；`aborted + user`（用户主动停止）、`aborted + hook/legacy` 仍不算。宿主重启 / 页面报错被迫重启 / 配置或插件重放（apply）打断的进行中回合，会在下一次扫描时按「中断」出现在面板与 `/pending`（用户已发「继续」的仍按既有规则不再重复列出）。
- **自动继续收窄为只对「发现」项（`source === 'scan'`）生效**：`autoEligible` 只放行扫描发现的任务；**手动登记、模型登记与「中断」项都不再触发自动重启 / 自动续跑**，留在面板由用户人工处理。`resumeCarriedSessions` 也会忽略旧版 `auto-run.json` 里残留的非 scan 条目，避免升级后把历史的中断/手动项当自动任务续跑。
- 修复粘性发现（`scan-sticky`）遮挡新触发：之前旧发现项即使已经续跑消费/挂起/被忽略，仍留在 `scan-sticky` 并压住后续助手尾句触发（2026-12-17 实测：本会话 08:36 的旧「重启验证」发现被消费后仍占用粘性位，10:13 助手尾句「**重启：需要验证**」被判成 0 项）。现在只有仍有效（未被忽略、未消费/挂起）的旧项才能压住新的助手触发；失效的粘性项会被清掉，已失效的检测结果也不会写回粘性。按会话结束时 `running=false` 的延迟强制重读仍会先检测到该助手触发，再进入自动链路。
- 说明（既有规则不变）：`assistantSince` = 本次进程启动时间，重启后不会回扫重启前的助手消息（避免每次重启重复触发自动重启）；助手尾句触发必须在重启前被扫描到——修复粘性遮挡后，本轮实机在重启前就会生成「发现」并按自动继续倒计时处理。同进程内 `summary.updatedAt` 可能不随助手消息推进（仍停在用户消息时间），回合结束依赖 `forceSessions` 的延迟扫描兜底，这也是必须清掉失效粘性的原因之一。
- **扫描并发与缓存有效性（2026-12-17）**：同代/跨代未覆盖的扫描先等在飞扫描结束再起（`scanCandidates` 串行化，后台刷新走同一入口），不同 `forceSessions` 不再并发写缓存（评审 SA-1）；缓存条目新增 `running` 标记，会话正在运行或缓存来自运行中时一律重读，不再只凭 `summary.updatedAt` 相等复用（该字段不随助手输出/回合结束推进）；与回合结束强制重读、事件兜底配合。
- **广播去重（SA-10）**：`saveScanSessions` / `saveScanSticky` 只比较可见内容（忽略 `at`），纯扫描时间戳变化不再触发 `changed`；`scanSessions()` 读回保留 `running`。
- **客户端刷新与健壮性（2026-12-17）**：刷新单飞 + 待办合并（在途/忙碌期间的 `changed` 不丢，忙完补拉一次）；loading 只在首次/显式刷新时亮起；面板打开不再因 effect 重跑造成双请求与 `refresh=1` 丢弃；visibility/focus 去重；删除倒计时死时钟与 `formatCountdown`；推送流加心跳看门狗（默认 45 秒无任何字节即 abort 重连）；每个 apply 持有自己的流 stop（旧 cleanup 不再停新流）；重启横幅失败改为 1s→30s 退避；HTTP 失败上报去掉响应体与查询串。
- **安全加固（2026-12-17）**：`loopbackGuard` 拒绝 `Origin: null`，非空回环 Origin 必须与 Host 一致；读接口（`/stream`、`/config`、`/locate`、`/pending`、`/state`）同样校验来源；`/api/planbox/client-error` 按 kind 分桶限流（30 条/10 秒/桶，focus 不再挤掉 error）、16KB 请求体上限、message/stack 去控制字符；`plog` 永远单行；`plugin.log`/`.1` 纳入 0600 权限收紧。
- **running 超时判定**（2026-12-17）：会话 `summary.running === true` 但最新事件与消息时间已超过阈值（默认 30 分钟，`DSH_PLANBOX_STALE_RUNNING_MINUTES` 可调；`0` 关闭）、且最后回合仍处于未收尾/异常态时，按「中断」列出，snippet 标「疑似卡住（running 超时）」；用户主动停止/已完成回合不算。中断项仍不进自动链路。
- **事件全丢兜底重扫**（2026-12-17）：宿主长时间收不到 `session/event` 与 `api-session/status` 时，低频（默认每 5 分钟，`DSH_PLANBOX_FALLBACK_SCAN_MINUTES`）且有限次（默认 3 次，`DSH_PLANBOX_FALLBACK_SCAN_MAX`）做一次全量重扫 + 巡检；任一事件恢复即清零次数并重新计时；`0` 可关闭。仍不恢复客户端轮询，也不做常驻扫描。
- 面板「自动继续」的提示与确认文案同步为「发现任务才触发（手动/中断项不触发）」。
- 测试：宿主 `268 = 266 通过 + 2 项 Windows 跳过`、客户端 52、生命周期 39、生命周期客户端 2，总 **361**（覆盖 aborted+disposed、carried 非 scan、粘性失效、running 超时、事件兜底、SA-1 并发串行、缓存 running 失效、SA-10 去重、流心跳看门狗、loopback/日志/限流安全用例等）。

## [0.9.3] — 2026-12-16

### 去掉常驻轮询：宿主推送流 + 事件驱动刷新（2026-12-16）

- 客户端删除 `createBadgePoller`（0.5 秒 `/pending` 徽标轮询 + 5 秒完整刷新）、`startBootPoll`（5 秒 `/state`）与 `RestartBanner` 的 5 秒 `pickup`。刷新只在这些时机各触发一次：宿主推送的 `ready`/`changed` 帧、`dsh-planbox-dyb:changed` 自身事件、`visibilitychange`（变可见）、`focus`、页面首次挂载。
- 宿主新增 `GET /api/planbox/stream`：`connection.fetch.register` 返回流式 `Response`（实测 Desktop 渲染页逐块收到）；`createChangeBroadcaster` 60 ms 合并多次写入，`createPlanboxStreamResponse` 首帧 `ready`、15 秒 `: ping` 心跳、断开/取消/插件卸载清理；接入与断开写 `plugin.log`。`store.onChange` 覆盖所有改变页面内容的写入（登记队列 add/remove/restore、processed 记账/忽略、undo、config、扫描缓存写入/失效、`writeAutoRun`），统一转成 `changed` 帧。
- 客户端常驻流断线重连：500 ms ×1.8 递增到 15 秒封顶，连接稳定 ≥5 秒才重置退避；`online`/`focus`/`visibilitychange` 立即重试；**不做轮询兜底**。保留非网络的本地定时器：Panel 倒计时 1 秒时钟（仅倒计时中）与 missing 徽标 60 秒清理。
- 页面诊断（0.9.2 后陆续加入，`d3d4956`/`e5cc429`/`aef65f8`/`8a02dc5`）：`console.error` 捕获 `subscriber failed`、`React #185`、`[session-status]` 阅读确认失败；`window error`/`unhandledrejection`；页面 `fetch`/`XHR` 的 4xx/5xx URL+状态+短响应体（`kind=http`）；窗口 `focus`/`blur`/`visibilitychange`（`kind=focus`）；堆栈上限 8000。**#185 的自动 reload 已去掉**（0.9.2 决定不自动刷新页面）。
- 实机验证（DSH Desktop 0.15.1 / DSH 0.2.3-alpha.4）：重启后日志出现 `页面接入推送流`，页面收到 `ready`；回合结束（`running=false`）与回合开始（`running=true`）后各约 1 秒内页面收到 `changed` 帧并触发刷新（日志里 `bridge-ping` 跟着出现，不再是每 ~30 秒固定节奏）。
- 测试：新增 store 写入通知、广播合并/订阅者隔离、流帧/心跳/断开清理、`/stream` 路由真实写入→changed、客户端流解析/重连退避/停止清理；总 **336** 项（宿主 247 = 245 通过 + 2 项 Windows 跳过、客户端 50、生命周期 37 + 2）。
- 收尾（2026-12-16，在 `0.9.3` 开发分支）：版本号 → `0.9.3`（`package.json` 与 `CLIENT_VERSION`）；`/api/planbox/client-error` 服务端限流（30 条/10 秒，超出返回 `limited:true` 不落盘）并在落盘前用 `scrubSecrets` 脱敏消息与堆栈；`/api/planbox/config` 的 POST 增加 loopback 校验（非本机来源 403）；扫描缓存内容未变时不再广播 `changed`（`saveScanSessions`/`saveScanSticky` 做内容比较，页面不会为同样的发现项反复拉取）；插件卸载/热重载时结束已打开的推送流（补测试）；清理提到旧轮询的过时注释（`index.js`、客户端）。测试 **340** 项（宿主 251 = 249 通过 + 2 项 Windows 跳过、客户端 50、生命周期 37 + 2）。
- **测试不得触发真实重启器（2026-12-16 修复）**：测试删除 Desktop 环境标记后，未注入 `spawnRelaunch` 的倒计时用例在 60 秒后到点，真实拉起 `planbox-relaunch.mjs`，并以其 `process.argv`（测试运行器）重新跑测试，形成自我复制循环、污染真实 `~/.dsh/planbox` 并拖垮 host；修复为 `spawnRelaunchScript` 在测试入口/显式禁止环境默认不启动，测试设置 `DSH_PLANBOX_DISABLE_RELAUNCH=1` 且每例后清理定时器，重启脚本增加 `relaunch.lock` 互斥；回归测试 1 条。本机 mac 测试 **341** 项（宿主 252 = 251 通过 + 1 跳过、客户端 50、生命周期 37 + 2），事故复盘 `docs/INCIDENT-2026-12-16-test-relaunch-loop.md`；Windows 已复跑 **341** 项通过（2026-12-16，HEAD `01467fd`：宿主 252 = 250 通过 + 2 跳过、客户端 50、生命周期 37 + 2）。
- 发布门禁（2026-12-16，`d8ea726`，Windows Desktop 0.15.1 / DSH 0.2.3-alpha.4）：`npm pack` 35 文件 / 1,073,620 B packed / 1,570,482 B unpacked；干净 profile（独立 `DSH_HOME`）安装 tarball 后 3 次 `dsh web --port 0 --no-open` 启动通过；运行中的宿主日志确认推送流接入/断开正常、无推送流报错；测试 340 项复跑全过（修复前）；修复后本机 mac 341 项通过。证据：`docs/evidence/2026-12-16-0.9.3-release-gates/`。另复验自动重启 E2E 通过（2026-12-16 16:27–16:29 本地：seq=50121 → `running=true` 后 181 ms 扫描 0→1 → 倒计时 60 秒 → 延后 1 次 → tick deferred-busy → wake 543 ms → exit code 0 → 新 bootId 29944:1797409737350 → boot 续跑 resumed=1 failed=0 → 发现项 1→0，无自循环；证据 §7）；手动 UI 走查用户 2026-12-16 确认无误（面板条目详情、忽略+撤回、设置保存、角标视觉时延、刷新后 client v0.9.3、无「上一代」提示；证据 §8）；Mac 视觉走查确认无误（证据 §9）。**已发布**（见下）。
- 发布（2026-12-16）：npm `dsh-planbox-dyb@0.9.3`（registry.npmjs.org，`2026-12-16T09:16:08.110Z`，`publishTimestamp=1797412568`，`gitHead=d46cc899210f08dd9baa23b6dc83c51570e87cfb`，35 文件 / 1,074,714 B packed / 1,573,432 B unpacked，`shasum 61547a80…`）；`latest=0.9.3`；`v0.9.3` tag 已推（CodeArts 与 GitHub 两远端一致）；`market/index.json` 已回填；GitHub Release `v0.9.3` 已发布（2026-12-16，https://github.com/LukeYzb/dsh-planbox-dyb/releases/tag/v0.9.3）。

## [0.9.2] — 2026-12-15

### 示意图更新（2026-12-15）

- 市场示意图 6 张（`10-normal` / `11-success` / `12-failure`，中英各 3 张）重渲为 **3200×1800**（面板 1.35×），`screenshots.json`（`uiCommit=b79ad2f`，`version=2`）同步；`mockup/market-v2/` 一并更新（不进包）。
- 打包口径：仍 35 文件，**1,065,985 B packed / 1,545,979 B unpacked**（此前 660,164 / 1,090,777）。

### 续跑后助手触发被吞（2026-12-15 修复）

- 现象：上一轮回复末尾写「重启：需要验证」并改过插件（`9712ee8`）后，`08:14:51` tick 正常继续了（日志 `安装目录内容已更新（新代码已落盘）：继续自动链路`，说明 self-replaced 修复生效），但**没有发现项**；到下一轮用户消息引用那句话才出现 `08:15:44 扫描：发现项 0 → 1`（`triggerSource=user`）。
- 根因：助手触发项的 `userSeq` 取「最后一条真人消息 seq」；`08:14:00` boot 续跑把这个 seq（44480）记为 pending（`settle` 后 consumed），随后助手在续跑回合写触发句，新项 `userSeq` 仍是 44480，被 `liveItems` 的 `userSeq > max(consumed, pending)` 当成「已消费的同一句」过滤掉。
- 修复：`liveItems` 对助手触发（`triggerSource==='assistant'`）在 `userSeq` 相等时用**记账时间**判定——`store.scanSettled()` 新增（`{seq, at}`），记账之后才出现（`item.updatedAt > at`）算新要求，记账之前的仍按已消费；用户触发语义不变。
- 测试：新增 1 条（续跑记账后助手触发可见、记账前的仍隐藏）；总 **331** 项（宿主 243 = 241 通过 + 2 项 Windows 跳过、客户端 49、生命周期 37 + 2）。

### 安装目录内容更新后仍能自动重启（2026-12-15 修复）

- 现象：助手在回合里改了插件文件（本机是 junction 安装），上一轮回复末尾的约定触发句「重启：需要验证」被扫描到（`08:04:45 扫描：发现项 0 → 1`，`triggerSource=assistant`），0.55 秒后的 tick 却打出「安装目录内容已变（正在被替换），跳过本次巡检」→ 不起倒计时，只能手工重启（开倒车）。
- 根因：`selfReplaced()` 守卫（2026-12-09 加入）拿当前 `index.js` 的 sha256 与 apply 时记录值比较，不一致就跳过全部 tick。自动重启的用途正是「改了东西 → 重启一次加载/验证」；就地更新（dev junction、npm 就地升级）时这个守卫正好把自动重启卡死。
- 修复：`selfReplaced` 不再跳过 tick，只打一次 `安装目录内容已更新（新代码已落盘）：继续自动链路，重启后加载新代码`；目录缺失/半删除仍由 `selfInstallMissing` 挡住（apply 不挂事件、tick 返回 `self-missing`）；`autoRestartTick` 可注入 `selfFingerprint` 便于测试；重启加载新代码后 `SELF_FINGERPRINT` 自然重置。
- 测试：新增 1 条（注入旧指纹 + 倒计时状态存在时 tick 仍返回 `countdown`）；总 **330** 项（宿主 243 = 241 通过 + 2 项 Windows 跳过、客户端 49、生命周期 37 + 2）。

### 桌面重启延后自锁（2026-12-15 修复）

- 现象（Mac 实机 15:58）：到点后桥一直 `桌面重启延后：仍有活动回合`，插件一轮轮发「重启中 / restarting」——提示自己开一个回合，助手回复后回合刚结束又来一条新提示，永远等不到空闲（用户手动清 `restartAt` / `restartItems` / `desktopBridge` 并标记消费才停下，进程未换）。
- 根因：指纹 `pendingFingerprint` 含会话 `updatedAt`；「重启中」提示开的回合就会让它漂移。延后期间（`deferAt>0`）每次 tick（回合结束的三连扫）都重新走 `performAutoRestart`：先把 `requestedFingerprint` 改成漂移后的值（3 秒重试链从此判不等而中断），再以新指纹发提示（`announcedRestarting` 按指纹去重 → 被当成新批次）→ 新回合 → 再延后 → 自锁。
- 修复：tick 见到 `deferAt>0` 直接返回 `deferred-busy`（不改指纹、不重播报，由 3 秒重试接手）；「重启中」去重键改为「这一轮重启」（`restartItems` 的会话/回合/userSeq + `restartAt` + `restartBootId`），不再随 `updatedAt` 漂移；`clearRestartWindow` / `clearRestartState` 一并清 `deferAt`；挂倒计时时显式写 `deferAt: 0`。
- 测试：新增 2 条（延后期间 tick 不发提示/不改指纹/不清窗口；撤销窗口清 `deferAt`）；当时总 **329** 项（加上一条后 330）。

### 扫描降载与角标加速（2026-12-15）

- 负载缺陷：回合结束时 `turn/end` 扫一次、`running=false` 再连扫三次，加上面板 5 秒轮询与后台刷新；每次扫描都把最多 80 个会话的 `events()` 重读一遍（`refresh: true` 绕过了逐会话缓存），一轮回合结束能触发数百次重读，正好压在「回复要推到界面」的时刻。
- `updatedAt` 没变的会话直接复用上次扫描结果；`scanCandidates({ reuseSessions: true })` 供回合结束连扫、后台刷新与巡检使用（面板「刷新」仍整轮重读）；`invalidateScan({ keepSessions: true })` 只丢内存结果；关键词/排除词与忽略记录变化仍整份作废。
- `scanCandidates` 单飞：同一代且覆盖本次要求的在飞扫描才共享——全量刷新、带 `forceSessions` 的请求不会被在飞增量扫描吞掉；等待共享扫描期间若发生失效，不复用旧结果，按本次要求重新扫。发现项数量变化写一行日志（`扫描：发现项 N → M`）。
- 刚更新过的会话（3 秒内）不复用缓存：回合结束时 `summary.updatedAt` 可能还没追平事件，避免漏读这条会话。
- 角标 1 秒内：新轮次开始（`api-session/status` running=true）立刻强制重读该会话（`scanOnStatusRunning` → `scanSessionNow` + `forceSessions`），真人发言（`user/message`）到达也马上补一次强制重读（`invalidateScan` 会把在飞的强制扫描作废，必须补）；客户端 0.5 秒轻量徽标轮询（只比 id 集合、变了才更新状态；单飞在飞）+ 5 秒完整刷新（抽成 `createBadgePoller`，可行为测试）。

### 回合结束瞬间不抢会话存储（2026-12-15）

- 现象（0.9.1 之前也多次出现）：回合刚结束的瞬间，宿主正把最后一条消息推给界面；此时插件若并发读会话（`list` / `events`），可能打断实时更新，表现就是「回复完成了但界面不显示，刷新/重启后才看到」。这是**推断**（时间吻合，机制未证实，见复盘文档）。
- 改动：回合结束后的第一次扫描延后 600ms 并**强制重读刚结束的会话**（`createTurnEndScanner`；结束瞬间 `summary.updatedAt` 可能还没追平，长回合或助手写在结尾的触发句不能漏）；延迟扫描按会话去重、随插件卸载取消；`assistant/message`、`turn/end` 不再清扫描缓存（清了会让 0.5 秒徽标轮询立刻起扫，等于又拉回结束时刻）；结束后 700ms 为静默窗口（`scanQuietUntil`），期间 `/pending` 读到过期缓存不补后台扫描。
- 巡检照旧：quickTick（1.2 秒）与三连扫（2 / 12 / 22 秒）。
- 角标不受影响：`running=true` 与 `user/message` 的强制重读在此之前已经发生。

### 关键词设置（2026-12-15）

- 修复默认关键词里的 `\n` 被写成真实换行：设置页会把「`重启后?[^。；\n]{0,6}…`」这类默认词拆成两行，保存时报「正则无效」。默认词与历史默认词组全部改为转义写法，正则语义不变；
- 读入兜底：`normalizeConfig` 与客户端 `joinKeywordLines` 把词条里的真实换行还原成 `\n` 两字符，旧配置打开就正常、保存不再失败；
- 修复旧配置迁移把默认排除词清空：只有旧版默认排除词（`不重启` / `不用重启` / `无需重启` / `不需要重启`）的配置现在迁到当前默认排除词，以前会被写成 `[]`，设置页看起来就是「排除词为空」；
- 补上 `LEGACY_DEFAULT_KEYWORDS` 漏 import 的缺口：以前读 `version < 2` 的旧配置会抛 `ReferenceError`。

### 界面不更新时的恢复与诊断（2026-12-15）

- 已确认的一类「回复不显示」原因：**开发环境热重载**（改插件文件即时生效）会打断正在进行的会话实时更新——实测写 `index.js` 触发 `apply generation 2/3/4` 后本轮回复不显示；根因是 Desktop profile 的补丁层把整个插件工作区写进了 `hmr.root`，已在 profile 侧改为 `root: []`（改插件代码改为重启生效）。正常安装（文件不变）不会触发这一类；13:53 那次 `client-modules: dsh-planbox-dyb import failed` 崩溃**只确认时间上与热重载相关，底层原因未记录**（7 次同类里 2 次距最近热重载 12/23 分钟），不能断言「正常安装不会发生」，干净 profile 安装验证见待办。
- 未确认的一类：无热重载时偶发「回合结束但回复不显示」——13:41 那次界面可操作、`plugin.log` 无插件动作；14:06:35→14:06:45 只有**一轮**干净复验（回复正常，单次观测）；0.9.1 也有同类（`v0.9.1` 的 `turn/end` 立即 `invalidateScan()` + 全量扫描）。机理未证实，多轮浸泡待做。
- 客户端保留 window 级 `error` / `unhandledrejection` 上报（同类 10 秒最多一条），写入 `plugin.log`（`界面脚本错误（…）：…`），监听随插件卸载清理。它会记录到宿主自身错误（2026-12-15 14:15:31 一条 ResizeObserver 噪声），**不能单凭它归因插件或宿主**，只用于辅助排查。

- 复盘与经验：`docs/INCIDENT-2026-12-15-reply-not-displayed.md`（两类原因分开：开发环境热重载打断回合；插件在回合结束瞬间读会话——后者为推断。含 `hmr.root: []` 的处置、角标 1 秒实测 0.18 秒、验收口径与残留风险）。
- 评审补强（2026-12-15，planbox专家团 7 人只读评审后）：延迟扫描带会话 `forceSessions`；`user/message` 立即强制重读；单飞按要求合并 + 等待后复查代际；`scanQuietUntil` 静默窗口；延迟扫描定时器按会话去重并随卸载取消；错误上报监听随卸载清理；新增行为测试（延迟扫描 600ms/强制重读/去重/卸载清理、单飞选项、apply 事件接线、`createBadgePoller`）。测试 **330** 项（宿主 243 = 241 通过 + 2 项 Windows 跳过的 POSIX 权限用例、客户端 49、生命周期 37 + 2）。未做的门禁：0.9.2 桌面桥端到端（含取消）、多轮浸泡、干净 profile 安装、正常顺序下角标复测、>3 秒长回合助手触发发现——见 `RELEASE.md`。

## [0.9.1] — 已发布（2026-12-14T10:01:40Z，registry.npmjs.org）

### 粘性发现语义（2026-12-11）

- 已发现的重启任务不再因为对话继续（用户又发了不触发扫描的消息）而消失；
- 新的重启要求覆盖旧的（更新标题/摘要/锚点/userSeq）；
- 排除词只阻止「新触发」，不撤销已存在的发现项；
- 发现项仍会被续跑消费、忽略、会话删除清理；撤回忽略可恢复。

### 桥触发去重（2026-12-11）

- `globalThis` 布尔标志改为按 `bridgeAt` 去重：同一重启请求只触发一次；
- 宿主清桥（`bridgeReady=false`）时复位，新的重启请求可再次触发；
- 调用失败时复位，允许重试。

### 清理（2026-12-11）

- 移除 `probe GET /state`、`probe GET /pending` 与 `bridge-ping rejected` 诊断日志。

### 自动重启触发语义（2026-12-14）

- 移除「空闲 N 分钟自动重启」：不再按 `idleMinutes` 判空闲；
- 改为「真人回合结束后，只要没有会话仍在运行，就为待续任务倒计时重启」；
- 删除 `idleRetryTimer` 的 1 分钟后自续链与 UI 的 `idleMinutes` 控件；
- 保留 running 检查，避免打断还在跑的会话；`idleMinutes` 字段保留以兼容旧配置。

### 助手复述不覆盖用户发现项（2026-12-14）

- 发现项增加 `triggerSource`（user / assistant）；
- 助手复述触发词不再覆盖用户已登记的发现项，避免 snippet 被助手文本顶掉。

### 计划箱 / PlanBox 命名（2026-12-14）

- 功能名改为中文「计划箱」、英文 `PlanBox`（面板标题、侧栏入口、按钮、工具描述、README/USAGE、市场索引）；说明性句子里的「任务」保持原样；
- 数据目录 `~/.dsh/planbox`、路由 `/api/planbox/*` 与工具名不变，旧数据直接兼容。

### 触发词补「需」（2026-12-14）

- 默认关键词新增 `(?:(?:需|必须|记得|别忘了)[^。；\n]{0,10}(?:重启|重新启动))`，覆盖「需重启」「需重启一下」；
- 去掉「…后」强约束：`需要/必须/记得/别忘了` 后 10 字内出现「重启/重新启动」即命中；
- 旧默认关键词组自动迁移到新默认，用户自定义词不被覆盖。

### 真人取消保留待续项（2026-12-14）

- 真人发言/会话开始运行只撤倒计时窗口（`restartAt`、`requestedFingerprint`、`desktopBridge`），保留 `restartItems` 与每轮一次的额度，取消后不会立刻重起倒计时；
- 删除 `resetRestartBudget`；`clearRestartWindow` 增加 `keepItems` 选项，`busy` / `user-spoke` / `user-limit` / `disabled` 走保留分支；
- `api-session/status` 的 `running=false` 兜底：最新真人 seq 晚于占用额度时的 seq 就撤倒计时（实测完整启动后 `session/event` 的 `user/message` 只投递一次，60 秒倒计时中发「停」，回合结束后由兜底在到点前 22 秒撤销）；
- `hasRunningSession` 取代 `idleState`：不再按 `idleMinutes` 判忙，改为「有会话在跑就撤倒计时、等回合结束」；删除 `idleRetryTimer` / `clearIdleRetry`。

### 客户端稳定性（2026-12-14）

- 修复周期性 `React #185`（`Maximum update depth exceeded`）：slot 宿主每次渲染传入新的 `t` 引用，导致 `Panel` / `AutoResumeAction` 的回调身份漂移；异步回调改读 `tRef`，依赖不再包含 `t`；
- 修复「自动继续」开关关了又开：切换期间占住 busy、作废在途 `load`、禁用开关与确认按钮，避免连点误弹确认框和旧轮询把开关翻回；宿主 `/config` 在开关翻转时写一行审计（`自动继续开关：开 → 关`）。

## [0.9.0] — 已发布（2026-12-10T09:01:06Z，registry.npmjs.org）

### 发布记录（2026-12-10）

- npm latest 更新为 `0.9.0`；
- Windows Desktop 0.15.0：三连桥重启（countdown→desktopBridge→restartHarness→ack→重启→续跑）PASS；
- Mac Desktop 0.2.3-alpha.3：桥链路 PASS；回环防护（evil Origin 403）PASS；
- 旧版 0.2.2-rc.x：`hasBridge=false` 自动降级为「手动重启 + 重启后自动续跑」；
- 角标 5 秒（turn/end 预扫描 + 5s 轮询）与 `active write handle` 实机观察仍待补。

### 修复延后提示自锁（2026-12-10）

- 桌面重启因活动回合延后时，不再发送“重启已顺延”会话消息；该消息本身会开新回合，导致永远等不到空闲。
- 延后只写日志和 auto-run，下一轮重试。

### 触发匹配覆盖助手全文（2026-12-10）

- 助手消息不再只匹配尾部 400 字，整条消息参与触发词匹配；
- 正则测试不再截断到 400 字；
- 引号/行内代码示例仍会被剔除，最后一条否定仍优先；
- 新增长消息开头触发句回归用例。

### 桌面重启时序（2026-12-10）

- 保留“重启中”消息，但按 fingerprint 去重；
- 发消息后等待 750ms 让回合真正开始，再检查 running；
- 有活动回合时延迟 3 秒重试，空闲后才写桌面桥，避免退出确认弹窗。

### 退出确认提示改为按需（2026-12-10）

- 倒计时消息不再预先提示退出确认；
- 写桌面桥后 5 秒仍未接住时，才补发一条“检测到退出确认，请点退出”的消息；
- 活动回合检查继续保留，优先避免弹窗。

### 桌面重启避免退出确认（2026-12-10）

- Desktop 自动重启不再先投递“重启中”消息（它会开一个回合，触发宿主“退出应用?”确认）；
- 写桌面桥前检查是否有活动回合，仍在运行则短延迟重试；
- Web/CLI 保持原播报逻辑。

### 宿主提示与 Win 重启方案（2026-12-10）

- macOS Desktop 倒计时消息增加“若弹出退出确认请点退出”的提示；
- 记录 Win 外部重启 A 方案（Supervisor + Job Object），见 docs/WINDOWS-RELAUNCH-A-SUPERVISOR.md。

### 可用性/安全收口（2026-12-10）

- 中断恢复多项时增加二次确认，避免一次点击批量产生模型费用；
- 面板关闭时徽标每 60 秒可见刷新，减少数字停滞；
- 设置页关键词输入框补充 label htmlFor/id；
- 一次恢复最多 50 条，超出提示分批处理。

### 面板倒计时去重（2026-12-09）

- 倒计时已由宿主投递为对话消息，面板不再重复显示同一条倒计时横幅；
- 顶部重启/取消操作仍保留。

### 事故复盘与加固（profile 被重建、插件被清扫）

- 复盘 2026-12-08 下午的事故：在活动会话里对自身插件执行 `remove_bundle` → 宿主上下文被拆、会话僵死，随后重启让移除生效，Desktop 的清单重建 + 未引用 generation 清扫又把损失放大成「插件全消失」。全文 `docs/INCIDENT-2026-12-08-profile-wipe.md`。
- `apply()` 新增自身安装目录检查（`selfInstallMissing`）：发现自己在被移除/替换时直接返回，不再挂事件与定时器，避免 `cannot create effect on inactive context` 把会话打死。
- 守卫补强（2026-12-09）：apply 时记录 `index.js` 指纹，每次巡检前先判「目录消失 / 文件已被换」→ 返回 `self-missing` / `self-replaced`，不再在已拆除或已替换的上下文里起倒计时；替换中途（`package.json` 还在、`index.js` 已先删）也算正在被移除。
- Desktop 重启看门狗补一次重试：桥请求 90 秒没被接住时重写标记再等一轮，两轮都失败才退还额度并提示手动重启。
- 扫描排除词按「最后一次表态」判定（2026-12-09）：助手消息里先写「先别重启」、末尾再写「重启：需要验证」时，之前的否定不再把末尾的显式触发句一起否掉；末尾再否定（「算了，不需要重启」）仍然压得住。
- `isRealUserMessage` 兼容 `data.message.content`（2026-12-09）：用户发言不再被误判成空，真人发言能重置重启额度、`turn/end` 也能正常触发巡检。
- `session/event` 订阅去掉 `{global:true}`（与已验证可用的 console-hm 写法对齐），并加安全巡检兜底（后改为回合结束三连扫）+ 真人发言日志（2026-12-09）：热重载后事件不投递时，自动链路不再整条静默。
- 重启额度改为「真人消息 seq 前进即刷新」（2026-12-09）：探针实测本机 `session/event` 一条都收不到，额度不再依赖事件；同一轮内重复触发仍被挡住，用户再发一句话后自动恢复。
- 到点前二次核对「用户优先」（2026-12-09）：deadline 回调重读会话尾部，最后一条真人消息 seq 比占用额度时更靠后则撤销本次自动重启，事件不可用时也能保证不打断用户。
- 安全巡检提速到 30 秒并加 quiet 模式（2026-12-09）：空转结果不写 tick 日志，重启提示延迟从最长 2 分钟压到半分钟内。
- 倒计时不再弹问答卡，改为在会话里留一条可见提示（2026-12-09）：`[PlanBox] 将在 N 分钟后自动重启…（期间继续发言可撤销）`，带零宽标记；宿主不渲染问答卡时也能看到提醒，发送失败只告警不影响倒计时。
- quiet 巡检不再重复打印已起的倒计时（2026-12-09）：60 秒窗口内每 30 秒的安全巡检只保留真正起倒计时那一条日志。
- 巡检节奏改为「回合结束三连扫」（2026-12-09）：每次真人回合结束（status running=false）后 +2s / +12s / +22s 各安静扫一次，替代常驻 30 秒轮询；不再保留常驻定时器。
- 诊断补强（2026-12-09）：关键动作同时写 `plugin.log`（宿主日志会整段停写）；清倒计时记录原因（user-limit / user-spoke / no-resumable / busy…）；到点复核记录 armed seq 与是否撤销；事件探针改为 `DSH_PLANBOX_EVENT_PROBE=1` 才打开；热重载时提示「验收请用完整启动」。
- 修复倒计时被自己的提示打断（2026-12-09）：提示消息会改变会话 `updatedAt`，指纹随之漂移；现在同一批会话仍在倒计时时只更新指纹、保留窗口，不再误判 `user-limit`；立即执行路径也补记预算，防止重启后同一轮再次触发。
- 小修（2026-12-10）：倒计时/重启提示去重集合加容量上限；退出确认提示改为条件式文案并去重，不再在窗口未接桥时误导；`anyRunningSessions` 读失败按「忙」处理，宁可延后也不撞退出确认弹窗。
- 活动回合延后加 5 分钟上限（2026-12-10）：`deferAt` 持久化，超时即取消本次自动重启并给会话发消息说明；顺延时也发一条提示，不再无限等待。倒计时提示发送失败会补一次 3 秒重试，仍只用会话消息、不加面板横幅。
- 修复「巡检卡死导致关键字再也不生效」（2026-12-10）：宿主 API 偶发不 resolve 会把 `in-flight` 永久占住，后续 tick 全部静默 `busy`；现在 tick 有 60 秒卡死判定（放弃旧任务重开）和 20 秒扫描硬超时，卡死会写 `plugin.log`。
- 停用双设备自动轮询（2026-12-10）：删除 45 秒 runner / 看门狗脚本与 10 分钟 Agent 定时任务模板，验证改为按需单次执行；Windows 上残留的 `DSH PlanBox Validation Runner` 计划任务需管理员权限删除。
- 新增配置 `restartNoticeSeconds`（2026-12-09）：倒计时时长可调（默认 60，范围 0–600，0 表示立即执行），提示文案同步。
- `writeJsonAtomic` 每次写盘前保留上一版 `<文件>.bak`，状态被外部清空/覆盖时还能捞回上一份。
- 直播自升级复盘与安全升级脚本：`docs/INCIDENT-2026-12-09-live-self-upgrade.md`、`validation/safe-plugin-upgrade.ps1`（含「同版本不升版本号」的就地部署法）。

### 发布前最小闭环（2026-12-09）

- 修复 carried-resume 失败整批丢失：失败项保留在 `restartItems`，成功项才移除；
- 修复跨进程取消倒计时静默：写入 `canceledNotice`，面板可见；
- 修复 scan 续跑成功后 `restartItems` 残留导致的重复续跑；
- 租约覆盖 `restorePendingRestart`、`performAutoRestartInner` 与 `/restart now`；
- `apply-profile.mjs` 改为事务式：先校验/建链再写 manifest，失败回滚；
- 市场：移除未发布的 0.9.0 幽灵条目；新增 dshmarket 可读的 `market/dshmarket-index.json`；
- 清理当前树 PII（session transcript、内网 URL、LAN IP、用户名）；
- 测试基线更新为 269 项（宿主 187 = 186 通过 + 1 跳过、客户端 43、生命周期 37 + 2）。
- 合并后 Windows 复验（2026-12-09）：全套 **286 项**（宿主 204 = 202 通过 + 2 跳过、客户端 43、生命周期 37 + 2），0 失败；`node --check index.js client.js` 通过。

### 专家团评审修复（P0/P1）

- 租约可观测性：not-owner 巡检打日志，/api/planbox/state 返回 leaseOwner 与 instancePid。

- scanHint 改为按会话存储，多会话并行时不会互相覆盖。

- 触发句判定改用事件流兜底：session/event 的 assistant/message 先记入 store.scanHint，扫描时优先使用，替代定时补检；
- 移除回合结束后的 4s/12s 补检定时器。

- 讨论误触发收窄：助手消息只匹配结尾 400 字，正文引用触发句不再被认领；
- processed.json 上限 500 个会话（pending 项始终保留）；
- 去掉 deadline-15s 预唤醒，避免抢焦点，只保留到点唤醒。

- 最小化唤醒实测通过：窗口最小化到点时自动唤回并重启，续跑正常（绝对 PowerShell 路径 + deadline-15s 预唤醒）。

- 新增 `npm run ci`：全量测试 + `client.js` 与片段一致性校验；
- 旧 model 队列项改按「登记」展示，避免与扫描结果混淆；
- 补 `apply()` 组装/清理行为用例。

- 重启前唤醒窗口：写桥前用 PowerShell（Windows）/osascript（macOS）恢复并前置 DSH 窗口，缓解最小化时渲染进程冻结；失败仍由看门狗兜底。

- 回退 SSE 推送与静音音频保活：实测最小化窗口仍被冻结，保留原 5 秒轮询 + 90 秒看门狗；该限制已记录在 DSH 报告。




- 移除模型登记工具 planbox_defer：自动发现只靠扫描，登记只剩面板手动入口；系统提示改为在回复里给触发句。

- resetRestartBudget 增加不变式：用户发言后 restartAt=0 时清空残留 restartItems，杜绝取消后误续跑。

- clearRestartWindow 提前返回条件加入 restartItems：倒计时已被取消时也能清空残留待续项。

- 修复取消倒计时后误发续跑提示：clearRestartWindow 与取消路由清空 restartItems；tick 的 carried-resume 仅限跨进程（bootId 不同）执行。

- 默认触发词新增「重启：是（…）」状态行（兼容 markdown ** 包裹）；上一版默认整组自动迁移，自定义词不受影响。

- client.js 改为「分段源码 + 拼接产物」：src/client/01-helpers..04-banner-apply，`npm run build:client`（pretest 自动执行）生成单脚本 client.js；产物与原文件逐字节一致。

- 拆出 src/restart.js：重启常量、restartRuntime、预算记录、确认卡撤销、桥看门狗、窗口恢复；PROCESS_BOOT_ID/bootStartedAt 迁入 store。

- 拆出 src/prompt.js（withTimeout/sendPrompt），updateState 迁入 store.js；index re-export 保持兼容。

- 拆出 src/store.js：数据目录、JSON 读写、权限收紧、createStore、processed 迁移与 auto-run 读写；依赖方向 store → config/scan，无回指 index。

- 拆出 src/config.js（DEFAULT_CONFIG/normalizeConfig/迁移常量）；删除死代码 fuzzyKeywordIn/FUZZY_GAP。

- 拆出 src/scan.js：尾部消息、锚点、异常判定、正则匹配、候选检测与默认关键词；index.js re-export 保持兼容。

- 拆出 src/messages.js：零宽标记、前缀、文本提取与注入判定；index.js re-export 保持兼容。

- 拆出 src/summarize.js：标题/摘要片段/关键词等纯文本函数，index.js re-export 保持导出兼容。

- 三套去重合并为 processed.json：dismissed / scan-consumed / scan-pending 首次读取自动迁移并改名保留；对外 store 方法保持不变。

- 抽出 sendPrompt：所有 prompt 调用统一带 AbortSignal 与失败日志；抽出 updateState：读-改-写一处收口。

- 删除死代码：restartFollowupIn 否定簇、markerIn、clausesOf/negatedRestart/positiveMarkerIn 及对应常量与过时注释。

- 简化触发面：模型登记（planbox_defer）不再参与自动重启/自动续跑，自动链路只认系统扫描的「发现 / 中断」；验证类重启改由助手尾句「重启：需要」被扫描到即可。

- M4 记账时机修正：投递成功先挂起（scan-pending），回合 completed 才记账；失败/中断放回可扫描。
- 助手尾句扫描不再要求最后事件是 assistant/message，turn/end 收尾的回合也能命中。
- scan-pending 增加 30 分钟超时；测试临时目录在进程退出时自动清理。
- 巡检强制刷新扫描缓存：缓存过期时不再拿旧值，避免「刚说重启验证」晚一轮才被收。
- 触发词放宽：`重启后` 的「后」改为可选，覆盖「重启验证 / 重启检查」等短说法。
- 重启后续跑兜底：扫描不再复现触发项时，按 restartItems 给会话发续跑提示。
- 倒计时到点改为直接执行重启，不再重扫/重算预算，避免到点被 user-limit 或指纹漂移撤掉。
- 启动时清理跨进程 scan-pending，避免旧回合永久隐藏任务。
- Windows ACL 自动化断言：icacls 校验 Everyone / BUILTIN\\Users 无写权限。

- S4：启动续跑每次写盘都基于最新持久状态，不再覆盖期间的用户操作。
- S14：Desktop 判定去掉 `process.connected` 弱信号，避免 IPC wrapper 误判。
- S15：`/restart` 在 30ms 延迟后重读状态，期间取消则不再执行。
- F-2：正则错误本地化 + 客户端预检（`unsafeRegex` 中英词条），宿主 400 带 `code`。
- F-3：侧栏徽标 `aria-label` 带上任务数量。
- 测试：`loadForRender` 补丁未命中会直接报错，不再静默降级。
- 文档：Windows ACL 实测记录、测试计数 239、REMAINING 勾选同步。

- 已续跑的 scan 项按真实用户消息 seq 记账，同一句话不再反复出现（scan-consumed.json）。
- 失败上限只对同一批次生效，不再因上一批失败挡住新批次。
- 插件卸载/热重载时释放倒计时定时器与挂起确认卡。
- 取消客户端轮询：面板不再每 15 秒、顶部横幅不再每 2 秒拉状态；宿主只在「真人发言的回合结束」、打开面板、倒计时到点时各检查一次。

- 修复「重启中」播报覆盖中断会话尾巴：播报跳过 abnormal 项，中断判定改用真实用户消息时间。
- 修复撤回忽略可能覆盖整条队列：写路径改用会抛错的读，读不到时宁可失败也不写回空队列。
- 修复正则安全绕过：嵌套组量词向上传递，拒绝 `((a+))`、`(?:a*a*)`。
- 修复插件同进程重载清掉倒计时：clearStaleBridge 只在跨进程时清理，交给 restorePendingRestart 恢复。
- 桌面桥超时未接住时退还本轮重启额度，避免永久 user-limit。
- auto-run.json 读取失败不再阻断插件加载；启动续跑补 catch。
- 面板：关闭自动继续后不再残留倒计时横幅；切换后重新拉状态。
- 测试：重启倒计时相关用例默认注入 spawnRelaunch 桩，避免拉起真实重启器；新增 4 个回归用例。

- 正则安全再收紧：量化分支（`(a|a)*`、`(a|b)+`）一并拒绝，默认规则不受影响。
- 升级迁移：旧状态里的 `restartPermissionSeqs` 视为已用额度，避免升级后立即再次重启。
- 插件代发消息（重启中、续跑指令、异常「继续」）追加不可见零宽标记：
  DSH prompt API 没有来源字段，靠这个标记才能把它们与真实用户发言区分，扫描与额度刷新都会跳过。
  判定只认标记，`[自动继续]` 前缀仅用于显示，避免用户引用前缀时被误判。

- 自动重启改回开关控制：只要有「发现」或「中断」任务且空闲即重启续跑；每轮用户发言最多一次，用户继续对话时刷新额度；移除「允许重启」授权词与对应问号说明。

- 正则关键词加固：拒绝嵌套量词与反向引用，保存时直接拒绝并提示；匹配时跳过不安全规则。
- 一次性授权在倒计时被撤时退还，新轮次打断后同一句「允许重启」仍可再次放行。
- 清理 `restartCount` 死字段与未使用的限次常量。

整合 `snbc_win` 与 `0.9.0-mac.1`–`.7`，并加入「自动继续」开关，作为正式 0.9.0 发布。逐提交的 Mac 记录见 `docs/MAC-CHANGES.md`。

- 变更：倒计时按钮「暂缓」更名回「取消」（现在只计划一轮重启）。
- 实机走查补齐：Add plan task、详情/建议/忽略撤回、开关确认、倒计时取消、失败确认、Tab/Esc；浅色主题待 DSH 外观设置验证。
- 修复：设置页重复「返回」按钮、排除词 textarea 内容被裁切（真实 UI 走查发现）。
- 优化默认纳入/排除正则：支持「重启：需要」「重启：需要验证」、`restart needed`/`needs a restart`，排除「重启不是必须的」「without restart」等；旧默认自动迁移。
- 修复：abnormal 续跑挂起期间不再复活；挂起 TTL 改为可配（默认 120 分钟）；clipboard 失败回退 execCommand。
- 修复：面板内倒计时只保留剩余时间，取消后广播 changed；加入计划任务按钮补 aria；新增 prepack 重建 client。
- 变更：移除无 UI 的 `scanAssistant` / `autoRestartModelTasks` 开关（助手扫描始终开、模型任务始终参与）；关键词清空 = 一个都不要。
- 变更：续跑提示/列表标签/工具参数补英文，中文/英文会话文本并列。
- 变更：助手扫描范围扩到整回合（最后一条真实用户消息之后的所有助手消息），不再只看最后一条。
- 变更：恢复助手尾句扫描（默认开）：助手回复明确说「重启：需要」即登记「发现」，由自动继续链路重启。
- 变更：手动重启支持 `SIGUSR2`：先给待续会话发「重启中 / restarting」再退出（macOS/Linux）。
- 变更：会话消息前缀改为中性的 `[PlanBox]`；工具/API 文案补英文；零宽标记容错尾部空白。
- 材料：mockup 设置页改为正则 textarea，9 张截图重渲（uiCommit ee18df8）。
- 修复：倒计时绑定进程代际；新进程不再恢复旧 deadline，避免双重启，并在面板提示“已随进程重启取消”。
- 修复：启动续跑在飞时巡检被跳过，现改为 2 秒后补跑一次。
- 修复：授权门在 controller 存在但读不到 events 时 fail-closed。
- 合并倒计时唤醒：只保留宿主 deadline 定时器，删除事件钩子里的重复 wake。
- 安全：关键词正则单条 ≤120 字、≤20 条，匹配文本截断 400 字，降低 ReDoS 风险。
- 清理：移除已废弃的 `autoRestartLimit` 配置/客户端字段与死词表键。
- 国际化：授权词支持 `allow restart`（英文）并拒绝否定写法；EN 帮助文案改为英文；重启提示改为「重启中 / restarting」。
- 修复：重启前「重启中」提示在无 items 的路径（立即重启路由/确认卡）也发送（复用 restartItems）。
- 变更：排除默认正则凝练为两行（中文否定 + 英文否定）。
- 变更：纳入默认正则凝练为两行（重启后…动作 / 必须…后重启 + 英文）；旧默认词表自动迁移，自定义词保留。
- 变更：默认纳入词/排除词直接填入设置输入框（不再只用灰色占位提示）；排除词内置中英文默认值。
- 修复：事件驱动模式取消周期巡检后，倒计时到点没有唤醒源；新增宿主 deadline 定时器，到点自动执行。
- 恢复关键词「发现」：改为每行一个正则；纳入任一命中即登记「发现」，排除任一命中则不登记；设置页为两个正则输入框。
- 移除关键词扫描与助手消息扫描：面板任务只来自手动登记和异常中断；设置页不再有触发词/排除词，`scanAssistant` / `keywords` / `excludeKeywords` 不再生效。

### 新增

- 关键词配置：`~/.dsh/planbox/config.json` + 面板齿轮设置，自定义触发词/排除词，留空回退默认；触发/排除词支持最多 10 字间隔的模糊匹配，默认覆盖“重启后复验/验证/检查/测试”等说法；旧版默认词自动迁移并保留自定义词；
- 100 步持久化撤回栈：单条/全部忽略都可撤回，取消全部忽略确认；
- 扫描结果按会话持久化：10 分钟复用窗口、200 会话上限、配置/撤回失效、损坏文件自动备份；
- 缺失回合/会话：宿主 `/locate` 预检，会话不存在不跳转，回合不存在跳最新回合；宿主扫描发现锚点超过会话最新回合、或锚点落在 dsh-rewind 的 replace 隐藏区间时，直接标记行内红色「缺失」徽标；
- 模型工具只保留 `planbox_list` / `planbox_defer`；`planbox_resume` 不再暴露给模型，恢复必须由用户从面板触发；
- 行内与详情元信息去重：详情底部只保留精确时间；
- **自动继续开关**：面板标题右侧 `role="switch"`，默认关；开启后每个 DSH 进程启动时自动续跑全部待续任务一次，空闲超过 `idleMinutes`（默认 0）且有待续任务时自动请求重启；
- 配置升级到 v5：`autoResume`、`idleMinutes`；`POST /api/planbox/config` 改为字段级合并，只改开关不会覆盖关键词；
- 重启路径：`DSH_PLANBOX_SUPERVISOR=1` 时以退出码 75 交给 `scripts/planbox-supervise.sh|.ps1` 拉起；否则用内置 `scripts/planbox-relaunch.mjs`（等旧进程退出后按原 argv 重启）；
- `auto-run.json` 防循环：`bootId`（每进程一次）、`fingerprint`（同批任务只重启一次）、`restartBlocked`；
- 冲突避免：检测到其它续跑插件时自动继续停用；锚点之后已有新消息的会话跳过，避免重复发送；
- 自动重启后关闭旧标签页：新进程通过 `BroadcastChannel` 广播 `bootId`，旧标签页自行关闭；浏览器拒绝关闭时显示失效提示；

### 自动继续的失败处理

- 自动重启只认「可续跑」任务（锚点之后没有新的用户消息）；已被推进的条目自动删除/写忽略，不再反复触发重启；
- 同一批任务续跑失败最多自动尝试 **2 次**，之后不再自动重启，改由用户手动处理；
- 续跑成功后 **60 秒冷却期**（仅对扫描类任务生效），避免助手回复里的“重启后继续”又触发一轮重启；
- 失败项在面板置顶，展开详情底部按钮上方显示「自动续跑失败」提示与「确认」；确认后不再自动重试。
- 材料层重做：`mockup/panel.html` + `mockup/render.mjs` 用本机 Chrome 无头渲染 9 张模拟截图（中文 6 状态 + 英文 3 状态），`screenshots.json` 升级为含 state/尺寸/commit 的清单。
- 新增 `assets/icon-180.png`；市场条目描述补充「自动继续默认关闭、开启后可能产生费用」；新增 `market/dshmarket-entry.yml` PR 材料。
- `relaunch.log` 写入前脱敏（URL token / Bearer / sk- / ghp_ / npm_），超过 1MB 轮转并保持 0600。
- `scan-cache` 只保留当前仍存在的会话；迁移完成后删除旧 `~/.dsh/auto-resume` 文件；配置新增 `injectPolicy`（默认开）。
- 修复：无任务普通启动不再显示「上次自动重启已完成」；`dsh-rewind` 注入消息/被隐藏区间不再被误判为「已推进」而静默删除任务。
- 重启结果统一提示：完成与异常使用同一样式横幅，均带上次时间（`MM-DD HH:MM`），异常用红底、完成用绿底。
- 列表刷新更及时：面板打开时也每 15 秒轮询（原为关闭时才轮询、打开时 60 秒），标签页切回时立即刷新。
- 关键词设置改为单行输入：逗号/顿号分隔；等于默认词表时输入框留空、用占位符提示默认值，不再铺一长串重复词。
- 重启结果横幅增加「确认」按钮：确认后横幅消失、失败记录清空、不再自动重试（`POST /api/planbox/auto-ack {auto:true}`）。
- 自动重启前增加 1 分钟倒计时横幅：「立即重启」立即执行，「暂缓」压住这一批且不关闭总开关；倒计时结束自动重启。
- 倒计时改为 **1 分钟**；「取消」更名为「暂缓」，语义为压住这一批、不关闭自动继续总开关。
- 测试：补预算跨 boot 早退分支、桌面桥 `via`、版本一致性、浅色主题与键盘冒泡回归。
- 变更：每次把「自动重启 ×N」调整到 >0 都会先弹费用确认。
- 安全：`planbox_defer` 的 prompt ≤4000、note ≤2000、队列 ≤200；脱敏补 `dsh-auth-*` Cookie 与 `user:pass@`；`clearStaleBridge` 同时清 `pendingFingerprint`。
- 证据：`docs/evidence/.../SHA256SUMS.txt` 改为 `shasum -c` 可校验格式（缺失日志已注明）。
- 修复：`/pending` 与 `/state` 未返回 `autoRestartLimit`，导致确认后重新加载又显示 ×0。
- 变更：自动继续开关改为「自动重启 ×N」（0–10，0 = 关闭）；每进程最多自动重启 N 次；重新开启会清空 ack/预算/计数，避免上次失败后卡死。
- 变更：默认扫描本进程启动后的助手消息（`scanAssistant` 默认 true）；每个进程最多自动重启 1 次（`restartedBootId` 守卫），避免助手措辞造成重启循环。
- 测试：助手消息仅收进程启动后的内容（`assistantSince`），历史消息不会在重启后重复触发。
- 安全：自动重启/自动续跑默认只处理系统发现的「重启 / 中断」项；`planbox_defer`（模型登记）与手动登记的任务默认只进面板，等待用户审核。模型登记可用 `autoRestartModelTasks` 显式放行。
- 安全：`relaunch.log` 脱敏改为按行缓冲，token 跨 `data` 块到达也不会漏；新增 `--token`、`token:`、`Cookie:`、JWT 四种形状。
- 修复：重启后旧标签页未关闭——旧页重连到新进程时会把 bootId 更新成新值，不再判定过期；现在记录本页首次 bootId，一旦连到更新的进程即触发关闭，浏览器拒绝关闭时显示失效遮罩。
- 2026-12-06 macOS 实测：旧标签页在重启后自动关闭，新进程续跑正常。
- 安全：开启自动继续时 `POST /api/planbox/config` 必须带 `costAck:true`，否则返回 428；客户端开关已自动携带确认。
- 修复：旧数据迁移在目标文件已存在时不再静默删除旧队列，改为在数据目录留 `*.legacy-<时间戳>` 备份后再移除。
- 修复：助手回复里的「重启 + 需要」措辞会被发现规则当成待续任务（实测造成两次非预期重启）；新增 `scanAssistant`（默认 `false`），默认不扫描助手消息，用户关键词与模型登记不受影响。
- 修复：写入 `desktopBridge` 后 tick 又起一轮倒计时并重复写桥；现在检测到桥标记直接返回 `bridge-pending`。
- 自动链路收敛到系统任务：只有「重启（发现）/ 中断」项会触发自动重启与自动续跑；手动登记的任务保留在面板，由用户自己决定何时继续。模型登记（`planbox_defer`）默认也需要人工审核，可把 `autoRestartModelTasks` 设为 `true` 让它重新参与自动链路。
- 英文界面：行内快照（下一步 / 文件 / 验证 / 上次失败）改走词表，重启提问卡改为中英双语；重启器日志改为认 `DSH_PLANBOX_DIR`，Windows 上也能真跑日志脱敏测试。
- 自动重启改为「一次性授权」：去掉面板上的 ×N 次数设置，改为带圈问号说明——在某条用户消息末尾写「允许重启」，才允许自动重启一次；授权按消息 seq 消费，用过即失效。
- 自动重启加窗口总闸：30 分钟内最多 3 次，超限写 `restartBlocked` 并在面板提示，避免续跑后仍失败的会话无限重启烧模型调用。
- 启动续跑在飞时巡检不再起倒计时（`boot-in-flight`）；续跑成功后撤掉残留确认卡，杜绝「点确认再重启一次」。
- 设置页占位符、中断恢复计数、复制建议成功提示全部走词表，英文界面不再出现中文或全角括号。
- 日志脱敏补 5 类形态（GitHub 细粒度 PAT、AWS 密钥、Basic 认证、`*_TOKEN=` 环境变量、中文「访问码/令牌」）；CLI 内置重启器改为等 `spawn` 事件，拉起失败不再 `exit(0)`。
- 市场索引预写 0.9.0；最终包只保留 9 张现行截图（6 个兼容旧名副本已移除）；README/RELEASE/macOS 口径统一。
- `idleMinutes` 默认改为 `0`（不额外等待），允许 0–120。
- 按钮悬停颜色对齐 DSH：主按钮（含「开启」）改用发送按钮同款 `--dsw-alias-button-info-*`，图标/小按钮/次级按钮统一 `--dsw-alias-interactive-bg-hover`，开关轨道改用 DSH 开关 token。
- 锚点判定修正：只有「锚点之后出现新的用户消息」才算被推进，助手回复不影响自动续跑；
- 首次开启弹确认（费用与重启说明）；无可用重启方式时面板显示横幅。

### 修复

- 移除默认的过宽排除词（不重启/不用重启等），避免“不用担心，重启后继续”被模糊排除；旧配置迁移到 `version: 4` 时清理默认排除词并保留自定义排除词；
- 否定动作只在作用于当前正向动作时生效；“重启后继续，不用再验证”“重启后不用验证直接继续”不再漏检，“重启后不验证/不再验证/没有验证”不再误报；
- **R1**：重启前的裸「别 / 勿」也识别为否定——`先别重启后继续`、`千万别重启后继续`、`请勿重启后继续` 不再被收为任务；`千万别忘了重启后验证` 仍为正向；
- **R2**：「别处 / 别人」不算否定——`重启后到别处验证一下`、`重启后让别人验证` 恢复识别。

### 测试

- 宿主 177（176 通过 + 1 跳过）、客户端 43、自动继续生命周期 37 + 2，共 259 项通过（Windows 为 175 通过 + 2 项 POSIX 跳过）；
- 新增配置迁移/合并、单次锁、空闲门禁、fingerprint 去重、守护/内置两条重启路径、开关渲染与 aria 回归。
- 新增自动继续生命周期自动测试（宿主 20 项 + 客户端 4 项）：启动续跑、并发锁、空闲重启、静默期、失败上限、锚点守卫、关键词单行输入、旧标签页判定。
- 修复失败后处理指纹被锁死、导致「最多自动尝试 2 次」实际只生效 1 次的问题。
- 确认（自动续跑失败横幅/单项）后，同一批任务不再自动重试；已确认批次在下次启动时跳过，且不会重新弹出失败横幅。
- `resumeSelected` 整体抛错也计入尝试上限；`restartBlocked` 在成功重启后清除；没有 `appExit` 时明确标记为不可自动重启。
- `relaunch.log` 权限收紧为 0600，并在超过 1MB 时轮转；删除无用的 textarea 样式；空关键词保存后输入框保持留空。

## [0.9.0-mac.6] — 2026-12-04

修复第五轮复审的 N1 反向回归。

### 修复

- 裸「别 / 勿」恢复为否定，但用后行断言排除 `特别 / 分别 / 个别 / 区别 / 级别 / 类别 / 性别 / 识别 / 告别 / 派别`；
- `重启后别急着继续`、`重启后别马上验证`、`重启后勿急于继续` 不再被收为任务；
- `重启后特别验证一下`、`重启后分别验证前后端`、`重启后别忘了验证` 仍正常识别。

### 测试

- 新增裸否定与正向词共存回归；
- 宿主 87 → 88 项、客户端 26 项。

## [0.9.0-mac.5] — 2026-12-04

修复第四轮复审的 N1 残留（阻断项）。

### 修复

- 否定词去掉裸「别 / 勿」，不再误伤 `特别 / 分别 / 个别 / 区别`；
- `别忘了 / 别忘记 / 千万不要忘了 / 勿忘` 视为正向提醒，`重启后别忘了验证`、`重启后千万别忘了继续` 恢复识别；
- `positiveMarkerIn` 只在命中“重启类”标记时套用重启否定；自定义词（如 `部署后复查`）不再被文本里无关的「不需要重启」压掉。

### 测试

- 新增 `特别 / 分别 / 别忘了 / 千万不要忘了 / 自定义词 + 否定重启` 回归；
- 宿主 86 → 87 项、客户端 26 项。

## [0.9.0-mac.4] — 2026-12-04

修复第三轮复审的 N1 回归（阻断项）。

### 修复

- 去掉「按逗号切子句」：改为在完整文本上逐个「重启」判断否定，`重启后，继续第三步`、`重启 DSH 后，复验` 不再漏报；自定义词 `部署后，复查一下` 同样恢复识别；
- 否定改为**局部判定**：只认紧挨「重启」的需求否定（`不需要重启`/`无需重启`/`不重启`）和重启之后对动作的否定（`重启后先别验证`/`重启后没必要复验`）；
- `千万别忘了重启后验证`、`千万别忘记重启后继续`、`没必要担心重启后继续` 这类正向提醒不再被误判。

### 测试

- 新增逗号后置、自定义词逗号、正向提醒三类回归；
- 宿主 84 → 86 项、客户端 26 项。

## [0.9.0-mac.3] — 2026-12-04

按复审结论继续收紧 N1/N3/N4，并补 N2 集成测试。

### 修复

- **N1**：否定词表扩展（先别/千万别/没必要/无须/用不着/别再）；`restartNeededIn` 识别「不需要重启 / 无需重启 / 不重启」；否定改为**按子句**判断，同一句里的肯定子句不再被压掉；
- **N3**：缺失徽标增加会话内 60 秒 TTL 巡检；清理改为同时比对条目 `updatedAt`，条目刷新后不再保留旧徽标；
- **N4**：忽略不再信任扫描缓存（可能是已删除会话），统一按会话列表校验；列表不可用时一致放行，不再出现「第一个放行、后面拒绝」。

### 测试

- 宿主 80 → 84 项、客户端 25 → 26 项：新增否定短语、`createStore` 旧目录权限集成、缓存幽灵 id、列表失败一致性、徽标清理纯函数。

## [0.9.0-mac.2] — 2026-12-04

修复专家评审的 N1/N2，并补齐 D1/D2/D5 的有效回归测试。

### 修复

- **N1 否定句误报**：新增 `negatedRestart` 守卫，`重启后不需要复验 / 重启后不需要继续` 不再被收为发现任务（用户消息与助手「重启后续」两处都生效）；
- **N2 旧目录权限**：首次创建/启动时同时收紧旧数据目录 `~/.dsh/auto-resume`（0700 / 0600），不再残留全局可读的历史数据。

### 测试

- 新增：否定句扫描、`hardenDataDir` 权限、按 id 类型不符、忽略前会话校验、自定义关键词按 id 恢复；
- 宿主 75 → 80 项、客户端 25 项。

### 文档

- `RELEASE.md` / `NEW-DEVICE.md` 的测试计数与 macOS 验证状态同步为实际值。

## [0.9.0-mac.1] — 2026-12-04

拉取 `snbc_win` 最新提交（模糊关键词、重启后续检测、保存确认、忽略无 toast），并保留发布门禁 D1–D7 修复。

### 来自 snbc_win

- 关键词改为模糊匹配（字符按序出现、允许间隔），旧默认词自动迁移并保留自定义词；
- 新增「重启后续」检测；设置保存确认移到按钮旁；忽略等操作去掉成功 toast；
- 工具保持 `planbox_defer` / `planbox_list` 两个，恢复只走 UI。

### mac 保留

- D1 按 id 恢复补传关键词配置；D2 只接受匹配 id；D3 缺失徽标 TTL + 列表清理；D4 详情去重；D5 忽略前校验会话；D7 注释同步 10。
- D6（空数组=不排除）未采用：保留 snbc_win 的「留空回退默认词」语义。

### 测试

- 宿主 73 → 75 项、客户端 23 → 25 项。

## [0.8.7] — 2026-12-04

### 文档与平台文案

- 平台承诺收敛为宿主 Windows / macOS + 客户端 DSH Web；Linux 与 iOS/iPadOS 不再作为已验证承诺；
- README 操作说明明确「中断恢复」会处理当前所有异常中断任务；
- 加入三张界面示意图与 `screenshots.json`，接入 README；dshmarket PR #20930 截至 2026-12-04 仍未合并；
- 修正 INSTALL / OPERATIONS / HANDOFF 中 npm 状态、助手消息扫描、鉴权相关表述；
- 版本号与客户端日志版本同步到 0.8.7。

### 测试

- 宿主 55 项、客户端 18 项全过；无功能代码变化。

## [0.8.6] — 2026-12-01

### 发布

- 已发布 npm `dsh-planbox-dyb@0.8.6`（latest）；Windows 测试通过，0.8.6 无功能代码变化。

### 发布准备（市场分发）

- `package.json` 新增 `engines.dsh`（`>=0.2.2-rc.1 <0.3.0`），市场据此显示兼容性；
- 包内新增 `market/index.json`（format-1 索引，已用官方 `parseMarketIndex` 校验），可通过 jsDelivr 直接作为 Discover 索引源；
- 版本号与客户端日志版本同步到 0.8.6。

### 兼容性

- 插件是纯 JS 宿主半 + Web 客户端半，无按操作系统分支：Windows / macOS / Linux 宿主与任意现代浏览器（含 iOS/iPadOS Safari）使用同一份包；
- 安装脚本仅用于源码方式（Windows 用 `install-target.ps1`，其余用 `apply-profile.mjs`）；npm 安装不经过脚本。

## [0.8.5] — 2026-11-25

### 发布

- 已发布 npm `dsh-planbox-dyb@0.8.5`（latest）；Windows/macOS 验证通过。

### 修复

- 「重启 + 需要」默认间隔从 5 字符放宽到 10 字符，并排除「之前 / 以前 / 可能 / 不用 / 无需」等反向说法；
- 未收尾回合（有 `turn/start`、没正常 `turn/end`）不再因为回合开始后的用户消息被误判成“已继续”，仍归为中断；
- `pending.json` / `dismissed.json` 解析失败时先备份为 `.corrupt-*`，不再静默覆盖；
- `planbox_resume` 恢复全部必须显式传 `all: true`，避免模型漏传 `ids` 时误恢复全部任务；
- 放宽「等重启后继续」的识别（重启完 / 重启之后 / 重启 DSH 后等）。

### 测试

- 宿主 55 项、客户端 18 项全过；新增反向说法、未收尾回合、损坏文件、批量恢复保护断言。

## [0.8.4] — 2026-11-24

### 发布

- 已发布 npm `dsh-planbox-dyb@0.8.4`（latest）；macOS 实机验证通过。

### 新增 / 修复

- 「详情」定位到任务对应回合的**开头**：优先点击 DSH 自带的回合导航按钮（支持中英文 aria-label）；按钮不可用时从 `data-turn-tail` 回溯到上一回合边界后的第一个节点再滚动；最多重试约 2.4 秒；
- 手动「加入计划任务」会把所点回合的 `turn` / `seq` 一起提交，按点击的那一轮登记，不再取会话最后一轮；
- 统一任务模型：一条记录由 `sessionId + turn + kind` 标识，汇总时按 `manual > interrupted > auto` 合并，不再在手写队列、扫描、异常三处重复过滤；
- 面板类别「自动」改名为「发现」；
- 助手最后一条消息中「重启」「需要」间隔 ≤5 字符（排除「不需要」）时，24 小时内自动收为「发现」任务；间隔/窗口可用 `DSH_PLANBOX_RESTART_GAP` / `DSH_PLANBOX_RESTART_HOURS` 调整；
- 面板按会话分组：同一会话内手动、发现、中断混排，按回合由旧到新；最近从计划任务点开过的会话优先，其余按任务更新时间；
- 「详情」跳转期间在任务标签旁显示「跳转中…」动画，定位完成或超时后消失；长会话的回合导航是虚拟列表，目标不在可视区时先滚动导航轨再点按钮；
- 按钮「查看」改名为「详情」，取消内容元素的悬停 title，完整信息改为点击详情后在行内展开；点整行仍跳会话，详情里不再提供打开按钮；
- 移除所有左下角操作提示（已打开、已填入建议、已复制等）；
- 「全部忽略」的确认条支持点击其他位置取消；
- 回合导航只在目标会话 DOM 挂载后进行，避免切换会话时误点旧会话的导航控件、造成额外卡顿；

### 测试

- 宿主 52 项、客户端 18 项全过（新增回合导航、开头定位、手动回合锚点与会话分组断言）。

## [0.8.3] — 2026-11-24

### 修复

- 面板优先使用已有的扫描缓存，过期也在后台刷新；「全部忽略」「中断恢复」不再等整轮刷新才可点；
- 单条忽略后的旧加载结果不再回填列表/数字；宿主扫描增加代际校验，在途扫描不会把已忽略项重新写回缓存；
- 打开面板时队列与扫描并行读取。

### 变更

- 底部「恢复中断」改名为「中断恢复」。

### 测试

- 宿主 47 项、客户端 13 项全过。

## [0.8.2] — 2026-11-24

### 新增

- 任务记录带对话锚点：显示「第 N 轮 · #消息号」，查看时提示打开的是哪次对话；
- 手动登记（按钮/`planbox_defer`）和自动结果分开记录；同会话、同来源类别只保留最新一条并更新到最近对话；
- 自动扫描项每次按最近对话刷新锚点。

### 测试

- 宿主 47 项、客户端 13 项全过；新增锚点提取、手动/自动分离、锚点更新断言。

## [0.8.1] — 2026-11-24

### 兼容

- 可与自动续跑插件共存：异常中断检测会忽略“中断后已出现新用户消息”的会话，避免已被自动续跑的会话继续挂在面板上；
- 「恢复中断」投递前复核会话运行状态与尾部，已继续/运行中的异常项直接跳过，不重复发「继续」；
- 文档移除“不要和自动续跑插件同时启用”，改为兼容说明。

### 测试

- 宿主 44 项、客户端 11 项全过；新增“已继续的异常项不重复列出/不重复投递”断言。

## [0.8.0] — 2026-11-24

### 改名（破坏性）

- 包名：`dsh-auto-resume-dyb` → **`dsh-planbox-dyb`**，版本 0.8.0；
- loader / client module / 系统提示 section：`planbox-dyb`；
- API：`/api/auto-resume/*` → `/api/planbox/*`；
- 数据目录：`~/.dsh/auto-resume` → `~/.dsh/planbox`；首次启动自动复制旧 `pending.json` / `dismissed.json`；
- 环境变量：`DSH_PLANBOX_DIR` / `DSH_PLANBOX_ABNORMAL_DAYS`；旧 `DSH_AUTO_RESUME_*` 保留兼容；
- 工具：`defer_resume` / `list_pending_resumes` / `resume_pending_tasks` → `planbox_defer` / `planbox_list` / `planbox_resume`；
- 客户端事件与 CSS 前缀：`dsh-planbox-dyb:changed` / `dpb-*`；
- 旧 npm 包 `dsh-auto-resume-dyb` 标记 deprecated，指向新包。

### 测试

- 宿主 41 项、客户端 11 项全过；新增旧异常窗口环境变量兼容断言。

## [0.7.0] — 2026-11-24

### 发布

- 已发布 npm `dsh-auto-resume-dyb@0.7.0`（latest）；空 profile 从 registry 安装验证通过。

### 发布准备

- `package.json` 去掉 `private`，补齐 `license`（MIT）、`author`、`repository`（含 `directory`）、`keywords`、`engines`（Node ≥ 20）、`scripts.test`；
- 新增 `LICENSE`（MIT）并纳入 `files`；tarball 只含 `index.js` / `client.js` / `cordis.patch.yml` / `README.md` / `LICENSE`；
- 文档明确平台支持：宿主 Windows / macOS / Linux，客户端任意现代浏览器（含 iOS / iPadOS Safari）。

### 兼容（iOS / 触屏）

- 面板底部改用 `calc(62px + env(safe-area-inset-bottom))`，避开 iPhone 底部安全区/工具栏；
- 高度改用 `min(70dvh, 560px)`（保留 `vh` 回退），iOS 地址栏收起时不跳变；
- 列表加 `-webkit-overflow-scrolling: touch`；
- `@media (pointer: coarse)` 下放大点击目标：入口 34px、行内按钮 30px、尾部按钮加大内边距。

### 未发版调整

- `publish` 侧栏底部「计划任务」入口靠右（`margin-left:auto`，提交 `d9ff13d`）；版本号仍为 0.7.0。
- `mac` 设备分支同步到 `publish` 的 0.7.0（含侧栏入口靠右与发布文档），发布/设备分支不再分叉。
- 干净 Web profile 用 0.7.0 tarball 完成安装、`--dump-config`、宿主模块 import 与卸载验证；macOS 上 41 + 11 测试全过。

### 测试

- 宿主 41 项、客户端 11 项全过；`npm pack --dry-run` 校验包内容。

## [0.6.1] — 2026-11-23

### 修复

- mac 分支 0.6.0 重构时残留了一行 `onResume: resume`（同名变量已改名为 `restore`），点开面板即抛 `ReferenceError`，React 卸载整棵子树，表现是「侧栏入口点了就消失」。
- 新增客户端渲染冒烟测试：用带 hooks 的假 React 真正执行侧栏组件与面板，专门覆盖「未定义引用」这类只在渲染时才暴露的错误（此前的测试从不渲染组件，所以漏掉了）。

### 测试

- 客户端 10 → 11 项。

## [0.6.0] — 2026-11-23

### 文档

- `main` 补齐 [USAGE.md](./USAGE.md)、[INSTALL.md](./INSTALL.md)、[OPERATIONS.md](./OPERATIONS.md)、[RELEASE.md](./RELEASE.md)，并把 README 改成文档索引；未发布状态与阻塞项写入 RELEASE。

### 变更（破坏性）

- 移除任务状态机和所有状态标签（继续中 / 已完成 / 失败）及「已完成」分区；不再按会话尾部推断任务进度。
- **恢复中断**只对异常中断项发一句「继续」，投递成功后直接删除任务记录（客户端同步移除），不再转成计划任务保留。
- 新增强调：用户需要自己审核每个任务的继续；插件只负责提醒、建议和投递。
- 「建议」按钮、全部忽略、异常中断检测、计划任务登记等主要提醒能力不变。

### 测试

- 宿主 39 项、客户端 11 项全过；移除状态机用例，改为“恢复后消费记录/不渲染状态标签”断言。

## [0.5.2] — 2026-11-23

### 性能

- **全部忽略 / 单条忽略改为本地即时生效**：点了先移除列表，再后台确认；失败才恢复。不再等“写盘 + 重新拉列表 + 重扫”。
- 批量忽略只读写一次 `dismissed.json`，并从扫描缓存中移除对应项，不再把整个扫描缓存作废。
- 队列增删改不再清空扫描缓存，避免计划任务操作后触发最近 80 个会话的全量重扫。
- 兜底扫描改为 6 路并发读取会话尾部，刷新/首次打开面板的等待明显缩短。

### 测试

- 宿主 45 项、客户端 11 项全过；新增“忽略后扫描缓存仍保留且只移除对应项”断言。

## [0.5.1] — 2026-11-23

### 变更

- 底部「全部继续」改为 **恢复中断**：只对仍处于初始状态的异常中断项发送一句「继续」；继续中 / 已完成 / 失败的任务不动。
- 宿主对已转成计划任务的异常 id 做幂等保护，避免重复投递。

### 测试

- 宿主 45 项、客户端 11 项全过；新增“只选初始中断项”和“已转计划跳过”断言。

## [0.5.0] — 2026-11-23

### 变更

- 概念更名：**待续任务 → 计划任务**（面板、按钮、工具描述、系统提示、文档）；工具名 / 路由 / 数据目录保持不变，旧数据兼容。
- **全部继续不再清空任务**：登记项标为「继续中」；扫描/异常中断候选项在继续时转成正式计划任务，同样保留并按会话尾部推进到「已完成 / 失败」。
- 底部新增 **全部忽略**（在「全部继续」左侧），点击先弹确认条，确认后清空当前列表。

### 测试

- 宿主 44 项、客户端 10 项全过；新增多 id 忽略路由与“继续后任务保留”断言。

## [0.4.0] — 未发布

### 新增

- **每行新增「建议」按钮**（在「查看」左侧）：把该任务的续跑建议（说明 + 结构化快照）填进聊天输入框但**不发送**，用户可自行编辑后发出。
  - 填入前先切到任务对应的会话，等 composer 的 `binding` 就绪；
  - 输入框为空 → 直接填入（`whenDraftExists: 'keep'` 返回 `applied`）；
  - 输入框已有内容 → 弹确认框「是否从下一行开始填入建议？」，确定后按 `append` 追加新段落，取消则不动；
  - composer 正在提交（`blocked`）或接口不可用 → 退回复制到剪贴板，并给 3 秒提示。
- 计划项新增 `suggestion` 字段：续跑提示去掉 `[自动继续] ` 前缀后的文本，供「建议」按钮使用。

### 测试

- 宿主 42 → 43 项（建议文本去前缀、含快照段落）；客户端 10 项（更新行内三按钮断言：建议/查看/忽略各自独立、都不触发整行跳转）。

## [0.3.0] — 未发布

### 新增（破坏性：工具参数与输出扩展）

- `defer_resume` 新增四项可选结构化快照：`nextSteps[]`（最多 12 条）、`filesTouched[]`（最多 20 个）、`verifyCommand`、`lastFailedCommand`。四项全空时退回原来的纯文本提示，旧登记项完全兼容。
- 续跑提示升级为「任务说明 + 上次进度快照」两段：步骤按序号列出，文件、验证命令、上次失败命令各占一行，模型重启后能直接接上而不用重新摸索。
- 面板行内新增「下一步：…（+N）」提示，悬停显示完整快照。
- `list_pending_resumes` 输出新增 `snapshot` 字段（无快照时省略）。
- 系统提示（`auto-resume-dyb:policy`）同步要求模型尽量填写这三项快照。

### 测试

- 宿主 39 → 42 项（归一化去空/限长、快照入库与续跑提示拼装、无快照的兼容路径）；客户端 9 → 10 项（下一步行渲染与悬停内容）。

## [0.2.0] — 未发布

### 新增

- **任务状态机**：登记项从"继续后即消失"改为 `pending → resuming → done / failed`。点「继续」先标记「继续中」，下次打开面板时按该会话最后一个回合推进：正常收尾 → **已完成**（保留 24 小时供确认）；`error` / `interrupted` / 未正常收尾 → **失败**，详情带原因，可再点「继续」重试。
- 面板新增「已完成」分区与状态标签（继续中 / 已完成 / 失败），已完成行弱化显示，忽略即清除。
- `list_pending_resumes` 工具输出同步带 `state`、`lastResumeAt`、`lastOutcome`，并新增【已完成】分区。

### 测试

- 宿主 34 → 39 项（生命周期映射、resuming→done、失败保留原因、完成态 24 小时清理）；客户端 7 → 9 项（已完成分组、状态标签）。

## [0.1.3-dev] — 未发布

### 新增

- 面板里的任务行**整行可点**，行为与「查看」一致：跳转到对应会话并置顶到「正在查看」；支持键盘 Enter / 空格，有 focus 描边；行内「查看 / 忽略」按钮阻止冒泡，「忽略」不会误触发跳转。

### 修复

- `list_pending_resumes` 工具输出漏掉模型自己登记的计划项：三个分区的过滤条件都排除了 `source === 'queue' && origin === 'model'`，结果只打印「共 N 条」却没有内容。现在与客户端面板一致，归入「扫描到」。

### 工程化

- 代码托管到华为云 CodeArts（IPD 项目 `dsh-auto-resume-dyb`），`main` 为集成分支。
- 新增根目录 `README.md`（双设备克隆与安装流程）与 `.gitignore`（排除 `node_modules/`、`*.zip`、`.env`、`*.bak-*`）、`.gitattributes`（`*.ps1` 走 CRLF）。
- 版本号与客户端日志版本统一为 `0.1.3-dev`。

## [0.1.2] — 2026-11-21

### 修复

- **并发单飞吞请求**：`resumeSelected` 原来用全局 promise 做单飞，第二个调用会原样拿到第一个调用的结果——另一个标签页点「继续」等于没执行，还显示成功。改为按会话加锁：同一会话的并发请求立刻返回「该会话正在继续中，请稍后刷新再试」，不同会话可并行。
- **异常中断永久堆积**：新增 7 天回溯窗口（`DSH_AUTO_RESUME_ABNORMAL_DAYS` 可调，`0` 表示不限），更早的历史中断不再出现在面板里；显式按 id 继续不受该窗口限制。

### 测试

- 宿主测试 28 → 34 项（新增并发抢同一会话、不同会话并行、窗口过滤、`Infinity` 不限、环境变量解析、工具分区渲染）。

## [0.1.1] — 迁移快照

- 打包为 `dsh-auto-resume-dyb-src.zip`，用于在新设备上接手开发。
- 宿主侧 28 项、客户端侧 6 项测试全过；真实链路（冷会话唤醒、投递 `[自动继续]`）已验证。
