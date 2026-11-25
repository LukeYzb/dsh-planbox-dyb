/**
 * dsh-planbox-dyb — 宿主侧。
 *
 * 做三件事：
 *   1. 登记：模型在用户说“等重启后继续”时调用 defer_resume，把任务写进持久队列；
 *   2. 检测：打开侧栏面板时冷扫描会话——找最后一条用户消息里写着“等重启后继续”的会话；
 *   3. 继续：一键把续跑提示投递给对应会话（冷会话会被重新唤醒并开始新一轮）。
 *
 * 不依赖任何 DSH 内部包：只用 Node 内置模块，插件可以在没有 DSH 运行时时被直接 import 做单测。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export const name = 'planbox-dyb';
export const inject = ['connection', 'tools', 'sessionController'];

/** 续跑提示的固定前缀；扫描时跳过带此前缀的用户消息，避免自己续跑后又被自己发现。 */
export const RESUME_PREFIX = '[自动继续] ';

const DEFAULT_DATA_DIR = path.join(os.homedir(), '.dsh', 'planbox');
/** 旧版本的数据目录，用于首次启动时迁移。 */
const LEGACY_DATA_DIR = path.join(os.homedir(), '.dsh', 'auto-resume');
const SCAN_TTL_MS = 30_000;
/** 单次扫描最多冷读多少个最近会话（按更新时间倒序）。 */
const SCAN_MAX_SESSIONS = 80;
/** 扫描时并发读取会话尾部的路数。 */
const SCAN_CONCURRENCY = 6;
// 助手消息里「重启…需要」自动收为发现任务：间隔上限与时间窗。
function restartGapChars() {
  const value = Number(process.env.DSH_PLANBOX_RESTART_GAP ?? 10);
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : 5;
}

function restartWindowMs() {
  const hours = Number(process.env.DSH_PLANBOX_RESTART_HOURS ?? 24);
  return (Number.isFinite(hours) && hours > 0 ? hours : 24) * 60 * 60 * 1000;
}

/**
 * 助手消息里是否出现「重启…需要」（间隔不超过 gap 个字符，且不是「不需要」）。
 * @param {unknown} text - 助手消息文本。
 * @param {number} [gap] - 允许的最大间隔字符数。
 * @returns {boolean} 是否命中。
 */
export function restartHintIn(text, gap = restartGapChars()) {
  const value = String(text ?? '').replace(/\s+/g, ' ');
  if (value === '') return false;
  let index = value.indexOf('重启');
  while (index >= 0) {
    const after = value.slice(index + 2, index + 2 + gap + 2);
    const needAfter = after.indexOf('需要');
    if (needAfter >= 0 && value[index + 2 + needAfter - 1] !== '不') {
      const between = after.slice(0, needAfter);
      if (!RESTART_SKIP_PATTERN.test(between)) return true;
    }
    const before = value.slice(Math.max(0, index - gap - 2), index);
    const needBefore = before.lastIndexOf('需要');
    if (needBefore >= 0 && before[needBefore - 1] !== '不') {
      const between = before.slice(needBefore + 2);
      if (!RESTART_SKIP_PATTERN.test(between)) return true;
    }
    index = value.indexOf('重启', index + 2);
  }
  return false;
}

/** 任务类别：手动登记 / 发现 / 中断。 */
export function kindOf(item) {
  if (!item) return 'discovered';
  if (item.source === 'abnormal') return 'interrupted';
  if (item.source === 'queue') return item.origin === 'model' ? 'discovered' : 'manual';
  return 'discovered';
}

/** 任务所属回合（锚点里的 turn）。 */
export function turnOf(item) {
  const turn = Number(item?.anchor?.turn ?? 0);
  return Number.isFinite(turn) && turn > 0 ? turn : 0;
}

/** 异常中断默认只回溯 7 天，避免历史 error/interrupted 会话永远堆在面板里。 */
const DEFAULT_ABNORMAL_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const MARKER_PATTERNS = [
  // 重启 / 重启完 / 重启好 / 重启之后 / 重启以后再继续……
  /等?重启(?:完成|完|好)?(?:之后|以后|后|再)?\s*(?:继续|接着)/,
  // 重启 DSH 后继续……
  /重启\s*(?:DSH|dsh)\s*(?:之后|以后|后)\s*(?:再)?\s*(?:继续|接着)/i,
  /resume after (?:a )?restart/i,
  /continue after (?:a )?restart/i,
];

/** 「重启…需要」里不该被当成待续的反向说法。 */
const RESTART_SKIP_PATTERN = /(?:之前|以前|可能|不用|无需)/;

/**
 * 这条文本是否表达了“等重启后继续”。
 * @param {unknown} text - 用户消息文本。
 * @returns {boolean} 是否命中。
 */
export function markerIn(text) {
  const value = typeof text === 'string' ? text : '';
  if (value === '') return false;
  return MARKER_PATTERNS.some((pattern) => pattern.test(value));
}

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
 * 首次在新数据目录启动时，把旧目录（~/.dsh/auto-resume）的队列与忽略记录复制过来。
 * 只复制不删除，失败时静默退回空队列。
 * @param {string} dataDir - 当前数据目录。
 */
function migrateLegacyData(dataDir) {
  try {
    if (path.resolve(dataDir) !== path.resolve(DEFAULT_DATA_DIR)) return;
    if (fs.existsSync(dataDir)) return;
    if (!fs.existsSync(LEGACY_DATA_DIR)) return;
    fs.mkdirSync(dataDir, { recursive: true });
    for (const name of ['pending.json', 'dismissed.json']) {
      const from = path.join(LEGACY_DATA_DIR, name);
      if (fs.existsSync(from)) fs.copyFileSync(from, path.join(dataDir, name));
    }
  } catch (error) {
    /* 迁移失败不影响启动 */
  }
}

/** 是否是本插件自己投递的续跑提示。 */
export function isAutoPrompt(text) {
  return typeof text === 'string' && text.trimStart().startsWith(RESUME_PREFIX.trim());
}

