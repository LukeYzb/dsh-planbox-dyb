# Windows 手动收尾清单（0.9.1 发布 + 阻断关闭）

> 背景：以下 5 项无法由会话自动完成（需要 npm/GitHub 凭证或真实 GUI 操作）。
> 每完成一项，请在会话里说一句（例如「npm 已发布」），我会立刻核验并关闭对应台账。
> 生成时间：2026-12-13 · 基线：main `6ba29f9`（历史重写后，已与 CodeArts 同步）。

---

## 1. 发布 npm 0.9.1（关闭「npm 发布物陈旧」）

已备料：main 上 CLIENT_VERSION 已是 0.9.1、CHANGELOG 已写 [0.9.1]、306 项测试全绿（宿主 222 = 220 通过 + 2 跳过、客户端 45、生命周期 37 + 2）、pack 预检 35 文件通过。

```powershell
cd E:\AI\插件开发-判断继续\dsh-planbox-dyb
npm login        # 输入 npmjs.com 账号密码（本机当前无凭证：ENEEDAUTH）
npm publish      # 发布 0.9.1
```

发布后核验（我代做）：`npm view dsh-planbox-dyb version` 应显示 `0.9.1`。

> 附：npm 元数据里 maintainers 仍显示旧的 QQ 邮箱（账号级信息，字面值不写入本仓库），
> 发布新版本不会清除。如需处理，请在 npmjs.com → 账号设置里改邮箱。

---

## 2. GitHub 镜像重写同步（关闭「PII 公开暴露」）

已备料：CodeArts 历史已重写（main `6ba29f9`、0.9.0、功能分支 `0.9.1`（原 `0.9.2` 更名）、全部 tags），只差强推到公开 GitHub。

```powershell
cd E:\AI\插件开发-判断继续
git remote add github https://github.com/LukeYzb/dsh-planbox-dyb.git   # 若已加过可跳过
git push --force github main 0.9.0 0.9.1
git push --force github --tags
git push github --delete 0.9.2       # 删除旧 0.9.2 分支（已更名 0.9.1）
```

推送后核验（我代做）：GitHub API 头提交应变为重写后的 SHA，且全库搜不到旧邮箱/QQ 号。

---

## 3. B2 第二轮：热重载/卸载日志复测（补 Windows 证据）

第一轮（2026-12-13 14:29）已经完整记录在 `validation/evidence/round-4/win.md`：
- remove_bundle → 两次自动重启（restart-scoped 两阶段落盘，设计行为），无残留监听；
- install_bundle（registry spec）→ 热装成功，无重启、无重复 ready、租约正常。

第二轮复测（择时进行，会触发一次 DSH 自动重启）：

1. 打开 DSH → 插件管理 → 移除 PlanBox → 确认应用自动重启；
2. 重启后确认 PlanBox 不再出现在插件列表；
3. 重新安装（registry spec `dsh-planbox-dyb@0.9.0`）→ 应**热装不重启**；
4. 完成后告诉我，我会核对 `plugin.log`（应只有 1 条 `ready (apply generation 1)`）、
   `operations.jsonl` 与 `instance.json`，并把第二轮结果落档。

---

## 4. UI 冒烟（真实 GUI 走查，5 步）

1. 打开 PlanBox 面板：设置项全部可点、开关状态与 `~/.dsh/planbox/auto-run.json` 一致；
2. 修改任一正则并保存：`scan-cache.json` 中该配置立即更新，无报错；
3. 面板「手动重启」按钮：出现倒计时与取消按钮（点取消，确认取消生效）；
4. 无旧标签残留：切换界面后不出现「上一代」提示；
5. 边界：清空全部正则 → 保存后扫描跳过且不崩溃。

每步结果（通过/失败）告诉我即可，我写进 `evidence/round-4/win.md`。

---

## 5. 自动链路（真实重启验证，4 步）

> 该验证会真实重启 DSH。建议安排在自然空闲时进行。

1. 在面板开启「自动继续」（真人回合结束后触发），关闭面板；
2. 不要操作 DSH，等待 1 分钟倒计时走完；
3. 观察：DSH 应自动重启，重启后 PlanBox 自动恢复并继续（`auto-run.json` 中 `restartCount`+1）；
4. 把「是否自动重启成功 / 是否弹过确认框」告诉我，我核对日志中的
   `ready (apply generation 1)` 与 `bootId` 变化后落档。

> 若第 3 步没有自动重启而是弹了确认框，也请告知——这本身是有价值的证据（宿主拦截行为）。

---

## 完成后

我会：核验外部状态（npm registry / GitHub API）→ 更新 `state.json` / `docs/BLOCKING.md` /
`docs/REMAINING.md` → 提交并推送 → 报告最终台账。
