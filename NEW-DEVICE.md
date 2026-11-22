# 第二台设备接入清单

> 从上到下照着做。默认那台是 **Windows / PowerShell**，macOS、Linux 的差异单独标出。
> 仓库：`git@codehub.devcloud.cn-north-4.huaweicloud.com:b4473ce753cd4612a33af528532fd6c3/dsh-auto-resume-dyb.git`

## 0. 前置检查

| 检查 | 命令（PowerShell） | 期望 |
|---|---|---|
| DSH 可执行 | `dsh --version` | `0.2.2-rc.1`（或兼容版本） |
| Node | `node -v` | ≥ 20（旧设备是 26.13.1） |
| profile 存在 | `Test-Path "$env:USERPROFILE\.dsh\profiles\web\package.json"` | `True`；不是就先启动一次 DSH web 再关掉 |
| git | `git --version` | 任意 2.x |

## 1. 生成 SSH 密钥（**每台机器自己生成，不要拷私钥**）

PowerShell：

```powershell
ssh-keygen -t ed25519 -C "codearts@windows" -f $HOME\.ssh\id_ed25519_codearts
Get-Content $HOME\.ssh\id_ed25519_codearts.pub
```

macOS / Linux：

```bash
ssh-keygen -t ed25519 -C "codearts@mac" -f ~/.ssh/id_ed25519_codearts
cat ~/.ssh/id_ed25519_codearts.pub
```

回车到出现提示符即可（口令可留空）。复制输出的那行 `ssh-ed25519 AAAA...`。

## 2. 公钥加到 CodeArts

代码托管（CodeArts Repo）列表页 → 右上角昵称 → **个人设置 > 代码托管 > SSH 密钥管理** → 添加 SSH 密钥 → 粘贴公钥。

> 同一个账号可以挂多把公钥，第二台设备加自己的那把即可。

## 3. 免 `-i` 推送（推荐）

`$HOME\.ssh\config`（Windows 是 `C:\Users\<你>\.ssh\config`）追加：

```
Host codehub.devcloud.cn-north-4.huaweicloud.com
  HostName codehub.devcloud.cn-north-4.huaweicloud.com
  User git
  IdentityFile ~/.ssh/id_ed25519_codearts
  IdentitiesOnly yes
```

## 4. 克隆

```powershell
cd F:\dev
git clone git@codehub.devcloud.cn-north-4.huaweicloud.com:b4473ce753cd4612a33af528532fd6c3/dsh-auto-resume-dyb.git
cd dsh-auto-resume-dyb
```

首次连接问 `Are you sure you want to continue connecting?` 输 `yes`。

> 路径建议用纯 ASCII（`F:\dev\...`）。中文/空格路径能跑，但后续脚本、HMR 配置容易踩坑。
> **克隆后不要移动/改名这个目录**——profile 里的 `link:` 指向它的绝对路径。

## 5. 装进 profile

```powershell
powershell -ExecutionPolicy Bypass -File .\dsh-auto-resume-dyb\install-target.ps1 -ProfileName web
```

macOS / Linux：

```bash
node dsh-auto-resume-dyb/apply-profile.mjs "$HOME/.dsh/profiles/web" "$PWD/dsh-auto-resume-dyb"
```

脚本只做三件事：备份 profile 的 `package.json` → 加 `link:` 依赖和 bundle → 建 `node_modules` 链接。不碰其它插件。

## 6. 验证（四条全过再动代码）

```powershell
# 1) 配置树里能看到插件
dsh --profile web --dump-config | Select-String auto-resume-dyb

# 2) 宿主测试 34 项
node dsh-auto-resume-dyb\test\host.test.mjs

# 3) 客户端测试 6 项
node dsh-auto-resume-dyb\test\client.test.mjs
```

4）重启 DSH，浏览器 **F5**，确认：侧栏底部时钟图标、回答下方「加入待续任务」、面板三区（已登记 / 异常中断 / 扫描到）。

## 7. 绝对不要做

- ❌ 从旧设备拷 `~\.dsh\profiles`、`~\.dsh\auto-resume`、`~\.dsh\sessions` —— 路径和 session id 都不通用，拷过去只会得到点不开的待续项；
- ❌ 拷私钥文件 —— 每台设备自己生成、各自登记公钥；
- ❌ 把 profile 的 `package.json` / `cordis.patch.yml` 提交进仓库 —— 里面是 `link:` 绝对路径和本机 `hmr.root`；
- ❌ 把 `*.zip` 旧快照提交 —— `.gitignore` 已挡，别手动加回。

## 8. 日常节奏

```powershell
git pull --rebase        # 开工前
# ...改代码...
node dsh-auto-resume-dyb\test\host.test.mjs
node dsh-auto-resume-dyb\test\client.test.mjs
git add -A; git commit -m "..."; git push
```

- 改完 bump `package.json` 的版本（当前 `0.1.3-dev`），同步改 `client.js` 里的 `CLIENT_VERSION`；
- 两台同时改时：`index.js`(1147 行) / `client.js`(804 行) 是一人一块，别交叉改同一段；
- 开分支改，`main` 只收合并请求。

## 9. 本机特有的坑

- `install-target.ps1` 是 UTF-8 **BOM**，用编辑器另存时别去掉，否则 PowerShell 5.1 可能解析失败；
- Windows 上 DSH 偶发 `SetNamedSecurityInfoW ... grantWrite` ACL 授权失败，按 DSH 的 ACL 诊断脚本处理；
- **任何 JS 改动（`index.js` / `client.js`）都要重启 DSH**：client bundle 在宿主启动时读入内存并按内容做 immutable 版本缓存，F5 拿不到新代码。只有给 `hmr.root` 配了源码路径且另起客户端 dev server 时才可能免重启（本机配置，不入库）；
- 别再装自动续跑类插件，两边会在重启后各发一条消息。
