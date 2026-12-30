/**
 * 会话扫描：尾部消息、锚点、异常判定、候选检测。
 * 从 index.js 拆出；store 相关编排仍留在 index。
 */

import { MARKER_PATTERNS, isAutoPrompt, isInjectedSource, isPlanBoxNotice, textOf } from './messages.js';
import { keywordPatterns, snippetAround, summaryTitle, tailOf } from './summarize.js';

export const ASSISTANT_MATCH_TAIL = Number.POSITIVE_INFINITY;

export const CONFIG_WORD_LIMIT = 120;

const DEFAULT_ABNORMAL_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/** 会话停在 running=true 且长时间没有任何新事件时，按疑似卡住处理（默认 30 分钟）。 */
const DEFAULT_STALE_RUNNING_MS = 30 * 60 * 1000;

export const DEFAULT_EXCLUDE_KEYWORDS = Object.freeze([
  '(?:不需要|不用|不必|无需|先别|(?<![区分个特性能级类识告派])别)(?:重启|继续|验证|复验|检查|测试)',
  '(?:不需要|不用|不必|无需|先别|暂不|暂时不|先不)[^。；\\n]{0,8}(?:重启|继续|验证|复验|检查|测试)',
  '(?:重启|继续|验证)[^。；\\n]{0,6}(?:不必要|不是必须|可以不做|不用做|不需要|无需)',
  // 触发词前后 3 字内出现否定词时不登记，避免“没有等待重启后执行，继续……”被当成待办。
  '(?:没有|没|无|未|不|(?<![区分个特性能级类识告派])别|勿|莫)[^。；\\n]{0,3}(?:重启|重新启动|继续|验证|复验|检查|测试|核对)',
  '(?:重启|重新启动|继续|验证|复验|检查|测试|核对)[^。；\\n]{0,3}(?:没有|没|无|未|不|(?<![区分个特性能级类识告派])别|勿|莫)',
  '(?:no need to|do not|don\'t|without)\\s+(?:restart|resume|continue|verify)',
  '(?:no|not|never)[^\\n.]{0,20}(?:need|necessary)[^\\n.]{0,20}(?:restart|relaunch)',
  '(?:restart|relaunch)[^\\n.]{0,20}(?:not needed|unnecessary)',
]);

export const DEFAULT_KEYWORDS = Object.freeze([
  // 中文动作词；限定在同一句内，避免跨句拼接。
  '重启后?[^。；\\n]{0,6}(?:继续|验证|复验|检查|测试|核对)',
  // 状态行简写：「重启：需要」「重启：需要验证」。
  '重启[：:]\\s*需要(?:\\s*(?:验证|继续|复验|检查|测试|核对)|[。.!！?？\\s]|$)',
  // 状态行简写：「重启：是（…）」（允许 markdown 的 ** 包裹）。
  '重启[\\s*]*[：:]\\s*是(?=[（(。.，,、\\s]|$)',
  // 「必须改完后重启 / 记得完成后重启 / 需（要）重启」。
  '(?:(?:需|必须|记得|别忘了)[^。；\\n]{0,10}(?:重启|重新启动))',
  '(?:resume|continue) after restart',
  // 英文常见说法：restart needed / restart required / needs a restart。
  '(?:(?:restart|relaunch)[^\\n.]{0,20}(?:needed|required)|needs? (?:a )?restart)',
]);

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

