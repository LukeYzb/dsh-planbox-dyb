/**
 * dsh-planbox-dyb — 宿主侧。
 *
 * 做三件事：
 *   1. 登记：模型在用户说“等重启后继续”时调用 planbox_defer，把任务写进持久队列；
 *   2. 检测：打开侧栏面板时冷扫描会话——找最后一条用户消息里写着“等重启后继续”的会话；
 *   3. 继续：一键把续跑提示投递给对应会话（冷会话会被重新唤醒并开始新一轮）。
 *
 * 不依赖任何 DSH 内部包：只用 Node 内置模块，插件可以在没有 DSH 运行时时被直接 import 做单测。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const name = 'planbox-dyb';
export const inject = ['connection', 'tools', 'sessionController'];

/** 续跑提示的固定前缀；扫描时跳过带此前缀的用户消息，避免自己续跑后又被自己发现。 */
export const RESUME_PREFIX = '[PlanBox] ';

/**
 * 插件代发消息的不可见标记（零宽字符）。DSH 的 prompt API 没有来源字段，
 * 插入这条标记后，插件消息与用户手打消息就能可靠区分，正常渲染又看不见。
 */
export const AUTO_MESSAGE_MARKER = '\u200B\u2060';

/**
 * 给插件代发的消息加不可见标记。
 * @param {string} text - 消息文本。
 * @returns {string} 带标记的文本。
 */
export function markAutoMessage(text) {
  const value = String(text ?? '');
  return value.endsWith(AUTO_MESSAGE_MARKER) ? value : `${value}${AUTO_MESSAGE_MARKER}`;
}

const DEFAULT_DATA_DIR = path.join(os.homedir(), '.dsh', 'planbox');
/** 0.7.0 及更早版本的数据目录；首次启动时做一次只读迁移。 */
const LEGACY_DATA_DIR = path.join(os.homedir(), '.dsh', 'auto-resume');

function resolveDataDir() {
  // 空字符串视为未设置：否则 dataDir 会变成 ''，状态文件写到进程 CWD。
  const explicit = process.env.DSH_PLANBOX_DIR?.trim();
  if (explicit) return explicit;
  const legacy = process.env.DSH_AUTO_RESUME_DIR?.trim();
  if (legacy) return legacy;
  return DEFAULT_DATA_DIR;
}

/** 新旧数据目录都尽量收紧权限；Windows 由 ACL 管理，chmod 失败不阻塞。 */
export function hardenDataDir(dir, files = []) {
  try {
    fs.chmodSync(dir, 0o700);
  } catch {
    /* 目录不存在或平台不支持 */
  }
  for (const file of files) {
    try {
      fs.chmodSync(path.join(dir, file), 0o600);
    } catch {
      /* 文件尚未创建或平台不支持 */
    }
  }
}

/** 新目录里没有数据时，从旧 auto-resume 目录复制队列与忽略记录。 */
function migrateLegacyData(target) {
  if (target !== DEFAULT_DATA_DIR) return;
  try {
    fs.mkdirSync(target, { recursive: true });
    for (const file of ['pending.json', 'dismissed.json']) {
      const source = path.join(LEGACY_DATA_DIR, file);
      const destination = path.join(target, file);
      if (!fs.existsSync(source)) continue;
      if (!fs.existsSync(destination)) {
        fs.copyFileSync(source, destination);
        try {
          fs.chmodSync(destination, 0o600);
        } catch {
          /* 平台不支持时忽略 */
        }
        fs.rmSync(source, { force: true });
        continue;
      }
      // 目标已存在：先在目标目录留一份旧数据备份，绝不静默删除。
      let same = false;
      try {
        same = fs.readFileSync(source).equals(fs.readFileSync(destination));
      } catch {
        same = false;
      }
      if (same) {
        fs.rmSync(source, { force: true });
        continue;
      }
      const backup = `${destination}.legacy-${Date.now()}`;
      fs.copyFileSync(source, backup);
      try {
        fs.chmodSync(backup, 0o600);
      } catch {
        /* 平台不支持时忽略 */
      }
      fs.rmSync(source, { force: true });
    }
  } catch {
    /* 迁移失败不阻塞启动，旧版本仍可继续使用 */
  }
}
const SCAN_TTL_MS = 30_000;
/** 按会话持久化缓存的复用窗口；会话 updatedAt 不变时直接复用，避免重启后重读全部会话。 */
const SCAN_PERSIST_TTL_MS = 10 * 60 * 1000;
/** 单次扫描最多冷读多少个最近会话（按更新时间倒序）。 */
const SCAN_MAX_SESSIONS = 80;
/** 扫描时并发读取会话尾部的路数。 */
const SCAN_CONCURRENCY = 6;
/** 异常中断默认只回溯 7 天，避免历史 error/interrupted 会话永远堆在面板里。 */
const DEFAULT_ABNORMAL_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
/** 助手结尾的“需要重启”只自动收最近 24 小时的会话，避免历史会话全部堆进来。 */
/** 「重启…需要」里不该被当成待续的反向说法。 */
const MARKER_PATTERNS = [
  // 重启 / 重启完 / 重启好 / 重启之后 / 重启以后再继续……
  /等?重启(?:完成|完|好)?(?:之后|以后|后|再)?\s*(?:继续|接着)/,
  // 重启 DSH 后继续……
  /重启\s*(?:DSH|dsh)\s*(?:之后|以后|后)\s*(?:再)?\s*(?:继续|接着)/i,
  /resume after (?:a )?restart/i,
  /continue after (?:a )?restart/i,
];


/**
 * 默认触发/排除词。触发词是固定正则的补充，不是替代：
 * 老版本能识别的“等重启后继续”仍然保留，用户可再追加自己的说法。
 */
const DEFAULT_EXCLUDE_KEYWORDS = Object.freeze([
  '(?:不需要|不用|不必|无需|先别|(?<![区分个特性能级类识告派])别)(?:重启|继续|验证|复验|检查|测试)',
  '(?:no need to|do not|don\'t|without)\\s+(?:restart|resume|continue|verify)',
]);

const DEFAULT_KEYWORDS = Object.freeze([
  // 「后」可选：同时覆盖「重启后继续」与「重启验证 / 重启检查」这类短说法。
  '(?:重启后?.{0,8}(?:继续|验证|复验|检查|测试|核对)|必须.{0,10}后重启)',
  '(?:resume|continue) after restart',
]);

export const DEFAULT_CONFIG = Object.freeze({
  autoResume: false,
  idleMinutes: 0,
  injectPolicy: true,
  keywords: DEFAULT_KEYWORDS,
  excludeKeywords: DEFAULT_EXCLUDE_KEYWORDS,
});

const FUZZY_GAP = 5;

const CONFIG_LIMIT = 20;
const CONFIG_WORD_LIMIT = 120;
/** 扫描时最多匹配的文本长度：正则由用户提供，限制输入面以降低灾难性回溯风险。 */
const REGEX_TEST_TEXT_LIMIT = 400;
const CONFIG_VERSION = 5;
/** 旧版本里过宽的默认排除词；模糊匹配会误伤“不用担心，重启后继续”。 */
const LEGACY_DEFAULT_EXCLUDES = Object.freeze([
  '不重启',
  '不用重启',
  '无需重启',
  '不需要重启',
]);
/** 0.9.0 之前的默认词；只用于把旧默认值迁移到新默认值，不覆盖用户自定义词。 */
const LEGACY_DEFAULT_KEYWORDS = Object.freeze([
  '重启后继续',
  '重启后复验',
  '重启后验证',
  '重启后检查',
  '重启后测试',
  '重启后核对',
  '重启完继续',
  '重启之后再继续',
  '重启完成后继续',
  '重启好以后继续',
  '重启后再试',
  'resume after restart',
  'continue after restart',
]);

/**
 * 归一化用户关键词配置：去空、去重、限长、限条数。
 * @param {unknown} input - 原始配置。
 * @returns {{ keywords: string[], excludeKeywords: string[] }} 归一化配置。
 */
