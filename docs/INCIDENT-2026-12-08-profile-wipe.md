# 事故复盘：Desktop profile 被重建、插件被清扫（2026-12-08 下午 → 2026-12-09 上午）

> 一句话结论：**在做 B2 热重载验证时，对「正在运行自己的活动会话」执行了 `plugin_manager remove_bundle dsh-planbox-dyb`**，
> 宿主上下文当场被拆（会话永久僵死）；随后的重启让这次「暂存移除」真正落地，
> 之后 Desktop 的「清单按当前启用集合推导 + 未引用 generation 立即清扫」把损失逐轮放大成
> 「插件全消失、工作区索引清空、会话打不开」。

这篇文档是给以后（无论是人还是 AI）看的：**哪些操作绝对不能做、出事时怎么判断、怎么恢复**。

---

## 1. 触发链（本地时间 UTC+8）

| 时间 | 事件 | 证据 |
|---|---|---|
| 12-08 14:05:47 | planbox 扫描命中「重启：需要验证」→ 登记任务并自动重启 | 本节引用的会话日志 |
| 12-08 14:06:56 | 新 boot（`bootId 1096:1796710011049`，`resumed=1`），续跑正常起 | 同上 |
| **12-08 14:07:31** | 模型在**同一个活动会话**里调用 `plugin_manager` → `remove_bundle` → `dsh-planbox-dyb`，返回 `application: applied`、`staged for removal on restart` | 同上 |
| 12-08 14:07:34 | 下一 step 立刻 `turn/end error`：`cannot create effect on inactive context` | 同上 |
| 12-08 14:07-14:46 | turn 559–565 全部在 50–200 ms 内秒失败；会话再没有可用回合 | 同上 |
| 12-08 14:55:05 | 重启后 `.generations/live` 与 `desired.json` 已不含 `dsh-planbox-dyb` → 移除真正生效 | 同上 |
| 12-08 15:00 起 | 旧会话详情打不开：`Session projection read failed` 共 31 次 | 同上 |
| 12-08 15:10 | 复盘提交 `b67da60`（`validation/evidence/round-3/win-crash-2026-12-08.md`） | git log |
| 12-08 16:48:53 | DSH Desktop 重新启动（`logs/harness.log` 从头开始） | `harness.log` |
| **12-08 16:49:04** | 新建 `default-workspace` → `F:\AI\插件开发-判断继续` 工作区与两个会话掉出索引（会话文件仍在盘上） | `storages/workspace.json` 与 `.bak-before-restore-20261208-2235` |
| 12-08 22:35 | 手工重建 `workspace.json` 索引（备份即此刻产生） | 备份文件名 |
| 12-09 00:00–00:01 | 装 `dsh-console-hm 0.8.2` 成功；`dsh-web-mobile 3.2.1` apply **failed** | `plugin-operations/operations.jsonl` |
| 12-09 11:41:16 | 启动日志：`projected generations: 1 linked` → `swept 1 unreferenced plugin generation(s)`（planbox generation 目录被物理删除） | `harness.log` |
| 12-09 12:12:51 | profile 清单再次被重建，bundles 只剩 4 个 | `profiles/desktop/package.json` 创建时间 |
| 12-09 13:29 | 用本地 tgz 重装 `dsh-planbox-dyb+0.9.0+a0075e4aa02c`，热加载生效 | `operations.jsonl`、插件日志 |

## 2. 为什么会一路扩散（读 Desktop 代码得到，不是猜测）

1. **清单按「当前启用集合」推导**
   `syncProfileManifest()` 用启用中的 generation 重写 `dsh.profile.bundles`；
   一个插件只要在某一次同步时不在启用集合里（移除、apply 失败、注册表半写），引用就被永久删除。
2. **清扫没有缓冲**
   `sweepRegistry()` 对清单未引用的 generation 立即 `fs.rm`（不进回收站）；
   投影循环约 **每 5 秒**跑一次（实测 `.generations/.lock` 每 5 秒出现一次）。
3. **缺文件即套最小模板**
   `package.json` 不在时，`initProfile()` 用硬编码 `[dsh-base, dsh-web-app]` 重建，已装插件静默蒸发。
4. **移除自身插件 = 拆自己脚下的地板**
   `remove_bundle` 只是「暂存」，但当前宿主已把该插件的 effect 拆掉；
   于是本会话之后每一次工具调用都在已失效上下文里建 effect → 永久僵死。

## 3. 现场代价

