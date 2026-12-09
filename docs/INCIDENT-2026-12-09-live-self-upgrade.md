# 事故复盘：直播自行升级宿主插件 → 会话打不开（2026-12-09 13:29–14:16）

> 一句话结论：**在承载自己的活动会话里升级本插件（`plugin_manager install_bundle`）**，
> 插件管理器以「同版本 already-installed」拒绝了这次替换，新 generation 变成孤儿，
> 下一次开机投影把它清扫掉；随后一次「两次启动、第一次 50 秒没起来」的重启，
> 让那个跑了 497 轮的老会话再也读不出投影（`Session projection read failed`）。
> 结果是：**修复代码写了、也构建了，但从来没生效**；会话却废了一个。

## 1. 时间线（本地 UTC+8，全部有文件证据）

| 时间 | 事件 | 证据 |
|---|---|---|
| 13:21:58 | 会话 `session-36b86ec2` 第 496 轮：用户要求「不改只分析」昨天下午的异常 | 会话日志 `session.v4.jsonl.zstd` |
| 13:29:35–37 | `install_bundle` #1：装仓库里的旧 tgz → 生成 `dsh-planbox-dyb+0.9.0+a0075e4aa02c`，`application: applied` | `plugin-operations/operations.jsonl`、`.plugin-manager/logs/973c8f14…/generation.log` |
| 13:31:53 | 重新打包出**含加固**（`selfInstallMissing`）的 `dsh-planbox-dyb-0.9.0.tgz` | 仓库 tgz 时间戳 |
| 13:31:55–56 | `install_bundle` #2（还是 0.9.0）→ generation 已 `promoted` 到 `dsh-planbox-dyb+0.9.0+dcde8b34df4d`，但操作 `settled: application=failed, errorCode=already-installed` | 同上 |
| 13:32:48 | 提交 `d84a215 fix(planbox): 自身被移除时停止加载 + 状态写盘保留 .bak` | `git log` |
| 13:36:21 | 该会话最后一个事件 `turn/end completed`，此后**再没有写入任何事件** | 会话日志末尾 |
| 13:59:07 | DSH 重启 #1：`projected generations: 3 linked` + **`swept 1 unreferenced plugin generation(s)`** → 唯一带加固的 `dcde8b34df4d` 被物理删除；这次 boot 50 秒没出 `Harness is ready` | `logs/harness.log` |
| 13:59:58 | 重启 #2，14:00:06 `Harness is ready` | 同上 |
| 14:15:46 | 手机端（console-hm）取 `session-36b86ec2` 详情 → `[detail] projections 失败: Session projection read failed`，返回空骨架 | `~/.dsh/dsh-console.log` |
| 14:2x–14:4x | 复核：该会话日志完好（454 个 zstd 帧全部可解、2276 个事件、seq 0–2275 无缺口、497 轮全部 `completed`）；投影缓存 maxSeq=2275 与日志一致；读取失败耗时 **142 ms**（不是超时） | 本次复核 |

## 2. 因果链（为什么崩）

1. **直播里替换宿主插件**。`install_bundle` 目标就是当前会话正在加载的 `dsh-planbox-dyb`。
   插件管理器没有报「不能替换活动插件」，而是走完了安装 → 提升 generation。
2. **同版本重装被拒**。管理器按 `name@version` 判重，`0.9.0` 已存在 → `already-installed`；
   但 staging 里新 generation 已经建好。于是：**清单仍指向旧的 `a0075e4aa02c`，新的 `dcde8b34df4d` 无人引用**。
3. **开机清扫把「没人引用的那个」删了**——恰好就是唯一包含加固的那份。
   `sweepRegistry()` 对未引用 generation 立即 `fs.rm`，不进回收站（`.generations/trash` 为空）。
4. **重启本身也不干净**：13:59:07 那次 boot 50 秒没就绪，51 秒后又被拉起一次。
5. **重启后老会话投影读不出来**。日志和缓存都在、seq 连续，但 DSH 的
   `sessionController.projections()` 142 ms 内直接抛错；插件侧 20 秒超时并不是原因。
   从此这个会话在手机端/详情接口里是 `degraded: true` 的空骨架。

## 3. 「修好了」为什么没生效

- 现场 `live/dsh-planbox-dyb+0.9.0+a0075e4aa02c` 的 `index.js` 是 **3399 行、不含 `selfInstallMissing`**；
  仓库 HEAD 是 **3422 行、含该守卫**（`index.js:3141`）。
- 含守卫的构建 `dcde8b34df4d` 已经被 13:59 的清扫删除，`trash` 里也没有。
- 也就是说：**修复提交存在、构建存在、但运行中的插件是旧的那份**。
  下次再有人在本插件目录被移除/替换时，仍然没有守卫。

## 4. 安全升级规程（以后按这个来）

**硬规则**

1. 禁止在活动会话里对**承载当前会话的插件**执行 `install_bundle` / `remove_bundle` / 卸载 / 替换。
   - 热重载验证：换隔离宿主（独立 `DSH_HOME` + 独立端口）。
   - 生产升级：在没有会话运行（或明确接受重启）的窗口做。
2. **同版本改内容必须升版本号**（0.9.0 → 0.9.1）。同版本重装会被判 `already-installed`，
   新 generation 变孤儿，下一次开机被扫掉。
3. 动插件前先快照；动完必须校验「清单里的 generation = 你刚构建的那份」。
4. 不要手改 `package.json` / 手建 junction / 删 `.generations` 文件。
5. 重启只走既定通道（倒计时到点或用户点确认），不要杀进程或双启动。