export function normalizeConfig(input = {}) {
  const idleRaw = Number(input?.idleMinutes);
  const idleMinutes = Number.isFinite(idleRaw)
    ? Math.min(120, Math.max(0, Math.floor(idleRaw)))
    : DEFAULT_CONFIG.idleMinutes;
  // 旧配置里的 autoRestartLimit 只作为开启信号迁移，不再保留字段。
  const legacyLimit = Number(input?.autoRestartLimit);
  const autoResume = input?.autoResume === true || (Number.isFinite(legacyLimit) && legacyLimit > 0);
  const splitWords = (value) => {
    const list = Array.isArray(value) ? value : String(value ?? '').split(/[\r\n]+/);
    return [...new Set(list.map((word) => String(word ?? '').trim()).filter((word) => word !== ''))]
      .map((word) => word.slice(0, CONFIG_WORD_LIMIT))
      // 丢掉嵌套量词/反向引用这类可能卡住事件循环的写法。
      .filter((word) => isSafeRegexSource(word))
      .slice(0, CONFIG_LIMIT);
  };
  const rawKeywords = splitWords(input?.keywords);
  const legacySet = new Set(LEGACY_DEFAULT_KEYWORDS.map((word) => word.toLowerCase()));
  const looksLegacyDefault =
    rawKeywords.length > 0 && rawKeywords.every((word) => legacySet.has(word.toLowerCase()));
  // 显式清空（[] 或空串）= 一个都不要；只有字段缺失时才用默认值。
  const keywords = looksLegacyDefault
    ? [...DEFAULT_KEYWORDS]
    : Object.hasOwn(input ?? {}, 'keywords')
      ? rawKeywords
      : [...DEFAULT_KEYWORDS];
  const excludeKeywords = Object.hasOwn(input ?? {}, 'excludeKeywords')
    ? splitWords(input?.excludeKeywords)
    : [...DEFAULT_EXCLUDE_KEYWORDS];
  return {
    autoResume,
    idleMinutes,
    injectPolicy: input?.injectPolicy !== false,
    keywords,
    excludeKeywords,
  };
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 关键词模糊匹配：字符按顺序出现，相邻字符之间最多间隔 FUZZY_GAP 个字符。
 * 例如“重启后复验”可匹配“请重启 DSH 后复验”；关键词中的空格会被忽略。
 * @param {string} text - 被搜索文本。
 * @param {string} keyword - 配置关键词。
 * @param {number} [gap] - 相邻字符最大间隔。
 * @returns {boolean} 是否命中。
 */
export function fuzzyKeywordIn(text, keyword, gap = FUZZY_GAP) {
  if (typeof text !== 'string' || typeof keyword !== 'string') return false;
  const needle = keyword.replace(/\s+/g, '').toLowerCase();
  if (needle === '') return false;
  const haystack = text.toLowerCase();
  let cursor = 0;
  for (const char of needle) {
    const index = haystack.indexOf(char, cursor);
    if (index < 0) return false;
    if (cursor > 0 && index - cursor > gap) return false;
    cursor = index + char.length;
  }
  return true;
}

/** 助手结尾是否明确说了“重启后再继续/复验/验证”等。 */

/**
 * 由用户触发词生成用于摘要定位的正则。
 */
function keywordPatterns(keywords) {
  return (Array.isArray(keywords) ? keywords : [])
    .filter((entry) => typeof entry === 'string' && entry !== '')
    .map((entry) => new RegExp(escapeRegExp(entry), 'i'));
}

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

/** 是否是本插件自己投递的续跑提示。 */
export function isAutoPrompt(text) {
  if (typeof text !== 'string') return false;
  // 程序判定只认不可见标记：前缀是给人看的，用户也可能原样引用，不能当成插件消息。
  // 尾部空白/换行可能被宿主补齐；标记本身不是空白，trimEnd 后仍应在末尾。
  return text.trimEnd().endsWith(AUTO_MESSAGE_MARKER);
}

function textOf(content) {
  if (!Array.isArray(content)) return '';
  return content
    .filter((part) => part && part.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text)
    .join('\n')
    .trim();
}

/**
 * 读取 rewind 插件写入的 replace 区间。rewind 不删除历史，只追加一个
 * `source.kind === "dsh-rewind"` 的 marker，并在记录上带 surfaceOp；PlanBox
 * 必须按这些区间过滤，否则会把已被回退隐藏的旧回合当成仍可定位。
 * @param {readonly unknown[]} records - sessionController.events() 返回的记录。
 * @returns {{ start: number, end: number }[]} 隐藏的 seq 区间。
 */
export function rewindRanges(records) {
  if (!Array.isArray(records)) return [];
  const ranges = [];
  for (const record of records) {
    if (!record || typeof record !== 'object') continue;
    // 原始 session 日志把 surfaceOp 放在记录上；sessionController.events()
    // 的 wire 记录是 { type: "event", event }，此时它在 event 上。两种都支持。
    const op = record.surfaceOp ?? record.event?.surfaceOp;
    if (!op || op.op !== 'replace') continue;
    const start = Number(op.startSeq ?? 0) || 0;
    const end = Number(op.endSeq ?? 0) || 0;
    if (start > 0 && end >= start) ranges.push({ start, end });
  }
  return ranges;
}

/** 记录是否被某次 rewind 隐藏。 */
function isHiddenSeq(seq, ranges) {
  const value = Number(seq) || 0;
  if (value <= 0) return false;
  return ranges.some((range) => value >= range.start && value <= range.end);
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
 * @returns {{ lastUserText: string, lastRealUserText: string, lastAssistantText: string, lastType: string, lastUserAt: number, lastAssistantAt: number }} 尾部消息。
 */
export function tailMessages(records) {
  const result = {
    lastUserText: '',
    lastRealUserText: '',
    lastRealUserSeq: 0,
    lastRealUserAt: 0,
    lastAssistantText: '',
    // 最后一条真实用户消息之后的所有助手消息（整回合），供「重启：需要」扫描。
    turnAssistantText: '',
    lastType: '',
    lastUserAt: 0,
    lastAssistantAt: 0,
  };
  if (!Array.isArray(records)) return result;
  const ranges = rewindRanges(records);
  for (let index = records.length - 1; index >= 0; index -= 1) {
    const record = records[index];
    const event = record && typeof record === 'object' && record.type === 'event' ? record.event : null;
    if (!event) continue;
    if (isHiddenSeq(Number(event.seq ?? record.seq ?? 0), ranges)) continue;
    if (event.type !== 'user/message' && event.type !== 'assistant/message') continue;
    if (event.data?.source?.kind === 'dsh-rewind') continue;
    const at = Number(event.time ?? record.time ?? 0) || 0;
    if (result.lastType === '') result.lastType = event.type;
    if (event.type === 'user/message') {
      const text = textOf(event.data?.content);
      if (result.lastUserText === '') result.lastUserText = text;
      if (result.lastUserAt === 0) result.lastUserAt = at;
      if (
        result.lastRealUserText === '' &&
        !isInjectedSource(event.data?.source) &&
        !isAutoPrompt(text)
      ) {
        result.lastRealUserText = text;
        result.lastRealUserSeq = Number(event.seq ?? record.seq ?? 0) || 0;
        result.lastRealUserAt = Number(event.time ?? record.time ?? 0) || 0;
      }
    }
    if (event.type === 'assistant/message') {
      const assistantText = textOf(event.data?.message?.content ?? event.data?.content);
      if (result.lastAssistantText === '') {
        result.lastAssistantText = assistantText;
        result.lastAssistantAt = at;
      }
      if (result.lastRealUserText === '' && assistantText !== '') {
        result.turnAssistantText = result.turnAssistantText === ''
          ? assistantText
          : `${assistantText}\n${result.turnAssistantText}`;
      }
    }
    // 拿到最后一条真实用户消息即停：往前是上一回合，不能把历史里的“重启：需要”再扫进来。
    if (result.lastRealUserText !== '') break;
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
  const ranges = rewindRanges(records);
  for (let index = records.length - 1; index >= 0; index -= 1) {
    const record = records[index];
    const event = record && typeof record === 'object' && record.type === 'event' ? record.event : null;
    if (!event) continue;
    if (isHiddenSeq(Number(event.seq ?? record.seq ?? 0), ranges)) continue;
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
      result.at = Number(event.time ?? record.time ?? 0) || 0;
      return result;
    }
  }
  return result;
}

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
export function anchorOf(records) {
  if (!Array.isArray(records)) return null;
  const ranges = rewindRanges(records);
  let user = null;
  let turn = null;
  for (let index = records.length - 1; index >= 0; index -= 1) {
    const record = records[index];
    const event = record && typeof record === 'object' && record.type === 'event' ? record.event : null;
    if (!event) continue;
    const seq = Number(event.seq ?? record.seq ?? 0) || 0;
    if (isHiddenSeq(seq, ranges)) continue;
    if (event.data?.source?.kind === 'dsh-rewind') continue;
    const at = Number(event.time ?? record.time ?? 0) || 0;
    if (
      user === null &&
      event.type === 'user/message' &&
      !isInjectedSource(event.data?.source)
    ) {
      user = {
        seq,
        at,
        messageId: typeof event.data?.id === 'string' ? event.data.id : '',
        kind: 'user',
      };
    }
    if (
      turn === null &&
      (event.type === 'turn/start' || event.type === 'turn/end')
    ) {
      turn = {
        turn: Number(event.data?.turn ?? 0) || 0,
        seq,
        at,
        kind: 'turn',
      };
    }
    if (user !== null && turn !== null) break;
  }
  const chosen = user ?? turn;
  if (chosen === null) return null;
  return {
    turn: turn?.turn ?? 0,
    seq: chosen.seq,
    at: chosen.at,
    messageId: user?.messageId ?? '',
    kind: chosen.kind,
  };
}

function normalizeAnchor(value) {
  if (value === null || typeof value !== 'object') return null;
  const turn = Number(value.turn ?? 0) || 0;
  const seq = Number(value.seq ?? 0) || 0;
  const at = Number(value.at ?? 0) || 0;
  const messageId = typeof value.messageId === 'string' ? value.messageId : '';
  if (turn === 0 && seq === 0 && at === 0) return null;
  return { turn, seq, at, messageId, kind: value.kind === 'turn' ? 'turn' : 'user' };
}

/** 是否是异常中断（错误、崩溃补记，或未正常收尾的回合）。 */
function isAbnormalTurn(turn) {
  return turn.open || turn.kind === 'error' || turn.kind === 'interrupted';
}

/**
 * 异常中断的回溯窗口。
 * `DSH_PLANBOX_ABNORMAL_DAYS` 可覆盖：正数为天数，`0` 表示不限制；非法值退回默认 7 天。
 * @returns {number} 毫秒；`Infinity` 表示不限制。
 */
export function abnormalWindowMs() {
  const raw =
    process.env.DSH_PLANBOX_ABNORMAL_DAYS ??
    process.env.DSH_AUTO_RESUME_ABNORMAL_DAYS;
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

/**
 * 统一发送会话消息：强制带 AbortSignal，失败统一记录后再抛出。
 * @param {object} controller - sessionController。
 * @param {object} request - prompt 请求体。
 * @param {{timeoutMs?: number, signal?: AbortSignal, label?: string}} [options] - 超时与标签。
 * @returns {Promise<unknown>} 宿主返回值。
 */
export async function sendPrompt(controller, request, options = {}) {
  if (typeof controller?.prompt !== 'function') {
    throw new Error('sessionController.prompt 不可用');
  }
  const timeoutMs = Number(options.timeoutMs ?? 15_000);
  try {
    return await controller.prompt(request, withTimeout(options.signal, timeoutMs));
  } catch (error) {
    console.warn(
      `[planbox-dyb] prompt 发送失败（${options.label ?? 'unknown'} / ${request?.sessionId ?? ''}）：`,
      String(error?.message ?? error),
    );
    throw error;
  }
}

/**
 * 统一读-改-写 auto-run：基于最新持久状态打补丁，避免旧快照覆盖。
 * @param {object} store - 持久存储。
 * @param {object|Function} patch - 补丁对象或 (current) => next。
 * @returns {object} 写入后的状态。
 */
export function updateState(store, patch) {
  const current = readAutoRun(store);
  const next = typeof patch === 'function' ? patch(current) : { ...current, ...patch };
  writeAutoRun(store, next);
  return next;
}

function readJson(file, fallback) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (error) {
    // 只有「文件不存在」才算空数据；其余读错误（占用/权限）必须让调用方知道，
    // 否则「读不到 → 当空 → 写回」会把整条队列覆盖掉。
    if (error?.code === 'ENOENT') return fallback;
    throw error;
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

/**
 * 写盘前读：瞬时读失败重试几次后抛出，避免用空数据覆盖真实内容。
 * @param {string} file - 目标文件。
 * @param {unknown} fallback - 文件不存在时的默认值。
 * @returns {unknown} 解析结果。
 */
function readJsonForWrite(file, fallback) {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return readJson(file, fallback);
    } catch (error) {
      lastError = error;
      if (attempt < 2) sleepSync(20 * (attempt + 1));
    }
  }
  throw lastError;
}

/** Windows 上杀软/索引器可能短暂锁住目标文件，rename 抛 EPERM/EBUSY 属于瞬时失败。 */
const RENAME_RETRYABLE = new Set(['EPERM', 'EACCES', 'EBUSY', 'EEXIST']);

/** 同步等待；只用于写盘重试，最长累计约 200ms。 */
function sleepSync(ms) {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {
    /* 环境不支持时不等待 */
  }
}

/**
 * 覆盖式 rename，遇到瞬时占用就退避重试。
 * @param {string} from - 临时文件。
 * @param {string} to - 目标文件。
 * @param {object} [options] - 测试注入（rename / attempts / delayMs）。
 * @returns {number} 实际尝试次数。
 */
export function renameWithRetry(from, to, options = {}) {
  const rename = options.rename ?? fs.renameSync;
  const attempts = Math.max(1, Number(options.attempts ?? 5));
  const delayMs = Math.max(0, Number(options.delayMs ?? 20));
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      rename(from, to);
      return attempt;
    } catch (error) {
      lastError = error;
      if (!RENAME_RETRYABLE.has(error?.code) || attempt === attempts) throw error;
      sleepSync(delayMs * attempt);
    }
  }
  throw lastError;
}

