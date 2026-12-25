/**
 * dsh-planbox-dyb — 宿主侧。
 *
 * 做三件事：
 *   1. 发现：扫描会话最后一轮（真实用户消息 + 助手消息），命中触发词即登记为待续任务；
 *   2. 续跑：面板手动「继续」，或开关开启时倒计时自动重启后续跑；
 *   3. 查看：模型可用 planbox_list 查看任务；登记与恢复都走侧栏 UI。
 *
 * 不依赖任何 DSH 内部包：只用 Node 内置模块，插件可以在没有 DSH 运行时时被直接 import 做单测。
 * 0.9.2：安装目录内容更新（改插件 / 就地升级）后 tick 仍继续自动链路，重启即加载新代码；
 * 只有目录缺失、或 package.json 在而 index.js 没写完（正在移除/半删除）才停手。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { escapeRegExp, keywordPatterns, summaryTitle, snippetAround, tailOf, turnOfItem, kindOf } from './src/summarize.js';
export { escapeRegExp, keywordPatterns, summaryTitle, snippetAround, tailOf, turnOfItem, kindOf } from './src/summarize.js';
export { isPlanBoxNotice } from './src/messages.js';
import { scrubSecrets } from './scripts/redact.mjs';

import {
  AUTO_MESSAGE_MARKER,
  MARKER_PATTERNS,
  RESUME_PREFIX,
  isAutoPrompt,
  isPlanBoxNotice,
  isInjectedSource,
  markAutoMessage,
  textOf,
} from './src/messages.js';
export {
  AUTO_MESSAGE_MARKER,
  MARKER_PATTERNS,
  RESUME_PREFIX,
  isAutoPrompt,
  isInjectedSource,
  markAutoMessage,
  textOf,
} from './src/messages.js';

import {
  DEFAULT_EXCLUDE_KEYWORDS,
  DEFAULT_KEYWORDS,
  abnormalWindowMs,
  anchorOf,
  detectCandidate,
  isHiddenSeq,
  isAbnormalTurn,
  isSafeRegexSource,
  latestEventTime,
  normalizeAnchor,
  regexListMatches,
  rewindRanges,
  staleRunningMs,
  tailMessages,
  tailTurnState,
} from './src/scan.js';
export {
  DEFAULT_EXCLUDE_KEYWORDS,
  DEFAULT_KEYWORDS,
  abnormalWindowMs,
  anchorOf,
  detectCandidate,
  isAbnormalTurn,
  isSafeRegexSource,
  latestEventTime,
  normalizeAnchor,
  regexListMatches,
  rewindRanges,
  staleRunningMs,
  tailMessages,
  tailTurnState,
} from './src/scan.js';

import {
  CONFIG_LIMIT,
  CONFIG_VERSION,
  DEFAULT_CONFIG,
  LEGACY_DEFAULT_EXCLUDES,
  LEGACY_DEFAULT_KEYWORDS,
  normalizeConfig,
} from './src/config.js';
export {
  CONFIG_LIMIT,
  CONFIG_VERSION,
  DEFAULT_CONFIG,
  LEGACY_DEFAULT_EXCLUDES,
  LEGACY_DEFAULT_KEYWORDS,
  normalizeConfig,
} from './src/config.js';

import {
  renameWithRetry,
  clearRestartState,
  bootStartedAt,
  createStore,
  hardenDataDir,
  PROCESS_BOOT_ID,
  updateState,
  readAutoRun,
  writeAutoRun,
  claimInstanceLease,
  instanceLeaseOwner,
  readJson,
  readJsonForWrite,
  resolveDataDir,
  writeJsonAtomic,
  appendPluginLog,
} from './src/store.js';
export {
  createStore,
  renameWithRetry,
  hardenDataDir,
  readJson,
  readJsonForWrite,
  resolveDataDir,
  writeJsonAtomic,
  appendPluginLog,
} from './src/store.js';

import { sendPrompt, sendPromptWithActiveRetry, withTimeout, isActiveWriteLock } from './src/prompt.js';
export { sendPrompt, sendPromptWithActiveRetry, withTimeout, isActiveWriteLock } from './src/prompt.js';
export { PROCESS_BOOT_ID, updateState } from './src/store.js';

import {
  AUTO_RESTART_BUDGET_MS,
  AUTO_RESTART_NOTICE_MS,
  BRIDGE_STALE_MS,
  clearRestartWindow,
  disposeAutoRestartState,
  ensureRestartBudgetTimestamp,
  pushAutoRestart,
  releaseRestartBudgetForUser,
  restorePendingRestart,
  restartRuntime,
  scheduleBridgeWatchdog,
  wakeDesktopWindow,
  setClearLogger,
} from './src/restart.js';
import { countdownQuestionBridge } from './src/countdown-question.js';
export {
  AUTO_RESTART_BUDGET_MS,
  AUTO_RESTART_NOTICE_MS,
  BRIDGE_STALE_MS,
  clearRestartWindow,
  disposeAutoRestartState,
  ensureRestartBudgetTimestamp,
  pushAutoRestart,
  rememberRestartBudgetSeq,
  releaseRestartBudgetForUser,
  restorePendingRestart,
  restartRuntime,
  scheduleBridgeWatchdog,
  setClearLogger,
} from './src/restart.js';

export const name = 'planbox-dyb';
export const inject = ['connection', 'tools', 'sessionController'];

/**
 * 双实例取证用的实例标识：B1 排查时需要把日志和具体进程/插件实例对上。
 * @param {{ instanceId?: string }} store - 持久存储。
 * @returns {string} 可直接拼进日志的 `bootId=... pid=... instanceId=...`。
 */
function instanceTag(store) {
  return `bootId=${PROCESS_BOOT_ID} pid=${process.pid} instanceId=${store?.instanceId ?? ''}`;
}

/**
 * 关键动作同时写宿主日志和插件自己的 plugin.log：
 * 宿主 harness.log 会整段停写（实测 5 分钟不动），排查时不能只靠它。
 * @param {object} store - 持久存储。
 * @param {string} text - 一行日志。
 */
function plog(store, text) {
  // 日志永远单行：避免换行/控制字符向 harness.log / plugin.log 注入伪行。
  const line = String(text).replace(
    /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g,
    ' ',
  );
  try {
    console.log(`[planbox-dyb] ${line}`);
  } catch {
    /* 宿主日志失败不影响插件 */
  }
  try {
    appendPluginLog(store, line);
  } catch {
    /* 诊断日志失败不影响主流程 */
  }
}

// 事件探针默认关闭：排查宿主事件投递时用 DSH_PLANBOX_EVENT_PROBE=1 打开。
const EVENT_PROBE = process.env.DSH_PLANBOX_EVENT_PROBE === '1';


/** 新旧数据目录都尽量收紧权限；Windows 由 ACL 管理，chmod 失败不阻塞。 */

/** 新目录里没有数据时，从旧 auto-resume 目录复制队列与忽略记录。 */
const SCAN_TTL_MS = 10_000;
/** 按会话持久化缓存的复用窗口；会话 updatedAt 不变时直接复用，避免重启后重读全部会话。 */
const SCAN_PERSIST_TTL_MS = 10 * 60 * 1000;
/** 刚更新过的会话不复用缓存：回合结束时 summary.updatedAt 可能还没追平事件。 */
const RECENT_SESSION_MS = 3_000;
/** 单次扫描最多冷读多少个最近会话（按更新时间倒序）。 */
const SCAN_MAX_SESSIONS = 80;
/** 单次全量扫描的硬超时：宿主 events/list 偶发不 resolve 时释放单飞，避免后续扫描永久排队。 */
const SCAN_HARD_TIMEOUT_MS = 60_000;
/** 额度兜底的会话尾部读取最小间隔：避免用户没说话时每个 tick 都读一次事件。 */
const BUDGET_FALLBACK_MIN_MS = 15_000;
  /** 预算兜底读取会话尾部的消息数；长回合可能把真实用户消息推到 40 条之前。 */
  const BUDGET_FALLBACK_EVENT_MESSAGES = 200;
  /** 到点/状态回落时跨会话核对用户发言的会话上限，避免大 profile 全量串行读取。 */
  const DEADLINE_FALLBACK_MAX_SESSIONS = 80;
let lastBudgetFallbackAt = 0;
let lastBudgetTimeFallbackAt = 0;
/** 扫描时并发读取会话尾部的路数。 */
const SCAN_CONCURRENCY = 6;
/** 异常中断默认只回溯 7 天，避免历史 error/interrupted 会话永远堆在面板里。 */
/**
 * 默认触发/排除词。触发词是固定正则的补充，不是替代：
 * 老版本能识别的“等重启后继续”仍然保留，用户可再追加自己的说法。
 */

/** 助手结尾是否明确说了“重启后再继续/复验/验证”等。 */

/**
 * 由用户触发词生成用于摘要定位的正则。
 */

/**
 * 这条文本是否表达了“等重启后继续”。
 * @param {unknown} text - 用户消息文本。
 * @param {readonly string[]} [keywords] - 用户追加的触发词。
 * @returns {boolean} 是否命中。
 */
// 否定表述：紧挨着「重启」的需求词（不需要重启/无需重启），或「重启」之后对动作的否定。
// 裸「别/勿」是否定，但「特别/分别/个别/区别/级别/类别/性别/识别/告别/派别」里的「别」不是。


/** 只压制“第一个正向动作”被否定的情况；前一个动作已肯定时，不受后文否定影响。 */


/** 去掉正向提醒措辞，避免把「重启后别忘了验证」判成否定。 */

/** 按标点把一句话切成子句（保留给调用方做展示，不再用于否定判断）。 */

/**
 * 文本是否只有否定表述（如「重启后不需要复验」）。
 * @param {unknown} text - 待判断文本。
 * @returns {boolean} 是否命中否定表述。
 */

/**
 * 是否存在“未被否定的”重启表述。
 *
 * 逐次检查「重启」：只有紧挨着的需求否定，或重启之后对动作的否定，才算否定；
 * 逗号不切断正向标记（`重启后，继续`），前面较远的否定词也不误伤
 * （`千万别忘了重启后验证`）。
 * @param {unknown} text - 待判断文本。
 * @returns {boolean} 是否命中。
 */

/**
 * 是否存在“未被否定的”待续表述：命中标记，且没有被局部否定。
 * @param {unknown} text - 待判断文本。
 * @param {readonly string[]} [keywords] - 触发词。
 * @returns {boolean} 是否命中。
 */


/**
 * 把模型给的结构化续跑快照归一化：去空、限长、限条数。
 * 四项全空时返回 null（退回纯文本 prompt）。
 * @param {object} [input] - 原始输入。
 * @returns {{ nextSteps: string[], filesTouched: string[], verifyCommand: string, lastFailedCommand: string } | null} 快照。
 */
export function normalizeSnapshot(input = {}) {
  const list = (value, limit) =>
    (Array.isArray(value) ? value : typeof value === 'string' ? [value] : [])
      .map((entry) => String(entry ?? '').trim())
      .filter((entry) => entry !== '')
      .slice(0, limit);
  const nextSteps = list(input?.nextSteps, 12);
  const filesTouched = list(input?.filesTouched, 20);
  const verifyCommand = String(input?.verifyCommand ?? '').trim().slice(0, 300);
  const lastFailedCommand = String(input?.lastFailedCommand ?? '').trim().slice(0, 300);
  if (nextSteps.length === 0 && filesTouched.length === 0 && verifyCommand === '' && lastFailedCommand === '') {
    return null;
  }
  return { nextSteps, filesTouched, verifyCommand, lastFailedCommand };
}

/**
 * 读取 rewind 插件写入的 replace 区间。rewind 不删除历史，只追加一个
 * `source.kind === "dsh-rewind"` 的 marker，并在记录上带 surfaceOp；PlanBox
 * 必须按这些区间过滤，否则会把已被回退隐藏的旧回合当成仍可定位。
 * @param {readonly unknown[]} records - sessionController.events() 返回的记录。
 * @returns {{ start: number, end: number }[]} 隐藏的 seq 区间。
 */

/** 记录是否被某次 rewind 隐藏。 */

/**
 * 读事件页的最后一条用户消息和最后一条助手消息。
 * `lastRealUserText` 只认真正的用户输入，跳过 DSH 注入的上下文。
 * @param {readonly unknown[]} records - sessionController.events() 返回的记录。
 * @returns {{ lastUserText: string, lastRealUserText: string, lastAssistantText: string, lastType: string, lastUserAt: number, lastAssistantAt: number }} 尾部消息。
 */

/**
 * 读最后一个回合的结束状态。
 * `kind` 为 DSH 的 turn/end 原因（completed/aborted/error/interrupted/...）；
 * `cause` 为 aborted 的子原因（user/parent/disposed/legacy/hook），其他 kind 为空串；
 * 最后一个回合只有 turn/start、没有 turn/end 时 `open` 为 true（崩溃或是仍在中途）。
 * @param {readonly unknown[]} records - sessionController.events() 返回的记录。
 * @returns {{ kind: string, cause: string, open: boolean, message: string, at: number }} 回合状态。
 */

/**
 * 读事件页里出现过的最大回合号。
 * 用于判断“登记锚点比会话最新回合还新”——这是可以确定的缺失。
 * @param {readonly unknown[]} records - sessionController.events() 返回的记录。
 * @returns {number} 最大回合号；没有回合事件时为 0。
 */
export function latestTurnOf(records) {
  if (!Array.isArray(records)) return 0;
  const ranges = rewindRanges(records);
  let latest = 0;
  for (const record of records) {
    const event = record && record.type === 'event' ? record.event : null;
    if (!event || (event.type !== 'turn/start' && event.type !== 'turn/end')) continue;
    if (isHiddenSeq(Number(event.seq ?? record.seq ?? 0), ranges)) continue;
    latest = Math.max(latest, Number(event.data?.turn ?? 0) || 0);
  }
  return latest;
}

/**
 * 取任务对应的“最近一次对话”锚点：优先最后一条真实用户消息，退化为最近回合。
 * 用于面板显示和「查看」时说明是哪一轮对话。
 * @param {readonly unknown[]} records - sessionController.events() 返回的记录。
 * @returns {{ turn: number, seq: number, at: number, messageId: string, kind: string } | null} 锚点。
 */


/**
 * 是否是异常中断（错误、崩溃补记、未正常收尾的回合，或宿主销毁/重启/插件重放留下的
 * aborted + disposed）。用户主动停止（aborted + user）不算。
 */

/**
 * 异常中断的回溯窗口。
 * `DSH_PLANBOX_ABNORMAL_DAYS` 可覆盖：正数为天数，`0` 表示不限制；非法值退回默认 7 天。
 * @returns {number} 毫秒；`Infinity` 表示不限制。
 */

/**
 * 从事件页里取最后一条用户消息的文本。
 * @param {readonly unknown[]} records - sessionController.events() 返回的记录。
 * @returns {string} 最后一条用户消息文本；没有时为空串。
 */
export function lastUserText(records) {
  return tailMessages(records).lastUserText;
}


/**
 * 统一发送会话消息：强制带 AbortSignal，失败统一记录后再抛出。
 * @param {object} controller - sessionController。
 * @param {object} request - prompt 请求体。
 * @param {{timeoutMs?: number, signal?: AbortSignal, label?: string}} [options] - 超时与标签。
 * @returns {Promise<unknown>} 宿主返回值。
 */

/**
 * 统一读-改-写 auto-run：基于最新持久状态打补丁，避免旧快照覆盖。
 * @param {object} store - 持久存储。
 * @param {object|Function} patch - 补丁对象或 (current) => next。
 * @returns {object} 写入后的状态。
 */


/**
 * 写盘前读：瞬时读失败重试几次后抛出，避免用空数据覆盖真实内容。
 * @param {string} file - 目标文件。
 * @param {unknown} fallback - 文件不存在时的默认值。
 * @returns {unknown} 解析结果。
 */

/** Windows 上杀软/索引器可能短暂锁住目标文件，rename 抛 EPERM/EBUSY 属于瞬时失败。 */

/** 同步等待；只用于写盘重试，最长累计约 200ms。 */

/**
 * 覆盖式 rename，遇到瞬时占用就退避重试。
 * @param {string} from - 临时文件。
 * @param {string} to - 目标文件。
 * @param {object} [options] - 测试注入（rename / attempts / delayMs）。
 * @returns {number} 实际尝试次数。
 */



/**
 * 待续任务的持久存储：一个登记队列 + 一份“已忽略的扫描结果”。
 * @param {{ dataDir?: string }} [options] - 数据目录，测试可覆盖。
 */



/**
 * 截取“含关键词的那一段”作为详情，而不是永远取开头。
 * @param {unknown} text - 消息全文。
 * @param {readonly RegExp[]} patterns - 关键词模式。
 * @param {number} [limit] - 片段长度上限。
 * @returns {string} 居中的片段；没有命中时退回开头。
 */

/**
 * 取文本结尾的一段，用于手动登记任务的详情：重要内容通常在最后（下一步/重启后要做什么）。
 * @param {unknown} text - 原文。
 * @param {number} [limit] - 保留的字数上限。
 * @returns {string} 结尾片段；超长时以省略号开头。
 */

function queueItems(store) {
  return store
    .queue()
    .map((entry) => {
      const prompt = typeof entry.prompt === 'string' ? entry.prompt : '';
      const origin = entry.origin === 'model' ? 'model' : 'manual';
      return {
        id: entry.id,
        source: 'queue',
        sessionId: entry.sessionId,
        title: typeof entry.title === 'string' && entry.title !== '' ? entry.title : '未命名任务',
        prompt,
        snippet: tailOf(prompt),
        detailSource: 'prompt',
        origin,
        kind: origin === 'model' ? 'auto' : 'manual',
        note: typeof entry.note === 'string' ? entry.note : '',
        snapshot: entry.snapshot && typeof entry.snapshot === 'object' ? entry.snapshot : null,
        anchor: normalizeAnchor(entry.anchor),
        updatedAt: Number(entry.createdAt ?? Date.now()),
      };
    })
    .sort((left, right) => right.updatedAt - left.updatedAt);
}

/**
 * 手动/模型登记的任务：标题统一取**会话名**，详情取该会话**最后一条助手消息的结尾**（没有助手消息时退回续跑说明结尾）。
 * @param {object} ctx - 宿主上下文。
 * @param {ReturnType<typeof createStore>} store - 持久存储。
 * @param {{ signal?: AbortSignal }} [options] - 选项。
 * @returns {Promise<object[]>} 带标题和详情的登记项。
 */
async function queueItemsWithDetails(ctx, store, options = {}) {
  const base = queueItems(store);
  if (base.length === 0) return base;

  const controller = withTimeout(options.signal, 8_000);
  const summaries = new Map();
  let summariesLoaded = false;
  try {
    const listed = await ctx.sessionController.list({}, controller);
    for (const summary of listed?.items ?? []) {
      if (summary && typeof summary.sessionId === 'string') summaries.set(summary.sessionId, summary);
    }
    summariesLoaded = true;
  } catch {
    /* 取不到摘要时退回登记时的标题 */
  }

  const detailed = [];
  for (const item of base) {
    let assistantText = '';
    let records = null;
    try {
      const page = await ctx.sessionController.events(
        { address: { kind: 'session', sessionId: item.sessionId }, maxMessages: 30 },
        controller,
      );
      records = page?.records;
      assistantText = tailMessages(records).lastAssistantText;
    } catch {
      /* 读不到就用续跑说明兜底 */
    }
    const summary = summaries.get(item.sessionId);
    const anchor = item.anchor ?? normalizeAnchor(anchorOf(records));
    const latestTurn = latestTurnOf(records);
    const hiddenAnchor =
      anchor !== null &&
      anchor !== undefined &&
      Number(anchor.seq ?? 0) > 0 &&
      isHiddenSeq(anchor.seq, rewindRanges(records));
    detailed.push({
      ...item,
      title: summary ? summaryTitle(summary) : item.title,
      snippet: tailOf(assistantText !== '' ? assistantText : item.prompt),
      detailSource: assistantText !== '' ? 'assistant' : 'prompt',
      anchor,
      missing:
        item.missing === true ||
        hiddenAnchor ||
        (summariesLoaded && summary === undefined) ||
        (latestTurn > 0 && Number(anchor?.turn ?? 0) > latestTurn),
    });
  }
  return detailed;
}

/**
 * 判断一个会话的尾部是否构成待续任务：
 * 1. 异常中断（error/interrupted/未正常收尾）单独归为 abnormal，并且只在 `abnormalWindowMs`
 *    窗口内列出（不传或传 Infinity 表示不限制）；
 * 2. 兜底扫描只认用户明确说的“等重启后继续”。
 * @param {object} summary - 会话摘要。
 * @param {ReturnType<typeof tailMessages>} tail - 尾部消息。
 * @param {ReturnType<typeof tailTurnState>} turn - 最后回合状态。
 * @param {{ dismissed: Record<string, number>, now: number, abnormalWindowMs?: number }} options - 判定参数。
 * @returns {object | null} 命中的待续项，或 null。
 */
/**
 * 检测两类自动候选：
 * 1. 最后一条真实用户消息命中「纳入词」且未命中「排除词」→「发现」；
 * 2. 回合异常中断 →「中断」。
 * 两者都先于手动/模型登记任务展示。
 * @param {object} summary - 会话摘要。
 * @param {{lastAssistantText: string}} tail - 会话尾部消息。
 * @param {{open: boolean, at: number, message: string}} turn - 回合状态。
 * @param {object} options - 去重记录、时间与锚点等。
 * @returns {object | null} 候选任务或 null。
 */
/** 逐个正则匹配；单条写错只忽略该条，不影响其余规则。 */

/**
 * 判断用户提供的正则是否「线性安全」：拒绝反向引用、前后顾与嵌套量词。
 * 只是启发式，目标是挡住 `(a+)+$` 这类灾难性回溯，不追求完整语法分析。
 * @param {unknown} source - 正则源码。
 * @returns {boolean} 是否可以安全执行。
 */


/** 判断文本里“重启”和“需要”的间隔，可由 DSH_PLANBOX_RESTART_GAP 覆盖（0–20，默认 10）。 */

/** 助手重启结论的自动收集窗口，可由 DSH_PLANBOX_RESTART_HOURS 覆盖（0 = 不限，默认 24 小时）。 */

/** 助手最后一条消息是否同时提到“重启”和“需要”（间隔内，排除反向说法）。 */

/**
 * 扫描会话最后一轮：真实用户消息与助手消息共用一套关键词，命中即收为待续任务。
 * 这是自动发现的唯一入口；模型登记工具已移除，登记只剩面板手动入口。
 * @param {object} ctx - 宿主上下文（需要 sessionController）。
 * @param {ReturnType<typeof createStore>} store - 持久存储。
 * @param {{ refresh?: boolean, reuseSessions?: boolean, forceSessions?: string[], signal?: AbortSignal, now?: number, scanTimeoutMs?: number }} [options] - 扫描选项。
 * @returns {Promise<{ items: object[], scannedAt: number, scanError?: string }>} 扫描结果。
 */
export async function scanCandidates(ctx, store, options = {}) {
  const now = typeof options.now === 'number' ? options.now : Date.now();
  const cached = store.scanCache;
  if (!options.refresh && cached) {
    if (now - cached.at < SCAN_TTL_MS) return cached.value;
    // 过期缓存先返回，后台更新；但回合刚结束的静默窗口内不补后台扫描——
    // 那时宿主正把最后一条消息推给界面，读会话可能打断实时更新（见 docs/INCIDENT-2026-12-15…）。
    if (Date.now() >= Number(store.scanQuietUntil ?? 0)) {
      void scanCandidates(ctx, store, {
        refresh: true,
        background: true,
        reuseSessions: true,
        now: Date.now(),
      });
    }
    return cached.value;
  }
  // 同一时刻只跑一次全量扫描：回合结束时 turn/end、running=false 连扫与面板刷新/推送会同时要刷新，
  // 并行多份全量扫描会把宿主事件循环压住（表现是回合结束但界面迟迟不显示新消息）。
  // 只复用「同一代」且在飞扫描覆盖本次要求的扫描：invalidateScan 之后必须重新扫，否则回合结束的刷新
  // 会拿到失效前的旧结果；forceSessions / 全量刷新的要求也不能被在飞增量扫描吞掉，
  // 否则新轮次角标会晚、面板「刷新」也不保证整轮重读。
  // 单飞：覆盖本次要求的在飞扫描直接共享；同代但不覆盖（例如不同 forceSessions）、
  // 或跨代的在飞扫描先等它结束再起自己的扫描，避免两份扫描并发把彼此刚写的缓存覆盖成旧值（SA-1）。
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const inFlight = store.scanRefresh;
    if (inFlight === null) break;
    const epochAtCall = store.scanEpoch ?? 0;
    const sameEpoch = (store.scanRefreshEpoch ?? -1) === epochAtCall;
    if (sameEpoch && inFlightCovers(store, options)) {
      const shared = await inFlight.catch(() => null);
      // 等待期间失效：这份结果已作废，按本次要求重新扫，别把旧结果当新鲜数据用。
      if (shared && (store.scanEpoch ?? 0) === epochAtCall) {
        // 若等待期间又有同代新扫描在飞，继续判断它是否也覆盖本次要求。
        if (store.scanRefresh === null || (store.scanRefreshEpoch ?? -1) !== epochAtCall) return shared;
      }
      continue;
    }
    await inFlight.catch(() => null);
  }
  return await startScanTracked(ctx, store, { ...options, now });
}

/** 在飞扫描是否覆盖本次请求的要求（全量刷新、增量刷新、指定会话强制重读）。 */
function inFlightCovers(store, options = {}) {
  const running = store.scanRefreshOptions;
  if (!running) return false;
  const callerFull = options.refresh === true && options.reuseSessions !== true;
  const runningFull = running.refresh === true && running.reuseSessions !== true;
  if (callerFull) return runningFull;
  if (options.refresh === true && running.refresh !== true) return false;
  const forced = Array.isArray(options.forceSessions) ? options.forceSessions : [];
  if (forced.length === 0 || runningFull) return true;
  const covered = new Set(Array.isArray(running.forceSessions) ? running.forceSessions : []);
  return forced.every((id) => covered.has(id));
}

/**
 * 状态回落（回合结束）后补一次扫描；给了 sessionId 时强制重读该会话
 * （回合结束时 summary.updatedAt 可能还没追平最后一条消息，复用缓存会漏掉刚结束的这一轮）。
 * @param {object} ctx - 宿主上下文。
 * @param {ReturnType<typeof createStore>} store - 持久存储。
 * @param {string} [sessionId] - 刚结束的会话。
 * @returns {Promise<object|null>} 扫描结果（失败返回 null）。
 */
export async function scanOnStatusIdle(ctx, store, sessionId = '') {
  return await scanSessionNow(ctx, store, sessionId);
}

/**
 * 立刻为某个会话做一次强制重读扫描（新轮次开始、真人发言到达、回合结束后的延迟扫描都用它）。
 * 真人消息此刻已经落进会话；不依赖不可靠的 `user/message` 事件，也不用等 10 秒刷新点，
 * 角标才能在发出消息后 1 秒内出现。
 * @param {object} ctx - 宿主上下文。
 * @param {ReturnType<typeof createStore>} store - 持久存储。
 * @param {string} [sessionId] - 要强制重读的会话。
 * @returns {Promise<object|null>} 扫描结果（失败返回 null）。
 */
export async function scanSessionNow(ctx, store, sessionId = '') {
  const forced = typeof sessionId === 'string' && sessionId !== '' ? { forceSessions: [sessionId] } : {};
  return await scanCandidates(ctx, store, { refresh: true, reuseSessions: true, ...forced }).catch(
    () => null,
  );
}

/**
 * 新轮次开始（`api-session/status` running=true）时立刻扫一次，强制重读该会话。
 * @param {object} ctx - 宿主上下文。
 * @param {ReturnType<typeof createStore>} store - 持久存储。
 * @param {string} [sessionId] - 刚开跑的会话。
 * @returns {Promise<object|null>} 扫描结果（失败返回 null）。
 */
export async function scanOnStatusRunning(ctx, store, sessionId = '') {
  return await scanSessionNow(ctx, store, sessionId);
}

/**
 * 回合结束后的延迟扫描器：同一会话只挂一个 600ms 定时器，卸载时统一取消。
 * 结束瞬间正是宿主把最后一条消息推给界面的时刻，此时并发读会话可能打断实时更新（见复盘文档）；
 * 也不能不带 forceSessions——回合结束时 summary.updatedAt 可能还没追平，
 * 复用逐会话缓存会漏掉刚结束的这一轮（长回合、助手在结尾写触发句时最明显）。
 * 同时设一个静默窗口（scanQuietUntil）：页面读到过期缓存时不要在窗口内顺手补后台扫描。
 * @param {{ ctx: object, store: ReturnType<typeof createStore>, delayMs?: number, timers?: { setTimeout: (...args: any[]) => any, clearTimeout: (timer: any) => void } }} options
 * @returns {{ schedule: (sessionId?: string) => unknown, cancelAll: () => void, pendingCount: () => number }}
 */
