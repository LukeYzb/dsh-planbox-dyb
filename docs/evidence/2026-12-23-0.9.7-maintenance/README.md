# 0.9.7 维护补丁验证记录（2026-12-23）

分支：`0.9.7`（从 `main` 的 `eefff76` 分出）；版本：`package.json` / `CLIENT_VERSION` 均为 0.9.7。

## 范围

- P1：`src/countdown-question.js` 的自定义文本回答解析——全句否定优先、肯定词仅接受明确组合，未知/空回答保持取消/不动作；新增回归用例。
- P2：`cancelRestartBatch` 取消后使扫描缓存失效（保留逐会话缓存），避免 `/pending` 继续返回已取消旧项。
- P2：`RestartBanner` 截止时间已过后不再排 500ms 定时器；加载加请求序号，忽略慢的旧响应；静默判断卡（输入区与浮层）到点后显示等待当前回合结束文案；对应的纯逻辑测试与双语文案断言。
- 测试隔离：清理外部 `DSH_PLANBOX_QUESTION_SCOPE`；agent scope 用例使用 `try/finally` 恢复环境。
- 恢复状态机：异常中断恢复改用内存 attempt（与目标回合绑定），识别旧/无关 turn/end 不结算；失败、中断、TTL 或宿主退出后释放并重新显示；正常完成后旧缓存中断项不再被 2 分钟保底复活；异常恢复不再写 dismissed 或按 userSeq 记 consumed。新增 5 个 host 回归用例，并更新原有 4 个相关断言。
- 跨会话重启额度：预算记录增加 `restartBudgetAt`；真人消息按事件时间晚于预算时间释放，不再跨会话比较 `userSeq`；`session/event` 丢失时扫描所有会话尾部（最多 200 条消息）核对；旧预算在加载时补齐时间基线。
- 界面截图：0.9.7 时期 6 张 3200×1800 面板截图（中英各 3 张）重渲，`screenshots.json` 升至 version 3、`uiCommit=daca70d`；详见 `docs/ARTWORK-ISSUES.md` 与 `dsh-planbox-dyb/mockup/market-v2/README.md`。

## 验证结果

- 语法检查：`node --check index.js`、`node --check client.js`、`node --check src/countdown-question.js` 通过。
- 构建：`node scripts/build-client.mjs` 通过（4 片段重建 `client.js`）。
- Node 24.21 非宿主测试：
  - `test/countdown-question.test.mjs`：7 通过；
  - `test/auto-lifecycle.test.mjs`：50 通过；
  - `test/client.test.mjs`：58 通过；
  - `test/auto-lifecycle-client.test.mjs`：2 通过；
  - 合计 **117 通过、0 失败**。
- 环境隔离复核：在外部设置 `DSH_PLANBOX_QUESTION_SCOPE=agent` 时运行 `test/auto-lifecycle.test.mjs`，仍为 50 通过。
- Node 20.5：上述 4 个测试文件均退出码 0（7 / 50 / 58 / 2 通过）。
- 完整 `npm run ci`（2026-12-23，带子进程权限，分支 HEAD 05ba17c）：通过；测试 **402 项 = 400 通过 + 2 项 Windows 跳过 + 0 失败**（宿主 285 = 283 通过 + 2 跳过、客户端 58、生命周期 50、生命周期客户端 2、提问桥 7）；包含客户端重建、EOL 检查与 `client.js` 产物一致性检查。
- `node scripts/verify-pack-eol.mjs`：30 个打包文本文件均为 LF。
- 当前（含截图与跨会话预算修复）`npm pack --ignore-scripts --dry-run`：37 文件 / **1,136,342 B packed / 1,715,028 B unpacked**。
- 干净 `DSH_HOME`（恢复状态机修复前的 e216f10 构建）：在隔离临时 home（`.clean-097`，验证后清理）中安装本分支 tarball `dsh-planbox-dyb-0.9.7.tgz` 成功；`plugin --profile web list` 显示 `dsh-planbox-dyb@0.9.7`，`--dump-config` 包含 `planbox-dyb`。连续 3 次 `dsh web --port 0 --no-open` 均输出 `ready (apply generation 1)`：
  - boot 1：bootId `29080:1797989789368`，URL 端口 49291；
  - boot 2：bootId `29380:1797989803607`，URL 端口 49304；
  - boot 3：bootId `26324:1797989807166`，URL 端口 49309。
  结果页带 token 的地址需鉴权，直接访问 `/api/planbox/state` 返回 401 属预期；启动后已清理临时进程与目录。
- 用户实机确认：2026-12-23 已在 Mac 设备完成 0.9.7 验证；跨会话重启额度修复的实机过程见文末。

## 发布前仍需完成

- 最终构建的干净 `DSH_HOME` 三启动复验与最终打包复核（现有干净 profile 记录来自 e216f10 构建）。
- 经用户最终确认后：合并 `main`、npm publish、annotated tag `v0.9.7`、GitHub Release、market 索引 0.9.7 条目与真实时间戳回填、`CHANGELOG.md`/`docs/release-notes/0.9.7.md`/`CITATION.cff` 等状态从“准备中”改为发布状态。
- 发布后更新 `RELEASE.md` 当前状态与发布记录。
- 提交 awesome-dsh-plugin 描述 PR（当前做准备材料，尚未提交）；截图/列表更新后需复查 dshmarket 平台重建结果。

## 未纳入本补丁的 P2（后续评估）

- 流式请求体上限、脱敏规则补全、其他 POST 的大小/字段上限。
- tick 的 scanEpoch 复查、在飞扫描共享、`userSeq=0` 兜底、单飞硬超时、未登记定时器 dispose 等宿主架构项。
- 完整 UI 行为测试基础设施。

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
