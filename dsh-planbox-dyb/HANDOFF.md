# dsh-planbox-dyb 接手说明

> 当前分支快照，给新设备上的 DSH agent。完整接入步骤以 [../NEW-DEVICE.md](../NEW-DEVICE.md) 为准。

## 分支同步

```bash
# 唯一长期分支（开发/验证/发布同一条线）
git fetch origin
git switch main
git pull --ff-only

# 功能改动：短命分支 -> 测试 -> 合回 main
git switch -c feat/<主题>
# ... 修改并跑 npm test ...
git switch main
git merge --no-ff feat/<主题>
git push origin main
```

## 快照信息

- 插件：`dsh-planbox-dyb` 0.9.0（`main`；npm latest 仍为 0.8.7；MIT）
- 分支：只保留 `main`（开发/验证/发布同一条线）；旧分支已删除，历史在 `archive/*` tag
- 验证环境：Windows 宿主 174 通过 + 2 项 POSIX 跳过（共 176）、客户端 43 通过、生命周期 36 + 2 通过；Mac 网页端由用户确认，macOS 宿主未验证
- 测试：`npm test`（宿主 176、客户端 43、生命周期 36 + 2，共 257；2 项按平台跳过）
- 干净 profile：0.8.7 npm 安装与截图资源已验证；0.9.0 发布后复验
- 未包含：`node_modules`、`~/.dsh/profiles`、`~/.dsh/planbox` 数据、会话日志

## 仓库与分支

- CodeArts（IPD 项目 `dsh-planbox-dyb`）：`git@codehub.devcloud.cn-north-4.huaweicloud.com:b4473ce753cd4612a33af528532fd6c3/dsh-planbox-dyb.git`
- 功能走短命 `feat/<主题>` 分支，测试通过后合回 `main`（0.9.0 分支已合并并删除）
- 普通使用/发布取 `main`；验证结果记录到 `RELEASE.md`

## 安装

macOS / Linux：

```bash
git clone --branch main git@codehub.devcloud.cn-north-4.huaweicloud.com:b4473ce753cd4612a33af528532fd6c3/dsh-planbox-dyb.git
cd dsh-planbox-dyb
node dsh-planbox-dyb/apply-profile.mjs "$HOME/.dsh/profiles/web" "$PWD/dsh-planbox-dyb"
```

Windows：

```powershell
powershell -ExecutionPolicy Bypass -File .\dsh-planbox-dyb\install-target.ps1 -ProfileName web
```

`apply-profile.mjs` / `install-target.ps1` 只备份 profile 的 `package.json`、加 `link:` 依赖和 bundle、建 `node_modules` 链接，不碰其它插件。**不要**从旧设备拷 `~/.dsh/profiles`、`~/.dsh/planbox` 或 `~/.dsh/sessions`。

## 验证

```bash
node --check dsh-planbox-dyb/index.js
node --check dsh-planbox-dyb/client.js
node dsh-planbox-dyb/test/host.test.mjs
node dsh-planbox-dyb/test/client.test.mjs
dsh --profile web --dump-config | grep planbox-dyb
```

- 工具 `planbox_list` / `planbox_defer` 可调用；`planbox_resume` 不暴露给模型，恢复只走面板
- UI：侧栏底部时钟入口、每轮回答下「加入计划任务」、面板按会话分组（组内手动/发现/中断混排，回合由旧到新），底部「全部忽略」和「中断恢复」；
- 「建议」填进输入框但不发送；「忽略」移除；异常中断恢复后记录出队（登记项删除，扫描项转忽略）；
- 卸载：`dsh plugin --profile web remove dsh-planbox-dyb`，再确认 `--dump-config` 里没有该条目。

## 已知边界

- 仅支持 Web profile；headless 没有侧栏和面板；
- 任何 JS 改动都要重启 DSH：client bundle 由宿主启动时读入并做 immutable 版本缓存，F5 不够；
- 单次最多扫最近 80 个会话，异常中断默认只回溯 7 天（`DSH_PLANBOX_ABNORMAL_DAYS` 可调）；
- 可与自动续跑类插件共存；已被自动续跑的异常项会从列表消失/恢复时跳过，不会重复发。
- 浏览器接口复用 DSH 鉴权：无 token 请求返回 401；端口对外暴露时 `/api/planbox/resume` 仍是可写入口，不能裸露公网；
- 系统提示默认注入 `planbox-dyb:policy`，可用 `config.json` 的 `injectPolicy` 关闭（重启生效，暂无 UI 开关）。
- 剩余任务与验收命令：见 `docs/REMAINING.md`（随仓库同步）
