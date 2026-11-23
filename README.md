# dsh-auto-resume-dyb · 设计文档

DSH 插件「计划任务」：模型主动登记 + 兜底扫描 + 一键继续，用于 DSH 重启后接上未完成的收尾工作。

**本仓库 `main` 只放设计/协作文档，不放代码。** 代码在设备分支上：

| 分支 | 用途 | 当前版本 |
|---|---|---|
| `snbc_win` | Windows 设备工作分支（当前开发分支） | 0.5.1 |
| `mac` | macOS 设备工作分支 | 0.4.0 基线 |

## 文档

- [DESIGN.md](./DESIGN.md)：概念、数据流、宿主接口、面板交互、检测口径
- [CHANGELOG.md](./CHANGELOG.md)：版本变更
- [NEW-DEVICE.md](./NEW-DEVICE.md)：新设备接入清单（SSH、clone、安装、验证）

## 取代码

```bash
git clone --branch snbc_win git@codehub.devcloud.cn-north-4.huaweicloud.com:b4473ce753cd4612a33af528532fd6c3/dsh-auto-resume-dyb.git
cd dsh-auto-resume-dyb
# Windows
powershell -ExecutionPolicy Bypass -File .\dsh-auto-resume-dyb\install-target.ps1 -ProfileName web
# macOS / Linux
node dsh-auto-resume-dyb/apply-profile.mjs "$HOME/.dsh/profiles/web" "$PWD/dsh-auto-resume-dyb"
```

代码分支里 `dsh-auto-resume-dyb/` 才是插件本体；根目录的文档与 main 保持同步。

## 分支模型

- `main`：设计文档、变更日志、接入清单；只接受文档类合并请求。
- `snbc_win`：Windows 设备的代码与测试；功能改动先在这里测试通过。
- `mac`：macOS 设备分支。
- 文档改动先落 `main`，再同步到各设备分支；代码改动只进设备分支，需要进 main 的只有文档。

## 不要提交

`~/.dsh/profiles/web`（`link:` 绝对路径和本机 HMR 配置）、`~/.dsh/auto-resume`（计划队列）、`~/.dsh/sessions`（会话日志）、旧源码 `*.zip`。这些已写进 `.gitignore` 或本就不在仓库内。
