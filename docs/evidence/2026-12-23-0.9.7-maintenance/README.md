# 0.9.7 维护补丁验证记录（2026-12-23）

分支：`0.9.7`（从 `main` 的 `eefff76` 分出）；版本：`package.json` / `CLIENT_VERSION` 均为 0.9.7。

## 范围

- P1：`src/countdown-question.js` 的自定义文本回答解析——全句否定优先、肯定词仅接受明确组合，未知/空回答保持取消/不动作；新增回归用例。
- P2：`cancelRestartBatch` 取消后使扫描缓存失效（保留逐会话缓存），避免 `/pending` 继续返回已取消旧项。
- P2：`RestartBanner` 截止时间已过后不再排 500ms 定时器；加载加请求序号，忽略慢的旧响应；静默判断卡（输入区与浮层）到点后显示等待当前回合结束文案；对应的纯逻辑测试与双语文案断言。
- 测试隔离：清理外部 `DSH_PLANBOX_QUESTION_SCOPE`；agent scope 用例使用 `try/finally` 恢复环境。
- 恢复状态机：异常中断恢复改用内存 attempt（与目标回合绑定），识别旧/无关 turn/end 不结算；失败、中断、TTL 或宿主退出后释放并重新显示；正常完成后旧缓存中断项不再被 2 分钟保底复活；异常恢复不再写 dismissed 或按 userSeq 记 consumed。新增 5 个 host 回归用例，并更新原有 4 个相关断言。
- 跨会话重启额度：预算记录增加 `restartBudgetAt`；真人消息按事件时间晚于预算时间释放，不再跨会话比较 `userSeq`；`session/event` 丢失时扫描所有会话尾部（最多 200 条消息）核对；旧预算在加载时补齐时间基线。
- 取消倒计时回归修复：用户叫停发言与状态回落取消都推进 `restartBudgetAt` 和 seq 水位，避免时间兜底把叫停消息当成新一轮；补同会话/跨会话取消、更晚新消息和 apply 事件接线用例。
- 扫描与到点核对：tick 挂倒计时前复查 `scanEpoch`；全量扫描增加 60 秒硬超时；到点/状态回落按预算时间跨会话检查用户发言；预算时间兜底写盘前重读。
- 客户端细节：恢复等待提示只在 abnormal 项恢复成功后显示；`RestartBanner` focus/visibility 500ms 去重；宿主侧倒计时待交互 title 改为动态读取。
- 安全加固：`/api/planbox/client-error` 按实际读取字节限制正文（覆盖 chunked/无 Content-Length）；脱敏扩展 `Authorization: Token`、`X-Api-Key`、JSON 敏感字段；日志清理 Unicode 行分隔/双向控制字符。
- 界面截图：完成两轮复核修订，`screenshots.json` 升至 version 4、`uiCommit=3e42fbb`（6 张 3200×1800，中英各 3 张）；详见 `docs/ARTWORK-ISSUES.md` 与 `dsh-planbox-dyb/mockup/market-v2/README.md`。

## 验证结果

- 语法检查：`node --check index.js`、`node --check client.js`、`node --check src/countdown-question.js` 通过。
- 构建：`node scripts/build-client.mjs` 通过（4 片段重建 `client.js`）。
- Node 24.21 非宿主测试：
  - `test/countdown-question.test.mjs`：7 通过；
  - `test/auto-lifecycle.test.mjs`：53 通过；
  - `test/client.test.mjs`：58 通过；
  - `test/auto-lifecycle-client.test.mjs`：2 通过；
  - 合计 **120 通过、0 失败**。
- 环境隔离复核：在外部设置 `DSH_PLANBOX_QUESTION_SCOPE=agent` 时运行 `test/auto-lifecycle.test.mjs`，仍为 53 通过。
- Node 20.5：上述 4 个测试文件均退出码 0（7 / 53 / 58 / 2 通过）。
- 完整 `npm run ci`（2026-12-24，带子进程权限，代码 HEAD `3e42fbb`）：通过；测试 **409 项 = 407 通过 + 2 项 Windows 跳过 + 0 失败**（宿主 289 = 287 通过 + 2 跳过、客户端 58、生命周期 53、生命周期客户端 2、提问桥 7）；包含客户端重建、EOL 检查与 `client.js` 产物一致性检查。
- `node scripts/verify-pack-eol.mjs`：30 个打包文本文件均为 LF。
- 最终 `npm pack --ignore-scripts --dry-run`：37 文件 / **964,094 B packed / 1,546,232 B unpacked**；实际 tarball `dsh-planbox-dyb-0.9.7.tgz` 964,094 bytes，sha256 `2abef671604f81ba7465c2a09afe2fd560124cd693bf889ad2f1458321f4898a`（含 `market/index.json` 0.9.7 预置条目）。
- 干净 `DSH_HOME`（2026-12-24 最终构建，DSH CLI 0.2.3-alpha.4）：在隔离临时 home 中安装上述 tarball 成功；`plugin --profile web list` 显示 `dsh-planbox-dyb@0.9.7`，`--dump-config` 包含 `planbox-dyb`。连续 3 次 `dsh web --port 0 --no-open` 均输出 `ready (apply generation 1)`：
  - boot 1：bootId `22880:1798072991202`，端口 63497；
  - boot 2：bootId `26672:1798073003814`，端口 63506；
  - boot 3：bootId `268:1798073008099`，端口 63513。
  三次 stderr 仅有无害的 `windows-hide-console` 提示；结果页 token 地址鉴权属预期；临时进程已停止、临时目录验证后清理。