function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  renameWithRetry(temporary, file);
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    /* Windows ACL 由系统管理；chmod 失败不阻塞写入 */
  }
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
  const dataDir = options.dataDir ?? resolveDataDir();
  if (options.dataDir === undefined && dataDir === DEFAULT_DATA_DIR) {
    migrateLegacyData(dataDir);
  }
  hardenDataDir(dataDir, ['pending.json', 'dismissed.json', 'config.json', 'undo.json', 'scan-cache.json', 'auto-run.json', 'processed.json', 'relaunch.log']);
  // 旧目录（~/.dsh/auto-resume）不再写入，但一并收紧权限，避免留下全局可读的历史数据。
  hardenDataDir(LEGACY_DATA_DIR, ['pending.json', 'dismissed.json']);
  const queueFile = path.join(dataDir, 'pending.json');
  const dismissedFile = path.join(dataDir, 'dismissed.json');
  const configFile = path.join(dataDir, 'config.json');
  const undoFile = path.join(dataDir, 'undo.json');
  const scanFile = path.join(dataDir, 'scan-cache.json');
  const scanConsumedFile = path.join(dataDir, 'scan-consumed.json');
  const scanPendingFile = path.join(dataDir, 'scan-pending.json');
  const processedFile = path.join(dataDir, 'processed.json');
  const PROCESSED_VERSION = 1;

  /** 统一去重表：{ version, sessions: { sessionId: { seq, seqAt, consumedAt, pendingAt, dismissedAt } } } */
  const normalizeProcessed = (value) => {
    const sessions =
      value && typeof value.sessions === 'object' && !Array.isArray(value.sessions)
        ? value.sessions
        : {};
    const result = {};
    for (const [sessionId, entry] of Object.entries(sessions)) {
      if (typeof sessionId !== 'string' || !entry || typeof entry !== 'object') continue;
      const normalized = {};
      const seq = Number(entry.seq) || 0;
      if (seq > 0) normalized.seq = seq;
      const seqAt = Number(entry.seqAt ?? entry.at) || 0;
      if (seqAt > 0) normalized.seqAt = seqAt;
      const consumedAt = Number(entry.consumedAt) || 0;
      if (consumedAt > 0) normalized.consumedAt = consumedAt;
      const pendingAt = Number(entry.pendingAt) || 0;
      if (pendingAt > 0) normalized.pendingAt = pendingAt;
      const dismissedAt = Number(entry.dismissedAt) || 0;
      if (dismissedAt > 0) normalized.dismissedAt = dismissedAt;
      result[sessionId] = normalized;
    }
    return { version: PROCESSED_VERSION, sessions: result };
  };

  /** 首次读取时把 dismissed / scan-consumed / scan-pending 三个旧文件合并进 processed.json。 */
  const migrateProcessed = () => {
    if (fs.existsSync(processedFile)) return;
    const sessions = {};
    const merge = (sessionId, patch) => {
      if (typeof sessionId !== 'string' || sessionId === '') return;
      sessions[sessionId] = { ...(sessions[sessionId] ?? {}), ...patch };
    };
    const dismissed = readJson(dismissedFile, {});
    for (const [sessionId, at] of Object.entries(dismissed ?? {})) {
      merge(sessionId, { dismissedAt: Number(at) || 0 });
    }
    const consumed = readJson(scanConsumedFile, {});
    for (const [sessionId, seq] of Object.entries(consumed ?? {})) {
      merge(sessionId, { seq: Number(seq) || 0, consumedAt: Date.now() });
    }
    const pending = readJson(scanPendingFile, {});
    for (const [sessionId, entry] of Object.entries(pending ?? {})) {
      const seq = Number(entry?.seq ?? entry ?? 0) || 0;
      const at = Number(entry?.at ?? 0) || Date.now();
      merge(sessionId, { seq, seqAt: at, pendingAt: at });
    }
    const hasLegacy =
      fs.existsSync(dismissedFile) ||
      fs.existsSync(scanConsumedFile) ||
      fs.existsSync(scanPendingFile);
    if (!hasLegacy) return;
    writeJsonAtomic(processedFile, { version: PROCESSED_VERSION, sessions });
    for (const legacy of [dismissedFile, scanConsumedFile, scanPendingFile]) {
      try {
        if (fs.existsSync(legacy)) fs.renameSync(legacy, `${legacy}.migrated`);
      } catch {
        /* 迁移失败时保留旧文件，下次再试 */
      }
    }
  };

  const readProcessed = () => {
    migrateProcessed();
    return normalizeProcessed(readJson(processedFile, { version: PROCESSED_VERSION, sessions: {} }));
  };

  const updateProcessed = (mutator) => {
    const current = readProcessed();
    const next = mutator(current) ?? current;
    writeJsonAtomic(processedFile, normalizeProcessed(next));
    return next;
  };

  const store = {
    dataDir,
    queueFile,
    dismissedFile,
    processedFile,
    configFile,
    undoFile,
    scanFile,
    scanCache: null,
    scanEpoch: 0,
    scanRefresh: null,

    /** 当前关键词配置；旧版默认值自动迁移，文件不存在或损坏时回退默认值。 */
    config() {
      const raw = readJson(configFile, null);
      if (raw === null) return normalizeConfig(DEFAULT_CONFIG);
      const normalized = normalizeConfig(raw);
      const version = Number(raw?.version ?? 0);
      if (version >= CONFIG_VERSION) return normalized;
      let keywords = normalized.keywords;
      if (version < 2) {
        const legacy = new Set(LEGACY_DEFAULT_KEYWORDS.map((word) => word.toLowerCase()));
        const custom = normalized.keywords.filter((word) => !legacy.has(word.toLowerCase()));
        keywords = [...DEFAULT_CONFIG.keywords, ...custom];
      }
      const legacyExcludes = new Set(LEGACY_DEFAULT_EXCLUDES.map((word) => word.toLowerCase()));
      const excludeKeywords = normalized.excludeKeywords.filter(
        (word) => !legacyExcludes.has(word.toLowerCase()),
      );
      const migrated = normalizeConfig({ keywords, excludeKeywords });
      writeJsonAtomic(configFile, { version: CONFIG_VERSION, ...migrated });
      return migrated;
    },

    /** 保存配置（字段级合并，只传一部分不会重置其它字段），并让下一次扫描丢弃旧结果。 */
    saveConfig(value) {
      const merged = { ...store.config(), ...(value ?? {}) };
      const next = normalizeConfig(merged);
      writeJsonAtomic(configFile, { version: CONFIG_VERSION, ...next });
      if (next.autoResume !== true) clearRestartState(store);
      return next;
    },

    /** 配置或忽略记录变化后，强制下一次扫描重新读会话。 */
    invalidateScan() {
      store.scanEpoch = (store.scanEpoch ?? 0) + 1;
      store.scanCache = null;
      store.scanRefresh = null;
      try {
        fs.rmSync(store.scanFile, { force: true });
      } catch {
        /* 缓存删除失败不阻塞主流程 */
      }
    },

    /** 读取按会话持久化的扫描缓存；文件损坏时 readJson 会先备份再回退。 */
    scanSessions() {
      const value = readJson(store.scanFile, { version: 1, sessions: {} });
      const sessions = value && typeof value.sessions === 'object' ? value.sessions : {};
      const result = {};
      for (const [sessionId, entry] of Object.entries(sessions)) {
        if (typeof sessionId !== 'string' || entry === null || typeof entry !== 'object') continue;
        if (!Number.isFinite(Number(entry.updatedAt))) continue;
        result[sessionId] = {
          updatedAt: Number(entry.updatedAt),
          at: Number(entry.at) || 0,
          item: entry.item ?? null,
        };
      }
      return result;
    },

    /** 批量保存扫描缓存，最多保留最近 200 个会话。 */
    saveScanSessions(sessions) {
      const entries = Object.entries(sessions ?? {})
        .filter(([sessionId, entry]) => typeof sessionId === 'string' && entry && typeof entry === 'object')
        .sort((left, right) => Number(right[1].at ?? 0) - Number(left[1].at ?? 0))
        .slice(0, 200);
      writeJsonAtomic(store.scanFile, {
        version: 1,
        sessions: Object.fromEntries(entries),
      });
    },

    /** 当前登记队列。 */
    queue() {
      try {
        return asQueue(readJson(queueFile, { version: 1, items: [] })).filter(
          (item) => item && typeof item.sessionId === 'string',
        );
      } catch {
        // 读视图失败按空列表处理（不写盘）；写路径用 readJsonForWrite 严格读取。
        return [];
      }
    },

    /** 新增：自动按会话更新；手动只在同一回合内更新，不同回合分别保留。 */
    add(entry) {
      const automatic = entry.origin === 'model';
      const entryTurn = automatic
        ? 0
        : Number(entry.anchor?.turn ?? 0) || Number(entry.anchor?.seq ?? 0) || 0;
      // 写前严格读：读不到就抛错，不能用空列表覆盖已有任务。
      const current = asQueue(readJsonForWrite(queueFile, { version: 1, items: [] }));
      const items = current.filter((item) => {
        if (item.sessionId !== entry.sessionId) return true;
        if ((item.origin === 'model') !== automatic) return true;
        if (automatic) return false;
        const itemTurn = Number(item.anchor?.turn ?? 0) || Number(item.anchor?.seq ?? 0) || 0;
        return itemTurn !== entryTurn;
      });
      items.unshift(entry);
      // 队列上限 200：防止模型/异常写入无限放大本地文件。
      writeJsonAtomic(queueFile, { version: 1, items: items.slice(0, 200) });
      return entry;
    },

    /** 按 id 删除登记。 */
    remove(ids) {
      const wanted = new Set(ids);
      const before = asQueue(readJsonForWrite(queueFile, { version: 1, items: [] }));
      const after = before.filter((item) => !wanted.has(item.id));
      if (after.length !== before.length) writeJsonAtomic(queueFile, { version: 1, items: after });
      return before.length - after.length;
    },

    /** 撤回历史：最多保留 100 步。 */
    undoHistory() {
      const value = readJson(undoFile, { version: 1, items: [] });
      return value && Array.isArray(value.items) ? value.items : [];
    },

    /** 当前可撤回步数。 */
    undoCount() {
      return store.undoHistory().length;
    },

    /** 记录一次忽略操作；单条与全部忽略各占一步。 */
    pushUndo(record) {
      const items = store.undoHistory();
      items.push({
        at: Date.now(),
        queue: Array.isArray(record?.queue) ? record.queue : [],
        dismissed: Array.isArray(record?.dismissed) ? record.dismissed : [],
      });
      while (items.length > 100) items.shift();
      writeJsonAtomic(undoFile, { version: 1, items });
      return items.length;
    },

    /** 取出最近一步撤回记录；没有时返回 null。 */
    popUndo() {
      const items = store.undoHistory();
      const record = items.pop();
      if (record === undefined) return null;
      writeJsonAtomic(undoFile, { version: 1, items });
      return record;
    },

    /** 把被删除的登记项按 id 去重后放回队列。 */
    restoreQueue(entries) {
      const wanted = (Array.isArray(entries) ? entries : []).filter(
        (entry) => entry && typeof entry.id === 'string' && typeof entry.sessionId === 'string',
      );
      if (wanted.length === 0) return 0;
      // 写路径必须用会抛错的读：宽松读在文件被锁时会返回 []，再把队列整体覆盖掉。
      const data = readJsonForWrite(queueFile, { version: 1, items: [] });
      const current = Array.isArray(data?.items) ? data.items : [];
      const ids = new Set(current.map((entry) => entry.id));
      const restored = wanted.filter((entry) => !ids.has(entry.id));
      if (restored.length === 0) return 0;
      writeJsonAtomic(queueFile, { version: 1, items: [...restored, ...current] });
      return restored.length;
    },

    /** 恢复忽略记录：previous 为空表示这次之前没有忽略记录。 */
    restoreDismissed(entries) {
      const list = Array.isArray(entries) ? entries : [];
      if (list.length === 0) return 0;
      let changed = 0;
      updateProcessed((current) => {
        for (const entry of list) {
          if (!entry || typeof entry.sessionId !== 'string') continue;
          const sessionId = entry.sessionId;
          if (!current.sessions[sessionId]) current.sessions[sessionId] = {};
          if (entry.previous === null || entry.previous === undefined) {
            if (current.sessions[sessionId].dismissedAt) {
              delete current.sessions[sessionId].dismissedAt;
              changed += 1;
            }
          } else {
            current.sessions[sessionId].dismissedAt = Number(entry.previous) || 0;
            changed += 1;
          }
        }
        return current;
      });
      return changed;
    },
    /** 会话 id -> 忽略时间（由 processed 表推导）。 */
    dismissed() {
      const processed = readProcessed();
      const result = {};
      for (const [sessionId, entry] of Object.entries(processed.sessions)) {
        if (Number(entry.dismissedAt) > 0) result[sessionId] = Number(entry.dismissedAt);
      }
      return result;
    },

    /** 会话 id -> 已续跑消费到的真实用户消息 seq（pending 不算）。 */
    scanConsumed() {
      const processed = readProcessed();
      const result = {};
      for (const [sessionId, entry] of Object.entries(processed.sessions)) {
        // 只有正式记账（consumedAt）才算已消费；失败放回的挂起项不抑制扫描。
        if (Number(entry.consumedAt) > 0 && !Number(entry.pendingAt)) result[sessionId] = Number(entry.seq);
      }
      return result;
    },

    /**
     * 记录某个会话已续跑到的用户消息 seq。
     * @param {string} sessionId - 会话 id。
     * @param {number} seq - 已消费的消息 seq。
     * @returns {number} 写入的 seq（0 表示未变）。
     */
    markScanConsumed(sessionId, seq) {
      if (typeof sessionId !== 'string' || sessionId === '') return 0;
      const next = Number(seq) || 0;
      if (next <= 0) return 0;
      const current = store.scanConsumed();
      if (Number(current[sessionId] ?? 0) >= next) return 0;
      updateProcessed((processed) => {
        const entry = processed.sessions[sessionId] ?? {};
        entry.seq = next;
        entry.seqAt = Date.now();
        entry.consumedAt = Date.now();
        delete entry.pendingAt;
        processed.sessions[sessionId] = entry;
        return processed;
      });
      return next;
    },

    /** 会话 id -> 已投递但尚未确认完成的用户消息 seq。 */
    scanPending() {
      const processed = readProcessed();
      const result = {};
      for (const [sessionId, entry] of Object.entries(processed.sessions)) {
        if (Number(entry.pendingAt) > 0) {
          result[sessionId] = { seq: Number(entry.seq) || 0, at: Number(entry.pendingAt) };
        }
      }
      return result;
    },

    /**
     * 续跑投递成功后先挂起：扫描时跳过，但不算已消费。
     * @param {string} sessionId - 会话 id。
     * @param {number} seq - 命中的用户消息 seq。
     * @returns {number} 挂起的 seq（0 表示未变）。
     */
    markScanPending(sessionId, seq) {
      if (typeof sessionId !== 'string' || sessionId === '') return 0;
      const next = Number(seq) || 0;
      if (next <= 0) return 0;
      const current = store.scanPending();
      const prev = Number(current[sessionId]?.seq ?? 0) || 0;
      if (prev >= next) return 0;
      updateProcessed((processed) => {
        const now = Date.now();
        const entry = processed.sessions[sessionId] ?? {};
        entry.seq = next;
        entry.seqAt = now;
        entry.pendingAt = now;
        processed.sessions[sessionId] = entry;
        return processed;
      });
      return next;
    },

    /**
     * 结算挂起的 scan 记账。
     * @param {string} sessionId - 会话 id。
     * @param {boolean} completed - 回合是否正常结束。
     * @returns {number} 结算的 seq（0 表示没有挂起项）。
     */
    settleScanPending(sessionId, completed) {
      if (typeof sessionId !== 'string' || sessionId === '') return 0;
      const pending = store.scanPending();
      const seq = Number(pending[sessionId]?.seq ?? 0) || 0;
      if (seq <= 0) return 0;
      updateProcessed((processed) => {
        const entry = processed.sessions[sessionId] ?? {};
        delete entry.pendingAt;
        if (completed) entry.consumedAt = Date.now();
        processed.sessions[sessionId] = entry;
        return processed;
      });
      return seq;
    },

    /**
     * 启动时清空挂起记录：跨进程后旧回合不会再有 turn/end。
     * @returns {number} 清掉的条数。
     */
    clearScanPending() {
      const pending = store.scanPending();
      const count = Object.keys(pending).length;
      if (count === 0) return 0;
      updateProcessed((processed) => {
        for (const entry of Object.values(processed.sessions)) delete entry.pendingAt;
        return processed;
      });
      return count;
    },

    /** 忽略某个扫描结果，直到该会话再次更新。 */
    dismiss(sessionId, at) {
      store.dismissMany([{ sessionId, at }]);
    },

    /**
     * 批量写忽略记录：一次读、一次写。
     * @param {{ sessionId: string, at?: number }[]} entries - 要忽略的会话及忽略时间。
     */
    dismissMany(entries) {
      if (!Array.isArray(entries) || entries.length === 0) return;
      updateProcessed((processed) => {
        for (const entry of entries) {
          if (!entry || typeof entry.sessionId !== 'string') continue;
          const session = processed.sessions[entry.sessionId] ?? {};
          session.dismissedAt = Number(entry.at) || Date.now();
          processed.sessions[entry.sessionId] = session;
        }
        return processed;
      });
    },

    /** 清掉某个会话的忽略记录（会话更新后自动失效，无需手动清理）。 */
    undismiss(sessionId) {
      const processed = readProcessed();
      if (!processed.sessions[sessionId]?.dismissedAt) return;
      updateProcessed((current) => {
        if (current.sessions[sessionId]) delete current.sessions[sessionId].dismissedAt;
        return current;
      });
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
export function regexListMatches(text, patterns) {
  const value = String(text ?? '').slice(0, REGEX_TEST_TEXT_LIMIT);
  if (value === '') return false;
  for (const source of Array.isArray(patterns) ? patterns : []) {
    if (typeof source !== 'string' || source === '') continue;
    if (!isSafeRegexSource(source)) continue;
    try {
      if (new RegExp(source, 'i').test(value)) return true;
    } catch {
      /* 忽略无效正则 */
    }
  }
  return false;
}

/**
 * 判断用户提供的正则是否「线性安全」：拒绝反向引用、前后顾与嵌套量词。
 * 只是启发式，目标是挡住 `(a+)+$` 这类灾难性回溯，不追求完整语法分析。
 * @param {unknown} source - 正则源码。
 * @returns {boolean} 是否可以安全执行。
 */
export function isSafeRegexSource(source) {
  if (typeof source !== 'string') return false;
  const value = source.trim();
  if (value === '' || value.length > CONFIG_WORD_LIMIT) return false;
  // 反向引用容易写出非线性匹配；环视（(?= (?! (?<= (?<!）本身不拦，
  // 默认排除规则里就用了 (?<!...)，只靠嵌套量词拦截兜底。
  if (/\\[1-9]/.test(value)) return false;
  // 同一个原子被连续无界量化（a*a*、.*.*）也会爆炸。
  if (/(.)[*+]\1[*+]/.test(value)) return false;

  const stack = [];
  let escaped = false;
  let inClass = false;
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (char === '\\') {
      escaped = true;
      continue;
    }
    if (inClass) {
      if (char === ']') inClass = false;
      continue;
    }
    if (char === '[') {
      inClass = true;
      continue;
    }
    if (char === '(') {
      // (?: 是非捕获组前缀，不算一个量词。
      if (value[index + 1] === '?') index += 2;
      stack.push({ quantified: false, alt: false });
      continue;
    }
    if (char === ')') {
      const group = stack.pop() ?? { quantified: false, alt: false };
      const quantified = /^(?:[+*?]|\{\d+(?:,\d*)?\})/.test(value.slice(index + 1));
      // 组内已经量化，或组内有分支（(a|a)* 这类重叠分支会指数回溯），再整体量化就拒绝。
      if (quantified && (group.quantified || group.alt)) return false;
      // 组内量词要向上传递，否则 ((a+))+$ 会绕过。
      if (stack.length > 0 && (group.quantified || quantified)) {
        stack[stack.length - 1].quantified = true;
      }
      continue;
    }
    if (char === '|') {
      if (stack.length > 0) stack[stack.length - 1].alt = true;
      continue;
    }
    if (char === '+' || char === '*' || char === '?') {
      if (stack.length > 0) stack[stack.length - 1].quantified = true;
      continue;
    }
    if (char === '{' && /^\{\d+(?:,\d*)?\}/.test(value.slice(index))) {
      if (stack.length > 0) stack[stack.length - 1].quantified = true;
      index = value.indexOf('}', index);
    }
  }
  return true;
}

function detectCandidate(summary, tail, turn, options) {
  const sessionId = summary?.sessionId;
  if (typeof sessionId !== 'string') return null;
  const ignoredAt = Number(options.dismissed?.[sessionId] ?? 0);
  if (ignoredAt > 0 && Number(summary.updatedAt ?? 0) <= ignoredAt) return null;

  const now = Number(options.now ?? Date.now());
  const window = Number(options.abnormalWindowMs);
  // 只有显式给出有限窗口时才按时间过滤；显式续跑单条（itemsForIds）不看窗口。
  const withinWindow = !Number.isFinite(window) || now - Number(summary.updatedAt ?? now) <= window;

  // 中断回合之后又出现了**真实用户**消息：说明用户已手动继续，不再重复列出。
  // 插件自己发的「重启中/续跑指令」不算，否则播报会把中断项永久吃掉。
  const promptedAfter =
    !turn.open &&
    turn.at > 0 &&
    Number(tail.lastRealUserAt ?? 0) > turn.at;

  if (summary.running !== true && !promptedAfter && withinWindow && isAbnormalTurn(turn)) {
    const detail =
      turn.message !== ''
        ? `异常中断：${turn.message}`
        : tail.lastAssistantText !== ''
          ? tail.lastAssistantText
          : '回合异常中断，未正常结束。';
    return {
      id: `abnormal:${sessionId}`,
      source: 'abnormal',
      kind: 'interrupted',
      sessionId,
      title: summaryTitle(summary),
      snippet: tailOf(detail),
      prompt: '',
      anchor: normalizeAnchor(options.anchor),
      updatedAt: Number(summary.updatedAt ?? options.now),
      running: false,
      cwd: typeof summary.cwd === 'string' ? summary.cwd : undefined,
    };
  }
  const realUserText = tail.lastRealUserText ?? '';
  const includes = Array.isArray(options.keywords) ? options.keywords : DEFAULT_KEYWORDS;
  const excludes = Array.isArray(options.excludeKeywords) ? options.excludeKeywords : [];
  if (
    realUserText !== '' &&
    !isAutoPrompt(realUserText) &&
    regexListMatches(realUserText, includes) &&
    !regexListMatches(realUserText, excludes)
  ) {
    return {
      id: `scan:${sessionId}`,
      source: 'scan',
      kind: 'auto',
      sessionId,
      title: summaryTitle(summary),
      snippet: snippetAround(realUserText, [...MARKER_PATTERNS, ...keywordPatterns(includes)]),
      prompt: '',
      anchor: normalizeAnchor(options.anchor),
      updatedAt: Number(summary.updatedAt ?? options.now),
      running: false,
      // 命中的真实用户消息 seq：续跑消费后据此跳过同一句话。
      userSeq: Number(tail.lastRealUserSeq ?? 0) || 0,
      cwd: typeof summary.cwd === 'string' ? summary.cwd : undefined,
    };
  }

  const assistantText = tail.turnAssistantText || tail.lastAssistantText || '';
  const assistantAt = Number(tail.lastAssistantAt ?? 0);
  const assistantSince = Number(options.assistantSince ?? 0);
  if (
    assistantText !== '' &&
    !isAutoPrompt(assistantText) &&
    // 不要求最后事件必须是 assistant/message：回合通常以 turn/end 收尾，
    // 只看「这条助手消息在最后一轮真实用户发言之后」即可。
    assistantAt >= assistantSince &&
    Number(tail.lastRealUserAt ?? 0) <= assistantAt &&
    regexListMatches(assistantText, includes) &&
    !regexListMatches(assistantText, excludes)
  ) {
    return {
      id: `scan:${sessionId}`,
      source: 'scan',
      kind: 'auto',
      sessionId,
      title: summaryTitle(summary),
      snippet: tailOf(assistantText),
      prompt: '',
      anchor: normalizeAnchor(options.anchor),
      updatedAt: Number(summary.updatedAt ?? options.now),
      running: false,
      userSeq: Number(tail.lastRealUserSeq ?? 0) || 0,
      cwd: typeof summary.cwd === 'string' ? summary.cwd : undefined,
    };
  }

  return null;
}

/** 判断文本里“重启”和“需要”的间隔，可由 DSH_PLANBOX_RESTART_GAP 覆盖（0–20，默认 10）。 */

/** 助手重启结论的自动收集窗口，可由 DSH_PLANBOX_RESTART_HOURS 覆盖（0 = 不限，默认 24 小时）。 */

/** 助手最后一条消息是否同时提到“重启”和“需要”（间隔内，排除反向说法）。 */

/**
 * 兜底扫描：找“最后一条真实用户消息在说等重启后继续”的会话。
 * 主路径是模型调用 planbox_defer 主动登记，扫描只负责兜底；助手明确说“DSH 重启：需要”也自动收。
 * @param {object} ctx - 宿主上下文（需要 sessionController）。
 * @param {ReturnType<typeof createStore>} store - 持久存储。
 * @param {{ refresh?: boolean, signal?: AbortSignal, now?: number }} [options] - 扫描选项。
 * @returns {Promise<{ items: object[], scannedAt: number, scanError?: string }>} 扫描结果。
 */
export async function scanCandidates(ctx, store, options = {}) {
  const now = typeof options.now === 'number' ? options.now : Date.now();
  const keywordConfig = store.config();
  if (!options.refresh && store.scanCache) {
    if (now - store.scanCache.at < SCAN_TTL_MS) {
      return store.scanCache.value;
    }
    // 过期缓存先返回，后台更新；面板打开不再等整轮扫描。
    if (store.scanRefresh === null) {
      store.scanRefresh = scanCandidates(ctx, store, {
        refresh: true,
        background: true,
        now: Date.now(),
      })
        .catch(() => null)
        .finally(() => {
          store.scanRefresh = null;
        });
    }
    return store.scanCache.value;
  }

  const epoch = store.scanEpoch ?? 0;
  const controller = withTimeout(options.signal, 20_000);
  const persisted = store.scanSessions();
  const nextSessions = { ...persisted };
  const liveSessionIds = new Set();
  const items = [];
  let scanError;
  let listedOk = false;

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
        const cached = persisted[summary.sessionId];
        const updatedAt = Number(summary.updatedAt ?? 0);
        if (
          options.refresh !== true &&
          updatedAt > 0 &&
          cached &&
          cached.updatedAt === updatedAt &&
          now - cached.at <= SCAN_PERSIST_TTL_MS
        ) {
          settled[index] = cached.item;
          continue;
        }
        try {
          const page = await ctx.sessionController.events(
            { address: { kind: 'session', sessionId: summary.sessionId }, maxMessages: 80 },
            controller,
          );
          const records = page?.records;
          const item = detectCandidate(
            summary,
            tailMessages(records),
            tailTurnState(records),
            {
              dismissed,
              now,
              anchor: anchorOf(records),
              abnormalWindowMs: options.abnormalWindowMs ?? abnormalWindowMs(),
              keywords: keywordConfig.keywords,
              excludeKeywords: keywordConfig.excludeKeywords,
              assistantSince: Number(options.assistantSince ?? bootStartedAt(PROCESS_BOOT_ID)),
            },
          );
          settled[index] = item;
          if (updatedAt > 0) {
            nextSessions[summary.sessionId] = { updatedAt, at: now, item: item ?? null };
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

  const dismissedNow = store.dismissed();
  const consumedNow = typeof store.scanConsumed === 'function' ? store.scanConsumed() : {};
  // 挂起超过 30 分钟视为超时：同进程内回合没结束也不能一直挡住扫描。
  const SCAN_PENDING_TTL_MS = 30 * 60 * 1000;
  const pendingRaw = typeof store.scanPending === 'function' ? store.scanPending() : {};
  const pendingNow = {};
  for (const [sessionId, entry] of Object.entries(pendingRaw)) {
    const seq = Number(entry?.seq ?? entry ?? 0) || 0;
    const at = Number(entry?.at ?? 0) || 0;
    if (seq <= 0) continue;
    if (at > 0 && now - at > SCAN_PENDING_TTL_MS) continue;
    pendingNow[sessionId] = seq;
  }
  const liveItems = items.filter((item) => {
    const ignoredAt = Number(dismissedNow[item.sessionId] ?? 0);
    if (ignoredAt > 0 && Number(item.updatedAt ?? 0) <= ignoredAt) return false;
    // 已续跑或已投递等待完成的同一句用户消息不再重复产出 scan 项。
    if (item?.source === 'scan' && Number(item.userSeq ?? 0) > 0) {
      const settled = Math.max(
        Number(consumedNow[item.sessionId] ?? 0),
        Number(pendingNow[item.sessionId] ?? 0),
      );
      return Number(item.userSeq) > settled;
    }
    return true;
  });
  const value = {
    items: liveItems,
    scannedAt: now,
    ...(scanError === undefined ? {} : { scanError }),
  };
  if ((store.scanEpoch ?? 0) === epoch) {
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
function turnOfItem(item) {
  return Number(item?.anchor?.turn ?? 0) || 0;
}

/** 统一任务类别：manual / auto / interrupted。 */
export function kindOf(item) {
  if (item?.kind === 'manual' || item?.kind === 'auto' || item?.kind === 'interrupted') {
    return item.kind;
  }
  if (item?.source === 'abnormal') return 'interrupted';
  if (item?.source === 'queue' && item?.origin !== 'model') return 'manual';
  return 'auto';
}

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
    .map((item) => ({ ...item, suggestion: suggestionFor(item) }));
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
  if (item.source === 'queue' && item.prompt) {
    const detail = snapshotText(item.snapshot);
    return (
      `${RESUME_PREFIX}DSH 已重启，请继续这个任务：${item.prompt}` +
      (detail === '' ? '' : `\n上次进度快照：\n${detail}`) +
      '\n（若任务已完成，请简短说明；不要重复已完成的部分。）' +
      '\n(DSH has restarted. Continue this task from where it stopped; if it is already done, say so briefly and do not redo completed work.)'
    );
  }
  if (item.source === 'abnormal') {
    // 异常中断的会话，直接发一句“继续”最自然；完整上下文本来就在会话里。
    return '继续 / continue';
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
      if (item.source === 'scan' && Number(item.userSeq ?? 0) > 0) {
        store.markScanPending(item.sessionId, item.userSeq);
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

    resumingSessions.add(item.sessionId);
    try {
      await sendPrompt(
        ctx.sessionController,
        {
          requestId: `planbox-${randomUUID()}`,
          sessionId: item.sessionId,
          mode: 'queue',
          content: [{ type: 'text', text: resumeText(item) }],
        },
        { timeoutMs: 45_000, signal: options.signal, label: 'resume' },
      );
      // 投递成功即消费记录：登记项删掉，扫描/异常项写忽略记录。不跟踪后续状态。
      if (item.source === 'queue') queueIds.push(item.id);
      else dismissedSessions.push({ sessionId: item.sessionId, at: item.updatedAt });
      // 投递成功只挂起：回合正常结束（turn/end completed）才正式记账；
      // 失败/中断会放开，任务还能重新被扫出来。
      if (item.source === 'scan' && Number(item.userSeq ?? 0) > 0) {
        store.markScanPending(item.sessionId, item.userSeq);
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
const BOOT_ID_KEY = Symbol.for('dsh-planbox-dyb:boot-id');
/** 从 `${pid}:${启动毫秒}` 取启动毫秒；无效返回 0。 */
export function bootStartedAt(bootId) {
  const ms = Number(String(bootId ?? '').split(':')[1]);
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

export const PROCESS_BOOT_ID =
  globalThis[BOOT_ID_KEY] ??
  (globalThis[BOOT_ID_KEY] = `${process.pid}:${Math.round(performance.timeOrigin)}`);

const AUTO_RUN_FILE = 'auto-run.json';
/** 自动续跑最多尝试次数（同一指纹）。 */
const AUTO_MAX_ATTEMPTS = 2;
/** 续跑后的冷却期：同一批任务靠 fingerprint 拦截，这里只防止刚续跑完又立刻连环重启。 */
const AUTO_SILENCE_MS = 60 * 1000;
/** 自动重启前的倒计时提示时长。 */
const AUTO_RESTART_NOTICE_MS = 60 * 1000;
/** 桥标记的存活时间：超过视为页面没接住，清掉重新计时。 */
const BRIDGE_STALE_MS = 5 * 60 * 1000;
/** 重启历史只保留最近 30 分钟，用于面板与排查；不再作为限次总闸。 */
const AUTO_RESTART_BUDGET_MS = 30 * 60 * 1000;

/**
 * 当前宿主是不是 DSH Desktop。
 * 桌面版的宿主由 Electron 主进程用 IPC + desktop-auth 启动，
 * 插件自己 spawn 出来的进程拿不到通道，不能当成有效宿主，只能请客户端走受控重启。
 * @returns {boolean} 是否运行在 Desktop。
 */
export function desktopHostDetected() {
  // 1) 部分版本会显式给出 profile 标记。
  if (typeof process.env.DSH_DESKTOP_PROFILE === 'string' && process.env.DSH_DESKTOP_PROFILE !== '') return true;
  // 2) Desktop 把安装目录指向 app.asar 内的 dsh 包，CLI 安装不会有这一段。
  if (/app\.asar/i.test(String(process.env.DSH_INSTALL_DIR ?? ''))) return true;
  // 4) Desktop 用自身可执行文件当 node 运行宿主。
  if (/DSH Desktop(?:\.exe)?$/i.test(String(process.env.DSH_NODE_EXECUTABLE ?? ''))) return true;
  // 注意：不能用 process.execPath 判断——DSH 的子进程里 execPath 同样是 DSH Desktop.exe，
  // 会把普通 node 脚本（含测试）误判成 Desktop。
  return false;
}

function autoRunPath(store) {
  return path.join(store.dataDir, AUTO_RUN_FILE);
}

function readAutoRun(store) {
  let value = null;
  try {
    value = readJson(autoRunPath(store), null);
  } catch (error) {
    // 状态文件被锁/被替换成目录时不能让整个插件加载失败：按空状态继续并告警。
    console.warn('[planbox-dyb] auto-run.json 读取失败，按空状态继续：', error?.message ?? error);
    value = null;
  }
  if (value === null || typeof value !== 'object') return {};
  // 旧版本用「授权 seq」记录额度：有记录说明当时已经占用过一次重启，
  // 迁移成 restartBudgetUsed，避免升级后的第一轮又立即重启。
  if (value.restartPermissionSeqs !== undefined) {
    if (value.restartBudgetUsed === undefined) {
      value.restartBudgetUsed =
        value.restartPermissionSeqs !== null &&
        typeof value.restartPermissionSeqs === 'object' &&
        Object.keys(value.restartPermissionSeqs).length > 0;
    }
    delete value.restartPermissionSeqs;
  }
  // 旧的每进程计数已废弃，顺手清掉，避免状态文件里留死字段。
  delete value.restartCount;
  delete value.restartCountBootId;
  return value;
}

function writeAutoRun(store, value) {
  try {
    writeJsonAtomic(autoRunPath(store), value);
  } catch {
    /* 锁文件写失败不阻塞 */
  }
}

/** 关闭自动继续时清掉倒计时/待重启状态，避免开关关闭后仍能“立即重启”。 */
function clearRestartState(store) {
  const state = readAutoRun(store);
  const hasPending =
    Number(state.restartAt ?? 0) > 0 ||
    (typeof state.requestedFingerprint === 'string' && state.requestedFingerprint !== '') ||
    (typeof state.pendingFingerprint === 'string' && state.pendingFingerprint !== '') ||
    state.restartBlocked === true;
  if (!hasPending) return;
  writeAutoRun(store, {
    ...state,
    restartAt: 0,
    requestedFingerprint: '',
    pendingFingerprint: '',
    restartBlocked: false,
  });
}

/**
 * 记录一次真实执行的自动重启，供窗口限次使用。
 * @param {object} state - 当前 auto-run 状态。
 * @param {string} fingerprint - 本次批次指纹。
 * @param {'desktop' | 'builtin' | 'supervisor'} [via] - 请求方式；写桥不等于真重启，要能回滚。
 * @param {number} [now] - 当前时间。
 * @returns {{at: number, fingerprint: string, via: string}[]} 新的重启记录。
 */
function pushAutoRestart(state, fingerprint, via = 'builtin', now = Date.now()) {
  const list = Array.isArray(state?.autoRestarts) ? state.autoRestarts : [];
  const kept = list.filter((entry) => Number.isFinite(Number(entry?.at)) && now - Number(entry.at) <= AUTO_RESTART_BUDGET_MS);
  return [...kept, { at: now, fingerprint: String(fingerprint ?? ''), via }];
}

let autoBootInFlight = null;
let tickInFlight = null;
let restartInFlight = false;

/**
 * 轮次结束后立刻补一次巡检：短延迟合并同一批状态事件，避免连续触发多次 tick。
 * @param {() => unknown} run - 立即执行的巡检函数。
 * @param {number} [delayMs] - 合并窗口。
 * @returns {{ schedule: () => void, cancel: () => void }} 调度器。
 */
export function createQuickTickScheduler(run, delayMs = 1_200, maxRetries = 2, retryMs = 1_500) {
  let timer = null;
  let retries = 0;
  const fire = () => {
    timer = null;
    let result;
    try {
      result = run();
    } catch {
      return;
    }
    Promise.resolve(result)
      .then((value) => {
        // 轮次刚结束时机可能还在 running：巡检会返回 busy，稍后重试。
        if (value?.action === 'busy' && retries < maxRetries) {
          retries += 1;
          timer = setTimeout(fire, retryMs);
          return;
        }
        retries = 0;
      })
      .catch(() => {
        retries = 0;
      });
  };
  return {
    schedule() {
      retries = 0;
      if (timer !== null) return;
      timer = setTimeout(fire, delayMs);
    },
    cancel() {
      if (timer === null) return;
      clearTimeout(timer);
      timer = null;
    },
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
  clearRestartWindow(store, state);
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
function clearRestartWindow(store, state) {
  abortRestartPrompt();
  const restartAt = Number(state?.restartAt ?? 0);
  const requested = typeof state?.requestedFingerprint === 'string' ? state.requestedFingerprint : '';
  const bridge = Number(state?.desktopBridge ?? 0);
  if (restartAt === 0 && requested === '' && bridge === 0) return;
  updateState(store, { restartAt: 0, requestedFingerprint: '', desktopBridge: 0 });
}

/**
 * 只有真实用户输入才算「继续对话」：注入上下文与插件自带前缀都不算。
 * @param {{type: string, data?: object}} event - 会话事件。
 * @returns {boolean} 是否真实用户消息。
 */
function isRealUserMessage(event) {
  const source = event?.data?.source;
  if (source !== undefined && isInjectedSource(source)) return false;
  const text = textOf(event?.data?.content);
  return text !== '' && !isAutoPrompt(text);
}

/**
 * 用户继续对话：重置本轮的一次性重启额度。
 * @param {object} store - 持久存储。
 * @returns {boolean} 是否真的重置了。
 */
export function resetRestartBudget(store) {
  const state = readAutoRun(store);
  if (state.restartBudgetUsed !== true) return false;
  updateState(store, { restartBudgetUsed: false });
  return true;
}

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
 * 自动链路（自动重启 / 自动续跑）只处理系统发现的「重启 / 中断」项：
 * 手动登记（origin=manual）与模型登记（origin=model）都留给用户自己审核，
 * 避免登记动作本身触发重启循环。
 * @param {object} item - 待续项。
 * @returns {boolean} 是否参与自动链路。
 */
export function autoEligible(item) {
  // 自动链路只处理系统扫描出来的任务；手动登记与模型登记都留给面板人工审核。
  if (item?.origin === 'manual' || item?.origin === 'model') return false;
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
  const carried = Array.isArray(current.restartItems) ? current.restartItems : [];
  if (carried.length === 0) return 0;
  const controller = ctx.get?.('sessionController');
  if (typeof controller?.prompt !== 'function') return 0;
  let resumed = 0;
  const failures = [];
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
      resumed += 1;
    } catch (error) {
      failures.push(String(error?.message ?? error));
    }
  }
  writeAutoRun(store, {
    ...readAutoRun(store),
    restartItems: [],
    ...(resumed > 0
      ? { status: 'done', resumed, ranAt: Date.now(), message: '' }
      : { message: `续跑提示发送失败：${failures[0] ?? 'unknown'}` }),
  });
  if (failures.length > 0) console.warn('[planbox-dyb] 续跑提示失败：', failures.join('；'));
  return resumed;
}

export async function autoResumeOnBoot(ctx, store, options = {}) {
  if (autoBootInFlight !== null) return autoBootInFlight;
  const run = autoResumeOnBootInner(ctx, store, options);
  autoBootInFlight = run;
  try {
    return await run;
  } finally {
    if (autoBootInFlight === run) autoBootInFlight = null;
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
    const allItems = Array.isArray(pending?.items) ? pending.items : [];
    // 自动链路默认只处理系统发现的「重启 / 中断」项；手动登记永远留给用户，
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
    // 这一批马上在本进程投递：撤掉可能已经挂上的倒计时和确认卡。
    // 否则续跑成功写回会把 restartAt 抹成 0，卡片却还挂着同一指纹，点「确认」就多重启一次。
    abortRestartPrompt();
    const result = await resume(ctx, store, { ids: resumable.map((item) => item.id), all: false });
    const failedItems = (result?.results ?? []).filter((entry) => entry.ok !== true);
    const resumedCount = Number(result?.resumed ?? 0);
    const now = Date.now();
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
        ackFingerprint: '',
        restartBlocked: false,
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
 * 会话是否空闲：没有运行中的会话，且最近活动已超过 idleMinutes。
 * @param {{ items?: object[] }} listed - 会话列表。
 * @param {number} now - 当前时间。
 * @param {number} idleMinutes - 空闲分钟数。
 * @returns {{ idle: boolean, reason: string }} 判定结果。
 */
export function idleState(listed, now, idleMinutes) {
  const items = Array.isArray(listed?.items) ? listed.items : [];
  if (items.some((summary) => summary?.running === true)) return { idle: false, reason: 'running' };
  const latest = items.reduce((max, summary) => Math.max(max, Number(summary?.updatedAt ?? 0)), 0);
  if (latest > 0 && now - latest < Math.max(0, idleMinutes) * 60_000) {
    return { idle: false, reason: 'recent' };
  }
  return { idle: true, reason: 'idle' };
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
 * 空闲巡检：有待续任务且空闲时请求重启（supervisor 优先，否则内置重启器）。
 * @param {object} ctx - 宿主上下文。
 * @param {ReturnType<typeof createStore>} store - 持久存储。
 * @param {object} [options] - 测试注入（now / listed / pending / spawnRelaunch / exit）。
 * @returns {Promise<{ action: string }>} 本轮动作。
 */
export async function autoRestartTick(ctx, store, options = {}) {
  if (tickInFlight !== null) return { action: 'busy' };
  const run = autoRestartTickInner(ctx, store, options);
  tickInFlight = run;
  try {
    const result = await run;
    try {
      // 巡检判定写进宿主日志，出问题时能直接看到每个 tick 的决定。
      console.log(`[planbox-dyb] tick ${JSON.stringify(result)}`);
    } catch {
      /* 日志失败不影响巡检 */
    }
    return result;
  } finally {
    if (tickInFlight === run) tickInFlight = null;
  }
}

async function autoRestartTickInner(ctx, store, options = {}) {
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
  if (autoBootInFlight !== null) return { action: 'boot-in-flight' };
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
    });
    // 后续的倒计时写入用的是同一份 state，这里同步更新，避免把扣掉的预算又写回去。
    state.desktopBridge = 0;
    state.autoRestarts = kept;
    state.restartBudgetUsed = false;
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
    if (queued.length === 0) return { action: 'silence' };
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
  if (idleState(listed, now, config.idleMinutes).idle !== true) {
    clearRestartWindow(store, state);
    return { action: 'busy' };
  }

  const pending = Object.hasOwn(options, 'pending')
    ? options.pending
    // 巡检必须拿最新扫描：refresh:false 在缓存过期时会返回旧值，导致「刚说的话」晚一轮才被收。
    : await collectPending(ctx, store, { refresh: true }).catch(() => null);
  const allItems = Array.isArray(pending?.items) ? pending.items : [];
  // 自动链路只处理扫描/中断项；手动与模型登记都留给面板审核。
  const items = allItems.filter((item) => autoEligible(item));
  if (items.length === 0) {
    // 重启前记录的任务优先兜底：不依赖本次扫描能否复现。
    const carriedResumed = await resumeCarriedSessions(ctx, store, state);
    if (carriedResumed > 0) {
      return { action: 'carried-resume', resumed: carriedResumed };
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
    clearRestartWindow(store, state);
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
    clearRestartWindow(store, state);
    return { action: 'no-resumable' };
  }

  const fingerprint = pendingFingerprint(safe);
  // await 期间启动续跑/确认卡可能已写过状态；后续判定用最新快照。
  state = readAutoRun(store);
  if (state.ackFingerprint === fingerprint) {
    clearRestartWindow(store, state);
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
    clearRestartWindow(store, state);
    return { action: 'failed-limit' };
  }
  // 同一批任务连续失败两次后不再自动重启，交给用户手动处理。
  if (
    state.lastFailure !== null &&
    typeof state.lastFailure === 'object' &&
    state.lastFailure.fingerprint === fingerprint &&
    Number(state.attempts ?? 0) >= AUTO_MAX_ATTEMPTS
  ) {
    clearRestartWindow(store, state);
    return { action: 'failed-limit' };
  }

  // 每轮用户发言最多自动重启一次：用户继续对话时由 session/event 监听重置。
  const alreadyArmed =
    Number(state.restartAt ?? 0) > 0 && state.requestedFingerprint === fingerprint;
  if (!alreadyArmed && state.restartBudgetUsed === true) {
    clearRestartWindow(store, readAutoRun(store));
    return { action: 'user-limit' };
  }
  const exit = options.exit ?? ctx.get?.('appExit');
  // 不再有窗口限次/每进程限次：只保留「每轮用户发言最多一次」的用户级预算。
  // 桌面版不看 appExit：到点后交给客户端调 dshDesktop.restartHarness()。
  if (!desktopHostDetected() && typeof exit !== 'function') {
    clearRestartWindow(store, state);
    writeAutoRun(store, { ...state, restartBlocked: true });
    return { action: 'no-exit' };
  }

  const noticeMs = Number.isFinite(Number(options.noticeMs))
    ? Math.max(0, Number(options.noticeMs))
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
        clearRestartWindow(store, latest);
        return { action: 'already-handled' };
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
        restartBlocked: false,
        restartItems: (Array.isArray(safe) ? safe : []).map((item) => ({
          sessionId: item.sessionId,
          source: item.source,
        })),
        // 本轮用户发言的重启额度已用掉：再要重启需用户继续说一句话。
        restartBudgetUsed: true,
      });
      armRestartPrompt(ctx, store, fingerprint, safe, { ...options, items: safe });
      scheduleRestartDeadline(ctx, store, { ...options, items: safe, fingerprint }, deadline);
      return { action: 'countdown', restartAt: deadline, seconds: Math.ceil(noticeMs / 1000) };
    }
    if (now < restartAt) {
      return { action: 'countdown', restartAt, seconds: Math.ceil((restartAt - now) / 1000) };
    }
  }

  abortRestartPrompt();
  // 同理：到点执行时也用最新状态，别把 await 期间写下的失败记录/尝试次数抹掉。
  return performAutoRestart(ctx, store, readAutoRun(store), {
    ...options,
    fingerprint,
    items: safe,
  });
}

/** 当前挂着的那张重启确认卡（同一批只挂一张）。 */
let restartPrompt = null;
/** 倒计时到点的宿主定时器；事件驱动模式下没有周期巡检，必须自己唤醒。 */
let restartDeadlineTimer = null;
/** 桌面桥看门狗：页面超过 90 秒没接住就清桥并退还额度，避免永久 pending。 */
let bridgeWatchdogTimer = null;

/**
 * 给刚写的桌面桥挂一个看门狗。
 * @param {object} store - 持久存储。
 * @param {number} bridgeAt - 本次桥标记。
 * @returns {void}
 */
function scheduleBridgeWatchdog(store, bridgeAt) {
  if (bridgeWatchdogTimer !== null) clearTimeout(bridgeWatchdogTimer);
  bridgeWatchdogTimer = setTimeout(() => {
    bridgeWatchdogTimer = null;
    const state = readAutoRun(store);
    if (Number(state.desktopBridge ?? 0) !== Number(bridgeAt)) return;
    writeAutoRun(store, {
      ...state,
      desktopBridge: 0,
      // 这次重启没发生：退还额度，用户下一句话还能再试。
      restartBudgetUsed: false,
      status: 'error',
      ranAt: Date.now(),
      message: '桌面端没有接住重启请求（窗口可能被隐藏或定时器被节流），请手动重启一次。 / Desktop did not handle the restart request; please restart manually.',
    });
    console.warn('[planbox-dyb] 桌面桥未被接住，已清掉标记并退还本轮额度');
  }, 90_000);
  bridgeWatchdogTimer.unref?.();
}

/**
 * 插件卸载/热重载时释放模块级定时器与挂起卡片，避免旧实例继续用旧 ctx 触发重启。
 * @returns {void}
 */
export function disposeAutoRestartState() {
  if (restartDeadlineTimer !== null) {
    clearTimeout(restartDeadlineTimer);
    restartDeadlineTimer = null;
  }
  if (bridgeWatchdogTimer !== null) {
    clearTimeout(bridgeWatchdogTimer);
    bridgeWatchdogTimer = null;
  }
  abortRestartPrompt();
}

/** 撤掉确认卡：倒计时被取消、新轮次开始、或已经到点执行时调用。 */
function abortRestartPrompt() {  if (restartPrompt === null) return;
  try {
    restartPrompt.controller?.abort();
  } catch {
    /* 撤销失败不影响主流程 */
  }
  restartPrompt = null;
}

/** 倒计时到点后唤醒一次巡检；restartAt 已被取消/改写时自动作废。 */
/**
 * 插件重载后按持久状态恢复倒计时。
 * 未到点重挂定时器；已到点补一次巡检；没有倒计时却留着已消费授权则退还。
 * @param {object} store - 持久存储。
 * @param {{scheduleDeadline?: (at: number) => void, scheduleTick?: () => void, now?: number}} [hooks] - 调度钩子。
 * @returns {'rescheduled' | 'expired' | 'refunded' | 'idle'} 恢复结果。
 */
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

function scheduleRestartDeadline(ctx, store, options, deadline) {
  if (restartDeadlineTimer !== null) clearTimeout(restartDeadlineTimer);
  const delay = Math.max(0, Number(deadline) - Date.now()) + 50;
  restartDeadlineTimer = setTimeout(() => {
    restartDeadlineTimer = null;
    const state = readAutoRun(store);
    if (Number(state.restartAt ?? 0) !== Number(deadline)) return;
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
  restartDeadlineTimer.unref?.();
}

/**
 * 倒计时开始的同时挂一张确认卡（不阻塞倒计时）：
 * 确认 → 立刻重启；取消 → 压住这一批；不选 → 到点照常重启。
 * @param {object} ctx - 宿主上下文。
 * @param {ReturnType<typeof createStore>} store - 持久存储。
 * @param {string} fingerprint - 这一批任务的指纹。
 * @param {object[]} items - 可续跑条目。
 */
function armRestartPrompt(ctx, store, fingerprint, items, options = {}) {
  if (fingerprint === '') return;
  if (restartPrompt !== null && restartPrompt.fingerprint === fingerprint) return;
  const agents = ctx.get?.('agents');
  const questions = ctx.get?.('userQuestions');
  if (typeof agents?.get !== 'function' || typeof questions?.ask !== 'function') return;
  let agent;
  for (const item of items) {
    const candidate = agents.get(item?.sessionId);
    if (candidate !== undefined) {
      agent = candidate;
      break;
    }
  }
  if (agent === undefined) return;

  abortRestartPrompt();
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  restartPrompt = { fingerprint, controller };
  const minutes = Math.round(AUTO_RESTART_NOTICE_MS / 60_000);
  questions
    .ask({
      questions: [
        {
          id: 'planbox-restart',
          header: '计划任务 / PlanBox',
          // 宿主不知道界面语言：这里中英并列，避免 EN 用户只看到中文。
          question:
            `将在 ${minutes} 分钟后自动重启 DSH（${items.length} 条待续任务）。现在重启，还是取消这一次？\n` +
            `DSH will restart automatically in ${minutes} minute(s) (${items.length} pending). Restart now, or defer this batch?`,
          options: [
            { label: '确认 / Confirm', description: '立即重启并在启动后自动续跑 / Restart now and resume after boot' },
            { label: '取消 / Cancel', description: '这次不重启，任务保留 / Skip this batch, keep the tasks' },
          ],
        },
      ],
      agent,
      ...(controller === null ? {} : { signal: controller.signal }),
    })
    .then((answer) => {
      if (restartPrompt === null || restartPrompt.fingerprint !== fingerprint) return;
      const picked = answer?.answers?.find((entry) => entry?.id === 'planbox-restart')?.selected ?? [];
      if (picked.includes('确认') || picked.includes('确认 / Confirm')) {
        abortRestartPrompt();
        // 卡片可能挂了一段时间：只在「这批仍待重启」时才执行，避免续跑已经把任务处理掉后再重启一次。
        const latest = readAutoRun(store);
        if (latest.requestedFingerprint !== fingerprint || Number(latest.restartAt ?? 0) <= 0) {
          clearRestartWindow(store, latest);
          return;
        }
        void performAutoRestart(ctx, store, latest, { ...options, fingerprint });
        return;
      }
      if (picked.includes('取消') || picked.includes('取消 / Cancel') || picked.includes('暂缓') || picked.includes('暂缓 / Defer')) {
        abortRestartPrompt();
        const current = readAutoRun(store);
        writeAutoRun(store, {
          ...current,
          restartAt: 0,
          requestedFingerprint: '',
          ackFingerprint: fingerprint,
        });
      }
    })
    .catch(() => {
      /* 无人回答 / 已撤销：交给倒计时自己走完 */
    })
    .finally(() => {
      if (restartPrompt !== null && restartPrompt.fingerprint === fingerprint) restartPrompt = null;
    });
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
async function performAutoRestart(ctx, store, state, options = {}) {
  if (restartInFlight) return { action: 'restart-in-flight' };
  restartInFlight = true;
  try {
    return await performAutoRestartInner(ctx, store, state, options);
  } finally {
    restartInFlight = false;
  }
}

async function performAutoRestartInner(ctx, store, state, options = {}) {
  const fingerprint = String(options.fingerprint ?? '');
  // 重启前在目标会话里留一句提示，方便在会话里看出「这次重启是自动继续触发的」。
  const announceItems =
    Array.isArray(options.items) && options.items.length > 0
      ? options.items
      : Array.isArray(state.restartItems)
        ? state.restartItems
        : [];
  // 中断会话不能再被播报「重启中」：那会起一个回合，把 interrupted 尾巴改写成 aborted，
  // 重启后既扫不到也续跑不了。中断项靠 boot 的「继续」恢复。
  await announceRestarting(
    ctx,
    announceItems.filter((item) => item?.source !== 'abnormal'),
  );
  // 桌面版：不 spawn、不 exit，只留下标记，等客户端（有 dshDesktop 桥）执行受控重启。
  if (desktopHostDetected()) {
    const bridgeAt = Date.now();
    writeAutoRun(store, {
      ...state,
      restartAt: 0,
      requestedFingerprint: '',
      desktopBridge: bridgeAt,
      restartBlocked: false,
      autoRestarts: pushAutoRestart(state, fingerprint, 'desktop'),
    });
    // 看门狗：页面若没接住（窗口隐藏/定时器被节流/桥异常），不要永久停在 pending。
    scheduleBridgeWatchdog(store, bridgeAt);
    return { action: 'desktop-bridge', fingerprint };
  }
  const supervisor = process.env.DSH_PLANBOX_SUPERVISOR === '1';
  const exit = options.exit ?? ctx.get?.('appExit');
  if (typeof exit !== 'function') {
    writeAutoRun(store, { ...state, restartBlocked: true });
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
    autoRestarts: pushAutoRestart(state, fingerprint, supervisor ? 'supervisor' : 'builtin'),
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
    title: title === '' ? '计划任务' : title,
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
      path: '/api/planbox/config',
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        try {
          if (request.method === 'GET') {
            return json(200, {
              ok: true,
              config: store.config(),
              defaults: DEFAULT_CONFIG,
            });
          }
          const body = await request.json().catch(() => ({}));
          const previous = store.config();
          // 字段级合并：只改开关不会清空关键词，反之亦然。
          const patch = {};
          for (const key of ['autoResume', 'idleMinutes', 'injectPolicy', 'keywords', 'excludeKeywords']) {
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
          if (patch.autoResume === false) clearRestartWindow(store, readAutoRun(store));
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
      path: '/api/planbox/locate',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: async (request) => {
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
      fetch: async () => {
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
            pendingRestart: typeof auto.pendingFingerprint === 'string' && auto.pendingFingerprint !== '',
            bridgeReady: Number(auto.desktopBridge ?? 0) > 0,
            bootId: PROCESS_BOOT_ID,
          });
        } catch (error) {
          return json(500, { ok: false, message: String(error?.message ?? error) });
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
        try {
          const body = await request.json().catch(() => ({}));
          const action = body?.action === 'cancel' ? 'cancel' : body?.action === 'now' ? 'now' : '';
          if (action === '') return json(400, { ok: false, message: 'action 必须是 now 或 cancel / action must be now or cancel' });
          const state = readAutoRun(store);
          if (action === 'cancel') {
            // 取消只压住「这一批」：清倒计时并把指纹记进 ack，避免下一次巡检又弹；
            // 总开关保持开启，用户不必再去手动打开。
            const armed = String(state.requestedFingerprint ?? '');
            writeAutoRun(store, {
              ...state,
              restartAt: 0,
              requestedFingerprint: '',
              desktopBridge: 0,
              ackFingerprint: armed !== '' ? armed : String(state.ackFingerprint ?? ''),
            });
            return json(200, { ok: true, action: 'cancel', autoResume: store.config().autoResume === true });
          }
          if (store.config().autoResume !== true) {
            return json(409, { ok: false, message: '自动继续已关闭，不能重启 / Auto-continue is off; restart refused' });
          }
          if (restartInFlight) {
            return json(409, { ok: false, message: '已有重启正在执行 / A restart is already in progress' });
          }
          if (Number(state.restartAt ?? 0) === 0) {
            return json(409, { ok: false, message: '当前没有待执行的重启 / No pending restart' });
          }
          const fingerprint = String(state.requestedFingerprint ?? '');
          restartInFlight = true;
          setTimeout(() => {
            // 30ms 等待期间用户可能已取消：执行前重读，仍指向同一批才继续。
            const latest = readAutoRun(store);
            const stillArmed =
              Number(latest.restartAt ?? 0) > 0 &&
              String(latest.requestedFingerprint ?? '') === fingerprint;
            if (!stillArmed) {
              restartInFlight = false;
              return;
            }
            void performAutoRestartInner(ctx, store, latest, { fingerprint }).finally(() => {
              restartInFlight = false;
            });
          }, 30);
          return json(200, { ok: true, action: 'now', desktop: desktopHostDetected() });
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
      path: '/api/planbox/dismiss',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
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
      fetch: async () => {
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
  };
}

function sessionIdOf(exec) {
  return exec?.agent?.session?.id ?? exec?.agent?.id ?? exec?.agent?.sessionId ?? '';
}

const OUTPUT_BASE = { type: 'object', additionalProperties: false };

/**
 * 模型可调用的两个工具：登记与查看。恢复只走侧栏 UI。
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
      '重启后侧栏“计划任务”会列出来，由用户审核后决定继续或忽略。 ' +
      'Main path for plan tasks: before ending a turn, register work that needs a DSH restart to take effect, verify, or continue; ' +
      'include a title, resume instructions, and the optional nextSteps / filesTouched / verifyCommand snapshot.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        title: { type: 'string', description: '任务名，用于面板显示（不超过 120 字） / Task title shown in the panel (≤120 chars)' },
        prompt: { type: 'string', maxLength: 4000, description: '重启后给模型的续跑说明：上次进度、下一步（≤4000 字） / Resume instructions for the model: progress so far and next steps (≤4000 chars)' },
        nextSteps: {
          type: 'array',
          items: { type: 'string' },
          description: '重启后要做的下一步，按顺序，最多 12 条（例如「补 client.js 的样式」「重跑 host.test.mjs」） / Next steps after restart, in order (max 12)',
        },
        filesTouched: {
          type: 'array',
          items: { type: 'string' },
          description: '这次改动涉及的仓库内相对路径，最多 20 个 / Repo-relative paths touched by this change (max 20)',
        },
        verifyCommand: {
          type: 'string',
          description: '改完后验证用的命令，例如 node test/host.test.mjs / Verification command, e.g. node test/host.test.mjs',
        },
        lastFailedCommand: {
          type: 'string',
          description: '上次失败的命令；没有就留空 / Last failed command, or empty',
        },
        note: { type: 'string', maxLength: 2000, description: '可选备注，仅内部参考（≤2000 字） / Optional note, internal use only (≤2000 chars)' },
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
      let anchor = null;
      if (sessionId !== '') {
        try {
          const page = await ctx.sessionController.events(
            { address: { kind: 'session', sessionId }, maxMessages: 30 },
            withTimeout(undefined, 8_000),
          );
          anchor = anchorOf(page?.records);
        } catch {
          /* 读不到就不带锚点 */
        }
      }
      const entry = deferTask(store, {
        sessionId,
        title: args?.title,
        prompt: args?.prompt,
        nextSteps: args?.nextSteps,
        filesTouched: args?.filesTouched,
        verifyCommand: args?.verifyCommand,
        lastFailedCommand: args?.lastFailedCommand,
        note: args?.note,
        origin: 'model',
        anchor,
      });
      return { ok: true, id: entry.id, title: entry.title, pending: store.queue().length };
    },
  };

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
  return [deferTool, listTool];
}

/**
 * 插件入口。
 * @param {object} ctx - 宿主上下文。
 */
export function apply(ctx) {
      const store = createStore({ dataDir: process.env.DSH_PLANBOX_DIR?.trim() || undefined });
  // 上一轮由桥发起的重启标记必须在新进程启动时清掉，否则新页面一读到就会再重启一次。
  clearStaleBridge(store);
  // 轮次开始立即撤倒计时；真实用户回合结束立即补一次巡检，不依赖周期。
  let runTickNow = null;
  const quickTick = createQuickTickScheduler(() => runTickNow?.());
  // 路由（登记任务、改开关）通过它请求一次巡检，不再依赖周期轮询。
  store.scheduleTick = () => quickTick.schedule();
  // 每个会话「这一回合是否有真人发言」：只有真人回合结束才巡检一次。
  const realTurns = new Set();
  // 插件在同一进程内被重载（安装新构建、热重载）时，内存里的倒计时会丢：
  // 按持久状态恢复——未到点就重挂定时器，已到点就立刻补一次巡检。
  const restored = restorePendingRestart(store, {
    scheduleDeadline: (at) => scheduleRestartDeadline(ctx, store, {}, at),
    scheduleTick: () => quickTick.schedule(),
  });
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
    ctx.effect(
      () =>
        ctx.on('api-session/status', (_sessionId, running) => {
          console.log(`[planbox-dyb] session status running=${String(running)}`);
          if (running !== true) {
            // 本轮结束：稍等片刻让状态落盘/事件稳定，然后立刻判断是否需要重启。
            quickTick.schedule();
            return;
          }
          if (cancelCountdownForActivity(store)) {
            console.log('[planbox-dyb] 新轮次开始，撤掉倒计时');
          }
        }),
      'planbox: cancel countdown on new turn',
    );
    // api-session/status 只在 Agent 启动时报 true，轮次结束不一定报 false；
    // 直接订阅会话事件流的 turn/end，轮次一结束就补一次巡检。
    // 老宿主（如 0.2.2-rc.x）可能没有 session/event：注册失败不能拖垮整个插件。
    try {
      ctx.effect(
        () =>
        ctx.on('session/event', (session, event) => {
          const sessionId = typeof session?.id === 'string' ? session.id : '';
          if (event?.type === 'user/message') {
            // 用户继续对话：刷新本轮的一次性重启额度，并记下这一回合有真人发言。
            if (isRealUserMessage(event)) {
              realTurns.add(sessionId);
              if (resetRestartBudget(store)) {
                console.log('[planbox-dyb] 用户继续对话，重置重启额度');
              }
            }
            return;
          }
          if (event?.type !== 'turn/end') return;
          // 结算挂起的 scan 记账：正常结束才算已消费，失败/中断则放回可扫描。
          if (sessionId !== '' && typeof store.settleScanPending === 'function') {
            store.settleScanPending(sessionId, event?.data?.reason?.kind === 'completed');
          }
          // 只在本回合有真实用户发言时巡检一次；插件续跑回合不触发，避免自我循环。
          if (sessionId === '' || realTurns.delete(sessionId)) quickTick.schedule();
        }),
        'planbox: tick after turn end',
      );
    } catch (error) {
      console.warn(
        '[planbox-dyb] 当前宿主不支持 session/event，退化为每 60 秒兜底巡检：',
        error?.message ?? error,
      );
      // 旧宿主没有轮次事件：保留一个低频兜底，避免只剩启动/操作触发。
      try {
        ctx.effect(() => {
          const timer = setInterval(() => quickTick.schedule(), 60_000);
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
            '在结束本轮前调用 planbox_defer 登记（标题 + 续跑说明：做到哪、重启后做什么），' +
            '并尽量填 nextSteps / filesTouched / verifyCommand，让重启后能直接接上；' +
            '不要只在回复里让用户“重启后继续”。',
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
    const run = async () => {
      try {
        const result = await autoRestartTick(ctx, store);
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
      if (bootTimer !== null) clearTimeout(bootTimer);
      if (bootRetryTimer !== null) clearTimeout(bootRetryTimer);
      disposeAutoRestartState();
    };
  }, 'planbox: auto-restart');

  console.log(`[planbox-dyb] host=${desktopHostDetected() ? 'desktop' : 'cli'}`);
  console.log('[planbox-dyb] ready');
}

// HMR: 本目录已加入 hmr.root，保存后自动热重载。