export function createTurnEndScanner({ ctx, store, delayMs = 600, timers = { setTimeout, clearTimeout } }) {
  const pending = new Map();
  const schedule = (sessionId = '') => {
    const key = typeof sessionId === 'string' ? sessionId : '';
    const previous = pending.get(key);
    if (previous !== undefined) timers.clearTimeout(previous);
    store.scanQuietUntil = Date.now() + delayMs + 100;
    const timer = timers.setTimeout(() => {
      pending.delete(key);
      void scanOnStatusIdle(ctx, store, key);
    }, delayMs);
    timer?.unref?.();
    pending.set(key, timer);
    return timer;
  };
  const cancelAll = () => {
    for (const timer of pending.values()) timers.clearTimeout(timer);
    pending.clear();
  };
  return { schedule, cancelAll, pendingCount: () => pending.size };
}

/**
 * 事件丢失兜底配置：
 * `DSH_PLANBOX_FALLBACK_SCAN_MINUTES`（默认 5；0 关闭）与
 * `DSH_PLANBOX_FALLBACK_SCAN_MAX`（默认 3；0 关闭）。
 * @returns {{ idleMs: number, maxScans: number }} 间隔（毫秒）与次数上限；0 表示关闭。
 */
export function eventLossFallbackConfig() {
  const read = (name, fallback) => {
    const raw = process.env[name];
    if (raw === undefined || raw.trim() === '') return fallback;
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0) return fallback;
    return value;
  };
  const minutes = read('DSH_PLANBOX_FALLBACK_SCAN_MINUTES', 5);
  const maxScans = Math.floor(read('DSH_PLANBOX_FALLBACK_SCAN_MAX', 3));
  return { idleMs: minutes > 0 ? minutes * 60_000 : 0, maxScans };
}

/**
 * 事件全丢时的兜底重扫：长时间收不到 `session/event` 与 `api-session/status` 后，
 * 低频（默认每 5 分钟）且有限次（默认 3 次）地做一次全量重扫 + 巡检；
 * 一旦重新收到事件，次数清零。只补“事件全丢”的漏，不做常驻轮询。
 * @param {{ runScan: () => unknown, afterScan?: () => void, idleMs?: number, maxScans?: number, now?: () => number, timers?: { setTimeout: Function, clearTimeout: Function } }} [options] - 选项。
 * @returns {{ noteEvent: () => void, dispose: () => void, fallbackScans: () => number, pendingTimer: () => boolean }} 控制器。
 */
export function createEventLossFallback({
  runScan,
  afterScan,
  idleMs = eventLossFallbackConfig().idleMs,
  maxScans = eventLossFallbackConfig().maxScans,
  now = () => Date.now(),
  timers = { setTimeout, clearTimeout },
} = {}) {
  const interval = Number(idleMs);
  const limit = Number(maxScans);
  const enabled =
    Number.isFinite(interval) && interval > 0 && Number.isFinite(limit) && limit > 0 && typeof runScan === 'function';
  let lastEventAt = now();
  let scans = 0;
  let timer = null;
  let disposed = false;
  const clearTimer = () => {
    if (timer !== null) {
      timers.clearTimeout(timer);
      timer = null;
    }
  };
  const schedule = () => {
    if (!enabled || disposed) return;
    clearTimer();
    const wait = Math.max(1, interval - Math.max(0, now() - lastEventAt));
    timer = timers.setTimeout(check, wait);
    timer?.unref?.();
  };
  const check = () => {
    timer = null;
    if (!enabled || disposed) return;
    if (now() - lastEventAt < interval) {
      schedule();
      return;
    }
    // 有限次：本轮事件静默期用满 maxScans 次后停止，直到重新收到事件清零。
    if (scans >= limit) return;
    scans += 1;
    lastEventAt = now();
    let pending;
    try {
      pending = Promise.resolve(runScan());
    } catch {
      pending = Promise.resolve();
    }
    pending
      .catch(() => {})
      .finally(() => {
        if (disposed) return;
        try {
          afterScan?.();
        } catch {
          /* 巡检调度失败不影响下一次兜底 */
        }
        schedule();
      });
  };
  const noteEvent = () => {
    lastEventAt = now();
    scans = 0;
    // 已挂着的定时器会在到点时按新的 lastEventAt 重算等待；只在没有定时器（含次数用尽）时重新安排。
    if (timer === null) schedule();
  };
  const dispose = () => {
    disposed = true;
    clearTimer();
  };
  schedule();
  return { noteEvent, dispose, fallbackScans: () => scans, pendingTimer: () => timer !== null };
}

/** 单飞调度：同一代且在飞扫描覆盖本次要求时复用同一个 Promise；跨代或要求更高时另起。 */
function startScanTracked(ctx, store, options) {
  const epoch = store.scanEpoch ?? 0;
  if (
    store.scanRefresh !== null &&
    (store.scanRefreshEpoch ?? -1) === epoch &&
    inFlightCovers(store, options)
  ) {
    return store.scanRefresh;
  }
  const hardTimeoutMs =
    Number(options?.scanTimeoutMs) > 0 ? Number(options.scanTimeoutMs) : SCAN_HARD_TIMEOUT_MS;
  // 必须同步调用 scanSessions：它一进入就捕获 scanEpoch；若延后到微任务，
  // 调用方在返回后立即失效扫描时，旧请求会被错误地当成新一代扫描。
  const work = Promise.resolve(scanSessions(ctx, store, options)).catch(() => null);
  let timer = null;
  const guard = new Promise((resolve) => {
    timer = setTimeout(() => {
      // 超时后推进代际：迟到的扫描结果不会再写回缓存/粘性状态。
      if (typeof store.invalidateScan === 'function') store.invalidateScan();
      else store.scanEpoch = (store.scanEpoch ?? 0) + 1;
      resolve(null);
    }, Math.max(1, hardTimeoutMs));
  });
  const tracked = Promise.race([work, guard]).catch(() => null);
  store.scanRefresh = tracked;
  store.scanRefreshEpoch = epoch;
  store.scanRefreshOptions = options;
  tracked.finally(() => {
    if (timer !== null) clearTimeout(timer);
    if (store.scanRefresh === tracked) {
      store.scanRefresh = null;
      store.scanRefreshEpoch = null;
      store.scanRefreshOptions = null;
    }
  });
  return tracked;
}

/**
 * 异常中断的恢复尝试只在当前进程内存里登记：宿主重启后旧回合不再有结果，
 * 下次扫描自然会重新看到该中断项。attempt 只用于隐藏“已投递、尚未等到回合结果”的项。
 */
const abnormalResumeAttempts = new WeakMap();

/** 等待回合结果的 attempt 最长保留时间；超过后按未知结果释放，避免永久隐藏。 */
function abnormalAttemptTtlMs() {
  const raw = Number(process.env.DSH_PLANBOX_PENDING_TTL_MINUTES ?? 120);
  const minutes = Number.isFinite(raw) && raw > 0 ? raw : 120;
  return minutes * 60_000;
}

function abnormalAttemptMap(store) {
  let map = abnormalResumeAttempts.get(store);
  if (!map) {
    map = new Map();
    abnormalResumeAttempts.set(store, map);
  }
  return map;
}

/** 仍在等待回合结果的异常中断恢复；过期视为结果未知并释放。 */
export function activeAbnormalAttempt(store, sessionId, now = Date.now()) {
  if (typeof sessionId !== 'string' || sessionId === '') return null;
  const map = abnormalAttemptMap(store);
  const attempt = map.get(sessionId);
  if (!attempt) return null;
  const sentAt = Number(attempt.sentAt ?? 0) || 0;
  if (sentAt > 0 && now - sentAt > abnormalAttemptTtlMs()) {
    map.delete(sessionId);
    return null;
  }
  return attempt;
}

function activeAbnormalAttempts(store, now = Date.now()) {
  const result = {};
  for (const sessionId of [...abnormalAttemptMap(store).keys()]) {
    const attempt = activeAbnormalAttempt(store, sessionId, now);
    if (attempt) result[sessionId] = attempt;
  }
  return result;
}

function beginAbnormalAttempt(store, item, now = Date.now()) {
  const stamp = Number(now);
  const attempt = {
    id: randomUUID(),
    itemId: String(item.id ?? ''),
    sessionId: String(item.sessionId ?? ''),
    baseTurn: Number(item.turn ?? item.anchor?.turn ?? 0) || 0,
    targetTurn: 0,
    sentAt: Number.isFinite(stamp) && stamp > 0 ? stamp : Date.now(),
  };
  if (attempt.sessionId !== '') abnormalAttemptMap(store).set(attempt.sessionId, attempt);
  return attempt;
}

function abandonAbnormalAttempt(store, attempt) {
  if (!attempt || !attempt.sessionId) return;
  const map = abnormalAttemptMap(store);
  if (map.get(attempt.sessionId)?.id === attempt.id) map.delete(attempt.sessionId);
}

/** 收到 turn/start：记录该恢复尝试的目标回合；更早的回合结束不会结算它。 */
export function noteAbnormalAttemptTurnStart(store, sessionId, turn) {
  if (typeof sessionId !== 'string' || sessionId === '') return;
  const attempt = abnormalAttemptMap(store).get(sessionId);
  const nextTurn = Number(turn) || 0;
  if (!attempt || nextTurn <= 0) return;
  if (nextTurn > attempt.baseTurn && (attempt.targetTurn === 0 || nextTurn < attempt.targetTurn)) {
    attempt.targetTurn = nextTurn;
  }
}

/**
 * 结算异常恢复尝试：只有目标回合的 turn/end 才能结算，旧回合或无关回合忽略。
 * completed=false 时只释放 attempt，不写 dismissed/consumed，后续扫描会重新产出中断项。
 */
export function settleAbnormalAttempt(store, sessionId, turn, completed, eventTime = 0) {
  if (typeof sessionId !== 'string' || sessionId === '') return null;
  const map = abnormalAttemptMap(store);
  const attempt = map.get(sessionId);
  if (!attempt) return null;
  const nextTurn = Number(turn) || 0;
  if (nextTurn > 0) {
    if (attempt.targetTurn > 0) {
      if (nextTurn !== attempt.targetTurn) return null;
    } else if (nextTurn <= attempt.baseTurn) {
      return null;
    }
  } else {
    const at = Number(eventTime) || 0;
    if (!(at > 0 && at >= Number(attempt.sentAt ?? 0) - 1_000)) return null;
  }
  map.delete(sessionId);
  return { ...attempt, turn: nextTurn, completed: completed === true };
}

/**
 * 扫描项是否已失效：被忽略，或同一句用户消息已经续跑/挂起等待结算。
 * 失效的项还要从粘性发现里清掉——否则一次旧用户触发会继续压住之后的助手尾句触发。
 * @param {object} item - 扫描发现的候选项（scan / abnormal）。
 * @param {{ dismissedNow: object, consumedNow: object, settledNow: object, pendingNow: object, resumeAttemptsNow?: object }} state - 结算状态。
 * @returns {boolean} 是否应被过滤。
 */
function isStaleScanItem(item, state) {
  if (!item || typeof item !== 'object') return true;
  const ignoredAt = Number(state?.dismissedNow?.[item.sessionId] ?? 0);
  if (ignoredAt > 0 && Number(item.updatedAt ?? 0) <= ignoredAt) return true;
  // 异常中断不按 userSeq 结算：同一句用户消息可以反复被中断；只有本进程内的恢复
  // attempt 尚未结束时隐藏，失败/中断/重启后由 attempt 释放重新显示。
  if (item.source === 'abnormal') {
    return Boolean(state?.resumeAttemptsNow?.[item.sessionId]);
  }
  if (item.source !== 'scan') return false;
  const userSeq = Number(item.userSeq ?? 0) || 0;
  const settledAt = Number(state?.settledNow?.[item.sessionId]?.at ?? 0) || 0;
  if (userSeq > 0) {
    const settled = Math.max(
      Number(state?.consumedNow?.[item.sessionId] ?? 0),
      Number(state?.pendingNow?.[item.sessionId] ?? 0),
    );
    if (userSeq > settled) return false;
    if (item.triggerSource === 'assistant') {
      return !(settledAt > 0 && Number(item.updatedAt ?? 0) > settledAt);
    }
    return true;
  }
  // 没有 userSeq（长回合/自动续跑回合里由助手触发）：seq 账面走不动，改用结算时间水位判断，
  // 否则续跑消费后这一项会永远清不掉（2026-12-17 误报残留的根因之一）。
  if (item.triggerSource === 'assistant') {
    if (settledAt <= 0) return false;
    return Number(item.updatedAt ?? 0) <= settledAt;
  }
  return false;
}

/** 真正的扫描实现（由 scanCandidates 单飞调度）。 */
async function scanSessions(ctx, store, options = {}) {
  const now = typeof options.now === 'number' ? options.now : Date.now();
  const keywordConfig = store.config();
  const epoch = store.scanEpoch ?? 0;
  const controller = withTimeout(options.signal, 20_000);
  const persisted = store.scanSessions();
  const sticky = typeof store.scanSticky === 'function' ? store.scanSticky() : {};
  // 指定会话强制重读：新轮次开始时就算 updatedAt 还没追平，也要立刻读到刚落进去的真人消息。
  const forcedSessions =
    options.forceSessions instanceof Set
      ? options.forceSessions
      : new Set(Array.isArray(options.forceSessions) ? options.forceSessions : []);
  const stickyUpdates = new Map();
  const stickyClears = new Set();
  const nextSessions = { ...persisted };
  const liveSessionIds = new Set();
  const items = [];
  let scanError;
  let listedOk = false;
  // 结算/忽略状态提前读：判断粘性发现是否还“活着”，以及最终过滤已失效的扫描项。
  const dismissedNow = store.dismissed();
  const consumedNow = typeof store.scanConsumed === 'function' ? store.scanConsumed() : {};
  const settledNow = typeof store.scanSettled === 'function' ? store.scanSettled() : {};
  // 挂起超时：默认 120 分钟，可用 DSH_PLANBOX_PENDING_TTL_MINUTES 覆盖；
  // 超时后放回扫描，避免 turn/end 丢失时任务永久隐藏。
  const ttlRaw = Number(process.env.DSH_PLANBOX_PENDING_TTL_MINUTES ?? 120);
  const SCAN_PENDING_TTL_MS = (Number.isFinite(ttlRaw) && ttlRaw > 0 ? ttlRaw : 120) * 60_000;
  const pendingNow = {};
  for (const [sessionId, entry] of Object.entries(
    typeof store.scanPending === 'function' ? store.scanPending() : {},
  )) {
    const seq = Number(entry?.seq ?? entry ?? 0) || 0;
    const at = Number(entry?.at ?? 0) || 0;
    if (seq <= 0) continue;
    if (at > 0 && now - at > SCAN_PENDING_TTL_MS) continue;
    pendingNow[sessionId] = seq;
  }
  const resumeAttemptsNow = activeAbnormalAttempts(store, now);
  const liveState = { dismissedNow, consumedNow, settledNow, pendingNow, resumeAttemptsNow };

  try {
    const listed = await ctx.sessionController.list({}, controller);
    listedOk = true;
    const summaries = new Map();
    for (const summary of listed?.items ?? []) {
      if (summary && typeof summary.sessionId === 'string') {
        summaries.set(summary.sessionId, summary);
        liveSessionIds.add(summary.sessionId);
      }
    }

    const ordered = [...summaries.values()]
      .filter((summary) => summary.origin !== 'subagent')
      .sort((left, right) => Number(right.updatedAt ?? 0) - Number(left.updatedAt ?? 0))
      .slice(0, SCAN_MAX_SESSIONS);

    // 6 路并发读会话尾部；结果按 updatedAt 顺序回填，保持列表稳定。
    const settled = new Array(ordered.length);
    let cursor = 0;
    const worker = async () => {
      while (cursor < ordered.length) {
        const index = cursor;
        cursor += 1;
        const summary = ordered[index];
        const cached = persisted[summary.sessionId];
        const updatedAt = Number(summary.updatedAt ?? 0);
        // 会话没变（updatedAt 相同）就复用上次结果。默认的 refresh（面板「刷新」）仍整轮重读；
        // 回合结束连扫与后台扫描传 reuseSessions，只重读 updatedAt 变化过的会话——
        // 否则每次回合结束都要把几十个会话的 events 重读好几遍，宿主事件循环会被压住。
        // 刚更新过的会话（3 秒内）一律重读：回合结束时 summary.updatedAt 可能还没追平事件，
        // 复用会让新发现晚一轮才被看到（角标显示慢）。
        // DSH 的 summary.updatedAt 只在用户/提示词消息时推进、不随助手输出与 turn/end 变化；
        // 所以在回合进行中（running=true）读到的缓存只是“半截结果”，不能靠 updatedAt 相等复用：
        // 会话仍在跑、或缓存来自 running=true 的时刻，一律重读（宁多不能漏）。
        // 口径类变化（关键词/排除词）走 invalidateScan() 整份作废，不依赖这里。
        if (
          summary.running !== true &&
          cached?.running !== true &&
          !forcedSessions.has(summary.sessionId) &&
          (options.reuseSessions === true || options.refresh !== true) &&
          updatedAt > 0 &&
          (now < updatedAt || now - updatedAt > RECENT_SESSION_MS) &&
          cached &&
          cached.updatedAt === updatedAt &&
          now - cached.at <= SCAN_PERSIST_TTL_MS
        ) {
          const stickyItem = sticky[summary.sessionId]?.item;
          if (stickyItem && isStaleScanItem(stickyItem, liveState)) {
            stickyClears.add(summary.sessionId);
          }
          settled[index] = cached.item ?? stickyItem ?? null;
          continue;
        }
        try {
          const page = await ctx.sessionController.events(
            { address: { kind: 'session', sessionId: summary.sessionId }, maxMessages: 80 },
            controller,
          );
          const records = page?.records;
          const tail = tailMessages(records);
          const turnState = tailTurnState(records);
          const excluded = regexListMatches(tail.lastRealUserText, keywordConfig.excludeKeywords);
          const item = detectCandidate(
            summary,
            tail,
            turnState,
            {
              hint: options.hint ?? store.scanHint?.[summary.sessionId] ?? null,
              dismissed: dismissedNow,
              now,
              anchor: anchorOf(records),
              abnormalWindowMs: options.abnormalWindowMs ?? abnormalWindowMs(),
              keywords: keywordConfig.keywords,
              excludeKeywords: keywordConfig.excludeKeywords,
              assistantSince: Number(options.assistantSince ?? bootStartedAt(PROCESS_BOOT_ID)),
              lastEventAt: latestEventTime(records),
              staleRunningMs: Number(options.staleRunningMs ?? staleRunningMs()),
            },
          );
          // 粘性发现：新的重启要求覆盖旧的；没有新要求时，对话继续不应让已发现的重启任务消失。
          // 排除词只阻止“新触发”，不撤销已经存在的粘性要求。
          // 助手复述触发词不算新要求：不覆盖用户已登记且仍然有效的发现项，避免 snippet 被助手文本顶掉。
          // 但旧的用户触发项已经忽略/续跑/挂起时，它不再是“有效要求”，新的助手触发应正常接替。
          // 已失效的新检测（同一句消息已续跑/被忽略）不算新要求，也不能刷新粘性记录。
          const fresh = item !== null && !isStaleScanItem(item, liveState) ? item : null;
          let keep = fresh;
          const existing = sticky[summary.sessionId]?.item;
          const existingLive =
            existing !== undefined && existing.source === 'scan' && !isStaleScanItem(existing, liveState);
          if (existing !== undefined && !existingLive) stickyClears.add(summary.sessionId);
          if (fresh !== null && fresh.source === 'scan') {
            const isUserTrigger = fresh.triggerSource === 'user';
            const existingIsUser = existingLive && existing?.triggerSource === 'user';
            if (isUserTrigger || !existingIsUser) {
              stickyUpdates.set(summary.sessionId, fresh);
            } else {
              // 助手触发，且已有用户触发项：保留用户项，不覆盖。
              keep = existing;
            }
          } else if (fresh === null) {
            const stickyItem = sticky[summary.sessionId]?.item;
            if (stickyItem && stickyItem.source === 'scan' && existingLive) keep = stickyItem;
          }
          // 中断项仍沿用 2 分钟 prior 保底：异常窗口内的瞬时抖动不把中断项抹掉。
          if (keep === null) {
            const prior = cached?.item;
            const stillAbnormal = isAbnormalTurn(turnState);
            const priorTurn = Number(prior?.turn ?? 0) || 0;
            const currentTurn = Number(turnState.turn ?? 0) || 0;
            if (
              prior &&
              prior.source === 'abnormal' &&
              !excluded &&
              // 新的回合已经开始/已经完成时，旧缓存里的中断项不能再借 2 分钟保底复活。
              stillAbnormal &&
              (priorTurn === 0 || currentTurn === 0 || priorTurn === currentTurn) &&
              now - Number(prior.updatedAt ?? 0) <= 2 * 60_000
            ) {
              keep = prior;
            }
          }
          settled[index] = keep;
          if (updatedAt > 0) {
            nextSessions[summary.sessionId] = {
              updatedAt,
              at: now,
              item: keep ?? null,
              running: summary.running === true,
            };
          }
        } catch {
          settled[index] = null;
        }
      }
    };
    const workers = Math.min(SCAN_CONCURRENCY, ordered.length);
    await Promise.all(Array.from({ length: workers }, () => worker()));
    for (const item of settled) {
      if (item !== null && item !== undefined) items.push(item);
    }
  } catch (error) {
    scanError = String(error?.message ?? error);
  }

  // 已忽略、或同一句用户消息已续跑/挂起等待完成的扫描项不再产出。
  const liveItems = items.filter((item) => !isStaleScanItem(item, liveState));
  const value = {
    items: liveItems,
    scannedAt: now,
    ...(scanError === undefined ? {} : { scanError }),
  };
  if ((store.scanEpoch ?? 0) === epoch) {
    // 发现项数量变化记一行：排查「角标慢」时能直接对上是哪次扫描、什么时候看到的。
    const previousCount = Number.isFinite(store.lastScanCount) ? store.lastScanCount : null;
    store.lastScanCount = value.items.length;
    if (previousCount !== null && previousCount !== value.items.length) {
      plog(store, `扫描：发现项 ${previousCount} → ${value.items.length}`);
    }
    store.scanCache = { at: now, value };
    if (scanError === undefined) {
      try {
        // 只保留当前仍存在的会话：删掉的会话不留在缓存里。
        const pruned = listedOk
          ? Object.fromEntries(
              Object.entries(nextSessions).filter(([sessionId]) => liveSessionIds.has(sessionId)),
            )
          : nextSessions;
        store.saveScanSessions(pruned);
        const mergedSticky = { ...sticky };
        for (const sessionId of stickyClears) {
          delete mergedSticky[sessionId];
        }
        for (const [sessionId, item] of stickyUpdates) {
          mergedSticky[sessionId] = { item, at: now };
        }
        const prunedSticky = listedOk
          ? Object.fromEntries(
              Object.entries(mergedSticky).filter(([sessionId]) => liveSessionIds.has(sessionId)),
            )
          : mergedSticky;
        if (typeof store.saveScanSticky === 'function') {
          store.saveScanSticky(prunedSticky);
        }
        if (listedOk && typeof store.pruneNotes === 'function') {
          store.pruneNotes(liveSessionIds);
        }
      } catch {
        /* 缓存写入失败不影响本次结果 */
      }
    }
  }
  return value;
}

/**
 * 汇总待续任务：登记队列优先，扫描结果补充（同一会话不重复）。
 * @param {object} ctx - 宿主上下文。
 * @param {ReturnType<typeof createStore>} store - 持久存储。
 * @param {{ refresh?: boolean, signal?: AbortSignal, now?: number }} [options] - 选项。
 * @returns {Promise<{ items: object[], queueCount: number, scanCount: number, scannedAt: number, scanError?: string }>} 汇总。
 */

/** 统一任务类别：manual / auto / interrupted。 */

export async function collectPending(ctx, store, options = {}) {
  const [queue, scanned] = await Promise.all([
    queueItemsWithDetails(ctx, store, options),
    scanCandidates(ctx, store, options),
  ]);

  const priority = { auto: 1, interrupted: 2, manual: 3 };
  const merged = new Map();
  for (const item of [...queue, ...scanned.items]) {
    const kind = kindOf(item);
    const normalized = item.kind === kind ? item : { ...item, kind };
    const key =
      turnOfItem(normalized) > 0
        ? `${normalized.sessionId}\u0000${turnOfItem(normalized)}`
        : `id:${normalized.id}`;
    const current = merged.get(key);
    if (current === undefined) {
      merged.set(key, normalized);
      continue;
    }
    const currentPriority = priority[kindOf(current)];
    const nextPriority = priority[kind];
    if (nextPriority > currentPriority) {
      merged.set(key, normalized);
    } else if (
      nextPriority === currentPriority &&
      current.source !== 'queue' &&
      normalized.source === 'queue'
    ) {
      merged.set(key, normalized);
    }
  }

  const items = [...merged.values()]
    .sort((left, right) => right.updatedAt - left.updatedAt)
    .map((item) => ({
      ...item,
      // 所有任务（手动/发现/中断）都带 note：队列备注在 pending.json，其余在 notes.json；
      // 页面每行据此渲染可编辑备注框，自动生成的介绍仍由 snippet 在下方详情保留。
      note:
        item.source === 'queue'
          ? typeof item.note === 'string'
            ? item.note
            : ''
          : typeof store.noteFor === 'function'
            ? store.noteFor(item.id)
            : '',
      suggestion: suggestionFor(item),
    }));
  const visibleQueue = items.filter((item) => item.source === 'queue');
  return {
    items,
    queueCount: visibleQueue.length,
    scanCount: items.length - visibleQueue.length,
    scannedAt: scanned.scannedAt,
    ...(scanned.scanError === undefined ? {} : { scanError: scanned.scanError }),
  };
}

/**
 * 只为指定 id 解析待续项：先查登记队列和上次扫描缓存，缺失的再定向读那一个会话。
 * 用于单条「继续」，避免全量重扫。
 * @param {object} ctx - 宿主上下文。
 * @param {ReturnType<typeof createStore>} store - 持久存储。
 * @param {string[]} ids - 待解析的 id。
 * @param {{ signal?: AbortSignal }} [options] - 选项。
 * @returns {Promise<object[]>} 解析出的待续项。
 */
async function itemsForIds(ctx, store, ids, options = {}) {
  const wanted = new Set(ids);
  const selected = [];
  const seen = new Set();

  for (const item of queueItems(store)) {
    if (!wanted.has(item.id)) continue;
    selected.push(item);
    seen.add(item.id);
  }
  for (const item of store.scanCache?.value?.items ?? []) {
    if (!wanted.has(item.id) || seen.has(item.id)) continue;
    selected.push(item);
    seen.add(item.id);
  }

  const missing = ids.filter(
    (id) => (id.startsWith('scan:') || id.startsWith('abnormal:')) && !seen.has(id),
  );
  if (missing.length === 0) return selected;

  const controller = withTimeout(options.signal, 15_000);
  const summaries = new Map();
  try {
    const listed = await ctx.sessionController.list({}, controller);
    for (const summary of listed?.items ?? []) {
      if (summary && typeof summary.sessionId === 'string') summaries.set(summary.sessionId, summary);
    }
  } catch {
    return selected;
  }

  const dismissed = store.dismissed();
  // 与扫描路径使用同一份关键词配置，避免“扫描能找到、按 id 找不到”或排除词失效。
  const keywordConfig = store.config();
  for (const id of missing) {
    const summary = summaries.get(id.slice(id.indexOf(':') + 1));
    if (!summary || summary.origin === 'subagent') continue;
    try {
      const page = await ctx.sessionController.events(
        { address: { kind: 'session', sessionId: summary.sessionId }, maxMessages: 80 },
        controller,
      );
      const records = page?.records;
      const item = detectCandidate(summary, tailMessages(records), tailTurnState(records), {
        dismissed,
        now: Date.now(),
        anchor: anchorOf(records),
        keywords: keywordConfig.keywords,
        excludeKeywords: keywordConfig.excludeKeywords,
        assistantSince: bootStartedAt(PROCESS_BOOT_ID),
        lastEventAt: latestEventTime(records),
        staleRunningMs: staleRunningMs(),
      });
      // 只接受与请求 id 完全一致的条目：避免请求 abnormal:x 却恢复了 scan:x。
      if (item !== null && item.id === id) selected.push(item);
    } catch {
      /* 单个会话读失败就跳过 */
    }
  }
  return selected;
}

/** 已处理的项从扫描缓存里移除，避免下一次 GET 又看到它。 */
function forgetFromCache(store, doneIds, doneSessions) {
  // 让正在进行的扫描在写入缓存前发现“已忽略/已恢复”，避免旧结果把数字又刷回来。
  store.scanEpoch = (store.scanEpoch ?? 0) + 1;
  const cache = store.scanCache;
  if (!cache) return;
  cache.value = {
    ...cache.value,
    items: cache.value.items.filter((item) => !doneIds.has(item.id)),
  };
}

