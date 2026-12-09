/**
 * 消息标记与文本提取：区分插件代发消息与真实用户输入。
 * 从 index.js 拆出，scan / client 共用。
 */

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

/** 是否是本插件自己投递的续跑提示。 */
export function isAutoPrompt(text) {
  if (typeof text !== 'string') return false;
  // 程序判定只认不可见标记：前缀是给人看的，用户也可能原样引用，不能当成插件消息。
  // 尾部空白/换行可能被宿主补齐；标记本身不是空白，trimEnd 后仍应在末尾。
  return text.trimEnd().endsWith(AUTO_MESSAGE_MARKER);
}

/** 从消息 content 数组中提取文本。 */
export function textOf(content) {
  if (!Array.isArray(content)) return '';
  return content
    .filter((part) => part && part.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text)
    .join('\n')
    .trim();
}

/** PlanBox 自己投递的倒计时/重启通知；宿主转成 user/message 时没有不可见标记。 */
export function isPlanBoxNotice(text) {
  if (typeof text !== 'string') return false;
  return /^\s*\[PlanBox\]\s*(?:DSH\s*)?(?:将在|正在|已重启|重启中)|DSH\s+will\s+restart|DSH\s+has\s+restarted|restarting/i.test(
    text,
  );
}

/** DSH 在回合开始时会注入 runtime-context / time-context 等“假用户消息”。 */
export function isInjectedSource(source) {
  const kind = source?.kind;
  return typeof kind === 'string' && kind !== 'user';
}

/** 「等重启后继续」等固定句式。 */
export const MARKER_PATTERNS = [
  // 重启 / 重启完 / 重启好 / 重启之后 / 重启以后再继续……
  /等?重启(?:完成|完|好)?(?:之后|以后|后|再)?\s*(?:继续|接着)/,
  // 重启 DSH 后继续……
  /重启\s*(?:DSH|dsh)\s*(?:之后|以后|后)\s*(?:再)?\s*(?:继续|接着)/i,
  /resume after (?:a )?restart/i,
  /continue after (?:a )?restart/i,
];
