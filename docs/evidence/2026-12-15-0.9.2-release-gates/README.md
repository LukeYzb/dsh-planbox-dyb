# 0.9.2 发布门禁实测（2026-12-15，Windows Desktop 0.15.0，代码 `c2d388a`）

环境：DSH Desktop 0.15.0（Electron 44.7.0，Node 24.21.0），profile `desktop`，插件经 junction 指向
仓库。本次运行代码为 `c2d388a`；其后只追加了测试与文档（`ec6d428` 等），插件文件未再变化。
日志：`%APPDATA%\dsh-desktop\logs\harness.log`（UTC）、`~/.dsh/planbox/plugin.log`、`auto-run.json`。

## 1. 桥 E2E 正向（含「活动回合存在时延后」）

触发：真人消息「重启验证」（07:28:47.626 `running=true`）→ 强制重扫发现 `扫描：发现项 0 → 1`（0.257 秒）。
该轮 07:28:58.330 `running=false`；07:28:59.682 倒计时 60 秒（`restartAt=1797319799541`，`restartBudgetUserSeq=43733`），
随后用户「停」撤销（见 §2）。之后由助手触发（见 §3）重新起倒计时 60 秒，到点执行：

```
07:31:28.819  到点复核：无新发言，执行（armed seq=43808）
07:31:28.822  session status running=true          ← 「重启中」提示开了回合
07:31:29.652  桌面重启延后：仍有活动回合
07:31:33.486  桌面重启延后：仍有活动回合
07:31:37.108  session status running=false
07:31:37.399  wake-window start
07:31:37.987  wake-window ok 588ms
07:31:38.832  Harness process exited (code 0, signal null)
07:31:38.901  launch requested (startup)            ← 桌面拉起新进程
07:31:43.912  ready (apply generation 1)  bootId=39068:1797319898988 pid=39068
07:31:43–54   tick {"action":"boot-in-flight"} ×4
07:31:56.918  session status running=true           ← 续跑本轮
07:31:56.944  tick {"action":"silence"}
07:31:57.386  扫描：发现项 1 → 0                    ← 已消费
```

`auto-run.json`（重启后）：`status=done`、`resumed=1`、`failed=0`、`ranAt=1797319916935`、
`fingerprint=1-1h4ek0d`、`bridgeAck=1797319897987`、`desktopBridge=0`、`restartAt=0`、`restartItems=0`；
同一 bootId 内没有第二次倒计时、没有自循环。

## 2. 取消

```
07:28:59.682  tick {"action":"countdown","restartAt":1797319799541,"seconds":60}
07:29:28.689  session status running=false
07:29:28.701  running=false 兜底检测到用户已发言，撤掉倒计时
07:29:35.163  清掉倒计时（empty）
```

`auto-run.json`：`restartAt=0`、无重启。本次 `user/message` 事件未投递，撤销走的是
`running=false` 兜底（与 0.9.1 的 `docs/evidence/2026-12-14-cancel-keeps-items` 互补）。

## 3. 角标与长回合

- `running=true` 立即强制重读：`07:28:47.626` → `07:28:47.883 扫描：发现项 0 → 1`（**0.257 秒**）。
- 助手触发经 600ms 延迟扫描发现：`07:30:27.554 running=false` → `07:30:28.225 发现项 0 → 1`（**0.671 秒**），
  粘性项 `userSeq=43808`、`triggerSource=assistant`、turn 573。
- `user/message` 事件在整个窗口只投递 1 次（07:23:02），其余 4 条真人消息未触发该事件；本轮实机覆盖的是
  `running=true` 强制重读与回合结束延迟强制重读两条路径；`user/message` 到达后的强制补扫仅有单测覆盖。

## 4. 助手触发与粘性项

本会话此前有一条**已消费的用户粘性项**。按 0.9.1 起的规则「助手复述触发词不覆盖用户粘性项」（有测试），
助手触发会被遮住；本次为验证助手触发，手工清空了 `~/.dsh/planbox/scan-sticky.json` 的该会话条目
（测试数据；顺带发现用 `Set-Content -Encoding utf8` 写会加 BOM 导致
`scan-sticky.json 解析失败，已备份为 .corrupt-* 并按空数据处理`，插件自动恢复；以后用 UTF-8 无 BOM 写）。
清空后 `07:30:28.225` 的发现项 `triggerSource=assistant`。

## 5. 浸泡

0.9.2 最终代码上的回合：真人消息 5 条（「重启了，都做」「重启验证」「停」「你发一句我看看能不能扫描到」「好」）
+ 3 条插件提示轮（倒计时通知 ×2、「重启中」）+ 1 条续跑轮 = 9 个回合、两个进程实例（pid 17092 / 39068）；
**全部回复正常显示**，未再出现不显示/消失/卡住。

## 6. 干净 profile 安装（独立 DSH_HOME + 独立端口）

本机 PATH 无 `dsh` 命令；使用 Desktop 内置 CLI：
`ELECTRON_RUN_AS_NODE=1 "<DSH Desktop.exe>" "<app.asar>/node_modules/@deepseek-ai/dsh/lib/bin.js"`。
`dsh web` 即 `--profile web`（不能重复传 `--profile web`，否则报 `select a profile only once`）。

- `npm pack` 0.9.2 → `dsh-planbox-dyb-0.9.2.tgz`（35 文件，660,269 B）；
- 隔离目录：`DSH_HOME=<temp>\dsh-planbox-clean-home`（全新）、`DSH_PLANBOX_DIR=<temp>\dsh-planbox-clean-data`；
- `dsh plugin --profile web add <tgz>` → pnpm `+ dsh-planbox-dyb file:…tgz`，profile `web` 的 bundles 变为
  `["@deepseek-ai/dsh-base","@deepseek-ai/dsh-web-app","dsh-planbox-dyb"]`；
