/**
 * 自动重启执行层的持久状态与公共件：预算记录、确认卡、桥看门狗、窗口恢复。
 * 到点调度与 performAutoRestart 仍留 index（依赖巡检与扫描）。
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { PROCESS_BOOT_ID, readAutoRun, updateState, writeAutoRun } from './store.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const wakeScript = path.join(here, '..', 'scripts', 'wake-window.ps1');
// Electron 子进程的 PATH 可能不含 System32：优先用绝对路径。
const powershellExe = (() => {
  const root = process.env.SystemRoot ?? 'C:\\Windows';
  const absolute = path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return fs.existsSync(absolute) ? absolute : 'powershell.exe';
})();

export const AUTO_RESTART_NOTICE_MS = 60 * 1000;
export const BRIDGE_STALE_MS = 5 * 60 * 1000;
export const AUTO_RESTART_BUDGET_MS = 30 * 60 * 1000;

/** 模块级运行态：确认卡与两个定时器（index 的调度/确认逻辑通过它访问）。 */
// 热重载会换模块实例，运行态必须挂到 globalThis，否则旧实例的定时器/确认卡会残留。
const RESTART_RUNTIME_KEY = Symbol.for('dsh-planbox-dyb:restart-runtime');
export const restartRuntime =
  globalThis[RESTART_RUNTIME_KEY] !== null && typeof globalThis[RESTART_RUNTIME_KEY] === 'object'
    ? globalThis[RESTART_RUNTIME_KEY]
    : (globalThis[RESTART_RUNTIME_KEY] = { prompt: null, deadlineTimer: null, watchdogTimer: null });
for (const key of ['prompt', 'deadlineTimer', 'watchdogTimer']) {
  if (!Object.hasOwn(restartRuntime, key)) restartRuntime[key] = null;
}

export function pushAutoRestart(state, fingerprint, via = 'builtin', now = Date.now()) {
  const list = Array.isArray(state?.autoRestarts) ? state.autoRestarts : [];
  const kept = list.filter((entry) => Number.isFinite(Number(entry?.at)) && now - Number(entry.at) <= AUTO_RESTART_BUDGET_MS);
  return [...kept, { at: now, fingerprint: String(fingerprint ?? ''), via }];
}

export function abortRestartPrompt() {  if (restartRuntime.prompt === null) return;
  try {
    restartRuntime.prompt.controller?.abort();
  } catch {
    /* 撤销失败不影响主流程 */
  }
  restartRuntime.prompt = null;
}

export function disposeAutoRestartState() {
  if (restartRuntime.deadlineTimer !== null) {
    clearTimeout(restartRuntime.deadlineTimer);
    restartRuntime.deadlineTimer = null;
  }
  if (restartRuntime.watchdogTimer !== null) {
    clearTimeout(restartRuntime.watchdogTimer);
    restartRuntime.watchdogTimer = null;
  }
  abortRestartPrompt();
}

export function scheduleBridgeWatchdog(store, bridgeAt, options = {}) {
  if (restartRuntime.watchdogTimer !== null) clearTimeout(restartRuntime.watchdogTimer);
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 90_000;
  // 默认重试一次：窗口刚被唤醒、定时器被节流时，第一轮桥请求经常接不住。
  const retriesLeft = Number.isFinite(Number(options.retriesLeft))
    ? Math.max(0, Math.trunc(Number(options.retriesLeft)))
    : 1;
  restartRuntime.watchdogTimer = setTimeout(() => {
    restartRuntime.watchdogTimer = null;
    const state = readAutoRun(store);
    if (Number(state.desktopBridge ?? 0) !== Number(bridgeAt)) return;
    if (retriesLeft > 0) {
      const again = Date.now();
      writeAutoRun(store, { ...state, desktopBridge: again });
      console.warn(
        `[planbox-dyb] 桌面桥 ${Math.round(timeoutMs / 1000)} 秒内没接住，重试一次（还剩 ${retriesLeft - 1} 次）`,
      );
      scheduleBridgeWatchdog(store, again, { timeoutMs, retriesLeft: retriesLeft - 1 });
      return;
    }
    writeAutoRun(store, {
      ...state,
      desktopBridge: 0,
      // 这次重启没发生：退还额度，用户下一句话还能再试。
      restartBudgetUsed: false,
      status: 'error',
      ranAt: Date.now(),
      message: '桌面端没有接住重启请求（窗口可能被隐藏或定时器被节流），请手动重启一次。 / Desktop did not handle the restart request; please restart manually.',
    });
    console.warn('[planbox-dyb] 桌面桥两轮都没被接住，已清掉标记并退还本轮额度');
  }, timeoutMs);
  restartRuntime.watchdogTimer.unref?.();
}

let clearLogger = null;

/**
 * 注册「倒计时被清掉」的日志回调：排查「为什么没重启」时能看到是谁清的。
 * @param {(reason: string) => void} [fn] - 日志回调。
 */
export function setClearLogger(fn) {
  clearLogger = typeof fn === 'function' ? fn : null;
}

