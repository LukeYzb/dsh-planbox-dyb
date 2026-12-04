# 发布说明与检查清单

## 当前状态

**npm latest 仍为 `0.8.7`；`main` 已合入 `0.9.0` 发布候选（未发布），等待 Mac UI 确认后发布。** `snbc_win` 是 0.9.0 Windows 开发/验证分支；`mac` 是 0.9.0-mac 验证分支；`publish` 已删除。

- `private` 已移除，`license`（MIT）、`author`、`repository`（GitHub）、`keywords`、`engines` 已补齐；
- registry 上 `latest = 0.8.7`，tarball 11 个文件、313.2 kB，含 `index.js` / `client.js` / `cordis.patch.yml` / `README.md` / `LICENSE` / `package.json` / `market/index.json` / `screenshots.json` / `assets/screenshots/`；
- 0.8.7 在 Windows 上测试 **55 + 18** 全过；0.8.6 发布版为 55 + 18；0.8.4 发布版为 52 + 18；0.8.3 发布版为 47 + 13；
- 干净 Web profile 用 tarball 安装、`--dump-config`、宿主模块 import、卸载均验证通过；
- 本机隔离 `DSH_HOME` 的空 profile 从 npm registry 安装 `0.8.7`，`--dump-config` 能看到 `planbox-dyb`，并确认截图资源随包安装；
- 平台支持：宿主 Windows / macOS；客户端 DSH Web。Linux 与 iOS/iPadOS 未实机验证，不作为承诺。

## 剩余待办

| 项 | 现状 | 需要 |
|---|---|---|
| 干净 profile 的 UI 冒烟 | Windows 已走查；0.9.0 tarball npm 安装已验证 | DSH 空 profile 最终安装/重启复验 |
| CI | 无 | 用 `npm test`（已包含两套测试）接 GitHub Actions 或等价流水线 |
| 截图 / GIF | 中英各三张 0.9.0 界面示意已加入 | 正式上架前仍建议换真实截图 |
| 行内与详情元信息去重 | 0.9.0 已实现：详情只留精确时间 | 已走查 |
| 关键词/撤回/缓存/跳转 | 0.9.0 已实现；Windows UI 已走查 | 专家最终复核 + macOS 实机验证 |
| 模型恢复入口 | 已移除模型 `planbox_resume`；仅 UI 可恢复 | 无（后续若恢复需审批） |
| 命名空间 | 数据目录 / API / 工具名较通用 | 后续版本建议加 `-dyb` 前缀并迁移 |
| 系统提示开关 | 目前全局注入 | 后续版本可加配置关闭 |

## 代码改动发布门禁

任何功能代码改动，发布前按顺序执行：

1. **专家验收**：先让对应专家审查实现、边界和测试，不以“本机测试过了”替代；
2. **Windows 本机验证**：跑 `node test/host.test.mjs`（当前 114 项，Windows 下 2 项 POSIX 权限测试跳过）和 `node test/client.test.mjs`（当前 31 项），以及 `test/auto-lifecycle*.test.mjs`（19 + 4 项）；
3. **提醒用户做 macOS 实机验证**：Windows 通过后明确提醒，不默认 macOS 已覆盖；
4. macOS 验证结果记录到本文件；未完成前不发布正式版本。

0.8.7 只有文档、截图和版本号变更，不触发此门禁；0.9.0 功能改动必须执行。

## 发布前检查清单

### 包与元数据

- [x] `package.json` 去掉 `"private": true`
- [x] `version` 与 `client.js` 的 `CLIENT_VERSION` 一致（0.9.0）
- [x] 加 `license`、`repository`（含 `directory: "dsh-planbox-dyb"`）、`author`
- [x] 加 `keywords`：`dsh`, `dsh-plugin`, `deepseek-harness`, `plan`, `resume`
- [x] 加 `engines`（Node ≥ 20）
- [x] `files` 包含 `LICENSE` / `README.md`，不包含测试、临时文件
- [x] `npm pack --dry-run` 检查 tarball 内容（0.9.0：14 个文件 / 579.7 kB；0.8.7：313.2 kB）

### 安装与运行

- [x] npm publish `0.8.3`（已发布，2026-11-24）
- [x] npm publish `0.8.4`（latest，2026-11-24；macOS 验证后发布）
- [x] npm publish `0.8.5`（2026-11-25；Windows/macOS 验证后发布）
- [x] npm publish `0.8.6`（latest，2026-12-01；市场分发准备）
- [x] npm publish `0.8.7`（latest，2026-12-04；截图/界面示意与平台文案）
- [x] 在**空 profile** 里安装 tarball（从内置 Web 模板新建空 profile，`dsh plugin add <tgz>`）
- [x] `dsh --profile <name> --dump-config` 能看到 `planbox-dyb`
- [x] 重启 DSH 后侧栏入口、工具、系统提示都在（0.9.0 Windows，2026-12-04）
- [x] 登记 / 异常中断 / 扫描 / 建议 / 中断恢复 / 全部忽略各走一次；设置保存、单条/全部忽略撤回、缺失徽标均已走查
- [x] 0.9.0-mac.1 macOS：**已验证**（工具门禁、权限 0700/0600、面板/详情/回合定位/忽略）
- [ ] 0.9.0-mac.7 macOS 机器侧：**机器侧已验证**（2026-12-04 重启后：工具门禁、新旧目录 0700/0600、测试 114+35，共 168）；**UI 走查待确认**
- [x] 卸载后配置树里的工具、入口、系统提示条目消失（`dsh plugin remove` 后 dump 为 0）
- [x] 数据目录与卸载清理写入文档

