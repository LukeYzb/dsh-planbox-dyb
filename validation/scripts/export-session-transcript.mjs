#!/usr/bin/env node
/**
 * 把 DSH 会话日志（session.v4.jsonl.zstd）导出成可读 Markdown。
 *
 * DSH 的会话日志是追加写的多帧 zstd；Node 的 zlib.zstdDecompressSync 只解第一帧，
 * 这里按 zstd 帧结构逐帧切分再解压，最后按 turn 聚合。
 *
 * 用法：
 *   node validation/scripts/export-session-transcript.mjs <日志路径> <输出.md> [--last 20] [--full]
 *
 * 只读会话文件，不写数据目录。
 */
import fs from 'node:fs';
import zlib from 'node:zlib';

const MAGIC = 0xfd2fb528;

function frameEnd(buf, off) {
  let p = off + 4;
  const fhd = buf[p++];
  const fcsFlag = fhd >> 6;
  const singleSegment = (fhd >> 5) & 1;
  const checksum = (fhd >> 2) & 1;
  const dictFlag = fhd & 3;
  if (!singleSegment) p += 1;
  p += [0, 1, 2, 4][dictFlag];
  if (fcsFlag === 0) {
    if (singleSegment) p += 1;
  } else if (fcsFlag === 1) {
    p += 2;
  } else if (fcsFlag === 2) {
    p += 4;
  } else {
    p += 8;
  }
  for (;;) {
    const h = buf[p] | (buf[p + 1] << 8) | (buf[p + 2] << 16);
    p += 3;
    const last = h & 1;
    const type = (h >> 1) & 3;
    const size = h >>> 3;
    p += type === 1 ? 1 : size;
    if (last) break;
  }
  if (checksum) p += 4;
  return p;
}

function decode(file) {
  const buf = fs.readFileSync(file);
  const parts = [];
  let off = 0;
  let frames = 0;
  while (off < buf.length) {
    const end = frameEnd(buf, off);
    parts.push(zlib.zstdDecompressSync(buf.subarray(off, end)));
    off = end;
    frames += 1;
  }
  const text = Buffer.concat(parts).toString('utf8');
  const lines = text.split('\n').filter((line) => line.trim());
  const records = lines.map((line) => JSON.parse(line));
  return { frames, compressedBytes: buf.length, decodedBytes: Buffer.byteLength(text), records };
}

const textOf = (content) =>
  (Array.isArray(content) ? content : [])
    .filter((block) => block?.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('\n')
    .trim();

const clip = (text, limit) => {
  const value = String(text ?? '').replace(/\r/g, '');
  return value.length > limit ? `${value.slice(0, limit)}…（截断，原 ${value.length} 字）` : value;
};

const iso = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString().replace('T', ' ').slice(0, 19) + 'Z' : '');

const file = process.argv[2];
const output = process.argv[3];
if (!file || !output) {
  console.error('用法: node export-session-transcript.mjs <日志路径> <输出.md> [--last N] [--full]');
  process.exit(2);
}
const lastCount = process.argv.includes('--last') ? Number(process.argv[process.argv.indexOf('--last') + 1]) || 20 : 20;
const full = process.argv.includes('--full');

const { frames, compressedBytes, decodedBytes, records } = decode(file);

const header = records.find((record) => record.type === 'session') ?? {};
const turns = new Map();
let toolResults = 0;
const toolNames = new Map();
const errors = [];
const userMessages = [];
let currentTurn = -1;

const turnOf = (n) => {
  if (!turns.has(n)) turns.set(n, { turn: n, startedAt: 0, endedAt: 0, user: [], assistant: [], tools: [], status: '', reason: null });
  return turns.get(n);
};

for (const record of records) {
  const data = record.data ?? {};
  if (record.type === 'turn/start') {
    currentTurn = data.turn;
    const entry = turnOf(data.turn);
    entry.startedAt = record.time ?? entry.startedAt;
  } else if (record.type === 'turn/end') {
    const entry = turnOf(data.turn);
    entry.endedAt = record.time ?? entry.endedAt;
    const reason = data.reason ?? {};
    entry.status = reason.kind ?? '';
    if (reason.kind === 'error') {
      entry.reason = reason.error?.message ?? 'unknown';
      errors.push({ turn: data.turn, time: entry.endedAt, message: entry.reason });
    }
  } else if (record.type === 'user/message') {
    const kind = data.source?.kind ?? '';
    if (kind === 'runtime-context') continue;
    const text = textOf(data.content);
    if (!text) continue;
    const turn = data.turn ?? currentTurn;
    const entry = turnOf(turn);
    entry.user.push({ time: record.time, source: kind, text });
    if (kind === 'user') userMessages.push({ turn, time: record.time, text, rpc: String(data.source?.rpcId ?? '') });
  } else if (record.type === 'assistant/message') {
    const entry = turnOf(data.turn);
    const blocks = Array.isArray(data.message?.content) ? data.message.content : [];
    const text = textOf(blocks);
    if (text) entry.assistant.push({ time: record.time, text });
    for (const block of blocks) {
      if (block?.type === 'tool-call' && block.name) {
        entry.tools.push({ time: record.time, name: block.name, args: String(block.arguments ?? '') });
        toolNames.set(block.name, (toolNames.get(block.name) ?? 0) + 1);
      }
    }
  } else if (record.type === 'tool/result') {
    toolResults += 1;
  }
}

