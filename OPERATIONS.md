# 运行与运维

## 组成

| 部分 | 文件 | 作用 |
|---|---|---|
| 宿主半 | `index.js` | 注册工具、HTTP 路由、系统提示；读写队列；扫描/恢复/忽略 |
| 客户端半 | `client.js` | 侧栏入口、红点、面板、行内按钮、输入框建议 |
| Bundle | `cordis.patch.yml` | 把 `planbox-dyb` 挂进 profile |
| 数据 | `~/.dsh/planbox/` | 计划队列、忽略记录、关键词、撤回栈与扫描缓存 |

宿主半和客户端半都由 DSH 进程加载；没有常驻后台服务。

## 数据

`pending.json`：

```json
{
  "version": 1,
  "items": [
    {
      "id": "queue:...",
      "sessionId": "session-...",
      "title": "会话名",
      "prompt": "续跑说明",
      "note": "",
      "origin": "manual|model",
      "snapshot": {
        "nextSteps": [],
        "filesTouched": [],
        "verifyCommand": "",
        "lastFailedCommand": ""
      },
      "createdAt": 0
    }
  ]
}
```

`dismissed.json`：`{ "<sessionId>": <timestamp> }`。会话 `updatedAt` 超过该时间后忽略自动失效。

`config.json`：`{ "version": 5, "autoResume": false, "idleMinutes": 0, "injectPolicy": true, "chatNotice": true, "restartNoticeSeconds": 180, "keywords": [...], "excludeKeywords": [...] }`，由面板齿轮与 `/api/planbox/config` 字段级合并写入；`keywords`/`excludeKeywords` 每行一个正则；**清空即一个都不要**（面板「恢复默认」可回到默认正则）；旧的 `autoRestartLimit` 只作为开启信号迁移。

`undo.json`：最近 100 步忽略记录，每步保存被删除的登记项和忽略前状态；「全部忽略」不再二次确认，和单条忽略一样可撤回。

`scan-cache.json`：按会话保存 `updatedAt`、检测结果与写入时间；同一会话 `updatedAt` 未变时 10 分钟内复用，最多 200 个会话；配置/撤回会使缓存失效。删除它是安全的，下一次扫描会重建。

写入是临时文件 + rename 的原子写；文件损坏先备份为 `.corrupt-*`，再按空结果继续。

## 配置

| 环境变量 | 默认 | 说明 |
|---|---|---|
| `DSH_PLANBOX_DIR` | `~/.dsh/planbox` | 数据目录；测试或多实例时覆盖 |
| `DSH_PLANBOX_ABNORMAL_DAYS` | `7` | 异常中断回溯天数；`0` 不限；非法值退回 7 |
| `DSH_PLANBOX_PENDING_TTL_MINUTES` | `120` | 续跑挂起项超时分钟数；超时后放回扫描，避免 turn/end 丢失时永久隐藏 |
| `DSH_PLANBOX_STALE_RUNNING_MINUTES` | `30` | 会话 `running=true` 但超过该分钟没有任何新事件时，按疑似卡住列为「中断」；`0` 关闭 |
| `DSH_PLANBOX_FALLBACK_SCAN_MINUTES` | `5` | 完全收不到 `session/event` 与 `api-session/status` 时，兜底全量重扫的间隔分钟数；`0` 关闭 |
| `DSH_PLANBOX_FALLBACK_SCAN_MAX` | `3` | 一次事件静默期内最多兜底重扫次数（重新收到事件即清零）；`0` 关闭 |
| `DSH_PLANBOX_QUESTION_SCOPE` | `root` | 倒计时宿主机提问的作用域；默认不带 agent（root），`agent` 可切回带在线 agent 的对照路径（无 provider 时回退 root 一次） |

## 最后一轮扫描（用户与助手同一套规则）

- 同一套可配置关键词（`config.keywords` / `excludeKeywords`）同时匹配：
  - **最后一条真实用户消息**；
  - **本回合**（最后一条真实用户消息之后）的**助手消息**；
