# dsh-auto-resume-dyb 迁移接手说明

> 给新设备上的 DSH agent：解压后先读完本文件，再按步骤安装并验证。

## 快照信息

- 插件：`dsh-auto-resume-dyb` 0.6.0（开发态，`private: true`）
- 源码来源：`F:\AI-deepseek\插件开发 - 判断继续`
- 打包时间：2026-11-23
- 验证环境：DSH `0.2.2-rc.1`，Node `26.13.1`，Windows；另在 macOS / Node 24 上复核过 API 兼容性与测试
- 测试：`node test/host.test.mjs`（39 项）、`node test/client.test.mjs`（11 项）
- 未包含：`node_modules`、`~/.dsh/profiles`、`~/.dsh/auto-resume` 数据、会话日志

## 仓库

- CodeArts（IPD 项目 `dsh-auto-resume-dyb`）：`git@codehub.devcloud.cn-north-4.huaweicloud.com:b4473ce753cd4612a33af528532fd6c3/dsh-auto-resume-dyb.git`
- 分支 `snbc_win`：Windows 工作分支，代码与测试都在这里；`master` 只保留设计文档。
- 新设备先 `git clone --branch snbc_win`，再跑 `apply-profile.mjs`（**不要**从旧设备拷 profile 或 `~/.dsh` 数据）。
- 仓库只放源码、测试、文档、安装脚本；`.gitignore` 已排除 `node_modules/`、`*.zip`、`.env`、`*.bak-*`。

## 目标

在新设备以“本地开发插件（link）”方式接入 web profile，继续开发。

## 环境检查

1. `dsh --version` 为 `0.2.2-rc.1` 或兼容版本；
2. `node -v` ≥ 20；
3. profile 存在：`$HOME/.dsh/profiles/web`（没有就先启动一次 DSH web）。

## 安装（Windows）

1. 解压到稳定路径，例如 `D:\AI-deepseek\插件开发 - 判断继续`；
2. 在该目录运行：

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\install-target.ps1 -ProfileName web
   ```

3. 脚本只做三件事：备份 profile 的 `package.json`、加 `link:` 依赖和 bundle、建 `node_modules` junction；不碰其它插件；
4. 重启 DSH，浏览器 **F5**。

> `install-target.ps1` 含中文，文件为 UTF-8 BOM。用编辑器另存时不要去掉 BOM，否则 Windows PowerShell 5.1 可能解析失败。

## 安装（macOS / Linux 或手动）

```bash
dsh plugin --profile web add "link:/abs/path/dsh-auto-resume-dyb"
```

如果 registry 不可达，手动：

- 备份 `$HOME/.dsh/profiles/web/package.json`；
- `dependencies` 加 `"dsh-auto-resume-dyb": "link:/abs/path/dsh-auto-resume-dyb"`；
- `dsh.profile.bundles` 加 `dsh-auto-resume-dyb`；
- 建软链：`ln -s /abs/path "$HOME/.dsh/profiles/web/node_modules/dsh-auto-resume-dyb"`；
- 保存为无 BOM UTF-8，重启 DSH。

## HMR（可选，开发用）

在 profile 的 `cordis.patch.yml` 里给 `hmr.root` 追加源码绝对路径；已有 `- id: hmr` 条目就追加路径，不要重复建条目。HMR 只覆盖宿主半；**客户端 bundle 在宿主启动时读入内存并带内容版本号缓存，改 `client.js` 也必须重启 DSH**，F5 不够。

## 验证清单

```bash
node --check index.js
node --check client.js
node test/host.test.mjs
node test/client.test.mjs
```

- `dsh --profile web --dump-config` 能看到 `auto-resume-dyb` 条目；
- 工具 `list_pending_resumes` 可调用；
- UI：侧栏「计划任务」入口、每轮回答下「加入计划任务」、面板三段（已登记 / 异常中断 / 扫描到）；
- 「查看」不关闭面板且把任务置顶到「正在查看」；「忽略」移除；
- 异常中断条目点「恢复中断」时只发送一句「继续」，投递成功后删除该记录；不跟踪状态。

## 数据与会话

**不要**从旧设备拷 `~/.dsh/auto-resume` 或 `~/.dsh/sessions`：session id、工作区路径都不通用，拷过去只会得到点不开的计划项。新设备从空队列开始。若确需迁移，必须连同会话日志和相同工作区路径一起迁。

## 已知问题 / 发布前待办

- ~~多标签并发：`resumeSelected` 有全局单飞，两个标签页同时操作可能吞请求~~ 0.1.2 已修：改为按会话加锁，同一会话的第二个请求立即拿到「该会话正在继续中」的失败结果，不同会话可并行；
- ~~扫描默认最近 80 个会话且无时间上限；异常中断可能列出历史 `interrupted` 会话~~ 0.1.2 已修：异常中断默认只回溯 7 天，`DSH_AUTO_RESUME_ABNORMAL_DAYS` 可调（`0` = 不限）；
- 发布元数据：`private: true`、无 `license`/`repository`/`keywords`、无 git 仓库；
- 命名空间：API `/api/auto-resume`、数据 `~/.dsh/auto-resume`、工具名较通用，公共发布前建议加 `-dyb` 前缀并做迁移；
- 系统提示全局注入 `auto-resume-dyb:policy`，发布版应可配置关闭；
- 浏览器接口无鉴权：本机自用没问题，端口对外暴露时 `/api/auto-resume/resume` 等于一个可写入口；
- 扫描仍是串行读 80 个会话尾部，打开面板的冷启动延迟可以并行化优化；
- 任何 JS 改动都要重启 DSH：client bundle 由宿主启动时读取并做 immutable 版本缓存，F5 拿不到新代码；
- Windows 工作区可能触发 ACL 授权失败（`SetNamedSecurityInfoW ... grantWrite`），用 DSH 的 ACL 诊断脚本处理。

## 文件清单

```
index.js              宿主侧
client.js             浏览器侧
cordis.patch.yml      bundle 挂载入口
package.json          插件 manifest
README.md             使用/检测/边界说明
test/host.test.mjs    宿主测试（43）
test/client.test.mjs  客户端测试（10）
install-target.ps1    Windows 安装脚本
apply-profile.mjs     安装脚本的 Node 实现
HANDOFF.md            本文件
```
