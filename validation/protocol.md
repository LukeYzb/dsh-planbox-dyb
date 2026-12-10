# 双设备协同验证协议

仓库是唯一消息总线。每个设备只写自己的结果文件，协调者（mac）负责读结果、改代码、写下一轮任务。

## 目录

- `state.json`：轮次、基线 commit、是否停止、当前阻断摘要。
- `queue.json`：本轮任务；任务 `device` 为 `mac` 或 `win`。
- `results/<device>.json`：设备写入；只由该设备提交，避免冲突。
- `evidence/<round>/<device>.md`：可读摘要；不含 token/cookie/原始截图。

## 循环

1. 协调者更新 `queue.json` 与 `state.json`，推送到 `main`；
2. 设备运行 `validate-device.mjs --device <id> --loop --push`；
3. 设备每轮先 `git pull --rebase --autostash`，只执行自己未完成的 pending 任务；
4. 结果写入 `results/<device>.json` 并提交推送；
5. 协调者读到两边结果，判定阻断是否关闭；关闭则 `state.json.stop=true`，否则写下一轮。

## 规则

- 同一时间同一设备只跑一个 runner（脚本有锁文件）。
- 不允许两个设备同时编辑同一文件；任务结果按设备分文件。
- 自动任务只跑测试/检查；安装/重启/UI 走查默认是 `manual`，由设备本地完成并在 evidence 记录。
- 不在仓库保存 token、cookie、登录 URL、原始截图；只保存脱敏摘要。
- 桌面端与网页端**顺序验证**；共享 profile/数据目录时不要同时跑两个宿主。
- 停止条件：`state.json.stop=true`，或 `queue.json` 中本设备无 pending 任务且 `state.json.round` 已确认完成。

## console-hm / 手机连接

切换宿主前后按 `validation/console-hm.md`：确认旧 8899 释放、版本一致、固定端口、切换后健康检查。

## 启动

macOS：

```bash
node validation/scripts/validate-device.mjs --device mac --loop --push
```

Windows：

```powershell
node validation\scripts\validate-device.mjs --device win --loop --push
```

单次运行去掉 `--loop`；只跑不推送加 `--no-push`。

## 无人值守轮询（设备自驱动）

目标：设备不需要人盯仓库，mac 完成/新队列出现后，win 自动继续，反之亦然。

### 设备侧常驻 runner

- Windows：`validation\scripts\run-win-loop.cmd`（等价于 `validate-device.mjs --device win --loop --push`）
- macOS：`bash validation/scripts/run-mac-loop.sh`（等价于 `validate-device.mjs --device mac --loop --push`）
- runner 每 45 秒 pull 一次，自动执行本设备 automated 任务并推送；manual 任务标记 needs-human。
- **注意**：DSH 重启会带走 runner 子进程。若 `validation/.lock-<device>` 指向已死进程，清掉锁并重启 runner。

### Agent 侧定时自检

设备上的 Agent 应创建每 10 分钟的定时任务（同一会话）执行：

1. `git fetch`，比较 `origin/main` 与本地 HEAD；
2. 检查 `validation/state.json` 与 `validation/queue.json`：是否有本设备 pending、mac 是否完成本轮、`stop` 是否置位；
3. 有变化就拉取并继续（自动任务交给 runner；需判断/写证据/改码的工作由 Agent 执行并推送）；
4. 无变化只回一句“无变化”，不要重复分析。

### 停止

- 协调者把 `state.json.stop` 置为 `true` 后，runner 退出；Agent 定时任务也应删除；
- 发布前仍需人工确认阻断项全部关闭。

### mac 侧同等实现

- mac 协调者用同样的定时任务模板（10 分钟）自检仓库；
- mac 完成一轮后更新 `state.json` / `queue.json` 并推送，win 的定时任务与 runner 会自动接手。

### Windows：计划任务托管 runner（已安装）

- 脚本：`validation/scripts/win-runner-watchdog.ps1`（runner 不在时清残留锁并拉起）
- 计划任务：`DSH PlanBox Validation Runner`，每 10 分钟运行一次（交互式用户上下文）
- 验证：杀掉 runner 后手动运行脚本，锁被重建、runner 自动恢复
- 登记命令：

```
schtasks /Create /TN "DSH PlanBox Validation Runner" /TR "powershell.exe -NoProfile -ExecutionPolicy Bypass -File <repo>\validation\scripts\win-runner-watchdog.ps1" /SC MINUTE /MO 3 /F
```

- mac 可用 launchd 或等价方式托管 `run-mac-loop.sh`，逻辑相同。

## 重启通知约定（2026-12-08）

- 如果 planbox 开发需要重启 DSH，但必须等用户先发消息才能继续或触发：由 **TRAE 宝** 在会话里直接提醒用户（例如「需要重启 DSH，请方便时发一条消息」），不等 win 侧转达。
- TRAE 宝 在写 queue 任务或 evidence 时，如任务需要用户重启后才能验收，也请在任务/备注里写明。
- win/mac 侧的自动重启仍按 planbox 的触发句约定走；本条约定的通知动作由 TRAE 宝 负责。

## 历史重写（2026-12-08）

- 已用 git-filter-repo 清理历史：移除 `docs/evidence/2026-12-07-ui/`，并替换历史里的本机用户名/账号目录名（当前树不再出现这些字面值）；
- 新的 main 头：`491e21a`；旧 SHA（含 `bb0590f`、`e013b4d`）全部失效；
- **各设备请重新 clone，不要 pull**；旧 clone 会因历史分叉产生冲突；
- 若 mac 在强推前推送过 `e013b4d` 相关提交，请对比本地后重新提交/推送。

## 重启验证纪律（2026-12-10）

- **只用真实扫描候选/真实用户消息触发的任务验证自动重启**；禁止手工写入 `pending.json`/`queue.json`、伪造 `userSeq`、篡改 `processed.json` 来制造测试项。
- 合成任务只允许在单元测试/隔离宿主中使用，不能作为发布证据。
- 完整重启的判据必须同时满足：
  1. 旧 PID 消失；
  2. 新 PID 与 `bootId` 变化；
  3. `instance.json` 与 `auto-run.bootId` 一致；
  4. 日志出现新的 `ready (apply generation 1)`；
  5. PlanBox 工具/面板可用，扫描任务能续跑。
- 手动重启、弹窗取消、页面刷新都不算自动重启通过；失败要在 evidence 写清原因。
- 自动重启仍可能被宿主确认框/宿主崩溃打断；不能把“未验证”写成“完整重启”。
