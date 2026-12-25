# 0.9.9 倒计时宿主提问漏卡：console-hm 监听生命周期问题记录

> 日期：2026-12-25（本地，UTC+8）
> 环境：Mac DSH Desktop，0.9.9 分支 `470f29b`（提问监听顺序诊断版），console-hm 0.9.3
> 结论：**PlanBox 的触发、重试、0.9.9 的「否」保留与下一句真人消息重排均正常；漏卡的直接原因是 console-hm 的 `user-questions/request` 监听在手机 `mp-ws` 断线后从 Cordis 监听链中消失。**

## 现象

倒计时开始后，console-hm 没有 `收到提问请求` 日志、手机没有卡片。PlanBox 的提问桥反复得到空答案或 `NO_PROVIDER`，重试到倒计时截止后仍会自动重启。

向日葵远控连接成功后卡片才出现的现象，与 `mp-ws` 连接状态相关：连接恢复后 console-hm 的监听重新出现，因此卡片出现。

## 直接证据：监听顺序

PlanBox 在倒计时首次发出宿主提问时，读取 `ctx.events._hooks['user-questions/request']` 并写日志（`470f29b`）。其中：

- 回调名 `claimed` 对应 console-hm `lib/mp-support.mjs` 中的 `function claimed(req, next)`（`claim('user-questions/request','question')` 的监听）
- `mobile-remote` 是 `@dsh-mobile/mobile-remote` 3.7.0 的 `prepend:true, global:true` 监听
- `unknown` 是另一个未具名监听（推断为 `dsh-api-remotes` 的转发监听）
- 诊断里的 owner `planbox-dyb` 是 Cordis 当前上下文的显示，不代表监听归属；应按回调名 `claimed` 识别 console-hm

成功送达时（3 个）：

```text
16:17:51 倒计时提问监听顺序：3 个 [0:prepend planbox-dyb (claimed) | 1:global prepend mobile-remote () | 2:unknown ()]
16:21:40 倒计时提问监听顺序：3 个 [0:prepend planbox-dyb (claimed) | 1:global prepend mobile-remote () | 2:unknown ()]
16:35:56 倒计时提问监听顺序：3 个 [0:prepend planbox-dyb (claimed) | 1:global prepend mobile-remote () | 2:unknown ()]
```

失败时（2 个，`claimed` 消失）：

```text
16:23:23 倒计时提问监听顺序：2 个 [0:global prepend mobile-remote () | 1:unknown ()]
16:28:20 倒计时提问监听顺序：2 个 [0:global prepend mobile-remote () | 1:unknown ()]
```

对应 console-hm 日志：成功时 `[mp] 收到提问请求 q-1/q-2`；失败时没有 `收到提问请求`，也没有 `user-questions/request 记录失败`。

## 与 mp-ws 的对应关系

| 本地时间 | mp-ws | 监听数 | console-hm 是否收到 |
|---|---|---:|---|
| 16:17:51 | 16:17:45 已连接 | 3 | 收到，手机点「是」 |
| 16:21:40 | 16:18:17 已连接 | 3 | 收到，手机点「否」 |
| 16:23:23 | 16:22:57 断开后 | 2 | 没收到（`claimed` 不在链上） |
| 16:28:20 | 16:28:13 断开后 | 2 | 没收到；35 次重试全部 `NO_PROVIDER`，16:31:20 到点重启 |
| 16:35:56 | 16:35:09 已连接 | 3 | 收到，手机点「否」；16:36:18 下一轮再次收到 `q-2`，16:37:06 手机点「是」后重启 |

失败期间没有看到 console-hm 插件重载日志（没有新的 `插件加载 version=0.9.3`）。console-hm 继续有 `mp-ws`、`p2p` 日志，说明插件主体仍运行；消失的是它注册的 host 提问监听。

## 已排除

- 不是 PlanBox 没有触发：每次都由真人消息释放预算并发出 countdown。
- 不是倒计时被重置或发现项丢失：0.9.9「否」后发现保留，下一句真人消息重新排程（16:36:18 的实际重排已验证）。
- 不是重试缺失：0.9.9 的提问桥每约 5 秒重试；16:28:20 的失败窗口重试 35 次，倒计时仍按原截止时间执行；但监听缺失使重试全部 `NO_PROVIDER`。
- 不是手机 App 点击慢导致的 `onIgnored`：失败时 console-hm 侧无 `收到提问请求`，host 监听链里也没有 `claimed`。

## 待 console-hm 侧确认与修复方向

目前能确定的是现象与 `mp-ws` 状态高度对应；console-hm 源码中 `subscribeHostEvents` 只在 `attachMp` 调用一次，直接的 `subs.dispose()` 只在 `attachMp.dispose()` 出现（未找到调用点）。监听生命周期为何随 `mp-ws` 断开消失，需要 console-hm 侧继续查 Cordis effect/fiber 的作用域。

建议修复方向：

1. **保证 host 提问监听独立于手机实时流**：在插件加载时的持久 ctx 上注册一次，不在 `mp-ws` 断开/重连时 dispose 或重建到连接作用域。
2. **在 `mp-ws` 断开和重连后都检查 `claimed` 仍在 `_hooks['user-questions/request']` 中**，必要时只重建提问监听，不重建整个插件。
3. 如果 console-hm 只能在手机在线时接收问题：应在提问前识别「监听不存在」，让 PlanBox 停止无意义重试（或至少在日志中明确「console-hm 监听缺失」），而不是等到 35 次 `NO_PROVIDER`。这是次选，不是根因修复。
4. console-hm 修复后可重复以下验收：手机在线时监听顺序为 3 个且 `claimed` 首位；断开手机 `mp-ws` 后顺序仍为 3 个；root 提问仍能命中 console-hm claim 并进入其手机推送链路。

## 相关截图/日志位置

本机证据（不提交）：

- `~/.dsh/planbox/plugin.log`：`倒计时提问监听顺序`、`倒计时宿主提问重试`、`收到无法识别的回答`
- `~/.dsh/dsh-console.log`：`[mp] 收到提问请求`、`mp-ws 实时流断开/已连接`、`push: 提问卡通知`
- `~/Library/Logs/DSH Desktop/harness.log`：host 启停与同内容 stdout

PlanBox 侧保留的修复与诊断提交：

- `a151d20`：空回答 / `NO_PROVIDER` 后每 5 秒重试同一提问，不重置倒计时
- `470f29b`：倒计时首次发出提问时记录监听顺序（只读诊断）