- 默认纳入：`重启后?[^。；\n]{0,6}(继续|验证|复验|检查|测试|核对)`；状态行「重启：需要」「重启：需要验证」；「必须/记得…后重启」；英文 `restart needed` / `needs a restart` / `resume|continue after restart`；
- 默认排除：不需要/不用/不必/无需/先别/暂不…；「重启不是必须的」；`no need / not necessary … restart`、`without restart`；
- 旧默认正则会自动迁移，自定义正则不会被覆盖；
- 否定词/排除词对两侧同样生效；插件自己发的消息有零宽标记，不参与；
- 每轮用户发言最多自动重启一次，避免自我循环。

## 自动继续与重启

`config.json` 的 `autoResume`（开关）控制自动继续；`idleMinutes` 字段已弃用（保留仅为兼容旧配置，不再参与判定）：

- `autoResume`（默认 `false`）：开启后启动时自动续跑一次，并在真人回合结束、且没有会话仍在运行时请求重启；**只对扫描发现的「发现」项生效**（`source=scan`），手动登记、模型登记与异常「中断」项都不触发自动重启/自动续跑；每轮用户发言最多自动重启一次；
- `idleMinutes`（弃用，保留兼容）：历史字段，0.9.1 起不再用于判空闲。

重启路径：

- 手动重启（macOS/Linux）：先起 `planbox-relaunch.mjs` 等旧进程，再 `kill -USR2 <pid>`；插件会先给待续会话发「重启中 / restarting」，再退出。Windows 无 POSIX 信号，手动重启不会发该提示。


1. **守护模式（推荐）**：`scripts/planbox-supervise.sh web` 设置 `DSH_PLANBOX_SUPERVISOR=1`，插件退出码 75 → 脚本拉起；
2. **内置重启器**：普通 `dsh web` 启动时，插件拉起 `scripts/planbox-relaunch.mjs`，等旧进程退出后按原 argv/cwd/env 重启，日志写入 `~/.dsh/planbox/relaunch.log`。

防循环与失败记录：`auto-run.json` 记录 `bootId`、`fingerprint`、`attempts`、`lastFailure`、`lastResumedAt`、`desktopBridge`、`ackFingerprint`；同一进程只续跑一次，同一批任务最多自动重启 2 次，成功后进入 60 秒冷却期（仅对扫描类任务生效）。

冲突避免：

- 启动时读 `profileContext.startedBundles`，bundle 名匹配 `auto-resume|auto-continue|resume|continue` 且不是本插件时，自动继续进入 `conflict` 状态（不续跑、不重启），面板显示冲突横幅；
- 自动续跑前逐个会话检查事件 seq：锚点之后已有新消息（别的插件或用户已经继续过）就跳过。

## 扫描与性能

- 扫描最近 `80` 个会话，按 `updatedAt` 倒序；
- 6 路并发读会话尾部（`SCAN_CONCURRENCY`）；
- 结果缓存 10 秒（`SCAN_TTL_MS`）；打开面板用缓存，刷新按钮强制重扫；
- 回合结束后 700ms 为静默窗口（`scanQuietUntil`）：期间页面读到过期缓存不补后台扫描；延迟扫描（600ms 后）强制重读刚结束的会话；单飞只按要求共享（全量刷新/`forceSessions` 不被在飞增量扫描吞掉）；
- 按会话持久化扫描缓存：`updatedAt` 未变时 10 分钟内直接复用，最多 200 个会话；
- 配置保存、撤回和忽略会使相关缓存失效；队列增删不清空扫描缓存；
- 忽略/恢复按 id 定向读取，不做全量扫描；
- 忽略请求客户端先本地生效，服务端批量写一次 `dismissed.json`，并追加一条撤回记录。

如果面板打开很慢，先确认是不是点「刷新」触发了全量扫描；正常打开应命中缓存。

## 日志与排查