### 质量

- [x] `node test/host.test.mjs` 与 `node test/client.test.mjs` 全过（0.9.0：宿主 114 + 客户端 31 + 生命周期 19 + 4，共 168；0.8.7：55 + 18；0.8.5 同为 55 + 18）
- [x] macOS 上 0.7.0 同样 41 + 11 全过（DSH 0.2.2-rc.5 / Node 24.19.0，`node --check` 通过）
- [ ] CI（GitHub Actions 或等价）跑两套测试
- [x] 至少一张面板截图或 GIF（用于 README 和社区目录验证；当前中英各三张，含「加入计划任务」、设置齿轮与撤回忽略）
- [x] 兼容性写清：DSH 版本、Node、仅 Web、iOS 客户端
- [x] 已知限制、与自动续跑插件的兼容性说明写入文档

### 合规与安全

- [x] LICENSE 与第三方许可核对（MIT；仓库只含自有代码，React 等运行时由 DSH 提供，不随包分发）
- [x] 无外部网络请求、无凭据读取、无命令执行（宿主只读写 `~/.dsh/planbox` 与 DSH 会话接口；浏览器只请求本地 `/api/planbox/*`）
- [ ] 0.9.0 自动继续：开关、启动续跑、空闲重启、supervisor/内置重启器实机验证
- [ ] 系统提示注入可配置关闭（当前不可配置，后续版本加）
- [x] 数据文件权限与隐私说明（OPERATIONS「安全与隐私」+「数据」；目录 0700、文件 0600，升级/迁移时 best-effort chmod）
- [x] 模型工具不暴露恢复入口：只注册 `planbox_defer` / `planbox_list`，`planbox_resume` 仅由侧栏 UI 调用

## 0.8.3 Windows 验证记录（已发布）

- `node --check index.js/client.js` 通过；
- 宿主 47 项、客户端 13 项全过；
- tarball：6 个文件、30.0 kB，含 `index.js` / `client.js` / `cordis.patch.yml` / `README.md` / `LICENSE` / `package.json`；
- 隔离 `DSH_HOME` 的 verify profile 从 tarball 安装成功，`--dump-config` 显示 `planbox-dyb`，宿主模块 import 正常；
- 隔离 DSH 实例（127.0.0.1:3097）API 冒烟：无 token 返回 401；带 token 后 `defer → pending → 同会话更新 → dismiss → 空列表` 全部符合预期；
- 包内 README 只保留用户操作说明，无 API/工具/测试/版本号等内部信息。

## 0.8.4 验证记录（已发布）

- `node --check index.js/client.js` 通过；
- 宿主 52 项、客户端 18 项全过；
- tarball：6 个文件、34.3 kB，内容仍只含 `index.js` / `client.js` / `cordis.patch.yml` / `README.md` / `LICENSE` / `package.json`；
- 隔离 `DSH_HOME` 的 verify profile 从 tarball 安装成功，`--dump-config` 显示 `planbox-dyb`，宿主模块 import 正常；
- 包内 README 只保留用户操作说明；
- 新增 `revealTurn` 单元断言：能按 `第 N 轮` / `Turn N` 定位并点击 DSH 回合导航按钮；
- macOS 实机已验证面板分组、详情展开、点击整行跳转与详情按钮交互。

> macOS 实机验证已完成，0.8.4 已发布 npm latest。

## 0.8.5 验证记录（已发布）

- 宿主 55 项、客户端 18 项全过；
- tarball：6 个文件、35.0 kB；
- 新增断言：重启结论间隔 10 字符与反向说法、未收尾回合、损坏数据备份、批量恢复必须显式 `all: true`；
- 0.8.5 tarball 安装、宿主导入与 npm 安装均已验证；macOS 实机面板验证完成。

## 0.8.6 验证记录（已发布）

- 宿主 55 项、客户端 18 项全过；
- tarball：7 个文件、35.0 kB，新增 `market/index.json`；
- `engines.dsh` 为 `>=0.2.2-rc.1 <0.3.0`；
- jsDelivr 索引 `https://cdn.jsdelivr.net/npm/dsh-planbox-dyb@0.8.6/market/index.json` 返回 200，format-1 校验通过；
- 空 profile 从 npm 安装 `0.8.6`、`--dump-config` 显示 `planbox-dyb`；
- 0.8.6 无功能代码变化；macOS 实机验证沿用 0.8.5。

