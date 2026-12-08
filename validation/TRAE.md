# Trae 交接

两台设备的 Trae 先看这里，再有事先问对应设备的 DSH agent。

## 原则

- **mac 主写代码**；win 不改代码，只运行验证并写 `validation/evidence/`。
- 每个设备只写自己的 `validation/results/<device>.json`。
- 手工任务必须实际做；`needs-human` 不是完成。
- 运行宿主前确认独立 `DSH_HOME`、`DSH_PLANBOX_DIR`、端口；Desktop/Web 不共享 profile。
- 8899 只允许一个 console-hm 实例；切换前确认旧宿主退出。
- 结论格式：结论 + 证据（命令/日志/截图路径）+ 未验证项。

## Windows 当前优先

1. B1：两个新代码实例，旧实例触发 tick，抓 `tick {"action":"not-owner"}`；
2. B2：不重启连续 install_bundle，确认无两套监听；
3. Desktop 面板/旧标签页补漏；
4. 独立 DSH_HOME + DSH_PLANBOX_DIR 的 Web 宿主；
5. console-hm 0.8.2 对齐 + 手机重连。

## 重启提醒协议

PlanBox 需要重启但必须等用户先发消息时：先在 TRAE 宝会话里请它提醒用户，不自行重启；用户确认后再执行。
