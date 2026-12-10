# 阻断 / 一般 / 建议问题清单（2026-12-09）

> 基线：`main` @ `64535be`（已合并远端 `b757c83`）发布候选 0.9.0，工作树已修 F1–F4、apply-profile 事务化、market 索引与 PII 当前树；测试 **295 项**（宿主 213 = 211 通过 + 2 跳过、客户端 43、生命周期 37 + 2）。
> 结论：**仍不能发布 npm + dshmarket，需按下方阻断关闭后复评。**

## 一、阻断（发布前必须关闭）

### B2. 真实 install_bundle 热重载未验证

代码已有 runtime guard（`659aff5`），但真实双次 `install_bundle` 证据仍缺；Windows 旧证据 `3c860be` 早于 guard，不能使用。
**判据**：隔离 `DSH_HOME` + 独立端口，连续两次 `install_bundle`，日志 `apply generation 1 → 2`，三 slot/路由各一套。

### B-WIN. Windows 当前 HEAD 端到端

Windows 的 Desktop UI、独立 Web、B2、console-hm 仍是 `needs-human`；旧活动会话已因 `remove_bundle` 僵死，需新会话接续。
**判据**：Windows 重新 clone 新历史后按 HEAD 跑 295 项 + UI/Web 证据。

### B6. 发布元数据

npm 0.9.0 未发布；`market/index.json` 已临时移除 0.9.0，发布后回填真实 `publishTimestamp`；raw 外链/市场卡片未验证。
**判据**：npm 发布成功、注册表时间戳回填、外链 200、dshmarket 条目 PR。

### B-PII. 公开历史 PII

当前树已删除 session transcript/内网 URL/LAN IP/用户名，但旧提交历史仍含这些内容；公开 GitHub 前必须再 filter-repo 或 fresh clone。
**判据**：公开 clone 的可达历史 grep 无 PII，旧 SHA 失效。

### B-REVIEW. 专家复评

F1–F4、apply-profile、market 索引变更需要专家团重跑证据后 PASS；上次评审为 NO-GO。

## 二、已修复/已缓解（待复评）

- F1 carried-resume 失败保留失败条目，不再整批丢；
- F2 跨进程取消写入 `canceledNotice`，不再静默；
- F3 scan 续跑成功后清 `restartItems`；
- F4 lease 覆盖 restore/perform/`/restart now`；
- apply-profile 先校验/建链再写 manifest，失败回滚；
- `market/dshmarket-index.json` 通过 dshmarket `loadExtra`（`status:"ok", count:1`）；
- 当前树 PII 清理，session 交接文件移出仓库；
- 0.8.7 → 0.9.0 包级升级在隔离 profile 通过（运行时因临时 profile 缺 services 未完成）。

## 三、条件阻断

- **Win 外部重启残余进程**：设计见 [WINDOWS-RELAUNCH-A-SUPERVISOR.md](./WINDOWS-RELAUNCH-A-SUPERVISOR.md)（[Win] Supervisor + Job Object，未实现）。

- console-hm 手机连接：不是 PlanBox 仓库依赖；若发布承诺手机连接，仍需 Windows 实机验证，否则单独记录。
- Windows `install-target.ps1`、junction、OneDrive/空格路径未执行。
- 0.8.7→0.9.0 的**运行时**升级未在完整 profile 验证。

## 四、一般问题

- 中断恢复批量执行无二次确认；
- 徽标在面板关闭时可能停在旧数字；
- 设置页 label/aria 与嵌套交互等 a11y 问题；
- `shouldCloseStaleTab` 是死策略，测试与生产路径不一致；
- 建议填入输入框依赖不存在的 conversation Service，退化为复制；
- `all:true` 无批次上限；
- localhost Origin 白名单不对称；
- 验证产生的 `pending.json.before-*` 0644；
- 租约无心跳回收；
- 市场兼容性徽标在 0.2.3-alpha.3 未实测。

## 五、建议

- 把 F1–F4 回归、market loadExtra、PII scan 纳入 CI；
- 发布前固定 fresh clone；
- B2 只在隔离宿主做，禁止在活动会话 remove_bundle。