export function clearRestartWindow(store, state, reason = '') {
  abortRestartPrompt();
  const restartAt = Number(state?.restartAt ?? 0);
  const requested = typeof state?.requestedFingerprint === 'string' ? state.requestedFingerprint : '';
  const bridge = Number(state?.desktopBridge ?? 0);
  const items = Array.isArray(state?.restartItems) ? state.restartItems.length : 0;
  if (restartAt === 0 && requested === '' && bridge === 0 && items === 0) return;
  // 取消/失败时一并清掉本轮捕获的待续项，避免下次重启误续跑。
  updateState(store, { restartAt: 0, requestedFingerprint: '', desktopBridge: 0, restartItems: [] });
  if (typeof clearLogger === 'function') {
    try {
      clearLogger(reason || 'unknown');
    } catch {
      /* 日志失败不影响清理 */
    }
  }
}

export function resetRestartBudget(store) {
  const state = readAutoRun(store);
  const patch = {};
  if (state.restartBudgetUsed === true) patch.restartBudgetUsed = false;
  // 用户继续对话即视为放弃这一批：倒计时已不在时，残留的待续项一并清掉。
  if (Number(state.restartAt ?? 0) === 0 && Array.isArray(state.restartItems) && state.restartItems.length > 0) {
    patch.restartItems = [];
  }
  if (Object.keys(patch).length === 0) return false;
  updateState(store, patch);
  return patch.restartBudgetUsed === false;
}

export function restorePendingRestart(store, hooks = {}) {
  const pending = readAutoRun(store);
  const at = Number(pending.restartAt ?? 0);
  const now = Number.isFinite(Number(hooks.now)) ? Number(hooks.now) : Date.now();
  const bootId =
    typeof hooks.bootId === 'string' && hooks.bootId !== '' ? hooks.bootId : PROCESS_BOOT_ID;
  if (at > 0) {
    const storedBoot =
      typeof pending.restartBootId === 'string' && pending.restartBootId !== ''
        ? pending.restartBootId
        : typeof pending.bootId === 'string'
          ? pending.bootId
          : '';
    if (storedBoot !== bootId) {
      // 跨进程的旧 deadline 一律作废：不挂 timer，避免双重启；留一条可见提示。
      writeAutoRun(store, {
        ...pending,
        restartAt: 0,
        requestedFingerprint: '',
        restartItems: [],
        canceledNotice: {
          at: now,
          message: '上次重启倒计时已随进程重启取消 / countdown canceled after process restart',
        },
      });
      return 'stale';
    }
    if (at > now) {
      hooks.scheduleDeadline?.(at);
      return 'rescheduled';
    }
    hooks.scheduleTick?.();
    return 'expired';
  }
  return 'idle';
}

/**
 * 到点写桥前先尝试把 DSH 窗口唤回前台：最小化时渲染进程被冻结，
 * 恢复可见后页面才能执行 restartHarness。
 * @returns {Promise<boolean>} 是否执行了唤醒（不保证成功）。
 */
export async function wakeDesktopWindow() {
  if (process.env.DSH_PLANBOX_WAKE_WINDOW === '0') return false;
  const startedAt = Date.now();
  console.log('[planbox-dyb] wake-window start');
  if (process.platform === 'win32') {
    return await new Promise((resolve) => {
      let child;
      try {
        child = spawn(
          powershellExe,
          ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', wakeScript],
          { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] },
        );
      } catch (error) {
        console.warn('[planbox-dyb] wake-window 无法启动：', error?.message ?? error);
        resolve(false);
        return;
      }
      let output = '';
      const finish = (value) => {
        clearTimeout(timer);
        resolve(value);
      };
      const timer = setTimeout(() => {
        try {
          child.kill();
        } catch {
          /* ignore */
        }
        resolve(false);
      }, 12_000);
      timer.unref?.();
      child.stdout?.on('data', (chunk) => {
        output += String(chunk);
      });
      child.on('error', (error) => {
        console.warn('[planbox-dyb] wake-window 启动失败：', error?.message ?? error);
        finish(false);
      });
      child.on('exit', () => {
        const woke = /WAKE=1/.test(output);
        console.log('[planbox-dyb] wake-window', woke ? 'ok' : 'miss', Date.now() - startedAt + 'ms');
        finish(woke);
      });
    });
  }
  if (process.platform === 'darwin') {
    return await new Promise((resolve) => {
      let child;
      try {
        // 仅 activate 不会把最小化窗口还原；补一次 AXMinimized=false（需要辅助功能权限）。
        const wakeScriptMac = `tell application "DSH Desktop" to activate
delay 0.2
try
  tell application "System Events"
    tell process "DSH Desktop"
      set frontmost to true
      try
        set value of attribute "AXMinimized" of window 1 to false
      end try
    end tell
  end tell
end try`;
        child = spawn('osascript', ['-e', wakeScriptMac], {
          stdio: 'ignore',
        });
      } catch {
        resolve(false);
        return;
      }
      const timer = setTimeout(() => {
        try {
          child.kill();
        } catch {
          /* ignore */
        }
        resolve(false);
      }, 3_000);
      timer.unref?.();
      child.on('error', () => {
        clearTimeout(timer);
        resolve(false);
      });
      child.on('exit', (code) => {
        clearTimeout(timer);
        resolve(code === 0);
      });
    });
  }
  return false;
}
