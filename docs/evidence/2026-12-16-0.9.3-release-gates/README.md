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
- **手动 UI 走查（0.9.3）**：用户 2026-12-16 确认无误（面板条目详情、忽略+撤回、设置保存（正则）、角标视觉时延、刷新后 client v0.9.3、无「上一代」提示），见 §8；开关切换日志 `08:21:55Z 自动继续开关：关 → 开`；
- `user/message` 先到路径仍只有单测覆盖（本次窗口 `收到真人发言` 仅 1 次；本次触发检测走 `running=true` 即扫，见 §7）；
- headless 无法跑「1 回合」（插件必需 `connection`/`sessionController`，headless 模板没有）——未覆盖，非失败；
- Linux / iOS 未实机验证；浅色主题未覆盖；
- 自动重启 E2E：已在 0.9.3 复验通过，见 §7；测试后 `config.autoResume` 仍为 `true`，需用户关闭（避免后续自动重启）。

## 6. 发布动作（未做，待确认后执行）

CHANGELOG 把 `[0.9.3-dev]` 定版为 `[0.9.3]`（日期）；补 `RELEASE.md` 0.9.3 小节结果；写 `docs/release-notes/0.9.3.md`；
`git tag v0.9.3` 并推两远端；`npm publish --registry https://registry.npmjs.org --access public`；
`market/index.json` 回填真实 `publishTimestamp`；GitHub Release；`validation/state.json`；dshmarket 目录重建/文案同步。

## 7. 0.9.3 自动重启端到端复验（2026-12-16 16:27–16:29 本地 / 08:27–08:29Z，DSH Desktop 0.15.1 / 0.2.3-alpha.4）

环境：宿主 `bootId=34664:1797408934546`（08:15:39Z 启动；用户先在面板打开「自动继续」：08:21:55Z 日志
`自动继续开关：关 → 开`）。用户发送触发句（`重启：需要验证`，seq=50121）后的完整链路（`harness.log`，UTC）：

```
08:27:35.347  session status running=true
08:27:35.528  扫描：发现项 0 → 1                      ← running=true 后 181 ms 扫描命中（triggerSource=user, userSeq=50121, anchor turn 643）
08:27:49.804  session status running=false
08:27:53.890  tick {"action":"countdown","restartAt":1797409731110,"seconds":60}
08:27:53.892  session status running=true              ← 「将在 1 分钟后自动重启」提示回合
08:28:00.498  session status running=false
08:28:01.818  倒计时进行中，指纹更新为 1-1sh2c32（窗口保留）
08:28:01.820  tick {"action":"countdown","restartAt":1797409731110,"seconds":50}
08:28:51.161  到点复核：无新发言，执行（armed seq=50121）
08:28:51.163  session status running=true              ← 「重启中」提示回合
08:28:51.995  桌面重启延后：仍有活动回合
08:28:53.393  session status running=false
08:28:54.705  tick {"action":"deferred-busy"}          ← 不再重播报/不改指纹
08:28:55.838  wake-window start
08:28:56.383  wake-window ok 543ms
08:28:57.151  Harness process exited (code 0, signal null)
08:28:57.263  desktop: launch requested (startup)
08:29:02.066  持有实例租约 bootId=29944:1797409737350 pid=29944
08:29:02.071  ready (apply generation 1)
08:29:03.236  desktop: Harness is ready
08:29:05.325–08:29:14.410  tick {"action":"boot-in-flight"} ×5
08:29:15.172  session status running=true              ← boot 续跑开始
08:29:15.757  扫描：发现项 1 → 0                        ← 已消费
08:29:16.419  tick {"action":"silence"}
```

`auto-run.json`（新进程）：`status=done`、`resumed=1`、`failed=0`、`bootId=29944:1797409737350`、`ranAt=1797409755192`、
`restartAt=0`、`desktopBridge=0`、`restartBudgetUsed=true`、
`autoRestarts=[{"at":1797409736380,"fingerprint":"1-1sfzgxw","via":"desktop"}]`；
同一 boot 内没有第二次倒计时/重启（无自循环）。

页面/推送流（`plugin.log`）：08:28:56.589 断开 → .602 接入 → .791 断开（旧页面退出）→ 08:29:05.331 接入（新页面，新宿主）；
新宿主 `ready` 后 3 秒内页面已连上推送流，`bridge-ping` 正常。

