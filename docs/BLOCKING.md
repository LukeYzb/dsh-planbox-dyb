# 阻断 / 一般 / 建议问题清单（2026-12-10）

> **历史归档（2026-12-23）**：以下为 0.9.2 时期的阻断清单，不再代表当前状态。当前发布与门禁以 [RELEASE.md](../RELEASE.md) 为准（npm latest 0.9.6；0.9.7 维护补丁准备中）。

> 基线：0.9.2 已发布（npm latest 0.9.2，2026-12-15T08:56:33Z）；测试 **331 项**（宿主 243 = 241 通过 + 2 项 Windows 跳过的 POSIX 权限用例、客户端 49、生命周期 37 + 2）。
> 结论：**npm 0.9.2 已发布（2026-12-15）且发布前门禁已闭环；GitHub Release v0.9.2 已发布、仓库 About 已粘贴（2026-12-15）；市场目录重建仍待平台侧同步；B2/Windows/B5 仍待关闭。**

## 一、发布阻断（P0）

### B2. 真实 install_bundle 热重载未验证
代码已有 runtime guard，但真实双次 `install_bundle` 证据仍缺；Windows 旧证据早于 guard。
**判据**：隔离 DSH_HOME + 独立端口，连续两次 `install_bundle`，日志 `apply generation 1 → 2`，slot/路由各一套。

### B-WIN. Windows 当前 HEAD 端到端
Windows Desktop UI、独立 Web、B2、console 仍是 needs-human。
**判据**：Windows 重新 clone 后按 HEAD 跑 331 项 + UI/Web 证据。

### B-PII. 公开历史 PII
当前树已清理，但旧提交历史仍含 PII；公开前必须 filter-repo/fresh clone，所有设备重新 clone。

### B-REVIEW. 专家复评
F1–F4、scan 全文匹配、延后自锁、apply-profile、market 索引变更需专家团重新 PASS。

## 二、已修复（待复评）

- F1 carried-resume 失败保留失败项；
- F2 跨进程取消写 `canceledNotice`；
- F3 scan 续跑清 `restartItems`；
- F4 lease 覆盖 restore/perform/`/restart now`；
- apply-profile 事务化；
- market 幽灵 0.9.0 移除，dshmarket-index `loadExtra` 通过；
- 当前树 PII 清理；
- 批量中断恢复二次确认；
- 徽标 60 秒可见刷新；
- 设置页关键词 label `htmlFor/id`；
- 单批恢复上限 50；
- 助手消息全文参与触发匹配；
- 延后提示不再自开回合，自动重启链路已实测通过。

## 三、条件阻断

- Win 外部重启残余进程：`docs/WINDOWS-RELAUNCH-A-SUPERVISOR.md`（[Win] Supervisor + Job Object，未实现）。
- console-hm 手机连接：非 PlanBox 仓库依赖；若发布承诺手机连接需 Win 实机。
- Windows `install-target.ps1`、junction、OneDrive/空格路径未执行。
- 0.8.7→0.9.0 运行时升级未在完整 profile 验证。

## 四、P1（已登记 queue）

- `mac-r3-p1-lease-heartbeat`：租约心跳/过期回收；
- `mac-r3-p1-stale-tab-cleanup`：`shouldCloseStaleTab` 死策略；
- `mac-r3-p1-a11y-structure`：行容器嵌套按钮/焦点回收；
- `win-r3-remove-validation-runner`：Win 删除 Validation Runner 计划任务与残留进程；
- host：`localhost` Origin 白名单不对称（DSH 宿主层，不是插件）；
- release：dshmarket 目录仍列 0.8.7，等平台重建；npm 页面已随 0.9.2 发布刷新；GitHub/CodeArts About 已粘贴（2026-12-15）。
- release：市场兼容性徽标/外链真机验证。

## 五、建议

- 把 F1–F4、全文匹配、market loadExtra、PII scan 纳入 CI；
- B2 只在隔离宿主做，禁止活动会话 remove_bundle；
- 发布前固定 fresh clone。
