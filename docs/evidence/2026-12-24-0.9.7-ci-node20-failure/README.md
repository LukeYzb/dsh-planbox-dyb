# 0.9.7 GitHub Actions Node 20 测试失败分析（2026-12-24）

结论：邮件里的失败是 `0.9.7`（`af2abc0`）在 GitHub Actions 的 **Node 20 矩阵 job** 上因测试硬超时守卫把定时器 `unref()` 导致 `node:test` 提前收尾（事件循环耗尽、用例被取消、退出码 1）；Node 24 的两个 job 均通过。最小修复已于 2026-12-24 实施（提交 `2e00e73`），见文末「修复（已实施）」。

## 现象

- GitHub Actions 邮件（截图）：`ci / test (ubuntu-latest, node 24)`、`ci / test (windows-latest, node 24)` Succeeded；`ci / test (windows-latest, node 20)`、`ci / test (ubuntu-latest, node 20)` Failed。
- GitHub API 复核 run `51486723070`（`0.9.7` @ `af2abc0`）：4 个 job 中 node 24 两个 **success**，node 20 两个 **failure**；失败步骤均为 `Tests + CI gate (client.js consistency, LF-only pack files)`。
- 历史 run 对比：`8b905cb`、`5405e35`、`2712002`、`0ba464b` 均为 success；自 `b6ae216`（2026-12-24T00:48:31Z）起连续 failure（`b6ae216`、`af2abc0` 两次、`main ec15ae5`、`main e6ae0dc`）。

## 本地复现

- 下载 Node v20.20.2（`node-v20.20.2-win-x64`）运行 `npm test`：exit=1；`test/host.test.mjs` 289 项中 pass 33 / fail 0 / **cancelled 256**。
- 首个失败用例：`dsh-planbox-dyb/test/host.test.mjs:1265` `a hung scan is released by the hard timeout`；报错 `Promise resolution is still pending but the event loop has already resolved`（`ERR_TEST_FAILURE`，`failureType: cancelledByParent`）。
- 其余 4 个套件单独在 Node 20 运行全部通过：client 58、auto-lifecycle 53、auto-lifecycle-client 2、countdown-question 7。
- 本机 Node 24.21.0（以及 24.15.0）运行同一 `npm test`：409 项通过（host 289 = 287 通过 + 2 跳过，client 58，auto-lifecycle 53，auto-lifecycle-client 2，countdown-question 7），0 失败。

## 根因

- 引入提交：`3e42fbb fix(0.9.7): harden resume budget and release safety`（2026-12-24 08:40:02 +0800）。
- `dsh-planbox-dyb/index.js:804-815` 的 `startScanTracked` 新增单次全量扫描硬超时守卫：

```js
const work = Promise.resolve(scanSessions(ctx, store, options)).catch(() => null);
let timer = null;
const guard = new Promise((resolve) => {
  timer = setTimeout(() => {
    if (typeof store.invalidateScan === 'function') store.invalidateScan();
    else store.scanEpoch = (store.scanEpoch ?? 0) + 1;
    resolve(null);
  }, Math.max(1, hardTimeoutMs));
  timer?.unref?.();
});
const tracked = Promise.race([work, guard]).catch(() => null);
```

- `dsh-planbox-dyb/index.js:813` 的 `timer?.unref?.();` 是本次失败的关键行；`0.9.6`（`c526ec7`）的 `startScanTracked` 没有这段 guard。
- 机制：`timer.unref()` 表示定时器不再阻止事件循环退出。该用例把 `ctx.sessionController.events` 设为永不完结的 `new Promise(() => {})`，并传 `scanTimeoutMs: 25`，唯一能让事件循环多等 25ms 的就是这个 unref 定时器；Node 20 的 `node:test` 看到没有 ref 句柄后提前收尾，把仍在等待的用例判为 cancelled，父级连坐取消后续 256 项，进程以退出码 1 结束。Node 24 的 `node:test` 行为不同，所以本地 Node 24 全绿掩盖了该问题。
- 最小复现（临时脚本，未入库）：Node 20 下 `await Promise.race([new Promise(() => {}), new Promise((resolve) => { const t = setTimeout(() => resolve('timeout'), 25); t.unref(); })])` 被 `node:test` 判为 cancelled；Node 24 输出 `race result: timeout`。
- 生产常驻 DSH 进程里还有 socket 等其他 ref 句柄，该定时器通常仍能触发；但该行为依赖外部活动句柄，测试（或任何仅剩该 timer 的独立调用）会暴露提前退出。

## 影响

- 仅影响 Node 20 自动化测试环境（GitHub Actions 的 node 20 矩阵 job）；Node 24 的 CI job 全部通过。未观察到用户侧运行故障。

## 修复（已实施，2026-12-24）

- 已删除 `dsh-planbox-dyb/index.js` 中 `startScanTracked` 守卫定时器的 `timer?.unref?.();`（提交 `2e00e73 fix(0.9.7): keep hard-timeout guard ref'd for Node 20 tests`，只改 1 行）；`tracked.finally()` 中的 `clearTimeout(timer)` 保持不变，不会泄漏定时器；守卫在测试场景中也能真正撑住事件循环直到触发。
- 本机 Node 20.5.0：`host.test.mjs` 289 项 = 287 通过 + 2 跳过 + 0 失败 + 0 cancelled，其余四个测试文件 58 / 53 / 2 / 7 全部通过；Node 24.21.0：`npm run ci` 409 项通过、EOL 30 个文本文件全 LF。
- GitHub Actions run `51514424025`（`2e00e73`）：ubuntu/windows × node 20/24 四个 job 全部 success（此前 `af2abc0` 的 run `51486723070` 为 failure）。
- 该修复已并入 `main` 并随 0.9.8 发布。原「修复方向」中未采用的备选（从 CI matrix 去掉 Node 20）不再需要；GitHub runner 对 `actions/checkout@v4`、`actions/setup-node@v4` 在 Node 20 上的弃用警告是独立警告，不是本次失败原因。