- 浏览器控制台：`[planbox-dyb] client v0.9.8`（应与当前 `package.json`/`CLIENT_VERSION` 版本一致）；
- 宿主日志：DSH 启动终端或启动器保存的 host 日志；
- 工具：模型只能调用只读的 `planbox_list`；`planbox_resume` / `planbox_defer` 都不注册给模型，恢复与登记只走浏览器侧栏。

常见问题：

| 现象 | 排查 |
|---|---|
| 没有侧栏入口 | profile 是否包含 bundle；是否重启；是否 Web profile |
| 工具不存在 | 宿主半没加载；`--dump-config` 检查 |
| 面板空 | 队列为空且扫描无候选；看 `pending.json` 和会话尾部 |
| 恢复后 Agent 没动 | 会话可能不存在、被删除或 provider 不可用；看投递错误 |
| 忽略后 30 秒又出现 | 会话在忽略期间又更新了；重新忽略 |
| Windows 写工作区失败 | DSH 工作区 ACL 问题，按 ACL 诊断处理 |

## 安全与隐私

- 插件**只读本地会话日志**（`sessionController`），不发起外部网络请求；
- 队列、忽略记录、关键词、撤回栈和扫描缓存以明文保存在 `~/.dsh/planbox/`；插件新建时按目录 `0700`、文件 `0600` 写入，并在启动/迁移时 best-effort chmod 已有目录和文件（Windows 由 ACL 管理）；同机多账号或共享目录场景仍需自行复查权限；
- `plugin.log` / `relaunch.log` 可能包含界面错误与会话诊断摘要，分享到问题单或群聊前请先脱敏；
- 续跑消息会发给对应会话，可能触发模型调用和费用；恢复前请审核；
- 系统提示 section `planbox-dyb:policy` 会注入所有会话，提醒模型在必须重启时登记；
- HTTP 路由走 DSH 自身的鉴权，不要额外暴露到公网；
- 不读取凭据、不修改 DSH 配置、不执行外部 shell 命令；自动继续只通过 Node 子进程重启自身脚本。

## 兼容性

- 0.9.6 发布门禁与 0.9.7 准备阶段的测试数、平台记录见 `RELEASE.md` 对应小节；历史版本的测试数量不再在此重复。
- DSH 仍是 developer preview，`sessionController`、slots、`uiWorkspace` 都可能变化；升级 DSH 后先跑两套测试；
- 仅 Web profile；headless 没有侧栏/面板；
- 宿主 Windows 桌面端已实测；macOS 0.9.6 宿主已验证通过（用户确认，2026-12-18）；Linux 未验证；客户端为 DSH Web，iOS/iPadOS 未实机验证；
- 与自动续跑插件可以共存；自动续跑过的会话不再列为异常中断，恢复前也会复核并跳过已继续的会话。

## 备份与迁移

- 备份：复制 `~/.dsh/planbox/` 即可；
- 迁移到新设备：**不要**直接复制旧队列或会话；session id 与工作区路径不通用，拷过去会得到点不开的条目。新设备从空队列开始；
- 卸载后数据默认保留；确认不用再删除。

## 硬性禁止（2026-12-08 事故结论）

- **禁止在活动会话里卸载/替换承载该会话的插件**（例如对本插件执行 `remove_bundle`）。
  这会把宿主上下文当场拆掉，之后每一轮都报 `cannot create effect on inactive context`，会话永久僵死。
  热重载类验证必须在隔离宿主里做：独立 `DSH_HOME` + 独立端口。
- 动插件前先快照 `package.json`、`cordis.patch.yml`、`.generations/desired.json`：
  Desktop 对「清单未引用的 generation」是**立即物理删除**（不进回收站），约每 5 秒清扫一次。
- 事故全文与恢复 SOP：`docs/INCIDENT-2026-12-08-profile-wipe.md`。

## 兼容性与国际化

