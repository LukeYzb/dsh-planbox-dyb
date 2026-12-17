# 0.9.5 发布门禁与准备记录（2026-12-17）

分支：`main`；工作目录：`dsh-planbox-dyb/`；状态：**准备完成，待发布确认**。

## 1. 代码与测试

- 版本：`package.json` = `0.9.5`，`CLIENT_VERSION` = `0.9.5`，CHANGELOG 标题 `[0.9.5] — 2026-12-17`；
- `npm test`：**376** 项全过
  - 宿主 276 = 274 通过 + 2 项 Windows POSIX 权限用例跳过
  - 客户端 55
  - 生命周期 43
  - 生命周期客户端 2
- 测试环境：Node 24.21（DSH 自带）与 Node 20.5（本机 nvm）均通过；Node 20 下修复了 SSE 心跳 `unref()` 导致的流测试取消；
- `npm run ci`：通过（`client.js` 与片段一致 + `verify-pack-eol` 通过）。

## 2. 打包

- `verify-pack-eol`：29 个打包文本文件全部 LF（含 `.sh` / `.ps1` / `LICENSE`）；
- 本地 pack（`npm pack --ignore-scripts`，npm 9.8 的 prepack 脚本环境问题见备注）：**36 文件** / **1,093,243 B packed** / shasum `5777896ff2b5a5cc38f83429dc2f05ea3a05daf7` / sha256 `db5a9387945044c49aa1b5cdbd55594c06bd7230f8b2356ad509b1874b3672c5`；
- 解包检查：只有 PNG 二进制含 0x0D 字节，文本文件 0 个 CRLF；0.9.4 发布包中的 4 个 CRLF 文件（`LICENSE`、`scripts/planbox-supervise.sh`、`scripts/planbox-supervise.ps1`、`scripts/wake-window.ps1`）已消除。
- 备注：本机 npm 9.8.0 运行 `npm pack` 的 prepack 时会报 npm 自身 `Cannot read properties of undefined (reading 'stdin')`（空目录加 prepack 也会复现，与包内容无关）；因此本地用 `--ignore-scripts` 打包，并单独执行 prepack 的两个脚本（build-client + verify-pack-eol）验证；正式发版应在干净的 npm 环境再复核。

## 3. 功能清单（相对 0.9.4）

- 判断卡：输入区 composer takeover（仿审批卡「等待审批」+ 否/是，与输入卡同宽），notify-me `kind:'approval'` 兼容（Toast 同意/拒绝 → answer allowed-once/rejected），`/state` 新增 `restartSessions`，无 ui-session 时浮层回退；
- 设置与备注：`chatNotice` 开关；所有任务可编辑备注（队列 `pending.json`，发现/中断 `notes.json`，删除会话自动清理）；
- 发现项结算（`markScanSettled`）与额度修复（取消时水位推进、无倒计时时重置、事件兜底 + 15 秒节流、占额度时记住兜底 seq）；
- `tailMessages` 截断边界收窄（回合内注入上下文不截断，仅自动提示/PlanBox 提示截断）；
- 打包换行守卫与 `.gitattributes`；SSE 心跳不再 `unref()`（Node 20）；死代码清理；GitHub Actions（Ubuntu/Windows × Node 20/24）。

## 4. 待办 / 未覆盖

- **尚未发布**：npm publish、`v0.9.5` tag、`market/index.json` 回填、GitHub Release 未执行（发布前需用户确认）；
- 新判断卡/输入区接管 + notify-me 通知按钮已由用户确认“卡片很好/有点窄”并在加宽后触发过一次验证；加宽版视觉与 Toast 按钮点击结果仍待用户明确反馈；
- Windows/Mac 实机 UI 对新判断卡与 0.9.5 的完整走查未做（0.9.4 Windows UI 记录也仍缺）；
- `userSeq=0` 且会话事件接口不可用时的 `user-limit` 边界保留；
- Linux / iOS 未验证；
- Node 20 只用 20.5.0 验证（GitHub Actions 用 20.x 最新与 24.x）。

## 5. 对应结论

- 自动化门禁（测试 376 + CI + 换行守卫 + pack）：通过；发布动作与 UI 实机记录待确认/补验。
- 回滚：0.9.4（`v0.9.4` / `8f54afa`）不受影响；0.9.5 只新增向后兼容的数据字段与判断卡呈现，不改数据格式破坏性。
