# 事故复盘：测试进程触发真实重启器（2026-12-16）

> 一句话结论：**`npm test` 不是只读验证**。测试删除了 Desktop 环境标记后，
> 若干未注入 `spawnRelaunch` 的倒计时用例在 60 秒后到点，真实拉起
> `planbox-relaunch.mjs`；重启脚本以测试运行器的 `process.argv` 为目标，再次运行测试，
> 形成自我复制循环，并写入真实的 `~/.dsh/planbox/relaunch.log`。

## 现象

- `relaunch.log` / `relaunch.log.1` 混入 `node:test` 的 `✔ ...` 输出与 `等待旧进程 ... 退出`
- 2026-12-16 16:26–16:39：多次 `等待旧进程` / `已拉起`；峰值期间并发 relaunch 脚本、
  SWAP 与内存抬升，DSH 重启后 host 无法及时起监听
- 当前机器在清理前仍有 6 个 `planbox-relaunch.mjs` + 3 个 `host.test.mjs` 进程
- 0.9.3 的 `npm test` / `npm run ci` 无法正常结束（宿主测试在 32/167 项左右失败或挂起）

## 根因

1. `test/host.test.mjs` 顶部主动删除 `DSH_DESKTOP_PROFILE`、`DSH_INSTALL_DIR`、
   `DSH_NODE_EXECUTABLE`、`DSH_PLANBOX_SUPERVISOR`、`DSH_PLANBOX_DIR`，
   让测试进程被 `desktopHostDetected()` 判为 CLI。
2. 大量测试调用 `autoRestartTick` 时传了 `exit`，但没有注入 `spawnRelaunch`；
   其中一些会挂 60 秒倒计时。测试在倒计时到期前结束，但 `deadlineTimer` 仍留在进程里。
3. 宿主测试套件运行超过 60 秒后，早先的倒计时到点，执行 `performAutoRestart`：
   - 非 Desktop
   - 未启用 supervisor
   - 走默认 `spawnRelaunchScript()`
4. 重启脚本拿到 `process.argv`（测试运行器）、等待旧测试进程退出，
   退出后再用同样的 argv 拉起新的测试进程；新进程再次挂倒计时，循环放大。
5. `relaunch.log` 默认写到真实的 `~/.dsh/planbox`（测试把数据目录环境变量清掉了），
   并且脚本把子进程 stdout/stderr 追加到同一日志，所以测试输出与重启记录混在一起。

## 为什么不是 DSH host 被重启

- 测试进程的 argv 是 `node test/host.test.mjs`（本机实际为 DSH Desktop Helper + 测试文件），
  子进程重新执行的是**测试运行器**，不是 DSH Desktop/CLI 宿主。
- 真正 Desktop 宿主 `desktopHostDetected()` 为 true，正常会拒绝裸 spawn。
- 但测试进程仍会：
  - 复制测试进程、耗尽资源
  - 污染生产日志/数据目录
  - 反复终止旧测试进程，使 CI 结果不可信

## 修复

- `dsh-planbox-dyb/index.js`：`spawnRelaunchScript()` 增加 `realRelaunchSuppressed()`：
  - 默认生产 CLI 仍可重启
  - `DSH_PLANBOX_DISABLE_RELAUNCH=1` 显式禁用
  - `NODE_TEST_CONTEXT` 或 `test/**/*.test|spec.*` 入口自动禁用
  - `DSH_PLANBOX_ALLOW_REAL_RELAUNCH=1` 仅供明确调试覆盖
- 测试：
  - `test/host.test.mjs`、`test/auto-lifecycle.test.mjs` 设置
    `DSH_PLANBOX_DISABLE_RELAUNCH=1`
  - 每个用例后调用 `disposeAutoRestartState()`，清理 deadline/watchdog/defer 定时器
  - 新增 `test processes never spawn the real relauncher` 回归用例
- `src/restart.js`：`disposeAutoRestartState()` 同时清理 `deferTimer`
- `scripts/planbox-relaunch.mjs`：新增 `relaunch.lock` 互斥锁（按 PID/120 秒过期回收），
  同一时刻只允许一个重启器；数据目录不可写时不阻塞重启
- 验证删除/隔离测试环境后：
  - `node test/host.test.mjs`：252 项，251 通过 + 1 跳过
  - `node test/client.test.mjs`：50 通过
  - `node test/auto-lifecycle.test.mjs`：37 通过
  - `node test/auto-lifecycle-client.test.mjs`：2 通过
  - 清理后 `pgrep -f planbox-relaunch.mjs` / `host.test.mjs` 均为 0
  - `npm run ci` 通过
  - 测试期间真实 `~/.dsh/planbox/relaunch.log` 不再新增

## 防止再次发生

- 测试绝不能触达真实重启器；任何会进入 `performAutoRestart` 的用例都应注入
  `spawnRelaunch` 或使用显式禁用环境。
- CI 增加“测试后无 `planbox-relaunch.mjs` 残留”的检查。
- 测试不得写入真实 `~/.dsh/planbox`；需要写日志时使用 `DSH_PLANBOX_DIR` 隔离。
- 发布门禁必须在干净 shell（不继承 Desktop 环境）和测试隔离模式下都复跑。
- 目录名 `plugin-auto- resume` 的空格是独立的路径卫生问题，不是本次循环根因；
  当前 `spawn` 使用 argv 数组，不经过 shell。