function textOf(content) {
  if (!Array.isArray(content)) return '';
  return content
    .filter((part) => part && part.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text)
    .join('\n')
    .trim();
}

/** DSH 在回合开始时会注入 runtime-context / time-context 等“假用户消息”。 */
function isInjectedSource(source) {
  const kind = source?.kind;
  return typeof kind === 'string' && kind !== 'user';
}

/**
 * 读事件页的最后一条用户消息和最后一条助手消息。
 * `lastRealUserText` 只认真正的用户输入，跳过 DSH 注入的上下文。
 * @param {readonly unknown[]} records - sessionController.events() 返回的记录。
 * @returns {{ lastUserText: string, lastRealUserText: string, lastAssistantText: string, lastType: string }} 尾部消息。
 */
export function tailMessages(records) {
  const result = {
    lastUserText: '',
    lastRealUserText: '',
    lastAssistantText: '',
    lastType: '',
  };
  if (!Array.isArray(records)) return result;
  for (let index = records.length - 1; index >= 0; index -= 1) {
    const record = records[index];
    const event = record && typeof record === 'object' && record.type === 'event' ? record.event : null;
    if (!event) continue;
    if (event.type !== 'user/message' && event.type !== 'assistant/message') continue;
    if (result.lastType === '') result.lastType = event.type;
    if (event.type === 'user/message') {
      const text = textOf(event.data?.content);
      if (result.lastUserText === '') result.lastUserText = text;
      if (result.lastRealUserText === '' && !isInjectedSource(event.data?.source)) {
        result.lastRealUserText = text;
      }
    }
    if (event.type === 'assistant/message' && result.lastAssistantText === '') {
      result.lastAssistantText = textOf(event.data?.message?.content ?? event.data?.content);
    }
    if (
      result.lastUserText !== '' &&
      result.lastRealUserText !== '' &&
      result.lastAssistantText !== ''
    ) {
      break;
    }
  }
  return result;
}

/**
 * 读最后一个回合的结束状态。
 * `kind` 为 DSH 的 turn/end 原因（completed/aborted/error/interrupted/...）；
 * 最后一个回合只有 turn/start、没有 turn/end 时 `open` 为 true（崩溃或是仍在中途）。
 * @param {readonly unknown[]} records - sessionController.events() 返回的记录。
 * @returns {{ kind: string, open: boolean, message: string }} 回合状态。
 */
export function tailTurnState(records) {
  const result = { kind: 'none', open: false, message: '', at: 0 };
  if (!Array.isArray(records)) return result;
  for (let index = records.length - 1; index >= 0; index -= 1) {
    const record = records[index];
    const event = record && typeof record === 'object' && record.type === 'event' ? record.event : null;
    if (!event) continue;
    if (event.type === 'turn/end') {
      const reason = event.data?.reason ?? {};
      result.kind = typeof reason.kind === 'string' ? reason.kind : 'unknown';
      result.open = false;
      result.message = String(reason.error?.message ?? reason.message ?? '');
      result.at = Number(event.time ?? record.time ?? 0) || 0;
      return result;
    }
    if (event.type === 'turn/start') {
      result.kind = 'open';
      result.open = true;
      return result;
    }
  }
  return result;
}

/**
 * 回合结束之后是否又出现了真实用户消息（说明会话已被继续，例如被自动续跑插件接管）。
 * @param {readonly unknown[]} records - 事件页。
 * @returns {boolean} 是否已继续。
 */
export function continuedAfterTurnEnd(records) {
  if (!Array.isArray(records)) return false;
  const eventOf = (record) =>
    record && typeof record === 'object' && record.type === 'event' ? record.event : null;

  // 先找最后一个回合结束；没有结束就谈不上“中断后又被继续”。
  let endIndex = -1;
  for (let index = 0; index < records.length; index += 1) {
    const event = eventOf(records[index]);
    if (event && event.type === 'turn/end') endIndex = index;
  }
  if (endIndex === -1) return false;

  // 再看这个结束之后有没有真实用户消息（遇到新回合开始就不算）。
  for (let index = endIndex + 1; index < records.length; index += 1) {
    const event = eventOf(records[index]);
    if (!event) continue;
    if (event.type === 'turn/start') return false;
    if (event.type === 'user/message' && !isInjectedSource(event.data?.source)) return true;
  }
  return false;
}

/**
 * 取会话尾部最近一次对话的锚点，用于面板显示「第 N 轮 · #消息号」。
 * @param {readonly unknown[]} records - 事件页。
 * @returns {{ turn: number, seq: number, at: number, messageId: string } | null} 锚点。
 */
export function anchorOf(records) {
  if (!Array.isArray(records)) return null;
  let turn = 0;
  let seq = 0;
  let at = 0;
  let messageId = '';
  for (const record of records) {
    const event = record && typeof record === 'object' && record.type === 'event' ? record.event : null;
    if (!event) continue;
    // 回合号出现在 turn/start、turn/end、step/start/end、developer/message 等事件上；
    // 长回合的 turn/start 可能不在窗口内，所以取窗口里最后一个带 turn 的事件。
    const eventTurn = Number(event.data?.turn);
    if (Number.isFinite(eventTurn) && eventTurn > 0) turn = eventTurn;
    if (event.type === 'assistant/message') {
      seq = Number(event.seq ?? 0) || seq;
      at = Number(event.time ?? 0) || at;
      const id = event.data?.message?.id ?? event.data?.messageId ?? '';
      messageId = typeof id === 'string' ? id : messageId;
    }
  }
  if (seq === 0) return null;
  return { turn, seq, at, messageId };
}

/**
 * 读一个会话尾部并算锚点；读不到返回 null。
 * @param {object} ctx - 宿主上下文。
 * @param {string} sessionId - 目标会话。
 * @param {AbortSignal} [signal] - 取消信号。
 * @returns {Promise<object | null>} 锚点。
 */
