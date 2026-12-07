# 0.9.0 剩余任务（发布前）

> 基线：`main` 最新提交；测试 **260 项**（178 / 43 / 37 + 2），npm latest 仍 0.8.7。
> 七人终审后的状态：代码侧必修项已清，剩余为发布动作、P1 加固与实机证据。

## 已完成（勿再重复）

- N4 队列读失败覆盖、N5 在飞写盘、B5-R1 跨会话过滤、B4 加入反馈、N6 播报；
- 预算跨 boot、桥 `via`、竞态用例；
- `prompt` ≤4000 / `note` ≤2000 / 队列 ≤200；
- `clearStaleBridge` 清 `pendingFingerprint`；
- 脱敏补 `dsh-auth-*` Cookie 与 `user:pass@`；
- 证据包 SHA256 改为可校验格式（`relaunch.tail.log` 缺失已注明）。

## P0 发布动作（暂停，解禁后按序）

- [ ] `npm publish 0.9.0`
- [ ] 推送公开 GitHub（仓库与 9 张截图仍旧；远端 0.9.0 分支需删除）
- [ ] 用 npm 真实时间回填 `market/index.json` 的 `publishTimestamp`
- [ ] 市场 PR（icon + 6 张截图已启用）
- [ ] 打 `v0.9.0` tag

## Windows 复验清单（待执行）

- 环境：Windows 10/11 + DSH Desktop（profile `desktop`）；记录 DSH 版本与仓库 commit。
- 同步：`git pull`，确认 `HEAD` 与仓库一致。
- 测试：`cd dsh-planbox-dyb && npm test`，预期 **259 项**（宿主 177 = 176 通过 + 1 跳过、客户端 43、生命周期 37 + 2；Windows 下宿主 175 通过 + 2 项 POSIX 跳过）；`node --check index.js client.js` 通过。
- 安装/升级：用 `install-target.ps1`（支持 `DSH_HOME`），核对安装目录 `index.js` / `client.js` / `scripts` 与 HEAD 的 sha256 一致；记录 `icacls %USERPROFILE%\.dsh\planbox` 输出。
- UI 冒烟：打开面板、开关确认/取消、设置正则 textarea 保存与非法正则提示、取消倒计时、旧标签页提示「切回 DSH 窗口」。
- 自动链路：开启开关 → 空闲 → 1 分钟倒计时 → 自动重启 → boot 续跑 `resumed=1`；再验一次「取消」压住该批。
- 手动重启：Windows 无 `SIGUSR2`，不会发「重启中」提示，属已知差异。
- 证据回填：把 commit、测试数、截图/日志路径写入 `RELEASE.md` 或 `docs/REMAINING.md`。

## P1 收尾

- [x] 关键词正则模式：拒绝嵌套量词/反向引用，保存时直接 400 拒绝（`isSafeRegexSource`）
- [x] ~~允许重启授权词~~ 已由「开关 + 每轮用户发言最多一次」取代（最新设计）
- [x] 倒计时绑定进程代际（`restartBootId`），新进程取消并提示
- [x] 零宽标记容错（尾部空白/JSON 往返）
- [x] 材料：mockup 设置页改正则 textarea，9 张截图重渲（`uiCommit 31f2f78`）
- [x] i18n：工具/API 文案双语，会话前缀改为中性的 `[PlanBox]`

- [x] 正则错误本地化 + 客户端预检、徽标 aria-label、Desktop 桥拾取与 90 秒看门狗、S4/S14/S15
- [x] 实机走查（2026-12-07，CDP + 识图）：面板/设置/Add plan task/详情/建议/忽略+撤回/开关确认/倒计时取消/失败确认/Tab/Esc 通过；发现并修复重复「返回」与排除词裁切
- [ ] 浅色主题未覆盖：DSH 当前为显式深色，需改 DSH 外观设置才能验证
- [ ] 倒计时同时出现在顶部 overlay 与面板内，出现两组 Restart now/Cancel；考虑面板内只显示剩余时间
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

- CodeArts `origin/main` 已同步；公开 GitHub 落后。
- `~/.dsh/planbox` 队列为本地状态，不随仓库同步。

## client.js 拆分方式

- DSH 客户端以单脚本执行 client.js（测试与运行时都是 new Function），不能用 ESM import；
- 源码拆为 src/client/*.js 四段，scripts/build-client.mjs 拼接为 client.js（pretest 自动执行）；
- 修改 UI 请改 src/client/ 下的片段，不要直接改产物。

## 重启操作约定（2026-12-07）

- 禁止用直接写 desktopBridge 的方式强制重启：该路径曾导致旧实例/旧窗口残留；
- 需要重启时只走两条路径：倒计时到点直执，或用户在确认卡片上点「确认」；
- 重启后应只有一个实例：进程启动时间应集中在一组（可用 Get-Process 核对）。
