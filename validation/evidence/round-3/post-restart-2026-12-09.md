# macOS 重启后加载 b2606b6（2026-12-09 21:04）

- 用户重启后 PID 87638，boot `87638:1796821484341`
- 日志：`ready (apply generation 1)` 13:04:46Z；`boot-in-flight` 后 `empty`
- `pending.json` 空；`auto-run.status=empty`
- 测试：宿主 204（203 通过 + 1 跳过）、客户端 43、生命周期 37 + 2，共 **286**
- `npm run ci` OK
- 结论：macOS 已加载当前 HEAD，无残留任务。