/**
 * 把结构化快照拼成续跑提示里的一段。
 * @param {object | null} snapshot - 归一化后的快照。
 * @returns {string} 多行文本；无快照时空串。
 */
export function snapshotText(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return '';
  const lines = [];
  if (Array.isArray(snapshot.nextSteps) && snapshot.nextSteps.length > 0) {
    lines.push(`下一步（按顺序）：${snapshot.nextSteps.map((step, index) => `${index + 1}) ${step}`).join('；')}`);
  }
  if (Array.isArray(snapshot.filesTouched) && snapshot.filesTouched.length > 0) {
    lines.push(`涉及文件：${snapshot.filesTouched.join('、')}`);
  }
  if (typeof snapshot.lastFailedCommand === 'string' && snapshot.lastFailedCommand !== '') {
    lines.push(`上次失败的命令：${snapshot.lastFailedCommand}`);
  }
  if (typeof snapshot.verifyCommand === 'string' && snapshot.verifyCommand !== '') {
    lines.push(`改完后验证：${snapshot.verifyCommand}`);
  }
  return lines.join('\n');
}

function resumeTextRaw(item) {
  if (item.source === 'queue' && (item.note || item.prompt)) {
    const queuePrompt = String(item.note || item.prompt);
    const detail = snapshotText(item.snapshot);
    return (
      `${RESUME_PREFIX}DSH 已重启，请继续这个任务：${queuePrompt}` +
      (detail === '' ? '' : `\n上次进度快照：\n${detail}`) +
      '\n（若任务已完成，请简短说明；不要重复已完成的部分。）' +
      '\n(DSH has restarted. Continue this task from where it stopped; if it is already done, say so briefly and do not redo completed work.)'
    );
  }
  if (item.source === 'abnormal') {
    // 异常中断的会话：不能只发“继续”，要明确提醒模型先修复中断异常，再接着做；
    // 同时附英文，兼容英文会话 / 模型。完整上下文本来就在会话里。
    return '修复中断异常然后继续\n(Fix the interruption and continue.)';
  }
  if (item.source === 'scan' && item.prompt) {
    return `${RESUME_PREFIX}DSH 已重启，请继续这个任务：${item.prompt}\n(DSH has restarted. Continue this task from where it stopped.)`;
  }
  return (
    `${RESUME_PREFIX}DSH 已重启。请接着处理本会话里此前标注“等重启后继续”的任务：` +
    '先确认上次做到哪里，再从未完成处继续，不要重做已完成的部分；如果任务已经完成，请简短说明。' +
    '\n(DSH has restarted. Check where you left off, continue from the unfinished part, and do not redo completed work; if the task is done, say so briefly.)'
  );
}

/** 续跑提示：统一加上插件消息标记，避免被当成用户发言。 */
function resumeText(item) {
  return markAutoMessage(resumeTextRaw(item));
}

/**
 * 面板「建议」按钮要填进输入框的文本：就是即将投递的续跑提示，
 * 但去掉 `[自动继续] ` 前缀（手动发送时不该带这个标记）。
 * @param {object} item - 待续项。
 * @returns {string} 建议文本。
 */
export function suggestionFor(item) {
  const text = resumeText(item).replace(AUTO_MESSAGE_MARKER, '');
  return text.startsWith(RESUME_PREFIX) ? text.slice(RESUME_PREFIX.length) : text;
}

/**
 * 恢复异常中断项前再核对一次会话尾部：自动续跑插件可能已经抢先投递，
 * 或者用户已经手动继续。此时不能再重复发一遍「继续」。
 * @param {object} ctx - 宿主上下文。
 * @param {object} item - 待恢复项。
 * @param {Map<string, object>} summaries - 会话摘要。
 * @param {AbortSignal} signal - 取消信号。
 * @returns {Promise<boolean>} 是否仍然是可以恢复的异常中断。
 */
async function abnormalStillPending(ctx, item, summaries, signal) {
  if (item.source !== 'abnormal') return true;
  if (summaries.get(item.sessionId)?.running === true) return false;
  try {
    const page = await ctx.sessionController.events(
      { address: { kind: 'session', sessionId: item.sessionId }, maxMessages: 40 },
      withTimeout(signal, 8_000),
    );
    const records = page?.records;
    const turn = tailTurnState(records);
    const tail = tailMessages(records);
    if (!isAbnormalTurn(turn)) return false;
    if (turn.at > 0 && tail.lastUserAt > turn.at) return false;
    return true;
  } catch {
    // 读不到就按原样尝试；prompt 本身会报错，不会造成重复投递。
    return true;
  }
}

/**
 * 正在投递续跑提示的会话。并发调用不再共享同一个 promise：
 * 同一会话的第二个请求会拿到一条失败结果（`error` 说明正在继续），
 * 而不是把第一个请求的结果原样返回、自己那条却没投递。
 */
const resumingSessions = new Set();

/**
 * 继续指定任务（不传 ids 时全部继续）。
 * @param {object} ctx - 宿主上下文。
 * @param {ReturnType<typeof createStore>} store - 持久存储。
 * @param {{ ids?: string[], signal?: AbortSignal, now?: number }} [options] - 选项。
 * @returns {Promise<{ resumed: number, failed: number, results: object[] }>} 逐项结果。
 */
export async function resumeSelected(ctx, store, options = {}) {
  const ids = Array.isArray(options.ids) && options.ids.length > 0 ? options.ids : null;
  if (ids === null && options.all !== true) {
    throw new Error('未指定任务：请先用 planbox_list 取 id，或显式传 all: true 恢复全部任务。');
  }
  const selected = ids
    ? await itemsForIds(ctx, store, ids, options)
    : (await collectPending(ctx, store, { refresh: true, signal: options.signal })).items;
  if (selected.length > 50) {
    throw new Error(`一次最多恢复 50 条任务（当前 ${selected.length} 条），请分批处理。`);
  }

  const doneIds = new Set();
  const doneSessions = new Set();
  const queueIds = [];
  const dismissedSessions = [];
  const results = [];
  const summaries = new Map();

  if (ids !== null) {
    const selectedIds = new Set(selected.map((item) => item.id));
    for (const id of new Set(ids)) {
      if (selectedIds.has(id)) continue;
      results.push({
        id,
        source: 'unknown',
        ok: false,
        error: '任务不存在或已处理，请刷新面板。',
      });
    }
  }

  if (selected.some((item) => item.source === 'abnormal')) {
    try {
      const listed = await ctx.sessionController.list(
        {},
        withTimeout(options.signal, 8_000),
      );
      for (const summary of listed?.items ?? []) {
        if (summary && typeof summary.sessionId === 'string') {
          summaries.set(summary.sessionId, summary);
        }
      }
    } catch {
      /* 摘要读不到时，后面只靠事件尾部复核 */
    }
  }

  for (const item of selected) {
    if (!(await abnormalStillPending(ctx, item, summaries, options.signal))) {
      // 已被用户或别的插件继续：直接消费掉，避免一直留在待续列表里反复触发重启。
      if (item.source === 'queue') queueIds.push(item.id);
      else dismissedSessions.push({ sessionId: item.sessionId, at: item.updatedAt });
      // 投递成功只挂起：回合正常结束（turn/end completed）才正式记账；
      // 失败/中断会放开，任务还能重新被扫出来。
      if ((item.source === 'scan' || item.source === 'abnormal') && Number(item.userSeq ?? 0) > 0) {
        store.markScanPending(item.sessionId, item.userSeq);
      } else if (item.source === 'scan' && typeof store.markScanSettled === 'function') {
        store.markScanSettled(item.sessionId);
      }
      doneIds.add(item.id);
      doneSessions.add(item.sessionId);
      results.push({ id: item.id, source: item.source, ok: true, skipped: true });
      continue;
    }

    if (resumingSessions.has(item.sessionId)) {
      results.push({
        id: item.id,
        source: item.source,
        ok: false,
        error: '该会话正在继续中，请稍后刷新再试。 / Session is still resuming; refresh and retry.',
      });
      continue;
    }
    if (item.source === 'abnormal' && activeAbnormalAttempt(store, item.sessionId, options.now)) {
      results.push({
        id: item.id,
        source: item.source,
        ok: false,
        error: '上次恢复已发送，正在等待该回合结果，请稍后再试。 / The previous recovery is still awaiting its turn result.',
      });
      continue;
    }

    resumingSessions.add(item.sessionId);
    const attempt = item.source === 'abnormal' ? beginAbnormalAttempt(store, item, options.now) : null;
    try {
      await sendPromptWithActiveRetry(
        ctx.sessionController,
        {
          requestId: `planbox-${randomUUID()}`,
          sessionId: item.sessionId,
          mode: 'queue',
          content: [{ type: 'text', text: resumeText(item) }],
        },
        { timeoutMs: 45_000, signal: options.signal, label: 'resume' },
      );
      if (item.source === 'abnormal') {
        // 异常中断项由 attempt 隐藏；不写 dismissed，也不按 userSeq 记 consumed。
        // 失败/中断/宿主退出后 attempt 释放，后续扫描会重新产出该项。
        if (typeof store.undismiss === 'function') store.undismiss(item.sessionId);
      } else if (item.source === 'queue') {
        // 手动登记项现行设计仍是投递成功即出队。
        queueIds.push(item.id);
      } else {
        // 关键词扫描项沿用原逻辑：隐藏（dismissed）挂起，正常完成才按 userSeq 记账。
        dismissedSessions.push({ sessionId: item.sessionId, at: item.updatedAt });
        if (Number(item.userSeq ?? 0) > 0) {
          store.markScanPending(item.sessionId, item.userSeq);
        } else if (typeof store.markScanSettled === 'function') {
          // 没有 userSeq 的助手触发项：立刻按时间水位结算，续跑后不再残留。
          store.markScanSettled(item.sessionId);
        }
      }
      doneIds.add(item.id);
      doneSessions.add(item.sessionId);
      results.push({ id: item.id, source: item.source, ok: true });
    } catch (error) {
      abandonAbnormalAttempt(store, attempt);
      results.push({
        id: item.id,
        source: item.source,
        ok: false,
        error: String(error?.message ?? error),
        transient: isActiveWriteLock(error),
      });
    } finally {
      resumingSessions.delete(item.sessionId);
    }
  }

  if (queueIds.length > 0) store.remove(queueIds);
  if (dismissedSessions.length > 0) store.dismissMany(dismissedSessions);
  forgetFromCache(store, doneIds, doneSessions);
  const resumed = results.filter((result) => result.ok && result.skipped !== true).length;
  const skipped = results.filter((result) => result.skipped === true).length;
  return { resumed, failed: results.length - resumed - skipped, skipped, results };
}

// ---------------------------------------------------------------------------
// 自动继续：启动后自动续跑 + 空闲自动重启
// ---------------------------------------------------------------------------

/** 本进程的启动标识；缓存在 globalThis 上，热重载重新求值也保持不变。 */
/** 自动续跑最多尝试次数（同一指纹）。 */
const AUTO_MAX_ATTEMPTS = 2;
/** 续跑后的冷却期：同一批任务靠 fingerprint 拦截，这里只防止刚续跑完又立刻连环重启。 */
const AUTO_SILENCE_MS = 60 * 1000;
/** 自动重启前的倒计时提示时长。 */
/** 桥标记的存活时间：超过视为页面没接住，清掉重新计时。 */
/** 重启历史只保留最近 30 分钟，用于面板与排查；不再作为限次总闸。 */

/**
 * 当前宿主是不是 DSH Desktop。
 * 桌面版的宿主由 Electron 主进程用 IPC + desktop-auth 启动，
 * 插件自己 spawn 出来的进程拿不到通道，不能当成有效宿主，只能请客户端走受控重启。
 * @returns {boolean} 是否运行在 Desktop。
 */
export function desktopHostDetected() {
  // 0) Desktop 宿主由 Electron 主进程经 stdio ipc 拉起：process.connected 为真；
  //     CLI/普通 node 进程（含测试）为假。这是最可靠的信号，优先判断。
  if (process.connected === true) return true;
  // 1) 部分版本会显式给出 profile 标记。
  if (typeof process.env.DSH_DESKTOP_PROFILE === 'string' && process.env.DSH_DESKTOP_PROFILE !== '') return true;
  // 2) Desktop 把安装目录指向 app.asar 内的 dsh 包，CLI 安装不会有这一段。
  if (/app\.asar/i.test(String(process.env.DSH_INSTALL_DIR ?? ''))) return true;
  // 3) Desktop 宿主的 argv 会带 dsh-desktop-host / app.asar\dsh；
  //    不能只看 execPath（测试子进程同样是 Desktop exe）。
  if (/dsh-desktop-host|app\.asar[\\/]dsh[\\/]/i.test(process.argv.map(String).join(' '))) return true;
  // 4) Desktop 用自身可执行文件当 node 运行宿主。
  if (/DSH Desktop(?:\.exe)?$/i.test(String(process.env.DSH_NODE_EXECUTABLE ?? ''))) return true;
  // 注意：不能用 process.execPath 判断——DSH 的子进程里 execPath 同样是 DSH Desktop.exe，
  // 会把普通 node 脚本（含测试）误判成 Desktop。
  return false;
}




/** 关闭自动继续时清掉倒计时/待重启状态，避免开关关闭后仍能“立即重启”。 */

/**
 * 记录一次真实执行的自动重启，供窗口限次使用。
 * @param {object} state - 当前 auto-run 状态。
 * @param {string} fingerprint - 本次批次指纹。
 * @param {'desktop' | 'builtin' | 'supervisor'} [via] - 请求方式；写桥不等于真重启，要能回滚。
 * @param {number} [now] - 当前时间。
 * @returns {{at: number, fingerprint: string, via: string}[]} 新的重启记录。
 */

// 模块级状态必须跨 import 共享：热重载会换一个新的模块实例，
// 若把 in-flight 去重留在模块作用域，旧实例的巡检/续跑就挡不住新实例。
const IN_FLIGHT_KEY = Symbol.for('dsh-planbox-dyb:in-flight');
const inFlight =
  globalThis[IN_FLIGHT_KEY] !== null && typeof globalThis[IN_FLIGHT_KEY] === 'object'
    ? globalThis[IN_FLIGHT_KEY]
    : (globalThis[IN_FLIGHT_KEY] = {});
for (const key of ['autoBoot', 'tick']) {
  if (!Object.hasOwn(inFlight, key)) inFlight[key] = null;
}
if (typeof inFlight.restart !== 'boolean') inFlight.restart = false;
if (!Object.hasOwn(inFlight, 'tickAt')) inFlight.tickAt = 0;

/** 巡检最长存活时间：宿主 API 偶发不 resolve，卡死的 tick 会把后续巡检永久挡成 busy。 */
export const TICK_STALE_MS = 60_000;

/**
 * 巡检是否已卡死；记录时间缺失（0/非数字）视为「刚开始」，不算卡死。
 * @param {number} tickAt - 巡检开始时间戳。
 * @param {number} [now] - 当前时间。
 * @param {number} [maxMs] - 上限。
 * @returns {boolean} 是否卡死。
 */
export function tickStalled(tickAt, now = Date.now(), maxMs = TICK_STALE_MS) {
  const at = Number(tickAt);
  if (!Number.isFinite(at) || at <= 0) return false;
  return now - at >= Math.max(0, Number(maxMs) || 0);
}

/**
 * 给可能永不 resolve 的宿主调用加硬超时：到点就返回 fallback，不拖死巡检。
 * @param {Promise<unknown>} promise - 宿主调用。
 * @param {number} ms - 超时。
 * @param {unknown} [fallback] - 超时返回值。
 * @returns {Promise<unknown>} 结果或 fallback。
 */
export function raceWithTimeout(promise, ms, fallback = null) {
  let timer = null;
  const guard = new Promise((resolve) => {
    timer = setTimeout(() => resolve(fallback), Math.max(0, Number(ms) || 0));
  });
  return Promise.race([promise, guard]).finally(() => {
    if (timer !== null) clearTimeout(timer);
  });
}

/**
 * 轮次结束后立刻补一次巡检：短延迟合并同一批状态事件，避免连续触发多次 tick。
 * @param {() => unknown} run - 立即执行的巡检函数。
 * @param {number} [delayMs] - 合并窗口。
 * @returns {{ schedule: () => void, cancel: () => void }} 调度器。
 */
export function createQuickTickScheduler(run, delayMs = 1_200, maxRetries = 2, retryMs = 1_500) {
  let timer = null;
  let retries = 0;
  const fire = (quiet = false) => {
    timer = null;
    let result;
    try {
      result = run(quiet);
    } catch {
      return;
    }
    Promise.resolve(result)
      .then((value) => {
        // 轮次刚结束时机可能还在 running：巡检会返回 busy，稍后重试。
        if (value?.action === 'busy' && retries < maxRetries) {
          retries += 1;
          timer = setTimeout(() => fire(quiet), retryMs);
          return;
        }
        retries = 0;
      })
      .catch(() => {
        retries = 0;
      });
  };
  return {
    schedule(quiet = false) {
      retries = 0;
      if (timer !== null) return;
      timer = setTimeout(() => fire(quiet), delayMs);
    },
    cancel() {
      if (timer === null) return;
      clearTimeout(timer);
      timer = null;
    },
  };
}

/**
 * 回合结束后做一小串安静巡检：默认 +2s / +12s / +22s 各扫一次，
 * 由回合事件驱动，不挂常驻定时器、不空转。
 * @param {(quiet: boolean) => void} schedule - 请求一次巡检。
 * @param {{count?: number, gapMs?: number, firstMs?: number}} [options] - 参数（测试用）。
 * @returns {{ fire: () => void, dispose: () => void }} 触发器。
 */
export function createStatusBurst(schedule, options = {}) {
  const count = Math.max(1, Math.round(Number(options.count ?? 3)) || 3);
  const gapMs = Math.max(0, Number(options.gapMs ?? 10_000));
  const firstMs = Math.max(0, Number(options.firstMs ?? 2_000));
  let timers = [];
  const clear = () => {
    for (const timer of timers) clearTimeout(timer);
    timers = [];
  };
  return {
    fire() {
      clear();
      for (let index = 0; index < count; index += 1) {
        const timer = setTimeout(() => schedule(true), firstMs + index * gapMs);
        timer.unref?.();
        timers.push(timer);
      }
    },
    dispose: clear,
  };
}

/**
 * 新进程启动时清掉上一轮遗留的重启状态。
 * 只清 desktopBridge 不够：restartAt/requestedFingerprint 会跨进程存活，
 * 新进程会认旧 deadline，可能在没弹确认卡的情况下二次重启。
 * @param {object} store - 持久存储。
 * @returns {boolean} 是否真的清掉了。
 */
export function clearStaleBridge(store) {
  const state = readAutoRun(store);
  // 同一进程内的插件重载（安装新构建/热重载）不能清掉倒计时：
  // 交给 restorePendingRestart 重挂或补检，否则会丢倒计时、额度还卡在已用。
  if (state.bootId === PROCESS_BOOT_ID) return false;
  const bridge = Number(state.desktopBridge ?? 0);
  const restartAt = Number(state.restartAt ?? 0);
  const requested = typeof state.requestedFingerprint === 'string' ? state.requestedFingerprint : '';
  if (bridge === 0 && restartAt === 0 && requested === '') return false;
  writeAutoRun(store, {
    ...state,
    desktopBridge: 0,
    restartAt: 0,
    requestedFingerprint: '',
    pendingFingerprint: '',
    // 跨进程时旧倒计时被取消：留下可见提示，不能静默。
    ...(restartAt > 0
      ? {
          canceledNotice: {
            at: Date.now(),
            message: '上次重启倒计时已随进程重启取消 / countdown canceled after process restart',
          },
        }
      : {}),
  });
  return true;
}

/**
 * 会话开始跑（新轮次）时立刻撤掉倒计时。
 * @param {object} store - 持久存储。
 * @returns {boolean} 是否真的撤掉了。
 */
export function cancelCountdownForActivity(store) {
  const state = readAutoRun(store);
  if (Number(state.restartAt ?? 0) === 0 && Number(state.desktopBridge ?? 0) === 0) return false;
  // 用户叫停：只清倒计时窗口（restartAt/desktopBridge/requestedFingerprint），
  // 保留 restartItems；本轮预算由调用方（真人消息事件 / running=false 兜底）
  // 按「这句真人消息就是新一轮」来释放，这样该回合回复完成后仍可因有发现而重新计时。
  updateState(store, { restartAt: 0, requestedFingerprint: '', desktopBridge: 0 });
  countdownQuestionBridge.stop('user-activity');
  return true;
}

/**
 * 重新打开「自动继续」开关时解除上一批的取消压制，否则 ack 会让自动重启永远失效。
 * @param {object} store - 持久存储。
 * @param {object} previous - 改动前的配置。
 * @param {object} patch - 本次提交的字段。
 * @returns {boolean} 是否真的解除了。
 */
export function releaseAckOnEnable(store, previous, patch) {
  if (patch?.autoResume !== true || previous?.autoResume === true) return false;
  const state = readAutoRun(store);
  const hasAck = typeof state.ackFingerprint === 'string' && state.ackFingerprint !== '';
  const hasBudget = Array.isArray(state.autoRestarts) && state.autoRestarts.length > 0;
  if (!hasAck && !hasBudget) return false;
  // 用户重新打开开关＝明确要求再试一次，连窗口限次与进程计数一起放行。
  writeAutoRun(store, {
    ...state,
    ackFingerprint: '',
    autoRestarts: [],
    restartBlocked: false,
    message: '',
  });
  return true;
}

/** 终止分支统一清掉倒计时，避免面板停在「将在 0 秒后重启」。 */

/**
 * 只有真实用户输入才算「继续对话」：注入上下文与插件自带前缀都不算。
 * 事件形状在不同宿主版本里不一致：`data.content` 与 `data.message.content` 都见过，
 * 这里两个都取，避免用户发言被判成空 → 预算不重置、turn/end 不触发巡检。
 * @param {{type: string, data?: object}} event - 会话事件。
 * @returns {boolean} 是否真实用户消息。
 */
export function isRealUserMessage(event) {
  const source = event?.data?.source;
  if (source !== undefined && isInjectedSource(source)) return false;
  const fromMessage = textOf(event?.data?.message?.content);
  const text = fromMessage !== '' ? fromMessage : textOf(event?.data?.content);
  return text !== '' && !isAutoPrompt(text) && !isPlanBoxNotice(text);
}

/**
 * 用户继续对话：重置本轮的一次性重启额度。
 * @param {object} store - 持久存储。
 * @returns {boolean} 是否真的重置了。
 */

/**
 * 检测可能和本插件抢着续跑的其他插件。
 * @param {string[]} bundles - profile 已加载的 bundle 名。
 * @param {string} [self] - 本插件包名。
 * @returns {string[]} 疑似续跑插件。
 */
export function detectResumePlugins(bundles, self = 'dsh-planbox-dyb') {
  return (Array.isArray(bundles) ? bundles : []).filter(
    (name) =>
      typeof name === 'string' &&
      name !== self &&
      /(auto[-_]?resume|auto[-_]?continue|resume|continue)/i.test(name),
  );
}

/**
 * 只保留“锚点之后没有任何新消息”的条目：别的插件已经续跑过的会话直接跳过。
 * @param {object} ctx - 宿主上下文。
 * @param {object[]} items - 待续条目。
 * @param {object} [options] - 测试注入（events）。
 * @returns {Promise<object[]>} 仍可安全续跑的条目。
 */
export async function classifyAnchors(ctx, items, options = {}) {
  const list = Array.isArray(items) ? items : [];
  // 自动链路传 ignoreAdvance：用户后来又发了消息也不算任务已推进（不因此取消重启）。
  const ignoreAdvance = options.ignoreAdvance === true;
  const events = options.events ?? ((sessionId) =>
    ctx.sessionController.events(
      { address: { kind: 'session', sessionId }, maxMessages: 80 },
      withTimeout(undefined, 8_000),
    ));
  const bySession = new Map();
  for (const item of list) {
    const sessionId = item?.sessionId;
    if (typeof sessionId !== 'string' || sessionId === '') continue;
    if (!bySession.has(sessionId)) bySession.set(sessionId, []);
    bySession.get(sessionId).push(item);
  }
  const keep = [];
  const advanced = [];
  const unreadable = [];
  for (const [sessionId, group] of bySession) {
    let records = null;
    try {
      const page = await events(sessionId);
      records = Array.isArray(page?.records) ? page.records : [];
    } catch {
      // 读不到会话：既不能续跑，也不能当成“已推进”，留给下一次巡检再判。
      unreadable.push(...group);
      continue;
    }
    for (const item of group) {
      const anchorSeq = Number(item?.anchor?.seq ?? 0);
      if (anchorSeq > 0) {
        // 锚点之后又出现新的用户消息（另一个插件或用户已经继续过）才跳过；
        // 助手回复、DSH 注入的上下文、被 rewind 隐藏的旧消息都不算“被推进”。
        const ranges = rewindRanges(records);
        const moved = records.some((record) => {
          const event = record?.event ?? record;
          const seq = Number(event?.seq ?? 0);
          if (seq <= anchorSeq || event?.type !== 'user/message') return false;
          if (isInjectedSource(event?.data?.source)) return false;
          if (isHiddenSeq(seq, ranges)) return false;
          return true;
        });
        if (moved && !ignoreAdvance) {
          advanced.push(item);
          continue;
        }
      }
      keep.push(item);
    }
  }
  return { keep, advanced, unreadable };
}

/**
 * 只保留“锚点之后没有任何新消息”的条目。
 * 读失败的条目不会出现在返回值里，需要区分时请用 classifyAnchors()。
 * @param {object} ctx - 宿主上下文。
 * @param {object[]} items - 待续条目。
 * @param {object} [options] - 测试注入（events）。
 * @returns {Promise<object[]>} 仍可安全续跑的条目。
 */
export async function filterUnchangedAnchors(ctx, items, options = {}) {
  const { keep } = await classifyAnchors(ctx, items, options);
  return keep;
}

/**
 * 把“已经不可能再续跑”的条目消费掉：手动条目删除，扫描/中断条目写忽略。
 * 用于锚点已被推进、会话已被其他人继续的情况。
 * @param {object} store - 持久存储。
 * @param {object[]} items - 全部待续条目。
 * @param {object[]} keep - 仍可续跑的条目。
 */
export function settleAdvancedItems(store, items, keep) {
  const keepIds = new Set((Array.isArray(keep) ? keep : []).map((item) => item.id));
  const stale = (Array.isArray(items) ? items : []).filter((item) => !keepIds.has(item.id));
  if (stale.length === 0) return 0;
  const queueIds = stale.filter((item) => item.source === 'queue').map((item) => item.id);
  const dismissed = stale
    .filter((item) => item.source !== 'queue' && typeof item.sessionId === 'string')
    .map((item) => ({ sessionId: item.sessionId, at: Number(item.updatedAt ?? 0) || Date.now() }));
  if (queueIds.length > 0) store.remove(queueIds);
  if (dismissed.length > 0) store.dismissMany(dismissed);
  forgetFromCache(
    store,
    new Set(stale.map((item) => item.id)),
    new Set(stale.map((item) => item.sessionId)),
  );
  return stale.length;
}

/** 「上次自动重启」只在真的续跑/失败时展示，普通启动不弹假回执。 */

export function autoNoticeVisible(auto) {
  if (auto === null || typeof auto !== 'object') return false;
  const status = String(auto.status ?? '');
  if (status === 'error') return true;
  if (status !== 'done') return false;
  return Number(auto.resumed ?? 0) + Number(auto.failed ?? 0) > 0;
}

/**
 * 自动链路（自动重启 / 自动续跑）只处理系统扫描出来的「发现」项（source=scan）：
 * 手动登记（source=queue / origin=manual）、模型登记（origin=model）以及
 * 异常「中断」项（source=abnormal）都留给用户自己审核，不触发自动重启，
 * 避免登记/异常恢复动作本身触发重启循环。
 * @param {object} item - 待续项。
 * @returns {boolean} 是否参与自动链路。
 */
export function autoEligible(item) {
  // 自动链路只处理系统扫描出来的「发现」任务；手动/模型登记与「中断」项都留给面板人工审核。
  if (!item || typeof item !== 'object') return false;
  if (item.source !== 'scan') return false;
  if (item.origin === 'manual' || item.origin === 'model') return false;
  return true;
}

/** 待续任务指纹：id + updatedAt，用来避免同一批任务反复重启。 */
export function pendingFingerprint(items) {
  if (!Array.isArray(items)) return '';
  const parts = items
    .map((item) => `${item?.id ?? ''}@${Number(item?.updatedAt ?? 0)}`)
    .sort();
  const text = parts.join('|');
  let hash = 0;
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) | 0;
  }
  return `${parts.length}-${(hash >>> 0).toString(36)}`;
}

