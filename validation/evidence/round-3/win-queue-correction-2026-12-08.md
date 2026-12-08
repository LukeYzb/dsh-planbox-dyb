# trae 侧队列收口（2026-12-08，win）

背景：`queue.json` 里 4 条 `device=trae` 的 `pending` 被误读成「TRAE 宝正在开发」。复核后按实际状态收口；TRAE 宝自己也在 mac 侧确认「没有在跑的任务（B1 已完成、B2 分析也交付了）」。

| 条目 | 新状态 | 依据 |
|---|---|---|
| `trae-r3-b2-hot-reload-guard` | `done` | 代码已采纳：`659aff5` —— `RUNTIME_KEY` 全局单例、`installRuntime` 统一 `track/dispose`、热重载回归单测。真实 `install_bundle` 复测仍由 `win-r3-b2-hot-reload` 承担 |
| `trae-r3-console-hm-082` | `invalid` | 目标写成 `dsh-planbox-dyb/package.json`，但仓库里没有 console-hm 依赖，也没有 `package-lock.json`；版本对齐发生在 profile 的 console-hm 插件（0.7.8→0.8.2），已由 `win-r3-console-hm` 覆盖 |
| `trae-r3-dual-host-home` | `done` | 隔离方案已写入 `validation/protocol.md`；mac 侧独立 web 宿主证据见 `validation/evidence/round-3/mac-web-isolated-home.md` |
| `trae-r3-b6-market-meta` | 保持 `pending`，改 `device=release`、`owner=release`、`kind=release` | 发布后回填动作，不是 TRAE 宝开发任务：npm 未发 0.9.0 前 `market/index.json` 的 `publishTimestamp` 只能是预写值 |

收口后 `node validation/check.mjs --device win` 仍是 5 项 `needs-human`（未受影响）；`state.json` 的 `resolved` 增加一条记录。

写回 JSON 均使用无 BOM 的 UTF-8（校验首字节 `7B 0A 20`）。
