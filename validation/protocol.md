# 双设备协同验证协议

仓库是唯一消息总线。每个设备只写自己的结果文件，协调者（mac）负责读结果、改代码、写下一轮任务。

## 目录

- `state.json`：轮次、基线 commit、是否停止、当前阻断摘要。
- `queue.json`：本轮任务；任务 `device` 为 `mac` 或 `win`。
- `results/<device>.json`：设备写入；只由该设备提交，避免冲突。
- `evidence/<round>/<device>.md`：可读摘要；不含 token/cookie/原始截图。

## 循环

1. 协调者更新 `queue.json` 与 `state.json`，推送到 `main`；
2. 设备按需运行 `validate-device.mjs --device <id> --no-push`（单次执行，不轮询）；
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
node validation\scripts\validate-device.mjs --device win --no-push
```

需要提交结果时加 `--push`；不再使用 `--loop`。

## 无人值守轮询（2026-12-10 已停用）

- 双设备自动轮询已取消：不再保留 45 秒 runner、10 分钟 Agent 自检，也不再托管计划任务；
- 验证改为按需单次执行：`node validation/scripts/validate-device.mjs --device <win|mac> --no-push`（需要提交结果时加 `--push`）；
- 已删除 `run-win-loop.cmd`、`run-mac-loop.sh`、`win-runner-watchdog.ps1` 与 `validation/prompts/win-loop.md`；
- Windows 上若仍看到 `DSH PlanBox Validation Runner` 计划任务，用管理员权限执行：
  `schtasks /delete /TN "DSH PlanBox Validation Runner" /F`；
- macOS 侧请同时移除 launchd/cron 里对应的 loop 任务。

## 重启通知约定（2026-12-08）

- 如果 planbox 开发需要重启 DSH，但必须等用户先发消息才能继续或触发：由 **TRAE 宝** 在会话里直接提醒用户（例如「需要重启 DSH，请方便时发一条消息」），不等 win 侧转达。
- TRAE 宝 在写 queue 任务或 evidence 时，如任务需要用户重启后才能验收，也请在任务/备注里写明。
- win/mac 侧的自动重启仍按 planbox 的触发句约定走；本条约定的通知动作由 TRAE 宝 负责。

## 历史重写（2026-12-13 完成）

- 2026-12-08 的记录不实：`491e21a` 只是普通 state.json 提交，那次重写从未推送（产物遗留在旧机 `F:\AI\备份\planbox-rewrite-20261208.git`）。
- 2026-12-13 用 git-filter-repo 对全史（578 提交、全部分支与标签）执行 PII 清洗并强推 CodeArts：
  - 内容字面值：旧 QQ 号/旧路径前缀→`[redacted]`、旧主机名→`[host]`、旧英文名/旧中文名→`yuzhibindyb`、旧公司邮箱→`yuzhibindyb@users.noreply.github.com`（字面值本身不写入仓库，清洗明细见 `validation/evidence/round-4/history-rewrite-2026-12-13.md`）；
  - 元数据：作者/提交者姓名与邮箱、注释标签 tagger 全部替换为 `yuzhibindyb <yuzhibindyb@users.noreply.github.com>`（391 个 QQ 邮箱、187 个公司域邮箱清除）；
  - 验证：`git log --all -S` 对全部字面值为 0，元数据无残留，提交数 578 不变，tip 树差异仅 LICENSE/NOTICE/ORIGIN.md/RELEASE.md/market/index.json/package.json 各 1 行。
- 新 SHA：main 重写基线 `2aabbf1`、0.9.0 `3d32449`、功能分支 0.9.1（原 0.9.2 `8fb4f72` 更名，最新 `783bc00`）、v0.8.6 `7ab53ee`、v0.8.7 `8d153a8`、v0.9.0 `2d76f6b`；旧 SHA（`dd778e6`、`c95e6c1`、`033474b`、`31ea638`、`491e21a` 等）在 CodeArts 全部失效。原 docs-only `v0.9.1` 标签（`640264a`）已于 2026-12-14 删除，功能版 0.9.1 发布时重打。
- 第二遍重写（同日）：清理证据文档旧版本自伤与 v0.9.1 标签树残留字面量；重写基线未变，main 后续提交按新历史重链。
- **GitHub 公开镜像（LukeYzb/dsh-planbox-dyb）尚未重写**：B-PII 在 GitHub 侧仍存在，待凭证同步强推后关闭。
- **各设备请重新 clone，不要 pull**。备份：`E:\AI\planbox-backup-20261213-141544.bundle` 与原始镜像 `E:\AI\planbox-mirror-20261213-141544`。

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


## round 4：mac 复验最新 HEAD（5a57e89）

由 mac 设备在最新 `main`（5a57e89）上完成，覆盖：

1. `npm test` 296 项全绿；
2. Desktop 桥能力探测：
   - ≥0.2.3-alpha.3：`restartHarness` 存在，桥 ack 生效，自动重启成功；
   - 0.2.2-rc.x：`hasBridge=false`，90 秒内收到「请手动重启」消息 + 面板提示，`restartItems` 保留，手动重启后 boot 续跑一次；
3. `active write handle` 瞬时锁：退避重试、`status=retry`、不丢任务；
4. 角标：不开面板 15 秒内更新；
5. 回环防护：非 loopback Origin 的写操作返回 403；
6. 取消语义：`[PlanBox]` 自动消息不撤销，真人消息撤销。

证据写入 `validation/evidence/round-4/mac.md`，只写本设备结果；通过后由协调者在 `state.json` 关闭对应 blocker。
