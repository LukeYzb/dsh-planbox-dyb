# 安装与卸载

## 当前发布状态

**`0.9.6` 已发布（2026-12-18）。** 推荐直接 `dsh plugin add dsh-planbox-dyb`；也支持从 `main` 分支源码 `link:` 安装（开发/离线）。

发布进展见 [RELEASE.md](./RELEASE.md)。

## 前置条件

| 项 | 要求 |
|---|---|
| DSH | `0.2.2-rc.1`（或兼容版本）；developer preview 升级后请重跑测试 |
| Node | ≥ 20（0.9.6 验证环境 Node 20.5 / 24.21） |
| Profile | 已初始化，通常是 `~/.dsh/profiles/web` |
| 运行时 | **仅 Web**；插件注册了侧栏和面板，headless 下没有这些 UI |
| 宿主平台 | Windows 桌面端（已实测）；macOS 宿主 0.9.6 已由用户验证（2026-12-18）；Linux 未验证，不作为支持承诺 |
| 客户端平台 | DSH Web（Windows / macOS 浏览器）；iOS/iPadOS 未实机验证 |
| 网络 | 首次 clone 需要访问 CodeHub；安装本身不需要 registry |

## 安装（npm，推荐）

```powershell
dsh plugin --profile web add dsh-planbox-dyb
```

**DSH Desktop**：用「设置 → 插件」安装/更新；`--profile web` 只适用于 CLI / Web，Desktop 的 `desktop` profile 由应用独占管理，不要对它执行上面的命令。

然后重启 DSH、浏览器 F5。插件没有第三方依赖，不需要编译。

## 源码安装（Windows）

> 开发或 registry 不可达时用这一节；普通安装用上面的 npm 方式。

```powershell
git clone --branch main git@github.com:LukeYzb/dsh-planbox-dyb.git
cd dsh-planbox-dyb
powershell -ExecutionPolicy Bypass -File .\dsh-planbox-dyb\install-target.ps1 -ProfileName web
```

脚本会：

1. 备份 profile 的 `package.json`（`.bak-dsh-planbox-dyb-*`）；
2. 写入 `"dsh-planbox-dyb": "link:<仓库>/dsh-planbox-dyb"`；
3. 加入 `dsh.profile.bundles`；
4. 建立 `node_modules/dsh-planbox-dyb` junction。

只改这一个插件，不碰其它插件。`install-target.ps1` 为 UTF-8 BOM，另存时不要去掉。

## 源码安装（macOS）

```bash
git clone --branch main git@github.com:LukeYzb/dsh-planbox-dyb.git
cd dsh-planbox-dyb
node dsh-planbox-dyb/apply-profile.mjs "$HOME/.dsh/profiles/web" "$PWD/dsh-planbox-dyb"
```

> 统一使用 `main`；不再有设备分支。

## 生效

1. **重启 DSH**（宿主半和 client bundle 在启动时加载）；
2. 浏览器刷新一次（F5）。

只改 `client.js` 也要重启，F5 不够。

## 验证

```powershell
dsh --profile web --dump-config | Select-String planbox-dyb
node dsh-planbox-dyb\test\host.test.mjs
node dsh-planbox-dyb\test\client.test.mjs
```

UI 上应看到：

- 侧栏底部时钟入口，带计划任务数量红点；
- 每轮回答下方「加入计划任务」；
- 面板按会话分组，行标签区分手动 / 发现 / 中断；
- 底部「撤回忽略」「全部忽略」「中断恢复」；右上角齿轮打开关键词设置。

## 升级

```powershell
git pull --rebase
powershell -ExecutionPolicy Bypass -File .\dsh-planbox-dyb\install-target.ps1 -ProfileName web
```

`link:` 安装不需要重新拷贝文件，拉代码后重启 DSH 即可；只有 profile 路径或结构变化时才重跑脚本。

### 同版本重装会被静默拒绝（2026-12-09 实测）

