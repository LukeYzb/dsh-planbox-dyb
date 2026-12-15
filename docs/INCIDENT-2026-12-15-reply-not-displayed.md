# 事故复盘：回答不显示 / 回答消失（2026-12-15 13:41–14:18）

> 一句话结论：**当天这类现象有两个独立原因**。
> 一类是**开发环境的热重载**——Desktop profile 的 `hmr.root` 把整个插件工作区列为监听根，
> 在活动会话里改插件文件会当场重建插件（`apply generation 2/3/4`），把会话实时推送打断，
> 表现为回答不显示、回答先出现后消失、界面停在「正在思考下一步」，偶尔弹
> `client-modules: dsh-planbox-dyb import failed` 崩溃框；
> 另一类是**插件自己在回合结束瞬间读会话**——`turn/end` 同一刻 `invalidateScan()` + 全量重扫，
> 压在宿主把最后一条消息推给界面的时刻。前者与发布物无关（正常安装不会触发），
> 后者 0.9.1 也有，0.9.2 用「延后 600ms + 不清缓存」缓解。

## 1. 时间线（本地 UTC+8，证据在 `%APPDATA%\dsh-desktop\logs\harness.log`）

| 时间 | 事件 | 证据 |
|---|---|---|
| 13:41:20.462 | 你发消息（`running=true`，`收到真人发言`） | `[planbox-dyb] session status running=true` |
| 13:41:53.907 | 回合结束（`running=false`） | 同上 |
| 13:41:53–13:42:49 | 回答完成但界面不显示；`plugin.log` 无任何插件报错，界面仍可操作 | 无 `界面脚本错误`、无热重载日志 |
| 13:42:49.163 | 你重启 DSH（`Harness process exited (code 0)`） | harness.log |
| 13:43:02 | 新进程 pid 31716；重启后回答出现 | `ready (apply generation 1)` |
| 13:51:47.413 | **我在你那一轮里写 `index.js`** → 同进程热重载 | `ready (apply generation 2)`（pid 33532） |
| 13:53:35.459 | 页面重建客户端模块图失败，弹出崩溃框 | `[desktop-plugin] graph (client): client-modules: dsh-planbox-dyb import failed`；`crash-2026-12-15T05-53-35-467Z-web-boot.log` |
| 13:53:49 → 13:54:00 | 退出、重启（pid 40032） | harness.log |
| 14:01:39 / 14:03:26 | 又是写 `index.js` → `apply generation 3` / `4` | harness.log |
| 14:05:53 | 重启（pid 34932），加载「回合结束延迟扫描」 | `ready (apply generation 1)` |
| 14:06:35 → 14:06:45 | 一轮正常回合：无热重载、`tick {"action":"empty"}`，**回答正常显示** | 延迟扫描生效 |
| 14:07:42.536 | 你发「好，重启验证」（命中触发词） | `session status running=true` |
| 14:07:42.718 | 扫描发现触发项（**0.18 秒**） | `扫描：发现项 0 → 1` |
| 14:08:10 / 14:08:14 | **我删代码** → `apply generation 2` / `3`（同进程） | harness.log |
| 14:08 之后 | 回答先显示后消失，界面停在「正在思考下一步」；该轮再无 `running=false` | harness.log（该轮一直 running） |
| 14:12:35 / 14:17:10 | 两次重启；第二次起 `hmr.root: []` 生效 | `ready (apply generation 1)`（pid 21484 / 26432） |
| 14:17:52 | touch `index.js`（只改 mtime，内容不动）→ 4 秒内无 `apply generation 2` | **热重载已关闭** |

## 2. 原因一：热重载打断进行中的回合（开发环境）

- 根因配置在 Desktop profile 的补丁层（**不在本仓库**）：
  `%APPDATA%\dsh-desktop\harness\profiles\desktop\cordis.patch.yml`
  ```yaml
  - id: hmr
    name: '@deepseek-ai/dsh-hmr'
    config:
      root:
        - 'F:/AI-deepseek/插件开发 - 判断继续'
        - 'F:/AI-deepseek/插件开发 - 搜索和布局调整'
  ```
- 线上确认跑的是**真实** `@deepseek-ai/dsh-hmr`（`cordis_inspect` 查到的 `hmr` 服务有 `watchConfig` /
  `getLinked` / `reconcileProfile`；desktop fallback 没有这些）。它用 chokidar 监听 `root` 下所有 ESM 文件：
  保存 `index.js` / `src/*.js` → `partialReload` → 插件在**正在进行的回合**里被重建（同进程
  `generation+1`、新 `instanceId`）。
- 订阅 `session/event` 的插件重建后，正在流式输出的会话推送断了：回答不显示、或先显示后消失、
  界面停在工具进度行；客户端重建模块图时还会偶发 `client-modules: … import failed` 崩溃框
  （13:53:35 那次）。
