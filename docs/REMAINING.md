# 0.9.0 剩余任务（发布前）

> 基线：`main @ 2830a1a` + 本轮竞态用例，Windows 测试 229 全过（151 = 149 + 2 skip / 41 / 33 + 4），npm latest 仍为 0.8.7。
> 本文件随仓库同步；Windows 拉取后按此清单继续。

## P0 发布阻断

- [x] **Windows 实机跑 HEAD**
  - 结果：2026-12-06 实跑 `npm test` 229 项全过（宿主 149+2 skip / 客户端 41 / 生命周期 33+4）
  - 走查：倒计时 → 暂缓（开关保持开）→ 立即重启 → boot 续跑 `resumed=1`，记录已写入 `RELEASE.md`
  - 补记：`autoRestartModelTasks` 开关实测（开 = countdown 60s，关 = manual-only）；新增 2 条竞态用例

- [ ] **推送公开 GitHub**
  - `git push github main`（或配置 `origin` 之外的 GitHub remote）
  - 验收：`curl -s api.github.com/repos/LukeYzb/dsh-planbox-dyb/commits/main | jq -r .sha` 前 7 位 == `git rev-parse --short HEAD`
  - 验收：`raw.githubusercontent.com/.../assets/icon-180.png` 返回 200

- [ ] **发布 npm 0.9.0**
  - 前置：`package.json` / `CLIENT_VERSION` 均 0.9.0；`npm test` 绿；`npm pack --dry-run` 23 文件
  - 命令：`cd dsh-planbox-dyb && npm publish --access public`
  - 验收：`npm view dsh-planbox-dyb version dist-tags` → 0.9.0 / latest=0.9.0
  - 发布后：按真实时间改写 `market/index.json` 的 0.9.0 `publishTimestamp`，打 `v0.9.0` tag

- [ ] **市场条目 PR**
  - 前置：GitHub 已推送、npm 已发布
  - 文件：`dsh-planbox-dyb/market/dshmarket-entry.yml`（icon + 6 张截图已启用）
  - 验收：市场安装 `0.9.0` 成功，raw 截图可访问

## P1 收尾

- [ ] **Desktop 端到端升级**：0.8.7 → 0.9.0 安装、重启、`client v0.9.0`、`pending.json` 保留
- [ ] **`install-target.ps1` Windows 复验**：设置 `DSH_HOME` 后能安装到正确 profile
- [ ] **补 2 条竞态测试**：tick 的 `already-handled`、确认卡执行前指纹校验
- [ ] **anchor-unverified 分支**预算保留测试（可选）

## 已接受、不再阻断

- `NOTICE` 未进发布包（决策：不处理）
- 费用确认 / 追加确认客户端测试缺口（决策：不处理）
- CI（GitHub Actions）暂不接入
- `injectPolicy` 暂无 UI 开关（可用 config.json 关闭）

## 同步说明

- 代码/文档：CodeArts `origin/main`，HEAD `29a201c`
- 公开 GitHub：**落后**，尚未推送
- `~/.dsh/planbox` 计划任务队列是本地状态，不随仓库同步
