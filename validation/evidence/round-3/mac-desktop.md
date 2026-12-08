# mac · round 3 Desktop / Web 验证摘要

- 基线：`499ee76`（冻结）；代码运行进程 28264
- 测试：265 项通过（宿主 183 = 182 + 1 跳过；客户端 43；生命周期 37 + 2）

## Desktop（AX）

- 计划任务面板、设置页、自动继续确认、重新扫描：通过；
- 设置页纳入 6 条 / 排除 6 条可见，textarea 4 行可滚动；
- 未做：空闲回合的倒计时取消、到点重启、旧窗口退役（活动回合内 tick=busy）。

## Web（独立宿主）

- `dsh --profile web`，port 64500，`host=cli`，`desktop:false`，autoResume=false；
- `DSH_PLANBOX_DIR=/tmp/planbox-web-r3` 隔离；
- 面板/设置通过；
- **DSH_HOME/session store 仍共享**，能看到 Desktop 当前会话；已记为阻断，不能作为“完整 Web 隔离”通过。

## 待办

- mac 空闲轮次：倒计时取消 + 受控重启；
- Windows manual 任务需本机 Trae/agent 执行；
- B1/B2/console-hm 仍未关闭。