const ordered = [...turns.values()].filter((entry) => entry.turn >= 0).sort((a, b) => a.turn - b.turn);
const shown = full ? ordered : ordered.slice(-lastCount);
const statusText = (entry) => {
  if (entry.status === 'error') return `error: ${entry.reason}`;
  if (entry.status) return entry.status;
  return 'incomplete';
};

const lines = [];
lines.push('# 会话交接：session-2782200e-eac8-40ca-9976-ac9f4df31870', '');
lines.push('> 由 `validation/scripts/export-session-transcript.mjs` 从会话日志导出。只读导出，原文未改动。', '');
lines.push('## 元信息', '');
lines.push(`- 会话：\`${header.id ?? 'unknown'}\`，cwd \`${header.cwd ?? '?'}\``);
lines.push(`- 会话日志：${compressedBytes.toLocaleString('en-US')} B / ${frames.toLocaleString('en-US')} 帧 / 解压 ${decodedBytes.toLocaleString('en-US')} B / ${records.length.toLocaleString('en-US')} 条记录`);
lines.push(`- turn：${ordered.length}（导出 ${shown.length}）；用户消息 ${userMessages.length}；工具调用 ${[...toolNames.values()].reduce((a, b) => a + b, 0)}；工具结果 ${toolResults}`);
lines.push(`- 首次记录：${iso(records[0]?.time ?? header.createdAt)}；最后记录：${iso(records[records.length - 1]?.time)}`);
lines.push(`- 错误轮次：${errors.length}${errors.length ? `（${errors.map((error) => `turn ${error.turn}`).join('、')}）` : ''}`);
lines.push('');

if (toolNames.size > 0) {
  lines.push('## 工具使用', '');
  lines.push('| 工具 | 次数 |', '| --- | --- |');
  for (const [name, count] of [...toolNames.entries()].sort((a, b) => b[1] - a[1])) lines.push(`| ${name} | ${count} |`);
  lines.push('');
}

lines.push(`## 用户发言（全部 ${userMessages.length} 条）`, '');
for (const message of userMessages) {
  const origin = message.rpc.startsWith('planbox-')
    ? '（PlanBox 注入）'
    : message.rpc.startsWith('schedule-')
      ? '（定时提醒）'
      : '';
  lines.push(`### turn ${message.turn} · ${iso(message.time)}${origin}`, '');
  lines.push('```text');
  lines.push(clip(message.text, 800));
  lines.push('```', '');
}

lines.push(`## 最近 ${shown.length} 个 turn`, '');
for (const entry of shown) {
  lines.push(`### turn ${entry.turn} · ${iso(entry.startedAt)} → ${iso(entry.endedAt)} · ${statusText(entry)}`, '');
  for (const message of entry.user) {
    lines.push(`**用户（${message.source || 'user'}）**`, '', '```text', clip(message.text, 1200), '```', '');
  }
  for (const message of entry.assistant) {
    lines.push('**助手**', '', clip(message.text, 2500), '');
  }
  if (entry.tools.length > 0) {
    lines.push('<details><summary>工具调用（' + entry.tools.length + '）</summary>', '');
    for (const tool of entry.tools) lines.push(`- \`${tool.name}\` ${clip(tool.args, 300)}`);
    lines.push('', '</details>', '');
  }
}

fs.mkdirSync(output.replace(/[\\/][^\\/]+$/, ''), { recursive: true });
fs.writeFileSync(output, lines.join('\n'), 'utf8');
console.log(
  JSON.stringify({
    output,
    bytes: fs.statSync(output).size,
    frames,
    records: records.length,
    turns: ordered.length,
    exportedTurns: shown.length,
    userMessages: userMessages.length,
    errors: errors.length,
  }, null, 2),
);
