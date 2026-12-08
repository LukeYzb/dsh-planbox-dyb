# trae · round 3 · B1 租约与 not-owner 代码走查

- 任务：`trae-r3-b1-owner-gate`（device=trae，owner=trae，kind=dev）
- 基线 commit：`8d63f70`
- 时间：2026-12-08（Asia/Shanghai）
- 环境：win32/x64 远程沙箱，node v24.15.0
- 走查目标：`dsh-planbox-dyb/index.js`、`dsh-planbox-dyb/src/store.js`、`dsh-planbox-dyb/test/host.test.mjs`

## 结论

1. `autoRestartTick` 的第一道判断就是 `instanceLeaseOwner(store)`；非持有者直接返回 `{ action: 'not-owner' }`，位置在 `tickInFlight` 与 `autoRestartTickInner` 之前，因此不会读配置、不扫描会话、不写 `auto-run.json`、不写 `desktopBridge`、不触发续跑。
2. `autoResumeOnBoot` 同样在入口处拦截 `not-owner`，返回 `{ skipped: 'not-owner' }`，不会进入启动续跑。
3. `writeAutoRun`（`src/store.js`）自身还有一层租约护栏：非持有者调用时直接 return，保证即使将来有别的代码路径漏判，旧实例也写不了 bridge/自动状态。
4. 租约语义（`src/store.js`）：`claimInstanceLease` 以 `bootId = pid:启动毫秒` 记录，启动时间更新的进程可接管；旧实例 `instanceLeaseOwner` 变为 false，且旧实例无法抢回。
5. 观察到两个不影响本任务的边界，记录备查、本次未改：
   - `readInstanceLease` 在文件缺失或损坏时返回 null，`instanceLeaseOwner` 据此视为持有者（首次启动/单实例语义）；若租约文件被写坏，旧实例可能误判为 owner。
   - `claimInstanceLease` 用 `>=` 比较启动毫秒，两个实例同一毫秒启动时后者无法接管。

## 代码变更（本次有改代码）

- `dsh-planbox-dyb/src/store.js`：`createStore` 增加 `instanceId`（每次 `apply`/每个 store 一个 `randomUUID`），供日志与状态区分插件实例。
- `dsh-planbox-dyb/index.js`：
  - 新增 `instanceTag(store)`，统一输出 `bootId=... pid=... instanceId=...`。
  - `tick {"action":"not-owner"}` 日志行尾追加实例标识；**JSON 原文保持不变**，ws 侧仍可按该子串取证。
  - `auto-resume {"action":"not-owner"}` 新增一行带标识日志。
  - `apply` 启动时输出持有/不持有租约的带标识日志。
  - `/api/planbox/state` 增加 `instanceId` 字段（原 `bootId`/`instancePid`/`leaseOwner` 保留）。
- 未改 `client.js`，未改任何判断分支的行为，仅补日志与实例标识。

## 新增单测

- `not-owner tick logs bootId/pid/instanceId and writes nothing`
  - 断言旧实例 tick 返回 `not-owner`；
  - 断言 `auto-run.json` 未被创建（即未写 bridge）；
  - 断言注入的 `resume` 调用次数为 0（未触发续跑）；
  - 断言日志含 `bootId=<PROCESS_BOOT_ID>`、`pid=<process.pid>`、`instanceId=<store.instanceId>`。
- 扩展 `not-owner tick and state expose lease ownership`：断言 `/api/planbox/state` 的 `instanceId` 与 store 一致。
- 扩展 `instance lease hands the automatic chain to the newest boot only`：断言不同 store 的 `instanceId` 不同。

## 执行结果

```
$ node --check index.js   → 0
$ node --check client.js  → 0
$ npm test
  host.test.mjs                 tests 184 / pass 182 / fail 0（2 项为 Windows ACL 跳过，既有）
  client.test.mjs               tests 43  / pass 43  / fail 0
  auto-lifecycle.test.mjs       tests 37  / pass 37  / fail 0
  auto-lifecycle-client.test.mjs tests 2  / pass 2   / fail 0
```

样例日志：

```
[planbox-dyb] tick {"action":"not-owner"} bootId=22412:1796703994955 pid=22412 instanceId=632743cc-de7d-44f3-9eda-bf1f804e90a5
[planbox-dyb] auto-resume {"action":"not-owner"} bootId=... pid=... instanceId=...
```

## win 侧取证方式

1. 在旧实例日志中直接搜 `tick {"action":"not-owner"}`，行尾三个字段即可对应进程。
2. 用 `/api/planbox/state` 的 `bootId` / `instanceId` / `instancePid` / `leaseOwner` 与新实例比对。
3. 对照数据目录 `instance.json` 的 `bootId`/`pid`/`startedAt`，确认租约归属。
4. 观察旧实例日志期间 `auto-run.json` 的 `desktopBridge` 不应由旧实例写入（`writeAutoRun` 护栏 + tick 提前返回）。

## 与 B1 背景的关系

真实“双实例旧只读”仍需 DSH 保留旧进程才能抓到；当前 DSH 干净重启会带走旧实例。本次交付的是代码走查结论 + 可检索的实例标识日志 + 单测，满足 win 侧取证所需的字段与行为约束；待 DSH 能稳定保留旧代际进程时，可直接按上面的搜法补真实双实例日志。