| 维度 | 状态 |
|---|---|
| macOS + Web/CLI | macOS 宿主 0.9.6 已验证通过（用户确认，2026-12-18）；Web 客户端可用 |
| Windows + Desktop | 0.9.7 实机已验证；0.9.8 为 Node 20 测试修复补丁，Node 20/24 CI 均通过 |
| macOS Desktop | 0.9.6 已验证通过；自动重启桥链路已在 DSH Desktop 0.2.3-alpha.3 验证 |
| Linux / iOS | 不在承诺内 |
| 中文 / 英文 | 客户端词表齐全；工具、API、续跑提示、列表标签双语 |
| 其他语言 | DSH locale 回退链末端为 `en`，回退英文而非中文 |

- 手动重启提示走 `SIGUSR2`（macOS/Linux）；Windows 无 POSIX 信号，手动重启不发提示；
- 旧宿主（`session/event` 注册失败）保留 60 秒兜底巡检，但每轮额度无法重置，只适合临时使用。

## 已知边界

- 不跟踪任务状态，恢复/继续后记录即出队（登记项删除，扫描/异常项转忽略）；
- 不处理子代理、后台任务、goal；
- 用户消息与助手消息共用同一套关键词：命中纳入→「发现」，命中排除→不登记；
- 自动重启由「自动继续」开关控制，每轮用户发言最多一次；用户再发消息会刷新额度；
- 只回溯最近 7 天的异常中断（可调）；
- 面板不再周期轮询：刷新由宿主推送流、打开/切回、操作与忙碌后补拉触发；顶部横幅由推送/焦点唤醒（失败 1s→30s 退避），不参与重启判断；状态/列表也能手动刷新；
- 自动重启只换 Harness 子进程，壳（Electron 主进程）不退出；重启后 Windows 通知区域可能短暂留下旧托盘图标，鼠标划过即消失——这是系统托盘缓存，进程树里没有残留（2026-12-10 实测：壳 PID 不变、旧 Harness/子进程都已退出、窗口仍只有一个）；
- `0.9.8` 是 npm latest（2026-12-24T05:34:30Z，`gitHead=9921d6e`）；`v0.9.8` 标签与 `market/index.json` 已回填；`0.9.7`（含「否 / 是」双路径与 Windows 实机记录，证据见 `docs/evidence/2026-12-23-0.9.7-maintenance/README.md`）与更早 `0.9.6`、`0.9.5`、`0.9.4` 已发布；0.9.8 的 Node 20 CI 修复分析见 `docs/evidence/2026-12-24-0.9.7-ci-node20-failure/README.md`；GitHub Release `v0.9.8` 已发布（2026-12-24T06:02:05Z）；历史缺口与外部目录状态见 `RELEASE.md`。

## Windows 数据目录 ACL（实测记录）

```
icacls %USERPROFILE%\.dsh\planbox
  SYSTEM:(I)(OI)(CI)(F)
  BUILTIN\Administrators:(I)(OI)(CI)(F)
  <当前用户>:(I)(OI)(CI)(F)
```

- 目录与文件都只继承「SYSTEM / Administrators / 本人」三条 ACE；
- `chmod 0700/0600` 在 Windows 上是空操作，真实保护来自父目录 `%USERPROFILE%` 的 ACL 继承；
- 若把 `DSH_PLANBOX_DIR` 指到 `C:\Users\Public` 等共享位置，ACL 会随之放宽，请自行加 `icacls /inheritance:r /grant:r`。

## 桌面端重启的窗口限制

- 页面不可见或系统睡眠时，Chromium 会节流定时器，顶部横幅的桥拾取可能延迟到窗口恢复可见；
- 重启不会丢：桥在 90 秒内未被拾取时，看门狗会清桥、退还本轮额度并写一条错误提示；
- 因此桌面端「到点自动重启」在窗口最小化/锁屏时可能延后，恢复可见后补执行。



## 最小化窗口处理

