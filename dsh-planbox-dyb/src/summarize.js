/**
 * 文本与展示辅助：标题、摘要片段、关键词匹配等纯函数。
 * 从 index.js 拆出，便于单测与复用。
 */

export function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function keywordPatterns(keywords) {
  return (Array.isArray(keywords) ? keywords : [])
    .filter((entry) => typeof entry === 'string' && entry !== '')
    .map((entry) => new RegExp(escapeRegExp(entry), 'i'));
}

export function summaryTitle(summary) {
  const title = summary?.projections?.values?.title;
  if (typeof title === 'string' && title.trim() !== '') return title.trim();
  const id = typeof summary?.sessionId === 'string' ? summary.sessionId : '';
  return id === '' ? '未命名会话' : `会话 ${id.slice(0, 8)}`;
}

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

export function tailOf(text, limit = 180) {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (flat.length <= limit) return flat;
  return `…${flat.slice(-limit)}`;
}

export function turnOfItem(item) {
  return Number(item?.anchor?.turn ?? 0) || 0;
}

export function kindOf(item) {
  if (item?.kind === 'manual' || item?.kind === 'auto' || item?.kind === 'interrupted') {
    return item.kind;
  }
  if (item?.source === 'abnormal') return 'interrupted';
  if (item?.source === 'queue' && item?.origin !== 'model') return 'manual';
  return 'auto';
}
