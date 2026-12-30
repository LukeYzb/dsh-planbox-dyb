/**
 * 配置：默认值、归一化与旧版迁移常量。
 * 依赖 scan.js 的默认关键词与安全正则判定。
 */

import {
  CONFIG_WORD_LIMIT,
  DEFAULT_EXCLUDE_KEYWORDS,
  DEFAULT_KEYWORDS,
  isSafeRegexSource,
} from './scan.js';

export const DEFAULT_CONFIG = Object.freeze({
  autoResume: false,
  idleMinutes: 0,
  restartNoticeSeconds: 180,
  injectPolicy: true,
  // true（默认）：倒计时/「重启中」提示作为自动消息发进会话；false：静默，不发会话消息（只由页面弹窗展示倒计时）。
  chatNotice: true,
  keywords: DEFAULT_KEYWORDS,
  excludeKeywords: DEFAULT_EXCLUDE_KEYWORDS,
});

/** 上一版默认正则；只用于把旧默认值迁移到新默认值，不覆盖自定义。 */
export const PREVIOUS_DEFAULT_KEYWORDS = Object.freeze([
  '(?:重启后?.{0,8}(?:继续|验证|复验|检查|测试|核对)|必须.{0,10}后重启)',
  '(?:resume|continue) after restart',
]);
/** 历史上出现过的默认关键词数组；命中任一整套才迁移，避免覆盖自定义。 */
export const PREVIOUS_DEFAULT_KEYWORD_SETS = Object.freeze([
  Object.freeze([
    '重启后?[^。；\\n]{0,6}(?:继续|验证|复验|检查|测试|核对)',
    '重启[：:]\\s*需要(?:\\s*(?:验证|继续|复验|检查|测试|核对)|[。.!！?？\\s]|$)',
    '(?:(?:需要|必须|记得|别忘了)[^。；\\n]{0,10}后(?:重启|重新启动))',
    '(?:resume|continue) after restart',
    '(?:(?:restart|relaunch)[^\\n.]{0,20}(?:needed|required)|needs? (?:a )?restart)',
  ]),
  Object.freeze([
    '(?:重启后?.{0,8}(?:继续|验证|复验|检查|测试|核对)|必须.{0,10}后重启)',
    '(?:resume|continue) after restart',
  ]),
  Object.freeze([
    '(?:重启后.{0,5}(?:继续|验证|复验|检查|测试|核对)|必须.{0,10}后重启)',
    '(?:resume|continue) after restart',
  ]),
  Object.freeze([
    '重启后.{0,5}(?:继续|验证|复验|检查|测试|核对)',
    '必须.{0,10}后重启',
    'resume after restart',
    'continue after restart',
  ]),
]);

export const PREVIOUS_DEFAULT_EXCLUDES = Object.freeze([
  '(?:不需要|不用|不必|无需|先别|(?<![区分个特性能级类识告派])别)(?:重启|继续|验证|复验|检查|测试)',
  '(?:no need to|do not|don\'t|without)\\s+(?:restart|resume|continue|verify)',
]);

/** 0.9.9 / config v5 的 6 条默认排除词；只用于迁移旧默认集合，不覆盖用户自定义。 */
const PREVIOUS_DEFAULT_EXCLUDES_V5 = Object.freeze([
  '(?:不需要|不用|不必|无需|先别|(?<![区分个特性能级类识告派])别)(?:重启|继续|验证|复验|检查|测试)',
  '(?:不需要|不用|不必|无需|先别|暂不|暂时不|先不)[^。；\\n]{0,8}(?:重启|继续|验证|复验|检查|测试)',
  '(?:重启|继续|验证)[^。；\\n]{0,6}(?:不必要|不是必须|可以不做|不用做|不需要|无需)',
  '(?:no need to|do not|don\'t|without)\\s+(?:restart|resume|continue|verify)',
  '(?:no|not|never)[^\\n.]{0,20}(?:need|necessary)[^\\n.]{0,20}(?:restart|relaunch)',
  '(?:restart|relaunch)[^\\n.]{0,20}(?:not needed|unnecessary)',
]);