/** 等会话服务就绪；不写死超时，成功拿到列表就返回。 */
async function waitForSessions(ctx, options = {}) {
  const timeout = Number(options.timeoutMs ?? 120_000);
  const interval = Number(options.intervalMs ?? 200);
  const started = Date.now();
  while (Date.now() - started <= timeout) {
    try {
      const listed = await ctx.sessionController.list({}, withTimeout(undefined, 5_000));
      if (listed && Array.isArray(listed.items)) return listed;
    } catch {
      /* 还没就绪，继续等 */
    }
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
  return null;
}

/**
 * 启动后自动续跑全部待续任务；每进程只执行一次。
 * 并发调用复用同一次执行，避免 appReady 重复/巡检重叠时重复发消息。
 * @param {object} ctx - 宿主上下文。
 * @param {ReturnType<typeof createStore>} store - 持久存储。
 * @param {object} [options] - 测试注入（bootId / listed / pending / resume）。
 * @returns {Promise<object>} 执行结果。
 */
/**
 * 用重启前记录的 restartItems 给会话发续跑提示。
 * 与 autoResumeOnBoot 分离：boot 早期服务可能未就绪，失败由巡检重试。
 * @param {object} ctx - 宿主上下文。
 * @param {ReturnType<typeof createStore>} store - 持久存储。
 * @param {object|null} state - 当前状态；空则重新读取。
 * @returns {Promise<number>} 成功投递的会话数。
 */
export async function resumeCarriedSessions(ctx, store, state = null) {
  const current = state ?? readAutoRun(store);
  // 只为「发现」项续跑：旧版本 auto-run.json 里可能残留 manual/abnormal 条目，一并忽略。
  const carried = (Array.isArray(current.restartItems) ? current.restartItems : []).filter(
    (entry) => entry?.source === 'scan',
  );
  if (carried.length === 0) return 0;
  const controller = ctx.get?.('sessionController');
  if (typeof controller?.prompt !== 'function') return 0;
  let resumed = 0;
  const failures = [];
  const failedIds = new Set();
  for (const entry of carried) {
    const sessionId = typeof entry?.sessionId === 'string' ? entry.sessionId : '';
    if (sessionId === '') continue;
    try {
      await sendPrompt(
        controller,
        {
          requestId: `planbox-resume-${Date.now()}-${sessionId}`,
          sessionId,
          mode: 'queue',
          content: [
            {
              type: 'text',
              text: markAutoMessage(
                `${RESUME_PREFIX}DSH 已重启，请继续这个会话里未完成的任务。 / DSH has restarted; continue the unfinished task in this session.`,
              ),
            },
          ],
        },
        { timeoutMs: 15_000, label: 'carried-resume' },
      );
      const carriedSource = String(entry.source ?? '');
      const carriedSeq = Number(entry.userSeq ?? 0) || 0;
      if ((carriedSource === 'scan' || carriedSource === 'abnormal') && carriedSeq > 0) {
        store.markScanPending(sessionId, carriedSeq);
      } else if (carriedSource === 'scan' && typeof store.markScanSettled === 'function') {
        store.markScanSettled(sessionId);
      }
      resumed += 1;
    } catch (error) {
      failures.push(String(error?.message ?? error));
      failedIds.add(sessionId);
    }
  }
  // 只移除成功投递的条目；失败条目保留，下一次 boot 还能重试。
  const remaining = carried.filter((entry) => failedIds.has(entry?.sessionId));
  const now = Date.now();
  writeAutoRun(store, {
    ...readAutoRun(store),
    restartItems: remaining,
    ...(failures.length > 0
      ? {
          status: 'error',
          resumed,
          failed: failures.length,
          ranAt: now,
          message: `续跑提示发送失败：${failures[0] ?? 'unknown'}`,
        }
      : resumed > 0
        ? { status: 'done', resumed, failed: 0, ranAt: now, message: '' }
        : { message: `续跑提示发送失败：${failures[0] ?? 'unknown'}` }),
  });
  if (failures.length > 0) console.warn('[planbox-dyb] 续跑提示失败：', failures.join('；'));
  return resumed;
}

export async function autoResumeOnBoot(ctx, store, options = {}) {
  if (!instanceLeaseOwner(store)) {
    console.log(`[planbox-dyb] auto-resume {"action":"not-owner"} ${instanceTag(store)}`);
    return { skipped: 'not-owner' };
  }
  if (inFlight.autoBoot !== null) return inFlight.autoBoot;
  const run = autoResumeOnBootInner(ctx, store, options);
  inFlight.autoBoot = run;
  try {
    return await run;
  } finally {
    if (inFlight.autoBoot === run) inFlight.autoBoot = null;
  }
}

async function autoResumeOnBootInner(ctx, store, options = {}) {
  // 启动续跑可能跑几十秒：每次写盘都基于最新持久状态，避免覆盖期间的用户操作。
  const freshState = () => ({ ...readAutoRun(store), restartAt: 0, requestedFingerprint: '' });
  const config = store.config();
  if (config.autoResume !== true) {
    clearRestartState(store);
    return { skipped: 'disabled' };
  }
  if (Array.isArray(store.conflictPlugins) && store.conflictPlugins.length > 0) {
    clearRestartState(store);
    return { skipped: 'conflict', plugins: store.conflictPlugins };
  }
  const bootId = options.bootId ?? PROCESS_BOOT_ID;
  const state = { ...readAutoRun(store), restartAt: 0, requestedFingerprint: '' };
  if (state.bootId === bootId) return { skipped: 'already-ran' };

  const listed = Object.hasOwn(options, 'listed') ? options.listed : await waitForSessions(ctx, options);
  if (listed === null || listed === undefined) {
    // 不写 bootId：留给下一次空闲巡检重试，避免启动慢时永久错过自动续跑。
    // 必须保留 autoRestarts：重启历史跨重启保留，不能被一次空扫描清掉。
    writeAutoRun(store, {
      ...freshState(),
      bootId: '',
      ranAt: Date.now(),
      status: 'no-sessions',
      pendingFingerprint: '',
      attemptFingerprint: '',
    });
    return { skipped: 'no-sessions' };
  }

  // 带上旧状态：启动续跑要跑几十秒，中途崩溃时 attempt 上限/lastFailure/ack 不能丢，
  // 否则重启一次就把「同一批最多 2 次」的预算清零。
  writeAutoRun(store, { ...freshState(), bootId, ranAt: Date.now(), status: 'running' });
  try {
    const pending = Object.hasOwn(options, 'pending')
      ? options.pending
      : await collectPending(ctx, store, { refresh: true });
    if (pending?.scanError) console.warn('[planbox-dyb] 扫描失败：', pending.scanError);
    const allItems = Array.isArray(pending?.items) ? pending.items : [];
    // 自动链路只处理系统扫描的「发现」项；手动登记与「中断」项永远留给用户，
    const items = allItems.filter((item) => autoEligible(item));
    if (state.ackFingerprint && pendingFingerprint(items) === state.ackFingerprint) {
      // 已确认的批次：只更新启动标识，不动 ranAt/failed，避免重启后又弹出失败横幅。
      // 已确认批次：保留原 ranAt/failed，避免重启后又弹失败横幅。
      writeAutoRun(store, {
        ...freshState(),
        ranAt: Number(state.ranAt ?? 0),
        failed: Number(state.failed ?? 0),
        bootId,
        status: 'acknowledged',
      });
      return { skipped: 'acknowledged' };
    }
    if (items.length === 0) {
      const carriedResumed = await resumeCarriedSessions(ctx, store, state);
      if (carriedResumed > 0) {
        return { resumed: carriedResumed, failed: 0, items: 0 };
      }
      writeAutoRun(store, {
        ...freshState(),
        bootId,
        ranAt: Date.now(),
        status: 'empty',
        fingerprint: '',
        pendingFingerprint: '',
        attemptFingerprint: '',
        message: '',
      });
      return { resumed: 0, failed: 0, items: 0 };
    }
    let resumable;
    let unreadable = [];
    if (Object.hasOwn(options, 'resumable')) {
      resumable = options.resumable;
    } else {
      const classified = await classifyAnchors(ctx, items, { ...options, ignoreAdvance: true });
      resumable = classified.keep;
      unreadable = classified.unreadable;
    }
    if (!Array.isArray(resumable) || resumable.length === 0) {
      const unreadableIds = new Set(unreadable.map((item) => item.id));
      const stale = items.filter((item) => !unreadableIds.has(item.id));
      settleAdvancedItems(store, stale, []);
      if (unreadableIds.size > 0) {
        // 读不到不等于已推进：条目留在队列里，等下一次巡检再判，也不触发重启。
        writeAutoRun(store, {
          ...freshState(),
          bootId,
          ranAt: Date.now(),
          status: 'anchor-unverified',
          fingerprint: '',
          pendingFingerprint: '',
          attemptFingerprint: '',
        });
        return {
          resumed: 0,
          failed: 0,
          items: items.length,
          skipped: 'unverified',
          unreadable: unreadableIds.size,
        };
      }
      writeAutoRun(store, {
        ...freshState(),
        bootId,
        ranAt: Date.now(),
        status: 'skipped-advanced',
        fingerprint: pendingFingerprint(items),
        pendingFingerprint: '',
        attemptFingerprint: '',
      });
      return { resumed: 0, failed: 0, items: items.length, skipped: 'advanced' };
    }
    const resume = options.resume ?? resumeSelected;
    // 这一批马上在本进程投递：撤掉可能已经挂上的倒计时，避免续跑写回后还留着旧窗口。
    const result = await resume(ctx, store, { ids: resumable.map((item) => item.id), all: false });
    const failedItems = (result?.results ?? []).filter((entry) => entry.ok !== true);
    const resumedCount = Number(result?.resumed ?? 0);
    const now = Date.now();
    const transientFailures = failedItems.filter((entry) => entry.transient === true);
    if (failedItems.length > 0 && transientFailures.length === failedItems.length) {
      // 会话写句柄暂被占用：不是永久失败。保留待续项并留空 bootId，
      // 下一次巡检/boot 会重新尝试；不要消耗 attempt 上限。
      writeAutoRun(store, {
        ...freshState(),
        bootId: '',
        ranAt: now,
        status: 'retry',
        resumed: resumedCount,
        failed: 0,
        fingerprint: '',
        attemptFingerprint: '',
        pendingFingerprint: '',
        attempts: Number(state.attempts ?? 0),
        lastFailure: null,
        restartItems:
          Array.isArray(state.restartItems) && state.restartItems.length > 0
            ? state.restartItems
            : resumable.map((item) => ({
                sessionId: item.sessionId,
                source: item.source,
                userSeq: Number(item.userSeq ?? 0) || 0,
              })),
        message:
          '会话写句柄暂被占用，稍后自动重试。 / The session write handle is busy; retrying shortly.',
      });
      return { resumed: resumedCount, failed: 0, items: items.length, retry: true };
    }
    if (failedItems.length > 0) {
      writeAutoRun(store, {
        ...freshState(),
        bootId,
        ranAt: now,
        status: 'done',
        resumed: resumedCount,
        failed: failedItems.length,
        // 失败后清空处理指纹，让巡检还能再尝试一次（受 attempts 上限约束）。
        fingerprint: '',
        attemptFingerprint: '',
        pendingFingerprint: '',
        restartItems: [],
        attempts: Number(state.attempts ?? 0) + 1,
        lastFailure: {
          at: now,
          fingerprint: pendingFingerprint(items),
          items: failedItems.map((entry) => ({ id: entry.id, error: entry.error })),
        },
      });
    } else {
      writeAutoRun(store, {
        ...freshState(),
        bootId,
        ranAt: now,
        status: 'done',
        resumed: resumedCount,
        failed: 0,
        fingerprint: pendingFingerprint(items),
        pendingFingerprint: '',
        attempts: 0,
        lastFailure: null,
        lastResumedAt: now,
        // 记录自动续跑时的真人消息水位：冷却期内若有更新的真人消息（扫描候选项的
        // userSeq 大于它），说明用户已经重新参与，倒计时不再被冷却挡住。
        lastResumeUserSeq: Number(readAutoRun(store).restartBudgetUserSeq ?? 0) || 0,
        ackFingerprint: '',
        restartBlocked: false,
        restartItems: [],
        message: '',
      });
    }
    return {
      resumed: resumedCount,
      failed: failedItems.length,
      items: items.length,
    };
  } catch (error) {
    writeAutoRun(store, {
      ...freshState(),
      bootId,
      ranAt: Date.now(),
      status: 'error',
      message: String(error?.message ?? error),
      attempts: Number(state.attempts ?? 0) + 1,
      pendingFingerprint: '',
    });
    return { error: String(error?.message ?? error) };
  }
}

/**
 * 是否还有会话正在运行。
 * 自动重启不再用「空闲 N 分钟」做门槛：只要求在真人回合结束后、没有会话仍在运行时，
 * 才允许为待续任务倒计时重启。
 * @param {{ items?: object[] }} listed - 会话列表。
 * @returns {boolean} 是否有 running 会话。
 */
export function hasRunningSession(listed) {
  const items = Array.isArray(listed?.items) ? listed.items : [];
  return items.some((summary) => summary?.running === true);
}

/**
 * 默认重启器：拉起 detached 脚本，由它在旧进程退出后重新执行 dsh。
 * 必须等到 `spawn` 事件再返回成功：spawn 的失败是异步 error 事件，
 * 若此时已经 exit(0)，就再没人把 DSH 拉起来了。
 * @returns {Promise<boolean>} 是否真的拉起来了。
 */
async function spawnRelaunchScript() {
  // 桌面版的宿主由 Electron 主进程持有 IPC，裸拉起的进程接不上，直接放弃。
  if (desktopHostDetected()) return false;
  // 测试/自动化进程绝不能让「内置重启器」真的去拉起 process.argv（测试运行器）：
  // 否则一个超时定时器会让测试无限自我复制，并污染真实的 ~/.dsh/planbox。
  // 显式设置 DSH_PLANBOX_ALLOW_REAL_RELAUNCH=1 可覆盖此保护（生产 CLI 不需要设置）。
  if (realRelaunchSuppressed()) return false;
  const scriptPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'scripts', 'planbox-relaunch.mjs');
  if (!fs.existsSync(scriptPath)) return false;
  let child;
  try {
    child = spawn(process.execPath, [scriptPath], {
      detached: true,
      stdio: 'ignore',
      env: {
        ...process.env,
        PLANBOX_RELAUNCH_PID: String(process.pid),
        PLANBOX_RELAUNCH_ARGV: JSON.stringify(process.argv),
        PLANBOX_RELAUNCH_CWD: process.cwd(),
        // 只有确认非 Desktop 的 CLI 宿主才授权终止旧进程；
        // Desktop 宿主被 SIGTERM 会被 Electron 判定为崩溃，必须走重启桥。
        PLANBOX_RELAUNCH_ALLOW_KILL: '1',
      },
    });
  } catch (error) {
    console.warn('[planbox-dyb] 内置重启器启动失败：', error?.message ?? error);
    return false;
  }
  const started = await new Promise((resolve) => {
    let settled = false;
    const done = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    child.once('spawn', () => done(true));
    child.once('error', (error) => {
      console.warn('[planbox-dyb] 内置重启器启动失败：', error?.message ?? error);
      done(false);
    });
    // 兜底：极端情况下既没有 spawn 也没有 error，不能一直等。
    const timer = setTimeout(() => done(false), 2_000);
    if (typeof timer.unref === 'function') timer.unref();
  });
  if (!started) {
    try {
      child.kill();
    } catch {
      /* 进程可能尚未真正创建 */
    }
    return false;
  }
  child.unref();
  return true;
}

/**
 * 当前进程是否不允许真正拉起重启器。
 * 默认允许生产 CLI；测试运行器、显式 kill switch、以及明显的 test/spec 入口一律拒绝。
 * @returns {boolean} 是否抑制真实 relaunch
 */
function realRelaunchSuppressed() {
  if (process.env.DSH_PLANBOX_ALLOW_REAL_RELAUNCH === '1') return false;
  if (process.env.DSH_PLANBOX_DISABLE_RELAUNCH === '1') return true;
  if (process.env.NODE_TEST_CONTEXT !== undefined) return true;
  const entry = String(process.argv[1] ?? '').replace(/\\/g, '/');
  return /(?:^|\/)(?:test|tests)\/[^/]+\.(?:test|spec)\.[cm]?[jt]s$/i.test(entry);
}

/**
 * 空闲巡检：有待续任务且空闲时请求重启（supervisor 优先，否则内置重启器）。
 * @param {object} ctx - 宿主上下文。
 * @param {ReturnType<typeof createStore>} store - 持久存储。
 * @param {object} [options] - 测试注入（now / listed / pending / spawnRelaunch / exit）。
 * @returns {Promise<{ action: string }>} 本轮动作。
 */
/**
 * 两批待续项是否指同一组会话（用于识别「倒计时还在走、只是指纹变了」）。
 * @param {object[]} left - 已捕获的待续项。
 * @param {object[]} right - 本次扫描到的待续项。
 * @returns {boolean} 是否同一批。
 */
function sameBatchSessions(left, right) {
  const idsOf = (list) =>
    new Set(
      (Array.isArray(list) ? list : [])
        .map((item) => String(item?.sessionId ?? ''))
        .filter((sessionId) => sessionId !== ''),
    );
  const leftIds = idsOf(left);
  const rightIds = idsOf(right);
  if (leftIds.size === 0 || leftIds.size !== rightIds.size) return false;
  for (const id of leftIds) {
    if (!rightIds.has(id)) return false;
  }
  return true;
}

// 30 秒安全巡检的 quiet 模式：这些「没有动作」的结果不写日志，真正起作用的动作照常写。
const QUIET_TICK_ACTIONS = new Set([
  'not-owner',
  'busy',
  'empty',
  'disabled',
  'manual-only',
  'boot-in-flight',
  'no-resumable',
  'unreadable',
  'self-missing',
  'self-replaced',
  'list-failed',
  'silence',
]);

let silenceRetryTimer = null;

/** 续跑冷却结束前补一次 tick，避免冷却结束后还要等下一个事件才弹卡。 */
function scheduleSilenceRetry(store, delayMs) {
  if (silenceRetryTimer !== null) return;
  silenceRetryTimer = setTimeout(() => {
    silenceRetryTimer = null;
    try {
      store?.scheduleTick?.();
    } catch {
      /* 调度失败不影响倒计时 */
    }
  }, Math.max(50, Math.trunc(Number(delayMs) || 0)));
  silenceRetryTimer.unref?.();
}

function clearSilenceRetry() {
  if (silenceRetryTimer === null) return;
  clearTimeout(silenceRetryTimer);
  silenceRetryTimer = null;
}

/** 扫描缓存/粘性发现里的候选项（不改写任何状态）。 */
function scanCandidatesFromCache(store) {
  const items = [];
  try {
    const cacheItems = store?.scanCache?.value?.items;
    if (Array.isArray(cacheItems)) items.push(...cacheItems);
  } catch {
    /* 缓存不可读时跳过 */
  }
  try {
    const sticky = typeof store?.scanSticky === 'function' ? store.scanSticky() : {};
    for (const entry of Object.values(sticky ?? {})) {
      if (entry && entry.item) items.push(entry.item);
    }
  } catch {
    /* 粘性缓存不可读时跳过 */
  }
  return items;
}

/**
 * 自动续跑冷却期内，判断是否已有「更新的真人消息」：扫描候选项中任一可自动续跑的
 * 发现项，其 userSeq 大于续跑时的水位（lastResumeUserSeq），说明用户在续跑后又发了
 * 消息；此时冷却不应再挡住倒计时。
 */
function hasNewUserActivitySinceResume(store, state) {
  const rawBaseline = Number(state?.lastResumeUserSeq);
  const baseline =
    Number.isFinite(rawBaseline) && rawBaseline > 0
      ? rawBaseline
      : Number(state?.restartBudgetUserSeq ?? 0) || 0;
  for (const item of scanCandidatesFromCache(store)) {
    if (!autoEligible(item)) continue;
    if ((Number(item.userSeq ?? 0) || 0) > baseline) return true;
  }
  return false;
}

export async function autoRestartTick(ctx, store, options = {}) {
  const quiet = options.quiet === true;
  // 判断这一轮是「新起倒计时」还是「重复报告已有倒计时」：后者在 quiet 模式下不写日志。
  const beforeArmed = Number(readAutoRun(store).restartAt ?? 0) || 0;
  // 安装目录消失/被替换：不再巡检、不再起倒计时，避免在已被拆除的上下文里继续产生副作用。
  if (selfInstallMissing()) {
    if (!quiet) console.warn('[planbox-dyb] 自身安装目录已不存在，跳过本次巡检');
    return { action: 'self-missing' };
  }
  // 安装目录内容已更新（index.js 已是新版本：开发 junction 里刚保存、或 npm 就地升级）：
  // 这正是「插件改了 → 重启一次加载新代码」的场景，tick 不能跳过——否则约定触发句
  // （「重启：需要验证」）扫到了却不起倒计时，只能手工重启（2026-12-15 08:04 实测：发现项 0→1 后
  // tick 被判 self-replaced 跳过）。目录缺失/半删除仍由 selfInstallMissing 挡住；这里用旧代码按
  // 持久状态继续自动链路，重启即加载新代码。selfFingerprint 可注入，便于回归测试。
  if (selfReplaced(options.selfFingerprint)) {
    if (!selfReplaceNoticed) {
      selfReplaceNoticed = true;
      console.warn('[planbox-dyb] 安装目录内容已更新（新代码已落盘）：继续自动链路，重启后加载新代码');
    }
  }
  if (!instanceLeaseOwner(store)) {
    // 保留 tick {"action":"not-owner"} 原文，ws 侧可直接按子串取证；实例标识附在行尾。
    if (!quiet) console.log(`[planbox-dyb] tick {"action":"not-owner"} ${instanceTag(store)}`);
    return { action: 'not-owner' };
  }
  if (inFlight.tick !== null) {
    if (!tickStalled(inFlight.tickAt)) return { action: 'busy' };
    plog(store, `巡检卡住超过 ${Math.round(TICK_STALE_MS / 1000)}s，放弃旧任务重开一次`);
    inFlight.tick = null;
  }
  inFlight.tickAt = Date.now();
  const run = autoRestartTickInner(ctx, store, options);
  inFlight.tick = run;
  try {
    const result = await run;
    try {
      // 巡检判定写进宿主日志，出问题时能直接看到每个 tick 的决定；行尾带实例标识便于双实例对照。
      // 30 秒安全巡检走 quiet：空转结果不写，只保留真正起作用的动作，避免刷屏。
      const repeatedCountdown =
        result?.action === 'countdown' &&
        beforeArmed > 0 &&
        Number(result.restartAt ?? 0) === beforeArmed;
      if (!(quiet && (QUIET_TICK_ACTIONS.has(result?.action) || repeatedCountdown))) {
        plog(store, `tick ${JSON.stringify(result)} ${instanceTag(store)}`);
      }
    } catch {
      /* 日志失败不影响巡检 */
    }
    return result;
  } finally {
    if (inFlight.tick === run) {
      inFlight.tick = null;
      inFlight.tickAt = 0;
    }
  }
}

