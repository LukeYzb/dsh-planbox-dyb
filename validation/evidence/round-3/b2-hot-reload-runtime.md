# B2 热重载：全局 runtime 单例 + effect 清理

- 依据：Trae 宝分析（2026-12-08 12:31）
- 改动：
  - `dsh-planbox-dyb/index.js`：`Symbol.for('dsh-planbox-dyb:runtime')` 全局 runtime；新 apply 先 dispose 上一代，收集所有 `ctx.effect` 清理函数，逐条反向执行；`ready` 日志带 generation。
  - `dsh-planbox-dyb/src/client/04-banner-apply.js`：页面级 boot 轮询加全局 client runtime，重复 apply 先 clear 旧 interval。
- 验证：`npm test` 266 项通过；`node --check index.js` 通过。
- 未验证：真实 `install_bundle` 连续两次不重启的日志对照（Windows 侧执行）。
- 风险：旧代码残留的监听只有在本次修复后重新加载才会清掉；发布说明仍建议更新后重启。