/** 历史默认排除词集合；只有整份完全等于旧默认时才迁移，避免覆盖用户自定义。 */
export const PREVIOUS_DEFAULT_EXCLUDE_SETS = Object.freeze([
  PREVIOUS_DEFAULT_EXCLUDES_V5,
  PREVIOUS_DEFAULT_EXCLUDES,
]);

const FUZZY_GAP = 5;

export const CONFIG_LIMIT = 20;
/** 扫描时最多匹配的文本长度：正则由用户提供，限制输入面以降低灾难性回溯风险。 */
export const CONFIG_VERSION = 6;
/** 旧版本里过宽的默认排除词；模糊匹配会误伤“不用担心，重启后继续”。 */
export const LEGACY_DEFAULT_EXCLUDES = Object.freeze([
  '不重启',
  '不用重启',
  '无需重启',
  '不需要重启',
]);
/** 0.9.0 之前的默认词；只用于把旧默认值迁移到新默认值，不覆盖用户自定义词。 */
export const LEGACY_DEFAULT_KEYWORDS = Object.freeze([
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
  // 倒计时时长：0 = 立即执行；上限 600 秒，避免用户手滑设成几小时。
  const noticeRaw = Number(input?.restartNoticeSeconds);
  const restartNoticeSeconds = Number.isFinite(noticeRaw)
    ? Math.min(600, Math.max(0, Math.round(noticeRaw)))
    : DEFAULT_CONFIG.restartNoticeSeconds;
  // 旧配置里的 autoRestartLimit 只作为开启信号迁移，不再保留字段。
  const legacyLimit = Number(input?.autoRestartLimit);
  const autoResume = input?.autoResume === true || (Number.isFinite(legacyLimit) && legacyLimit > 0);
  const splitWords = (value) => {
    const list = Array.isArray(value) ? value : String(value ?? '').split(/[\r\n]+/);
    return [
      ...new Set(
        list
          // 旧版默认词里 \n 曾被写成真实换行（单引号字符串），会被设置页拆成两行后保存失败。
          // 读入时统一还原成 \n 两个字符：正则语义不变，文本框里也保持一行。
          .map((word) => String(word ?? '').trim().replace(/\r?\n/g, '\\n'))
          .filter((word) => word !== ''),
      ),
    ]
      .map((word) => word.slice(0, CONFIG_WORD_LIMIT))
      // 丢掉嵌套量词/反向引用这类可能卡住事件循环的写法。
      .filter((word) => isSafeRegexSource(word))
      .slice(0, CONFIG_LIMIT);
  };
  const sameList = (left, right) =>
    left.length === right.length && left.every((entry, index) => entry === right[index]);
  const rawKeywords = splitWords(input?.keywords);
  const legacySet = new Set(LEGACY_DEFAULT_KEYWORDS.map((word) => word.toLowerCase()));
  const looksLegacyDefault =
    rawKeywords.length > 0 && rawKeywords.every((word) => legacySet.has(word.toLowerCase()));
  const looksPreviousDefault = PREVIOUS_DEFAULT_KEYWORD_SETS.some((known) => sameList(rawKeywords, known));
  // 显式清空（[] 或空串）= 一个都不要；只有字段缺失时才用默认值。
  const keywords = looksLegacyDefault || looksPreviousDefault
    ? [...DEFAULT_KEYWORDS]
    : Object.hasOwn(input ?? {}, 'keywords')
      ? rawKeywords
      : [...DEFAULT_KEYWORDS];
  const rawExcludes = splitWords(input?.excludeKeywords);
  const looksPreviousDefaultExcludes = PREVIOUS_DEFAULT_EXCLUDE_SETS.some((known) =>
    sameList(rawExcludes, known),
  );
  const excludeKeywords = !Object.hasOwn(input ?? {}, 'excludeKeywords')
    ? [...DEFAULT_EXCLUDE_KEYWORDS]
    : looksPreviousDefaultExcludes
      ? [...DEFAULT_EXCLUDE_KEYWORDS]
      : rawExcludes;
  return {
    autoResume,
    idleMinutes,
    restartNoticeSeconds,
    injectPolicy: input?.injectPolicy !== false,
    chatNotice: input?.chatNotice !== false,
    keywords,
    excludeKeywords,
  };
}