async function anchorForSession(ctx, sessionId, signal) {
  if (typeof sessionId !== 'string' || sessionId === '') return null;
  try {
    const page = await ctx.sessionController.events(
      { address: { kind: 'session', sessionId }, maxMessages: 80 },
      withTimeout(signal, 8_000),
    );
    return anchorOf(page?.records);
  } catch (error) {
    return null;
  }
}

/**
 * 恢复前复核：会话是否已经在运行，或中断之后又出现了新的用户消息。
 * @param {object} ctx - 宿主上下文。
 * @param {string} sessionId - 目标会话。
 * @param {AbortSignal} [signal] - 取消信号。
 * @returns {Promise<{ running: boolean, continued: boolean }>} 复核结果。
 */
async function recheckInterrupted(ctx, sessionId, signal) {
  const controller = withTimeout(signal, 10_000);
  let running = false;
  try {
    const listed = await ctx.sessionController.list({}, controller);
    const summary = (listed?.items ?? []).find((item) => item?.sessionId === sessionId);
    running = summary?.running === true;
  } catch (error) {
    /* 取不到摘要时按未运行处理 */
  }
  let continued = false;
  try {
    const page = await ctx.sessionController.events(
      { address: { kind: 'session', sessionId }, maxMessages: 80 },
      controller,
    );
    continued = continuedAfterTurnEnd(page?.records);
  } catch (error) {
    /* 读不到尾部时不阻断恢复 */
  }
  return { running, continued };
}

/** 是否是异常中断（错误、崩溃补记，或未正常收尾的回合）。 */
function isAbnormalTurn(turn) {
  return turn.open || turn.kind === 'error' || turn.kind === 'interrupted';
}

/**
 * 异常中断的回溯窗口。
 * `DSH_PLANBOX_ABNORMAL_DAYS` 可覆盖（兼容旧名 `DSH_AUTO_RESUME_ABNORMAL_DAYS`）：正数为天数，`0` 表示不限制；非法值退回默认 7 天。
 * @returns {number} 毫秒；`Infinity` 表示不限制。
 */
export function abnormalWindowMs() {
  const raw = process.env.DSH_PLANBOX_ABNORMAL_DAYS ?? process.env.DSH_AUTO_RESUME_ABNORMAL_DAYS;
  if (raw === undefined || raw.trim() === '') return DEFAULT_ABNORMAL_WINDOW_MS;
  const days = Number(raw);
  if (!Number.isFinite(days) || days < 0) return DEFAULT_ABNORMAL_WINDOW_MS;
  return days === 0 ? Number.POSITIVE_INFINITY : days * 24 * 60 * 60 * 1000;
}

/**
 * 从事件页里取最后一条用户消息的文本。
 * @param {readonly unknown[]} records - sessionController.events() 返回的记录。
 * @returns {string} 最后一条用户消息文本；没有时为空串。
 */
export function lastUserText(records) {
  return tailMessages(records).lastUserText;
}

function withTimeout(signal, milliseconds) {
  const timeout = AbortSignal.timeout(milliseconds);
  if (!signal) return timeout;
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([signal, timeout]);
  return signal;
}

function readJson(file, fallback) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (error) {
    return fallback;
  }
  try {
    return JSON.parse(raw);
  } catch (error) {
    // 文件存在但解析失败：备份成 .corrupt-<时间戳> 再按空数据继续，避免被后续写入静默覆盖。
    try {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      fs.renameSync(file, `${file}.corrupt-${stamp}`);
      console.warn(`[planbox-dyb] ${path.basename(file)} 解析失败，已备份为 .corrupt-* 并按空数据处理`);
    } catch (renameError) {
      /* 备份失败也不阻断 */
    }
    return fallback;
  }
}

function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  fs.renameSync(temporary, file);
}

function asQueue(value) {
  if (Array.isArray(value)) return value;
  if (value && Array.isArray(value.items)) return value.items;
  return [];
}

/**
 * 待续任务的持久存储：一个登记队列 + 一份“已忽略的扫描结果”。
 * @param {{ dataDir?: string }} [options] - 数据目录，测试可覆盖。
 */
export function createStore(options = {}) {
  const dataDir = options.dataDir ?? DEFAULT_DATA_DIR;
  if (options.migrate !== false) migrateLegacyData(dataDir);
  const queueFile = path.join(dataDir, 'pending.json');
  const dismissedFile = path.join(dataDir, 'dismissed.json');

  const store = {
    dataDir,
    queueFile,
    dismissedFile,
    scanCache: null,
    /** 扫描代际：每次扫描自增，旧扫描不会覆盖新缓存。 */
    scanGen: 0,

    /** 当前登记队列。 */
    queue() {
      return asQueue(readJson(queueFile, { version: 1, items: [] })).filter(
        (item) => item && typeof item.sessionId === 'string',
      );
    },

    /** 新增（同一会话、同一来源类别只保留最新一条；手动与自动分开）。 */
    add(entry) {
      const kindOfEntry = (item) => (item.origin === 'model' ? 'discovered' : 'manual');
      const turnOfEntry = (item) => Number(item.anchor?.turn ?? 0);
      const entryKind = kindOfEntry(entry);
      const entryTurn = turnOfEntry(entry);
      const items = store.queue().filter((item) => {
        if (kindOfEntry(item) !== entryKind) return true;
        if (entryKind === 'manual') {
          // 手动：同一会话同一回合只留最新，不同回合各保留一条
          return !(item.sessionId === entry.sessionId && turnOfEntry(item) === entryTurn);
        }
        // 发现：同一会话只留最新
        return item.sessionId !== entry.sessionId;
      });
      items.unshift(entry);
      writeJsonAtomic(queueFile, { version: 1, items });
      return entry;
    },

    /** 按 id 删除登记。 */
    remove(ids) {
      const wanted = new Set(ids);
      const before = store.queue();
      const after = before.filter((item) => !wanted.has(item.id));
      if (after.length !== before.length) writeJsonAtomic(queueFile, { version: 1, items: after });
      return before.length - after.length;
    },

    /** 会话 id -> 忽略时间。 */
    dismissed() {
      const value = readJson(dismissedFile, {});
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    },

    /** 忽略某个扫描结果，直到该会话再次更新。 */
    dismiss(sessionId, at) {
      store.dismissMany([{ sessionId, at }]);
    },

    /**
     * 批量写忽略记录：一次读、一次写，避免逐条落盘。
     * @param {{ sessionId: string, at?: number }[]} entries - 要忽略的会话及忽略时间。
     */
    dismissMany(entries) {
      if (!Array.isArray(entries) || entries.length === 0) return;
      store.scanGen = (store.scanGen ?? 0) + 1;
      const dismissed = store.dismissed();
      for (const entry of entries) {
        if (!entry || typeof entry.sessionId !== 'string') continue;
        dismissed[entry.sessionId] = Number(entry.at) || Date.now();
      }
      writeJsonAtomic(dismissedFile, dismissed);
    },

    /** 清掉某个会话的忽略记录（会话更新后自动失效，无需手动清理）。 */
    undismiss(sessionId) {
      const dismissed = store.dismissed();
      if (!(sessionId in dismissed)) return;
      delete dismissed[sessionId];
      writeJsonAtomic(dismissedFile, dismissed);
    },

  };

  return store;
}

