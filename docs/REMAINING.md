# 0.9.0 发布后剩余任务

> **历史归档（2026-12-23）**：以下为 0.9.2 时期的剩余任务清单，不再代表当前状态。当前发布与门禁以 [RELEASE.md](../RELEASE.md) 为准（npm latest 0.9.6；0.9.7 维护补丁准备中）。

> 基线：0.9.2 已发布（npm latest 0.9.2，2026-12-15T08:56:33Z，`gitHead=39b7831`）；测试 **331 项**（243 / 49 / 37 + 2）。
> 七人终审后的状态：代码侧必修项已清，剩余为发布动作、P1 加固与实机证据。

## 已完成（勿再重复）

- N4 队列读失败覆盖、N5 在飞写盘、B5-R1 跨会话过滤、B4 加入反馈、N6 播报；
- 预算跨 boot、桥 `via`、竞态用例；
- `prompt` ≤4000 / `note` ≤2000 / 队列 ≤200；
- `clearStaleBridge` 清 `pendingFingerprint`；
- 脱敏补 `dsh-auth-*` Cookie 与 `user:pass@`；
- 证据包 SHA256 改为可校验格式（`relaunch.tail.log` 缺失已注明）。

## 发布动作（已完成 / 待同步）

- [x] `npm publish 0.9.0`（2026-12-10T09:01:06Z，latest=0.9.0）
- [x] 推送公开 GitHub / 仓库 README 与 6 张新截图（旧竖版截图已删除）
- [x] 用 npm 真实时间回填 `market/index.json` 的 `publishTimestamp`（0.9.0 = 1796893266）
- [x] 市场 PR `awesome-dsh-plugin#22216` 已合并
- [x] 打 `v0.9.0` tag / GitHub Release 已公开

## 发布后同步项

- [ ] dshmarket 目录仍列 0.8.7，等平台重建
- [x] npm 页面已随 0.9.1 发布刷新（2026-12-14T10:01:40Z）；0.9.2 发布后会再刷一次
- [x] GitHub / CodeArts About 中英文案已粘贴（2026-12-15，用户确认）

## Windows 复验清单

### 0.9.1 复验（已完成，历史）

- [x] 环境：Windows 10 + DSH Desktop 0.15.0（profile `desktop`）；commit 记录 `e594101`。
- [x] 同步：HEAD 与仓库一致（main `1d83fc1`，本地=origin）。
- [x] 测试：0.9.1 基线 306 项（宿主 222=220+2 跳过、客户端 45、生命周期 37+2）；`node --check` 通过。
- [x] 安装/升级：`install-target.ps1` 隔离执行通过（junction + sha256）；修复了 `apply-profile.mjs` 的 `linkSpec` 作用域 bug（见 win.md）。
- [x] UI 冒烟：打开面板、开关确认/取消、设置正则 textarea 保存与非法正则提示、取消倒计时、旧标签页提示「切回 DSH 窗口」（`validation/state.json` 的 Desktop UI 项）。
- [x] 自动链路：回合结束 → 1 分钟倒计时 → 自动重启 → boot 续跑 `resumed=1`（`docs/evidence/2026-12-14-auto-restart-e2e/`）；「取消」压住该批（`docs/evidence/2026-12-14-cancel-keeps-items/`）。

### 0.9.2 复验（Windows + Mac 实机结果已回填，`validation/state.json` `headCommit=c40aa4f`）

- [x] 0.9.2 最终代码桌面桥 E2E（含取消一次）与多轮浸泡（5 条真人轮次 + 3 条提示 + 1 条续跑，回复全部正常显示）——证据 §1/§2/§5；
- [ ] 正常顺序（`user/message` 先到）下角标 ≤1 秒 —— 该事件本窗口未投递，仅单测覆盖；
- [x] >3 秒长回合助手触发发现 —— 证据 §3/§4；
- [x] Mac 网页端验证：用户 2026-12-15 确认无误；
- [x] 干净 profile 安装 0.9.2 包 + 3 次启动（独立 DSH_HOME、`--port 0`，无 import/启动错误）；「1 回合」在无 UI 的 headless profile 不可行（插件要求 connection/sessionController），记为未覆盖。证据 `docs/evidence/2026-12-15-0.9.2-release-gates/README.md`
- [ ] 手动重启：Windows 无 `SIGUSR2`，不会发「重启中」提示，属已知差异。
- [x] 证据回填：commit、测试数、日志路径已写入 `RELEASE.md` 与 `docs/evidence/2026-12-14-*`。

