/**
 * dsh-auto-resume-dyb — 宿主侧。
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

export const name = 'auto-resume-dyb';
export const inject = ['connection', 'tools', 'sessionController'];

/** 续跑提示的固定前缀；扫描时跳过带此前缀的用户消息，避免自己续跑后又被自己发现。 */
export const RESUME_PREFIX = '[自动继续] ';

const DEFAULT_DATA_DIR = path.join(os.homedir(), '.dsh', 'auto-resume');
const SCAN_TTL_MS = 30_000;
/** 单次扫描最多冷读多少个最近会话（按更新时间倒序）。 */
const SCAN_MAX_SESSIONS = 80;
/** 扫描时并发读会话尾部；太高会压 DSH，6 路能把 80 个会话的等待摊平。 */
const SCAN_CONCURRENCY = 6;
/** 异常中断默认只回溯 7 天，避免历史 error/interrupted 会话永远堆在面板里。 */
const DEFAULT_ABNORMAL_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const MARKER_PATTERNS = [
  /等?重启后(?:继续|接着)/,
  /等?重启再(?:继续|接着)?/,
  /重启(?:完成|好|之后)后?(?:继续|接着)/,
  /resume after (?:a )?restart/i,
  /continue after (?:a )?restart/i,
];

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

/** 是否是异常中断（错误、崩溃补记，或未正常收尾的回合）。 */
function isAbnormalTurn(turn) {
  return turn.open || turn.kind === 'error' || turn.kind === 'interrupted';
}

/**
 * 异常中断的回溯窗口。
 * `DSH_AUTO_RESUME_ABNORMAL_DAYS` 可覆盖：正数为天数，`0` 表示不限制；非法值退回默认 7 天。
 * @returns {number} 毫秒；`Infinity` 表示不限制。
 */
