# DSH Desktop 0.15.0：restartHarness 后残留无窗口子进程

> 报告对象：DSH Desktop（Electron 外壳）
> 复现环境：Windows，DSH Desktop 0.15.0（`DSH Desktop.exe` FileVersion 0.15.0）
> 报告日期：2026-12-07

## 摘要

调用 `dshDesktop.restartHarness()`（设置页「重启」或任何使用该桥的插件）后，harness 会被重新拉起，但**上一代 harness 的 `DSH Desktop.exe` 子进程不会退出**，形成无窗口的残留进程组。多次重启后进程不断累积。

## 复现步骤

1. 打开 DSH Desktop，确认只有一组 `DSH Desktop` 进程；
2. 通过 `dshDesktop.restartHarness()` 触发重启（设置页「重启」即可）；
3. 等待新 harness 启动（`harness.log` 出现 `launch requested (startup)`）；
4. 执行：

```powershell
Get-Process -Name 'DSH Desktop' |
  Group-Object { $_.StartTime.ToString('HH:mm:ss') } |
  ForEach-Object { $_.Name + " × " + $_.Count }
```

**实际结果**：出现多组不同启动时间的进程，旧组在重启后仍存活。
**期望结果**：重启成功后只剩新一组；旧 harness 的整棵子进程树退出。

## 证据

### 1. 进程组累积（示例）

```
17:08:44 ×1、17:08:45 ×2、17:10:42 ×1   ← 旧 harness，仍存活
17:11:45 ×1、17:11:53 ×1                ← 新 harness
```

用户侧**没有旧窗口**，这些进程不可见，只能通过进程列表发现。

### 2. 重启链路（app.asar 内代码）

- preload：`desktopBridge.restartHarness = () => ipcRenderer.invoke(DESKTOP_IPC.restartHarness)`
- main：

```js
ipcMain.handle(DESKTOP_IPC.restartHarness, async (event) => {
  assertMain(event);
  return { ok: await restartDesktop() };
});

restartDesktop = async () => {
  ...
  const session = harnessRestarts.begin(currentUrl);
  if (session === undefined) return false;
  try {
    return await runHarnessRestart(harnessRestartSteps(session.id));
  } catch (error) {
    ...
  }
};
```

- 重启步骤由 `harnessRestartSteps` / `runHarnessRestart` 驱动。

### 3. harness 日志

```
09:05:04  launch requested (startup)
09:08:45  launch requested (startup)
09:11:45  launch requested (startup)
```

每次 `launch requested` 都对应一次 harness 重启，但旧进程不随之退出。

## 影响

- 旧 harness 进程占用内存，长期累积；
- 旧进程可能持有端口/锁/文件句柄，影响新的 harness；
- 用户感知为「重启没生效 / 旧实例还在」，排查成本高。

## 建议修复方向

1. **停止步骤等待退出**：`runHarnessRestart` 在启动新 harness 前，先对旧 harness 子进程执行终止并等待其真正退出（带超时）；
2. **整棵子进程树**：Windows 下用 `taskkill /PID <pid> /T /F` 或等价的 `tree-kill`，确保 Electron 派生的 harness 子进程一并结束；
3. **健康检查**：重启完成后校验旧子进程已消失；失败时在 UI 提示并保留日志；
4. **暴露状态**：为插件/设置页提供「上一次重启是否清理干净」的只读状态，便于自动诊断。

## 附：日志位置

`%APPDATA%\dsh-desktop\logs\harness.log`

## 附加问题：窗口最小化时渲染进程冻结，插件无法触发重启

实测（DSH Desktop 0.15.0，Windows）：

1. 插件宿主到点写入 desktopBridge；
2. 窗口最小化后，页面无法在 90 秒内执行桥调用（轮询定时器与 SSE 推送都未及时派发）；
3. 看门狗清桥并提示手动重启，用户感知为“没重启”。

插件侧已尝试：5 秒轮询、SSE 推送、静音音频保活，最小化状态下均无效。

建议：主窗口设置 `webPreferences.backgroundThrottling = false`，或由主进程在倒计时到点时直接执行 `restartDesktop()`，不再依赖渲染进程。
