# Win 外部重启 A 方案：Supervisor + Job Object

> **适用侧：[Win]**。这是给 Windows 设备实现的方案，mac 不采用；当前仓库只记录设计，未实现。
> 目标：替代 PlanBox 的 `planbox-relaunch.mjs` detached 重启，彻底避免旧 DSH 子进程/端口/relauncher 残留。

## 1. 为什么不能只等主 PID

当前 relauncher 只 `waitGone(oldPid)` 再 spawn。Windows 上旧 DSH 的 worker、MCP、终端、PowerShell、模型代理可能是独立子进程，主进程退出后仍存活；重复重启还会留下多个 relauncher 和旧端口监听。

## 2. 架构

```
PlanBox (DSH 内)
  └─ 请求重启（退出码 75 / 文件 mailbox）
        ↓
Win Supervisor（DSH 外，独立进程）
  ├─ Windows Job Object (KILL_ON_JOB_CLOSE)
  ├─ 启动 DSH 根进程并把整棵树加入 job
  ├─ 收到重启请求 → 关闭 job（整棵树退出）
  ├─ 轮询 8899/API 端口释放
  └─ 拉起新 DSH，重新绑定 job
```

Supervisor 必须是 DSH 的父进程或独立服务，不能由 DSH 自己 detached 拉起，否则仍可能随 DSH 一起被杀/残留。

## 3. Job Object 关键点

- `CreateJobObjectW` 创建 job；
- `SetInformationJobObject` 设置 `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`；
- `CreateProcess`/spawn 后 `AssignProcessToJobObject(job, child)`；
- 子进程默认继承 job（除非显式 breakaway）；
- 重启时 `TerminateJobObject` 或关闭 job 句柄；
- 等 `WaitForSingleObject(child, timeout)` 确认根进程退出；
- 用 `Get-NetTCPConnection -LocalPort 8899 -State Listen` 或 `netstat -ano` 等端口释放，再 spawn 新实例；
- 新实例使用新的 `PLANBOX_RELAUNCH_TOKEN`，避免误杀其他 profile。

## 4. PlanBox 侧契约

- 已有 `DSH_PLANBOX_SUPERVISOR=1`：
  - 自动重启不再走 `desktopBridge`；
  - 写入重启请求后 `process.exit(75)`；
  - Supervisor 负责后续拉起；
- 不再默认启动 `scripts/planbox-relaunch.mjs`；
- Windows Desktop/Web 都使用同一 supervisor；
- 日志写 `relaunch.log`，带 bootId、pid、旧/新 generation。

## 5. 兜底（没有 Job Object 原生实现时）

1. `taskkill /PID <根PID> /T /F`；
2. 递归枚举 `Win32_Process` 的 `ParentProcessId`，按 `CommandLine` 含 DSH/profile/端口 匹配清理；
3. 等端口释放，超时才失败并写日志；
4. 命名 Mutex/单例文件防多个 supervisor；
5. 不按镜像名全局杀 `DSH Desktop`，避免误杀其他 profile。

## 6. 验收（Windows 实机）

- 连续两次外部重启：
  - 旧根进程及子进程数 = 0；
  - 8899 只有一个监听者；
  - supervisor/relauncher 只有一个；
  - 新实例 `apply generation 1`，`resumed=1`；
  - 无重复 tick/重复续跑；
- 强制杀 supervisor 后，Job Object 仍能保证 DSH 树退出；
- 日志含旧/新 pid、退出码、端口等待耗时。

## 7. 非目标

- 不改变 PlanBox 的“倒计时/对话消息”语义；
- 不让 mac 使用该方案；
- 不把 DSH 宿主退出确认弹窗改成消息（那属于宿主版本）。