async function autoRestartTickInner(ctx, store, options = {}) {
  const epochAtStart = store.scanEpoch ?? 0;
  const config = store.config();
  if (config.autoResume !== true) {
    clearRestartState(store);
    return { action: 'disabled' };
  }
  if (Array.isArray(store.conflictPlugins) && store.conflictPlugins.length > 0) {
    clearRestartState(store);
    return { action: 'conflict', plugins: store.conflictPlugins };
  }
  // 启动续跑还没结束：这一批正在投递，巡检不要同时起倒计时，
  // 否则两边抢同一批任务（实测会出现「倒计时被续跑写回抹掉、确认卡却仍能触发重启」）。
  if (inFlight.autoBoot !== null) return { action: 'boot-in-flight' };
  const now = Number(options.now ?? Date.now());
  const bootId = options.bootId ?? PROCESS_BOOT_ID;
  let state = readAutoRun(store);
  if (typeof state.pendingFingerprint === 'string' && state.pendingFingerprint !== '') {
    return { action: 'pending' };
  }
  // 已经请求过重启、正等页面调桥：不要再起一轮倒计时，否则会反复写 desktopBridge。
  const bridgeAt = Number(state.desktopBridge ?? 0);
  if (bridgeAt > 0) {
    // 桥没有回执：超过 5 分钟视为页面没接住（窗口关了/桥抛错），清掉后重新计时，
    // 避免横幅永远停在「正在重启…」而用户点取消也无效。
    if (now - bridgeAt < BRIDGE_STALE_MS) return { action: 'bridge-pending' };
    // 写桥不等于真重启：进程还活着走到这里，说明这次「重启」没发生，
    // 要把那次重启记录扣回来，否则反复写桥会把历史记录写乱。
    const list = Array.isArray(state.autoRestarts) ? state.autoRestarts : [];
    const kept = list.filter(
      (entry) => !(entry?.via === 'desktop' && Math.abs(Number(entry?.at) - bridgeAt) <= 5_000),
    );
    writeAutoRun(store, {
      ...state,
      desktopBridge: 0,
      autoRestarts: kept,
      // 桥没被接住＝这次重启没发生，把本轮额度也退回来，否则这一批永远 user-limit。
      restartBudgetUsed: false,
      suppressedFingerprint: '',
      suppressedAt: 0,
    });
    // 后续的倒计时写入用的是同一份 state，这里同步更新，避免把扣掉的预算又写回去。
    state.desktopBridge = 0;
    state.autoRestarts = kept;
    state.restartBudgetUsed = false;
    state.suppressedFingerprint = '';
    state.suppressedAt = 0;
  }
  // 启动时没等到会话（大 profile 启动慢）：这里补一次自动续跑。
  if (state.status === 'no-sessions') {
    await autoResumeOnBoot(ctx, store, options);
    return { action: 'boot-retry' };
  }
  // 续跑后的冷却：只挡「扫描出来的」任务，避免助手回复里的“重启后继续”立刻再触发一轮重启。
  // 手动/模型登记的任务必须立刻进倒计时，不被冷却拖住。
  const lastResumedAt = Number(state.lastResumedAt ?? 0);
  if (lastResumedAt > 0 && now - lastResumedAt < AUTO_SILENCE_MS) {
    const queued = typeof store.queue === 'function' ? store.queue() : [];
    if (queued.length === 0 && !hasNewUserActivitySinceResume(store, state)) {
      // 冷却只挡自动续跑回合自己产生的触发；用户在续跑后又发了消息（候选项的
      // userSeq 更新）就立即放行。没有新用户消息时，在冷却结束时补一次 tick，
      // 避免冷却到期后还要等下一个事件才弹卡。
      scheduleSilenceRetry(store, AUTO_SILENCE_MS - (now - lastResumedAt) + 100);
      return { action: 'silence' };
    }
  }

  let listed = options.listed;
  if (listed === undefined) {
    try {
      listed = await ctx.sessionController.list({}, withTimeout(undefined, 8_000));
    } catch {
      return { action: 'list-failed' };
    }
  }
  // 有会话在跑（新轮次开始）就不能重启：把已经挂起的倒计时撤掉，等重新空闲再计时。
  // 不再按「空闲 N 分钟」判 busy：真人回合结束后，只要没有会话仍在运行，就允许为待续任务倒计时。
  if (hasRunningSession(listed)) {
    // 倒计时横幅本身会开一个回合；紧随横幅的 busy 不能清掉倒计时。
    // 真实用户发言由 session/event 的 user/message 分支立即撤销。
    const noticeAt = Number(restartRuntime.countdownNoticeAt ?? 0) || 0;
    const recentNotice = noticeAt > 0 && now - noticeAt < 2 * 60_000;
    if (!recentNotice) clearRestartWindow(store, state, 'busy', { keepItems: true });
    return { action: 'busy' };
  }

  const pending = Object.hasOwn(options, 'pending')
    ? options.pending
    // 巡检必须拿最新扫描：refresh:false 在缓存过期时会返回旧值，导致「刚说的话」晚一轮才被收。
    // 宿主 API 偶发不 resolve：硬超时后按空结果返回，避免把 in-flight 永久占住。
    : await raceWithTimeout(
        // reuseSessions：巡检只要最新判定，不必把每个会话的 events 全读一遍（只有变化过的会话重读）。
        collectPending(ctx, store, { refresh: true, reuseSessions: true }).catch(() => null),
        20_000,
      );
  const allItems = Array.isArray(pending?.items) ? pending.items : [];
  // 自动链路只处理「发现」项（source=scan）；手动/模型登记与「中断」项都留给面板审核。
  const items = allItems.filter((item) => autoEligible(item));
  if (items.length === 0) {
    // 只有跨进程（上一次 boot 遗留）才允许用 restartItems 兜底：
    // 同进程内取消倒计时后，restartItems 可能还在，不能误发「已重启」提示。
    if (typeof state.bootId === 'string' && state.bootId !== '' && state.bootId !== PROCESS_BOOT_ID) {
      const carriedResumed = await resumeCarriedSessions(ctx, store, state);
      if (carriedResumed > 0) {
        return { action: 'carried-resume', resumed: carriedResumed };
      }
    }
    // 启动后即使没有可扫项，也要走一次 boot 续跑：
    // 重启前捕获的任务（restartItems）靠这里兜底，否则永远发不出续跑提示。
    if (typeof state.bootId === 'string' && state.bootId !== '' && state.bootId !== PROCESS_BOOT_ID) {
      const booted = await autoResumeOnBoot(ctx, store, options).catch(() => null);
      if (booted && !booted.skipped) {
        return {
          action: 'boot-resume',
          resumed: Number(booted.resumed ?? 0),
          items: Number(booted.items ?? 0),
        };
      }
    }
    clearRestartWindow(store, state, 'empty');
    return { action: allItems.length === 0 ? 'empty' : 'manual-only' };
  }

  // 只有“锚点之后没有新的用户消息”的条目才值得为它重启；其余直接消费掉。
  let resumable;
  let unreadable = [];
  if (Object.hasOwn(options, 'resumable')) {
    resumable = options.resumable;
  } else {
    const classified = await classifyAnchors(ctx, items, { ...options, ignoreAdvance: true }).catch(() => ({
      keep: [],
      advanced: [],
      unreadable: items,
    }));
    resumable = classified.keep;
    unreadable = classified.unreadable;
  }
  let safe = Array.isArray(resumable) ? resumable : [];
  const safeIds = new Set(safe.map((item) => item.id));
  const unreadableIds = new Set(unreadable.map((item) => item.id));
  const stale = items.filter((item) => !safeIds.has(item.id) && !unreadableIds.has(item.id));
  if (stale.length > 0) settleAdvancedItems(store, stale, []);
  if (safe.length === 0) {
    // 只是"这一轮读不到会话"时不要清倒计时：否则一次瞬时读失败就会把手上的倒计时作废。
    if (unreadableIds.size > 0) return { action: 'unreadable', unreadable: unreadableIds.size };
    clearRestartWindow(store, state, 'no-resumable');
    return { action: 'no-resumable' };
  }

  const fingerprint = pendingFingerprint(safe);
  // await 期间启动续跑/确认卡可能已写过状态；后续判定用最新快照。
  state = readAutoRun(store);
  // 桌面版重启正在延后重试（deferAt>0）：交给 scheduleDesktopRestartRetry 的 3 秒重试，
  // tick 不要执行、也不要重新播报。否则每次指纹漂移（会话 updatedAt 变化，包括「重启中」提示
  // 自己开的那个回合）都会再走一遍 performAutoRestart、再发一条「重启中」，新提示又开一个回合 →
  // busy → 再延后 → 再发……形成自锁（2026-12-15 Mac 实机，15:58 循环）。
  if (Number(state.deferAt ?? 0) > 0) return { action: 'deferred-busy' };
  if (state.ackFingerprint === fingerprint) {
    clearRestartWindow(store, state, 'acknowledged');
    return { action: 'acknowledged' };
  }
  if (state.fingerprint === fingerprint || state.attemptFingerprint === fingerprint) {
    clearRestartState(store);
    return { action: 'already-handled' };
  }
  // resumeSelected 整体抛错时没有 lastFailure，用 attempts 兜底限流；
  // 但只对**同一批**生效，不能因为上一批失败就把新批次永久挡住。
  const failedForThisBatch =
    state.lastFailure?.fingerprint === fingerprint ||
    (typeof state.attemptFingerprint === 'string' && state.attemptFingerprint === fingerprint);
  if (
    state.status === 'error' &&
    Number(state.attempts ?? 0) >= AUTO_MAX_ATTEMPTS &&
    failedForThisBatch
  ) {
    clearRestartWindow(store, state, 'failed-limit');
    return { action: 'failed-limit' };
  }
  // 同一批任务连续失败两次后不再自动重启，交给用户手动处理。
  if (
    state.lastFailure !== null &&
    typeof state.lastFailure === 'object' &&
    state.lastFailure.fingerprint === fingerprint &&
    Number(state.attempts ?? 0) >= AUTO_MAX_ATTEMPTS
  ) {
    clearRestartWindow(store, state, 'failed-limit');
    return { action: 'failed-limit' };
  }

  // 每轮用户发言最多自动重启一次：事件能到就由 session/event 重置；
  // 事件不可用的宿主上，退化为「最新真人消息 seq 比上次占用时更大」来重置，
  // 这样即使一个 session/event 都收不到，用户继续说话后额度也能自动刷新。
  const armedAt = Number(state.restartAt ?? 0) > 0;
  const alreadyArmed = armedAt && state.requestedFingerprint === fingerprint;
  if (!alreadyArmed && armedAt && sameBatchSessions(state.restartItems, safe)) {
    // 倒计时还在走，指纹因会话 updatedAt 变化而漂移：只更新指纹，保留窗口。
    state = { ...state, requestedFingerprint: fingerprint };
    writeAutoRun(store, state);
    plog(store, `倒计时进行中，指纹更新为 ${fingerprint}（窗口保留）`);
    if (store.config()?.chatNotice === false) {
      armCountdownQuestion(ctx, store, safe, Number(state.restartAt ?? 0) || 0, now);
    }
  } else if (!alreadyArmed && state.restartBudgetUsed === true) {
    let maxUserSeq = (Array.isArray(safe) ? safe : []).reduce(
      (max, item) => Math.max(max, Number(item.userSeq ?? 0) || 0),
      0,
    );
    let budgetReleasedByTime = false;
    const budgetAt = Number(state.restartBudgetAt ?? 0) || 0;
    if (
      budgetAt > 0 &&
      typeof ctx?.sessionController?.events === 'function' &&
      now - lastBudgetTimeFallbackAt >= BUDGET_FALLBACK_MIN_MS
    ) {
      // 事件投递不可靠时的跨会话兜底：预算占用后，任意会话尾部出现更新的真实
      // 用户消息，都算新一轮，不能拿不同会话的 userSeq 互相比较。
      const summaries = (Array.isArray(listed?.items) ? listed.items : [])
        .filter(
          (summary) =>
            typeof summary?.sessionId === 'string' &&
            summary.sessionId !== '' &&
            (!(Number(summary.updatedAt ?? 0) > 0) || Number(summary.updatedAt) > budgetAt),
        );
      if (summaries.length > 0) {
        lastBudgetTimeFallbackAt = now;
        const signal = withTimeout(options.signal, 8_000);
        for (const summary of summaries) {
          try {
            const page = await ctx.sessionController.events(
              {
                address: { kind: 'session', sessionId: summary.sessionId },
                maxMessages: BUDGET_FALLBACK_EVENT_MESSAGES,
              },
              signal,
            );
            const tail = tailMessages(page?.records ?? []);
            if (Number(tail.lastRealUserAt ?? 0) > budgetAt) {
              maxUserSeq = Math.max(maxUserSeq, Number(tail.lastRealUserSeq ?? 0) || 0);
              budgetReleasedByTime = true;
              break;
            }
          } catch {
            /* 单个会话读失败就跳过，继续检查其他会话 */
          }
        }
      }
    }
    if (budgetReleasedByTime) {
      // await 期间可能有并发取消/重启状态写入：落盘前重读，避免用旧快照覆盖。
      const latest = readAutoRun(store);
      state = {
        ...latest,
        restartBudgetUsed: false,
        restartBudgetUserSeq: Math.max(Number(latest.restartBudgetUserSeq ?? 0) || 0, maxUserSeq),
        // 新一轮真人发言已释放预算：本轮取消的内部标记一并清掉。
        suppressedFingerprint: '',
        suppressedAt: 0,
      };
      writeAutoRun(store, state);
      plog(store, '检测到预算后的新真人发言（会话尾部核对），重置重启额度');
    }
    if (
      !budgetReleasedByTime &&
      maxUserSeq <= (Number(state.restartBudgetUserSeq ?? 0) || 0) &&
      typeof ctx?.sessionController?.events === 'function' &&
      now - lastBudgetFallbackAt >= BUDGET_FALLBACK_MIN_MS
    ) {
      // 兜底：助手触发的「发现」可能没有 userSeq（长回合/自动续跑回合），session/event 也可能丢；
      // 直接读会话尾部最近的真实用户 seq，判断用户是否已经说了新的一轮。
      const lacking = (Array.isArray(safe) ? safe : []).filter(
        (item) =>
          item.source === 'scan' &&
          item.triggerSource === 'assistant' &&
          Number(item.userSeq ?? 0) <= 0,
      );
      if (lacking.length > 0) {
        lastBudgetFallbackAt = now;
        const signal = withTimeout(options.signal, 8_000);
        for (const item of lacking) {
          const sessionId = typeof item?.sessionId === 'string' ? item.sessionId : '';
          if (sessionId === '') continue;
          try {
            const page = await ctx.sessionController.events(
              { address: { kind: 'session', sessionId }, maxMessages: BUDGET_FALLBACK_EVENT_MESSAGES },
              signal,
            );
            const latest = Number(tailMessages(page?.records ?? []).lastRealUserSeq ?? 0) || 0;
            if (latest > maxUserSeq) maxUserSeq = latest;
          } catch {
            /* 单个会话读失败就跳过，维持 user-limit */
          }
        }
      }
    }
    if (!budgetReleasedByTime) {
      if (maxUserSeq > (Number(state.restartBudgetUserSeq ?? 0) || 0)) {
        state = {
          ...state,
          restartBudgetUsed: false,
          restartBudgetUserSeq: maxUserSeq,
          suppressedFingerprint: '',
          suppressedAt: 0,
        };
        writeAutoRun(store, state);
        plog(store, `检测到新一轮真人发言（seq=${maxUserSeq}），重置重启额度`);
      } else {
        clearRestartWindow(store, readAutoRun(store), 'user-limit', { keepItems: true });
        return { action: 'user-limit' };
      }
    }
  }
  const exit = options.exit ?? ctx.get?.('appExit');
  // 不再有窗口限次/每进程限次：只保留「每轮用户发言最多一次」的用户级预算。
  // 桌面版不看 appExit：到点后交给客户端调 dshDesktop.restartHarness()。
  if (!desktopHostDetected() && typeof exit !== 'function') {
    clearRestartWindow(store, state, 'no-exit');
    writeAutoRun(store, { ...state, restartBlocked: true });
    return { action: 'no-exit' };
  }

  // 倒计时时长可在配置里调（默认 180 秒）；options.noticeMs 仅供测试注入。
  const configNotice = Number(store.config()?.restartNoticeSeconds);
  const noticeMs = Number.isFinite(Number(options.noticeMs))
    ? Math.max(0, Number(options.noticeMs))
    : Number.isFinite(configNotice) && configNotice >= 0
      ? Math.min(600, configNotice) * 1000
      : AUTO_RESTART_NOTICE_MS;
  const requested = typeof state.requestedFingerprint === 'string' ? state.requestedFingerprint : '';
  const restartAt = Number(state.restartAt ?? 0);
  if (noticeMs > 0) {
    if (restartAt === 0 || requested !== fingerprint) {
      // 本 tick 可能已 await 很久（启动续跑同时在跑）：挂倒计时前重读一次，
      // 若这批已经被续跑处理/确认，就不要再起倒计时、更不要挂确认卡。
      const latest = readAutoRun(store);
      if (
        latest.pendingFingerprint === fingerprint ||
        latest.fingerprint === fingerprint ||
        latest.ackFingerprint === fingerprint
      ) {
        clearRestartWindow(store, latest, 'already-handled');
        return { action: 'already-handled' };
      }
      // await 期间扫描代际变化（例如用户又发言触发 invalidateScan）：这批 pending 已过期，
      // 不能再挂倒计时或执行重启；让调度器在下一个合并窗口按最新状态重算。
      if ((store.scanEpoch ?? 0) !== epochAtStart) {
        if (typeof store.scheduleTick === 'function') store.scheduleTick();
        return { action: 'scan-changed' };
      }
      const deadline = now + noticeMs;
      writeAutoRun(store, {
        // 用刚重读的 latest：这次 await 期间启动续跑可能已写入 lastFailure/attempts，不能拿旧快照覆盖。
        ...latest,
        restartAt: deadline,
        // 绑定当前进程代际：新进程不得恢复旧 deadline，避免重启后又自动重启。
        restartBootId: bootId,
        requestedFingerprint: fingerprint,
        desktopBridge: 0,
        deferAt: 0,
        restartBlocked: false,
        restartItems: (Array.isArray(safe) ? safe : []).map((item) => ({
          sessionId: item.sessionId,
          source: item.source,
          userSeq: Number(item.userSeq ?? 0) || 0,
        })),
        // 本轮用户发言的重启额度已用掉：再要重启需用户继续说一句话。
        restartBudgetUsed: true,
        restartBudgetAt: now,
        // 记住占用额度时的真人消息 seq：事件收不到时靠它判断「用户是否又说了一句」。
        restartBudgetUserSeq: (Array.isArray(safe) ? safe : []).reduce(
          (max, item) => Math.max(max, Number(item.userSeq ?? 0) || 0),
          Number(state.restartBudgetUserSeq ?? 0) || 0,
        ),
        // 新窗口开始：上一轮取消的内部标记不再保留。
        suppressedFingerprint: '',
        suppressedAt: 0,
      });
      // 静默模式（chatNotice=false）：倒计时判断卡由页面按 /state 渲染（仿审批卡，否/是）；
      // 默认模式保持旧行为，仍只发会话提示。
      if (store.config()?.chatNotice !== false) {
        announceCountdown(ctx, store, fingerprint, safe, { noticeMs, deadline, options });
      } else {
        // 同时发一个宿主提问：本机卡仍由 PlanBox 页面渲染；console-hm 等宿主侧
        // 通道可通过 user-questions/request 把提问展示/推送到手机端。
        armCountdownQuestion(ctx, store, safe, deadline, now);
      }
      scheduleRestartDeadline(ctx, store, { ...options, items: safe, fingerprint }, deadline);
      return { action: 'countdown', restartAt: deadline, seconds: Math.ceil(noticeMs / 1000) };
    }
    if (now < restartAt) {
      if (store.config()?.chatNotice === false) {
        armCountdownQuestion(ctx, store, safe, restartAt, now);
      }
      return { action: 'countdown', restartAt, seconds: Math.ceil((restartAt - now) / 1000) };
    }
  }

  // 立即执行（noticeMs=0）也要占用本轮额度：否则重启后同一轮会被再次扫描、再次重启。
  const immediate = readAutoRun(store);
  if (immediate.restartBudgetUsed !== true) {
    writeAutoRun(store, {
      ...immediate,
      restartBudgetUsed: true,
      restartBudgetAt: now,
      restartBudgetUserSeq: (Array.isArray(safe) ? safe : []).reduce(
        (max, item) => Math.max(max, Number(item.userSeq ?? 0) || 0),
        Number(immediate.restartBudgetUserSeq ?? 0) || 0,
      ),
      suppressedFingerprint: '',
      suppressedAt: 0,
    });
  }
  // 同理：到点执行时也用最新状态，别把 await 期间写下的失败记录/尝试次数抹掉。
  return performAutoRestart(ctx, store, readAutoRun(store), {
    ...options,
    fingerprint,
    items: safe,
  });
}

/** 当前挂着的那张重启确认卡（同一批只挂一张）。 */
/** 倒计时到点的宿主定时器；事件驱动模式下没有周期巡检，必须自己唤醒。 */
/** 桌面桥看门狗：页面超过 90 秒没接住就清桥并退还额度，避免永久 pending。 */

/**
 * 给刚写的桌面桥挂一个看门狗。
 * @param {object} store - 持久存储。
 * @param {number} bridgeAt - 本次桥标记。
 * @returns {void}
 */

/**
 * 插件卸载/热重载时释放模块级定时器与挂起卡片，避免旧实例继续用旧 ctx 触发重启。
 * @returns {void}
 */

/** 撤掉确认卡：倒计时被取消、新轮次开始、或已经到点执行时调用。 */

/** 倒计时到点后唤醒一次巡检；restartAt 已被取消/改写时自动作废。 */
/**
 * 插件重载后按持久状态恢复倒计时。
 * 未到点重挂定时器；已到点补一次巡检；没有倒计时却留着已消费授权则退还。
 * @param {object} store - 持久存储。
 * @param {{scheduleDeadline?: (at: number) => void, scheduleTick?: () => void, now?: number}} [hooks] - 调度钩子。
 * @returns {'rescheduled' | 'expired' | 'refunded' | 'idle'} 恢复结果。
 */

/**
 * 到点前核对：会话尾部最后一条真人消息是否比占用额度时更靠后。
 * 先查倒计时绑定的会话（按 seq），再按预算时间跨会话扫描有更新的会话（事件丢失时的兜底）。
 * 读不到会话时返回未发现用户发言（按原计划执行）。
 * @param {object} ctx - 宿主上下文（需要 sessionController）。
 * @param {object} state - auto-run 状态快照。
 * @returns {Promise<{ spoke: boolean, seq: number, at: number }>} 最新匹配消息的 seq 与事件时间。
 */
export async function userSpokeDetailsSince(ctx, state, options = {}) {
  const controller = ctx?.sessionController;
  if (typeof controller?.events !== 'function') return { spoke: false, seq: 0, at: 0 };
  const items = Array.isArray(state?.restartItems) ? state.restartItems : [];
  const result = { spoke: false, seq: 0, at: 0 };
  if (items.length === 0) return result;
  const checked = new Set();
  const signal = withTimeout(options.signal, 8_000);
  for (const item of items) {
    const sessionId = typeof item?.sessionId === 'string' ? item.sessionId : '';
    const armedSeq = Number(item?.userSeq ?? 0) || 0;
    if (sessionId === '' || armedSeq <= 0) continue;
    checked.add(sessionId);
    try {
      const page = await controller.events(
        { address: { kind: 'session', sessionId }, maxMessages: 40 },
        signal,
      );
      const tail = tailMessages(page?.records ?? []);
      const seq = Number(tail.lastRealUserSeq ?? 0) || 0;
      if (seq > armedSeq) {
        result.spoke = true;
        result.seq = Math.max(result.seq, seq);
        result.at = Math.max(result.at, Number(tail.lastRealUserAt ?? 0) || 0);
      }
    } catch {
      /* 单个会话读失败就跳过，不拦这次重启 */
    }
  }
  const budgetAt = Number(state?.restartBudgetAt ?? 0) || 0;
  if (budgetAt > 0 && typeof controller.list === 'function') {
    let listed = null;
    try {
      listed = await controller.list({}, signal);
    } catch {
      /* 列会话失败时只保留 armed-session 的 seq 兜底 */
    }
    let scanned = 0;
    for (const summary of Array.isArray(listed?.items) ? listed.items : []) {
      if (scanned >= DEADLINE_FALLBACK_MAX_SESSIONS) break;
      const sessionId = typeof summary?.sessionId === 'string' ? summary.sessionId : '';
      if (sessionId === '' || checked.has(sessionId)) continue;
      const updatedAt = Number(summary?.updatedAt ?? 0) || 0;
      // summary.updatedAt 只在用户/提示词消息推进；提示词消息最终会被 tailMessages 排除。
      if (updatedAt > 0 && updatedAt <= budgetAt) continue;
      checked.add(sessionId);
      scanned += 1;
      try {
        const page = await controller.events(
          { address: { kind: 'session', sessionId }, maxMessages: 40 },
          signal,
        );
        const tail = tailMessages(page?.records ?? []);
        const at = Number(tail.lastRealUserAt ?? 0) || 0;
        if (at > budgetAt) {
          result.spoke = true;
          result.seq = Math.max(result.seq, Number(tail.lastRealUserSeq ?? 0) || 0);
          result.at = Math.max(result.at, at);
        }
      } catch {
        /* 单个会话读失败就继续检查其他会话 */
      }
    }
  }
  return result;
}

export async function userSpokeSince(ctx, state, options = {}) {
  return (await userSpokeDetailsSince(ctx, state, options)).spoke;
}

function scheduleRestartDeadline(ctx, store, options, deadline) {
  if (restartRuntime.deadlineTimer !== null) clearTimeout(restartRuntime.deadlineTimer);
  const delay = Math.max(0, Number(deadline) - Date.now()) + 50;
  restartRuntime.deadlineTimer = setTimeout(async () => {
    restartRuntime.deadlineTimer = null;
    const state = readAutoRun(store);
    if (Number(state.restartAt ?? 0) !== Number(deadline)) return;
    // P0：事件不可用时，「用户优先」只能靠到点前的这一次会话尾部核对。
    const spoke = await userSpokeSince(ctx, state, { signal: options.signal }).catch(() => false);
    const armedSeq = (Array.isArray(state.restartItems) ? state.restartItems : []).reduce(
      (max, item) => Math.max(max, Number(item?.userSeq ?? 0) || 0),
      0,
    );
    plog(store, `到点复核：${spoke ? '用户已继续发言，撤销' : '无新发言，执行'}（armed seq=${armedSeq}）`);
    if (spoke) {
      clearRestartWindow(store, readAutoRun(store), 'user-spoke', { keepItems: true });
      console.log('[planbox-dyb] 用户在倒计时期间继续发言，撤销这次自动重启');
      return;
    }
    // 到点直接执行：不再重扫/重算预算，避免到点被 user-limit 或指纹漂移撤掉。
    const fingerprint =
      typeof options.fingerprint === 'string' && options.fingerprint !== ''
        ? options.fingerprint
        : String(state.requestedFingerprint ?? '');
    const items = Array.isArray(options.items)
      ? options.items
      : Array.isArray(state.restartItems)
        ? state.restartItems
        : [];
    void performAutoRestart(ctx, store, state, { ...options, fingerprint, items }).catch(() => {});
  }, delay);
  restartRuntime.deadlineTimer.unref?.();
}

/**
 * 倒计时开始时在目标会话里留一条可见提示（替代问答卡）：
 * 宿主里问答卡可能被丢弃或压根不渲染，提示消息至少让用户知道「马上要重启」。
 * 用零宽标记包起来，不会被当成真人发言，也不干扰扫描。
 * @param {object} ctx - 宿主上下文。
 * @param {string} fingerprint - 这一批任务的指纹。
 * @param {object[]} items - 可续跑条目。
 * @param {{noticeMs?: number, deadline?: number}} [options] - 倒计时参数。
 */
const announcedCountdowns = new Set();
const announcedRestarting = new Set();

/**
 * 有界去重集合：写入后超过上限就丢最早的一条，避免长生命周期进程里无限增长。
 * @param {Set<string>} set - 目标集合。
 * @param {string} key - 去重键。
 * @param {number} [max] - 上限。
 * @returns {Set<string>} 同一个集合。
 */
export function rememberBounded(set, key, max = 50) {
  if (!(set instanceof Set) || typeof key !== 'string' || key === '') return set;
  set.add(key);
  const limit = Math.max(1, Number(max) || 50);
  while (set.size > limit) {
    set.delete(set.values().next().value);
  }
  return set;
}
/** 取待续项里第一个会话 id（供手机端把提问关联到会话标题）。 */
/**
 * 选一个仍在线、可交互（非子智能体）的会话 Agent，并让 sessionId 与它来自同一项。
 * 优先最近的待续项（userSeq 大、updatedAt 新），这样手机/console-hm 当前所在会话
 * 更可能收到卡；旧的助手触发项不会把提问带到另一个会话。
 * @returns {{ agent: any, sessionId: string } | null}
 */
function countdownQuestionTarget(ctx, items) {
  let agents = null;
  try {
    agents = ctx?.get?.('agents') ?? ctx?.agents ?? null;
  } catch {
    agents = null;
  }
  if (!agents || typeof agents.get !== 'function') return null;
  const candidates = (Array.isArray(items) ? items : [])
    .map((item, index) => ({
      item,
      index,
      sessionId: typeof item?.sessionId === 'string' ? item.sessionId : '',
    }))
    .filter((entry) => entry.sessionId !== '')
    .sort((a, b) => {
      const seq = (Number(b.item?.userSeq ?? 0) || 0) - (Number(a.item?.userSeq ?? 0) || 0);
      if (seq !== 0) return seq;
      const updated = (Number(b.item?.updatedAt ?? 0) || 0) - (Number(a.item?.updatedAt ?? 0) || 0);
      if (updated !== 0) return updated;
      return a.index - b.index;
    });
  for (const { sessionId } of candidates) {
    let agent = null;
    try {
      agent = agents.get(sessionId);
    } catch {
      agent = null;
    }
    if (!agent) continue;
    try {
      if (agent.session?.header?.origin === 'subagent') continue;
    } catch {
      /* 读不到 origin 时按普通会话处理 */
    }
    return { agent, sessionId };
  }
  return null;
}

let lastQuestionAgentMissDeadline = 0;

/**
 * 诊断用：记录 user-questions/request 的监听顺序，定位 console-hm 是否在链上。
 * 只读取 Cordis 的当前 listener 数组，不改变任何监听或提问行为。
 */
function describeCountdownQuestionHooks(ctx) {
  try {
    const hooks = ctx?.events?._hooks?.['user-questions/request'];
    if (!Array.isArray(hooks)) return 'unavailable';
    const parts = hooks.map((hook, index) => {
      const owner = String(hook?.ctx?.fiber?.runtime?.name ?? 'unknown');
      const callback = String(hook?.callback?.name ?? 'anonymous');
      const flags = `${hook?.removed ? 'removed ' : ''}${hook?.global ? 'global ' : ''}${hook?.prepend ? 'prepend ' : ''}`.trim();
      return `${index}:${flags ? `${flags} ` : ''}${owner} (${callback})`;
    });
    return `${hooks.length} 个 [${parts.join(' | ')}]`;
  } catch (error) {
    return `读取失败：${String(error?.message ?? error).slice(0, 120)}`;
  }
}

/**
 * 静默模式倒计时：在宿主侧发 user-questions/request。console-hm 等宿主侧通道
 * （监听 user-questions/request）会把它推送到手机。
 *
 * 必须带 live agent 才能送达 console-hm（不带 agent 的根作用域提问本机实测收不到）；
 * 带 agent 时 DSH Web 客户端也会创建原生提问卡，因此 PlanBox 客户端待交互优先级
 * 已提高到 3（原生提问卡 1、plan-review 2），桌面仍显示 composer 仿审批卡。
 */
function armCountdownQuestion(ctx, store, items, deadline, now) {
  if (store.config()?.chatNotice !== false) return false;
  const target = countdownQuestionTarget(ctx, items);
  if (!target) {
    if (deadline !== lastQuestionAgentMissDeadline) {
      lastQuestionAgentMissDeadline = deadline;
      plog(store, '倒计时宿主提问跳过：没有在线可交互的会话 agent（手机端本次看不到确认卡）');
    }
    return false;
  }
  const wasActive = countdownQuestionBridge.active;
  // 默认走 root scope：DSH 0.2.3-alpha.4 的 user-questions/request 按 scope 过滤，
  // console-hm 的宿主监听注册在 root 级；agent-scope 提问在 2026-12-18 16:48/16:51、
  // 09:01/09:04 多次发出后 console-hm 都未收到（手机实时流在线）。需要对照时设
  // DSH_PLANBOX_QUESTION_SCOPE=agent。
  const questionScope =
    String(process.env.DSH_PLANBOX_QUESTION_SCOPE ?? 'root').toLowerCase() === 'agent' ? 'agent' : 'root';
  const started = countdownQuestionBridge.start({
    ctx,
    agent: questionScope === 'agent' ? target.agent : undefined,
    deadline,
    now,
    items,
    sessionId: target.sessionId,
    onNow: () => {
      const outcome = requestAutoRestartNow(ctx, store);
      if (outcome.status !== 200) {
        plog(store, `倒计时提问回答立即重启，但未能执行：${outcome.body?.message ?? ''}`);
      }
    },
    onCancel: () => {
      const armed = cancelRestartBatch(store, 'question-cancel');
      plog(store, `倒计时提问回答取消（${armed || '无待撤销指纹'}）`);
    },
    onRetry: (error) => {
      const code = String(error?.code ?? error?.message ?? error ?? '');
      plog(store, `倒计时宿主提问带 agent 未被接受（${code}），改用 root scope 重试`);
    },
    onError: (error) => {
      const code = String(error?.code ?? '');
      plog(store, `倒计时宿主提问未被接管：${code || String(error?.message ?? error)}`);
    },
    onIgnored: (answer) => {
      const answers = Array.isArray(answer?.answers) ? answer.answers : [];
      const first = answers[0];
      const selected = Array.isArray(first?.selected) ? first.selected.length : 0;
      const customLength = typeof first?.custom === 'string' ? first.custom.length : 0;
      plog(
        store,
        `倒计时宿主提问收到无法识别的回答（answers=${answers.length}，selected=${selected}，custom=${customLength}），倒计时继续`,
      );
    },
    onRetryAttempt: ({ attempt, remainingMs }) => {
      plog(
        store,
        `倒计时宿主提问重试（第 ${Number(attempt) || 0} 次，剩余 ${Math.max(0, Math.ceil((Number(remainingMs) || 0) / 1000))} 秒）`,
      );
    },
  });
  if (started && !wasActive) {
    plog(store, `倒计时宿主提问已发出（scope=${questionScope}，session=${target.sessionId}，console-hm 等外部通道可见）`);
    plog(store, `倒计时提问监听顺序：${describeCountdownQuestionHooks(ctx)}`);
  }
  return started;
}