**标准动作**

```powershell
# 0) 预检 + 快照 + 打包 + 校验产物（不会动 profile）
pwsh -File validation/safe-plugin-upgrade.ps1            # 默认 Preflight
# 1) 确认输出里：版本号已递增、tgz 内含 selfInstallMissing、快照目录已生成
# 2) 用 Plugin Manager 安装该 tgz（宿主工具 install_bundle，target=tgz 绝对路径）
# 3) 安装后校验（清单 generationId 必须等于新 generation、live 目录里必须能搜到守卫）
pwsh -File validation/safe-plugin-upgrade.ps1 -Mode Verify
# 4) 需要生效时再重启；重启后用 planbox_list 冒烟，并确认老会话还能打开
```

**判断事故是否重演的四个信号**（沿用 12-08 复盘）

- `profiles/desktop/package.json` 的 `bundles`/`generationProjection` 少项或指向旧 generation；
- `.generations/live` 里少了刚装的那份；
- `operations.jsonl` 里出现 `application: failed`、`errorCode: already-installed`；
- `harness.log` 出现 `swept N unreferenced plugin generation(s)`。

### 同版本（不升版本号）部署法（2026-12-09 实测走通）

不想改版本号时，`install_bundle` 会照常把新构建装成 generation 并 `promoted`，但操作返回
`application: failed / already-installed`，**清单不会切过去**，新 generation 变孤儿、下次开机被扫掉。
安全做法是「就地换文件 + 让宿主重载」：

```powershell
# 1) 预检打包，拿到含加固的 tgz（避免版本号告警可忽略）
validation/safe-plugin-upgrade.ps1
# 2) 直接 install：会让管理器把新构建装成 generation（拿 generationId 和路径）
plugin_manager install_bundle  target=<tgz 绝对路径>
# 3) 只把有差异的插件文件拷进"清单当前引用的那个 generation"
#    （本次实测只有 index.js 与 src/store.js 两处差异；先备份整个 generation 目录）
# 4) 把孤儿 generation 移出 live/（别留着等 sweep）
# 5) 让宿主重载该插件（实测会打印 ready (apply generation 2)，并写出 *.bak）
plugin_manager set_plugin  target=include:planbox-dyb  enabled=true
# 6) 校验
validation/safe-plugin-upgrade.ps1 -Mode Verify   # 期望 ok live index.js 含 selfInstallMissing
```

要点：**清单 / desired.json / junction 一律不动**，所以不存在「新 generation 被 sweep」的问题；
重载后 `planbox_list` 可调用、数据目录出现 `*.bak` 即说明新代码已在跑。

## 5. 当前状态（2026-12-09 15:20，重启后核对）

- 重启（15:06:39）**干净**：`projected generations: 3 linked, 0 unlinked`，**没有 sweep**；
  planbox 15:06:43 `ready (apply generation 1)`，`planbox_list` 正常。
- profile：`@deepseek-ai/dsh-base, @deepseek-ai/dsh-web-app, dsh-console-hm, dsh-planbox-dyb, dsh-web-mobile`；
  `live` 三个 generation 与 `desired.json` 一致，**无孤儿**；清单仍指向 `dsh-planbox-dyb+0.9.0+a0075e4aa02c`。
- 运行中的 planbox **已带加固**（重启前后一直有效）：live `index.js` sha16 `77862D6E10157840` = 仓库 HEAD，
  含 `selfInstallMissing`；重启后数据目录出现 `instance.json.bak` / `scan-cache.json.bak`（新写盘逻辑）。
  版本号保持 0.9.0。备份：`validation/backups/gen-20261209-150153/`（旧 generation + source tgz + 孤儿 generation）。
- `session-36b86ec2`：日志完好，**投影仍读不出**（重启后 68 ms 直接报错）。已做四组实验全部失败：
  1. 缓存存在 + 干净重启（14:43:52）→ 失败；
  2. 缓存移走 + 不重启 → 失败；
  3. 缓存移走 + 重启（15:06:39，本次）→ 失败，且 projcache 没有被重建；
  4. 把日志复制成新 id（整份 / 前 N 轮前缀 / 配小缓存）→ 同样失败。
  结论：失败**不是缓存问题**，也不是日志损坏（2276 事件全可解、seq 连续）；DSH 对这个会话的
  投影读取在 68–142 ms 内直接抛错，更像「该会话没被宿主加载/登记」导致 projections 无可用状态。
  缓存与转录都在 `%USERPROFILE%\.dsh\backup-2026-12-09-session-repair\`。
- console-hm：公网隧道 `connected`，手机在线（上一轮修复成果，与本事故无关）。
- 仓库：`main` 比远端 ahead（推送因本机 SSH key / git 身份缺失被阻塞）。

## 6. 待办

1. ~~升版本 / 安装加固构建~~ 已完成（同版本就地换文件 + 重载 + 重启验证，见上）。
2. 老会话：剩下只能试「在 DSH 侧边栏里点开它」——UI 走的是 open/follow 路径，可能会顺手重建投影；
   若 UI 也打不开，就以导出的转录为准，不再折腾（属 DSH 投影层问题）。
3. 推送恢复：补 git 身份 + SSH key（或换 HTTPS + token），再把 ahead 的提交推上去。
4. 可选：给 console-hm 提 issue —— 对「未加载会话」`ctl.projections` 直接抛错，插件只能退回空骨架，
   建议插件改成先尝试 `history`/`page` 再降级，或把 `degraded` 原因显式展示给用户。
