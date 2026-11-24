# dsh-auto-resume-dyb 接手说明

> 当前分支快照，给新设备上的 DSH agent。完整接入步骤以 [../NEW-DEVICE.md](../NEW-DEVICE.md) 为准。

## 快照信息

- 插件：`dsh-auto-resume-dyb` 0.7.0（发布态，`private` 已移除，MIT）
- 分支：`publish` = `mac`（0.7.0，含「侧栏入口靠右」）；`snbc_win` 仍为 0.6.0
- 验证环境：DSH `0.2.2-rc.5`、Node 24.19.0、macOS 15.6；Windows 侧 0.7.0 同样跑过 41 + 11
- 测试：`node test/host.test.mjs`（41 项）、`node test/client.test.mjs`（11 项）
- 干净 profile：0.7.0 tarball 安装、`--dump-config`、宿主模块 import、卸载均已验证
- 未包含：`node_modules`、`~/.dsh/profiles`、`~/.dsh/auto-resume` 数据、会话日志

## 仓库与分支

- CodeArts（IPD 项目 `dsh-auto-resume-dyb`）：`git@codehub.devcloud.cn-north-4.huaweicloud.com:b4473ce753cd4612a33af528532fd6c3/dsh-auto-resume-dyb.git`
- `main` 只放文档；`publish` / `mac` 是 0.7.0；`snbc_win` 是 0.6.0 Windows 分支
- 文档改动先落 `main`，再同步 `publish` / 设备分支；发布打包从 `publish` 的 `dsh-auto-resume-dyb/` 目录进行
- 新设备普通使用 / 发布取 `publish`，macOS 开发取 `mac`，Windows 开发取 `snbc_win`

## 安装

macOS / Linux：

```bash
git clone --branch publish git@codehub.devcloud.cn-north-4.huaweicloud.com:b4473ce753cd4612a33af528532fd6c3/dsh-auto-resume-dyb.git
cd dsh-auto-resume-dyb
node dsh-auto-resume-dyb/apply-profile.mjs "$HOME/.dsh/profiles/web" "$PWD/dsh-auto-resume-dyb"
```

Windows：

```powershell
powershell -ExecutionPolicy Bypass -File .\dsh-auto-resume-dyb\install-target.ps1 -ProfileName web
```

`apply-profile.mjs` / `install-target.ps1` 只备份 profile 的 `package.json`、加 `link:` 依赖和 bundle、建 `node_modules` 链接，不碰其它插件。**不要**从旧设备拷 `~/.dsh/profiles`、`~/.dsh/auto-resume` 或 `~/.dsh/sessions`。

## 验证

```bash
node --check dsh-auto-resume-dyb/index.js
node --check dsh-auto-resume-dyb/client.js
node dsh-auto-resume-dyb/test/host.test.mjs
node dsh-auto-resume-dyb/test/client.test.mjs
dsh --profile web --dump-config | grep auto-resume-dyb
```

- 工具 `list_pending_resumes` / `defer_resume` / `resume_pending_tasks` 可调用；
- UI：侧栏底部时钟入口、每轮回答下「加入计划任务」、面板分区（已登记 / 异常中断 / 扫描到），底部「全部忽略」和「恢复中断」；
- 「建议」填进输入框但不发送；「忽略」移除；异常中断恢复后记录消失；
- 卸载：`dsh plugin --profile web remove dsh-auto-resume-dyb`，再确认 `--dump-config` 里没有该条目。

## 已知边界

- 仅支持 Web profile；headless 没有侧栏和面板；
- 任何 JS 改动都要重启 DSH：client bundle 由宿主启动时读入并做 immutable 版本缓存，F5 不够；
- 单次最多扫最近 80 个会话，异常中断默认只回溯 7 天（`DSH_AUTO_RESUME_ABNORMAL_DAYS` 可调）；
- 与自动续跑类插件同装会重复投递，建议二选一；
- 浏览器接口无鉴权，端口对外暴露时 `/api/auto-resume/resume` 等于一个可写入口；
- 系统提示全局注入 `auto-resume-dyb:policy`，公共发布前建议做成可配置关闭。
