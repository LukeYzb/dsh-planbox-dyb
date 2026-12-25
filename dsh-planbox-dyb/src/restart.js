/**
 * 自动重启执行层的持久状态与公共件：预算记录、确认卡、桥看门狗、窗口恢复。
 * 到点调度与 performAutoRestart 仍留 index（依赖巡检与扫描）。
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { PROCESS_BOOT_ID, readAutoRun, updateState, writeAutoRun } from './store.js';
import { countdownQuestionBridge } from './countdown-question.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const wakeScript = path.join(here, '..', 'scripts', 'wake-window.ps1');
// Electron 子进程的 PATH 可能不含 System32：优先用绝对路径。
const powershellExe = (() => {
  const root = process.env.SystemRoot ?? 'C:\\Windows';
  const absolute = path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return fs.existsSync(absolute) ? absolute : 'powershell.exe';
})();

export const AUTO_RESTART_NOTICE_MS = 180 * 1000;
export const BRIDGE_STALE_MS = 5 * 60 * 1000;
export const AUTO_RESTART_BUDGET_MS = 30 * 60 * 1000;

/** 模块级运行态：截止定时器与看门狗（index 的调度逻辑通过它访问）。 */
// 热重载会换模块实例，运行态必须挂到 globalThis，否则旧实例的定时器会残留。
const RESTART_RUNTIME_KEY = Symbol.for('dsh-planbox-dyb:restart-runtime');
export const restartRuntime =
  globalThis[RESTART_RUNTIME_KEY] !== null && typeof globalThis[RESTART_RUNTIME_KEY] === 'object'
    ? globalThis[RESTART_RUNTIME_KEY]
    : (globalThis[RESTART_RUNTIME_KEY] = { deadlineTimer: null, watchdogTimer: null, countdownNoticeAt: 0, deferTimer: null });
for (const key of ['deadlineTimer', 'watchdogTimer', 'countdownNoticeAt', 'deferTimer']) {
  if (!Object.hasOwn(restartRuntime, key)) restartRuntime[key] = null;
}

export function pushAutoRestart(state, fingerprint, via = 'builtin', now = Date.now()) {
  const list = Array.isArray(state?.autoRestarts) ? state.autoRestarts : [];
  const kept = list.filter((entry) => Number.isFinite(Number(entry?.at)) && now - Number(entry.at) <= AUTO_RESTART_BUDGET_MS);
  return [...kept, { at: now, fingerprint: String(fingerprint ?? ''), via }];
}

export function disposeAutoRestartState() {
  countdownQuestionBridge.stop('plugin-disposed');
  if (restartRuntime.deadlineTimer !== null) {
    clearTimeout(restartRuntime.deadlineTimer);
    restartRuntime.deadlineTimer = null;
  }
  if (restartRuntime.watchdogTimer !== null) {
    clearTimeout(restartRuntime.watchdogTimer);
    restartRuntime.watchdogTimer = null;
  }
  if (restartRuntime.deferTimer !== null) {
    clearTimeout(restartRuntime.deferTimer);
    restartRuntime.deferTimer = null;
  }
}

