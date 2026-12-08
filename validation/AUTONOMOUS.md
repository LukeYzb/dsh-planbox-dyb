# 双设备自动轮询与交接

目标：两边都不需要用户重复提醒；各自轮询仓库，发现对方完成或出现新证据就继续。

## 规则

1. **仓库是总线**：只通过 `validation/state.json`、`queue.json`、`results/<device>.json` 交接。
2. **每设备只写自己的结果文件**；代码写入同一时间只允许一方（`validation/.writer` 本地锁）。
3. **没有新证据就 no-op**：不重复提交、不重复跑同一任务、不刷屏。
4. **手工任务不伪造**：`needs-human` 必须由本机 agent/人完成并写 evidence。
5. **停止条件**：`state.stop=true`，或 `state.blockers` 为空且两边结果指向同一 commit。
6. **倒计时/重启**只能在空闲回合执行；活动回合内只记录，不强行重启。

## 每 10 分钟轮询（DSH 定时任务）

macOS（已配置本会话）：

```text
[双设备验证轮询]
git pull --rebase --autostash
读取 state/queue/results；有对方新结果就继续本机任务；无变化则 no-op。
```

Windows：在 Windows 的 DSH 会话里创建同样的 10 分钟定时任务，prompt 模板见 `validation/prompts/win-loop.md`。

## 快速检查

```bash
node validation/check.mjs --device mac
node validation/check.mjs --device win
```

- 有本设备未完成任务：退出码 10，并列出任务；
- 无任务：退出码 0；
- Windows agent 看到 `win-r2-*` 未完成时执行对应手工/自动任务。

## 代码写入租约

- 需要改代码时先写 `validation/.writer`（内容：设备+时间），完成后删除；
- 对方看到 `.writer` 存在则只跑测试/证据，不改代码；
- `.writer` 已在 `.gitignore`，不跨设备同步；跨设备通过提交信息 `code-owner: mac|win` 约定。

## 交接格式

每个结果/证据最后写：

```
handoff: mac -> win | win -> mac
need: <对方要做什么>
commit: <sha>
```