## P1 收尾

- [x] 关键词正则模式：拒绝嵌套量词/反向引用，保存时直接 400 拒绝（`isSafeRegexSource`）
- [x] ~~允许重启授权词~~ 已由「开关 + 每轮用户发言最多一次」取代（最新设计）
- [x] 倒计时绑定进程代际（`restartBootId`），新进程取消并提示
- [x] 零宽标记容错（尾部空白/JSON 往返）
- [x] 材料：mockup 设置页改正则 textarea，9 张截图重渲（`uiCommit ee18df8`）
- [x] i18n：工具/API 文案双语，会话前缀改为中性的 `[PlanBox]`

- [x] 正则错误本地化 + 客户端预检、徽标 aria-label、Desktop 桥拾取与 90 秒看门狗、S4/S14/S15
- [x] 实机走查（2026-12-07，CDP + 识图）：面板/设置/Add plan task/详情/建议/忽略+撤回/开关确认/倒计时取消/失败确认/Tab/Esc 通过；发现并修复重复「返回」与排除词裁切
- [ ] 浅色主题未覆盖：DSH 当前为显式深色，需改 DSH 外观设置才能验证
- [x] 倒计时去重：面板内只显示剩余时间，操作统一由顶部 overlay 提供
- [x] Windows 对最新代码复验（开关语义、正则关键词、倒计时定时器、取消文案）
- [x] Windows `icacls` 记录数据目录权限（见 OPERATIONS 的 ACL 实测记录）
- [x] 徽标 `aria-label` 带数量；overlay 轮询在关闭时降频（改为桥拾取 5 秒 + 隐藏时暂停）
- [ ] `relaunch.tail.log` 证据缺失（无法恢复，仅保留说明）

- [x] 倒计时跨进程问题：绑定 `restartBootId`，同进程重载恢复，新进程取消并提示。

## i18n / 兼容性

- 已收口：客户端中/英词表齐全；工具参数、API、续跑提示、列表标签均双语；会话前缀 `[PlanBox]`；
- DSH locale 回退链末端是 `en`，未注册语言回退英文；
- Windows Desktop 待实机复验当前 HEAD（用户侧执行）；
- macOS Desktop 未验证；Linux/iOS 不支持；
- 已知接受：助手扫描讨论文本可能误触发，由“每轮用户发言最多一次”兜底。

## 已判误报 / 不阻断

- B1 `engines.dsh`：DSH 用 `includePrerelease:true`，`0.2.3-alpha.3` 实际通过，**不改**；
- B2 安装/升级：用户 npm 路径与 Desktop 已在隔离环境实测；`install-target.ps1`/`apply-profile.mjs` 不在发布包内；
- `apply-profile.mjs` 非原子：真缺陷但不随包；
- B4-ARIA 嵌套按钮：0.8.7 起存在，列入 P1 优化；
- `NOTICE` 未入包、费用/追加确认客户端测试缺口、CI：已接受不阻断。

## 同步说明

- CodeArts `origin/main` 与公开 GitHub `main` / `0.9.1` 均已同步到 `17733ba`。
- `~/.dsh/planbox` 队列为本地状态，不随仓库同步。

## client.js 拆分方式

- DSH 客户端以单脚本执行 client.js（测试与运行时都是 new Function），不能用 ESM import；
- 源码拆为 src/client/*.js 四段，scripts/build-client.mjs 拼接为 client.js（pretest 自动执行）；
- 修改 UI 请改 src/client/ 下的片段，不要直接改产物。

## 重启操作约定（2026-12-07）

- 禁止用直接写 desktopBridge 的方式强制重启：该路径曾导致旧实例/旧窗口残留；
- 需要重启时只走一条路径：倒计时到点执行；倒计时期间用户继续发言即撤销；
- 重启后应只有一个实例：进程启动时间应集中在一组（可用 Get-Process 核对）。