DSH 的 Plugin Manager 按 `name@version` 判重。用**相同版本号**重装一份内容不同的 tgz 时：

1. 新构建其实会装成一个新 generation 并 `promoted`；
2. 但操作返回 `application: failed`、`errorCode: already-installed`，**清单不会切过去**；
3. 新 generation 变成「无人引用」，下一次启动做投影时被 `swept` 物理删除（不进回收站）；
4. 于是运行中的插件仍是旧构建——看起来「升级完成」，实际什么都没生效。

因此：

- **每次代码改动都要升版本号**（例如 `0.9.0` → `0.9.1`）再打包安装；
- 确实不想升版本号时，只走「就地换文件 + 让宿主重载」：把有差异的插件文件拷进**清单当前引用的那个 generation**，再执行
  `plugin_manager set_plugin target=include:planbox-dyb enabled=true`；最后用 `validation/safe-plugin-upgrade.ps1 -Mode Verify`
  确认 live 目录里搜得到 `selfInstallMissing`、且 `plugin-operations/operations.jsonl` 没有新的 `already-installed`；
- **不要**在承载当前会话的实例里对 `dsh-planbox-dyb` 执行 `remove_bundle` / 卸载 / 替换（会让会话永久僵死）；
- 因果链与恢复步骤见 [docs/INCIDENT-2026-12-09-live-self-upgrade.md](./docs/INCIDENT-2026-12-09-live-self-upgrade.md)，自检脚本见 `validation/safe-plugin-upgrade.ps1`。

## 卸载

先备份 profile 的 `package.json`，然后：

1. 从 `dsh.profile.bundles` 移除 `dsh-planbox-dyb`；
2. 从 `dependencies` 移除 `dsh-planbox-dyb`；
3. 删除 `node_modules/dsh-planbox-dyb`（junction/软链）；
4. 重启 DSH，确认侧栏入口、工具和系统提示 section 消失。

数据默认保留在 `~/.dsh/planbox/`。确认不再使用后可删除：

```powershell
Remove-Item "$env:USERPROFILE\.dsh\planbox" -Recurse -Force
```

> 卸载不会自动删除已登记的队列和忽略记录；这是有意的，重装后还能接上。

## 数据位置

| 路径 | 内容 |
|---|---|
| `~/.dsh/planbox/pending.json` | 已登记的计划队列 |
| `~/.dsh/planbox/dismissed.json` | 已忽略的扫描/异常项（会话更新后失效） |
| `~/.dsh/planbox/config.json` | 触发词/排除词设置 |
| `~/.dsh/planbox/undo.json` | 最近 100 步忽略撤回记录 |
| `~/.dsh/planbox/scan-cache.json` | 按会话持久化扫描缓存（可安全删除） |

可用 `DSH_PLANBOX_DIR` 覆盖数据目录；`DSH_PLANBOX_ABNORMAL_DAYS` 控制异常中断回溯天数。

## 常见问题

**`dsh plugin add` 报 registry 不可达**  
先确认网络和 registry 配置；也可以按上面的源码方式安装。当前 npm latest 为 `0.9.9`（倒计时「否」改为取消但保留；宿主提问失败重试与提问监听诊断）。

**profile 里出现两个同名条目 / 链接指向旧目录**  
检查 `dependencies` 和 `node_modules` 是否都指向当前仓库的 `dsh-planbox-dyb/`。旧版本可能指向仓库根目录，重跑安装脚本即可修正。

**Windows 报 `SetNamedSecurityInfoW ... grantWrite`**  
这是 DSH 工作区 ACL 问题，不是插件问题；按 DSH 的 ACL 诊断流程处理。

**重启后 UI 还是旧文案**  
确认 DSH 真的重启了，并且浏览器没有缓存旧 client bundle；看控制台是否有 `[planbox-dyb] client v0.9.6`（应与当前 `package.json` 版本一致）。

**安装后 headless 模式没有面板**  
正常：插件只支持 Web profile。
