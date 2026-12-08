# Windows 10 分钟轮询 Prompt

在 Windows DSH 会话里创建 10 分钟定时任务，prompt：

```text
[双设备验证轮询]
1. cd 到仓库，git pull --rebase --autostash；
2. 读取 validation/state.json、queue.json、results/mac.json、results/win.json；
3. 如果 state.stop=true，或 mac 没有新结果/新轮次：只记录，不修改；
4. 如果 mac 已完成新任务或出现新证据：执行 win 未完成的 win-r2-* 任务（B1 旧实例只读、B2 热重载、Desktop 面板补漏、Web 独立数据目录、console-hm 对齐/手机）；
5. 手工任务必须实际做并写 validation/evidence；自动任务跑 npm test；
6. 需要改代码时先写 validation/.writer，完成后删除；结果 commit/push；
7. 不要等用户提醒；所有阻断关闭后暂停定时任务。
```
