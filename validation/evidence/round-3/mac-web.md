# mac · round 3 Web 宿主（独立端口/数据目录）

- 时间：2026-12-08 09:54
- 宿主：`dsh --profile web`，port 64500，`host=cli`
- 隔离：`DSH_PLANBOX_DIR=/tmp/planbox-web-r3`，autoResume=false
- 状态：`desktop:false`、`autoResume:false`、`leaseOwner:true`、`instancePid:29011`
- 面板：正常打开，显示 1 条异常中断任务（来自共享 session store）
- 设置：正常打开，纳入/排除词可见（textarea 仍 4 行，内容可滚动）
- 结论：独立 Web 宿主可启动并加载插件；**但 DSH_HOME/session store 仍共享**，会看到 Desktop 当前会话，隔离不完整。
- 未做：Web 端倒计时/重启（autoResume 关闭，避免共享 session 并发续跑）。