- 写作会话 `session-2782200e…`（565 轮、27.9 MB 日志）**已从磁盘彻底消失**：昨天 15:10 时日志完整（0 损坏帧），今天 `harness/sessions` 与 `storages/session_projcache` 都查不到，只剩复盘文档里的摘要。
- `~/.dsh/planbox` 只剩 `scan-cache.json`：`pending.json` / `auto-run.json` / `config.json` 全部丢失。
- 其它插件（notify-me、trae/qoder connect、agency 等）从 profile 清单消失，其 generation 目录同步被清扫。
- 工作区索引丢失期间，侧栏看不到历史会话（文件还在，索引没了）。

## 4. 判断「是不是同类事故」的四个信号

1. 清单里 bundles 数量突然变少 → 看 `profiles/desktop/package.json` 的 `dsh.profile.bundles`。
2. `.generations/live` 只剩内置/最近装的少数几项 → 已被 sweep。
3. `operations.jsonl` 里**没有** uninstall 记录却少了插件 → 不是用户手动卸载，是清单重建。
4. `harness.log` 出现 `projected generations: N linked` + `swept M unreferenced` → 清扫已发生（不可逆，回收站没有）。

## 5. 硬性禁止（写进规程）

- **禁止在活动会话里对本插件（或任何承载当前会话的插件）执行 `remove_bundle` / 卸载 / 替换**。
  B2 类热重载验证必须换到**隔离宿主**：独立 `DSH_HOME` + 独立端口（见 `validation/protocol.md`）。
- 禁止用「删文件」的方式"恢复"插件状态：`.generations` 一旦被 sweep，目录已不存在。
- 动插件前先快照：`package.json`、`cordis.patch.yml`、`.generations/desired.json`、`node_modules` 链接表。

## 6. 恢复 SOP（已在 12-09 执行一遍）

```powershell
# 1) 快照现状（放到仓库外或 validation/backups，不要放 profile 里）
$stamp = Get-Date -Format 'yyyyMMdd-HHmm'
$dst = "F:\AI\插件开发-判断继续\validation\backups\profile-$stamp"
New-Item -ItemType Directory -Path $dst -Force | Out-Null
Copy-Item "$env:DSH_PROFILE_DIR\package.json"     "$dst\package.json"
Copy-Item "$env:DSH_PROFILE_DIR\cordis.patch.yml" "$dst\cordis.patch.yml"
Copy-Item "$env:DSH_HOME\profiles\.generations\desired.json" "$dst\desired.json"

# 2) 从源码重新打包
cd F:\AI\插件开发-判断继续\dsh-planbox-dyb
npm pack

# 3) 走 Plugin Manager 安装（不要手改 package.json，也不要手建 junction）
#    宿主工具：plugin_manager install_bundle，target = 上面的 tgz 绝对路径

# 4) 验证三件套
#    - profiles/desktop/package.json 的 bundles 里出现 dsh-planbox-dyb
#    - .generations/live 出现 dsh-planbox-dyb+<版本>+<hash>
#    - 宿主工具 planbox_list 可直接调用（说明宿主侧真加载）
```

## 7. 本次已落地的加固（0.9.0）

- `selfInstallMissing()`：`apply()` 一开始先确认自己的安装目录还在；不在就直接返回，
  只打一条 `自身安装目录已不存在（插件正在被移除/替换）` 警告，**不再挂事件与定时器**，
  避免在已失效上下文里继续创建 effect。
- `writeJsonAtomic()`：每次写 `pending.json` / `auto-run.json` / `config.json` 前，
  把上一版复制成 `<文件>.bak`，被误删或写坏时还有一份可捞。
- `docs/INCIDENT-2026-12-08-profile-wipe.md`（本文）+ `CHANGELOG` 记录，防止下次重犯。

## 8. 环境因素（并发但独立，别混为一谈）

这台机器的 **WHEA 可纠正硬件错误**在密集爆发（Intel PCIe Root Port，AER）：

```
11-25: 704   12-06: 366   12-07: 377   12-08: 958   12-09(半天): 407
```

同期还有：12-08 15:58–16:05 `backgroundTaskHost` / `HxTsr` / `SystemSettingsBroker` 连续崩溃、
20:26 意外断电关机、23:42 DSH 渲染进程 `0xC0000005`。

这些会提高「崩溃 + 状态文件损坏」的概率，**但不是本次因果链的原因**——`remove_bundle` 那一步先发生。
硬件侧建议单独做内存/PCIe 诊断，否则任何「状态 + 崩溃」类问题都会反复出现。