function summaryTitle(summary) {
  const title = summary?.projections?.values?.title;
  if (typeof title === 'string' && title.trim() !== '') return title.trim();
  const id = typeof summary?.sessionId === 'string' ? summary.sessionId : '';
  return id === '' ? '未命名会话' : `会话 ${id.slice(0, 8)}`;
}

/**
 * 截取“含关键词的那一段”作为详情，而不是永远取开头。
 * @param {unknown} text - 消息全文。
 * @param {readonly RegExp[]} patterns - 关键词模式。
 * @param {number} [limit] - 片段长度上限。
 * @returns {string} 居中的片段；没有命中时退回开头。
 */
export function snippetAround(text, patterns, limit = 180) {
  const flat = String(text ?? '')
    .replace(/\s+/g, ' ')
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .trim();
  if (flat === '') return '';

  let index = -1;
  let length = 0;
  for (const pattern of patterns) {
    const match = pattern.exec(flat);
    if (!match || match.index < 0) continue;
    if (index < 0 || match.index < index) {
      index = match.index;
      length = match[0].length;
    }
  }
  if (index < 0) {
    return flat.length > limit ? `${flat.slice(0, limit)}…` : flat;
  }

  const before = Math.min(60, Math.max(0, limit - length - 20));
  const after = Math.max(40, limit - before - length);
  const start = Math.max(0, index - before);
  const end = Math.min(flat.length, index + length + after);
  return `${start > 0 ? '…' : ''}${flat.slice(start, end)}${end < flat.length ? '…' : ''}`;
}

/**
 * 取文本结尾的一段，用于手动登记任务的详情：重要内容通常在最后（下一步/重启后要做什么）。
 * @param {unknown} text - 原文。
 * @param {number} [limit] - 保留的字数上限。
 * @returns {string} 结尾片段；超长时以省略号开头。
 */
export function tailOf(text, limit = 180) {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (flat.length <= limit) return flat;
  return `…${flat.slice(-limit)}`;
}

