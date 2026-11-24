# dsh-auto-resume-dyb — 重启后的计划任务收件箱

> 名字后缀 `-dyb` = 大尾巴（山东话读 yǐ bā）。

重启 DSH 前没做完的活，用「计划任务」接住：模型主动登记 + 兜底扫描 + 异常中断检测，你在侧栏面板里**审核后**决定继续或忽略。**它不会在启动时自动发消息。**

产品文档在仓库根的 [../USAGE.md](../USAGE.md) / [../DESIGN.md](../DESIGN.md) / [../INSTALL.md](../INSTALL.md)。

## 平台支持

| 端 | 支持情况 | 说明 |
|---|---|---|
| **Windows** | ✅ 宿主 + 客户端 | PowerShell 安装脚本 `install-target.ps1`；面板在 Chrome / Edge 验证 |
| **iPadOS / iOS** | ✅ 客户端 | Safari 打开 DSH 网页版即可用；面板已做安全区、`dvh` 高度、触屏加大点击目标 |
| macOS / Linux | ✅ 宿主 + 客户端 | `apply-profile.mjs` 一行安装 |

插件是 **DSH Web 插件**：宿主（`index.js`）跑在 Windows / macOS / Linux 的 DSH 上，界面（`client.js`）跑在浏览器里——所以同一份代码，桌面浏览器和 iPhone / iPad 的 Safari 都能用。headless 环境没有侧栏和面板，插件不适用。

## 发布状态

- npm 元数据已就绪（`license` / `repository` / `keywords` / `engines`），包内只含 `index.js` / `client.js` / `cordis.patch.yml` / `README.md` / `LICENSE`；
- 版本 `0.7.0`（`publish` / `mac` 同源），`npm pack --dry-run` 可验证 tarball；
- 干净 Web profile 用 0.7.0 tarball 完成安装、`--dump-config` 与卸载验证（macOS，DSH 0.2.2-rc.5）；
- 安装既支持源码 `link:`（见 [../INSTALL.md](../INSTALL.md)），发布后也支持 `dsh plugin --profile web add dsh-auto-resume-dyb`。

## 用法

1. 主路径：模型结束本轮前调用 `defer_resume`，写清标题、续跑说明，并尽量填 `nextSteps` / `filesTouched` / `verifyCommand`；
2. 兜底：每轮回答下方「加入计划任务」按钮，一键登记当前会话；
3. 兜底：最后一条**真实用户消息**写着“等重启后继续”的会话，扫描自动列为候选；
4. 异常兜底：最后一个回合 `error` / `interrupted` / 未正常收尾的会话，列为「异常中断」；
5. 重启 DSH 后点侧栏底部时钟（右上角红点是条数）打开面板：先「建议」看模型打算怎么做，再决定「恢复中断」或「忽略」。

## 面板

- 分区：正在查看（置顶）→ 已登记 → 异常中断 → 扫描到；**不显示任务状态**；
- 行内：**建议 / 查看 / 忽略**，整行可点等同「查看」；
- 底部：**全部忽略**（二次确认后清空列表）/ **恢复中断**；
- 「建议」把建议填进输入框但不发送：空输入框直接填，非空则先确认是否从下一行追加；取不到接口时复制到剪贴板；
- 「恢复中断」只处理异常中断项，每项只发一句「继续」，**投递成功后记录即删除**，不跟踪后续进度；
- 「忽略」登记项直接删除，扫描/异常项写入忽略记录直到该会话再次更新。

## 模型侧约定

系统提示 section `auto-resume-dyb:policy`：必须重启才能收尾时先登记，而不是只让用户重启。

| 工具 | 作用 |
|---|---|
| `defer_resume` | 登记计划任务（`title` / `prompt` / `nextSteps[]` / `filesTouched[]` / `verifyCommand` / `lastFailedCommand`） |
| `list_pending_resumes` | 列出计划任务（已登记 / 异常中断 / 扫描到） |
| `resume_pending_tasks` | 恢复指定任务；不传 `ids` 时恢复全部；成功后删除记录 |

## 浏览器接口

| 路径 | 方法 | 说明 |
|---|---|---|
| `/api/auto-resume/pending` | GET | 列表；`?refresh=1` 跳过 30s 扫描缓存 |
| `/api/auto-resume/defer` | POST | body `{ sessionId }`，按钮登记 |
| `/api/auto-resume/resume` | POST | body `{ ids? }`，逐项返回结果 |
| `/api/auto-resume/dismiss` | POST | body `{ ids[] }`，批量删除登记 / 写忽略记录（一次落盘） |

## 检测口径

- 取会话摘要按更新时间倒序，冷读最近 80 个会话尾部（6 路并发）；
- **扫描到**：只看最后一条真实用户消息（跳过 `time-context` / `runtime-context` / `[自动继续]`），命中“等重启后继续”等说法；
- **异常中断**：最后回合 `error` / `interrupted`，或只有 `turn/start` 未收尾且会话不在运行；默认回溯 7 天（`DSH_AUTO_RESUME_ABNORMAL_DAYS` 可调，`0` 不限）；`aborted` 与 `completed` 不算；
- 同会话按「登记 > 异常中断 > 扫描」去重；扫描结果缓存 30 秒。

## 性能

- 忽略/恢复：客户端先本地移除再后台确认，失败恢复；宿主批量一次落盘，只从扫描缓存增量移除；
- 队列增删改**不清空**扫描缓存，避免操作后触发 80 会话全量重扫；
- 打开面板用 30 秒缓存，刷新按钮才强制重扫；单条恢复按 id 定向读目标会话。

## 配置

| 环境变量 | 默认 | 说明 |
|---|---|---|
| `DSH_AUTO_RESUME_DIR` | `~/.dsh/auto-resume` | 队列与忽略记录目录 |
| `DSH_AUTO_RESUME_ABNORMAL_DAYS` | `7` | 异常中断回溯天数；`0` = 不限 |

## 数据文件

- `~/.dsh/auto-resume/pending.json` — 登记队列
- `~/.dsh/auto-resume/dismissed.json` — 扫描/异常项的忽略记录

## 安装

见 [../INSTALL.md](../INSTALL.md)。本机开发：`node apply-profile.mjs "$HOME/.dsh/profiles/web" "$PWD"`。

## 已验证 / 未验证

- `node test/host.test.mjs`：41 项全过（登记、扫描并发、异常窗口、去重、忽略批量、恢复消费记录、快照、路由与工具）；
- `node test/client.test.mjs`：11 项全过（分组、置顶、三按钮、整行点击、建议快照行、恢复中断过滤、插槽注册、侧栏与面板渲染冒烟）；
- 真实链路：0.2.0 时代验证过状态机闭环，0.6.0 移除状态机后**尚未在真机走一遍**（恢复中断 → 记录消失）。

## 已知边界

- 任何 JS 改动都要重启 DSH：client bundle 由宿主启动时读入并做 immutable 版本缓存，F5 不够；
- 单次最多扫最近 80 个会话；更久远的任务需要重新登记；
- 与自动续跑类插件同装会重复投递，建议二选一。