结论：**0.9.3 自动重启 E2E 通过**（触发扫描 181 ms、倒计时 60 秒、到点复核、活动回合延后 1 次、deferred-busy 不重播报、wake 543 ms、
exit code 0、桌面拉起、新 bootId、boot 续跑 resumed=1、发现项 1→0、无自循环）。

## 8. 手动 UI 走查（用户确认，2026-12-16，Windows 桌面端，client v0.9.3）

用户确认**无误**的项目：

- 面板条目详情；
- 忽略 + 撤回；
- 设置保存（正则）；
- 角标视觉时延（扫描层实测 181 ms，见 §7）；
- 刷新页面后 `[planbox-dyb] client v0.9.3` 显示正常、无「上一代」/旧标签页提示。

页面刷新对应的推送流日志（`plugin.log`）：`08:30:40.974` 断开 → `.982` 接入 → `.992` 断开 → `08:30:41.494` 接入，重连成功。

注：截至 `08:31Z` `config.autoResume` 仍为 `true`（端到端测试后尚未关闭），需用户手动关掉，避免后续回合再触发自动重启。

## 9. Mac 网页端复核（2026-12-16，Mac Desktop 0.15.0 / DSH 0.2.3-alpha.3）

- 启动：PID `89306`，bootId `89306:1797411447514`，16:57:27 启动；PlanBox `ready (apply generation 1)`，HEAD `96261df`（含测试 relaunch 修复）。
- 页面接入：`08:57:31.888Z 页面接入推送流`（重启后 2 秒内）；`08:57:32.345Z bridge-ping visible=true hasBridge=true desktop=true`。
- 刷新/轮询：重启后日志无 `/pending`、`probe GET` 轮询；页面刷新以推送流 `ready`/`changed` 驱动，符合 0.9.3 行为。
- 开关状态：`autoResume=false`，tick 为 `{"action":"disabled"}`，不会触发自动重启。
- **宿主页面错误（非 PlanBox 路由）**：
  - `08:57:35.666Z`：`GET api/changes.summary?...` → HTTP 404（Mac 宿主 0.15.0 / DSH 0.2.3-alpha.3；Windows 验证环境为 0.15.1 / alpha.4）
  - `08:58:48Z` 起：`[session-controller] subscriber failed: React error #185` 反复出现（已知 DSH 官方问题，0.9.3 只保留诊断，不再自动 reload）
  - 本时段未出现 PlanBox `/api/planbox/*` 4xx/5xx。
- 结论：**Mac 网页端 PlanBox 连接/推送流/0.9.3 客户端行为通过**；页面仍记录宿主侧 `changes.summary` 404 与 React #185，不能表述为“页面完全无错误”。视觉点击走查（面板、设置、忽略/撤回）：用户 2026-12-16 确认无误（Mac 视觉走查完成）。

## 10. Windows 341 项复跑

- 2026-12-16（Windows 10 Pro 22H2，DSH Desktop 0.15.1 / DSH 0.2.3-alpha.4，HEAD `01467fd`，含 `96261df` 修复）：
  先 `node scripts/build-client.mjs`，再在 `DSH_PLANBOX_DISABLE_RELAUNCH=1` 下复跑全部测试——
  宿主 252（**250 通过 + 2 项 POSIX 权限用例跳过**）、客户端 50、生命周期 37 + 2，**共 341 项全过**，退出码均为 0；
  测试结束后无残留测试/重启器进程，工作区无新增改动（仅未跟踪 `mockup/`）。真实 `relaunch.log` 未被测试写入。

## 11. 发布后复验（2026-12-17，`main` `7262b85` / npm 0.9.3 / Windows 10 Pro 22H2 / Desktop 0.15.1 / DSH 0.2.3-alpha.4）

