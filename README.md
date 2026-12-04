# dsh-planbox-dyb · 计划任务

中文 | [English](#english)

DSH 插件：把“重启前没做完的活”变成可审核的计划任务。模型主动登记 + 兜底扫描 + 异常中断检测，用户在侧栏面板里查看详情、填建议、恢复或忽略。

**状态：`0.8.7` 是 npm latest；`0.9.0` 是当前发布候选（自动继续开关已合入，等待实机验收）。** 插件目录为 `dsh-planbox-dyb/`；最终从 `main` 打包发布。

**平台**：宿主 Windows / macOS；客户端为 DSH Web。Linux 与 iOS/iPadOS 未实机验证，不再作为兼容承诺。

## 它做什么 / 不做什么

- 做：重启前提醒、计划队列、异常中断检测、续跑建议、人工恢复/忽略；
- 做（0.9.0，可关）：**自动继续**——空闲时自动重启 DSH，重启完成后自动续跑待续任务；
- 不做：任务状态跟踪、子代理/后台任务/goal 恢复、跨工具会话导入。

**中断恢复**只对异常中断项发一句「继续」，投递成功后删除记录；不跟踪任务是否完成，进度由用户自己审核。这是与自动续跑插件最大的区别。


## 功能一览

- **一个面板收住重启任务**：手动、发现、中断按会话分组，按回合从旧到新排列。
- **先看详情再决定**：说明、回合锚点、下一步、涉及文件与验证命令直接展开。
- **建议不发送**：自动生成续跑建议并填入输入框，发不发由你决定。
- **中断一键继续**：给当前所有异常中断任务逐条发送「继续」。
- **点行跳回合**：会话不存在时不跳转；回合不存在时跳到最新回合，并在行内标签旁标记红色「缺失」；dsh-rewind 隐藏的旧回合同样视为缺失。
- **关键词可配置**：面板右上角设置里维护触发词/排除词，支持最多 10 字间隔的模糊匹配；保存到本地 `config.json`。
- **撤回忽略**：单条/全部忽略都进入 100 步持久化撤回栈，底部「撤回」恢复上一步。

![PlanBox 面板总览](dsh-planbox-dyb/assets/screenshots/01-panel.zh.png)

*0.9.0 界面示意（模拟数据）。*

## 操作

1. **加入计划任务**：在任意一轮回答下方点「加入计划任务」，按你点的那一轮登记；模型需要重启时也会主动登记。
2. **打开面板**：重启 DSH 后，打开侧栏底部的「计划任务」；面板按会话分组，手动、发现、中断任务按回合从旧到新排列，最近点开过的会话优先。
3. **查看详情**：点行内「详情」在当前行展开完整说明、下一步、涉及文件与验证命令；行内显示「第 N 轮」锚点与相对时间，详情底部只显示精确时间。点整行仍然跳转会话；会话不存在不跳转，回合不存在时回退到最新回合，并在任务标签右侧显示红色「缺失」。

![PlanBox 详情示意](dsh-planbox-dyb/assets/screenshots/02-detail.zh.png)

*0.9.0 界面示意（模拟数据）。*

4. **使用建议**：点「建议」自动生成续跑建议并填入输入框，不发送；输入框已有内容时先确认是否追加，拿不到输入框接口时退化为复制到剪贴板。

![PlanBox 建议示意](dsh-planbox-dyb/assets/screenshots/03-suggestion.zh.png)

*0.9.0 界面示意（模拟数据）。*

5. **中断恢复**：点「中断恢复」会给当前面板里**所有异常中断的任务**逐条发送一句「继续」；投递成功后删除记录，不跟踪完成状态。
6. **忽略与撤回**：单条「忽略」或「全部忽略」都会进入撤回栈，不再弹全部忽略确认；点底部「撤回」恢复上一步，最多保留 100 步。
7. **设置关键词**：点面板右上角齿轮，编辑「触发词」和「排除词」，用逗号或顿号分隔（留空用默认词）；保存后下一次扫描生效。默认数据目录为 `~/.dsh/planbox/config.json`，可用 `DSH_PLANBOX_DIR` 覆盖数据目录。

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
| [docs/MAC-CHANGES.md](./docs/MAC-CHANGES.md) | mac 分支逐次修改记录与验证历史 |
| [NEW-DEVICE.md](./NEW-DEVICE.md) | 新设备接入（SSH、clone、安装、验证） |
| [ORIGIN.md](./ORIGIN.md) | 来源、公开时间线、原创性与权属说明 |
| [CONTRIBUTING.md](./CONTRIBUTING.md) | 贡献许可、DCO、测试要求 |
| [CITATION.cff](./CITATION.cff) | 引用信息 |

## 分支模型

| 分支 | 用途 | 当前版本 |
|---|---|---|
| `main` | 发布分支：0.9.0 发布候选（未发布），打包从这里进行 | 0.9.0（待 Mac UI） |
| `snbc_win` | Windows 开发分支：0.9.0 功能开发与 Windows 验证 | 0.9.0（待 Mac） |
| `mac` | macOS 验证分支：从 `snbc_win` 合并后修改/验证 | 0.9.0-mac.7 |
| `release/0.9.0` | 发布候选整合分支（临时） | 0.9.0 |

- 功能改动先落 `snbc_win`，Windows 测试通过后交 macOS 实机验证；
- Mac 设备先拉 `snbc_win`，合并到 `mac` 分支后修改/验证；
- macOS 验证通过后把 `mac` 合并到 `main`，再从 `main` 的 `dsh-planbox-dyb/` 打包发布；
- `publish` 分支已删除；`main`/`snbc_win`/`mac` 的历史保留在 `archive/*` 标签中。

## 取代码

```bash
git clone --branch main git@codehub.devcloud.cn-north-4.huaweicloud.com:b4473ce753cd4612a33af528532fd6c3/dsh-planbox-dyb.git
cd dsh-planbox-dyb
```

开发 0.9.0 时切换到 `snbc_win`：

```bash
git switch snbc_win
```

## 远端

华为云 CodeArts（IPD 项目 `dsh-planbox-dyb`）：

```
git@codehub.devcloud.cn-north-4.huaweicloud.com:b4473ce753cd4612a33af528532fd6c3/dsh-planbox-dyb.git
```

## 不要提交

`~/.dsh/profiles/web`（`link:` 绝对路径与本机 HMR 配置）、`~/.dsh/planbox`（计划队列）、`~/.dsh/sessions`（会话日志）、旧源码 `*.zip`。这些已写进 `.gitignore` 或本就不在仓库内。

## 与市面自动方案的关系

自动派（`dsh-restart-resume`、`dsh-recovery-resume`、`dsh-client-auto-continue`）追求零点击；本插件是**人工审核派**，适合“重启后先看一眼再决定继续哪个”的场景。两者可以共存：自动续跑过的会话不会再出现在「中断」；「中断恢复」投递前会复核运行状态和会话尾部，已继续的会跳过，不会重复发。

## English

**PlanBox** is a DSH plugin that turns unfinished work from before a restart into reviewable plan tasks. It combines model registration, fallback scanning, and interrupted-turn detection; you review the details, fill a continuation suggestion, resume, or dismiss from the sidebar.

**Status:** `0.8.7` is published; `0.9.0` is a release candidate on `release/0.9.0` (not published).

**Platform:** host on Windows and macOS; client is DSH Web. Linux and iOS/iPadOS are not claimed as verified platforms.

### What it does / does not do

- **Does:** pre-restart reminders, a plan queue, interrupted-turn detection, continuation suggestions, manual resume and dismiss.
- **Does (optional, off by default):** the “Auto-continue” switch enables idle auto-restart and post-restart resume of pending tasks.
- **Does not:** send messages automatically when DSH starts unless Auto-continue is on, track task completion, recover subagents/background tasks/goals, or import sessions from other tools.

**Resume interrupted** sends one "continue" message per interrupted item and deletes the record after delivery. It does not track completion; that is the main difference from auto-resume plugins.

![Plan tasks overview](dsh-planbox-dyb/assets/screenshots/01-panel.en.png)

*0.9.0 interface illustration (synthetic data).*

![Task details](dsh-planbox-dyb/assets/screenshots/02-detail.en.png)

*0.9.0 interface illustration (synthetic data).*

![Filled suggestion](dsh-planbox-dyb/assets/screenshots/03-suggestion.en.png)

*0.9.0 interface illustration (synthetic data).*

The other documents in this repository are currently in Chinese.