- 用户实机确认：2026-12-23 已在 Mac 设备完成 0.9.7 验证（具体范围与对应提交未逐项记录）；跨会话重启额度修复的实机过程见文末。

## 发布前仍需完成

- 合并 `main`、npm publish、annotated tag `v0.9.7`、GitHub Release、market 索引 0.9.7 真实时间戳回填、`CHANGELOG.md`/`docs/release-notes/0.9.7.md`/`CITATION.cff` 等状态从“准备中”改为发布状态。
- 发布后更新 `RELEASE.md` 当前状态与发布记录。
- 提交 awesome-dsh-plugin 描述 PR（当前做准备材料，尚未提交）；截图/列表更新后需复查 dshmarket 平台重建结果。

## 已处理 / 仍未纳入的 P2（2026-12-24 复核）

- 已处理：取消倒计时时间基线、`scanEpoch` 复查、扫描 60 秒硬超时、到点跨会话核对、预算兜底重读、`/client-error` 流式正文上限、脱敏扩展与 Unicode 日志清理、恢复提示仅 abnormal、`RestartBanner` 刷新去重、动态 pending title、截图复核重渲。
- 仍未纳入（记录到 0.9.8 或后续）：`running=false` 状态回落仍可能为插件注入回合触发 tick/scan（自循环未完全消除）；abnormal attempt 的 apply 级事件接线仍以 helper 单测为主，缺完整集成测试；其余 POST 路由未统一流式正文上限，读接口/SSE/`bridge-ping` 缺速率或连接上限；日志 PII 脱敏仍为规则型；未登记定时器 dispose 与完整 UI 行为测试基础设施未做。

## 跨会话重启预算修复实机验证（2026-12-23 17:54–17:57 本地）

- 修复：预算记录增加 `restartBudgetAt`；真人消息事件时间晚于预算时间即释放，不再跨会话比较 `userSeq`；`session/event` 丢失时从所有会话尾部核对真实消息，尾部读取深度提高到 200 条；旧预算在加载时补齐时间基线。
- 实机过程（host 36591 → 37436 → 37596，`8b4f4cb`，chatNotice=false，180 秒，root scope）：
  - `09:54:23.154Z` 在长时间活动回合后，会话尾部兜底成功命中预算后的新真人消息并进入 countdown；随后被手动重启打断；
  - `09:57:18.215Z` 真实触发后扫描发现项 `1 → 2`；
  - `09:57:18.828Z` `检测到预算后的新真人发言（会话尾部核对），重置重启额度`；
  - `09:57:18.832Z` 进入 `countdown`，发出 `scope=root` 宿主提问；console-hm 收到 `q-1`，推送到 1 台设备；
  - 手机点「是」；`09:57:34.546Z` console-hm `answers=1`；`09:57:35.066Z` `autoRestarts via:desktop`；
  - 旧 host 退出 `code 0`；新 boot `37596`：`resumed=2 / failed=0`；`09:57:46.146Z` 发现项 `2 → 0`。
- 结论：此前 `userSeq=38994` 的旧会话预算阻塞新会话、以及长回合尾部读取过浅的问题均已修复并通过实机验证。

## 最终代码实机验证（2026-12-24 09:05 本地，3e42fbb / b6ae216）

- 代码：host `56519` 已加载最终提交 `b6ae216`；chatNotice=false，autoResume=true，180 秒，root scope。
- 用户发真实触发后：`01:05:23.370Z` 扫描发现项 `0 → 1`；`01:05:24.000Z` 命中预算后的新真人发言并重置额度；`01:05:24.003Z` 进入 countdown 并发出 `scope=root` 宿主提问。
- 宿主提问链路：`01:05:24.002Z` console-hm `收到提问请求 q-1`；`01:05:24.334Z` 推送到 1 台设备（cloud）；`01:05:56.763Z` 手机侧 `answers=1`。
- 自动重启：`01:05:57.664Z` 旧 host 退出 `code 0`；`autoRestarts via:desktop`（fingerprint `1-18ya4gf`）；新 boot `57331` 为最终代码，`resumed=1 / failed=0`。
- 结论：最终 0.9.7 代码在 Mac 上完成真实触发 → 预算释放 → 宿主问询 → 手机点「是」→ 自动重启 → boot 续跑成功 → 旧 host 干净退出。

## 最终代码「否 / 是」双路径实机验证（2026-12-24 09:14–09:16 本地，console-hm 0.9.3）

- 前置：console-hm 通过插件管理器由 0.8.9 升级到 0.9.3，升级后手机实时流重新连接成功；host `57331`、PlanBox `e874b7d`。
- 「否」路径：`01:14:24.268Z` 检测到预算后的新真人发言，`01:14:24.271Z` 进入 countdown 并发出 `q-1`；console-hm `01:14:24.270Z` 收到请求并推送；`01:14:57.422Z` 手机 `answers=1`；PlanBox `01:14:57.427Z` 记录 `倒计时提问回答取消（1-19y1bv1）`；`01:14:57.518Z` 发现项 `1 → 0`；`restartAt=0`，没有重启。
- 「是」路径：`01:15:21.778Z` 扫描发现项 `0 → 1`；`01:15:22.398Z` 重置额度；`01:15:22.400Z` 进入 countdown 并发出 `q-2`；console-hm `01:15:22.399Z` 收到请求（推送命中 2 秒冷却，本次未另推）；`01:16:16.239Z` 手机 `answers=1`；`01:16:18.342Z` 旧 host 退出 `code 0`；新 boot `57831` 加载最终代码与 console-hm 0.9.3，`resumed=1 / failed=0`。
- 结论：最终 0.9.7 的「否」取消不重启与「是」立即重启两条路径均通过实机验证。