- 测试：341 项全过（宿主 252 = 250 通过 + 2 跳过、客户端 50、生命周期 37 + 2）＋ `npm run ci` 通过（`[ci] OK：测试通过，client.js 与片段一致。`）；测试后工作区无改动（仅未跟踪 `mockup/`）。
- 发布物对比：下载 npm registry 的 `dsh-planbox-dyb-0.9.3.tgz`（sha1 `61547a804806e517146eba4986449b69b8a0f657`，与 registry `shasum` 一致）与本地 `npm pack` 产物（在当前仓库 `7262b85`）对比——文件清单均为 35 个且一致；逐文件 SHA-256 对比只有 `market/index.json` 不同（发布后回填了 0.9.3 条目，属预期：包内副本永远漏掉自己这一版），其余 34 个文件完全一致。
- 发布包冒烟：独立 `DSH_HOME` 干净 profile 从 npm 安装 `dsh-planbox-dyb@0.9.3`（profile dep=0.9.3，bundles = dsh-base、dsh-web-app、dsh-planbox-dyb），3 次 `dsh web --port 0 --no-open` 全部 `ready (apply generation 1)`（bootId `16280:1797467717512` / `14284:1797467721495` / `3444:1797467725413`），无报错；临时目录（含临时凭据副本）已删除。
- 运行中宿主（今日 00:03:38Z 启动 `bootId=22684:1797465798169`）：推送流接入/断开日志正常（页面刷新触发），今日日志无 `界面脚本错误（stream）`、无 403/429；日志 96 行，error=3、http=2、focus=55（非 PlanBox 路由/业务）。
- 注意：Windows 上 `config.autoResume` 仍为 `true`（2026-12-16 16:21 开启后未关闭），如需避免意外自动重启请手动关闭。

## 12. 0.9.3 发布后自动重启 E2E 复验（2026-12-17 08:36–08:38 本地 / 00:36–00:38Z；Windows Desktop 0.15.1 / DSH 0.2.3-alpha.4，`main` `e6795ed`）

用户发送触发句「重启验证」（命中关键词 `重启后?[^。；\n]{0,6}(?:继续|验证|复验|检查|测试|核对)`，`triggerSource=user`，`userSeq=50773`）；
`config.autoResume=true`。完整链路（`harness.log`，UTC）：

```
00:36:57.167  session status running=true
00:36:57.324  扫描：发现项 0 → 1                      ← running=true 后 157 ms 扫描命中
00:37:06.272  session status running=false
00:37:07.581  检测到新一轮真人发言（seq=50773），重置重启额度
00:37:07.587  tick {"action":"countdown","restartAt":1797467887482,"seconds":60}
00:37:07.588  session status running=true              ← 「将在 1 分钟后自动重启」提示回合
00:37:09.176  session status running=false
00:37:09.590  倒计时进行中，指纹更新为 1-1uv6teg（窗口保留）
00:38:07.526  到点复核：无新发言，执行（armed seq=50773）
00:38:07.529  session status running=true              ← 「重启中」提示回合
00:38:08.339  桌面重启延后：仍有活动回合
00:38:09.215  session status running=false
00:38:10.526  tick {"action":"deferred-busy"}
00:38:12.156  wake-window start
00:38:12.650  wake-window ok 494ms
00:38:12.831  推送流断开（页面关闭或重连）
00:38:12.834  页面接入推送流
00:38:12.844  推送流断开（页面关闭或重连）
00:38:13.169  Harness process exited (code 0, signal null)
00:38:13.298  desktop: launch requested (startup)
00:38:17.944  持有实例租约 bootId=6044:1797467893361 pid=6044
00:38:17.948  ready (apply generation 1)
00:38:19.088  desktop: Harness is ready
00:38:20.004  页面接入推送流（新宿主，新页面）
00:38:21.097–00:38:27.174  tick {"action":"boot-in-flight"} ×4
00:38:28.975  session status running=true              ← boot 续跑开始
00:38:29.184  tick {"action":"silence"}
00:38:29.539  扫描：发现项 1 → 0                        ← 已消费
```

`auto-run.json`（新进程）：`status=done`、`resumed=1`、`failed=0`、`bootId=6044:1797467893361`、`ranAt=1797467908990`、
`restartAt=0`、`desktopBridge=0`、`restartBudgetUsed=true`、`restartBudgetUserSeq=50773`、
`autoRestarts=[{"at":1797467892652,"fingerprint":"1-1uumxsl","via":"desktop"}]`；无自循环。

另：新进程页面日志 `00:38:27.161Z HTTP 404 GET api/changes.summary?sessionId=…&seq=5`——DSH 宿主侧接口 404（Mac 复核时也出现过），
不属 PlanBox 路由。

结论：**0.9.3 发布版自动重启 E2E 再次通过**（扫描 157 ms、倒计时 60 秒、到点复核、延后 1 次、deferred-busy、wake 494 ms、
exit code 0、桌面拉起、新 bootId、页面推送流重连、boot 续跑 resumed=1、发现项 1→0、无自循环）。