- 3 次 `dsh web --port 0 --no-open`（每次随机端口 62600 / 62624 / 62637）：每次都是
  `持有实例租约 bootId=…` + `已挂 session/event 事件总线` + `host=desktop` + `ready (apply generation 1)` +
  `dsh web: http://127.0.0.1:<port>/?token=…`；**无 import/启动错误**；验证后逐个结束进程并清理临时目录
  （含临时复制的 `.credentials.yaml`），真实 `~/.dsh/planbox` 未被触碰；
- 「1 回合」：干净环境无浏览器 UI；改在 `headless` profile 装同一 tgz 跑一回合时，插件因必需服务缺失不激活：

```
dsh: no agent factory registered (load an agent-loop plugin)
dsh: startup failed: 1 required plugin did not activate
Plugins waiting for services (1):
  planbox-dyb (required)  connection, sessionController
```

  说明：插件面向 DSH Web（README 写「DSH Web only；headless 无面板」），headless 模板不含
  `session-controller`/`connection`，**干净 profile 下的「1 回合」在无 UI 条件无法执行**，记为未覆盖；
  安装与 3 次启动本身通过。

## 结论

- 桥 E2E 正向（含活动回合延后、wake 588ms、code 0、新 bootId、`resumed=1`、无自循环）**通过**；
- 取消（`running=false` 兜底撤销）**通过**；
- 角标 ≤1 秒（`running=true` 0.257s / 延迟扫描 0.671s）**通过**，`user/message` 路径仅单测；
- 长回合助手触发发现 **通过**（人工清粘性项后）；
- 浸泡 5 条真人轮次 **通过**（回复全部正常显示）；
- 干净 profile 安装 + 3 次启动 **通过**；「1 回合」无 UI 不可执行（未覆盖，非失败）。

## 7. 桌面重启延后自锁（2026-12-15 15:58，Mac 实机复现，修复见 CHANGELOG）

- 现象：到点后桥反复 `桌面重启延后：仍有活动回合`，插件一轮轮发「重启中 / restarting」；提示本身开回合，助手回复后回合刚结束又来一条提示，永远等不到空闲。用户手动清 `restartAt` / `restartItems` / `desktopBridge` 并标记消费后停下，进程 PID 未换。
- 根因（代码已核）：指纹 `pendingFingerprint` 含会话 `updatedAt`，「重启中」提示开的回合就会让它漂移；延后期间（`deferAt>0`）每次 tick（回合结束三连扫）都重新走 `performAutoRestart`：先把 `requestedFingerprint` 改成漂移值（3 秒重试链判不等而中断），再以新指纹发提示（`announcedRestarting` 按指纹去重 → 当新批次）→ 新回合 → 再延后 → 自锁。
- 修复：tick 见 `deferAt>0` 直接 `deferred-busy`；「重启中」去重键改为按重启轮次（restartItems+restartAt+restartBootId）；清窗口时清 `deferAt`；新增 2 条回归测试（当时总数 329）。

## 8. 自动重启端到端（2026-12-15 16:18–16:19，修复后，`c40aa4f`）

用户消息引用了「重启：需要验证」（`triggerSource=user, userSeq=44659, turn=585`）后，流程自行完成：

```
08:18:13.925  running=false
08:18:15.242  检测到新一轮真人发言（seq=44659），重置重启额度
08:18:15.248  tick {"action":"countdown","restartAt":1797322755137,"seconds":60}
08:18:20.404  倒计时进行中，指纹更新为 1-1darlux（窗口保留）
08:19:15.204  到点复核：无新发言，执行（armed seq=44659）
08:19:15.207  session status running=true            ← 「重启中」提示开回合
08:19:16.034  桌面重启延后：仍有活动回合
08:19:17.005  session status running=false
08:19:18.324  tick {"action":"deferred-busy"}       ← 新守卫：不再重播报/不改指纹
08:19:19.859  wake-window start
08:19:20.364  tick {"action":"deferred-busy"}
08:19:20.422  wake-window ok 562ms
08:19:21.040  Harness process exited (code 0, signal null)
08:19:21.117  launch requested (startup)
08:19:26.048  持有实例租约 bootId=32976:1797322761187 pid=32976
08:19:26.058  ready (apply generation 1)
08:19:30–36    tick boot-in-flight ×4
08:19:37.230  session status running=true            ← 续跑回合
08:19:37.558  扫描：发现项 1 → 0
08:19:38.775  tick {"action":"silence"}
```

`auto-run.json`：`restartAt=0`、`restartItems=[]`、`resumed=1`、`failed=0`、`deferAt=0`、`bridgeAck=1797322760422`。
部署 `index.js` 哈希 `86D71459586A`（`c40aa4f`）。

本轮同时验证了「安装目录内容已更新仍继续自动链路」：倒计时期间进程内是上一版 `index.js`（`6AE734BFC56A`，`cb0315b`），
磁盘已是 `86D71459586A`（`c40aa4f`）—— `selfReplaced()` 为真但 tick 没有跳过，倒计时照常拉起并完成了重启。

另：`08:14:51` 那次「续跑后助手触发被吞」的根因与修复（`c40aa4f` 的 `scanSettled`）见 CHANGELOG；本次重启后续跑回合开始前 `processed.json` 记录 `pendingAt=08:19:37.238, seq=44659`，即该修复要覆盖的同一场景。