function queueItems(store) {
  return store
    .queue()
    .map((entry) => {
      const prompt = typeof entry.prompt === 'string' ? entry.prompt : '';
      return {
        id: entry.id,
        source: 'queue',
        sessionId: entry.sessionId,
        title: typeof entry.title === 'string' && entry.title !== '' ? entry.title : '未命名任务',
        prompt,
        snippet: tailOf(prompt),
        detailSource: 'prompt',
        origin: entry.origin === 'model' ? 'model' : 'manual',
        note: typeof entry.note === 'string' ? entry.note : '',
        snapshot: entry.snapshot && typeof entry.snapshot === 'object' ? entry.snapshot : null,
        anchor: entry.anchor && typeof entry.anchor === 'object' ? entry.anchor : null,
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
  try {
    const listed = await ctx.sessionController.list({}, controller);
    for (const summary of listed?.items ?? []) {
      if (summary && typeof summary.sessionId === 'string') summaries.set(summary.sessionId, summary);
    }
  } catch {
    /* 取不到摘要时退回登记时的标题 */
  }

  const detailed = [];
  for (const item of base) {
    let assistantText = '';
    try {
      const page = await ctx.sessionController.events(
        { address: { kind: 'session', sessionId: item.sessionId }, maxMessages: 30 },
        controller,
      );
      assistantText = tailMessages(page?.records).lastAssistantText;
    } catch {
      /* 读不到就用续跑说明兜底 */
    }
    const summary = summaries.get(item.sessionId);
    detailed.push({
      ...item,
      title: summary ? summaryTitle(summary) : item.title,
      snippet: tailOf(assistantText !== '' ? assistantText : item.prompt),
      detailSource: assistantText !== '' ? 'assistant' : 'prompt',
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
function detectCandidate(summary, tail, turn, options) {
  const sessionId = summary?.sessionId;
  if (typeof sessionId !== 'string') return null;
  const ignoredAt = Number(options.dismissed?.[sessionId] ?? 0);
  if (ignoredAt > 0 && Number(summary.updatedAt ?? 0) <= ignoredAt) return null;

  const now = Number(options.now ?? Date.now());
  const window = Number(options.abnormalWindowMs);
  // 只有显式给出有限窗口时才按时间过滤；显式续跑单条（itemsForIds）不看窗口。
  const withinWindow = !Number.isFinite(window) || now - Number(summary.updatedAt ?? now) <= window;

  if (summary.running !== true && withinWindow && !options.continued && isAbnormalTurn(turn)) {
    const detail =
      turn.message !== ''
        ? `异常中断：${turn.message}`
        : tail.lastAssistantText !== ''
          ? tail.lastAssistantText
          : '回合异常中断，未正常结束。';
    return {
      id: `abnormal:${sessionId}`,
      source: 'abnormal',
      sessionId,
      title: summaryTitle(summary),
      snippet: tailOf(detail),
      prompt: '',
      updatedAt: Number(summary.updatedAt ?? options.now),
      running: false,
      anchor: options.anchor ?? null,
      cwd: typeof summary.cwd === 'string' ? summary.cwd : undefined,
    };
  }

  const realUserText = tail.lastRealUserText ?? '';
  const userMarked = realUserText !== '' && !isAutoPrompt(realUserText) && markerIn(realUserText);
  const restartHint =
    !userMarked &&
    restartHintIn(tail.lastAssistantText) &&
    now - Number(options.anchor?.at ?? 0) <= restartWindowMs();

  if (!userMarked && !restartHint) return null;

  return {
    id: `scan:${sessionId}`,
    source: 'scan',
    sessionId,
    title: summaryTitle(summary),
    snippet: userMarked
      ? snippetAround(realUserText, MARKER_PATTERNS)
      : snippetAround(tail.lastAssistantText, [/重启[^。]{0,8}需要/]),
    prompt: '',
    discovery: userMarked ? 'user' : 'restart',
    updatedAt: Number(summary.updatedAt ?? options.now),
    running: summary.running === true,
    anchor: options.anchor ?? null,
    cwd: typeof summary.cwd === 'string' ? summary.cwd : undefined,
  };
}

/**
 * 兜底扫描：找“最后一条真实用户消息在说等重启后继续”的会话。
 * 主路径是模型调用 defer_resume 主动登记，扫描只负责兜底。
 * @param {object} ctx - 宿主上下文（需要 sessionController）。
 * @param {ReturnType<typeof createStore>} store - 持久存储。
 * @param {{ refresh?: boolean, signal?: AbortSignal, now?: number }} [options] - 扫描选项。
 * @returns {Promise<{ items: object[], scannedAt: number, scanError?: string }>} 扫描结果。
 */
export async function scanCandidates(ctx, store, options = {}) {
  const now = typeof options.now === 'number' ? options.now : Date.now();
  if (!options.refresh && store.scanCache && now - store.scanCache.at < SCAN_TTL_MS) {
    return store.scanCache.value;
  }

  const controller = withTimeout(options.signal, 20_000);
  const gen = (store.scanGen = (store.scanGen ?? 0) + 1);
  const items = [];
  let scanError;

  try {
    const listed = await ctx.sessionController.list({}, controller);
    const summaries = new Map();
    for (const summary of listed?.items ?? []) {
      if (summary && typeof summary.sessionId === 'string') summaries.set(summary.sessionId, summary);
    }

    const dismissed = store.dismissed();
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
        try {
          const page = await ctx.sessionController.events(
            { address: { kind: 'session', sessionId: summary.sessionId }, maxMessages: 80 },
            controller,
          );
          const records = page?.records;
          settled[index] = detectCandidate(summary, tailMessages(records), tailTurnState(records), {
            dismissed,
            now,
            abnormalWindowMs: options.abnormalWindowMs ?? abnormalWindowMs(),
            continued: continuedAfterTurnEnd(records),
            anchor: anchorOf(records),
          });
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

  // 在途扫描期间被忽略的项不要写回缓存。
  const dismissedNow = store.dismissed();
  const kept = items.filter((item) => {
    const at = Number(dismissedNow[item.sessionId] ?? 0);
    return !(at > 0 && Number(item.updatedAt ?? 0) <= at);
  });
  const value = { items: kept, scannedAt: now, ...(scanError === undefined ? {} : { scanError }) };
  if ((store.scanGen ?? 0) === gen) store.scanCache = { at: now, value };
  return value;
}

/**
 * 汇总待续任务：登记队列优先，扫描结果补充（同一会话不重复）。
 * @param {object} ctx - 宿主上下文。
 * @param {ReturnType<typeof createStore>} store - 持久存储。
 * @param {{ refresh?: boolean, signal?: AbortSignal, now?: number }} [options] - 选项。
 * @returns {Promise<{ items: object[], queueCount: number, scanCount: number, scannedAt: number, scanError?: string }>} 汇总。
 */
export async function collectPending(ctx, store, options = {}) {
  const [queue, scanned] = await Promise.all([
    queueItemsWithDetails(ctx, store, options),
    scanCandidates(ctx, store, options),
  ]);
  const rank = { manual: 3, interrupted: 2, discovered: 1 };
  const merged = new Map();
  const offer = (item) => {
    const key = `${item.sessionId}:${turnOf(item)}`;
    const previous = merged.get(key);
    const better =
      previous === undefined ||
      rank[kindOf(item)] > rank[kindOf(previous)] ||
      (kindOf(item) === kindOf(previous) && Number(item.updatedAt ?? 0) > Number(previous.updatedAt ?? 0));
    if (better) merged.set(key, item);
  };
  for (const item of queue) offer(item);
  for (const item of scanned.items) offer(item);

  // 发现类按会话只留最新一条（不同回合也不重复展示）。
  const latestDiscovered = new Map();
  for (const item of merged.values()) {
    if (kindOf(item) !== 'discovered') continue;
    const previous = latestDiscovered.get(item.sessionId);
    if (previous === undefined || Number(item.updatedAt ?? 0) > Number(previous.updatedAt ?? 0)) {
      latestDiscovered.set(item.sessionId, item);
    }
  }

  const items = [...merged.values()]
    .filter((item) => kindOf(item) !== 'discovered' || latestDiscovered.get(item.sessionId) === item)
    .sort((left, right) => Number(right.updatedAt ?? 0) - Number(left.updatedAt ?? 0))
    .map((item) => ({
      ...item,
      kind: kindOf(item),
      turn: turnOf(item),
      suggestion: suggestionFor(item),
    }));
  return {
    items,
    queueCount: queue.length,
    scanCount: scanned.items.length,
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
  for (const id of missing) {
    const summary = summaries.get(id.slice(id.indexOf(':') + 1));
    if (!summary || summary.origin === 'subagent') continue;
    try {
      const page = await ctx.sessionController.events(
        { address: { kind: 'session', sessionId: summary.sessionId }, maxMessages: 80 },
        controller,
      );
      const records = page?.records;
      // 这里不按 continued 过滤：面板里的旧 id 可能已过时，交给 resumeSelected 复核后跳过并消费。
      const item = detectCandidate(summary, tailMessages(records), tailTurnState(records), {
        dismissed,
        now: Date.now(),
        anchor: anchorOf(records),
      });
      if (item !== null) selected.push(item);
    } catch {
      /* 单个会话读失败就跳过 */
    }
  }
  return selected;
}

/** 已处理的项从扫描缓存里移除，避免下一次 GET 又看到它。 */
function forgetFromCache(store, doneIds, doneSessions) {
  const cache = store.scanCache;
  if (!cache) return;
  cache.value = {
    ...cache.value,
    items: cache.value.items.filter(
      (item) => !doneIds.has(item.id) && !doneSessions.has(item.sessionId),
    ),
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

function resumeText(item) {
  if (item.source === 'queue' && item.prompt) {
    const detail = snapshotText(item.snapshot);
    return (
      `${RESUME_PREFIX}DSH 已重启，请继续这个任务：${item.prompt}` +
      (detail === '' ? '' : `\n上次进度快照：\n${detail}`) +
      '\n（若任务已完成，请简短说明；不要重复已完成的部分。）'
    );
  }
  if (item.source === 'abnormal') {
    // 异常中断的会话，直接发一句“继续”最自然；完整上下文本来就在会话里。
    return '继续';
  }
  return (
    `${RESUME_PREFIX}DSH 已重启。请接着处理本会话里此前标注“等重启后继续”的任务：` +
    '先确认上次做到哪里，再从未完成处继续，不要重做已完成的部分；如果任务已经完成，请简短说明。'
  );
}

/**
 * 面板「建议」按钮要填进输入框的文本：就是即将投递的续跑提示，
 * 但去掉 `[自动继续] ` 前缀（手动发送时不该带这个标记）。
 * @param {object} item - 待续项。
 * @returns {string} 建议文本。
 */
export function suggestionFor(item) {
  const text = resumeText(item);
  return text.startsWith(RESUME_PREFIX) ? text.slice(RESUME_PREFIX.length) : text;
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

  const doneIds = new Set();
  const doneSessions = new Set();
  const queueIds = [];
  const dismissedSessions = [];
  const results = [];

  for (const item of selected) {
    if (resumingSessions.has(item.sessionId)) {
      results.push({
        id: item.id,
        source: item.source,
        ok: false,
        error: '该会话正在继续中，请稍后刷新再试。',
      });
      continue;
    }

    // 0.8.1：异常项投递前复核，已继续/运行中的直接跳过并消费记录。
    if (item.source === 'abnormal') {
      const check = await recheckInterrupted(ctx, item.sessionId, options.signal);
      if (check.running || check.continued) {
        dismissedSessions.push({ sessionId: item.sessionId, at: item.updatedAt });
        doneIds.add(item.id);
        doneSessions.add(item.sessionId);
        results.push({ id: item.id, source: item.source, ok: true, skipped: true });
        continue;
      }
    }

    const controller = withTimeout(options.signal, 45_000);
    resumingSessions.add(item.sessionId);
    try {
      await ctx.sessionController.prompt(
        {
          requestId: `planbox-${randomUUID()}`,
          sessionId: item.sessionId,
          mode: 'queue',
          content: [{ type: 'text', text: resumeText(item) }],
        },
        controller,
      );
      // 投递成功即消费记录：登记项删掉，扫描/异常项写忽略记录。不跟踪后续状态。
      if (item.source === 'queue') queueIds.push(item.id);
      else dismissedSessions.push({ sessionId: item.sessionId, at: item.updatedAt });
      doneIds.add(item.id);
      doneSessions.add(item.sessionId);
      results.push({ id: item.id, source: item.source, ok: true });
    } catch (error) {
      results.push({
        id: item.id,
        source: item.source,
        ok: false,
        error: String(error?.message ?? error),
      });
    } finally {
      resumingSessions.delete(item.sessionId);
    }
  }

  if (queueIds.length > 0) store.remove(queueIds);
  if (dismissedSessions.length > 0) store.dismissMany(dismissedSessions);
  forgetFromCache(store, doneIds, doneSessions);
  const resumed = results.filter((result) => result.ok).length;
  return { resumed, failed: results.length - resumed, results };
}

/**
 * 登记一条待续任务。
 * @param {object} ctx - 宿主上下文。
 * @param {ReturnType<typeof createStore>} store - 持久存储。
 * @param {{ sessionId: string, title: string, prompt?: string, note?: string }} input - 登记内容。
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
    prompt: String(input.prompt ?? '').trim() || '继续完成此前未完成的任务。',
    note: String(input.note ?? '').trim(),
    origin: input.origin === 'model' ? 'model' : 'manual',
    snapshot: normalizeSnapshot(input),
    anchor: input.anchor && typeof input.anchor === 'object' ? input.anchor : null,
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

  if (title === '' || prompt === '') {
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
    if (prompt === '') {
      try {
        const page = await ctx.sessionController.events(
          { address: { kind: 'session', sessionId: target }, maxMessages: 20 },
          controller,
        );
        const lastUser = tailMessages(page?.records).lastRealUserText;
        if (lastUser !== '') prompt = lastUser.slice(0, 200);
      } catch {
        /* 拿不到就用兜底 */
      }
    }
  }

  const measured = await anchorForSession(ctx, target, options.signal);
  const anchor = overrides.turn
    ? {
        ...(measured ?? {}),
        turn: Number(overrides.turn) || 0,
        seq: Number(overrides.seq ?? measured?.seq ?? 0) || 0,
      }
    : measured;
  return deferTask(store, {
    sessionId: target,
    anchor,
    title: title === '' ? '计划任务' : title,
    prompt: prompt === '' ? '继续完成此前未完成的任务。' : prompt,
    note: overrides.note,
    origin: overrides.origin,
  });
}

function json(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

/**
 * 注册浏览器接口。
 * @param {object} ctx - 宿主上下文。
 * @param {ReturnType<typeof createStore>} store - 持久存储。
 * @param {object} connection - connection 服务。
 * @returns {() => void} 释放函数。
 */
export function registerRoutes(ctx, store, connection) {
  const disposers = [];

  disposers.push(
    connection.fetch.register({
      path: '/api/planbox/pending',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: async (request) => {
        try {
          const refresh = new URL(request.url).searchParams.get('refresh') === '1';
          const cached = store.scanCache;
          if (!refresh && cached) {
            // 缓存优先：先把手头的给出去，过期就在后台刷新。
            if (Date.now() - cached.at >= SCAN_TTL_MS) {
              void scanCandidates(ctx, store, { refresh: true }).catch(() => {});
            }
            const queue = await queueItemsWithDetails(ctx, store, {});
            const known = new Set(queue.map((item) => item.sessionId));
            const extra = cached.value.items
              .filter((item) => !known.has(item.sessionId))
              .sort((left, right) => right.updatedAt - left.updatedAt);
            return json(200, {
              ok: true,
              items: [...queue, ...extra].map((item) => ({ ...item, suggestion: suggestionFor(item) })),
              queueCount: queue.length,
              scanCount: extra.length,
              scannedAt: cached.at,
              cached: true,
            });
          }
          const pending = await collectPending(ctx, store, { refresh });
          return json(200, { ok: true, ...pending });
        } catch (error) {
          return json(500, { ok: false, message: String(error?.message ?? error) });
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
              turn: Number(body?.turn) || undefined,
              seq: Number(body?.seq) || undefined,
              origin: 'manual',
            },
          );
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
      path: '/api/planbox/dismiss',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        try {
          const body = await request.json().catch(() => ({}));
          const ids = Array.isArray(body?.ids) ? body.ids.filter((id) => typeof id === 'string') : [];
          const cacheItems = store.scanCache?.value?.items ?? [];
          const byId = new Map(cacheItems.map((item) => [item.id, item]));
          const sessionByQueueId = new Map(store.queue().map((entry) => [entry.id, entry.sessionId]));
          const queueIds = [];
          const dismissals = [];
          const doneIds = new Set();
          const doneSessions = new Set();

          for (const id of ids) {
            if (id.startsWith('queue:')) {
              queueIds.push(id);
              doneIds.add(id);
              const sessionId = sessionByQueueId.get(id);
              if (sessionId !== undefined) doneSessions.add(sessionId);
            } else if (id.startsWith('scan:') || id.startsWith('abnormal:')) {
              const item = byId.get(id);
              const sessionId = item?.sessionId ?? id.slice(id.indexOf(':') + 1);
              dismissals.push({ sessionId, at: item?.updatedAt });
              doneIds.add(id);
              doneSessions.add(sessionId);
            }
          }
          // 批量一次落盘：删除登记 + 写忽略记录。
          if (queueIds.length > 0) store.remove(queueIds);
          if (dismissals.length > 0) store.dismissMany(dismissals);
          forgetFromCache(store, doneIds, doneSessions);
          return json(200, { ok: true });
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
  };
}

function sessionIdOf(exec) {
  return exec?.agent?.session?.id ?? exec?.agent?.id ?? exec?.agent?.sessionId ?? '';
}

const OUTPUT_BASE = { type: 'object', additionalProperties: false };

/**
 * 模型可调用的三个工具。
 * @param {object} ctx - 宿主上下文。
 * @param {ReturnType<typeof createStore>} store - 持久存储。
 * @returns {object[]} 工具定义。
 */
export function createToolDefinitions(ctx, store) {
  const deferTool = {
    name: 'planbox_defer',
    description:
      '计划任务的主路径：凡是需要重启 DSH 才能生效、验证或继续的收尾，在结束本轮前调用本工具登记。' +
      '不要只在回复里说“请重启后继续”。登记标题与续跑说明（做到哪、重启后做什么）；' +
      '尽量再填 nextSteps / filesTouched / verifyCommand 三项结构化快照——重启后模型靠它直接接上，' +
      '比一句通用提示更容易一次续跑成功。' +
      '重启后侧栏“计划任务”会列出来，由用户审核后决定继续或忽略。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        title: { type: 'string', description: '任务名，用于面板显示（不超过 120 字）' },
        prompt: { type: 'string', description: '重启后给模型的续跑说明：上次进度、下一步' },
        nextSteps: {
          type: 'array',
          items: { type: 'string' },
          description: '重启后要做的下一步，按顺序，最多 12 条（例如「补 client.js 的样式」「重跑 host.test.mjs」）',
        },
        filesTouched: {
          type: 'array',
          items: { type: 'string' },
          description: '这次改动涉及的仓库内相对路径，最多 20 个',
        },
        verifyCommand: {
          type: 'string',
          description: '改完后验证用的命令，例如 node test/host.test.mjs',
        },
        lastFailedCommand: {
          type: 'string',
          description: '上次失败的命令；没有就留空',
        },
        note: { type: 'string', description: '可选备注，仅内部参考' },
      },
      required: ['title', 'prompt'],
    },
    output: {
      schema: {
        ...OUTPUT_BASE,
        properties: {
          ok: { type: 'boolean' },
          id: { type: 'string' },
          title: { type: 'string' },
          pending: { type: 'integer' },
        },
        required: ['ok', 'id', 'title', 'pending'],
      },
      render(args, value) {
        const steps = Array.isArray(args?.nextSteps) ? args.nextSteps.length : 0;
        const extra = steps > 0 ? `，附带 ${steps} 条下一步快照` : '（未附结构化快照）';
        return [
          {
            type: 'text',
            text: `已登记计划任务「${value.title}」${extra}。重启后侧栏“计划任务”可查看建议并人工恢复（当前共 ${value.pending} 条）。`,
          },
        ];
      },
    },
    async execute(args, exec) {
      const sessionId = sessionIdOf(exec);
      const anchor = await anchorForSession(ctx, sessionId);
      const entry = deferTask(store, {
        sessionId,
        anchor,
        title: args?.title,
        prompt: args?.prompt,
        nextSteps: args?.nextSteps,
        filesTouched: args?.filesTouched,
        verifyCommand: args?.verifyCommand,
        lastFailedCommand: args?.lastFailedCommand,
        note: args?.note,
        origin: 'model',
      });
      return { ok: true, id: entry.id, title: entry.title, pending: store.queue().length };
    },
  };

  const listTool = {
    name: 'planbox_list',
    description: '列出计划任务：已登记、异常中断、扫描到三类。',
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
                kind: { type: 'string' },
                turn: { type: 'integer' },
                origin: { type: 'string' },
                sessionId: { type: 'string' },
                title: { type: 'string' },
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
          const tag = item.kind === 'manual' ? '手动' : item.kind === 'interrupted' ? '中断' : '发现';
          const detail = item.snippet ? `\n  ${item.snippet}` : '';
          return `- [${tag}] ${item.title}（${item.sessionId}）${detail}`;
        };
        const manual = value.items.filter((item) => item.kind === 'manual');
        const interrupted = value.items.filter((item) => item.kind === 'interrupted');
        const discovered = value.items.filter((item) => item.kind === 'discovered');
        const sections = [];
        if (manual.length > 0) {
          sections.push(`【手动】\n${manual.map(line).join('\n')}`);
        }
        if (interrupted.length > 0) {
          sections.push(`【中断】\n${interrupted.map(line).join('\n')}`);
        }
        if (discovered.length > 0) {
          sections.push(`【发现】\n${discovered.map(line).join('\n')}`);
        }
        return [{ type: 'text', text: `计划任务共 ${value.count} 条：\n\n${sections.join('\n\n')}` }];
      },
    },
    async execute() {
      const pending = await collectPending(ctx, store, { refresh: true });
      return {
        ok: true,
        count: pending.items.length,
        items: pending.items.map((item) => ({
          id: item.id,
          source: item.source,
          kind: item.kind ?? 'discovered',
          turn: item.turn ?? 0,
          origin: item.origin ?? 'manual',
          sessionId: item.sessionId,
          title: item.title,
          ...(item.snapshot === null || item.snapshot === undefined ? {} : { snapshot: item.snapshot }),
          updatedAt: Math.round(item.updatedAt),
          prompt: item.prompt ?? '',
          snippet: item.snippet ?? '',
        })),
      };
    },
  };

  const resumeTool = {
    name: 'planbox_resume',
    description:
      '恢复计划任务：向对应会话投递续跑提示，冷会话会被唤醒开始新一轮。不传 ids 时恢复全部；投递成功后对应记录会被删除。',
    timeoutMs: 180_000,
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ids: {
          type: 'array',
          items: { type: 'string' },
          description: '要恢复的任务 id；与 all 二选一',
        },
        all: {
          type: 'boolean',
          description: '显式恢复全部任务；不传 ids 且不传 all=true 时工具会报错，避免误恢复',
        },
      },
    },
    output: {
      schema: {
        ...OUTPUT_BASE,
        properties: {
          ok: { type: 'boolean' },
          resumed: { type: 'integer' },
          failed: { type: 'integer' },
          results: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                id: { type: 'string' },
                source: { type: 'string' },
                ok: { type: 'boolean' },
                skipped: { type: 'boolean' },
                error: { type: 'string' },
              },
              required: ['id', 'source', 'ok'],
            },
          },
        },
        required: ['ok', 'resumed', 'failed', 'results'],
      },
      render(_args, value) {
        const failed = value.results.filter((result) => !result.ok);
        const tail =
          failed.length === 0
            ? ''
            : `\n失败：${failed.map((result) => `${result.id}（${result.error ?? '未知原因'}）`).join('、')}`;
        return [{ type: 'text', text: `已继续 ${value.resumed} 个任务，失败 ${value.failed} 个。${tail}` }];
      },
    },
    async execute(args) {
      const ids = Array.isArray(args?.ids) ? args.ids : undefined;
      const all = args?.all === true;
      const result = await resumeSelected(ctx, store, { ids, all });
      return { ok: true, ...result };
    },
  };

  return [deferTool, listTool, resumeTool];
}

/**
 * 插件入口。
 * @param {object} ctx - 宿主上下文。
 */
export function apply(ctx) {
  const store = createStore({ dataDir: process.env.DSH_PLANBOX_DIR || process.env.DSH_AUTO_RESUME_DIR || undefined });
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
  if (systemPrompt && typeof systemPrompt.section === 'function') {
    ctx.effect(
      () =>
        systemPrompt.section({
          name: 'planbox-dyb:policy',
          order: 700,
          interpolate: false,
          text:
            '计划任务约定：如果一项改动、验证或收尾必须重启 DSH 才能生效或继续，' +
            '在结束本轮前调用 defer_resume 登记（标题 + 续跑说明：做到哪、重启后做什么），' +
            '并尽量填 nextSteps / filesTouched / verifyCommand，让重启后能直接接上；' +
            '不要只在回复里让用户“重启后继续”。',
        }),
      'planbox: policy',
    );
  }

  console.log('[planbox-dyb] ready');
}

// HMR: 本目录已加入 hmr.root，保存后自动热重载。
