# 验证口径（2026-12-08 冻结）

- 功能基线：`499ee76`，**只修阻断，不加功能**。
- 网页端：独立 `dsh web` 宿主 + Desktop 上的浏览器客户端都验。
- 桌面端：mac Desktop、win Desktop。
- 运行方式：顺序/隔离；不要求 Desktop 与 Web 同时在线。
- 代码写入：**mac 主写**；win 只验证、写 evidence、回传问题。
- 功能门：功能/数据/重启/UI 硬阻断清零。
- 发布门：npm + dshmarket；B4 macOS 宿主、B5 公开 PII、B6 市场元数据在**市场提交前**关闭。
- 专家评审：PlanBox 专家团（标准模式）；输出 PASS/FAIL/NO-GO，NO-GO 项回到阻断循环。
- 退出：连续两轮无新增硬阻断 + 硬阻断为零；最多 10 轮。
- 有事先找 Trae：每台设备的 Trae 负责执行本机 UI/进程/证据任务，结论写回 `validation/`。