## 0.8.7 发布验证记录

- 宿主 55 项、客户端 18 项全过；
- 仅改文档、平台承诺、版本号；无功能代码变化；
- 平台承诺收敛为 Windows / macOS 宿主 + DSH Web 客户端；Linux / iOS 未验证，不再宣称；
- 三张界面示意已加入 `assets/screenshots/` 与 `screenshots.json`；
- tarball：11 个文件、313.2 kB；
- npm `0.8.7` 已发布为 `latest`（2026-12-04）；dist-tag 已确认；
- 干净安装 `dsh-planbox-dyb@0.8.7` 成功，`screenshots.json` 与详情截图随包安装。

## 0.9.0 发布候选验证记录（未发布）

- 功能：关键词模糊匹配与配置迁移、100 步持久化撤回栈、按会话持久化扫描缓存、`/locate` 跳转预检、缺失徽标、行内与详情元信息去重、重启后续识别；
- 整合：`release/0.9.0` 合并 `snbc_win` 与 `0.9.0-mac.1`–`.7`，保留 Mac 的否定句、权限和徽标修复；
- Windows：宿主 114 通过 + 2 项 POSIX 测试跳过、客户端 31 通过、生命周期 19 + 4 通过；`node --check` 通过；
- macOS：待复跑 93/26 与 UI 走查（历史 mac.7 机器侧为 89/26）；
- 专家评审：首轮 5 位专家 NO-GO；已修复 `/locate` 未知状态、撤回空步、恢复 missing id、缓存刷新、权限与截图缺口；最终候选仍待 Mac UI 和发布前 delta 复核；
- Windows UI 走查通过（2026-12-04）：设置保存、单条/全部忽略撤回、撤回中提示、缺失徽标、无成功提示；
- 安全收口：模型不暴露 `planbox_resume`；启动/迁移时 best-effort 收紧目录与文件权限；旧配置迁移到 `version: 2`；
- tarball 0.9.0：14 个文件、579.7 kB；工作区临时目录干净 `npm install` 成功，版本 0.9.0 且 6 张截图资源存在；DSH 空 profile 最终安装待 Mac UI 前复验；
- 当前截图为 0.9.0 中英各三张示意图（含「加入计划任务」），仍不是真实 UI；市场发布时保留“示意图”标注。

## 建议的 npm 元数据模板

```json
{
  "name": "dsh-planbox-dyb",
  "version": "0.9.0",
  "description": "DSH 计划任务收件箱：重启前登记、重启后审核并恢复中断任务",
  "license": "MIT",
  "author": "yuzhibindyb",
  "repository": {
    "type": "git",
    "url": "git+ssh://git@codehub.devcloud.cn-north-4.huaweicloud.com/b4473ce753cd4612a33af528532fd6c3/dsh-planbox-dyb.git",
    "directory": "dsh-planbox-dyb"
  },
  "keywords": ["dsh", "dsh-plugin", "deepseek-harness", "plan", "resume", "task-inbox", "cross-platform"],
  "engines": { "node": ">=20" }
}
```

发布前请按实际仓库地址与许可调整。

## 打包与发布流程

```powershell
cd <repo>\dsh-planbox-dyb
git switch main
node test/host.test.mjs
node test/client.test.mjs
npm pack --dry-run
npm publish --access public
```

发布后：

1. 打 git tag（如 `v0.9.0`）并推送；
2. 更新 CHANGELOG 的发布日期；
3. 在 README/INSTALL 加 npm 安装方式；
4. 提交社区目录（如 dshbase）并附运行截图/日志；
5. 观察首批安装的兼容性反馈。

## 版本策略

- 语义化版本；破坏性行为变更升 minor（0.x）或 major（1.x）；
- 每次发布更新 `CHANGELOG.md`；
- 不把未验证的 DSH 版本写进 `engines` 的宽范围；
- 发布前确认 `main` 已包含 `release/0.9.0` 的树，且两套测试在 main 上复跑通过。

## 分支与发布

- `main`：发布分支，当前 0.9.0 发布候选（未发布）；Mac UI 通过后从这里打包；
- `snbc_win`：Windows 0.9.0 开发/验证分支；Windows 通过后交 macOS 验证；
- `mac`：0.9.0-mac 验证分支；Mac 拉 `snbc_win` 合并后修改/验证；
- `publish`：已删除，历史保留在 `archive/*` 标签；
- 发布产物只从合并后的 `main` 分支生成。

## 明确不做

- 不在发布前移除 `private` 后直接推 npm 而不做空 profile 验证；
- 不把 profile、会话、队列数据打进包；
- 不把自动续跑逻辑混进本插件（定位是人工审核）。