export function regexListMatches(text, patterns) {
  const value = String(text ?? '');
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

export function normalizeAnchor(value) {
  if (value === null || typeof value !== 'object') return null;
  const turn = Number(value.turn ?? 0) || 0;
  const seq = Number(value.seq ?? 0) || 0;
  const at = Number(value.at ?? 0) || 0;
  const messageId = typeof value.messageId === 'string' ? value.messageId : '';
  if (turn === 0 && seq === 0 && at === 0) return null;
  return { turn, seq, at, messageId, kind: value.kind === 'turn' ? 'turn' : 'user' };
}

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

export function isHiddenSeq(seq, ranges) {
  const value = Number(seq) || 0;
  if (value <= 0) return false;
  return ranges.some((range) => value >= range.start && value <= range.end);
}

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
  // 从最新的助手消息往前累积 turnAssistantText；遇到自动续跑/倒计时提示/PlanBox 提示就截断：
  // 重启前的助手回复（例如已消费的触发句）不能带进重启后的回合再次扫描。
  // 但回合内的注入上下文（time-context / runtime-context 等）不截断：长回合里多条助手消息之间
  // 常夹着这些注入，它们不代表新回合。
  let assistantClosed = false;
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
      if (isAutoPrompt(text) || isPlanBoxNotice(text)) {
        assistantClosed = true;
      }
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
      if (!assistantClosed && assistantText !== '') {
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
 * 事件页里最新一条事件的时间（用于 running 超时判定）。
 * 只看事件记录本身，不受尾部消息只认 user/assistant 的限制。
 * @param {readonly unknown[]} records - sessionController.events() 返回的记录。
 * @returns {number} 毫秒；没有可用时间时为 0。
 */
export function latestEventTime(records) {
  if (!Array.isArray(records)) return 0;
  const ranges = rewindRanges(records);
  let latest = 0;
  for (const record of records) {
    const event = record && typeof record === 'object' && record.type === 'event' ? record.event : null;
    if (!event) continue;
    if (isHiddenSeq(Number(event.seq ?? record.seq ?? 0), ranges)) continue;
    const at = Number(event.time ?? record.time ?? 0) || 0;
    if (at > latest) latest = at;
  }
  return latest;
}

export function tailTurnState(records) {
  const result = { kind: 'none', cause: '', open: false, message: '', at: 0, turn: 0 };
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
      result.turn = Number(event.data?.turn ?? 0) || 0;
      // aborted 的子原因（user/parent/disposed/legacy/hook）：宿主销毁/重启/插件重放是 disposed，
      // 用户主动停止是 user。只把这层子原因带出来，具体是否算异常交给 isAbnormalTurn 判断。
      result.cause = typeof reason.reason?.kind === 'string' ? reason.reason.kind : '';
      result.open = false;
      result.message = String(reason.error?.message ?? reason.message ?? '');
      result.at = Number(event.time ?? record.time ?? 0) || 0;
      return result;
    }
    if (event.type === 'turn/start') {
      result.kind = 'open';
      result.cause = '';
      result.open = true;
      result.at = Number(event.time ?? record.time ?? 0) || 0;
      result.turn = Number(event.data?.turn ?? 0) || 0;
      return result;
    }
  }
  return result;
}

export function isAbnormalTurn(turn) {
  if (!turn) return false;
  if (turn.open || turn.kind === 'error' || turn.kind === 'interrupted') return true;
  // DSH 在宿主销毁/重启/插件重放时会用 turn/end {kind:'aborted', reason:{kind:'disposed'}}
  // 结束进行中的回合（与 DSH 官方 dsh-session-auto-resume 的「interrupted」判定一致）；
  // 用户主动停止是 aborted + user，不应算作异常中断。
  return turn.kind === 'aborted' && turn.cause === 'disposed';
}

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
 * running 超时判定的阈值（毫秒）。`DSH_PLANBOX_STALE_RUNNING_MINUTES` 可覆盖：
 * 正数为分钟数；`0` 表示关闭超时判定；非法值退回默认 30 分钟。
 * @returns {number} 毫秒；0 表示关闭。
 */
export function staleRunningMs() {
  const raw = process.env.DSH_PLANBOX_STALE_RUNNING_MINUTES;
  if (raw === undefined || raw.trim() === '') return DEFAULT_STALE_RUNNING_MS;
  const minutes = Number(raw);
  if (!Number.isFinite(minutes) || minutes < 0) return DEFAULT_STALE_RUNNING_MS;
  return minutes === 0 ? 0 : minutes * 60 * 1000;
}

