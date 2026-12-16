# 0.9.3 发布门禁实测（2026-12-16，Windows Desktop 0.15.1 / DSH 0.2.3-alpha.4，代码 `d8ea726`）

环境：DSH Desktop 0.15.1（内置 DSH `0.2.3-alpha.4`，Host Runtime.getVersion 确认）、Windows 10 Pro 22H2（19045.6216）、
profile `desktop`（插件经 junction 指向仓库）。本次运行代码为 `main` = `0.9.3` 分支 = `d8ea726`（未发布）。
日志：`%APPDATA%\dsh-desktop\logs\harness.log`（UTC）、`%USERPROFILE%\.dsh\planbox\plugin.log`。

## 1. 打包与测试（`d8ea726`，2026-12-16）

- `npm pack` → `dsh-planbox-dyb-0.9.3.tgz`：**35 文件 / 1,073,620 B packed / 1,570,482 B unpacked**
  （0.9.2 为 35 文件 / 1,065,985 B / 1,545,979 B；增量来自测试与代码）；
- 包内不含 `mockup/`、不含 `CHANGELOG.md` / `HANDOFF.md`（与 0.9.2 一致）；
- `package.json` 与客户端 `CLIENT_VERSION` 均为 `0.9.3`（宿主测试 `package version matches CLIENT_VERSION` 通过）；
- 测试复跑（先 `node scripts/build-client.mjs`，工作区无差异）：**340 项全过**
  （宿主 251 = 249 通过 + 2 项 Windows 跳过的 POSIX 权限用例、客户端 50、生命周期 37 + 2）。

## 2. 干净 profile 安装（独立 `DSH_HOME` + 独立数据目录）

- 隔离目录：`%TEMP%\dsh-planbox-0.9.3-gate\{home,planbox-data}`（全新；临时复制了一份 `.credentials.yaml`，验证后整个目录已删除）；
- 本机 PATH 无 `dsh` 命令，使用 Desktop 内置 CLI（`app.asar/node_modules/@deepseek-ai/dsh/lib/bin.js`）。
  Windows 下直接 `& "DSH Desktop.exe" <asar 内 bin.js>` 不起作用（asar 路径被当作参数报 `Cannot find module 'F:\Program'`），
  本次改用临时包装 `.mjs` 执行 `import(file:///…/app.asar/…/dsh/lib/bin.js).runCli()`，并用 `Start-Process -Wait` 捕获输出；
- `dsh plugin --profile web add <tgz>` 成功：pnpm `+ dsh-planbox-dyb file:…dsh-planbox-dyb-0.9.3.tgz`，
  profile `web` 的 `bundles` = `["@deepseek-ai/dsh-base","@deepseek-ai/dsh-web-app","dsh-planbox-dyb"]`，
  `node_modules/dsh-planbox-dyb/package.json` 存在。

## 3. 干净 profile 3 次启动（`dsh web --port 0 --no-open`）

| # | pid | bootId | 端口 | 关键日志 |
|---|---|---|---|---|
| 1 | 10532 | `10532:1797403987902` | 58124 | 持有实例租约 / 已挂 session/event / host=desktop / ready (apply generation 1) / `dsh web: http://127.0.0.1:58124/?token=…` |
| 2 | 28128 | `28128:1797403992956` | 58129 | 同上（`ready (apply generation 1)` + URL） |
| 3 | 30324 | `30324:1797403997890` | 58134 | 同上（`ready (apply generation 1)` + URL） |

三次都没有 import / 启动错误；验证后逐个结束进程并清理整个临时目录。临时数据目录里生成了 `instance.json` 与 `plugin.log`
（无页面浏览器连接，属正常）。

## 4. 运行中的桌面宿主（不重启，对应 `d8ea726` 的宿主代码）

宿主自 `2026-12-16T03:58:26.632Z` 起 `bootId=23924:1797393501950`（pid 23924），
至 `06:54Z` 日志中未再发生退出/重启（看板日志 `tick` 的 bootId 一直未变）。证据：

- `03:58:26.637Z ready (apply generation 1)`，`03:58:27.771Z Harness is ready`；
- `03:58:28.581Z 页面接入推送流`（新宿主推送流路由生效；日志文案为新版，不再带旧版括号后缀）；
- `plugin.log` 今日共 17 次 `页面接入推送流` / 16 次 `推送流断开`（页面刷新/重连），无推送流报错；无 HTTP 403/429 回环拒绝；
- `bridge-ping` 只随页面刷新/焦点事件出现，无 30 秒周期；
- `#185` 仍在出现（今日 29 次，最后一次 `06:53:03Z`）：DSH 官方 `ui-primitives` Menu effect 问题
  （discussion [#14605](https://github.com/deepseek-ai/deepseek-harness/discussions/14605)），不属 PlanBox；
  PlanBox 的 `client-error` 服务端限流（30 条/10 秒）与 `scrubSecrets` 脱敏由单测覆盖，本次窗口内未触发限流或敏感落盘。

## 5. 未覆盖 / 待办

- **Mac 网页端**：0.9.3 尚未请用户确认（0.9.2 已确认）；
- **手动 UI 走查（0.9.3）**：面板打开/计数、开关语义、角标 ≤1 秒时延、桌面桥 E2E——本次沿用 0.9.2 的实机结果，
  未在 0.9.3 上重跑（`autoResume` 当前为关闭；本窗口只验证了推送流接入/断开与页面报错日志）；
- `user/message` 先到路径仍只有单测覆盖；
- headless 无法跑「1 回合」（插件必需 `connection`/`sessionController`，headless 模板没有）——未覆盖，非失败；
- 自动重启 E2E：0.9.3 未重跑（0.9.2 已通过；0.9.3 对 `writeAutoRun` 仅新增 `onChange` 广播钩子）；
- Linux / iOS 未实机验证；浅色主题未覆盖。

## 6. 发布动作（未做，待确认后执行）

CHANGELOG 把 `[0.9.3-dev]` 定版为 `[0.9.3]`（日期）；补 `RELEASE.md` 0.9.3 小节结果；写 `docs/release-notes/0.9.3.md`；
`git tag v0.9.3` 并推两远端；`npm publish --registry https://registry.npmjs.org --access public`；
`market/index.json` 回填真实 `publishTimestamp`；GitHub Release；`validation/state.json`；dshmarket 目录重建/文案同步。