/**
 * 取消当前这一批倒计时（卡片 / 手机 / 接口共用）。
 * 「取消但保留」：不结算发现项；本轮预算保持已用，直到下一句真人消息释放它。
 * 取消后到下一句真人消息之前不会立刻重弹；下一句真人消息的回合结束后，
 * 只要发现箱里还有发现项，仍会重新起倒计时。
 */
function cancelRestartBatch(store, reason = 'cancel') {
  const state = readAutoRun(store);
  const armed = String(state.requestedFingerprint ?? '');
  const now = Date.now();
  // 不结算、不隐藏发现：被取消的发现继续留在扫描结果与面板里。
  // 「取消后不立刻重弹」由本轮预算负责：保持已用并把时间基线推进到取消时刻，
  // 下一句真人消息才会释放它（见 user/message 与 tick 的预算兜底）。
  const canceledItems = Array.isArray(state.restartItems) ? state.restartItems : [];
  const budgetUserSeq = canceledItems.reduce(
    (max, item) => Math.max(max, Number(item?.userSeq ?? 0) || 0),
    Number(state.restartBudgetUserSeq ?? 0) || 0,
  );
  writeAutoRun(store, {
    ...state,
    restartAt: 0,
    requestedFingerprint: '',
    desktopBridge: 0,
    restartItems: [],
    restartBudgetUsed: true,
    restartBudgetAt: Math.max(Number(state.restartBudgetAt ?? 0) || 0, now),
    restartBudgetUserSeq: budgetUserSeq,
    // 仅供排查/审计；面板不展示，自动资格也不读它；下一句真人消息会清掉。
    suppressedFingerprint: armed,
    suppressedAt: now,
    // ack 只压住同一指纹；长期保留会让下一句真人消息回复完成后也无法重启。
    // 取消不再写 ack；若残留的 ack 正好是本批指纹，一并清掉。
    ...(armed !== '' && state.ackFingerprint === armed ? { ackFingerprint: '' } : {}),
  });
  countdownQuestionBridge.stop(reason);
  // 不结算后，/pending 需要重新收集才能看到保留的发现；只失效内存结果，
  // 逐会话缓存保留，避免把没变化的会话全部重读一遍。
  try {
    if (typeof store.invalidateScan === 'function') store.invalidateScan({ keepSessions: true });
  } catch {
    /* 缓存失效失败不阻塞取消 */
  }
  return armed;
}

/** 立即执行待执行的倒计时（供接口与宿主提问共用）；返回 { status, body }。 */
function requestAutoRestartNow(ctx, store) {
  if (!instanceLeaseOwner(store)) {
    return {
      status: 409,
      body: { ok: false, message: '另一实例持有租约，不能重启 / Another instance holds the lease; restart refused' },
    };
  }
  if (store.config().autoResume !== true) {
    return {
      status: 409,
      body: { ok: false, message: '自动继续已关闭，不能重启 / Auto-continue is off; restart refused' },
    };
  }
  if (inFlight.restart) {
    return {
      status: 409,
      body: { ok: false, message: '已有重启正在执行 / A restart is already in progress' },
    };
  }
  const state = readAutoRun(store);
  if (Number(state.restartAt ?? 0) === 0) {
    return {
      status: 409,
      body: { ok: false, message: '当前没有待执行的重启 / No pending restart' },
    };
  }
  const fingerprint = String(state.requestedFingerprint ?? '');
  inFlight.restart = true;
  countdownQuestionBridge.stop('now');
  setTimeout(() => {
    const latest = readAutoRun(store);
    const stillArmed =
      Number(latest.restartAt ?? 0) > 0 &&
      String(latest.requestedFingerprint ?? '') === fingerprint;
    if (!stillArmed) {
      inFlight.restart = false;
      return;
    }
    void performAutoRestartInner(ctx, store, latest, { fingerprint }).finally(() => {
      inFlight.restart = false;
    });
  }, 30);
  return { status: 200, body: { ok: true, action: 'now', desktop: desktopHostDetected() } };
}

function announceCountdown(ctx, store, fingerprint, items, options = {}) {
  if (fingerprint === '') return;
  const deadline = Number(options.deadline ?? 0) || 0;
  const key = `${fingerprint}@${deadline}`;
  if (announcedCountdowns.has(key)) return;
  if (store.config()?.chatNotice === false && options.force !== true) {
    // 静默模式：不往会话发提示（避免多起一个模型回合）；倒计时照常由宿主计时，判断问答卡展示。
    rememberBounded(announcedCountdowns, key, 20);
    return;
  }
  const controller = ctx?.sessionController;
  if (typeof controller?.prompt !== 'function') {
    plog(store, '倒计时已起，但宿主没有会话发送能力，本次不会留提示');
    return;
  }
  const noticeMs = Number(options.noticeMs);
  const minutes = Number.isFinite(noticeMs) && noticeMs >= 0
    ? Math.max(1, Math.round(noticeMs / 60_000))
    : Math.round(AUTO_RESTART_NOTICE_MS / 60_000);
  const count = Array.isArray(items) ? items.length : 0;
  const text =
    `${RESUME_PREFIX}将在 ${minutes} 分钟后自动重启 DSH（${count} 条待续任务）；回复任意消息（如“取消”）可先撤掉本轮倒计时，该回合结束后若仍有待续任务会再次倒计时。\n` +
    `DSH will restart automatically in ${minutes} minute(s) (${count} pending); reply anything (e.g. "cancel") to cancel this round — if pending tasks remain, the countdown starts again after the turn.`;

  rememberBounded(announcedCountdowns, key, 20);
  const sessions = new Set(
    (Array.isArray(items) ? items : [])
      .map((item) => item?.sessionId)
      .filter((sessionId) => typeof sessionId === 'string' && sessionId !== ''),
  );
  if (sessions.size > 0) restartRuntime.countdownNoticeAt = Date.now();
  for (const sessionId of sessions) {
    const sendAttempt = (attempt) => {
      void sendPrompt(
        controller,
        {
          requestId: `planbox-countdown-${randomUUID()}`,
          sessionId,
          mode: 'queue',
          content: [{ type: 'text', text: markAutoMessage(text) }],
        },
        { timeoutMs: 5_000, label: 'countdown-notice' },
      ).catch(() => {
        // 会话忙或已关闭：提示发不出去不影响倒计时，但补一次重试让用户尽量看到。
        plog(store, `倒计时提示发送失败（${sessionId}），第 ${attempt + 1} 次`);
        if (attempt === 0) {
          const timer = setTimeout(() => sendAttempt(1), 3_000);
          timer.unref?.();
        }
      });
    };
    sendAttempt(0);
  }
}

/**
 * 重启前在目标会话里留一句「重启中」，让会话里能看出这次重启的来源。
 * 通知失败不影响重启本身。
 * @param {object} ctx - 宿主上下文。
 * @param {object[]} items - 本次要续跑的条目。
 * @returns {Promise<void>} 完成。
 */
async function announceRestarting(ctx, items) {
  const controller = ctx?.sessionController;
  if (typeof controller?.prompt !== 'function') return;
  const sessions = new Set(
    (Array.isArray(items) ? items : [])
      .map((item) => item?.sessionId)
      .filter((sessionId) => typeof sessionId === 'string' && sessionId !== ''),
  );
  for (const sessionId of sessions) {
    try {
      await sendPrompt(
        controller,
        {
          requestId: `planbox-restarting-${randomUUID()}`,
          sessionId,
          mode: 'queue',
          // 会话消息只能是用户角色；加自动继续前缀，避免被误认为用户手打。
          content: [{ type: 'text', text: markAutoMessage(`${RESUME_PREFIX}重启中 / restarting`) }],
        },
        { timeoutMs: 5_000, label: 'restarting-notice' },
      );
    } catch {
      /* 会话可能正忙或已关闭：忽略，继续重启 */
    }
  }
}

/**
 * 手动重启（SIGUSR2）前给待续会话留一句「重启中」。
 * 只用于手动 relauncher 流程：SIGUSR2 不影响宿主正常 SIGTERM 退出。
 * @param {object} ctx - 宿主上下文。
 * @param {ReturnType<typeof createStore>} store - 持久存储。
 * @returns {Promise<number>} 已通知的会话数。
 */
export async function announceManualRestart(ctx, store) {
  const controller = ctx?.sessionController;
  if (typeof controller?.prompt !== 'function') return 0;
  let items = [];
  try {
    const pending = await collectPending(ctx, store, { refresh: false });
    items = Array.isArray(pending?.items) ? pending.items : [];
  } catch {
    /* 读不到就退回 auto-run 快照 */
  }
  if (items.length === 0) {
    const state = readAutoRun(store);
    items = Array.isArray(state.restartItems) ? state.restartItems : [];
  }
  const sessions = [...new Set(items.map((item) => item?.sessionId).filter(Boolean))].slice(0, 5);
  for (const sessionId of sessions) {
    try {
      await sendPrompt(
        controller,
        {
          requestId: `planbox-manual-restarting-${randomUUID()}`,
          sessionId,
          mode: 'queue',
          content: [{ type: 'text', text: markAutoMessage(`${RESUME_PREFIX}重启中 / restarting`) }],
        },
        { timeoutMs: 1_500, label: 'manual-restarting' },
      );
    } catch {
      /* 单个会话失败不影响重启 */
    }
  }
  return sessions.length;
}

/** 真正执行重启：supervisor 退出 75，否则拉起内置重启器后退出 0。 */
/** 写入桥后若很快仍未接住，说明宿主可能弹了退出确认；补一条会话消息提示。 */
const quitAlerted = new Set();
const deferredNotified = new Set();

/** 活动回合一直不结束时的延后上限：超过就取消本次自动重启并通知。 */
export const RESTART_DEFER_MAX_MS = 5 * 60_000;

/**
 * 延后是否已超上限；`deferAt` 无效（0/非数字）视为「刚延后」，不算过期。
 * @param {number} deferAt - 首次延后的时间戳。
 * @param {number} [now] - 当前时间。
 * @param {number} [maxMs] - 上限。
 * @returns {boolean} 是否已超时。
 */
export function restartDeferExpired(deferAt, now = Date.now(), maxMs = RESTART_DEFER_MAX_MS) {
  const at = Number(deferAt);
  if (!Number.isFinite(at) || at <= 0) return false;
  return now - at >= Math.max(0, Number(maxMs) || 0);
}

/** 给待续会话群发一条自动消息（失败忽略）。 */
function sendNoticeToSessions(ctx, items, text, label) {
  const controller = ctx?.sessionController;
  if (typeof controller?.prompt !== 'function') return;
  const sessions = new Set(
    (Array.isArray(items) ? items : [])
      .map((item) => item?.sessionId)
      .filter((sessionId) => typeof sessionId === 'string' && sessionId !== ''),
  );
  for (const sessionId of sessions) {
    void sendPrompt(
      controller,
      {
        requestId: `planbox-${label}-${randomUUID()}`,
        sessionId,
        mode: 'queue',
        content: [{ type: 'text', text: markAutoMessage(text) }],
      },
      { timeoutMs: 5_000, label },
    ).catch(() => {});
  }
}
function scheduleQuitInterceptionAlert(ctx, store, bridgeAt, delay = 5_000) {
  // 退出确认弹窗是 macOS Desktop 的行为；Windows 不弹这个框，
  // 不能在 Windows 上无条件发“请点退出”的提示。
  if (process.platform !== 'darwin') return null;
  const timer = setTimeout(() => {
    const latest = readAutoRun(store);
    if (Number(latest.desktopBridge ?? 0) !== Number(bridgeAt)) return;
    if (quitAlerted.has(String(bridgeAt))) return;
    rememberBounded(quitAlerted, String(bridgeAt), 20);
    const sessions = new Set(
      (Array.isArray(latest.restartItems) ? latest.restartItems : [])
        .map((item) => item?.sessionId)
        .filter((sessionId) => typeof sessionId === 'string' && sessionId !== ''),
    );
    const controller = ctx?.sessionController;
    if (typeof controller?.prompt !== 'function') return;
    for (const sessionId of sessions) {
      void sendPrompt(
        controller,
        {
          requestId: `planbox-quit-${Date.now()}-${sessionId}`,
          sessionId,
          mode: 'queue',
          content: [
            {
              type: 'text',
              text: markAutoMessage(
                `${RESUME_PREFIX}如果出现 DSH 退出确认弹窗，请点“退出”完成重启；没有弹窗则忽略本条。\nIf a DSH quit confirmation appears, choose “Quit” to finish restarting; otherwise ignore this message.`,
              ),
            },
          ],
        },
        { timeoutMs: 5_000, label: 'quit-interception' },
      ).catch(() => {});
    }
  }, delay);
  timer.unref?.();
  return timer;
}

/** 桌面宿主退出前必须没有活动回合，否则 DSH 会弹“退出应用?”确认。 */
export async function anyRunningSessions(ctx) {
  const controller = ctx?.sessionController;
  if (typeof controller?.list !== 'function') return false;
  try {
    const listed = await controller.list({}, withTimeout(undefined, 3_000));
    return (listed?.items ?? []).some((summary) => summary?.running === true);
  } catch {
    // 读失败按“忙”处理：宁可延后，也不要在有活动回合时撞退出确认弹窗。
    return true;
  }
}

/** 活动回合结束前不写桌面桥；短延迟重试，用户取消/状态变化时自动失效。 */
function scheduleDesktopRestartRetry(ctx, store, state, options, delay = 3_000) {
  if (restartRuntime.deferTimer !== null) clearTimeout(restartRuntime.deferTimer);
  restartRuntime.deferTimer = setTimeout(() => {
    restartRuntime.deferTimer = null;
    const latest = readAutoRun(store);
    if (Number(latest.restartAt ?? 0) !== Number(state.restartAt ?? 0)) return;
    if (String(latest.requestedFingerprint ?? '') !== String(state.requestedFingerprint ?? '')) return;
    void performAutoRestart(ctx, store, latest, options).catch(() => {});
  }, delay);
  restartRuntime.deferTimer.unref?.();
}

async function performAutoRestart(ctx, store, state, options = {}) {
  if (inFlight.restart) return { action: 'restart-in-flight' };
  inFlight.restart = true;
  try {
    return await performAutoRestartInner(ctx, store, state, options);
  } finally {
    inFlight.restart = false;
  }
}

async function performAutoRestartInner(ctx, store, state, options = {}) {
  if (!instanceLeaseOwner(store)) return { action: 'not-owner' };
  countdownQuestionBridge.stop('executing');
  const fingerprint = String(options.fingerprint ?? '');
  // 重启前在目标会话里留一句提示，方便在会话里看出「这次重启是自动继续触发的」。
  const announceItems =
    Array.isArray(options.items) && options.items.length > 0
      ? options.items
      : Array.isArray(state.restartItems)
        ? state.restartItems
        : [];
  // 桌面版也先发「重启中」；随后等到空闲再写桥。
  // 不能每 3 秒重试都重发，按 fingerprint 去重。
  const isDesktop = desktopHostDetected();
  // 「重启中」提示按**这一轮重启**去重，不按指纹：指纹带会话 updatedAt，提示自己开的回合就会让它漂移，
  // 用指纹去重等于每次漂移都重发提示（见 tick 里的 deferred-busy 说明）。
  const noticeBatch = announceItems
    .map((item) => `${item?.sessionId ?? ''}#${String(item?.turn ?? item?.anchor?.turn ?? '')}#${Number(item?.userSeq ?? 0) || 0}`)
    .sort()
    .join('|');
  const noticeKey =
    noticeBatch !== ''
      ? `${noticeBatch}@${Number(state.restartAt ?? 0)}@${String(state.restartBootId ?? state.bootId ?? '')}`
      : fingerprint || String(state.requestedFingerprint ?? '') || `at:${Number(state.restartAt ?? 0)}`;
  if (!announcedRestarting.has(noticeKey)) {
    rememberBounded(announcedRestarting, noticeKey);
    if (store.config()?.chatNotice !== false) {
      await announceRestarting(
        ctx,
        announceItems.filter((item) => item?.source !== 'abnormal'),
      );
    }
  }
  // 播报可能耗时；期间用户可能取消/新轮次已撤倒计时。执行前重读，取消优先。
  const latest = readAutoRun(store);
  const cancelled =
    fingerprint !== '' &&
    (String(latest.ackFingerprint ?? '') === fingerprint ||
      Number(latest.restartAt ?? 0) !== Number(state.restartAt ?? 0) ||
      String(latest.requestedFingerprint ?? '') !== String(state.requestedFingerprint ?? ''));
  if (cancelled) return { action: 'canceled-before-execute', fingerprint };
  // 桌面版：不 spawn、不 exit，只留下标记，等客户端（有 dshDesktop 桥）执行受控重启。
  if (isDesktop) {
    // “重启中”消息本身会异步开回合；给它一个启动窗口，避免在 running=false 的瞬间写桥。
    // 静默模式没有这条消息，不需要等待窗口。
    if (store.config()?.chatNotice !== false) {
      await new Promise((resolve) => setTimeout(resolve, 750));
    }
    if (await anyRunningSessions(ctx)) {
      const deferAt = Number(latest.deferAt ?? 0) || Date.now();
      if (restartDeferExpired(deferAt)) {
        sendNoticeToSessions(
          ctx,
          announceItems,
          `${RESUME_PREFIX}活动回合持续未结束，本次自动重启已取消；空闲后再说一句触发即可。\nAn active turn never finished; this auto-restart was cancelled. Trigger again once idle.`,
          'defer-timeout',
        );
        plog(store, '活动回合超时，取消本次自动重启（busy-timeout）');
        clearRestartWindow(store, readAutoRun(store), 'busy-timeout');
        return { action: 'deferred-timeout' };
      }
      writeAutoRun(store, { ...latest, deferAt });
      // 不能在延后时再发一条会话消息：它本身会开新回合，导致永远等不到空闲。
      // 延后状态只写日志和 auto-run，由面板/下一轮处理。
      console.log('[planbox-dyb] 桌面重启延后：仍有活动回合');
      scheduleDesktopRestartRetry(ctx, store, state, options);
      return { action: 'deferred-busy' };
    }
    // 先把窗口唤回可见：最小化时渲染进程冻结，不唤醒就没人接桥。
    await wakeDesktopWindow();
    const bridgeAt = Date.now();
    writeAutoRun(store, {
      ...latest,
      restartAt: 0,
      requestedFingerprint: '',
      desktopBridge: bridgeAt,
      restartBlocked: false,
      deferAt: 0,
      autoRestarts: pushAutoRestart(latest, fingerprint, 'desktop'),
    });
    // 5 秒内还没接桥，很可能是宿主退出确认拦住了；补一条会话消息提示。
    scheduleQuitInterceptionAlert(ctx, store, bridgeAt);
    // 看门狗：页面若没接住（窗口隐藏/定时器被节流/桥异常），不要永久停在 pending。
    scheduleBridgeWatchdog(store, bridgeAt, {
      onManualFallback: () => {
        const latest = readAutoRun(store);
        sendNoticeToSessions(
          ctx,
          Array.isArray(latest.restartItems) ? latest.restartItems : [],
          `${RESUME_PREFIX}当前 DSH Desktop 版本未提供自动重启接口，请手动重启；重启后会自动续跑。\nThis DSH Desktop build has no restart bridge; restart manually and pending tasks will resume automatically.`,
          'manual-restart',
        );
      },
    });
    return { action: 'desktop-bridge', fingerprint };
  }
  const supervisor = process.env.DSH_PLANBOX_SUPERVISOR === '1';
  const exit = options.exit ?? ctx.get?.('appExit');
  if (typeof exit !== 'function') {
    writeAutoRun(store, { ...latest, restartBlocked: true });
    return { action: 'no-exit' };
  }

  if (!supervisor) {
    const spawnRelaunch = options.spawnRelaunch ?? spawnRelaunchScript;
    let spawned = false;
    try {
      // 注入的同步实现返回布尔，真实实现是 Promise：两种都兼容。
      spawned = (await spawnRelaunch()) === true;
    } catch {
      spawned = false;
    }
    if (!spawned) {
      // 拉起失败：清掉倒计时与待重启指纹，避免横幅停在 0:00 又被下一次 tick 无休止重试。
      writeAutoRun(store, {
        ...state,
        restartAt: 0,
        requestedFingerprint: '',
        restartBlocked: true,
      });
      return { action: 'no-restart-path' };
    }
  }

  writeAutoRun(store, {
    ...state,
    restartAt: 0,
    requestedFingerprint: '',
    pendingFingerprint: fingerprint,
    attemptFingerprint: fingerprint,
    restartBlocked: false,
    autoRestarts: pushAutoRestart(latest, fingerprint, supervisor ? 'supervisor' : 'builtin'),
  });
  exit(supervisor ? 75 : 0);
  return { action: supervisor ? 'restart-supervisor' : 'restart-builtin', fingerprint };
}
/**
 * 登记一条待续任务。
 * @param {object} ctx - 宿主上下文。
 * @param {ReturnType<typeof createStore>} store - 持久存储。
 * @param {{ sessionId: string, title: string, prompt?: string, note?: string, anchor?: object }} input - 登记内容。
 * @returns {object} 新登记项。
 */
export function deferTask(store, input) {
  const sessionId = typeof input.sessionId === 'string' ? input.sessionId.trim() : '';
  if (sessionId === '') throw new Error('缺少当前会话 id，无法登记计划任务。');
  const title = String(input.title ?? '').trim();
  if (title === '') throw new Error('title 不能为空。');
  const entry = {
    id: `queue:${randomUUID()}`,
    sessionId,
    title: title.slice(0, 120),
    prompt: (String(input.prompt ?? '').trim() || '继续完成此前未完成的任务。').slice(0, 4000),
    note: String(input.note ?? '').trim().slice(0, 2000),
    origin: input.origin === 'model' ? 'model' : 'manual',
    snapshot: normalizeSnapshot(input),
    anchor: normalizeAnchor(input.anchor),
    createdAt: Date.now(),
  };
  return store.add(entry);
}

/**
 * 从会话本身推断标题和续跑说明，并登记为待续任务。
 * 用于界面上的「加入计划任务」按钮：只需要 sessionId。
 * @param {object} ctx - 宿主上下文。
 * @param {ReturnType<typeof createStore>} store - 持久存储。
 * @param {string} sessionId - 目标会话。
 * @param {{ title?: string, prompt?: string, note?: string }} [overrides] - 调用方显式给出的值。
 * @param {{ signal?: AbortSignal }} [options] - 选项。
 * @returns {Promise<object>} 新登记项。
 */
export async function deferFromSession(ctx, store, sessionId, overrides = {}, options = {}) {
  const target = typeof sessionId === 'string' ? sessionId.trim() : '';
  if (target === '') throw new Error('缺少 sessionId，无法登记计划任务。');

  let title = String(overrides.title ?? '').trim();
  let prompt = String(overrides.prompt ?? '').trim();
  let anchor = normalizeAnchor(overrides.anchor);

  const controller = withTimeout(options.signal, 8_000);
  if (title === '') {
    try {
      const listed = await ctx.sessionController.list({}, controller);
      const summary = (listed?.items ?? []).find((item) => item?.sessionId === target);
      if (summary) title = summaryTitle(summary);
    } catch {
      /* 标题拿不到就用兜底 */
    }
  }
  try {
    const page = await ctx.sessionController.events(
      { address: { kind: 'session', sessionId: target }, maxMessages: 30 },
      controller,
    );
    if (anchor === null) anchor = anchorOf(page?.records);
    if (prompt === '') {
      const lastUser = tailMessages(page?.records).lastRealUserText;
      if (lastUser !== '') prompt = lastUser.slice(0, 200);
    }
  } catch {
    /* 读不到就用兜底 */
  }

  return deferTask(store, {
    sessionId: target,
    title: title === '' ? '计划箱' : title,
    prompt: prompt === '' ? '继续完成此前未完成的任务。' : prompt,
    note: overrides.note,
    origin: overrides.origin,
    anchor,
  });
}

function json(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

const CLIENT_ERROR_BODY_LIMIT = 16_384;

function payloadTooLargeError() {
  const error = new Error('请求体过大 / payload too large');
  error.code = 'PLANBOX_PAYLOAD_TOO_LARGE';
  return error;
}

/**
 * 在真正读取正文时限制字节数：Content-Length 可缺失/被 chunked 绕过，不能只看请求头。
 * 读取 Web ReadableStream 时到达上限立即 cancel；没有流接口（测试 mock）时退回 text()。
 * @param {Request|object} request - 宿主传入的请求对象。
 * @param {number} maxBytes - 最大 UTF-8 字节数。
 * @returns {Promise<object>} 解析后的 JSON；空正文返回空对象。
 */
async function readJsonWithin(request, maxBytes) {
  const declared = Number(request.headers?.get?.('content-length') ?? NaN);
  if (Number.isFinite(declared) && declared > maxBytes) throw payloadTooLargeError();
  if (request.body && typeof request.body.getReader === 'function') {
    const reader = request.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const bytes = value instanceof Uint8Array ? value : new Uint8Array(value ?? 0);
        total += bytes.byteLength;
        if (total > maxBytes) {
          try {
            await reader.cancel();
          } catch {
            /* 取消失败不影响拒绝本次请求 */
          }
          throw payloadTooLargeError();
        }
        chunks.push(Buffer.from(bytes));
      }
    } finally {
      try {
        reader.releaseLock?.();
      } catch {
        /* 忽略释放异常 */
      }
    }
    if (chunks.length === 0) return {};
    const text = Buffer.concat(chunks).toString('utf8');
    return text.trim() === '' ? {} : JSON.parse(text);
  }
  if (typeof request.text === 'function') {
    const text = await request.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) throw payloadTooLargeError();
    return text.trim() === '' ? {} : JSON.parse(text);
  }
  return await request.json();
}

/**
 * 注册浏览器接口。
 * @param {object} ctx - 宿主上下文。
 * @param {ReturnType<typeof createStore>} store - 持久存储。
 * @param {object} connection - connection 服务。
 * @returns {() => void} 释放函数。
 */
let bridgePingLoggedAt = 0;

/**
 * 页面变更广播：宿主把「任务/自动状态/配置变了」合并成一条 changed 事件推给已连接页面，
 * 页面不再用 0.5s/5s 轮询。
 * @param {{ delayMs?: number, timer?: Function, clearTimer?: Function }} [options]
 */
export function createChangeBroadcaster(options = {}) {
  const connections = new Set();
  const delay = Math.max(1, Number(options.delayMs ?? 60) || 60);
  const timer = options.timer ?? setTimeout;
  const clearTimer = options.clearTimer ?? clearTimeout;
  let pending = false;
  let handle = null;
  const flush = () => {
    handle = null;
    if (!pending) return;
    pending = false;
    for (const entry of [...connections]) {
      try {
        entry.send('changed');
      } catch {
        /* 单个连接失败不影响其它连接 */
      }
    }
  };
  return {
    /** 合并抖动：60ms 内的多次写入只推一帧。 */
    notify() {
      pending = true;
      if (handle !== null) return;
      handle = timer(flush, delay);
      handle?.unref?.();
    },
    /**
     * @param {(topic: string) => void} send
     * @param {() => void} [close] - 广播器销毁时用来结束该连接
     */
    subscribe(send, close) {
      const entry = { send, close };
      connections.add(entry);
      return () => {
        connections.delete(entry);
      };
    },
    size() {
      return connections.size;
    },
    dispose() {
      if (handle !== null) clearTimer(handle);
      handle = null;
      pending = false;
      for (const entry of [...connections]) {
        try {
          entry.close?.();
        } catch {
          /* 单个连接结束失败不影响其它连接 */
        }
      }
      connections.clear();
    },
  };
}

/**
 * 把一条 GET 请求变成常驻流（SSE 之外的换行分隔帧，连接即一条推送通道，不是轮询）。
 * 帧格式：`data: {"type":"ready"|"changed"}\n\n`；每 15 秒一行 `: ping` 心跳。
 * @param {ReturnType<typeof createChangeBroadcaster>} broadcaster
 * @param {Request} request
 * @param {{ heartbeatMs?: number, onOpen?: () => void, onClose?: () => void }} [options]
 */