/** 去掉行内代码/引号里的示例，避免助手解释触发词时把自己触发。 */
export function stripQuotedTriggerExamples(text) {
  if (typeof text !== 'string') return '';
  return text
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/“[^”\n]*”/g, ' ')
    .replace(/‘[^’\n]*’/g, ' ')
    .replace(/"[^"\n]*"/g, ' ')
    .replace(/'[^'\n]*'/g, ' ');
}

export function detectCandidate(summary, tail, turn, options) {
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

  // 宿主卡在 running=true（长时间没有任何新事件）也按异常中断处理：宁多勿漏。
  const staleLimit = Number(options.staleRunningMs ?? 0);
  const lastActivityAt = Math.max(
    Number(options.lastEventAt ?? 0) || 0,
    Number(tail.lastAssistantAt ?? 0) || 0,
    Number(tail.lastUserAt ?? 0) || 0,
    Number(turn.at ?? 0) || 0,
    Number(summary.updatedAt ?? 0) || 0,
  );
  const staleRunning =
    summary.running === true &&
    staleLimit > 0 &&
    isAbnormalTurn(turn) &&
    lastActivityAt > 0 &&
    now - lastActivityAt >= staleLimit;

  if ((summary.running !== true || staleRunning) && !promptedAfter && withinWindow && isAbnormalTurn(turn)) {
    const baseDetail =
      turn.message !== ''
        ? `异常中断：${turn.message}`
        : tail.lastAssistantText !== ''
          ? tail.lastAssistantText
          : '回合异常中断，未正常结束。';
    const detail = staleRunning ? `疑似卡住（running 超时）：${baseDetail}` : baseDetail;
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
      turn: Number(turn.turn ?? 0) || 0,
      running: false,
      // 续跑 abnormal 项后也要按同一条用户消息结算，避免重新扫成 scan 项。
      userSeq: Number(tail.lastRealUserSeq ?? 0) || 0,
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
      triggerSource: 'user',
    };
  }

  const assistantHint =
    options.hint &&
    options.hint.sessionId === sessionId &&
    typeof options.hint.text === 'string' &&
    options.hint.text !== '' &&
    Number(options.hint.at ?? 0) >= Number(tail.lastRealUserAt ?? 0)
      ? options.hint
      : null;
  const assistantText = assistantHint !== null ? assistantHint.text : tail.turnAssistantText || '';
  // 助手整条消息都参与匹配；引号/代码示例仍会被 stripQuotedTriggerExamples 去掉。
  const assistantMatch = assistantText;
  const assistantAt =
    assistantHint !== null ? Number(assistantHint.at ?? 0) : Number(tail.lastAssistantAt ?? 0);
  const assistantSince = Number(options.assistantSince ?? 0);
  // 触发句按「最后一次表态」判定：先写「先别重启」、末尾再写「重启：需要验证」时，
  // 前面的否定不该把后面的显式触发句一起否掉；反过来，末尾再否定仍然压得住。
  const assistantLines = assistantMatch.split(/\r?\n/);
  let lastTriggerLine = -1;
  let lastExcludeLine = -1;
  assistantLines.forEach((line, index) => {
    if (line.trim() === '') return;
    const matchLine = stripQuotedTriggerExamples(line);
    if (regexListMatches(matchLine, includes)) lastTriggerLine = index;
    if (regexListMatches(matchLine, excludes)) lastExcludeLine = index;
  });
  const assistantTriggered = lastTriggerLine >= 0 && lastTriggerLine > lastExcludeLine;
  if (
    assistantText !== '' &&
    !isAutoPrompt(assistantText) &&
    // 不要求最后事件必须是 assistant/message：回合通常以 turn/end 收尾，
    // 只看「这条助手消息在最后一轮真实用户发言之后」即可。
    assistantAt >= assistantSince &&
    Number(tail.lastRealUserAt ?? 0) <= assistantAt &&
    assistantTriggered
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
      triggerSource: 'assistant',
    };
  }

  return null;
}