export function scheduleBridgeWatchdog(store, bridgeAt, options = {}) {
  if (restartRuntime.watchdogTimer !== null) clearTimeout(restartRuntime.watchdogTimer);
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 90_000;
  const misses = Number.isFinite(Number(options.misses)) ? Math.max(0, Math.trunc(Number(options.misses))) : 0;
  restartRuntime.watchdogTimer = setTimeout(() => {
    restartRuntime.watchdogTimer = null;
    const state = readAutoRun(store);
    if (Number(state.desktopBridge ?? 0) !== Number(bridgeAt)) return;
    const nextMisses = misses + 1;
    // 客户端明确报告 hasBridge=false：这个 DSH Desktop 版本没有重启接口，
    // 继续等待没有意义。保留待续项，给出“请手动重启”的可见提示。
    if (state.bridgeCapable === false) {
      writeAutoRun(store, {
        ...state,
        desktopBridge: 0,
        bridgeAck: 0,
        restartAt: 0,
        requestedFingerprint: '',
        deferAt: 0,
        status: 'error',
        ranAt: Date.now(),
        message:
          '当前 DSH Desktop 版本未提供自动重启接口，请手动重启；重启后会自动续跑。 / This DSH Desktop build has no restart bridge; restart manually and pending tasks will resume automatically.',
      });
      console.warn('[planbox-dyb] 客户端报告没有重启桥，转为手动重启提示');
      try {
        options.onManualFallback?.();
      } catch {
        /* 通知失败不影响降级 */
      }
      return;
    }
    // 没有能力报告时再等一轮（客户端可能还没开始轮询）。
    if (nextMisses < 2) {
      console.warn(
        `[planbox-dyb] 桌面桥 ${Math.round(timeoutMs / 1000)} 秒内没接住（第 ${nextMisses} 轮），继续等待能力报告`,
      );
      scheduleBridgeWatchdog(store, bridgeAt, { timeoutMs: Math.min(5 * 60_000, timeoutMs * 2), misses: nextMisses });
      return;
    }
    // 两轮都没有 ping/ack：客户端可能没加载，同样转手动重启提示，不清任务、不退额度。
    writeAutoRun(store, {
      ...state,
      desktopBridge: 0,
      bridgeAck: 0,
      restartAt: 0,
      requestedFingerprint: '',
      deferAt: 0,
      status: 'error',
      ranAt: Date.now(),
      message:
        '桌面端没有回应重启请求，请手动重启；重启后会自动续跑。 / The desktop client did not respond to the restart request; restart manually and pending tasks will resume automatically.',
    });
    console.warn('[planbox-dyb] 桌面桥两轮都没有被接住，转为手动重启提示');
    try {
      options.onManualFallback?.();
    } catch {
      /* 通知失败不影响降级 */
    }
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

export function clearRestartWindow(store, state, reason = '', options = {}) {
  countdownQuestionBridge.stop(reason);
  const restartAt = Number(state?.restartAt ?? 0);
  const requested = typeof state?.requestedFingerprint === 'string' ? state.requestedFingerprint : '';
  const bridge = Number(state?.desktopBridge ?? 0);
  const items = Array.isArray(state?.restartItems) ? state.restartItems.length : 0;
  if (restartAt === 0 && requested === '' && bridge === 0 && items === 0) return;
  // 取消/失败时一并清掉本轮捕获的待续项，避免下次重启误续跑；
  // 但「用户叫停 / 额度已用」这类「等下一轮真人发言」的场景要保留 restartItems。
  const keepItems = options.keepItems === true;
  const patch = { restartAt: 0, requestedFingerprint: '', desktopBridge: 0, deferAt: 0 };
  if (!keepItems) patch.restartItems = [];
  updateState(store, patch);
  if (typeof clearLogger === 'function') {
    try {
      clearLogger(reason || 'unknown');
    } catch {
      /* 日志失败不影响清理 */
    }
  }
}

/**
 * 新一句真人发言、且当时没有倒计时在走：解除「本轮已用」额度，
 * 让残留的发现项（例如手动重启后还没被消费的那条）能重新进入倒计时。
 * 有倒计时在走时由 cancelCountdownForActivity 先撤掉窗口，调用方随后仍调用本函数：
 * 这句真人消息就是新一轮，它的回合结束后可以重新起倒计时。
 * @param {object} store - 持久存储。
 * @param {number} seq - 这句真人消息的 seq（仅在没有事件时间时作为兼容兜底）。
 * @param {number} [at] - 这句真人消息的事件时间（epoch ms）；跨会话的 seq 不可比较。
 * @returns {boolean} 是否真的重置了。
 */
export function releaseRestartBudgetForUser(store, seq, at = 0) {
  const state = readAutoRun(store);
  if (state.restartBudgetUsed !== true) return false;
  const next = Number(seq) || 0;
  const eventAt = Number(at) || 0;
  const budgetAt = Number(state.restartBudgetAt ?? 0) || 0;
  if (budgetAt > 0 && eventAt > 0) {
    // 预算占用之后的新真人消息才算新一轮；旧事件重放不能白白释放额度。
    if (eventAt <= budgetAt) return false;
  } else if (budgetAt === 0 && eventAt > 0) {
    // 兼容旧状态：没有预算时间戳时，任何新到达的真实消息都按新一轮处理。
    // 旧实现拿全局 restartBudgetUserSeq 比较不同会话的 seq，低 seq 的新会话会永久卡住。
  } else if (next <= 0 || next <= (Number(state.restartBudgetUserSeq ?? 0) || 0)) {
    return false;
  }
  writeAutoRun(store, {
    ...state,
    restartBudgetUsed: false,
    restartBudgetUserSeq: Math.max(Number(state.restartBudgetUserSeq ?? 0) || 0, next),
    // 新一轮真人发言：上一轮「已取消」的展示标记不再保留。
    suppressedFingerprint: '',
    suppressedAt: 0,
  });
  return true;
}

/**
 * 旧状态没有 restartBudgetAt 时，以加载时刻作为新基线。之后任何会话的新真人
 * 消息都会晚于该时间，可被事件路径或会话尾部兜底识别为新一轮。
 * @param {object} store - 持久存储。
 * @param {number} [now] - 当前时间（epoch ms）。
 * @returns {number} 新写入的预算时间（0 表示不需要迁移）。
 */
export function ensureRestartBudgetTimestamp(store, now = Date.now()) {
  const state = readAutoRun(store);
  if (state.restartBudgetUsed !== true) return 0;
  if (Number(state.restartBudgetAt ?? 0) > 0) return 0;
  const stamp = Number(now) || Date.now();
  writeAutoRun(store, { ...state, restartBudgetAt: stamp });
  return stamp;
}

/**
 * 把一句真人消息的 seq/时间记进额度水位但不释放额度。
 * 保留作兼容 helper：现在真人消息即使撤掉了倒计时，也按「这句就是新一轮」释放预算
 * （见 releaseRestartBudgetForUser 与 user/message 事件路径），事件路径不再调用本函数。
 * @param {object} store - 持久存储。
 * @param {number} seq - 这句真人消息的 seq。
 * @param {number} [at] - 这句真人消息的事件时间（epoch ms）；同时推进预算时间基线，
 *   避免同一句叫停发言被后续时间兜底当成新一轮。
 * @returns {boolean} 是否推进了水位或时间基线。
 */
export function rememberRestartBudgetSeq(store, seq, at = 0) {
  const state = readAutoRun(store);
  const next = Number(seq) || 0;
  const eventAt = Number(at) || 0;
  const currentSeq = Number(state.restartBudgetUserSeq ?? 0) || 0;
  const currentAt = Number(state.restartBudgetAt ?? 0) || 0;
  const nextSeq = Math.max(currentSeq, next);
  const nextAt = Math.max(currentAt, eventAt);
  if (nextSeq <= currentSeq && nextAt <= currentAt) return false;
  writeAutoRun(store, {
    ...state,
    restartBudgetUserSeq: nextSeq,
    restartBudgetAt: nextAt,
  });
  return true;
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
