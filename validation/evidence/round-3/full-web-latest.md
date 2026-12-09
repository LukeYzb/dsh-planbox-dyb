# 最终网页端验证（HEAD aab1a2f，2026-12-09）

- 独立 `dsh --profile web`，端口 64520，`host=cli`；
- 状态 `desktop:false`、`leaseOwner:true`；
- UI：面板/设置可打开；隔离宿主无登录出现「开始使用」模态，不影响 PlanBox；
- 重启：`/api/planbox/restart` → 新 host PID 89438，boot `89438:1796823526933`，`via:builtin`；
- 旧 Chrome CDP page target 清空 → 旧标签页退役；
- 结论：网页端加载、UI、重启、旧页退役通过。
