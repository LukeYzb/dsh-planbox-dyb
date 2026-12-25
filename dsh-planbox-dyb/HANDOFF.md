# dsh-planbox-dyb 接手说明

> 当前分支快照，给新设备上的 DSH agent。完整接入步骤以 [../NEW-DEVICE.md](../NEW-DEVICE.md) 为准。

## 分支同步

```bash
# 长期分支（验证/发布）
git fetch origin
git switch main
git pull --ff-only

# 版本开发（当前 0.9.9 已发布；下个版本新建分支）：版本分支 -> 测试 -> 最终确认后合并回 main
git switch <版本分支>
# ... 修改并跑 npm test ...

# 小修：短命分支 -> 测试 -> 合回 main
git switch -c feat/<主题>
# ... 修改并跑 npm test ...
git switch main
git merge --no-ff feat/<主题>
git push origin main
```

## 快照信息

- 插件：`dsh-planbox-dyb` 0.9.9（已发布 2026-12-25；`v0.9.9`；MIT）；npm latest 0.9.9；0.9.9 将倒计时「否」改为取消但保留（发现项保留、下一句真人消息后重新排程）、修复宿主提问空回答/`NO_PROVIDER` 后不重试并记录提问监听顺序；console-hm 0.9.3 的手机提问监听生命周期问题已记录，修复在 console-hm 侧
- 分支：`main`（长期/发布，当前包含 0.9.9）+ `0.9.9`（已发布，tag `v0.9.9`）+ `0.9.8`（已发布，tag `v0.9.8`）；更早分支以标签/远端为准
- 验证环境：以 `RELEASE.md` 最近一次实机结果为准（Windows 桌面端 + Mac 网页端由用户验证）
- 测试：`npm test`（0.9.9 发布版：宿主 290 = 288 通过 + 2 项 Windows 跳过、客户端 58、生命周期 53、生命周期客户端 2、提问桥 11，共 414；Node 20.5 与 Node 24.21 均全通过）
- 干净 profile：0.9.6 与 0.9.7 发布记录为干净 `DSH_HOME` 安装并 3 次启动成功；0.9.8 与 0.9.9 未单独复跑隔离 profile；0.9.9 的 `npm run ci`、Node 20.5 五个测试文件和 GitHub Actions 四 job 均通过
- 未包含：`node_modules`、`~/.dsh/profiles`、`~/.dsh/planbox` 数据、会话日志

## 仓库与分支

- GitHub：`git@github.com:LukeYzb/dsh-planbox-dyb.git`；华为云 CodeArts（IPD 项目 `dsh-planbox-dyb`）为 `origin` 远端
- 版本开发走版本分支（当前 `0.9.9`），测试通过并获最终确认后合并回 `main`；小修走短命 `feat/*` 分支
- 普通使用/发布取 `main`；验证结果记录到 `RELEASE.md`

## 安装

macOS / Linux：

```bash
git clone --branch main git@github.com:LukeYzb/dsh-planbox-dyb.git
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

- 工具 `planbox_list` 可调用；模型登记工具已移除，`planbox_resume` 不暴露给模型，恢复只走面板
- UI：侧栏底部时钟入口、每轮回答下「加入计划任务」、面板按会话分组（组内手动/发现/中断混排，回合由旧到新），底部「全部忽略」和「中断恢复」；
- 「建议」填进输入框但不发送；「忽略」移除；异常中断恢复等待目标回合，失败/再次中断/宿主退出/超时后重新出现；手动登记项投递后出队，发现项沿用原有忽略/结算规则；
- 卸载：`dsh plugin --profile web remove dsh-planbox-dyb`，再确认 `--dump-config` 里没有该条目。

## 已知边界

- 仅支持 Web profile；headless 没有侧栏和面板；
- 任何 JS 改动都要重启 DSH：client bundle 由宿主启动时读入并做 immutable 版本缓存，F5 不够；
- 单次最多扫最近 80 个会话，异常中断默认只回溯 7 天（`DSH_PLANBOX_ABNORMAL_DAYS` 可调）；
- 可与自动续跑类插件共存；已被自动续跑的异常项会从列表消失/恢复时跳过，不会重复发。
- 静默模式手机判断卡依赖 console-hm（手机 App 在线且当前会话有在线 Agent）；0.9.9 起 PlanBox 对空回答/`NO_PROVIDER` 每 5 秒重试并记录 `user-questions/request` 监听顺序，但 console-hm 0.9.3 的监听生命周期问题仍需 console-hm 侧修复（见 `docs/evidence/2026-12-25-0.9.9-console-hm-listener/README.md`）。
- 浏览器接口复用 DSH 鉴权：无 token 请求返回 401；端口对外暴露时 `/api/planbox/resume` 仍是可写入口，不能裸露公网；
- 系统提示默认注入 `planbox-dyb:policy`，可用 `config.json` 的 `injectPolicy` 关闭（重启生效，暂无 UI 开关）。
- 剩余任务与验收命令：见 `docs/REMAINING.md`（随仓库同步）
