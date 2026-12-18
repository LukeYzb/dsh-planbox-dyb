# dsh-planbox-dyb 设计说明

## 1. 目标与命名

DSH 重启后，上一轮的收尾工作可能中断。插件用「计划任务」承载这些工作：

- **主路径**：模型在结束本轮前调用 `planbox_defer` 主动登记，附续跑说明和结构化快照；
- **兜底**：每轮回答下方「加入计划任务」按钮；扫描最后一条真实用户消息里的“等重启后继续”；
- **异常兜底**：最后一个回合 `error` / `interrupted` / `aborted + disposed`（宿主销毁/重启/插件重放）/ 未正常收尾的会话，或 `running=true` 但超过 30 分钟没有任何新事件（疑似卡住），单独列为「中断」。

“计划任务”是用户可见概念；工具名、路由、数据目录保持 `planbox` / `planbox_defer` 不变，避免破坏已登记的队列。

### 1.1 非目标

- 不在 DSH 启动时自动投递消息；是否继续由用户点。
- 不维护任务状态机，不判断“继续中 / 已完成 / 失败”。
- 不处理子代理、后台任务、goal 的自动恢复。
- 不做 Codex / Claude Code 等跨工具会话导入。
- 不做任务执行监控；恢复后记录即出队（登记项删除，扫描/异常项转忽略）。

### 1.2 与自动续跑插件的关系

自动派（`dsh-restart-resume`、`dsh-recovery-resume`、`dsh-client-auto-continue`）在启动后自动扫描并续跑，适合零点击；本插件是人工审核收件箱，优势是可控、可先看建议、不会因循环自动花钱，代价是需要用户打开面板。两者可以共存：自动续跑过的会话不会再出现在「中断」；恢复前会复核运行状态和会话尾部，已继续的会跳过，不会重复投递。

## 2. 数据模型

数据目录：`~/.dsh/planbox/`

- `pending.json`：`{ version: 1, items: [...] }`，登记队列；
- `dismissed.json`：`{ [sessionId]: timestamp }`，忽略扫描结果，直到该会话再次更新；
- `config.json`：`keywords[]` / `excludeKeywords[]`，面板设置读写；
- `undo.json`：最多 100 步忽略撤回记录，保存被删除的队列项和忽略前状态；
- `scan-cache.json`：按会话保存 `updatedAt` / 检测结果 / 写入时间，10 分钟复用窗口、200 会话上限；配置或撤回会使缓存失效。

登记项关键字段：

| 字段 | 说明 |
|---|---|
| `id` | `queue:<random>`；扫描/异常项为 `scan:<sessionId>` / `abnormal:<sessionId>` |
| `sessionId` / `title` / `prompt` | 会话、展示标题（统一取会话名）、续跑说明 |
| `origin` | `manual`（按钮/路由）或 `model`（`planbox_defer`） |
| `anchor` | 最近一次对话锚点：`turn` / `seq` / `at` / `messageId`，用于面板显示「第 N 轮」和详情定位 |
| `snapshot` | `nextSteps[]` / `filesTouched[]` / `verifyCommand` / `lastFailedCommand` |

写入用临时文件 + rename 的原子写；读取失败按空队列处理。

## 3. 来源与检测

1. **登记队列**：手动按钮、`/api/planbox/defer`、`planbox_defer` 工具；手动按“会话 + 回合”保留（不同回合分别记录，同回合更新最新），发现按会话保留最新；手动与发现分开保留，最终在汇总层按回合合并。
2. **扫描候选**：按 `updatedAt` 倒序冷读最近 80 个会话尾部（每会话最多 80 条事件）；同一套关键词同时匹配最后一条真实用户消息与最后一轮助手消息（助手消息从本次进程启动之后才参与，`assistantSince`；引号/代码示例会被去掉，中文引号「」不去）；跳过注入的 `time-context`/`runtime-context`、`[自动继续]` 提示、subagent。
3. **异常中断**：最后一个 `turn/end` 为 `error` 或 `interrupted`，或 `aborted` 且子原因 `disposed`（DSH 官方 `dsh-session-auto-resume` 的 interrupted 判定口径），或只有 `turn/start` 未正常收尾且会话不在运行；`summary.running === true` 但最后回合未收尾/异常、且最新事件与消息时间已超过 `DSH_PLANBOX_STALE_RUNNING_MINUTES`（默认 30，`0` 关闭）时也按疑似卡住列为「中断」；异常回溯默认最近 7 天（`DSH_PLANBOX_ABNORMAL_DAYS` 可调，`0` 不限）。手动停止 `aborted + user`、`aborted + hook/legacy` 与正常完成 `completed` 不算。
4. 同一会话内手动按回合各保留一条，发现结果保留一条；发现结果内部按“登记 > 中断 > 扫描”去重；已忽略的扫描/异常项在该会话更新时间前不再出现。

## 4. 宿主接口

### 工具

| 工具 | 作用 |
|---|---|
| `planbox_defer` | 登记计划任务，支持 `title` / `prompt` / `nextSteps` / `filesTouched` / `verifyCommand` / `lastFailedCommand` |
| `planbox_list` | 列出计划任务，分区 手动 / 发现 / 中断 |
| `planbox_resume`（仅内部/UI） | 继续指定任务；不暴露给模型，恢复必须由用户审核后触发 |

### HTTP

