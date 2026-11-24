# 安装与卸载

## 当前发布状态

**已发布 npm `0.7.0`（latest）。** 推荐直接 `dsh plugin add dsh-auto-resume-dyb`；也支持从 `publish` 分支源码 `link:` 安装（开发/离线）。

发布进展见 [RELEASE.md](./RELEASE.md)。

## 前置条件

| 项 | 要求 |
|---|---|
| DSH | `0.2.2-rc.1`（或兼容版本）；developer preview 升级后请重跑测试 |
| Node | ≥ 20（当前验证环境 26.13.1） |
| Profile | 已初始化，通常是 `~/.dsh/profiles/web` |
| 运行时 | **仅 Web**；插件注册了侧栏和面板，headless 下没有这些 UI |
| 宿主平台 | Windows / macOS / Linux 均可（Windows 用 PowerShell 脚本，其余用 Node 脚本） |
| 客户端平台 | 任意现代浏览器；iOS / iPadOS Safari 已适配安全区、动态视口高度与触屏点击目标 |
| 网络 | 首次 clone 需要访问 CodeHub；安装本身不需要 registry |

## 安装（npm，推荐）

```powershell
dsh plugin --profile web add dsh-auto-resume-dyb
```

然后重启 DSH、浏览器 F5。插件没有第三方依赖，不需要编译。

## 源码安装（Windows）

> 开发或 registry 不可达时用这一节；普通安装用上面的 npm 方式。

```powershell
git clone --branch publish git@codehub.devcloud.cn-north-4.huaweicloud.com:b4473ce753cd4612a33af528532fd6c3/dsh-auto-resume-dyb.git
cd dsh-auto-resume-dyb
powershell -ExecutionPolicy Bypass -File .\dsh-auto-resume-dyb\install-target.ps1 -ProfileName web
```

脚本会：

1. 备份 profile 的 `package.json`（`.bak-dsh-auto-resume-dyb-*`）；
2. 写入 `"dsh-auto-resume-dyb": "link:<仓库>/dsh-auto-resume-dyb"`；
3. 加入 `dsh.profile.bundles`；
4. 建立 `node_modules/dsh-auto-resume-dyb` junction。

只改这一个插件，不碰其它插件。`install-target.ps1` 为 UTF-8 BOM，另存时不要去掉。

## 源码安装（macOS / Linux）

```bash
git clone --branch publish git@codehub.devcloud.cn-north-4.huaweicloud.com:b4473ce753cd4612a33af528532fd6c3/dsh-auto-resume-dyb.git
cd dsh-auto-resume-dyb
node dsh-auto-resume-dyb/apply-profile.mjs "$HOME/.dsh/profiles/web" "$PWD/dsh-auto-resume-dyb"
```

> Windows 开发分支用 `--branch snbc_win`；发布版本用 `publish`。

## 生效

1. **重启 DSH**（宿主半和 client bundle 在启动时加载）；
2. 浏览器刷新一次（F5）。

只改 `client.js` 也要重启，F5 不够。

## 验证

```powershell
dsh --profile web --dump-config | Select-String auto-resume-dyb
node dsh-auto-resume-dyb\test\host.test.mjs
node dsh-auto-resume-dyb\test\client.test.mjs
```

UI 上应看到：

- 侧栏底部时钟入口，带计划任务数量红点；
- 每轮回答下方「加入计划任务」；
- 面板分区：已登记 / 异常中断 / 扫描到；
- 底部「全部忽略」「恢复中断」。

## 升级

```powershell
git pull --rebase
powershell -ExecutionPolicy Bypass -File .\dsh-auto-resume-dyb\install-target.ps1 -ProfileName web
```

`link:` 安装不需要重新拷贝文件，拉代码后重启 DSH 即可；只有 profile 路径或结构变化时才重跑脚本。

## 卸载

先备份 profile 的 `package.json`，然后：

1. 从 `dsh.profile.bundles` 移除 `dsh-auto-resume-dyb`；
2. 从 `dependencies` 移除 `dsh-auto-resume-dyb`；
3. 删除 `node_modules/dsh-auto-resume-dyb`（junction/软链）；
4. 重启 DSH，确认侧栏入口、工具和系统提示 section 消失。

数据默认保留在 `~/.dsh/auto-resume/`。确认不再使用后可删除：

```powershell
Remove-Item "$env:USERPROFILE\.dsh\auto-resume" -Recurse -Force
```

> 卸载不会自动删除已登记的队列和忽略记录；这是有意的，重装后还能接上。

## 数据位置

| 路径 | 内容 |
|---|---|
| `~/.dsh/auto-resume/pending.json` | 已登记的计划队列 |
| `~/.dsh/auto-resume/dismissed.json` | 已忽略的扫描/异常项（会话更新后失效） |

可用 `DSH_AUTO_RESUME_DIR` 覆盖数据目录；`DSH_AUTO_RESUME_ABNORMAL_DAYS` 控制异常中断回溯天数。

## 常见问题

**`dsh plugin add` 报 registry 不可达**  
本插件目前不发布 npm，直接按上面的源码方式安装；不要依赖 registry。

**profile 里出现两个同名条目 / 链接指向旧目录**  
检查 `dependencies` 和 `node_modules` 是否都指向当前仓库的 `dsh-auto-resume-dyb/`。旧版本可能指向仓库根目录，重跑安装脚本即可修正。

**Windows 报 `SetNamedSecurityInfoW ... grantWrite`**  
这是 DSH 工作区 ACL 问题，不是插件问题；按 DSH 的 ACL 诊断流程处理。

**重启后 UI 还是旧文案**  
确认 DSH 真的重启了，并且浏览器没有缓存旧 client bundle；看控制台是否有 `[auto-resume-dyb] client v0.7.0`。

**安装后 headless 模式没有面板**  
正常：插件只支持 Web profile。
