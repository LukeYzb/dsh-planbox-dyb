# 0.9.6 宿主提问桥（console-hm 手机可见）验证记录（2026-12-18）

分支：`0.9.6`（从 `main` 的 `ca4980c` 分出；版本号暂仍为 0.9.5，未发版）。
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

## 2. 实现

- 新增 `src/countdown-question.js`：
  - `buildCountdownQuestion`：问题「将在 N 秒后自动重启 DSH（X 条待续任务）。现在立即重启吗？」
    + 英文，选项「是 / 否」；
  - `countdownDecisionFromAnswer`：把手机/宿主的 `AskUserQuestionAnswer` 映射为 `now` / `cancel` / 空；
  - `createCountdownQuestionBridge`：调用 `ctx.get('userQuestions').ask`，管理单个活动提问、
    AbortController、同一 deadline 只发一次。
- `index.js`：
  - 静默模式倒计时建立/指纹刷新/已 armed 巡检时调用 `armCountdownQuestion`；
  - 回调：`now` 复用抽取出的 `requestAutoRestartNow`（与 `/api/planbox/restart` 共用）；
    `cancel` 复用 `cancelRestartBatch`；
  - `cancelCountdownForActivity`、`performAutoRestartInner` 停止提问；
  - `/api/planbox/restart` 的 now/cancel 改走同一对 helper。
- `src/store.js`（`clearRestartState`）与 `src/restart.js`（`clearRestartWindow`、
  `disposeAutoRestartState`）停止提问；不改变客户端卡与 notify-me 兼容。
- **不带 agent** 调用 `userQuestions.ask`，并附带 `sessionId`：
  - 带 agent 时 DSH Web 客户端会收到 `user-questions/request` 并注册原生提问卡
    （pending precedence 1，高于 PlanBox 的 0），会顶掉/重复 composer 卡；
  - 不带 agent 时走根作用域；DSH Web 客户端没有会话 scope，不渲染原生卡；
    console-hm 的监听器是未打作用域标签的上下文，按 `dsh-scope` 规则接收所有事件；
  - console-hm 的 `sessionIdOf` 优先读 `req.sessionId`，用于推送标题/会话关联；
  - `chatNotice=true`（默认）不参与。

## 3. 本地验证

- `npm test`：**382** 项全过
  - 宿主 276（274 通过 + 2 Windows 跳过）
  - 客户端 55
  - 生命周期 44（含手机点「否」撤销倒计时、宿主提问发出/取消 abort）
  - 生命周期客户端 2
  - 提问桥单测 5
- 用本机 console-hm 0.8.2 的 `subscribeHostEvents` + `createPendingTracker` 做本地模拟：
  - bridge 发出的请求被 console-hm 认领，`tracker.snapshot().questions[0]` 带
    `sessionId`、问题文案、选项「是 / 否」；
  - 触发 `onPending` 推送（kind `question`）；
  - 调 `tracker.resolveQuestion({ rpcId, answers: [{ id, selected: ['是'] }] })`
    后 bridge 回调 `onNow` 执行，tracker 清空。
- 2026-12-18 09:0x（本地）DSH 宿主仍加载 0.9.5（分支代码尚未重载），真实宿主路径
  与手机端验证待做。

## 4. 待做 / 回退方案

- 重载 DSH 后（0.9.6 分支代码）：
  - 触发静默倒计时，确认 console-hm 日志出现「收到提问请求 q-N」/「提问卡通知已推送」；
  - 手机端应看到「需要你回答」推送与问答卡，点「是」立即执行、点「否」取消；
  - 确认桌面仍显示 PlanBox 的 composer 仿审批卡，没有出现原生提问卡；
  - 若根作用域请求未被 console-hm 接收：改为带 live agent 发问，并把 PlanBox 的
    `uiSession.registerPendingInteraction` precedence 提高到 > 1，同时处理原生卡隐藏；
    若手机端不接受无会话/无 agent 提问，则需改为按会话带 agent 提问。
- 发版前：版本号 bump 0.9.6（package.json / CLIENT_VERSION）、把 0.9.5/0.9.6 写进
  内嵌 `market/index.json` 后再 npm publish（避免 dshmarket 收录继续滞后）、
  更新 release notes / RELEASE / README / 证据、全量测试与打包。