export function createPlanboxStreamResponse(broadcaster, request, options = {}) {
  const encoder = new TextEncoder();
  const heartbeatMs = Math.max(100, Number(options.heartbeatMs ?? 15_000) || 15_000);
  let finishStream = () => {};
  const body = new ReadableStream({
    start(controller) {
      let closed = false;
      let heartbeat = null;
      let unsubscribe = null;
      const write = (text) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          finish();
        }
      };
      function finish() {
        if (closed) return;
        closed = true;
        try {
          unsubscribe?.();
        } catch {
          /* 退订失败不阻塞清理 */
        }
        if (heartbeat !== null) {
          clearInterval(heartbeat);
          heartbeat = null;
        }
        try {
          request?.signal?.removeEventListener?.('abort', finish);
        } catch {
          /* 事件解绑失败忽略 */
        }
        try {
          controller.close();
        } catch {
          /* 已关闭 */
        }
        try {
          options.onClose?.();
        } catch {
          /* 断开日志失败不影响清理 */
        }
      }
      finishStream = finish;
      if (request?.signal?.aborted) {
        finish();
        return;
      }
      try {
        request?.signal?.addEventListener?.('abort', finish, { once: true });
      } catch {
        /* 没有 AbortSignal 时依赖 stream cancel */
      }
      unsubscribe = broadcaster.subscribe(
        (topic) => write(`data: ${JSON.stringify({ type: topic })}\n\n`),
        () => finish(),
      );
      try {
        options.onOpen?.();
      } catch {
        /* 接入日志失败不影响推送 */
      }
      heartbeat = setInterval(() => write(': ping\n\n'), heartbeatMs);
      write('data: {"type":"ready"}\n\n');
    },
    cancel() {
      finishStream();
    },
  });
  return new Response(body, {
    status: 200,
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store, no-transform',
      'x-accel-buffering': 'no',
    },
  });
}

/** 写操作只接受回环来源：浏览器页面带 loopback Origin/Host，宿主内部调用两者为空。 */
function loopbackGuard(request) {
  const headers = request?.headers;
  const get = typeof headers?.get === 'function' ? (key) => headers.get(key) : null;
  const origin = get ? String(get('origin') ?? '').trim() : '';
  const host = get ? String(get('host') ?? '').trim() : '';
  const loopback = '(127\\.0\\.0\\.1|localhost|\\[::1\\])';
  // Host 头没有 scheme：127.0.0.1:59701 这种裸回环也要放行。
  const okHost = (value) =>
    value === '' ||
    new RegExp(`^(https?:\\/\\/)?${loopback}(:\\d+)?$`, 'i').test(value) ||
    /^dsh-app:/i.test(value);
  if (!okHost(host)) return false;
  // 空 Origin：宿主内部调用；dsh-app: 页面沿用。明确拒绝 Origin: null（sandbox iframe / 跨源页面）。
  if (origin === '') return true;
  if (/^dsh-app:/i.test(origin)) return true;
  if (!new RegExp(`^https?:\\/\\/${loopback}(:\\d+)?$`, 'i').test(origin)) return false;
  // 非空回环 Origin 必须与 Host 的 host:port 完全一致，阻止任意 localhost 端口的跨源请求。
  const originHost = origin.replace(/^https?:\/\//i, '').toLowerCase();
  const hostValue = host.replace(/^https?:\/\//i, '').toLowerCase();
  return hostValue !== '' && originHost === hostValue;
}

export function registerRoutes(ctx, store, connection) {
  const disposers = [];
  // 客户端错误上报限流（P2）：按 kind 分桶，10 秒窗口每桶最多 30 条；
  // focus 洪泛只占 focus 桶，不再挤掉真实的 error/rejection/http 上报。
  const clientErrorWindows = new Map();
  const allowClientError = (kind) => {
    const bucket = ['focus', 'http', 'error', 'rejection'].includes(kind) ? kind : 'other';
    const now = Date.now();
    const entry = clientErrorWindows.get(bucket) ?? { at: 0, count: 0 };
    if (now - entry.at >= 10_000) {
      entry.at = now;
      entry.count = 0;
    }
    if (entry.count >= 30) {
      clientErrorWindows.set(bucket, entry);
      return false;
    }
    entry.count += 1;
    clientErrorWindows.set(bucket, entry);
    return true;
  };
  // 写入钩子：任务/自动状态/配置一变化就经 store.onChange 通知页面（见 createChangeBroadcaster）。
  const changeBroadcaster = createChangeBroadcaster();
  const previousOnChange = store.onChange;
  store.onChange = () => {
    try {
      previousOnChange?.();
    } catch {
      /* 旧钩子失败不阻塞新钩子 */
    }
    changeBroadcaster.notify();
  };

  disposers.push(
    connection.fetch.register({
      path: '/api/planbox/stream',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: async (request) => {
        if (!loopbackGuard(request)) {
          return json(403, { ok: false, message: '只允许本机回环来源 / loopback origin required' });
        }
        plog(store, '页面接入推送流');
        return createPlanboxStreamResponse(changeBroadcaster, request, {
          onClose: () => plog(store, '推送流断开（页面关闭或重连）'),
        });
      },
    }),
  );

  disposers.push(
    connection.fetch.register({
      path: '/api/planbox/config',
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        if (!loopbackGuard(request)) {
          return json(403, { ok: false, message: '只允许本机回环来源 / loopback origin required' });
        }
        try {
          if (request.method === 'GET') {
            return json(200, {
              ok: true,
              config: store.config(),
              defaults: DEFAULT_CONFIG,
            });
          }
          if (!loopbackGuard(request)) {
            return json(403, { ok: false, message: '只允许本机回环来源 / loopback origin required' });
          }
          const body = await request.json().catch(() => ({}));
          const previous = store.config();
          // 字段级合并：只改开关不会清空关键词，反之亦然。
          const patch = {};
          for (const key of ['autoResume', 'idleMinutes', 'injectPolicy', 'chatNotice', 'keywords', 'excludeKeywords']) {
            if (body !== null && typeof body === 'object' && Object.hasOwn(body, key)) patch[key] = body[key];
          }
          if (patch.autoResume === true && previous.autoResume !== true && body?.costAck !== true) {
            return json(428, {
              ok: false,
              code: 'cost-ack-required',
              message: '开启自动继续需要确认可能产生的模型调用费用（costAck:true） / Confirm possible model-call cost before enabling (costAck:true)',
            });
          }
          for (const key of ['keywords', 'excludeKeywords']) {
            if (!Object.hasOwn(patch, key)) continue;
            const list = Array.isArray(patch[key])
              ? patch[key]
              : String(patch[key] ?? '').split(/\r?\n/);
            const words = list.map((word) => String(word ?? '').trim()).filter((word) => word !== '');
            const invalid = words.find((word) => {
              try {
                new RegExp(word);
                return false;
              } catch {
                return true;
              }
            });
            if (invalid !== undefined) {
              return json(400, {
                ok: false,
                code: 'invalid-regex',
                message: `正则无效，已拒绝保存：${invalid.slice(0, 40)} / Invalid regular expression: ${invalid.slice(0, 40)}`,
              });
            }
            const unsafe = words.filter((word) => !isSafeRegexSource(word));
            if (unsafe.length > 0) {
              return json(400, {
                ok: false,
                code: 'unsafe-regex',
                message: `正则包含可能导致卡顿的写法，已拒绝保存：${unsafe[0].slice(0, 40)} / Unsafe regular expression rejected: ${unsafe[0].slice(0, 40)}`,
              });
            }
          }
          const config = store.saveConfig(patch);
          // 关键词/排除词改了：逐会话缓存里的判定是旧口径算的，必须整份作废。
          if (Object.hasOwn(patch, 'keywords') || Object.hasOwn(patch, 'excludeKeywords')) {
            store.invalidateScan();
          }
          // 开关翻转留一行审计：同一秒内出现两次相反写入时能立刻看清是谁发的。
          if (
            patch.autoResume !== undefined &&
            (previous.autoResume === true) !== (config.autoResume === true)
          ) {
            plog(
              store,
              `自动继续开关：${previous.autoResume === true ? '开' : '关'} → ${config.autoResume === true ? '开' : '关'}`,
            );
          }
          if (patch.autoResume === false) clearRestartWindow(store, readAutoRun(store), 'disabled');
          releaseAckOnEnable(store, previous, patch);
          // 开关一打开就补一次巡检；关掉时也巡检一次以撤掉可能的倒计时。
          if (patch.autoResume !== undefined) {
            store.scheduleTick?.();
          }
          return json(200, { ok: true, config });
        } catch (error) {
          return json(400, { ok: false, message: String(error?.message ?? error) });
        }
      },
    }),
  );

  disposers.push(
    connection.fetch.register({
      path: '/api/planbox/client-error',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        if (!loopbackGuard(request)) {
          return json(403, { ok: false, message: '只允许本机回环来源 / loopback origin required' });
        }
        try {
          let body = {};
          try {
            body = await readJsonWithin(request, CLIENT_ERROR_BODY_LIMIT);
          } catch (error) {
            // 解析失败沿用旧行为按空对象处理；超限必须拒绝，不能吞掉。
            if (error?.code === 'PLANBOX_PAYLOAD_TOO_LARGE') throw error;
          }
          const kind =
            String(body?.kind ?? 'error')
              .toLowerCase()
              .replace(/[^a-z0-9_-]/g, '')
              .slice(0, 16) || 'error';
          // 脱敏 + 截断 + 去控制字符（P2）：诊断上报不能把凭据原文或换行注入写进日志。
          const cleanText = (value) =>
            String(value ?? '').replace(
              /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g,
              ' ',
            );
          const message = cleanText(scrubSecrets(String(body?.message ?? ''))).slice(0, 800);
          const stack = cleanText(scrubSecrets(String(body?.stack ?? ''))).replace(/\s+/g, ' ').slice(0, 8000);
          if (!allowClientError(kind)) {
            return json(200, { ok: true, limited: true });
          }
          plog(store, `界面脚本错误（${kind}）：${message}${stack === '' ? '' : ` | ${stack}`}`);
          return json(200, { ok: true });
        } catch (error) {
          if (error?.code === 'PLANBOX_PAYLOAD_TOO_LARGE') {
            return json(413, { ok: false, message: '请求体过大 / payload too large' });
          }
          return json(400, { ok: false, message: String(error?.message ?? error) });
        }
      },
    }),
  );

  disposers.push(
    connection.fetch.register({
      path: '/api/planbox/locate',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: async (request) => {
        if (!loopbackGuard(request)) {
          return json(403, { ok: false, message: '只允许本机回环来源 / loopback origin required' });
        }
        try {
          const params = new URL(request.url).searchParams;
          const sessionId = params.get('sessionId') ?? '';
          const requested = Number(params.get('turn') ?? 0) || 0;
          if (sessionId === '') return json(400, { ok: false, message: '缺少 sessionId / Missing sessionId' });
          const controller = withTimeout(undefined, 8_000);
          const listed = await ctx.sessionController.list({}, controller);
          const exists = (listed?.items ?? []).some((summary) => summary?.sessionId === sessionId);
          if (!exists) return json(200, { ok: true, sessionExists: false, turnExists: false, latestTurn: 0 });
          let latestTurn = 0;
          let turnExists = requested === 0 ? true : null;
          let turnCheckUnavailable = false;
          try {
            const page = await ctx.sessionController.events(
              { address: { kind: 'session', sessionId }, maxMessages: 200 },
              controller,
            );
            const ranges = rewindRanges(page?.records);
            let targetHidden = false;
            for (const record of page?.records ?? []) {
              const event = record && record.type === 'event' ? record.event : null;
              const turn = Number(event?.data?.turn ?? 0) || 0;
              if (turn > 0 && isHiddenSeq(Number(event.seq ?? record.seq ?? 0), ranges)) {
                if (turn === requested) targetHidden = true;
                continue;
              }
              if (turn > 0) {
                latestTurn = Math.max(latestTurn, turn);
                if (turn === requested) turnExists = true;
              }
            }
            if (latestTurn === 0) latestTurn = Number(anchorOf(page?.records)?.turn ?? 0) || 0;
            if (requested > 0 && turnExists !== true && targetHidden) turnExists = false;
            // 只看尾部窗口无法证明“较旧回合不存在”。只有目标回合晚于已知最新回合时
            // 才能确定它不存在；其余未知情况返回 null，让客户端按原锚点尝试。
            if (requested > 0 && turnExists !== true && latestTurn > 0 && requested > latestTurn) {
              turnExists = false;
            }
          } catch {
            // 读取失败不是“回合不存在”；明确告知客户端预检不可用。
            turnCheckUnavailable = true;
          }
          return json(200, {
            ok: true,
            sessionExists: true,
            turnExists,
            ...(turnCheckUnavailable ? { turnCheckUnavailable: true } : {}),
            latestTurn,
          });
        } catch (error) {
          return json(500, { ok: false, message: String(error?.message ?? error) });
        }
      },
    }),
  );

  disposers.push(
    connection.fetch.register({
      path: '/api/planbox/pending',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: async (request) => {
        if (!loopbackGuard(request)) {
          return json(403, { ok: false, message: '只允许本机回环来源 / loopback origin required' });
        }
        try {
          const refreshing = new URL(request.url).searchParams.get('refresh') === '1';
          const pending = await collectPending(ctx, store, { refresh: refreshing });
          const auto = readAutoRun(store);
          const config = store.config();
          return json(200, {
            ok: true,
            ...pending,
            undoCount: store.undoCount(),
            autoResume: config.autoResume === true,
            idleMinutes: config.idleMinutes,
            supervisor: process.env.DSH_PLANBOX_SUPERVISOR === '1',
            desktop: desktopHostDetected(),
            pendingRestart: typeof auto.pendingFingerprint === 'string' && auto.pendingFingerprint !== '',
            bridgeReady: Number(auto.desktopBridge ?? 0) > 0,
            bridgeAt: Number(auto.desktopBridge ?? 0) || 0,
            restartBlocked: auto.restartBlocked === true,
            conflictPlugins: Array.isArray(store.conflictPlugins) ? store.conflictPlugins : [],
            bootId: PROCESS_BOOT_ID,
            restartAt: Number(auto.restartAt ?? 0) || 0,
            autoFailures:
              auto.lastFailure !== null && typeof auto.lastFailure === 'object' && Array.isArray(auto.lastFailure.items)
                ? auto.lastFailure.items
                : [],
            lastAuto:
              Number(auto.canceledNotice?.at ?? 0) > Number(auto.lastAutoAckAt ?? 0) &&
              Number(auto.canceledNotice?.at ?? 0) >= Number(auto.ranAt ?? 0)
                ? {
                    at: Number(auto.canceledNotice.at),
                    status: 'error',
                    resumed: 0,
                    failed: 0,
                    message: String(auto.canceledNotice.message ?? ''),
                  }
                : Number(auto.ranAt ?? 0) > Number(auto.lastAutoAckAt ?? 0) &&
              autoNoticeVisible(auto)
                ? {
                    at: Number(auto.ranAt),
                    status: String(auto.status ?? ''),
                    resumed: Number(auto.resumed ?? 0),
                    failed: Number(auto.failed ?? 0),
                    message:
                      auto.status === 'error'
                        ? String(auto.message ?? '')
                        : Number(auto.failed ?? 0) > 0
                          ? `${Number(auto.failed)} 条续跑失败`
                          : '',
                  }
                : null,
          });
        } catch (error) {
          return json(500, { ok: false, message: String(error?.message ?? error) });
        }
      },
    }),
  );

  disposers.push(
    connection.fetch.register({
      path: '/api/planbox/state',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: async (request) => {
        if (!loopbackGuard(request)) {
          return json(403, { ok: false, message: '只允许本机回环来源 / loopback origin required' });
        }
        try {
          const auto = readAutoRun(store);
          const config = store.config();
          return json(200, {
            ok: true,
            autoResume: config.autoResume === true,
            idleMinutes: config.idleMinutes,
            desktop: desktopHostDetected(),
            supervisor: process.env.DSH_PLANBOX_SUPERVISOR === '1',
            restartAt: Number(auto.restartAt ?? 0) || 0,
            chatNotice: config.chatNotice !== false,
            restartCount: Array.isArray(auto.restartItems) ? auto.restartItems.length : 0,
            restartSessions: Array.isArray(auto.restartItems)
              ? [
                  ...new Set(
                    auto.restartItems
                      .map((item) => (typeof item?.sessionId === 'string' ? item.sessionId : ''))
                      .filter((sessionId) => sessionId !== ''),
                  ),
                ]
              : [],
            pendingRestart: typeof auto.pendingFingerprint === 'string' && auto.pendingFingerprint !== '',
            bridgeReady: Number(auto.desktopBridge ?? 0) > 0,
            bridgeAt: Number(auto.desktopBridge ?? 0) || 0,
            bootId: PROCESS_BOOT_ID,
            instanceId: store.instanceId,
            leaseOwner: instanceLeaseOwner(store),
            instancePid: process.pid,
          });
        } catch (error) {
          return json(500, { ok: false, message: String(error?.message ?? error) });
        }
      },
    }),
  );

  disposers.push(
    connection.fetch.register({
      path: '/api/planbox/bridge-ack',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        if (!loopbackGuard(request)) return json(403, { ok: false, message: '只允许本机回环来源 / loopback origin required' });
        try {
          const body = await request.json().catch(() => ({}));
          const bridgeAt = Number(body?.bridgeAt ?? 0) || 0;
          const state = readAutoRun(store);
          if (bridgeAt === 0 || Number(state.desktopBridge ?? 0) !== bridgeAt) {
            return json(409, { ok: false, message: '桥标记已过期或不存在 / bridge token expired or missing' });
          }
          // 客户端确认接住了桥：清掉标记，看门狗自然退出；重启由 Desktop 执行。
          writeAutoRun(store, {
            ...state,
            desktopBridge: 0,
            bridgeAck: bridgeAt,
            restartBlocked: false,
          });
          return json(200, { ok: true, action: 'bridge-ack', bridgeAt });
        } catch (error) {
          return json(400, { ok: false, message: String(error?.message ?? error) });
        }
      },
    }),
  );

  disposers.push(
    connection.fetch.register({
      path: '/api/planbox/bridge-ping',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        if (!loopbackGuard(request)) return json(403, { ok: false, message: '只允许本机回环来源 / loopback origin required' });
        try {
          const body = await request.json().catch(() => ({}));
          const now = Date.now();
          if (now - (bridgePingLoggedAt ?? 0) > 30_000) {
            bridgePingLoggedAt = now;
            plog(
              store,
              `bridge-ping visible=${body?.visible === true} hasBridge=${body?.hasBridge === true} desktop=${desktopHostDetected()}`,
            );
          }
          const state = readAutoRun(store);
          const capable = body?.hasBridge === true;
          const visible = body?.visible === true;
          if (state.bridgeCapable !== capable || state.bridgeVisible !== visible) {
            writeAutoRun(store, {
              ...state,
              bridgeCapable: capable,
              bridgeVisible: visible,
              bridgeLastPingAt: now,
            });
          }
          return json(200, { ok: true });
        } catch (error) {
          return json(400, { ok: false, message: String(error?.message ?? error) });
        }
      },
    }),
  );

  disposers.push(
    connection.fetch.register({
      path: '/api/planbox/restart',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        if (!loopbackGuard(request)) return json(403, { ok: false, message: '只允许本机回环来源 / loopback origin required' });
        try {
          const body = await request.json().catch(() => ({}));
          const action = body?.action === 'cancel' ? 'cancel' : body?.action === 'now' ? 'now' : '';
          if (action === '') return json(400, { ok: false, message: 'action 必须是 now 或 cancel / action must be now or cancel' });
          if (action === 'cancel') {
            // 取消只撤本轮：清倒计时窗口、发现不结算；本轮预算保持已用直到下一句真人消息。
            // 总开关保持开启，用户不必再去手动打开。
            cancelRestartBatch(store, 'restart-api-cancel');
            return json(200, { ok: true, action: 'cancel', autoResume: store.config().autoResume === true });
          }
          const outcome = requestAutoRestartNow(ctx, store);
          return json(outcome.status, outcome.body);
        } catch (error) {
          return json(400, { ok: false, message: String(error?.message ?? error) });
        }
      },
    }),
  );

  disposers.push(
    connection.fetch.register({
      path: '/api/planbox/auto-ack',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        if (!loopbackGuard(request)) return json(403, { ok: false, message: '只允许本机回环来源 / loopback origin required' });
        try {
          const body = await request.json().catch(() => ({}));
          const ids = Array.isArray(body?.ids) ? body.ids.filter((id) => typeof id === 'string') : [];
          const state = readAutoRun(store);
          const batchFingerprint =
            state.lastFailure?.fingerprint ?? state.pendingFingerprint ?? '';
          if (body?.auto === true) {
            // 确认整条「上次自动重启」横幅：清掉失败记录、抑制这一批任务再自动重试。
            writeAutoRun(store, {
              ...state,
              lastAutoAckAt: Date.now(),
              lastFailure: null,
              attempts: 0,
              ackFingerprint: batchFingerprint || state.ackFingerprint || '',
              // 用户确认＝要求再试一次，连窗口限次一起放行。
              autoRestarts: [],
              restartBlocked: false,
              // 旧提示可能来自已删除的限次逻辑，确认后一并清掉，避免下次误显示。
              message: '',
              canceledNotice: null,
            });
            return json(200, { ok: true, autoFailures: [], lastAuto: null });
          }
          const current = Array.isArray(state.lastFailure?.items) ? state.lastFailure.items : [];
          const remaining = ids.length === 0 ? [] : current.filter((entry) => !ids.includes(entry.id));
          writeAutoRun(store, {
            ...state,
            attempts: remaining.length > 0 ? state.attempts : 0,
            ackFingerprint: remaining.length > 0 ? state.ackFingerprint ?? '' : batchFingerprint || state.ackFingerprint || '',
            lastFailure:
              remaining.length > 0 ? { ...state.lastFailure, items: remaining } : null,
          });
          return json(200, { ok: true, autoFailures: remaining });
        } catch (error) {
          return json(400, { ok: false, message: String(error?.message ?? error) });
        }
      },
    }),
  );

  disposers.push(
    connection.fetch.register({
      path: '/api/planbox/resume',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        if (!loopbackGuard(request)) return json(403, { ok: false, message: '只允许本机回环来源 / loopback origin required' });
        try {
          const body = await request.json().catch(() => ({}));
          const ids = Array.isArray(body?.ids) ? body.ids.filter((id) => typeof id === 'string') : [];
          const all = body?.all === true;
          const result = await resumeSelected(ctx, store, { ids, all });
          return json(200, { ok: true, ...result });
        } catch (error) {
          return json(500, { ok: false, message: String(error?.message ?? error) });
        }
      },
    }),
  );

  disposers.push(
    connection.fetch.register({
      path: '/api/planbox/defer',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        if (!loopbackGuard(request)) return json(403, { ok: false, message: '只允许本机回环来源 / loopback origin required' });
        try {
          const body = await request.json().catch(() => ({}));
          const item = await deferFromSession(
            ctx,
            store,
            typeof body?.sessionId === 'string' ? body.sessionId : '',
            {
              title: typeof body?.title === 'string' ? body.title : undefined,
              prompt: typeof body?.prompt === 'string' ? body.prompt : undefined,
              note: typeof body?.note === 'string' ? body.note : undefined,
              anchor: body?.anchor,
              origin: 'manual',
            },
          );
          // 新任务登记后补一次巡检，不必等下一轮对话。
          store.scheduleTick?.();
          return json(200, {
            ok: true,
            item: { id: item.id, sessionId: item.sessionId, title: item.title },
          });
        } catch (error) {
          return json(400, { ok: false, message: String(error?.message ?? error) });
        }
      },
    }),
  );

  disposers.push(
    connection.fetch.register({
      path: '/api/planbox/note',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        if (!loopbackGuard(request)) {
          return json(403, { ok: false, message: '只允许本机回环来源 / loopback origin required' });
        }
        try {
          const body = await request.json().catch(() => ({}));
          const id = typeof body?.id === 'string' ? body.id.trim() : '';
          if (id === '') return json(400, { ok: false, message: '缺少任务 id / Missing task id' });
          const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 2000) : '';
          const existing = store.queue().find((item) => item?.id === id);
          if (existing) {
            const updated = typeof store.update === 'function' ? store.update(id, { note }) : null;
            if (!updated) return json(404, { ok: false, message: '任务不存在或不可编辑 / Task not found' });
            return json(200, { ok: true, item: { id: updated.id, note: updated.note ?? '' } });
          }
          // 发现（scan:）/中断（abnormal:）等非队列任务：备注单独存 notes.json，不依赖扫描缓存。
          if (/^(?:scan|abnormal):/.test(id) && typeof store.setNote === 'function') {
            const saved = store.setNote(id, note);
            return json(200, { ok: true, item: { id, note: saved } });
          }
          return json(404, { ok: false, message: '任务不存在或不可编辑 / Task not found' });
        } catch (error) {
          return json(400, { ok: false, message: String(error?.message ?? error) });
        }
      },
    }),
  );

  disposers.push(
    connection.fetch.register({
      path: '/api/planbox/dismiss',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        if (!loopbackGuard(request)) return json(403, { ok: false, message: '只允许本机回环来源 / loopback origin required' });
        try {
          const body = await request.json().catch(() => ({}));
          const ids = Array.isArray(body?.ids) ? body.ids.filter((id) => typeof id === 'string') : [];
          const cacheItems = store.scanCache?.value?.items ?? [];
          const byId = new Map(cacheItems.map((item) => [item.id, item]));
          const queueById = new Map(store.queue().map((entry) => [entry.id, entry]));
          const dismissedBefore = store.dismissed();
          const queueIds = [];
          const dismissals = [];
          // 扫描/异常 id 必须能落到真实会话上，否则不写永久忽略记录。
          // 不信任扫描缓存（可能是已删除会话的残留）；列表失败时统一放行，避免半放行。
          let knownSessions = null;
          let validationUnavailable = false;
          const sessionKnown = async (sessionId) => {
            if (validationUnavailable) return true;
            if (knownSessions === null) {
              knownSessions = new Set();
              try {
                const controller = withTimeout(undefined, 8_000);
                const listed = await ctx.sessionController.list({}, controller);
                for (const summary of listed?.items ?? []) {
                  if (summary && typeof summary.sessionId === 'string') knownSessions.add(summary.sessionId);
                }
              } catch (error) {
                validationUnavailable = true;
                return true;
              }
            }
            return knownSessions.has(sessionId);
          };
          const doneIds = new Set();
          const doneSessions = new Set();

          for (const id of ids) {
            if (id.startsWith('queue:')) {
              if (!queueById.has(id)) continue;
              queueIds.push(id);
              doneIds.add(id);
              const sessionId = queueById.get(id)?.sessionId;
              if (sessionId !== undefined) doneSessions.add(sessionId);
            } else if (id.startsWith('scan:') || id.startsWith('abnormal:')) {
              const item = byId.get(id);
              const sessionId = item?.sessionId ?? id.slice(id.indexOf(':') + 1);
              if (sessionId === '') continue;
              if (!(await sessionKnown(sessionId))) continue;
              dismissals.push({
                sessionId,
                at: item?.updatedAt,
                previous: dismissedBefore[sessionId] ?? null,
              });
              doneIds.add(id);
              doneSessions.add(sessionId);
            }
          }
          // 批量一次落盘：删除登记 + 写忽略记录，并把这一步放入撤回栈。
          if (doneIds.size > 0) {
            store.pushUndo({
              queue: queueIds.map((id) => queueById.get(id)).filter(Boolean),
              dismissed: dismissals.map(({ sessionId, previous }) => ({ sessionId, previous })),
            });
          }
          if (queueIds.length > 0) store.remove(queueIds);
          if (dismissals.length > 0) {
            store.dismissMany(dismissals.map(({ sessionId, at }) => ({ sessionId, at })));
          }
          forgetFromCache(store, doneIds, doneSessions);
          return json(200, { ok: true, changed: doneIds.size, undoCount: store.undoCount() });
        } catch (error) {
          return json(500, { ok: false, message: String(error?.message ?? error) });
        }
      },
    }),
  );

  disposers.push(
    connection.fetch.register({
      path: '/api/planbox/undo',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        if (!loopbackGuard(request)) return json(403, { ok: false, message: '只允许本机回环来源 / loopback origin required' });
        try {
          const record = store.popUndo();
          if (record === null) {
            return json(409, { ok: false, message: '没有可撤回的忽略操作 / Nothing to undo' });
          }
          const queueRestored = store.restoreQueue(record.queue);
          const dismissedRestored = store.restoreDismissed(record.dismissed);
          store.invalidateScan();
          return json(200, {
            ok: true,
            queueRestored,
            dismissedRestored,
            undoCount: store.undoCount(),
          });
        } catch (error) {
          return json(500, { ok: false, message: String(error?.message ?? error) });
        }
      },
    }),
  );

  return () => {
    for (const dispose of disposers) {
      try {
        if (typeof dispose === 'function') dispose();
        else if (typeof dispose?.dispose === 'function') dispose.dispose();
      } catch {
        /* 释放失败不阻塞插件卸载 */
      }
    }
    changeBroadcaster.dispose();
    if (store.onChange !== undefined) store.onChange = previousOnChange;
  };
}

function sessionIdOf(exec) {
  return exec?.agent?.session?.id ?? exec?.agent?.id ?? exec?.agent?.sessionId ?? '';
}

const OUTPUT_BASE = { type: 'object', additionalProperties: false };

/**
 * 模型可调用的工具只剩查看；登记与恢复都走侧栏 UI，自动发现靠扫描。
 * @param {object} ctx - 宿主上下文。
 * @param {ReturnType<typeof createStore>} store - 持久存储。
 * @returns {object[]} 工具定义。
 */
