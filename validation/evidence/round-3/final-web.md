# 最终网页端验证（2026-12-08 14:06）

- 宿主：独立 `dsh --profile web`，端口 64500，`host=cli`
- 隔离：临时 DSH_HOME（profile 配置复制 + node_modules 软链）+ `/tmp/planbox-web-final`
- 状态：`desktop:false`、`leaseOwner:true`、`instancePid:40777`
- UI：面板可打开（空列表提示正常）；设置页可打开（纳入/排除词可见）；隔离宿主无 DeepSeek 登录，出现「开始使用」模态，不影响 PlanBox
- 重启验证：向临时 auto-run 写入 pending 重启并 POST `/api/planbox/restart`：
  - 旧 host 退出；
  - 新 host PID **41604**，boot `41604:1796710079838`；
  - `autoRestarts` 记录 `via:builtin`；
  - 旧 Chrome CDP page target 消失 → 旧标签页退役。
- 已知非 PlanBox 错误：隔离 web profile 的 `conversation-toolkit-dyb` 缺 `@deepseek-ai/cosmokit`；PlanBox 正常加载。
- 结论：网页端独立宿主、面板/设置、重启、旧页退役通过。