export function abnormalWindowMs() {
  const raw = process.env.DSH_AUTO_RESUME_ABNORMAL_DAYS;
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
  try {
    const raw = fs.readFileSync(file, 'utf8');
    return JSON.parse(raw);
  } catch (error) {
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
 * 计划任务的持久存储：一个登记队列 + 一份“已忽略的扫描结果”。
 * @param {{ dataDir?: string }} [options] - 数据目录，测试可覆盖。
 */
export function createStore(options = {}) {
  const dataDir = options.dataDir ?? DEFAULT_DATA_DIR;
  const queueFile = path.join(dataDir, 'pending.json');
  const dismissedFile = path.join(dataDir, 'dismissed.json');

  const store = {
    dataDir,
    queueFile,
    dismissedFile,
    scanCache: null,

    /** 当前登记队列。 */
    queue() {
      return asQueue(readJson(queueFile, { version: 1, items: [] })).filter(
        (item) => item && typeof item.sessionId === 'string',
      );
    },

    /** 新增（同一会话的旧登记会被替换，只保留最新一条）。 */
    add(entry) {
      const items = store.queue().filter((item) => item.sessionId !== entry.sessionId);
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

    /**
     * 批量忽略扫描结果：只读写一次 dismissed.json，并把对应项从扫描缓存里移除。
     * 单条忽略也走这里，避免多选时逐条写盘。
     */
    dismissMany(sessionIds, at) {
      const ids = [...new Set(sessionIds.filter((id) => typeof id === 'string' && id !== ''))];
      if (ids.length === 0) return 0;
      const dismissed = store.dismissed();
      const stamp = Number(at) || Date.now();
      for (const id of ids) dismissed[id] = stamp;
      writeJsonAtomic(dismissedFile, dismissed);
      const cache = store.scanCache;
      if (cache) {
        const done = new Set(ids);
        cache.value = {
          ...cache.value,
          items: cache.value.items.filter((item) => !done.has(item.sessionId)),
        };
      }
      return ids.length;
    },

    /** 忽略某个扫描结果，直到该会话再次更新。 */
    dismiss(sessionId, at) {
      store.dismissMany([sessionId], at);
    },

    /** 清掉某个会话的忽略记录（会话更新后自动失效，无需手动清理）。 */
    undismiss(sessionId) {
      const dismissed = store.dismissed();
      if (!(sessionId in dismissed)) return;
      delete dismissed[sessionId];
      writeJsonAtomic(dismissedFile, dismissed);
    },

    /**
     * 更新某条登记的字段（状态机用：pending → resuming → done/failed）。
     * @param {string} id - 登记项 id。
     * @param {object} patch - 要合并的字段。
     * @returns {object | undefined} 更新后的条目；id 不存在时 undefined。
     */
    update(id, patch) {
      const items = store.queue().map((item) => (item.id === id ? { ...item, ...patch } : item));
      writeJsonAtomic(queueFile, { version: 1, items });
      return items.find((item) => item.id === id);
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
        state: typeof entry.state === 'string' ? entry.state : 'pending',
        lastResumeAt: Number(entry.lastResumeAt ?? 0),
        lastOutcome: typeof entry.lastOutcome === 'string' ? entry.lastOutcome : '',
        resumeCount: Number(entry.resumeCount ?? 0),
        updatedAt: Number(entry.createdAt ?? Date.now()),
      };
    })
    .sort((left, right) => right.updatedAt - left.updatedAt);
}

/** 已投递过续跑的条目，多久之后从面板里自动清掉（完成态）。 */
const DONE_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * 续跑投递之后，根据会话尾部推断任务走到了哪一步。
 * `turn.at` 早于 `lastResumeAt` 时说明这是投递之前的旧回合（prompt 还在队列里排队），
 * 不能据此判定完成或失败。
 * @param {boolean} running - 会话当前是否在运行。
 * @param {ReturnType<typeof tailTurnState>} turn - 最后一个回合的状态。
 * @param {number} [lastResumeAt] - 本次投递的时间戳。
 * @returns {{ state: string, outcome: string }} 新状态与结果摘要。
 */
export function evaluateQueueState(running, turn, lastResumeAt = 0) {
  const at = Number(turn?.at ?? 0);
  const stale = at > 0 && Number(lastResumeAt) > 0 && at < Number(lastResumeAt);
  if (running) return { state: 'resuming', outcome: '' };
  if (stale) return { state: 'resuming', outcome: '' };
  if (turn.kind === 'completed') return { state: 'done', outcome: '' };
  if (turn.open || turn.kind === 'error' || turn.kind === 'interrupted') {
    return { state: 'failed', outcome: turn.message || '回合异常中断，未正常结束。' };
  }
  // 投递了但还没开跑（队列里等着）：仍然算“继续中”。
  return { state: 'resuming', outcome: '' };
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
  const now = Number(options.now ?? Date.now());
  for (const item of base) {
    let assistantText = '';
    let turn = { kind: 'none', open: false, message: '' };
    try {
      const page = await ctx.sessionController.events(
        { address: { kind: 'session', sessionId: item.sessionId }, maxMessages: 30 },
        controller,
      );
      const records = page?.records;
      assistantText = tailMessages(records).lastAssistantText;
      turn = tailTurnState(records);
    } catch {
      /* 读不到就用续跑说明兜底 */
    }
    const summary = summaries.get(item.sessionId);

    // 状态机：只有已经投递过续跑的条目才根据会话尾部推进。
    let state = item.state;
    let lastOutcome = item.lastOutcome;
    if (state === 'resuming' || state === 'failed') {
      const next = evaluateQueueState(summary?.running === true, turn, item.lastResumeAt);
      if (next.state !== state || next.outcome !== lastOutcome) {
        store.update(item.id, { state: next.state, lastOutcome: next.outcome });
        state = next.state;
        lastOutcome = next.outcome;
      }
    }
    // 完成态保留 24 小时供确认，之后自动清掉。
    if (state === 'done' && now - item.lastResumeAt > DONE_TTL_MS) {
      store.remove([item.id]);
      continue;
    }

    detailed.push({
      ...item,
      state,
      lastOutcome,
      title: summary ? summaryTitle(summary) : item.title,
      snippet: lastOutcome !== '' ? tailOf(lastOutcome) : tailOf(assistantText !== '' ? assistantText : item.prompt),
      detailSource: lastOutcome !== '' ? 'outcome' : assistantText !== '' ? 'assistant' : 'prompt',
    });
  }
  return detailed;
}

/**
 * 判断一个会话的尾部是否构成计划任务：
 * 1. 异常中断（error/interrupted/未正常收尾）单独归为 abnormal，并且只在 `abnormalWindowMs`
 *    窗口内列出（不传或传 Infinity 表示不限制）；
 * 2. 兜底扫描只认用户明确说的“等重启后继续”。
 * @param {object} summary - 会话摘要。
 * @param {ReturnType<typeof tailMessages>} tail - 尾部消息。
 * @param {ReturnType<typeof tailTurnState>} turn - 最后回合状态。
 * @param {{ dismissed: Record<string, number>, now: number, abnormalWindowMs?: number }} options - 判定参数。
 * @returns {object | null} 命中的计划项，或 null。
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

  if (summary.running !== true && withinWindow && isAbnormalTurn(turn)) {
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
      cwd: typeof summary.cwd === 'string' ? summary.cwd : undefined,
    };
  }

  const realUserText = tail.lastRealUserText ?? '';
  if (realUserText === '' || isAutoPrompt(realUserText) || !markerIn(realUserText)) return null;

  return {
    id: `scan:${sessionId}`,
    source: 'scan',
    sessionId,
    title: summaryTitle(summary),
    snippet: snippetAround(realUserText, MARKER_PATTERNS),
    prompt: '',
    updatedAt: Number(summary.updatedAt ?? options.now),
    running: summary.running === true,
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

    const results = new Array(ordered.length).fill(null);
    let cursor = 0;
    const worker = async () => {
      while (true) {
        const index = cursor;
        cursor += 1;
        if (index >= ordered.length) return;
        const summary = ordered[index];
        try {
          const page = await ctx.sessionController.events(
            { address: { kind: 'session', sessionId: summary.sessionId }, maxMessages: 80 },
            controller,
          );
          results[index] = detectCandidate(
            summary,
            tailMessages(page?.records),
            tailTurnState(page?.records),
            {
              dismissed,
              now,
              abnormalWindowMs: options.abnormalWindowMs ?? abnormalWindowMs(),
            },
          );
        } catch {
          results[index] = null;
        }
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(SCAN_CONCURRENCY, ordered.length) }, () => worker()),
    );
    for (const item of results) {
      if (item !== null) items.push(item);
    }
  } catch (error) {
    scanError = String(error?.message ?? error);
  }

  const value = { items, scannedAt: now, ...(scanError === undefined ? {} : { scanError }) };
  store.scanCache = { at: now, value };
  return value;
}

/**
 * 汇总计划任务：登记队列优先，扫描结果补充（同一会话不重复）。
 * @param {object} ctx - 宿主上下文。
 * @param {ReturnType<typeof createStore>} store - 持久存储。
 * @param {{ refresh?: boolean, signal?: AbortSignal, now?: number }} [options] - 选项。
 * @returns {Promise<{ items: object[], queueCount: number, scanCount: number, scannedAt: number, scanError?: string }>} 汇总。
 */
export async function collectPending(ctx, store, options = {}) {
  const queue = await queueItemsWithDetails(ctx, store, options);

  const scanned = await scanCandidates(ctx, store, options);
  const known = new Set(queue.map((item) => item.sessionId));
  const extra = scanned.items
    .filter((item) => !known.has(item.sessionId))
    .sort((left, right) => right.updatedAt - left.updatedAt);

  const items = [...queue, ...extra].map((item) => ({ ...item, suggestion: suggestionFor(item) }));
  return {
    items,
    queueCount: queue.length,
    scanCount: extra.length,
    scannedAt: scanned.scannedAt,
    ...(scanned.scanError === undefined ? {} : { scanError: scanned.scanError }),
  };
}

/**
 * 只为指定 id 解析计划项：先查登记队列和上次扫描缓存，缺失的再定向读那一个会话。
 * 用于单条「继续」，避免全量重扫。
 * @param {object} ctx - 宿主上下文。
 * @param {ReturnType<typeof createStore>} store - 持久存储。
 * @param {string[]} ids - 待解析的 id。
 * @param {{ signal?: AbortSignal }} [options] - 选项。
 * @returns {Promise<object[]>} 解析出的计划项。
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
      const item = detectCandidate(summary, tailMessages(page?.records), tailTurnState(page?.records), {
        dismissed,
        now: Date.now(),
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
 * @param {object} item - 计划项。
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
 * 继续指定任务（不传 ids 时继续全部任务）。
 * @param {object} ctx - 宿主上下文。
 * @param {ReturnType<typeof createStore>} store - 持久存储。
 * @param {{ ids?: string[], signal?: AbortSignal, now?: number }} [options] - 选项。
 * @returns {Promise<{ resumed: number, failed: number, results: object[] }>} 逐项结果。
 */
export async function resumeSelected(ctx, store, options = {}) {
  const ids = Array.isArray(options.ids) && options.ids.length > 0 ? options.ids : null;
  const selected = ids
    ? await itemsForIds(ctx, store, ids, options)
    : (await collectPending(ctx, store, { refresh: true, signal: options.signal })).items;

  const doneIds = new Set();
  const doneSessions = new Set();
  const results = [];

  for (const item of selected) {
    // 「恢复中断」只处理初始状态的异常中断项；同一会话已经转成计划任务
    //（继续中/已完成/失败）时不要重复投递。
    if (item.source === 'abnormal') {
      const existing = store.queue().find((entry) => entry.sessionId === item.sessionId);
      if (existing) {
        results.push({
          id: item.id,
          source: item.source,
          ok: false,
          error: '该任务已不是初始状态，已跳过。',
        });
        continue;
      }
    }

    if (resumingSessions.has(item.sessionId)) {
      results.push({
        id: item.id,
        source: item.source,
        ok: false,
        error: '该会话正在继续中，请稍后刷新再试。',
      });
      continue;
    }

    const controller = withTimeout(options.signal, 45_000);
    resumingSessions.add(item.sessionId);
    try {
      await ctx.sessionController.prompt(
        {
          requestId: `auto-resume-${randomUUID()}`,
          sessionId: item.sessionId,
          mode: 'queue',
          content: [{ type: 'text', text: resumeText(item) }],
        },
        controller,
      );
      if (item.source === 'queue') {
        // 不再直接删：标成"继续中"，下次打开面板时按会话尾部推进到 done/failed。
        store.update(item.id, {
          state: 'resuming',
          lastResumeAt: Date.now(),
          resumeCount: Number(item.resumeCount ?? 0) + 1,
          lastOutcome: '',
        });
      } else {
        // 扫描/异常中断的候选项被手动继续后，转成正式计划任务保留在列表里，
        // 而不是投递完就消失。
        const entry = deferTask(store, {
          sessionId: item.sessionId,
          title: item.title,
          prompt: suggestionFor(item),
          origin: 'model',
        });
        store.update(entry.id, {
          state: 'resuming',
          lastResumeAt: Date.now(),
          resumeCount: 1,
          lastOutcome: '',
        });
      }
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

  forgetFromCache(store, doneIds, doneSessions);
  const resumed = results.filter((result) => result.ok).length;
  return { resumed, failed: results.length - resumed, results };
}

/**
 * 登记一条计划任务。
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
    state: 'pending',
    lastResumeAt: 0,
    lastOutcome: '',
    resumeCount: 0,
    createdAt: Date.now(),
  };
  return store.add(entry);
}

/**
 * 从会话本身推断标题和续跑说明，并登记为计划任务。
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

  return deferTask(store, {
    sessionId: target,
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
      path: '/api/auto-resume/pending',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: async (request) => {
        try {
          const refresh = new URL(request.url).searchParams.get('refresh') === '1';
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
      path: '/api/auto-resume/resume',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        try {
          const body = await request.json().catch(() => ({}));
          const ids = Array.isArray(body?.ids) ? body.ids.filter((id) => typeof id === 'string') : [];
          const result = await resumeSelected(ctx, store, { ids });
          return json(200, { ok: true, ...result });
        } catch (error) {
          return json(500, { ok: false, message: String(error?.message ?? error) });
        }
      },
    }),
  );

  disposers.push(
    connection.fetch.register({
      path: '/api/auto-resume/defer',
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
      path: '/api/auto-resume/dismiss',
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
          const dismissSessions = new Set();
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
              dismissSessions.add(sessionId);
              doneIds.add(id);
              doneSessions.add(sessionId);
            }
          }
          if (queueIds.length > 0) store.remove(queueIds);
          if (dismissSessions.size > 0) store.dismissMany([...dismissSessions], Date.now());
          forgetFromCache(store, doneIds, doneSessions);
          return json(200, {
            ok: true,
            removed: queueIds.length,
            dismissed: dismissSessions.size,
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
    name: 'defer_resume',
    description:
      '计划任务的主路径：凡是需要重启 DSH 才能生效、验证或继续的收尾，在结束本轮前调用本工具登记。' +
      '不要只在回复里说“请重启后继续”。登记标题与续跑说明（做到哪、重启后做什么）；' +
      '尽量再填 nextSteps / filesTouched / verifyCommand 三项结构化快照——重启后模型靠它直接接上，' +
      '比一句通用提示更容易一次续跑成功。' +
      '重启后侧栏“计划任务”会列出来，由用户决定何时继续。',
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
            text: `已登记计划任务「${value.title}」${extra}。重启后侧栏“计划任务”可一键继续（当前共 ${value.pending} 条）。`,
          },
        ];
      },
    },
    async execute(args, exec) {
      const entry = deferTask(store, {
        sessionId: sessionIdOf(exec),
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
    name: 'list_pending_resumes',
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
                origin: { type: 'string' },
                sessionId: { type: 'string' },
                title: { type: 'string' },
                state: { type: 'string' },
                lastResumeAt: { type: 'integer' },
                lastOutcome: { type: 'string' },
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
        const STATE_LABEL = { pending: '', resuming: '继续中', done: '已完成', failed: '失败' };
        const line = (item) => {
          const tag =
            item.source === 'abnormal'
              ? '异常中断'
              : item.source === 'queue' && item.origin !== 'model'
                ? '已登记'
                : '扫描到';
          const state = STATE_LABEL[item.state] ?? '';
          const detail = item.snippet ? `\n  ${item.snippet}` : '';
          return `- [${tag}${state === '' ? '' : '·' + state}] ${item.title}（${item.sessionId}）${detail}`;
        };
        const active = value.items.filter((item) => item.state !== 'done');
        const registered = active.filter(
          (item) => item.source === 'queue' && item.origin !== 'model',
        );
        const abnormal = active.filter((item) => item.source === 'abnormal');
        const scanned = active.filter((item) =>
          item.source === 'queue' ? item.origin === 'model' : item.source !== 'abnormal',
        );
        const done = value.items.filter((item) => item.state === 'done');
        const sections = [];
        if (registered.length > 0) {
          sections.push(`【已登记】\n${registered.map(line).join('\n')}`);
        }
        if (abnormal.length > 0) {
          sections.push(`【异常中断】\n${abnormal.map(line).join('\n')}`);
        }
        if (scanned.length > 0) {
          sections.push(`【扫描到】\n${scanned.map(line).join('\n')}`);
        }
        if (done.length > 0) {
          sections.push(`【已完成】\n${done.map(line).join('\n')}`);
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
          origin: item.origin ?? 'manual',
          sessionId: item.sessionId,
          title: item.title,
          state: item.state ?? 'pending',
          lastResumeAt: Math.round(item.lastResumeAt ?? 0),
          lastOutcome: item.lastOutcome ?? '',
          ...(item.snapshot === null || item.snapshot === undefined ? {} : { snapshot: item.snapshot }),
          updatedAt: Math.round(item.updatedAt),
          prompt: item.prompt ?? '',
          snippet: item.snippet ?? '',
        })),
      };
    },
  };

  const resumeTool = {
    name: 'resume_pending_tasks',
    description:
      '继续计划任务：向对应会话投递续跑提示，冷会话会被唤醒开始新一轮。不传 ids 时继续全部任务。',
    timeoutMs: 180_000,
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ids: {
          type: 'array',
          items: { type: 'string' },
          description: '要继续的任务 id；省略则继续全部任务',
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
      const result = await resumeSelected(ctx, store, { ids });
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
  const store = createStore({ dataDir: process.env.DSH_AUTO_RESUME_DIR || undefined });
  const connection = ctx.get?.('connection') ?? ctx.connection;

  if (connection?.fetch?.register) {
    ctx.effect(() => registerRoutes(ctx, store, connection), 'auto-resume: routes');
  } else {
    (ctx.logger?.warn ?? console.warn)('[auto-resume-dyb] connection.fetch 不可用，浏览器接口未注册');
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
    }, 'auto-resume: tools');
  } else {
    (ctx.logger?.warn ?? console.warn)('[auto-resume-dyb] tools 服务不可用，模型工具未注册');
  }

  const systemPrompt = ctx.get?.('systemPrompt') ?? ctx.systemPrompt;
  if (systemPrompt && typeof systemPrompt.section === 'function') {
    ctx.effect(
      () =>
        systemPrompt.section({
          name: 'auto-resume-dyb:policy',
          order: 700,
          interpolate: false,
          text:
            '计划任务约定：如果一项改动、验证或收尾必须重启 DSH 才能生效或继续，' +
            '在结束本轮前调用 defer_resume 登记（标题 + 续跑说明：做到哪、重启后做什么），' +
            '并尽量填 nextSteps / filesTouched / verifyCommand，让重启后能直接接上；' +
            '不要只在回复里让用户“重启后继续”。',
        }),
      'auto-resume: policy',
    );
  }

  console.log('[auto-resume-dyb] ready');
}

// HMR: 本目录已加入 hmr.root，保存后自动热重载。
