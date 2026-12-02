# dsh-planbox-dyb

[English](#english) | 中文

DSH 计划任务收件箱。

重启 DSH 前没做完的活，用「计划任务」接住。重启后你在侧栏面板里审核，再决定继续或忽略。

**它不会自动续跑，也不会在启动时发消息。**

## 安装

```bash
dsh plugin --profile web add dsh-planbox-dyb
```

重启 DSH，刷新页面。

## 使用

1. 模型会在需要重启时主动登记；你也可以点每轮回答下方的「加入计划任务」。
2. 重启后打开侧栏底部的「计划任务」（右上角红点是数量）。
3. 先点「建议」看模型打算怎么继续，再决定「中断恢复」或「忽略」。

## 面板

- **手动**：你点「加入计划任务」手动登记的任务。
- **发现**：模型登记、助手结尾出现「重启」和「需要」（间隔不超过 10 个字符，且间隔词不含「之前/以前/可能/不用/无需」），或从会话消息里扫到的任务。
- **中断**：上一回合报错或崩溃中断的会话。

同一个会话的回合放在一块，手动、发现、中断混排，按由旧到新排列。最近从计划任务点开过的会话排在最前，其余按任务更新时间排序。手动登记同一回合后，该回合的发现或中断记录让位，显示为手动。

每行会标注对应的「第 N 轮」对话；同会话的手动登记和发现结果分开显示。手动登记会记下你点的是哪一轮，之后从这一轮开头查看。

按钮：

- **建议**：把续跑建议填进输入框，不发送；输入框已有内容会先确认是否从下一行追加。
- **详情**：在当前行展开完整说明、下一步和校验信息；点整行仍跳到对应会话；行内保留「第 N 轮」锚点。跳转期间行内标签旁显示「跳转中…」，完成或超时后消失。
- **忽略**：删除这一条；扫描/异常项会隐藏到该会话下次更新。
- **全部忽略**：确认后清空当前列表；点确认框以外的位置会取消确认。
- **中断恢复**：只处理「中断」，每项发一句「继续」；发送成功后记录删除，不跟踪后续进度。

## 注意

- 只支持 DSH Web；headless 没有面板。
- 不自动续跑、不跟踪任务是否完成，进度需要你自己看会话。
- 可以和自动续跑插件共存；已被自动续跑的会话会从「中断」消失，「中断恢复」投递前也会复核，不会重复发。

## English

PlanBox is a plan-task inbox for DeepSeek Harness (DSH). It catches unfinished work before a restart, lets you review it in the sidebar after the restart, and lets you decide whether to continue or dismiss it.

**It never resumes automatically and never sends a message on startup.**

### Install

```bash
dsh plugin --profile web add dsh-planbox-dyb
```

Restart DSH and refresh the page.

### Use

1. The model registers a task when a restart is needed, or you click **Add plan task** under any reply.
2. After restarting, open **Plan tasks** at the bottom of the sidebar (the badge shows the count).
3. Click **Fill** to see how the model plans to continue, then choose **Restore interrupted** or **Dismiss**.

### Panel

- **Manual**: tasks you added with **Add plan task**.
- **Found**: model-registered tasks, assistant messages that say a restart is needed, or tasks found by scanning sessions.
- **Interrupted**: sessions whose previous turn errored or was interrupted.

Tasks from the same session are grouped by turn, oldest to newest. Manual tasks, found tasks, and interrupted tasks are mixed in that order. Recently opened sessions come first.

### Notes

- DSH Web only; no panel in headless mode.
- No automatic resume and no task-completion tracking; review progress in the session.
- Coexists with auto-resume plugins; sessions already resumed automatically are skipped before delivery.