export function createToolDefinitions(ctx, store) {
  const listTool = {
    name: 'planbox_list',
    description: 'List plan tasks: manual, found, interrupted. / 列出计划任务：手动、发现、中断三类。',
    parameters: { type: 'object', additionalProperties: false, properties: {} },
    output: {
      schema: {
        ...OUTPUT_BASE,
        properties: {
          ok: { type: 'boolean' },
          count: { type: 'integer' },
          items: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                id: { type: 'string' },
                source: { type: 'string' },
                origin: { type: 'string' },
                kind: { type: 'string' },
                sessionId: { type: 'string' },
                title: { type: 'string' },
                anchor: {
                  type: 'object',
                  additionalProperties: false,
                  properties: {
                    turn: { type: 'integer' },
                    seq: { type: 'integer' },
                    at: { type: 'integer' },
                    messageId: { type: 'string' },
                    kind: { type: 'string' },
                  },
                },
                snapshot: {
                  type: 'object',
                  additionalProperties: false,
                  properties: {
                    nextSteps: { type: 'array', items: { type: 'string' } },
                    filesTouched: { type: 'array', items: { type: 'string' } },
                    verifyCommand: { type: 'string' },
                    lastFailedCommand: { type: 'string' },
                  },
                  required: ['nextSteps', 'filesTouched', 'verifyCommand', 'lastFailedCommand'],
                },
                updatedAt: { type: 'integer' },
                prompt: { type: 'string' },
                snippet: { type: 'string' },
              },
              required: ['id', 'source', 'sessionId', 'title', 'updatedAt'],
            },
          },
        },
        required: ['ok', 'count', 'items'],
      },
      render(_args, value) {
        if (value.count === 0) return [{ type: 'text', text: '当前没有计划任务。' }];
        const line = (item) => {
          const kind = kindOf(item);
          const tag = kind === 'manual' ? '手动/Manual' : kind === 'interrupted' ? '中断/Interrupted' : '发现/Found';
          const detail = item.snippet ? `\n  ${item.snippet}` : '';
          const anchor =
            item.anchor?.turn > 0
              ? ` · 第 ${item.anchor.turn} 轮`
              : item.anchor?.seq > 0
                ? ` · 消息 #${item.anchor.seq}`
                : '';
          return `- [${tag}] ${item.title}（${item.sessionId}）${anchor}${detail}`;
        };
        const manual = value.items.filter((item) => kindOf(item) === 'manual');
        const auto = value.items.filter((item) => kindOf(item) === 'auto');
        const interrupted = value.items.filter((item) => kindOf(item) === 'interrupted');
        const sections = [];
        if (manual.length > 0) {
          sections.push(`【手动 / Manual】\n${manual.map(line).join('\n')}`);
        }
        if (auto.length > 0) {
          sections.push(`【发现 / Found】\n${auto.map(line).join('\n')}`);
        }
        if (interrupted.length > 0) {
          sections.push(`【中断 / Interrupted】\n${interrupted.map(line).join('\n')}`);
        }
        return [{ type: 'text', text: `计划任务共 ${value.count} 条：\n\n${sections.join('\n\n')}` }];
      },
    },
    async execute(_args, exec) {
      const sessionId = sessionIdOf(exec);
      const pending = await collectPending(ctx, store, { refresh: true });
      // 只返回调用方会话自己的条目：别的会话的 prompt/snippet 不能进入当前模型上下文。
      // 拿不到会话 id 时按空列表处理（fail closed）。
      const items = sessionId === '' ? [] : pending.items.filter((item) => item.sessionId === sessionId);
      return {
        ok: true,
        count: items.length,
        items: items.map((item) => ({
          id: item.id,
          source: item.source,
          origin: item.origin ?? 'manual',
          kind: kindOf(item),
          sessionId: item.sessionId,
          title: item.title,
          ...(item.anchor === null || item.anchor === undefined ? {} : { anchor: item.anchor }),
          ...(item.snapshot === null || item.snapshot === undefined ? {} : { snapshot: item.snapshot }),
          updatedAt: Math.round(item.updatedAt),
          prompt: item.prompt ?? '',
          snippet: item.snippet ?? '',
        })),
      };
    },
  };

  // 只向模型暴露登记与查看；恢复必须由用户在侧栏面板审核后触发。
  // resumeSelected 仍由 /api/planbox/resume 使用，但不再注册模型工具。
  return [listTool];
}

/**
 * 插件入口。
 * @param {object} ctx - 宿主上下文。
 */
const RUNTIME_KEY = Symbol.for('dsh-planbox-dyb:runtime');
const EFFECT_ORIGINAL_KEY = Symbol.for('dsh-planbox-dyb:effect-original');
const ON_ORIGINAL_KEY = Symbol.for('dsh-planbox-dyb:on-original');

/**
 * 安装本代 runtime：全局单例 + 所有 effect/on 注册统一走 track()。
 * 每条注册用 key 做 once 保护；同代重复注册直接复用，换代时上一代先整体 dispose。
 * @param {object} ctx - 宿主上下文。
 * @returns {object} 本代 runtime。
 */
function installRuntime(ctx) {
  // 同进程热重载：先让上一代实例释放所有 effect/监听/定时器，再注册新一代。
  const previousRuntime = globalThis[RUNTIME_KEY];
  if (previousRuntime !== undefined && typeof previousRuntime.dispose === 'function') {
    try {
      previousRuntime.dispose();
    } catch (error) {
      console.warn('[planbox-dyb] 上一代实例释放失败', error);
    }
  }
  const runtime = {
    generation: Number(previousRuntime?.generation ?? 0) + 1,
    disposed: false,
    disposers: new Set(),
    registered: new Map(),
    dispose() {
      if (this.disposed) return;
      this.disposed = true;
      // 反向执行：后注册的监听先撤，避免清理期间仍被旧监听回调。
      for (const dispose of [...this.disposers].reverse()) {
        try {
          dispose();
        } catch {
          /* 单个清理失败不阻塞其余清理 */
        }
      }
      this.disposers.clear();
      this.registered.clear();
      try {
        disposeAutoRestartState();
      } catch {
        /* 旧模块可能已卸载 */
      }
    },
  };

  /** 注册一次并登记清理；同一代内相同 key 只注册一次（once 保护）。 */
  const track = (key, register) => {
    if (runtime.disposed) return () => {};
    const existing = runtime.registered.get(key);
    if (existing !== undefined) return existing;
    let dispose = null;
    let active = true;
    const cleanup = () => {
      if (!active) return;
      active = false;
      runtime.registered.delete(key);
      runtime.disposers.delete(cleanup);
      const fn = dispose;
      dispose = null;
      if (typeof fn === 'function') {
        try {
          fn();
        } catch {
          /* 清理函数本身失败不影响其余注册 */
        }
      }
    };
    runtime.registered.set(key, cleanup);
    runtime.disposers.add(cleanup);
    try {
      dispose = register();
    } catch (error) {
      runtime.registered.delete(key);
      runtime.disposers.delete(cleanup);
      active = false;
      throw error;
    }
    return cleanup;
  };

  // effectDepth 用来判断 ctx.on 是否发生在某个 effect 内：
  // effect 内注册的监听由该 effect 的清理统一撤销，避免同一 disposer 被撤两次。
  let effectDepth = 0;
  let effectSeq = 0;
  let onSeq = 0;
  if (typeof ctx.effect === 'function') {
    // 同一次 apply 内 ctx.effect 只会被包一层；重复 apply 复用最初的宿主实现。
    const originalEffect = (ctx.effect[EFFECT_ORIGINAL_KEY] ?? ctx.effect).bind(ctx);
    const effect = (fn, label) => {
      const key = `effect:${label ?? `#${(effectSeq += 1)}`}`;
      return track(key, () =>
        originalEffect(() => {
          effectDepth += 1;
          try {
            return fn();
          } finally {
            effectDepth -= 1;
          }
        }),
      );
    };
    effect[EFFECT_ORIGINAL_KEY] = originalEffect;
    ctx.effect = effect;
  }
  if (typeof ctx.on === 'function') {
    const originalOn = (ctx.on[ON_ORIGINAL_KEY] ?? ctx.on).bind(ctx);
    const on = (event, handler, options) => {
      if (effectDepth === 0) {
        return track(`on:${event}#${(onSeq += 1)}`, () => originalOn(event, handler, options));
      }
      return originalOn(event, handler, options);
    };
    on[ON_ORIGINAL_KEY] = originalOn;
    ctx.on = on;
  }
  globalThis[RUNTIME_KEY] = runtime;
  return runtime;
}

/**
 * 自身是否还装在磁盘上。
 * 默认看本模块所在目录的 package.json：Desktop 的 generation 被 remove/replace 时
 * 目录先被删掉，此处即可判定「我正在被拆除」，从而不再挂事件与定时器。
 * 同时检查 index.js：替换到一半时可能出现「package.json 还在、实现文件已先被删」的中间态。
 */
export function selfInstallMissing(dir = path.dirname(fileURLToPath(import.meta.url))) {
  try {
    return (
      !fs.existsSync(path.join(dir, 'package.json')) || !fs.existsSync(path.join(dir, 'index.js'))
    );
  } catch {
    return false;
  }
}

/** 本模块加载时的安装指纹；apply 时记录，tick 时用来发现「目录还在但内容已被换」。 */
let SELF_FINGERPRINT = '';
/** 「内容已更新」的提示只打一次，避免每个 tick 刷屏。 */
let selfReplaceNoticed = false;

/** 安装目录里 index.js 的 sha256；读不到返回空串。 */
export function selfFingerprint(dir = path.dirname(fileURLToPath(import.meta.url))) {
  try {
    return createHash('sha256').update(fs.readFileSync(path.join(dir, 'index.js'))).digest('hex');
  } catch {
    return '';
  }
}

/** 目录里的 index.js 已经和本进程当初加载的不是同一份 ⇒ 正在被替换，别再产生副作用。 */
export function selfReplaced(expected = SELF_FINGERPRINT, dir = path.dirname(fileURLToPath(import.meta.url))) {
  const want = typeof expected === 'string' ? expected : '';
  if (want === '') return false;
  const now = selfFingerprint(dir);
  return now !== '' && now !== want;
}

export function apply(ctx) {
  // Desktop 卸载/替换插件时，generation 目录会先消失，再过一会儿宿主才把旧模块卸下。
  // 这期间若继续挂事件与路由，宿主会在已被拆除的上下文里建 effect，报
  // `cannot create effect on inactive context` 并把会话打成永久僵死。
  // 见 docs/INCIDENT-2026-12-08-profile-wipe.md。
  if (selfInstallMissing()) {
    console.warn(
      '[planbox-dyb] 自身安装目录已不存在（插件正在被移除/替换）：本次不挂事件、不参与自动链路',
    );
    return;
  }
  // 记下本次加载的实现指纹；tick 时用它发现「目录还在但文件已被替换」。
  SELF_FINGERPRINT = selfFingerprint();
  const runtime = installRuntime(ctx);
  const store = createStore({ dataDir: process.env.DSH_PLANBOX_DIR?.trim() || undefined });
  // 倒计时被清掉时写清原因：排查「为什么没重启」不再靠猜。
  setClearLogger((reason) => plog(store, `清掉倒计时（${reason}）`));
  // 同进程热重载：先释放旧实例的定时器/确认卡，避免新旧逻辑并行。
  disposeAutoRestartState();
  const leaseOwner = claimInstanceLease(store);
  store.instanceOwner = leaseOwner;
  if (!leaseOwner) {
    console.warn(`[planbox-dyb] 另一实例持有租约，本实例只读，不参与自动链路 ${instanceTag(store)}`);
  } else {
    console.log(`[planbox-dyb] 持有实例租约 ${instanceTag(store)}`);
  }
  // 上一轮由桥发起的重启标记必须在新进程启动时清掉，否则新页面一读到就会再重启一次。
  clearStaleBridge(store);
  // 旧版本预算没有时间戳：以本次加载为基线，之后任意会话的新真人消息都算新一轮。
  ensureRestartBudgetTimestamp(store);
  // 轮次开始立即撤倒计时；真实用户回合结束立即补一次巡检，不依赖周期。
  let runTickNow = null;
  const quickTick = createQuickTickScheduler((quiet) => runTickNow?.(quiet));
  // 路由（登记任务、改开关）通过它请求一次巡检，不再依赖周期轮询。
  store.scheduleTick = () => quickTick.schedule();
  // 回合结束后的第一次扫描延后 600ms（结束瞬间宿主正把最后一条消息推给界面）；
  // 延迟扫描强制重读刚结束的会话，并按会话去重、随插件卸载取消。
  const turnEndScan = createTurnEndScanner({ ctx, store });
  if (typeof ctx.effect === 'function') {
    try {
      ctx.effect(() => () => turnEndScan.cancelAll(), 'planbox: delayed turn-end scans');
    } catch {
      /* 极端宿主没有 effect：unref 的定时器随进程退出回收 */
    }
  }
  // 事件全丢兜底：太久没收到 session/event 与 api-session/status 时，低频有限次全量重扫 + 巡检。
  const eventLossFallback = createEventLossFallback({
    runScan: () => {
      plog(store, '事件静默兜底：全量重扫一次');
      return scanCandidates(ctx, store, { refresh: true });
    },
    afterScan: () => quickTick.schedule(),
  });
  if (typeof ctx.effect === 'function') {
    try {
      ctx.effect(() => () => eventLossFallback.dispose(), 'planbox: event-loss fallback scans');
    } catch {
      /* 极端宿主没有 effect：unref 的定时器随进程退出回收 */
    }
  }
  // 每个会话「这一回合是否有真人发言」：只有真人回合结束才巡检一次。
  const realTurns = new Set();
  // 插件在同一进程内被重载（安装新构建、热重载）时，内存里的倒计时会丢：
  // 按持久状态恢复——未到点就重挂定时器，已到点就立刻补一次巡检。
  const restored = leaseOwner
    ? restorePendingRestart(store, {
        scheduleDeadline: (at) => scheduleRestartDeadline(ctx, store, {}, at),
        scheduleTick: () => quickTick.schedule(),
      })
    : 'not-owner';
  if (restored === 'rescheduled') console.log('[planbox-dyb] 恢复未到点的重启倒计时');
  if (restored === 'expired') console.log('[planbox-dyb] 倒计时已到点，补一次巡检');
  // 重载时若桥还在等页面接住，旧模块的看门狗已随实例消失，这里重新挂上。
  const pendingBridge = Number(readAutoRun(store).desktopBridge ?? 0);
  if (pendingBridge > 0) {
    scheduleBridgeWatchdog(store, pendingBridge);
    console.log('[planbox-dyb] 恢复桌面桥看门狗');
  }
  // 跨进程后旧的挂起回合不会再有 turn/end：清掉，避免任务被永久隐藏。
  const clearedScanPending =
    typeof store.clearScanPending === 'function' ? store.clearScanPending() : 0;
  if (clearedScanPending > 0) {
    console.log(`[planbox-dyb] 清理 ${clearedScanPending} 条跨进程挂起的 scan 记录`);
  }
  if (typeof ctx.on === 'function') {
    // 每次真人回合结束（status running=false）后做 3 次安静巡检：+2s / +12s / +22s。
    const statusBurst = createStatusBurst((quiet) => quickTick.schedule(quiet));
    // 启动/热重载后先补一次三连扫：不依赖事件，覆盖重载后事件失效的空窗。
    statusBurst.fire();
    ctx.effect(
      () => {
        const off = ctx.on('api-session/status', (statusSessionId, running) => {
          eventLossFallback.noteEvent();
          console.log(`[planbox-dyb] session status running=${String(running)}`);
          if (running !== true) {
            // 本轮结束：先让状态落盘，再在 2/12/22 秒各扫一次。
            statusBurst.fire();
            // 不等 turn/end，但也不在推送时刻抢存储：延后 600ms 强制重读这个会话。
            turnEndScan.schedule(typeof statusSessionId === 'string' ? statusSessionId : '');
            quickTick.schedule();
            // 兜底：session/event 的 user/message 事件在某些宿主不稳定（热重载后不投递），
            // 这里用 events() 直接核对「倒计时 armed seq 之后是否又有真人发言」，
            // 有就立即撤掉倒计时，避免用户「停」了却要等到点复核才撤。
            void (async () => {
              const state = readAutoRun(store);
              if (Number(state.restartAt ?? 0) <= 0) return;
              const spoke = await userSpokeDetailsSince(ctx, state).catch(() => ({
                spoke: false,
                seq: 0,
                at: 0,
              }));
              if (spoke.spoke) {
                if (cancelCountdownForActivity(store)) {
                  console.log('[planbox-dyb] running=false 兜底检测到用户已发言，撤掉倒计时');
                }
                // 统一口径：这句真人消息就是新一轮；释放本轮预算，
                // 让本次回合结束时只要还有发现就重新起倒计时。
                if (releaseRestartBudgetForUser(store, spoke.seq, spoke.at || Date.now())) {
                  console.log('[planbox-dyb] running=false 兜底检测到用户已发言，释放本轮重启额度');
                }
              }
            })();
            return;
          }
          // 新轮次开始：真人消息刚落进会话，立刻后台扫一次，角标不用等回合结束（target: 1 秒内）。
          void scanOnStatusRunning(ctx, store, typeof statusSessionId === 'string' ? statusSessionId : '');
          // 不在 running=true 时撤倒计时：插件自己的「重启中」提示也会开一个回合，
          // 撤掉会把刚到点写入的桥清空，导致这次重启被取消。
          // 真实用户发言的撤销统一放到 session/event 的 user/message 分支。
        });
        return () => {
          if (typeof off === 'function') off();
          statusBurst.dispose();
        };
      },
      'planbox: cancel countdown on new turn',
    );
    // api-session/status 只在 Agent 启动时报 true，轮次结束不一定报 false；
    // 直接订阅会话事件流的 turn/end，轮次一结束就补一次巡检。
    // 老宿主（如 0.2.2-rc.x）可能没有 session/event：注册失败不能拖垮整个插件。
    const probeSeen = new Map();
    try {
      ctx.effect(
        () =>
        ctx.on('session/event', (session, event) => {
          eventLossFallback.noteEvent();
          const sessionId = typeof session?.id === 'string' ? session.id : '';
          // 探针：确认宿主到底投递哪些 session/event（DSH_PLANBOX_EVENT_PROBE=1 时打开）。
          if (EVENT_PROBE) {
            try {
              const type = String(event?.type ?? '?');
              const n = (probeSeen.get(type) ?? 0) + 1;
              probeSeen.set(type, n);
              const hot = /user|prompt|turn\/start|turn\/end/.test(type);
              if (n === 1 || (hot && n <= 30) || n % 200 === 0) {
                const keys =
                  event && event.data && typeof event.data === 'object' ? Object.keys(event.data).join(',') : '';
                plog(store, `[probe] #${n} type=${type} session=${sessionId.slice(0, 8)} data=${keys}`);
              }
            } catch {
              /* 探针失败不影响主流程 */
            }
          }
          if (event?.type === 'user/message') {
            // 用户继续对话：刷新本轮的一次性重启额度，并记下这一回合有真人发言。
            if (isRealUserMessage(event)) {
              realTurns.add(sessionId);
              store.invalidateScan({ keepSessions: true });
              console.log(`[planbox-dyb] 收到真人发言（${sessionId || '?'}）`);
              // 失效会作废在飞的强制扫描（epoch 变了）：消息一到就为这个会话补一次强制重读，
              // 角标不用等下一轮；running=true 的扫描仍作为 user/message 不投递时的兜底。
              if (sessionId !== '') void scanSessionNow(ctx, store, sessionId);
              if (store.scanHint) delete store.scanHint[sessionId];
              if (cancelCountdownForActivity(store)) {
                console.log('[planbox-dyb] 用户继续对话，撤掉倒计时');
              }
              // 统一口径：这句真人消息就是新一轮。即使它刚好撤掉了倒计时，也释放本轮预算；
              // 该回合回复完成后，只要发现箱里还有发现，就会重新起倒计时（期间还能再点否）。
              if (
                releaseRestartBudgetForUser(
                  store,
                  Number(event.seq ?? 0) || 0,
                  Number(event.time ?? 0) || Date.now(),
                )
              ) {
                console.log('[planbox-dyb] 用户新发言，重置重启额度');
              }
            }
            return;
          }
          if (event?.type === 'assistant/message') {
            // 事件流比 events() 缓存更早拿到助手消息：先记下来，turn/end 扫描时优先使用。
            if (sessionId !== '' && realTurns.has(sessionId)) {
              const text = textOf(event.data?.message?.content ?? event.data?.content);
              if (text !== '' && !isAutoPrompt(text)) {
                store.scanHint = {
                  ...(store.scanHint ?? {}),
                  [sessionId]: { sessionId, text, at: Number(event.time) || Date.now() },
                };
                // 不在这里清缓存：清空会让下一次 /pending（事件触发的刷新）立刻触发一次扫描，
                // 正好落在回合结束、消息推送的时刻。下一次巡检扫描（≥1.2 秒后）会读到 hint。
              }
            }
            return;
          }
          if (event?.type === 'turn/start') {
            if (sessionId !== '') {
              noteAbnormalAttemptTurnStart(store, sessionId, Number(event?.data?.turn ?? 0) || 0);
            }
            return;
          }
          if (event?.type !== 'turn/end') return;
          // 先结算异常恢复 attempt（只认同一次尝试的目标回合），再结算 scan 挂起。
          if (sessionId !== '') {
            settleAbnormalAttempt(
              store,
              sessionId,
              Number(event?.data?.turn ?? 0) || 0,
              event?.data?.reason?.kind === 'completed',
              Number(event?.time ?? 0) || 0,
            );
          }
          // 结算挂起的 scan 记账：正常结束才算已消费，失败/中断则放回可扫描。
          if (sessionId !== '' && typeof store.settleScanPending === 'function') {
            store.settleScanPending(sessionId, event?.data?.reason?.kind === 'completed');
          }
          // 会话刚完成：稍等片刻再强制重读这个会话，不在推送时刻抢会话存储。
          turnEndScan.schedule(sessionId);
          // 只在本回合有真实用户发言时巡检一次；插件续跑回合不触发，避免自我循环。
          if (sessionId === '' || realTurns.delete(sessionId)) {
            quickTick.schedule();

          }
        }),
        'planbox: tick after turn end',
      );
      // 巡检只在回合结束时触发：turn/end 立即补一次；status running=false 再做 3 连扫。
      // 不再保留常驻定时器——状态信号全丢时宁可等下一次回合，也不空转轮询。
      console.log('[planbox-dyb] 已挂 session/event 事件总线（回合结束 3 连扫）');
    } catch (error) {
      console.warn(
        '[planbox-dyb] 当前宿主不支持 session/event，退化为每 60 秒兜底巡检：',
        error?.message ?? error,
      );
      // 旧宿主没有轮次事件：保留一个低频兜底，避免只剩启动/操作触发。
      try {
        ctx.effect(() => {
          const timer = setInterval(() => quickTick.schedule(true), 60_000);
          timer.unref?.();
          return () => clearInterval(timer);
        }, 'planbox: legacy tick fallback');
      } catch {
        /* 极端宿主连 effect 都没有：放弃兜底 */
      }
    }
  }
  // 市面上已有续跑类插件：检测到就停用自动继续，避免两边同时给同一会话发续跑提示。
  const profileContext = ctx.get?.('profileContext');
  store.conflictPlugins = detectResumePlugins(profileContext?.startedBundles);
  const connection = ctx.get?.('connection') ?? ctx.connection;

  if (connection?.fetch?.register) {
    ctx.effect(() => registerRoutes(ctx, store, connection), 'planbox: routes');
  } else {
    (ctx.logger?.warn ?? console.warn)('[planbox-dyb] connection.fetch 不可用，浏览器接口未注册');
  }

  if (ctx.tools?.register) {
    ctx.effect(() => {
      const disposers = createToolDefinitions(ctx, store).map((definition) =>
        ctx.tools.register(definition),
      );
      return () => {
        for (const dispose of disposers) {
          try {
            if (typeof dispose === 'function') dispose();
          } catch {
            /* 忽略 */
          }
        }
      };
    }, 'planbox: tools');
  } else {
    (ctx.logger?.warn ?? console.warn)('[planbox-dyb] tools 服务不可用，模型工具未注册');
  }

  const systemPrompt = ctx.get?.('systemPrompt') ?? ctx.systemPrompt;
  // 系统提示注入可关闭：关掉后不再改写所有会话的提示。
  if (store.config().injectPolicy !== false && systemPrompt && typeof systemPrompt.section === 'function') {
    ctx.effect(
      () =>
        systemPrompt.section({
          name: 'planbox-dyb:policy',
          order: 700,
          interpolate: false,
          text:
            '计划任务约定：如果一项改动、验证或收尾必须重启 DSH 才能生效或继续，' +
            '在结束本轮前的回复里给出明确触发句（例如「重启：需要验证」或「重启后继续」），' +
            '扫描会自动把它登记为待续任务并起倒计时；不要调用登记工具，也不要把触发句放在无关讨论里。',
        }),
      'planbox: policy',
    );
  }

  // 自动继续：启动就绪后自动续跑一次；此后每分钟巡检是否该空闲重启。
  const startAuto = () => {
    void autoResumeOnBoot(ctx, store).catch((error) => {
      console.warn('[planbox-dyb] 启动续跑失败：', error?.message ?? error);
    });
  };
  const ready = ctx.get?.('appReady');
  if (ready !== undefined && typeof ready.onReady === 'function') {
    ctx.effect(() => ready.onReady(startAuto), 'planbox: auto-resume');
  } else {
    ctx.effect(() => {
      const timer = setTimeout(startAuto, 3_000);
      return () => clearTimeout(timer);
    }, 'planbox: auto-resume');
  }
  // 手动 restart：kill -USR2 <pid> 先给待续会话发「重启中」，再退出让 relauncher 拉起新进程。
  // 只挂在 SIGUSR2 上，避免影响宿主正常的 SIGTERM 关闭流程。
  if (process.platform !== 'win32') {
    ctx.effect(() => {
      const onManualRestart = () => {
        void (async () => {
          const count = await announceManualRestart(ctx, store).catch(() => 0);
          console.log(`[planbox-dyb] manual restart notice sent to ${count} session(s)`);
          setTimeout(() => process.exit(0), 100).unref?.();
        })();
      };
      process.on('SIGUSR2', onManualRestart);
      return () => process.off('SIGUSR2', onManualRestart);
    }, 'planbox: manual restart signal');
  }

  // 不再周期轮询：轮次结束（session/event turn/end）、开关/任务变化、启动补检都会触发一次巡检；
  // 倒计时到点仍由下面的一次性定时器负责，不会被任何周期拖长。
  ctx.effect(() => {
    let bootTimer = null;
    let bootRetryTimer = null;
    let bootAttempts = 0;
    // 启动续跑在飞时的补巡检：2 秒一次，最多 30 次（约 1 分钟）就停，
    // 避免续跑卡住时这里退化成永久轮询。
    let bootRetryCount = 0;
    const BOOT_RETRY_MAX = 30;
    const run = async (quiet = false) => {
      try {
        const result = await autoRestartTick(ctx, store, quiet ? { quiet: true } : {});
        // 启动续跑在飞时巡检会被跳过；续跑结束后补一次，否则要等下一轮对话。
        if (
          result?.action === 'boot-in-flight' &&
          bootRetryTimer === null &&
          bootRetryCount < BOOT_RETRY_MAX
        ) {
          bootRetryCount += 1;
          bootRetryTimer = setTimeout(() => {
            bootRetryTimer = null;
            void run();
          }, 2_000);
        }
        return result;
      } catch (error) {
        console.warn('[planbox-dyb] 自动继续巡检失败：', error?.message ?? error);
      }
    };
    // 启动时补一次：大 profile 启动慢时可能还没等到会话，用退避重试几次后停。
    const bootTick = async () => {
      const result = await run();
      // boot-retry 表示启动续跑已经跑过，不能再循环触发；只对会话列表读取失败做退避重试。
      const retryable = result?.action === 'list-failed';
      if (retryable && bootAttempts < 5) {
        bootAttempts += 1;
        bootTimer = setTimeout(() => {
          void bootTick();
        }, 2_000 * bootAttempts);
      }
    };
    bootTimer = setTimeout(() => {
      void bootTick();
    }, 3_000);
    // 供「轮次结束立即补一次巡检」使用。
    runTickNow = run;
    return () => {
      runTickNow = null;
      quickTick.cancel();
      clearSilenceRetry();
      if (bootTimer !== null) clearTimeout(bootTimer);
      if (bootRetryTimer !== null) clearTimeout(bootRetryTimer);
      disposeAutoRestartState();
    };
  }, 'planbox: auto-restart');

  console.log(`[planbox-dyb] host=${desktopHostDetected() ? 'desktop' : 'cli'}`);
  plog(store, `ready (apply generation ${runtime.generation})`);
  if (runtime.generation > 1) {
    plog(store, '检测到热重载：session/event 可能整段失效，验收请用完整启动');
  }
}

// HMR: 本目录已加入 hmr.root，保存后自动热重载。
