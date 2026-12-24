# dsh-planbox-dyb · 计划箱

中文 | [English](#english)

别让“要重启才生效”的步骤被忘在旧会话里。PlanBox 把重启/中断任务按会话 + 回合收进计划任务，重启后在侧栏面板审核、继续或忽略；扫描会话最后一轮命中触发词 + 异常中断检测。

**状态：`0.9.8` 是 npm latest（2026-12-24T05:34:30Z 发布，`gitHead=9921d6e`，`publishTimestamp=1798090470`）；`v0.9.8` 标签已推 origin 与 GitHub，`market/index.json` 已回填；发布记录见 `RELEASE.md` 的 0.9.8 小节，发布说明见 `docs/release-notes/0.9.8.md`，Node 20 修复分析见 `docs/evidence/2026-12-24-0.9.7-ci-node20-failure/README.md`；GitHub Release `v0.9.8` 正文见 `docs/release-notes/github/v0.9.8.md`（待发布）；上一版 `0.9.7` 与其 GitHub Release、历史 `v0.9.6`、`v0.9.5`、`v0.9.4` 均已发布；awesome-dsh-plugin 描述更新 PR #26006 已提交、待合并。** 插件目录为 `dsh-planbox-dyb/`；最终从 `main` 打包发布。

**平台**：宿主 Windows 桌面端（DSH Desktop 0.15.0 三连自动重启通过）；客户端为 DSH Web（Windows 桌面端 / Mac 浏览器，Mac 网页端已确认）。macOS 宿主已在 DSH Desktop 0.2.3-alpha.3 验证自动重启桥链路（`c13f383`），0.9.6 的 macOS 宿主验证已由用户确认（2026-12-18）；Linux 与 iOS/iPadOS 未实机验证，不作为兼容承诺。**Desktop 自动重启需 DSH Desktop ≥ 0.2.3-alpha.3（`restartHarness`）；0.2.2-rc.x 降级为“手动重启 + 重启后自动续跑”。**

## 它做什么 / 不做什么

- 做：重启前提醒、计划队列、异常中断检测、续跑建议、人工恢复/忽略；
- 做（可关，0.9.0 起）：**自动继续**——真人回合结束后，若没有会话仍在运行、且有「发现」任务，则自动重启 DSH 并续跑；只处理系统扫描发现的「发现」项（会话里命中触发词），**手动登记、模型登记与异常「中断」项都不参与自动重启与自动续跑**；每轮用户发言最多自动重启一次，你继续对话会刷新这次额度；插件代发的消息带不可见标记，不会被当作用户发言；默认倒计时 180 秒，可在 `config.json` 调整。静默模式（`chatNotice=false`）在输入区显示「是 / 否」判断卡；配合 console-hm 时同一确认卡会推送到手机（手机 App 需在线，且会话需有在线 Agent）；
- 不做：任务状态跟踪、子代理/后台任务/goal 恢复、跨工具会话导入。

**中断恢复**只对异常中断项发一句「修复中断异常然后继续」（附英文），并把这次恢复尝试绑定到目标回合：等待结果期间该项隐藏；目标回合再次中断、失败、宿主退出或等待超过 120 分钟时重新出现；目标回合正常结束后不再出现。它不再写入手动忽略记录，也不按旧真实用户消息的 seq 消费；扫描/关键词项仍沿用原有结算方式。中断恢复不跟踪整个任务的最终完成度，进度仍由用户自己审核。这是与自动续跑插件最大的区别。


## 功能一览

- **一个面板收住重启任务**：手动、发现、中断按会话分组，按回合从旧到新排列。
- **先看详情再决定**：说明、回合锚点、下一步、涉及文件与验证命令直接展开。
- **建议不发送**：自动生成续跑建议并填入输入框（宿主不支持时复制到剪贴板），发不发由你决定。
- **中断一键继续**：给当前所有异常中断任务逐条发送「修复中断异常然后继续」（附英文）。
- **点行跳回合**：会话不存在时不跳转；回合不存在时跳到最新回合，并在行内标签旁标记红色「缺失」；dsh-rewind 隐藏的旧回合同样视为缺失。
- **三类任务**：手动登记、关键词「发现」（纳入词命中、排除词不命中）、异常中断；普通聊天不会误判。「发现」一旦列出会保留到被续跑、忽略或新的重启要求覆盖为止，不会因为对话继续而消失。
- **撤回忽略**：单条/全部忽略都进入 100 步持久化撤回栈，底部「撤回」恢复上一步。

![PlanBox 面板总览](dsh-planbox-dyb/assets/screenshots/10-normal.zh.png)

*界面示意（0.9.7 时期面板状态；模拟数据，非实机会话截图；不含倒计时判断卡）。*

## 操作

1. **加入计划箱**：在任意一轮回答下方点「加入计划箱」，按你点的那一轮登记；模型需要重启时也会主动登记。
2. **打开面板**：重启 DSH 后，打开侧栏底部的「计划箱」；面板按会话分组，手动、发现、中断任务按回合从旧到新排列，最近点开过的会话优先。
3. **查看详情**：点行内「详情」在当前行展开完整说明、下一步、涉及文件与验证命令；行内显示「第 N 轮」锚点与相对时间，详情底部只显示精确时间。点整行仍然跳转会话；会话不存在不跳转，回合不存在时回退到最新回合，并在任务标签右侧显示红色「缺失」。

![PlanBox 自动重启完成](dsh-planbox-dyb/assets/screenshots/11-success.zh.png)

*界面示意（0.9.7 时期面板状态；模拟数据；自动继续只处理「发现」任务）。*

4. **使用建议**：点「建议」自动生成续跑建议并填入输入框，不发送；输入框已有内容时先确认是否追加。拿不到输入框接口时（当前 DSH 桌面端即如此）退化为复制到剪贴板，并给出「已复制」提示。

![PlanBox 续跑失败兜底](dsh-planbox-dyb/assets/screenshots/12-failure.zh.png)

*界面示意（0.9.7 时期面板状态；模拟数据；失败提示在展开行内显示）。*

5. **中断恢复**：点「中断恢复」会给当前面板里**所有异常中断的任务**逐条发送一句「修复中断异常然后继续」（附英文）。投递成功后该项先隐藏并等待目标回合；再次中断、失败、宿主退出或等待超时（默认 120 分钟）会重新出现，目标回合正常结束后不再出现。手动登记项在投递成功后出队；不跟踪整个任务的完成状态。
6. **忽略与撤回**：单条「忽略」或「全部忽略」都会进入撤回栈，不再弹全部忽略确认；点底部「撤回」恢复上一步，最多保留 100 步。发现项被忽略后隐藏，直到出现新的重启要求或你撤回忽略；中断项隐藏到该会话再次异常。
7. **设置**：点齿轮配置「纳入 / 排除」，每行一个正则；纳入任一命中即登记「发现」，排除任一命中则不登记；无效正则会在保存时提示。排除词只阻止「新触发」，不会撤销已经列出的发现项。默认数据目录为 `~/.dsh/planbox/config.json`，可用 `DSH_PLANBOX_DIR` 覆盖数据目录。

## 文档

| 文档 | 内容 |
|---|---|
| [USAGE.md](./USAGE.md) | 面板、按钮、推荐工作流、无状态跟踪的边界 |
| [INSTALL.md](./INSTALL.md) | 源码安装、验证、升级、卸载、数据位置、常见问题 |
| [DESIGN.md](./DESIGN.md) | 概念、数据模型、检测口径、宿主接口、性能设计 |
| [OPERATIONS.md](./OPERATIONS.md) | 运行组成、配置、日志排查、安全隐私、兼容性 |
| [RELEASE.md](./RELEASE.md) | 发布状态、验证记录、剩余检查清单、打包流程 |
| [CHANGELOG.md](./CHANGELOG.md) | 版本变更 |
| [dsh-planbox-dyb/HANDOFF.md](./dsh-planbox-dyb/HANDOFF.md) | 分支拓扑、同步命令、设备交接 |
| [docs/MAC-CHANGES.md](./docs/MAC-CHANGES.md) | macOS 设备逐次修改与验证记录（历史） |
| [NEW-DEVICE.md](./NEW-DEVICE.md) | 新设备接入（SSH、clone、安装、验证） |
| [ORIGIN.md](./ORIGIN.md) | 来源、公开时间线、原创性与权属说明 |
| [CONTRIBUTING.md](./CONTRIBUTING.md) | 贡献许可、DCO、测试要求 |
| [CITATION.cff](./CITATION.cff) | 引用信息 |

## 分支模型

| 分支 | 用途 | 当前版本 |
|---|---|---|
| `0.9.8` | 0.9.8 补丁分支（从 `main` 的 `9a5ff4d` 分出；发布 tag `v0.9.8`；已合并回 `main`） | 0.9.8（已发布） |
| `0.9.7` | 0.9.7 版本分支（从 `main` 的 `eefff76` 分出；发布 tag `v0.9.7`；已合并回 `main`） | 0.9.7（已发布） |
| `0.9.6` | 0.9.6 版本分支（从 `main` 的 `ca4980c` 分出；发布 tag `v0.9.6`；已合并回 `main`） | 0.9.6（已发布） |
| `0.9.5` | 0.9.5 版本分支（从 `main` 的 `c3325ed` 分出；发布 tag `v0.9.5`；已合并回 `main`） | 0.9.5（已发布） |
| `0.9.4` | 0.9.4 版本分支（从 `main` 的 `9ef1bb3` 分出；已完成并合并回 `main`，发布 tag `v0.9.4`） | 0.9.4（已发布） |
| `0.9.3` | 0.9.3 版本分支（从 `main` 的 `f9fbf93` 分出；已完成并合并回 `main`，发布 tag `v0.9.3`） | 0.9.3（已发布） |
| `main` | **长期分支**：Windows 桌面端 + Mac 网页端验证与发布都在这条线上 | 0.9.8（已发布） |

- 版本开发先在 `0.9.6` 这类版本分支上进行，完成并测试通过后合并回 `main`；小修可继续走短命分支（如 `feat/<主题>`）；
- Windows 桌面端与 Mac 网页端的验证都直接在 `main` 上做，结果记录到 `RELEASE.md`；
- 发布时从 `main` 打 `vX.Y.Z` tag；
- 已删除的历史分支（`snbc_win`、`mac`、`release/0.9.0`、`publish`，以及 0.9.3 以前的 `0.9.0`/`0.9.1`/`0.9.2`）保留在 `archive/*` 或 `v0.9.x` 标签中；`win-legacy` 为最初原型分支，保留作参考。

## 取代码

```bash
git clone --branch main https://github.com/LukeYzb/dsh-planbox-dyb.git
cd dsh-planbox-dyb
```

功能改动在 `main` 上开短命分支：

```bash
git switch main
git switch -c feat/<主题>
```

## 远端

- GitHub（`github`）：`git@github.com:LukeYzb/dsh-planbox-dyb.git`
- 华为云 CodeArts（`origin`）：`git@codehub.devcloud.cn-north-4.huaweicloud.com:b4473ce753cd4612a33af528532fd6c3/dsh-planbox-dyb.git`

GitHub 网页地址：https://github.com/LukeYzb/dsh-planbox-dyb

## 不要提交

`~/.dsh/profiles/web`（`link:` 绝对路径与本机 HMR 配置）、`~/.dsh/planbox`（计划队列）、`~/.dsh/sessions`（会话日志）、旧源码 `*.zip`。这些已写进 `.gitignore` 或本就不在仓库内。

## 与市面自动方案的关系

自动派（`dsh-restart-resume`、`dsh-recovery-resume`、`dsh-client-auto-continue`）追求零点击；本插件默认人工审核，0.9.0 提供可关闭的「自动继续」选项（默认关闭）。两者可以共存：检测到其它续跑插件时本插件自动继续停用，避免重复续跑。

## English

Don't let restart-required steps sit forgotten in an old session. **PlanBox** turns unfinished work from before a restart into reviewable plan tasks pinned to their session turn. It combines keyword/assistant-tail scanning and interrupted-turn detection; after the restart you review the details, fill a continuation suggestion, resume, or dismiss from the sidebar.

**Status:** `0.9.8` is npm latest (published 2026-12-24T05:34:30Z, `gitHead=9921d6e`, `publishTimestamp=1798090470`); the `v0.9.8` tag is pushed to origin and GitHub, and `market/index.json` is backfilled. Release details are in `RELEASE.md`, release notes in `docs/release-notes/0.9.8.md`, and Node 20 CI fix evidence in `docs/evidence/2026-12-24-0.9.7-ci-node20-failure/README.md`; the GitHub Release `v0.9.8` body is in `docs/release-notes/github/v0.9.8.md` (to publish); the previous `0.9.7` and its GitHub Release, and the older GitHub Releases `v0.9.6`, `v0.9.5`, and `v0.9.4`, are published; the awesome-dsh-plugin description-update PR #26006 is open.

**Platform:** host on Windows desktop (DSH Desktop 0.15.0, three consecutive auto-restarts passed); client is DSH Web (Windows desktop / Mac browser, Mac browser confirmed). macOS hosts were verified on DSH Desktop 0.2.3-alpha.3 with the restart bridge chain (`c13f383`); the 0.9.6 macOS host verification was confirmed by the user on 2026-12-18. Linux and iOS/iPadOS are not claimed as verified platforms.

### What it does / does not do

- **Does:** pre-restart reminders, a plan queue, interrupted-turn detection, continuation suggestions, manual resume and dismiss.
- **Does (optional, off by default, since 0.9.0):** the “Auto-continue” switch restarts DSH and resumes **found** tasks (keyword-triggered scan items) after a real turn ends (while no session is running), at most once per user message; sending another message refreshes that budget. Manual, model-registered, and interrupted items never trigger auto-restart. The default countdown is 180 seconds and is configurable in `config.json`. In silent mode (`chatNotice=false`) a Yes/No card appears in the composer; with console-hm the same confirmation can be delivered to the phone (the phone app and an agent for the session must be online).
- **Does not:** send messages automatically when DSH starts unless Auto-continue is on, track task completion, recover subagents/background tasks/goals, or import sessions from other tools.

**Resume interrupted** sends 「修复中断异常然后继续 / Fix the interruption and continue.」 for each interrupted item and hides the item while its turn result is pending. If the target turn is interrupted or fails again, if the host exits, or if the pending attempt times out after 120 minutes, the item reappears; it stays hidden after a normal completion. Resuming no longer writes a manual dismissal or consumes the item by the old user-message seq. It does not track the whole task's completion; that is the main difference from auto-resume plugins.

![Plan tasks overview](dsh-planbox-dyb/assets/screenshots/10-normal.en.png)

*Interface illustration (0.9.7-era panel states; synthetic data, not a real session capture; countdown judgment card not shown).*

![Auto-restart completed](dsh-planbox-dyb/assets/screenshots/11-success.en.png)

*Interface illustration (0.9.7-era panel states; synthetic data; auto-continue only handles “Found” tasks).*

![Resume failure fallback](dsh-planbox-dyb/assets/screenshots/12-failure.en.png)

*Interface illustration (0.9.7-era panel states; synthetic data; the failure notice is inline when the row is expanded).*

The other documents in this repository are currently in Chinese.
