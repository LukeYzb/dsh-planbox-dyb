# 0.9.4 发布门禁（2026-12-17）

> 更新（2026-12-18）：GitHub Release `v0.9.4` 已补建；下文“待用户创建/待补”均为发布当时记录。`autoResume` 由用户保持开启，不再作为待办（2026-12-23）。

分支：`0.9.4`（从 `main` 的 `9ef1bb3` 分出）；本文件记录 0.9.4 发布前的自动化门禁。
证据运行时工作区在 `0.9.4` 分支上、`main` 待合并（发布后 fast-forward 合并 `main`）。

## 1. 代码与测试

- `node scripts/build-client.mjs` → `client.js` 与 4 个片段一致（012·…；`CLIENT_VERSION = 0.9.4`，`package.json` = 0.9.4）；
- `DSH_PLANBOX_DISABLE_RELAUNCH=1 npm test`：**361** 项全过
  - 宿主 268 = 266 通过 + 2 项 Windows POSIX 权限用例跳过
  - 客户端 52
  - 生命周期 39
  - 生命周期客户端 2
- `npm run ci`：提交后复跑通过（`[ci] OK：测试通过，client.js 与片段一致。`）。

## 2. 打包

`npm pack`（0.9.4）：35 文件 / **1,080,378 B packed** / 1,594,955 B unpacked /
shasum `65b48e9ef5d3403da02155d5c5dc1594c0fb14c4`。

### 发布（2026-12-17）

- `npm publish --registry https://registry.npmjs.org --access public` 成功：`dsh-planbox-dyb@0.9.4`，
  `publishTimestamp=1797479540`（`2026-12-17T03:52:20.510Z`），`gitHead=8f54afa…`，
  `shasum=65b48e9e…`，35 文件 / 1,080,378 B packed / 1,594,955 B unpacked，`dist-tags.latest=0.9.4`；
- 标签 `v0.9.4`（annotated）指向 `8f54afa`，已推 CodeArts 与 GitHub；`0.9.4` 分支已 fast-forward 合并 `main`；
- `market/index.json` 已回填 0.9.4 条目（`publishTimestamp=1797479540`）；GitHub Release 需用户在网页创建（无 gh CLI/token）。

## 3. 发布前未覆盖 / 待用户验证（发布后补验见 §5）

- 干净 profile（独立 `DSH_HOME`）tarball 安装 + `dsh web --port 0 --no-open` 启动冒烟：**未跑**；
- Windows 实机 UI 走查（面板、开关、忽略/撤回、倒计时通知）：**未跑**（本次改动含客户端刷新/看门狗/退避，需实机验证）；
- Mac 网页端复核：**未跑**；
- 自动重启 E2E 复验：0.9.3 已通过；0.9.4 只做了单测（流/扫描/安全）与打包，未重跑实机 E2E；
- 发布动作：`npm publish`、`v0.9.4` tag、`market/index.json` 回填已完成；GitHub Release 待用户创建（可用 `docs/release-notes/0.9.4.md` 作为正文）。

## 4. 对应结论

- 自动化门禁（测试 + pack）：通过；实机/跨平台验证：发布后补验见 §5。
- 回滚：`0.9.3`（`v0.9.3` tag）不受影响；0.9.4 仅新增向后兼容的数据字段（`scan-cache` 的 `running`）与更严格的本机校验。

## 5. 发布后补验（2026-12-17 晚，0.9.4 / `8f54afa`）

以下结果来自发布后的实机复验；第 3 节保留发布前的“未覆盖”记录供对照。

- **自动继续真实状态**：新启动宿主加载 0.9.4（分支 `0.9.4` / HEAD `8f54afa`）；`autoResume=true`、`resumed=1`、`failed=0`、`restartAt=0`、`restartItems=[]`；13:52:06 的启动是手动重启，`autoRestarts` 没有新增记录。
- **自动恢复链路（功能层通过）**：真实扫描 0 → 1 → 倒计时 → 到点复核 → 桌面桥接 → 新 boot → `resumed=1` / `failed=0` → 发现项 1 → 0。该样本里旧 host 的 SIGKILL 已确认是 Trae 强制结束造成，不是 PlanBox 缺陷。
- **干净重试**：后续一次重试时本会话仍在运行验证工具（running），触发 5 分钟忙碌超时保护而取消；这是预期保护行为，不是失败。13:52 的启动为手动重启产生，`autoRestarts` 无新增。
- **仍缺的可选样本**：一次排除 Trae 干预、且宿主自身退出码为 0 的完整自动恢复样本（不改变功能通过的结论）。
- **干净 profile**：本地 tarball（0.9.4）在 DSH Desktop 0.15.1 上 3 次启动均通过。
- **Mac 网页端**：推送流、bridge-ping、无轮询通过；**Mac 插件 UI** 经用户确认无误；2026-12-17 晚 Mac 设备再次验证通过（用户确认）。
- **Mac 宿主已知 DSH 错误**：最新 0.15.1 / DSH 0.2.3-alpha.4 下仍有 `api/changes.summary` 404 与 React error #185；不属于 PlanBox 路由或逻辑。
- **自动化门禁**：测试 361 项 + `npm run ci` 通过（见 §1）。
- **仍缺 / 待办（发布时记录）**：Windows 0.9.4 实机 UI 走查记录仍缺（发布前未覆盖）；Windows 工作区打包的 CRLF 差异（`scripts/planbox-supervise.sh` 在 POSIX 有隐患，0.9.3 也有）不回改已发布的 0.9.4，已在 `main`（0.9.5-dev）修复：`.gitattributes` 固定打包文本文件为 LF，新增 `scripts/verify-pack-eol.mjs` 守卫并接入 `prepack` / `ci`（详见 CHANGELOG `[0.9.5-dev]`）。
- **结论**：0.9.4 自动化门禁、干净 profile、Mac Web/UI 与自动恢复功能链路通过；历史剩余项为 Windows UI 记录、可选干净 E2E 样本与留到 0.9.5 的换行打包修复。

## 6. Windows 0.9.4 实机 UI 走查清单（待补，2026-12-17）

在加载 0.9.4（`8f54afa`）的 Windows Desktop 宿主上逐项确认后勾选：

- [ ] 控制台/日志显示 `[planbox-dyb] client v0.9.4`；侧栏底部出现「计划箱」入口；
- [ ] 面板按会话分组展示手动 / 发现 / 中断，按回合从旧到新；行的详情、锚点与「缺失」标记正常；
- [ ] 手动 / 发现 / 中断任务顶部备注框可编辑、失焦或 Enter 保存；空备注显示默认介绍；
- [ ] 单条忽略、全部忽略后底部「撤回」可恢复（最多 100 步）；
- [ ] 设置里关键词/排除词保存成功；无效正则在保存时提示；
- [ ] 「自动继续」开关文案、确认弹窗与关闭后的状态正常；
- [ ] 倒计时：`chatNotice=true` 时发会话提示，`chatNotice=false`（0.9.4 为 DSH 判断问答卡）时能弹出并可取消/确认；到点或确认后自动重启并续跑；
- [ ] 已知 DSH 官方报错（`api/changes.summary` 404、React #185）可与 PlanBox 报错区分；无 PlanBox 自身异常。

走查完成后把日期、宿主版本（DSH Desktop / 内置 DSH 版本）、commit 与结果补到本节，并去掉“待补”。