| 路径 | 说明 |
|---|---|
| `GET /api/planbox/pending` | 列表；`?refresh=1` 跳过内存/持久缓存并重扫 |
| `GET /api/planbox/config` | 读取关键词配置与默认值 |
| `POST /api/planbox/config` | body `{ keywords[], excludeKeywords[] }`，保存并失效扫描缓存 |
| `POST /api/planbox/undo` | 撤回最近一步忽略 |
| `GET /api/planbox/locate?sessionId=&turn=` | 跳转预检：会话/回合存在性与最新回合 |
| `POST /api/planbox/defer` | body `{ sessionId }`，按钮登记 |
| `POST /api/planbox/resume` | body `{ ids? }`，逐项返回结果 |
| `POST /api/planbox/dismiss` | body `{ ids[] }`，删除登记或忽略扫描项 |

### 系统提示

section `planbox-dyb:policy`（order 700）：要求模型在必须重启才能继续时先登记，而不是只让用户重启。

## 5. 面板交互

- 侧栏底部时钟入口，红点计数；面板浮层，Esc/遮罩关闭；
- 分区：当前详情（置顶）→ 按会话分组；同一会话内手动、发现、中断混排，按回合由旧到新；
- 行内：建议 / 详情 / 忽略；整行可点=跳会话，详情按钮在当前行展开完整信息；打开会话不关面板并把该任务置顶；
- 不渲染任务状态标签，也不保留「已完成」分区；
- 底部：**撤回忽略**（左侧）、**全部忽略**（直接清空，可撤回）与 **中断恢复**；右上角齿轮打开关键词设置；
- **中断恢复**只处理异常中断项，统一发一句「修复中断异常然后继续」（附英文）；投递成功后登记项删除、扫描/异常项写入忽略记录（不再转成计划任务、不跟踪状态）；
- 建议按钮把建议填进输入框但不发送，输入框非空时先确认是否追加。

## 6. 续跑与记录消费

1. 恢复/继续时，宿主向对应会话 `prompt` 投递续跑文本；
2. 投递成功：登记项从队列删除，扫描/异常项写入忽略记录；客户端同步从列表移除；
3. 投递失败：记录保留，并在面板展示错误；
4. 同一会话并发继续会被拒绝（“该会话正在继续中”），不同会话可并行；
5. 不判断任务是否完成、不维护 `pending/resuming/done/failed`，进度由用户自己审核。

## 6.1 自动继续（0.9.0）

`~/.dsh/planbox/auto-run.json` 保存自动继续状态：

```json
{
  "bootId": "进程标识",
  "status": "running|done|empty|error",
  "resumed": 0,
  "failed": 0,
  "fingerprint": "任务指纹",
  "pendingFingerprint": "等待重启的指纹",
  "restartBlocked": false
}
```

- `bootId` = `pid + 进程启动时间`：同一进程只自动续跑一次（热重载不变）；
- **自动链路的范围**：只处理系统扫描发现的「发现」项（`source === 'scan'`）；手动登记、模型登记与异常「中断」项（`source === 'abnormal'`）都不参与自动重启/自动续跑；旧版 `auto-run.json` 里残留的非 scan 条目也会在续跑前被忽略；
- `fingerprint` = 待续条目 `id + updatedAt` 的哈希：同一批任务只重启一次；
- 重启路径：`DSH_PLANBOX_SUPERVISOR=1` 时 `appExit(75)`；否则拉起 `scripts/planbox-relaunch.mjs` 后 `appExit(0)`。

## 7. 边界与已知约束

- DSH 仍是 developer preview，插件依赖 `sessionController`、`uiWorkspace.openSession`、slots 等接口；升级 DSH 后先跑测试；
- 客户端 bundle 在宿主启动时读入内存，**改 `client.js` 也要重启 DSH**，F5 不够；
- 扫描是事件驱动（回合起停、用户消息、面板刷新、启动等触发），单次最多冷读最近 80 个会话、每会话最多 80 条事件；「中断恢复」按 id 定向读取；完全收不到 `session/event` 与 `api-session/status` 时，由低频有限次的兜底重扫补漏（默认每 5 分钟、最多 3 次，可用 `DSH_PLANBOX_FALLBACK_SCAN_MINUTES` / `DSH_PLANBOX_FALLBACK_SCAN_MAX` 调整，`0` 关闭）；
- 数据目录是全局的，不随工作区隔离；同一台设备只应装一份本插件；
- 与自动续跑插件可以共存；自动续跑过的会话不再列为异常中断，恢复前也会复核并跳过已继续的会话。

## 8. 性能设计

- **忽略**：客户端先本地移除/清空，再后台请求；宿主批量读写一次 `dismissed.json`，只从扫描缓存移除对应项，失败时客户端恢复原列表。
- **缓存**：队列增删改不清空扫描缓存；忽略/恢复只做增量移除，避免操作后触发 80 会话全量重扫。按会话持久化缓存 10 分钟、最多 200 个会话，`updatedAt` 不变才复用；配置/撤回失效，刷新按钮跳过缓存。
- **扫描**：6 路并发读会话尾部（`SCAN_CONCURRENCY`），结果按更新时间顺序回填；面板打开用 30 秒内存缓存，刷新按钮才强制重扫。
- **定向操作**：中断恢复按 id 只读目标会话，不做全量扫描。
