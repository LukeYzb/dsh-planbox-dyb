# B4 mac Desktop 唤醒修复与实测

- 问题：mac `wakeDesktopWindow` 只 `tell application "DSH Desktop" to activate`，最小化窗口不会还原。
- 修复：`dsh-planbox-dyb/src/restart.js` 增加 AppleScript：
  - `System Events` 设 `frontmost`；
  - 对窗口 1 设 `AXMinimized=false`（try 包裹，无辅助功能权限时仍尝试 activate）。
- 实测（2026-12-08 12:40）：
  - AX 将 DSH Desktop 窗口置为 minimized；
  - 直接调用 `wakeDesktopWindow()` → `wake true`；
  - 复查窗口 `min=false`，最小化已还原；
  - `npm test` 269 项通过。
- 未完成：最小化 → 真实倒计时 → 到点重启 → 续跑的整链；需受控空闲回合。
