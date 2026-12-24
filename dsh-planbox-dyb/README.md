# dsh-planbox-dyb

[English](#english) | 中文

别让“要重启才生效”的步骤被忘在旧会话里。DSH 计划箱：重启前没做完的活，用「计划箱」接住；重启后你在侧栏面板里审核，再决定继续或忽略。

**默认不会自动续跑，也不会在启动时发消息；面板标题右侧的「自动继续」开关打开后，才会在真人回合结束后、没有会话运行时自动重启并续跑「发现」任务（手动/模型登记与「中断」项不触发）。**

**开启自动继续后倒计时默认 180 秒；设置 `chatNotice=false`（静默模式）会在电脑端弹判断卡，并在装有 console-hm 时把同一张确认卡推到手机（手机 App 需在线），`chatNotice=true`（默认）仍只在会话里发提示。**

**平台**：宿主 Windows 桌面端（DSH Desktop 0.15.0 三连自动重启通过）；客户端为 DSH Web（Windows 桌面端 / Mac 浏览器）。macOS 宿主已在 DSH Desktop 0.2.3-alpha.3 验证自动重启桥链路（`c13f383`），0.9.6 的 macOS 宿主验证已由用户确认（2026-12-18）；Linux 与 iOS/iPadOS 未实机验证，不作为兼容承诺。

## 安装

```bash
dsh plugin --profile web add dsh-planbox-dyb
```

**DSH Desktop**：用「设置 → 插件」安装/更新；`--profile web` 只适用于 CLI / Web，Desktop 的 `desktop` profile 由应用独占管理，不要对它执行上面的命令。

重启 DSH，刷新页面。

## 操作

1. **加入计划箱**：在任意一轮回答下方点「加入计划箱」，按你点的那一轮登记；模型在回复里写触发句（如「重启后继续」）时由扫描发现（模型登记工具已移除）。
2. **打开面板**：重启 DSH 后，打开侧栏底部的「计划箱」。面板按会话分组，手动、发现、中断任务按回合从旧到新排列；最近点开过的会话排在最前。
3. **查看详情**：点行内「详情」，详情会在当前行展开，不会跳走。行内显示「第 N 轮」锚点与相对时间，详情底部只显示精确时间；带结构化快照的任务还会显示下一步、涉及文件、验证命令和上次失败命令。点整行仍然跳转到对应会话。
4. **使用建议**：点「建议」，插件会自动生成续跑建议并填入输入框，但不会发送。输入框已有内容时，会先确认是否从下一行追加；拿不到输入框接口时（当前 DSH 桌面端即如此），退化为复制到剪贴板并提示「已复制」。
5. **中断恢复**：点「中断恢复」后，插件会给当前面板里**所有异常中断的任务**逐条发送一句「修复中断异常然后继续」（附英文），让对应会话先修复中断异常、再接着往下走。投递成功后该项先隐藏并等待目标回合：再次中断、失败、宿主退出或等待超时（默认 120 分钟）会重新出现，目标回合正常结束后不再出现；不跟踪整个任务的完成状态。
6. **忽略与撤回**：点「忽略」删除单条；点「全部忽略」直接清空当前列表，不再二次确认。两种操作都会进入撤回栈，点底部「撤回」恢复上一步，最多保留 100 步。
7. **设置关键词**：点面板右上角齿轮，编辑「纳入」和「排除」，每行一个正则；纳入命中即登记「发现」，排除命中则不登记；无效正则会提示。默认写入 `~/.dsh/planbox/config.json`，可用 `DSH_PLANBOX_DIR` 覆盖数据目录；旧版默认词会在读取时自动迁移，用户自定义词保留。

## 界面示意

以下为 0.9.7 时期面板状态的模拟数据示意（2026-12-24 重渲），不是实机会话截图。自动继续只处理「发现」任务；倒计时判断卡等 composer 状态不在此面板示意内；失败提示仅在展开行内显示。

![面板总览](assets/screenshots/10-normal.zh.png)

![自动重启完成](assets/screenshots/11-success.zh.png)

![续跑失败兜底](assets/screenshots/12-failure.zh.png)

面板里的三类任务：

- **手动**：你点「加入计划任务」手动登记的任务。
- **发现**：用户消息命中纳入正则、且未命中排除正则的任务；发现项保留到被续跑、忽略或新的重启要求覆盖为止，不会因为对话继续而消失。排除词只阻止「新触发」，不撤销已列出的发现项。
- **中断**：上一回合报错或崩溃中断的会话。

同一个会话的回合放在一块，手动、发现、中断混排，按由旧到新排列。最近从计划任务点开过的会话排在最前，其余按任务更新时间排序。手动登记同一回合后，该回合的发现或中断记录让位，显示为手动。

每行会标注对应的「第 N 轮」对话；同会话的手动登记和发现结果分开显示。手动登记会记下你点的是哪一轮，之后从这一轮开头查看。

按钮：

- **建议**：把续跑建议填进输入框，不发送；输入框已有内容会先确认是否从下一行追加。
- **详情**：在当前行展开完整说明、下一步和校验信息；点整行仍跳到对应会话；行内保留「第 N 轮」锚点，详情底部只显示精确时间，避免重复。跳转前会预检会话和回合：会话不存在时不跳转；回合不存在时跳到最新回合，并在行内标签旁标记红色「缺失」；dsh-rewind 隐藏的旧回合同样视为缺失。
- **忽略**：删除这一条；发现项隐藏到出现新的重启要求或你撤回忽略，中断项隐藏到该会话再次异常，两种都可用「撤回忽略」恢复。
- **全部忽略**：直接清空当前列表，不再二次确认；同样进入撤回栈。
- **撤回**：恢复最近一次忽略操作，最多 100 步。
- **中断恢复**：只处理「中断」，每项发一句「修复中断异常然后继续」（附英文）；投递后等待目标回合结果，失败/再次中断/宿主退出/超时会重新出现，正常结束后不再出现；不跟踪整个任务的最终完成度。
- **设置**：维护纳入/排除正则，保存到本地 `config.json`。

## 注意

- 只支持 DSH Web；headless 没有面板。
- 默认不自动续跑；开启「自动继续」后，真人回合结束且无会话运行时才会自动重启/续跑**「发现」任务**；手动登记、模型登记与「中断」项不触发。不跟踪任务是否完成，进度需要你自己看会话。
- 可以和自动续跑插件共存；已被自动续跑的会话会从「中断」消失，「中断恢复」投递前也会复核，不会重复发。

## English

Don't let restart-required steps sit forgotten in an old session. PlanBox is a plan-task inbox for DeepSeek Harness (DSH): it catches unfinished work before a restart, pins it to its session turn, lets you review it in the sidebar after the restart, and lets you decide whether to continue or dismiss it.

**By default it never resumes automatically and never sends a message on startup; the “Auto-continue” switch at the right of the panel title restarts DSH and resumes found tasks after a real turn ends while no session is running (manual, model-registered, and interrupted items never trigger it).**

### Install

```bash
dsh plugin --profile web add dsh-planbox-dyb
```

Restart DSH and refresh the page.

### Use

1. A task is found when the last real user message or the assistant reply matches a trigger regex, or you click **Add plan task** under any reply (no model tool registers tasks).
2. After restarting, open **Plan tasks** at the bottom of the sidebar (the badge shows the count).
3. Click **Details** to expand the task in place: full brief, turn anchor, next steps, touched files and verification when a snapshot exists. Clicking the row itself still jumps to the session.
4. Click **Fill** to put a continuation suggestion into the composer without sending it. If the composer already has content, PlanBox asks before appending. When the host does not expose the composer, the suggestion is copied to the clipboard and a copied notice is shown.
5. Click **Restore interrupted** to send `修复中断异常然后继续` followed by `(Fix the interruption and continue.)` to **every interrupted task currently listed**. Each restored item is hidden while its turn result is pending; it reappears if the target turn is interrupted or fails again, if the host exits, or if the wait times out (120 minutes by default), and stays hidden after a normal completion. Overall task completion is not tracked.
6. **Dismiss** / **Ignore all** both add a persistent undo step (up to 100); use **Undo** in the footer to restore the last one. Ignore-all no longer asks for confirmation.
7. Click the gear to edit include and exclude regexes (one regex per line; empty = disabled). They are saved to `~/.dsh/planbox/config.json` and apply on the next scan; jump preflight keeps missing sessions in place and falls back to the latest turn when an anchor is gone.

### Interface illustration

Synthetic illustrations of 0.9.7-era panel states (re-rendered 2026-12-24), not a real session capture. Auto-continue only handles “Found” tasks; composer states such as the countdown judgment card are not shown; failure hints appear inline when a row is expanded.

![Plan tasks overview](assets/screenshots/10-normal.en.png)

![Auto-restart completed](assets/screenshots/11-success.en.png)

![Resume failure fallback](assets/screenshots/12-failure.en.png)

### Panel

- **Manual**: tasks you added with **Add plan task**.
- **Found**: tasks found when the latest real user message, or any assistant message in the last turn, matches an include regex and no exclude regex.
- **Interrupted**: sessions whose previous turn errored or was interrupted.

Tasks from the same session are grouped by turn, oldest to newest. Manual tasks, found tasks, and interrupted tasks are mixed in that order. Recently opened sessions come first.

### Notes

- DSH Web only; no panel in headless mode.
- Windows desktop host is verified; the Mac Web client is verified by the user. The macOS host auto-restart bridge chain was verified on DSH Desktop 0.2.3-alpha.3 (`c13f383`, 2026-12-10); the 0.9.6 macOS host verification was confirmed by the user on 2026-12-18. Linux and iPadOS are not claimed as verified.
- Automatic resume is off by default; turn on “Auto-continue” to restart DSH and resume found tasks after a real turn ends while no session is running (manual, model-registered, and interrupted items never trigger it). The countdown defaults to 180 seconds; silent mode (`chatNotice=false`) shows a judgment card in the desktop client and can push the same card to the console-hm phone client while the phone app is online. No task-completion tracking; review progress in the session.
- Coexists with auto-resume plugins; sessions already resumed automatically are skipped before delivery.

## 安全与隐私

- 默认向**所有会话**注入 `planbox-dyb:policy` 系统提示，用于约定登记/重启语义；
- 不需要时可在 `~/.dsh/planbox/config.json` 写入 `"injectPolicy": false`，**重启 DSH 后生效**；
- 数据仅落本地 `~/.dsh/planbox`（可用 `DSH_PLANBOX_DIR` 覆盖），目录 0700、文件 0600（Windows 由 ACL 管理），不访问外部网络；诊断日志 `plugin.log` 可能包含界面报错文本，分享前请先脱敏；
- 自动继续默认关闭；开启前会确认可能产生模型调用费用；开启后真人回合结束、且无会话运行时，只有「发现」任务会起 180 秒倒计时并自动重启续跑（手动/模型登记与「中断」项不触发）；每轮用户发言最多一次，你继续对话会刷新额度；插件代发的消息带不可见标记，不会被当作用户发言；
- 模型登记工具已移除：自动发现只靠扫描「发现 / 中断」，手动登记走面板「加入计划任务」。