- 这与发布物无关：npm 安装的插件文件不会变，也不会有人边聊边改；**正常安装的 0.9.1 不会发生这一类**。

**处置（已做，仓库外）**：把该行 `root` 改成 `[]`（文件里留了恢复注释）。保留 `hmr` 行而不是
`disabled: true`：禁用整个服务会让 `plugin-manager` 的安装/启停变成 `restart-required`（见
`@deepseek-ai/dsh-plugin-manager/src/index.ts` 里 `hmr === undefined` 的分支），而 `root: []`
只关模块监听，配置层刷新与插件安装的即时生效都保留。

**规程**：

- 改插件代码不再热重载，**改完 → 重启 DSH 才生效**；
- 不要在活动会话里改插件文件（现在即使改了也不会重载，但别再依赖「保存即生效」）；
- 一次改完、一次构建、一次提交，然后请人重启验证；需要多轮时先只回文字确认。

## 3. 原因二：回合结束瞬间读会话（插件行为，0.9.1 也有）

- v0.9.0 / v0.9.1 的 `turn/end` 分支：
  ```js
  store.invalidateScan();                                   // 清扫描缓存（含逐会话）
  void scanCandidates(ctx, store, { refresh: true });       // 立即全量重扫
  ```
  0.9.1 还没有逐会话缓存复用，等于把会话挨个 `events()` 重读；`running=false` 又排 +2 / +12 / +22 秒三连扫。
- 这些动作与「宿主把最后一条消息推给界面」在同一时刻；面板轮询还可能在缓存被清后立刻再起一次扫描。
  13:41 那次没有热重载，`plugin.log` 也没有报错，时间上吻合这一类（推断，无机制级证据）。
- **修复（0.9.2）**：回合结束后的第一次扫描延后 600ms（`scanAfterTurnEnd`）；不再在
  `assistant/message`、`turn/end` 时清缓存（清了会让 0.5 秒徽标轮询立刻起扫，等于又拉回结束时刻）；
  巡检的 quickTick（1.2 秒）与三连扫（2 / 12 / 22 秒）保留。

## 4. 角标「1 秒内」的实现与实测

- `api-session/status running=true` → `scanOnStatusRunning`：新轮次开始立刻后台扫一次，并对该会话
  `forceSessions` 强制重读（`updatedAt` 没追平也不能复用旧结果）；
- 客户端 0.5 秒轻量轮询 `/pending`（只比 id 集合、变了才更新状态；单飞在飞，空缓存时等正在跑的扫描）；
- 实测：`14:07:42.536 running=true` → `14:07:42.718 扫描：发现项 0 → 1`，**0.18 秒**，之后 ≤0.5 秒内角标更新。

## 5. 验收与排查口径

- **角标**：harness.log 的 `session status running=true`（或 `running=false`）→ `扫描：发现项 N → M`
  → 人看到角标的时刻；三段对得上就按秒算。
- **回答不显示**：先看是否有 `ready (apply generation N)` / `检测到热重载`——有 = 热重载打断；
  没有 = 插件行为或宿主自身；再看 `plugin.log` 的 `界面脚本错误（…）：…`（客户端 error/unhandledrejection，0.9.2 起）。
- **热重载是否关闭**：`(Get-Item index.js).LastWriteTime = Get-Date`（只改 mtime），4 秒内日志无
  `apply generation` 即关闭（2026-12-15 14:17:52 实测通过）。
- 想恢复热重载：把 `cordis.patch.yml` 里的两行 root 改回去，重启 DSH。

## 6. 残留风险

- 「无热重载时回复不显示」目前只是相关性推断；0.9.1 同样存在第二类；
- 0.9.1 没有客户端错误上报，分不清是插件还是 DSH 客户端；
- 若 0.9.2 上线后再出现（无 `apply generation`、无 `界面脚本错误`），说明还有别的原因，
  下一步应抓该轮 `running=false` 之后的 harness 日志与客户端控制台，而不是继续调插件扫描。

## 7. 相关提交

| 提交 | 内容 |
|---|---|
| `80f5337` | 扫描降载：`updatedAt` 未变的会话复用结果、单飞、`reuseSessions` |
| `5ca3030` | 单飞按代际复用、3 秒内更新的会话不复用、`invalidateScan` 不清 `scanRefresh`、发现项日志 |
| `f2f8e83` | `running=false` 立即扫 + 0.5 秒徽标轻量轮询 + 徽标单飞守卫 |
| `882067b` | `running=true` 立即扫 + `forceSessions` |
| `7764475` | 关键词/排除词默认值转义、旧配置自愈、迁移到当前默认 |
| `ae17aa5` | 客户端脚本错误上报（保留）；「重新载入界面」按钮（后删） |
| `8a6455c` | 热重载后自动刷新页面（后删） |
| `18aa88d` | 回合结束首扫延后 600ms、不再清缓存 |
| `03cf1a2` | 删掉临时按钮与自刷新（延迟扫描验证通过后） |