- 到点写桥前，宿主先执行 `scripts/wake-window.ps1`（Windows）或 `osascript`（macOS）恢复并前置窗口；
- 窗口恢复后页面由推送/焦点/可见性事件接住桥并重启；
- 唤醒失败（无窗口/权限/超时）时仍由 90 秒看门狗清桥并提示。

## 最小化窗口限制（实测）

- 窗口最小化时渲染进程被冻结，页面既收不到 SSE 也执行不了定时器；
- 已回退 SSE 与静音音频保活，改为宿主推送流 + 事件驱动（不再有 5 秒轮询）；
- 到点后 90 秒内桥未被接住时，看门狗清桥、退还额度并提示手动重启；
- 需要准点自动重启时请保持窗口可见。

## 最小 CI

- `cd dsh-planbox-dyb && npm run ci`：跑全量测试并校验 `client.js` 与 `src/client/` 片段一致；
- 本地提交前建议先跑一次；CodeArts 流水线可直接调用该命令；
- 若 `client.js` 与片段不一致，先 `npm run build:client` 并提交生成物。

## 插件热重载限制（实测）

- 只重装插件（install_bundle）不会替换正在运行模块的事件监听：旧监听仍可能生效；
- 现象：代码已删的日志文案仍出现，或旧行为继续执行；
- 更严重（2026-12-09 实测）：`set_plugin enabled=true` 热重载后 `session/event` 订阅会**整段失效**——连 `assistant/message`、`user/message` 都收不到，直到下一次完整启动才恢复；日志表现为「已挂 session/event 事件总线」之后长期零事件；
- 结论：JS 改动必须**真实重启** DSH 才生效；只重装只能更新工具/路由声明，不能保证行为；
- **2026-12-15 补记**：Desktop 开发 profile 的补丁层（`%APPDATA%\dsh-desktop\harness\profiles\desktop\cordis.patch.yml`）
  曾把两个插件工作区写进 `hmr.root`，保存任何 ESM 文件都会在活动回合里重建插件（`apply generation 2/3/4`），
  打断会话推送——回答不显示 / 先显示后消失 / 卡在「正在思考下一步」，偶尔 `client-modules: … import failed` 崩溃框。
  现已把 `root` 改为 `[]`（保留 `hmr` 服务，配置层刷新与插件安装仍即时生效）；改插件代码改为重启生效。
  改文件前先看这条：**别在活动会话里改插件文件**。全文见 `docs/INCIDENT-2026-12-15-reply-not-displayed.md`。
- 巡检只在回合结束时触发：`turn/end` 立即补一次，`api-session/status` 的 `running=false` 再做 +2s / +12s / +22s 三连扫（quiet，空转不写日志）；不再保留常驻定时器，额度由「真人消息 seq 前进」刷新；
- 回合结束后的**第一次扫描延后 600ms**，且不在 `turn/end`、`assistant/message` 时清扫描缓存（避免立刻起扫打断界面推送）；扫描单飞：覆盖要求的在飞扫描共享，未覆盖的按串行排队（SA-1）；缓存条目带 `running` 标记，运行中/运行中缓存不复用；
- 验收口径：看 `tick countdown`、`检测到新一轮真人发言`、`Harness process exited (code 0)`、`resumed`，不要以事件日志为准。

## 到点竞态与扫描口径

- 真实用户消息恰好在写桥后到达：会清桥并中止本次重启（用户优先），下一轮再触发；
- 助手消息**全文**匹配（`ASSISTANT_MATCH_TAIL = Infinity`，0.9.0 起不再只截结尾 400 字）；
- 触发句与否定词按「最后一次表态」逐行判定：先写否定、末尾再写触发句仍然认领；
- events() 落盘滞后时，用 session/event 收到的 assistant/message 文本兜底（store.scanHint）；事件不可用时由回合结束三连扫兜底；
- 重启额度占用时记录 `restartBudgetUserSeq`，后续扫描看到更靠后的真人 seq 即自动刷新（同一轮重复触发仍被挡住）；
- 预唤醒已移除（避免抢焦点）；到点仍会先唤醒再写桥。
