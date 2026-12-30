import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { afterEach } from 'node:test';
import { execFileSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { createLineScrubber, scrubSecrets } from '../scripts/redact.mjs';
import { restartRuntime } from '../src/restart.js';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));

import {
  abnormalWindowMs,
  activeAbnormalAttempt,
  anchorOf,
  autoNoticeVisible,
  announceManualRestart,
  clearRestartWindow,
  setClearLogger,
  appendPluginLog,
  autoResumeOnBoot,
  autoRestartTick,
  userSpokeSince,
  userSpokeDetailsSince,
  classifyAnchors,
  clearStaleBridge,
  createEventLossFallback,
  detectCandidate,
  createQuickTickScheduler,
  createTurnEndScanner,
  createStatusBurst,
  eventLossFallbackConfig,
  rememberBounded,
  anyRunningSessions,
  restartDeferExpired,
  RESTART_DEFER_MAX_MS,
  tickStalled,
  TICK_STALE_MS,
  raceWithTimeout,
  releaseAckOnEnable,
  cancelCountdownForActivity,
  collectPending,
  createChangeBroadcaster,
  createPlanboxStreamResponse,
  createStore,
  createToolDefinitions,
  DEFAULT_CONFIG,
  apply,
  deferTask,
  deferFromSession,
  desktopHostDetected,
  detectResumePlugins,
  disposeAutoRestartState,
  filterUnchangedAnchors,
  hasRunningSession,
  isAutoPrompt,
  isAbnormalTurn,
  latestEventTime,
  isRealUserMessage,
  markAutoMessage,
  AUTO_MESSAGE_MARKER,
  hardenDataDir,
  latestTurnOf,
  normalizeConfig,
  noteAbnormalAttemptTurnStart,
  isSafeRegexSource,
  normalizeSnapshot,
  lastUserText,
  pendingFingerprint,
  PROCESS_BOOT_ID,
  registerRoutes,
  restorePendingRestart,
  renameWithRetry,
  resumeSelected,
  settleAbnormalAttempt,
  sendPrompt,
  suggestionFor,
  updateState,
  ensureRestartBudgetTimestamp,
  rememberRestartBudgetSeq,
  releaseRestartBudgetForUser,
  rewindRanges,
scanCandidates,
scanOnStatusIdle,
scanOnStatusRunning,
scanSessionNow,
  selfInstallMissing,
  selfFingerprint,
  selfReplaced,
  staleRunningMs,
  tailMessages,
  tailOf,
  tailTurnState,
  resumeCarriedSessions,
} from '../index.js';
import { claimInstanceLease, instanceLeaseOwner, writeJsonAtomic } from '../src/store.js';
import {
  CONFIG_VERSION,
  PREVIOUS_DEFAULT_KEYWORDS,
  PREVIOUS_DEFAULT_KEYWORD_SETS,
  PREVIOUS_DEFAULT_EXCLUDES,
  PREVIOUS_DEFAULT_EXCLUDE_SETS,
} from '../src/config.js';
import { regexListMatches } from '../src/scan.js';

const DAY_MS = 24 * 60 * 60 * 1000;

// 测试进程可能继承 Desktop / supervisor / 自定义数据目录的环境变量，会让用例判定被带偏，先清干净。
for (const key of [
  'DSH_DESKTOP_PROFILE',
  'DSH_INSTALL_DIR',
  'DSH_NODE_EXECUTABLE',
  'DSH_PLANBOX_SUPERVISOR',
  'DSH_PLANBOX_DIR',
  'DSH_AUTO_RESUME_DIR',
]) {
  delete process.env[key];
}
// 测试进程永远不能真正拉起 relaunch 脚本：否则到点定时器会把测试运行器当作
// DSH 宿主反复重启（2026-12-16 事故）。这层保护在 spawnRelaunchScript 内也有。
process.env.DSH_PLANBOX_DISABLE_RELAUNCH = '1';

afterEach(() => {
  // 防止一个用例留下的 60 秒倒计时在后面的用例里到点触发副作用。
  disposeAutoRestartState();
});

async function waitFor(predicate, timeoutMs = 2_000) {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('等待超时');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

const TEST_TEMP_DIRS = [];
process.on('exit', () => {
  for (const dir of TEST_TEMP_DIRS) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* 清理失败不影响测试结果 */
    }
  }
});
function makeTempDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  TEST_TEMP_DIRS.push(dir);
  return dir;
}

function tempStore() {
  const dir = makeTempDir('dsh-planbox-dyb-');
  return createStore({ dataDir: dir });
}

function userEvent(text, source = { kind: 'user' }, time = 0) {
  return {
    type: 'event',
    event: {
      type: 'user/message',
      seq: 1,
      ...(time > 0 ? { time } : {}),
      data: { source, content: [{ type: 'text', text }] },
    },
  };
}

function assistantEvent(text, time = Date.now()) {
  return {
    type: 'event',
    event: {
      type: 'assistant/message',
      seq: 2,
      time,
      data: { message: { role: 'assistant', content: [{ type: 'text', text }] } },
    },
  };
}

/** 带指定 seq 的用户消息，用于粘性发现的多次扫描场景。 */
function seqUserEvent(text, seq, time = 0) {
  return {
    type: 'event',
    event: {
      type: 'user/message',
      seq,
      ...(time > 0 ? { time } : {}),
      data: { source: { kind: 'user' }, content: [{ type: 'text', text }] },
    },
  };
}

function turnEndEvent(kind, extra = {}, time = Date.now()) {
  return {
    type: 'event',
    event: {
      type: 'turn/end',
      seq: 3,
      time,
      data: { turn: 1, reason: { kind, ...extra } },
    },
  };
}

function turnStartEvent() {
  return {
    type: 'event',
    event: { type: 'turn/start', seq: 4, time: Date.now(), data: { turn: 2 } },
  };
}

/** 指定回合号与时间的回合事件，用于恢复 attempt 的结算测试。 */
function turnEvent(type, turn, seq, time, extra = {}) {
  return { type: 'event', event: { type, seq, time, data: { turn, ...extra } } };
}

function fakeHost(options = {}) {
  const sessions = options.sessions ?? [
    {
      sessionId: 's1',
      // 用当前时间：异常中断默认只回溯 7 天，固定旧时间戳会被窗口过滤。
      updatedAt: Date.now(),
      blank: false,
      running: false,
      cwd: 'C:/work/one',
      projections: { values: { title: '支付重构' } },
    },
    {
      sessionId: 's2',
      updatedAt: Date.now() - 1_000,
      blank: false,
      running: true,
      projections: { values: { title: '文档迁移' } },
    },
  ];
  const prompts = [];
  const events = options.events ?? {
    // 关键词扫描已移除：默认会话用一个未收尾回合来产生 abnormal 项。
    s1: [turnStartEvent(), userEvent('这个任务先放着，等重启后继续。', { kind: 'user' }, 1_000), assistantEvent('做到一半', 2_000)],
    s2: [userEvent('好了，问题解决了')],
  };

  const ctx = {
    sessionController: {
      async list() {
        return { items: sessions };
      },
      async search({ query }) {
        if (!query.includes('重启后继续')) return { items: [], hasMore: false };
        const found = [];
        if (events.s1) found.push({ sessionId: 's1', snippet: '…等重启后继续…' });
        if (events.s2) found.push({ sessionId: 's2', snippet: '等重启后继续' });
        if (events.s3) found.push({ sessionId: 's3', snippet: '等重启后继续' });
        return { items: found, hasMore: false };
      },
      async events({ address }) {
        return { records: events[address.sessionId] ?? [], hasMore: false };
      },
      async prompt(request) {
        prompts.push(request);
        if (request.sessionId === options.failSessionId) throw new Error('会话不可用');
        return { accepted: true };
      },
    },
  };

  return { ctx, prompts };
}















test('config routes read, save and return defaults', async () => {
  const store = tempStore();
  const routes = new Map();
  const connection = {
    fetch: {
      register(spec) {
        routes.set(spec.path, spec);
        return () => {};
      },
    },
  };
  registerRoutes({}, store, connection);
  const handler = routes.get('/api/planbox/config');
  assert.ok(handler, 'config route registered');

  const initial = await handler.fetch(new Request('http://localhost/api/planbox/config'));
  assert.equal(initial.status, 200);
  const initialData = await initial.json();
  assert.equal(initialData.ok, true);
  assert.deepEqual(initialData.config, {
    autoResume: false,
    idleMinutes: 0,
    restartNoticeSeconds: 180,
    injectPolicy: true,
    chatNotice: true,
    keywords: [...DEFAULT_CONFIG.keywords],
    excludeKeywords: [...DEFAULT_CONFIG.excludeKeywords],
  });

  const saved = await handler.fetch(
    new Request('http://localhost/api/planbox/config', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ idleMinutes: 5 }),
    }),
  );
  assert.equal(saved.status, 200);
  const savedData = await saved.json();
  assert.equal(savedData.config.idleMinutes, 5);
  assert.deepEqual(store.config(), savedData.config);
});

test('a config save that flips autoResume appends an audit line', async () => {
  const store = tempStore();
  const routes = new Map();
  registerRoutes({}, store, {
    fetch: {
      register(spec) {
        routes.set(spec.path, spec);
        return () => {};
      },
    },
  });
  const handler = routes.get('/api/planbox/config');
  const post = (body) =>
    handler.fetch(
      new Request('http://localhost/api/planbox/config', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    );
  assert.equal((await post({ autoResume: true, costAck: true })).status, 200);
  assert.equal((await post({ autoResume: false })).status, 200);
  // 只改关键词不算翻转，不应留噪声。
  assert.equal((await post({ keywords: ['重启后继续'] })).status, 200);
  const text = fs.readFileSync(path.join(store.dataDir, 'plugin.log'), 'utf8');
  assert.equal((text.match(/自动继续开关/g) ?? []).length, 2, '只记录真正的翻转');
  assert.match(text, /自动继续开关：关 → 开/);
  assert.match(text, /自动继续开关：开 → 关/);
});

test('a client script error is reported into plugin.log', async () => {
  const store = tempStore();
  const routes = new Map();
  registerRoutes({}, store, {
    fetch: {
      register(spec) {
        routes.set(spec.path, spec);
        return () => {};
      },
    },
  });
  const handler = routes.get('/api/planbox/client-error');
  assert.ok(handler, 'client-error route registered');
  const res = await handler.fetch(
    new Request('http://localhost/api/planbox/client-error', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'error', message: 'boom', stack: 'at foo (x.js:1:2)' }),
    }),
  );
  assert.equal(res.status, 200);
  const text = fs.readFileSync(path.join(store.dataDir, 'plugin.log'), 'utf8');
  assert.match(text, /界面脚本错误（error）：boom/);
});


test('a changed session updatedAt keeps the armed countdown', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const first = [{ id: 'scan:fp1', source: 'scan', sessionId: 'fp1', updatedAt: 1, userSeq: 3 }];
  const base = {
    now: 10_000_000,
    listed: { items: [{ sessionId: 'fp1', running: false, updatedAt: 1 }] },
    pending: { items: first },
    resumable: first,
    exit: () => {},
  };
  const armed = await autoRestartTick({}, store, base);
  assert.equal(armed.action, 'countdown');
  const armedFingerprint = JSON.parse(
    fs.readFileSync(path.join(store.dataDir, 'auto-run.json'), 'utf8'),
  ).requestedFingerprint;

  // 会话 updatedAt 变化（例如插入了倒计时提示消息）→ 指纹变化，但倒计时必须保留。
  const next = [{ ...first[0], updatedAt: 2 }];
  const again = await autoRestartTick({}, store, {
    ...base,
    now: 10_000_010,
    listed: { items: [{ sessionId: 'fp1', running: false, updatedAt: 2 }] },
    pending: { items: next },
    resumable: next,
  });
  assert.equal(again.action, 'countdown', '指纹漂移不应清掉倒计时');
  assert.equal(again.restartAt, armed.restartAt, '截止时间应保持不变');
  const state = JSON.parse(fs.readFileSync(path.join(store.dataDir, 'auto-run.json'), 'utf8'));
  assert.notEqual(state.requestedFingerprint, armedFingerprint, '指纹应被更新');
});

test('restartNoticeSeconds is clamped and defaults to 180', () => {
  assert.equal(normalizeConfig({}).restartNoticeSeconds, 180);
  assert.equal(normalizeConfig({ restartNoticeSeconds: 60 }).restartNoticeSeconds, 60);
  assert.equal(normalizeConfig({ restartNoticeSeconds: 9999 }).restartNoticeSeconds, 600);
  assert.equal(normalizeConfig({ restartNoticeSeconds: -5 }).restartNoticeSeconds, 0);
  assert.equal(normalizeConfig({ restartNoticeSeconds: 'abc' }).restartNoticeSeconds, 180);
});

test('default keyword regexes carry escaped newlines, not raw ones', () => {
  for (const word of [...DEFAULT_CONFIG.keywords, ...DEFAULT_CONFIG.excludeKeywords]) {
    assert.equal(/[\r\n]/.test(word), false, `默认词不应含真实换行：${JSON.stringify(word)}`);
    assert.doesNotThrow(() => new RegExp(word), `默认词必须是合法正则：${word}`);
  }
});

test('stored keywords with raw newlines are healed on read', () => {
  const raw = '重启后?[^。；\n]{0,6}(?:继续|验证|复验|检查|测试|核对)';
  const normalized = normalizeConfig({ keywords: [raw] });
  assert.equal(normalized.keywords.length, 1, '真实换行不能让一条正则分裂成两条');
  assert.equal(/[\r\n]/.test(normalized.keywords[0]), false);
  assert.match(normalized.keywords[0], /\[\^。；\\n\]/, '换行还原成 \\n 两字符');
  assert.doesNotThrow(() => new RegExp(normalized.keywords[0]));
});

test('legacy default exclusions migrate to the current defaults, not to an empty list', () => {
  const store = tempStore();
  fs.writeFileSync(
    path.join(store.dataDir, 'config.json'),
    JSON.stringify({
      version: 1,
      keywords: ['重启后继续'],
      excludeKeywords: ['不重启', '不用重启', '无需重启', '不需要重启'],
    }),
  );
  const config = store.config();
  assert.deepEqual(config.excludeKeywords, [...DEFAULT_CONFIG.excludeKeywords]);
  const written = JSON.parse(fs.readFileSync(path.join(store.dataDir, 'config.json'), 'utf8'));
  assert.equal(written.excludeKeywords.length, DEFAULT_CONFIG.excludeKeywords.length);
});

test('countdown length follows restartNoticeSeconds', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true, restartNoticeSeconds: 180 });
  const items = [{ id: 'scan:cfg', source: 'scan', sessionId: 'cfg', updatedAt: 1 }];
  const result = await autoRestartTick({}, store, {
    now: 10_000_000,
    listed: { items: [{ sessionId: 'cfg', running: false, updatedAt: 1 }] },
    pending: { items },
    resumable: items,
    exit: () => {},
  });
  assert.equal(result.action, 'countdown');
  assert.equal(result.seconds, 180, '倒计时秒数应来自配置');
});

test('rewind ranges hide old turns from PlanBox visibility', () => {
  const records = [
    { type: 'event', seq: 3, event: { type: 'turn/end', seq: 3, data: { turn: 1, reason: { kind: 'completed' } } } },
    { type: 'event', seq: 10, event: { type: 'turn/end', seq: 10, data: { turn: 2, reason: { kind: 'completed' } } } },
    { type: 'event', seq: 20, event: { type: 'turn/end', seq: 20, data: { turn: 3, reason: { kind: 'completed' } } } },
    {
      type: 'event',
      seq: 21,
      surfaceOp: { op: 'replace', startSeq: 8, endSeq: 12 },
      event: { type: 'user/message', seq: 21, data: { source: { kind: 'dsh-rewind' }, content: [{ type: 'text', text: '(empty message)' }] } },
    },
  ];
  assert.deepEqual(rewindRanges(records), [{ start: 8, end: 12 }]);
  assert.equal(latestTurnOf(records), 3);
  assert.equal(anchorOf(records)?.turn, 3);

  const wireRecords = records.map((record) => ({
    type: 'event',
    event: { ...record.event, ...(record.surfaceOp ? { surfaceOp: record.surfaceOp } : {}) },
  }));
  assert.deepEqual(rewindRanges(wireRecords), [{ start: 8, end: 12 }]);
  assert.equal(latestTurnOf(wireRecords), 3);
});

test('an anchor hidden by dsh-rewind is marked missing', async () => {
  const records = [
    userEvent('已被回退的消息', { kind: 'user' }, 1_000),
    { type: 'event', seq: 10, event: { type: 'turn/end', seq: 10, data: { turn: 2, reason: { kind: 'completed' } } } },
    {
      type: 'event',
      seq: 11,
      surfaceOp: { op: 'replace', startSeq: 8, endSeq: 12 },
      event: { type: 'user/message', seq: 11, data: { source: { kind: 'dsh-rewind' }, content: [{ type: 'text', text: '(empty message)' }] } },
    },
  ];
  const { ctx } = fakeHost({
    sessions: [{ sessionId: 's1', updatedAt: 3_000, running: false, projections: { values: { title: '回退会话' } } }],
    events: { s1: records },
  });
  const store = tempStore();
  deferTask(store, {
    sessionId: 's1',
    title: '回退前的任务',
    prompt: '继续',
    anchor: { turn: 2, seq: 9, at: 1_000, kind: 'user' },
  });
  const pending = await collectPending(ctx, store, { now: 10_000 });
  assert.equal(pending.items[0].missing, true);
});

test('locate does not treat a rewound turn as visible', async () => {
  const records = [
    { type: 'event', seq: 3, event: { type: 'turn/end', seq: 3, data: { turn: 1, reason: { kind: 'completed' } } } },
    { type: 'event', seq: 10, event: { type: 'turn/end', seq: 10, data: { turn: 2, reason: { kind: 'completed' } } } },
    {
      type: 'event',
      seq: 11,
      surfaceOp: { op: 'replace', startSeq: 8, endSeq: 12 },
      event: { type: 'user/message', seq: 11, data: { source: { kind: 'dsh-rewind' }, content: [{ type: 'text', text: '(empty message)' }] } },
    },
  ];
  const { ctx } = fakeHost({
    sessions: [{ sessionId: 's1', updatedAt: 3_000, running: false }],
    events: { s1: records },
  });
  const routes = new Map();
  registerRoutes(ctx, tempStore(), {
    fetch: { register(spec) { routes.set(spec.path, spec); return () => {}; } },
  });
  const handler = routes.get('/api/planbox/locate');
  const response = await handler.fetch(new Request('http://localhost/api/planbox/locate?sessionId=s1&turn=2'));
  const data = await response.json();
  assert.equal(data.turnExists, false);
  assert.equal(data.latestTurn, 1);
});











test('an unfinished turn with a user message after turn/start is still abnormal', async () => {
  const { ctx } = fakeHost({
    sessions: [
      { sessionId: 'u1', updatedAt: 30_000, running: false, projections: { values: { title: '未收尾' } } },
    ],
    events: {
      u1: [turnStartEvent(), userEvent('干活', { kind: 'user' }, 1_000), assistantEvent('做到一半', 2_000)],
    },
  });
  const scanned = await scanCandidates(ctx, tempStore(), { refresh: true, now: 31_000 });
  assert.equal(scanned.items.length, 1);
  assert.equal(scanned.items[0].source, 'abnormal');
});

test('a corrupt data file is backed up instead of silently overwritten', () => {
  const store = tempStore();
  fs.writeFileSync(store.queueFile, '{ this is not json', 'utf8');
  assert.deepEqual(store.queue(), []);
  const files = fs.readdirSync(path.dirname(store.queueFile));
  assert.ok(files.some((name) => name.includes('.corrupt-')), files.join(','));
  assert.equal(fs.existsSync(store.queueFile), false);
});

test('bulk resume requires an explicit all flag', async () => {
  const { ctx } = fakeHost();
  const store = tempStore();
  await assert.rejects(() => resumeSelected(ctx, store, {}), /planbox_list|all: true/);
  const tools = createToolDefinitions(ctx, store);
  assert.equal(tools.some((tool) => tool.name === 'planbox_resume'), false);
});

test('isAutoPrompt excludes our own prompts', () => {
  assert.equal(isAutoPrompt('[自动继续] DSH 已重启'), false, '只认零宽标记，前缀不算');
  assert.equal(isAutoPrompt('  [自动继续] x'), false, '用户引用前缀不能被误伤');
  assert.equal(isAutoPrompt('用户说等重启后继续'), false);
});

test('user message detection accepts both data.content and data.message.content', () => {
  const text = (value) => [{ type: 'text', text: value }];
  assert.equal(isRealUserMessage({ type: 'user/message', data: { content: text('干活') } }), true);
  assert.equal(
    isRealUserMessage({ type: 'user/message', data: { message: { content: text('干活') } } }),
    true,
    'message.content 形状也应识别',
  );
  assert.equal(
    isRealUserMessage({ type: 'user/message', data: { content: text('干活'), message: { content: [] } } }),
    true,
    'message.content 为空时回退到 data.content',
  );
  assert.equal(
    isRealUserMessage({
      type: 'user/message',
      data: { message: { content: text(markAutoMessage('继续这个会话')) } },
    }),
    false,
    '插件自动续跑提示不算真人发言',
  );
  assert.equal(isRealUserMessage({ type: 'user/message', data: {} }), false);
  assert.equal(
    isRealUserMessage({
      type: 'user/message',
      data: { content: text('[PlanBox] 将在 1 分钟后自动重启 DSH（1 条待续任务）；期间在会话里继续发言可撤销。') },
    }),
    false,
    'PlanBox 倒计时通知不能撤销自己的倒计时',
  );
  assert.equal(
    isRealUserMessage({
      type: 'user/message',
      data: { content: text('[PlanBox] DSH 已重启，请继续这个会话里未完成的任务。 / DSH has restarted; continue.') },
    }),
    false,
    'PlanBox 续跑通知不能算真人发言',
  );
});

test('plugin messages carry an invisible marker and never count as real user input', () => {
  assert.equal(isAutoPrompt('普通消息'), false);
  assert.equal(isAutoPrompt(markAutoMessage('[自动继续] 重启中 / restarting')), true);
  const marked = markAutoMessage('[自动继续] DSH 已重启');
  assert.ok(marked.endsWith(AUTO_MESSAGE_MARKER), '标记应加在末尾');
  assert.equal(markAutoMessage(marked), marked, '重复加标记应幂等');

  const records = [
    userEvent('真实需求', { kind: 'user' }, 1),
    userEvent(marked, { kind: 'user' }, 2),
  ];
  const tail = tailMessages(records);
  assert.equal(tail.lastUserText, marked);
  assert.equal(tail.lastRealUserText, '真实需求', '插件代发消息不能顶替真实用户消息');
});

test('a resumed scan item does not reappear for the same user message', async () => {
  const { ctx } = fakeHost({
    sessions: [
      {
        sessionId: 'sc',
        updatedAt: 5_000,
        blank: false,
        running: false,
        projections: { values: { title: '扫描会话' } },
      },
    ],
    events: { sc: [userEvent('这个任务，等重启后继续')] },
  });
  const store = tempStore();
  const first = await scanCandidates(ctx, store, { refresh: true, now: 10_000 });
  assert.equal(first.items.length, 1);
  assert.equal(first.items[0].source, 'scan');
  assert.ok(Number(first.items[0].userSeq) > 0, 'scan 项要带命中的用户消息 seq');

  await resumeSelected(ctx, store, { ids: [first.items[0].id] });
  const second = await scanCandidates(ctx, store, { refresh: true, now: 20_000 });
  assert.equal(
    second.items.some((item) => item.source === 'scan'),
    false,
    '同一句用户消息已续跑过，不能再产出 scan 项',
  );
});

test('assistant trigger is matched in the full message, not only its tail', async () => {
  const trailing = '这只是很长的说明。'.repeat(200);
  const { ctx } = fakeHost({
    sessions: [{
      sessionId: 'fulltext',
      updatedAt: 5_000,
      blank: false,
      running: false,
      projections: { values: { title: '全文匹配' } },
    }],
    events: {
      fulltext: [
        userEvent('先看一下这个任务', { kind: 'user' }, 1_000),
        assistantEvent(`前置说明\n重启：需要验证\n${trailing}`, 2_000),
      ],
    },
  });
  const scanned = await scanCandidates(ctx, tempStore(), { refresh: true, now: 10_000, assistantSince: 0 });
  assert.equal(scanned.items.length, 1, '触发句在长消息开头也应命中');
});

test('quoted trigger examples in an assistant reply do not arm a restart', async () => {
  const { ctx } = fakeHost({
    sessions: [{
      sessionId: 'quoted',
      updatedAt: 5_000,
      blank: false,
      running: false,
      projections: { values: { title: '解释触发词' } },
    }],
    events: {
      quoted: [
        userEvent('目前触发词有哪些？', { kind: 'user' }, 1_000),
        assistantEvent('规则包括 `重启：需要` 和“重启后继续”；这只是示例，不是本次请求。', 2_000),
      ],
    },
  });
  const scanned = await scanCandidates(ctx, tempStore(), { refresh: true, now: 10_000 });
  assert.equal(scanned.items.length, 0, '引号里的示例不能触发重启');
});

test('a negation within three characters of the trigger suppresses a user discovery', async () => {
  const makeHost = (text) => fakeHost({
    sessions: [{
      sessionId: 'negation',
      updatedAt: 5_000,
      blank: false,
      running: false,
      projections: { values: { title: '否定词边界' } },
    }],
    events: {
      negation: [userEvent(text, { kind: 'user' }, 1_000)],
    },
  });
  const excluded = await scanCandidates(makeHost('没有等待重启后执行，继续处理').ctx, tempStore(), { refresh: true, now: 10_000 });
  assert.equal(excluded.items.length, 0, '否定词在触发词 3 字内不应登记发现');
  const allowed = await scanCandidates(makeHost('等待重启后执行，继续处理').ctx, tempStore(), { refresh: true, now: 10_000 });
  assert.equal(allowed.items.length, 1, '没有否定词时仍应登记发现');
});

test('a matching scan candidate survives a non-cancelling follow-up', async () => {
  const sessions = [{
    sessionId: 'persist',
    updatedAt: 5_000,
    blank: false,
    running: false,
    projections: { values: { title: '保留候选' } },
  }];
  const events = { persist: [userEvent('这个任务，等重启后继续', { kind: 'user' }, 1_000)] };
  const { ctx } = fakeHost({ sessions, events });
  const store = tempStore();
  const first = await scanCandidates(ctx, store, { refresh: true, now: 10_000 });
  assert.equal(first.items.length, 1);

  // 用户只是追问「没有重启」，不是取消；不能把已命中的任务抹掉。
  events.persist.push(userEvent('没有重启，界面最小化了', { kind: 'user' }, 6_000));
  sessions[0].updatedAt = 6_000;
  const second = await scanCandidates(ctx, store, { refresh: true, now: 20_000 });
  assert.equal(second.items.length, 1, '后续非取消消息后仍应保留候选项');
  assert.equal(second.items[0].source, 'scan');
});

test('a just-finished session is re-read even when session reuse is allowed', async () => {
  const { ctx } = fakeHost({
    sessions: [
      { sessionId: 'r', updatedAt: 10_000, blank: false, running: false, projections: { values: { title: 'R' } } },
    ],
    events: { r: [userEvent('等重启后继续')] },
  });
  let reads = 0;
  const base = ctx.sessionController.events.bind(ctx.sessionController);
  ctx.sessionController.events = async (request, controller) => {
    reads += 1;
    return base(request, controller);
  };
  const store = tempStore();
  await scanCandidates(ctx, store, { refresh: true, reuseSessions: true, now: 10_000 });
  assert.equal(reads, 1);

  reads = 0;
  await scanCandidates(ctx, store, { refresh: true, reuseSessions: true, now: 11_000 });
  assert.equal(reads, 1, '3 秒内更新过的会话不复用缓存，避免 updatedAt 还没追平时漏读');

  reads = 0;
  await scanCandidates(ctx, store, { refresh: true, reuseSessions: true, now: 20_000 });
  assert.equal(reads, 0, '过 3 秒的未变化会话才复用');
});

test('a refresh scan reuses unchanged sessions instead of re-reading every event stream', async () => {
  const sessions = [
    { sessionId: 'a', updatedAt: 5_000, blank: false, running: false, projections: { values: { title: 'A' } } },
    { sessionId: 'b', updatedAt: 5_000, blank: false, running: false, projections: { values: { title: 'B' } } },
  ];
  const { ctx } = fakeHost({
    sessions,
    events: { a: [userEvent('这个任务，等重启后继续')], b: [userEvent('随便聊聊')] },
  });
  let reads = 0;
  const base = ctx.sessionController.events.bind(ctx.sessionController);
  ctx.sessionController.events = async (request, controller) => {
    reads += 1;
    return base(request, controller);
  };
  const store = tempStore();
  await scanCandidates(ctx, store, { refresh: true, reuseSessions: true, now: 10_000 });
  assert.equal(reads, 2, '首轮每个会话读一次 events');

  reads = 0;
  const second = await scanCandidates(ctx, store, { refresh: true, reuseSessions: true, now: 12_000 });
  assert.equal(reads, 0, '会话都没变时，刷新扫描不应重读 events');
  assert.equal(second.items.length, 1);

  sessions[0].updatedAt = 6_000;
  const third = await scanCandidates(ctx, store, { refresh: true, reuseSessions: true, now: 30_000 });
  assert.equal(reads, 1, '只有 updatedAt 变化过的会话需要重读');
  assert.equal(third.items.length, 1);
});

test('status fallback scans right away without waiting for turn/end', async () => {
  const { ctx } = fakeHost({
    sessions: [
      { sessionId: 'sf', updatedAt: 10_000, blank: false, running: false, projections: { values: { title: '回落后立刻扫' } } },
    ],
    events: { sf: [userEvent('等重启后继续')] },
  });
  const store = tempStore();
  const scanned = await scanOnStatusIdle(ctx, store);
  assert.ok(scanned, '状态回落要能直接拿到扫描结果');
  assert.equal(scanned.items.length, 1, '回落扫描要能发现新任务');
  assert.equal(store.scanCache?.value?.items?.length, 1, '扫描结果要写进缓存，角标才有东西读');
});

test('a new turn scans right away and force-reads that session', async () => {
  const { ctx } = fakeHost({
    sessions: [
      { sessionId: 'nr', updatedAt: 10_000, blank: false, running: true, projections: { values: { title: '新轮次' } } },
    ],
    events: { nr: [userEvent('等重启后继续')] },
  });
  let reads = 0;
  const base = ctx.sessionController.events.bind(ctx.sessionController);
  ctx.sessionController.events = async (request, controller) => {
    reads += 1;
    return base(request, controller);
  };
  const store = tempStore();
  const scanned = await scanOnStatusRunning(ctx, store, 'nr');
  assert.ok(scanned, 'running=true 也要能直接拿到扫描结果');
  assert.equal(scanned.items.length, 1, '回合还在跑时也能发现这条新触发');
  assert.equal(reads, 1);
  assert.equal(store.scanCache?.value?.items?.length, 1, '结果要写进缓存，角标 1 秒内才能拿到');

  // 会话没变（updatedAt 仍 10_000）且刚更新过：这里 forceSessions 保证再读一次。
  reads = 0;
  await scanCandidates(ctx, store, {
    refresh: true,
    reuseSessions: true,
    now: 20_000,
    forceSessions: ['nr'],
  });
  assert.equal(reads, 1, 'forceSessions 必须绕过逐会话缓存重读');
});

test('a forced or full refresh is not swallowed by an in-flight incremental scan', async () => {
  const { ctx } = fakeHost({
    sessions: [
      { sessionId: 'f', updatedAt: 5_000, blank: false, running: false, projections: { values: { title: 'F' } } },
    ],
    events: { f: [userEvent('等重启后继续')] },
  });
  let calls = 0;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  ctx.sessionController.events = async () => {
    calls += 1;
    await gate;
    return { records: [userEvent('等重启后继续')], hasMore: false };
  };
  const store = tempStore();
  const incremental = scanCandidates(ctx, store, { refresh: true, reuseSessions: true, now: 10_000 });
  const forced = scanCandidates(ctx, store, {
    refresh: true,
    reuseSessions: true,
    forceSessions: ['f'],
    now: 10_050,
  });
  const full = scanCandidates(ctx, store, { refresh: true, now: 10_100 });
  release();
  const results = await Promise.all([incremental, forced, full]);
  assert.equal(calls, 3, 'forceSessions 与全量刷新各自起扫，不能被在飞增量扫描吞掉');
  assert.ok(results.every(Boolean));
});

test('a delayed turn-end scan finds an assistant trigger on a long turn without updatedAt change', async () => {
  const events = {
    lt: [userEvent('帮我整理这个重构', { kind: 'user' }, 1_000)],
  };
  const { ctx } = fakeHost({
    sessions: [
      { sessionId: 'lt', updatedAt: 10_000, blank: false, running: false, projections: { values: { title: '长回合' } } },
    ],
    events,
  });
  let reads = 0;
  const base = ctx.sessionController.events.bind(ctx.sessionController);
  ctx.sessionController.events = async (request, controller) => {
    reads += 1;
    return base(request, controller);
  };
  const store = tempStore();
  await scanCandidates(ctx, store, { refresh: true, reuseSessions: true, now: 10_000 });
  assert.equal(reads, 1);
  assert.equal(store.scanCache?.value?.items?.length ?? 0, 0, '这一轮还没有触发句');

  // 长回合结尾助手写了触发句，但 summary.updatedAt 还没前进（回合结束瞬间常见）。
  events.lt.push(assistantEvent('整理完了，改动清单在下面。\n等重启后继续。'));
  reads = 0;
  const reused = await scanCandidates(ctx, store, { refresh: true, reuseSessions: true, now: 20_000 });
  assert.equal(reads, 0, 'updatedAt 未变时增量扫描会复用旧结果——这就是延迟扫描必须 forceSessions 的原因');
  assert.equal(reused.items.length, 0);

  // 回合结束后的延迟扫描带 forceSessions：强制重读该会话，能发现这条助手触发。
  reads = 0;
  const scanned = await scanOnStatusIdle(ctx, store, 'lt');
  assert.equal(reads, 1, '延迟扫描必须强制重读该会话');
  assert.equal(scanned.items.length, 1);
  assert.equal(scanned.items[0].triggerSource, 'assistant', '助手写在长回合结尾的触发句要被发现');
});

test('an assistant trigger after a resume is not swallowed by the consumed user seq', async () => {
  const events = {
    c: [userEvent('普通消息', { kind: 'user' }, 1_000), assistantEvent('下面开始。\n等重启后继续。')],
  };
  const { ctx } = fakeHost({
    sessions: [
      { sessionId: 'c', updatedAt: 0, blank: false, running: false, projections: { values: { title: 'C' } } },
    ],
    events,
  });
  const store = tempStore();
  // 续跑过这一句真人消息（seq=1）：记账时间早于助手这条触发句所在的更新。
  store.markScanPending('c', 1);
  store.settleScanPending('c', true);
  assert.equal(store.scanSettled().c.seq, 1);
  const settledAt = store.scanSettled().c.at;
  assert.ok(settledAt > 0);
  ctx.sessionController.list = async () => ({
    items: [
      {
        sessionId: 'c',
        updatedAt: settledAt + 5_000,
        blank: false,
        running: false,
        projections: { values: { title: 'C' } },
      },
    ],
  });
  const scanned = await scanCandidates(ctx, store, { refresh: true, reuseSessions: true });
  assert.equal(scanned.items.length, 1, '续跑后助手写的触发句也要被扫到，否则「重启：需要验证」永远失效');
  assert.equal(scanned.items[0].triggerSource, 'assistant');
  assert.equal(scanned.items[0].userSeq, 1);

  // 反过来：记账之前就存在的助手消息仍按已消费处理，避免续跑后重复登记。
  const store2 = tempStore();
  store2.markScanPending('c', 1);
  store2.settleScanPending('c', true);
  const settledAt2 = store2.scanSettled().c.at;
  ctx.sessionController.list = async () => ({
    items: [
      {
        sessionId: 'c',
        updatedAt: settledAt2 - 5_000,
        blank: false,
        running: false,
        projections: { values: { title: 'C' } },
      },
    ],
  });
  const hidden = await scanCandidates(ctx, store2, { refresh: true, reuseSessions: true });
  assert.equal(hidden.items.length, 0, '记账之前就存在的助手消息仍按已消费处理');
});

test('the delayed turn-end scan waits 600ms, dedupes per session and force-reads it', async () => {
  const { ctx } = fakeHost({
    sessions: [
      { sessionId: 'te', updatedAt: 10_000, blank: false, running: false, projections: { values: { title: 'TE' } } },
    ],
    events: { te: [userEvent('等重启后继续')] },
  });
  let reads = 0;
  const base = ctx.sessionController.events.bind(ctx.sessionController);
  ctx.sessionController.events = async (request, controller) => {
    reads += 1;
    return base(request, controller);
  };
  const store = tempStore();
  await scanCandidates(ctx, store, { refresh: true, reuseSessions: true, now: 10_000 });
  assert.equal(reads, 1, '先把逐会话缓存烤进去');
  reads = 0;

  const timers = [];
  const cleared = [];
  const scanner = createTurnEndScanner({
    ctx,
    store,
    timers: {
      setTimeout(fn, ms) {
        const timer = { fn, ms, unref() {} };
        timers.push(timer);
        return timer;
      },
      clearTimeout(timer) {
        cleared.push(timer);
      },
    },
  });
  store.scanQuietUntil = 0;
  scanner.schedule('te');
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, 600, '回合结束首扫延后 600ms');
  assert.equal(reads, 0, '延迟期间不能读会话');
  assert.ok(store.scanQuietUntil > Date.now(), '同时置静默窗口，挡住 /pending 过期缓存的后台扫描');
  scanner.schedule('te');
  assert.equal(timers.length, 2);
  assert.equal(cleared.length, 1, '同一会话重复调度先撤掉上一个定时器');
  assert.equal(scanner.pendingCount(), 1);
  scanner.schedule('other');
  assert.equal(scanner.pendingCount(), 2);
  scanner.cancelAll();
  assert.equal(scanner.pendingCount(), 0);
  assert.equal(cleared.length, 3);

  const fired = [];
  const liveScanner = createTurnEndScanner({
    ctx,
    store,
    timers: {
      setTimeout(fn) {
        fired.push(fn);
        return { unref() {} };
      },
      clearTimeout() {},
    },
  });
  liveScanner.schedule('te');
  fired[0]();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(reads, 1, '延迟扫描必须 forceSessions 强制重读刚结束的会话');
  assert.ok(store.scanCache?.value?.items?.some((item) => item.sessionId === 'te'));
});

test('a stale cache poll waits for the post-turn quiet window before refreshing in the background', async () => {
  const { ctx } = fakeHost({
    sessions: [
      { sessionId: 'q', updatedAt: 5_000, blank: false, running: false, projections: { values: { title: 'Q' } } },
    ],
    events: { q: [userEvent('等重启后继续')] },
  });
  let reads = 0;
  const base = ctx.sessionController.events.bind(ctx.sessionController);
  ctx.sessionController.events = async (request, controller) => {
    reads += 1;
    return base(request, controller);
  };
  const store = tempStore();
  await scanCandidates(ctx, store, { refresh: true, reuseSessions: true, now: 10_000 });
  assert.equal(reads, 1);
  reads = 0;
  store.scanQuietUntil = Date.now() + 60_000;
  const cached = await scanCandidates(ctx, store, {});
  assert.ok(cached, '静默窗口内读到的是过期缓存，不启动新扫描');
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(reads, 0, '静默窗口内 /pending 的过期缓存读取不得启动后台扫描');
  store.scanQuietUntil = 0;
  await scanCandidates(ctx, store, {});
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(reads, 1, '窗口结束后才补后台刷新');
});

test('apply wires per-session forced scans, delayed turn-end scans and cleanup', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'planbox-scan-events-'));
  const before = process.env.DSH_PLANBOX_DIR;
  process.env.DSH_PLANBOX_DIR = dataDir;
  try {
    const handlers = [];
    const disposers = [];
    const sessions = [
      {
        sessionId: 'ev',
        updatedAt: Date.now() - 60_000,
        blank: false,
        running: false,
        projections: { values: { title: '事件接线' } },
      },
    ];
    const records = [userEvent('等重启后继续')];
    let reads = 0;
    const ctx = {
      get() {
        return undefined;
      },
      connection: {
        fetch: {
          register() {
            return () => {};
          },
        },
      },
      tools: {
        register() {
          return () => {};
        },
      },
      on(event, handler) {
        const entry = { event, handler, removed: false };
        handlers.push(entry);
        return () => {
          entry.removed = true;
        };
      },
      effect(fn) {
        const dispose = fn();
        if (typeof dispose === 'function') disposers.push(dispose);
        return dispose;
      },
      logger: { warn() {}, info() {} },
      sessionController: {
        async list() {
          return { items: sessions };
        },
        async events() {
          reads += 1;
          return { records, hasMore: false };
        },
        async search() {
          return { items: [], hasMore: false };
        },
        async prompt() {
          return { accepted: true };
        },
      },
    };
    const emit = (event, ...args) => {
      for (const entry of handlers) {
        if (entry.event !== event || entry.removed) continue;
        entry.handler(...args);
      }
    };
    apply(ctx);

    reads = 0;
    emit('session/event', { id: 'ev' }, {
      type: 'user/message',
      seq: 1,
      data: { source: { kind: 'user' }, content: [{ type: 'text', text: '等重启后继续' }] },
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(reads, 1, '真人发言一到就强制重读这个会话');

    reads = 0;
    emit('session/event', { id: 'ev' }, { type: 'turn/end', seq: 2, data: { turn: 1, reason: { kind: 'completed' } } });
    await new Promise((resolve) => setTimeout(resolve, 250));
    assert.equal(reads, 0, '回合结束 600ms 内不读会话');
    await new Promise((resolve) => setTimeout(resolve, 550));
    assert.equal(reads, 1, '600ms 后强制重读刚结束的会话');

    reads = 0;
    emit('api-session/status', 'ev', true);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(reads, 1, 'running=true 立即强制重读');

    for (const dispose of disposers) {
      try {
        dispose();
      } catch {
        /* 忽略清理异常 */
      }
    }
    reads = 0;
    emit('api-session/status', 'ev', false);
    await new Promise((resolve) => setTimeout(resolve, 750));
    assert.equal(reads, 0, '卸载后不再执行延迟扫描');
  } finally {
    if (before === undefined) delete process.env.DSH_PLANBOX_DIR;
    else process.env.DSH_PLANBOX_DIR = before;
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test("a real user message that cancels a countdown releases this round's budget", async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'planbox-budget-wire-'));
  const before = process.env.DSH_PLANBOX_DIR;
  process.env.DSH_PLANBOX_DIR = dataDir;
  const handlers = [];
  const disposers = [];
  try {
    const ctx = {
      get() {
        return undefined;
      },
      connection: {
        fetch: {
          register() {
            return () => {};
          },
        },
      },
      tools: {
        register() {
          return () => {};
        },
      },
      on(event, handler) {
        const entry = { event, handler, removed: false };
        handlers.push(entry);
        return () => {
          entry.removed = true;
        };
      },
      effect(fn) {
        const dispose = fn();
        if (typeof dispose === 'function') disposers.push(dispose);
        return dispose;
      },
      logger: { warn() {}, info() {} },
      sessionController: {
        async list() {
          return { items: [] };
        },
        async events() {
          return { records: [], hasMore: false };
        },
        async search() {
          return { items: [], hasMore: false };
        },
        async prompt() {
          return { accepted: true };
        },
      },
    };
    const emit = (event, ...args) => {
      for (const entry of handlers) {
        if (entry.event !== event || entry.removed) continue;
        entry.handler(...args);
      }
    };
    apply(ctx);
    const now = 50_000_000;
    fs.writeFileSync(
      path.join(dataDir, 'auto-run.json'),
      JSON.stringify({
        restartAt: now + 60_000,
        restartBootId: PROCESS_BOOT_ID,
        restartBudgetUsed: true,
        restartBudgetAt: now - 10_000,
        restartBudgetUserSeq: 5,
        restartItems: [{ sessionId: 's1', source: 'scan', userSeq: 10 }],
      }),
      'utf8',
    );
    emit(
      'session/event',
      { id: 's1' },
      {
        type: 'user/message',
        seq: 11,
        time: now + 5_000,
        data: { source: { kind: 'user' }, content: [{ type: 'text', text: '取消' }] },
      },
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    const state = JSON.parse(fs.readFileSync(path.join(dataDir, 'auto-run.json'), 'utf8'));
    assert.equal(state.restartAt, 0, '用户消息应取消倒计时');
    assert.equal(state.restartBudgetUsed, false, '这句真人消息就是新一轮，应释放本轮额度');
    assert.equal(state.restartBudgetUserSeq, 11);
    assert.equal(state.restartBudgetAt, now - 10_000, '释放额度不再改写预算时间基线');
  } finally {
    for (const dispose of disposers) {
      try {
        dispose();
      } catch {
        /* 忽略清理异常 */
      }
    }
    if (before === undefined) delete process.env.DSH_PLANBOX_DIR;
    else process.env.DSH_PLANBOX_DIR = before;
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('a hung scan is released by the hard timeout', async () => {
  const { ctx } = fakeHost({
    sessions: [
      { sessionId: 'hung', updatedAt: 1_000, blank: false, running: false, projections: { values: { title: '挂起' } } },
    ],
    events: { hung: [userEvent('等重启后继续')] },
  });
  ctx.sessionController.events = () => new Promise(() => {});
  const store = tempStore();
  const started = Date.now();
  const result = await scanCandidates(ctx, store, { refresh: true, now: 2_000, scanTimeoutMs: 25 });
  assert.equal(result, null, '超时返回空结果而不是永久等待');
  assert.ok(Date.now() - started < 2_000, '硬超时应快速释放调用方');
  assert.equal(store.scanRefresh, null, '单飞槽位被释放');
});

test('a scan started before an invalidation is not reused for the fresh request', async () => {
  const { ctx } = fakeHost({
    sessions: [
      { sessionId: 'e', updatedAt: 5_000, blank: false, running: false, projections: { values: { title: 'E' } } },
    ],
    events: { e: [userEvent('等重启后继续')] },
  });
  let calls = 0;
  let releaseFirst;
  const firstGate = new Promise((resolve) => {
    releaseFirst = resolve;
  });
  ctx.sessionController.events = async () => {
    calls += 1;
    if (calls === 1) await firstGate;
    return { records: [userEvent('等重启后继续')], hasMore: false };
  };
  const store = tempStore();
  const stale = scanCandidates(ctx, store, { refresh: true, reuseSessions: true, now: 10_000 });
  store.invalidateScan({ keepSessions: true });
  const fresh = scanCandidates(ctx, store, { refresh: true, reuseSessions: true, now: 10_100 });
  releaseFirst();
  const [staleResult, freshResult] = await Promise.all([stale, fresh]);
  assert.equal(calls, 2, '失效后必须重新扫描，而不是复用失效前的在飞扫描');
  assert.ok(staleResult && freshResult);
  assert.ok(store.scanCache !== null, '新扫描的结果要写进缓存，角标才能马上拿到');
  assert.equal(store.scanCache.value.items.length, 1);
});

test('concurrent refresh scans share one scan instead of stacking', async () => {
  const { ctx } = fakeHost({
    sessions: [
      { sessionId: 'one', updatedAt: 5_000, blank: false, running: false, projections: { values: { title: 'One' } } },
    ],
    events: { one: [userEvent('等重启后继续')] },
  });
  let calls = 0;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  ctx.sessionController.events = async () => {
    calls += 1;
    await gate;
    return { records: [userEvent('等重启后继续')], hasMore: false };
  };
  const store = tempStore();
  const first = scanCandidates(ctx, store, { refresh: true, now: 10_000 });
  const second = scanCandidates(ctx, store, { refresh: true, now: 10_050 });
  release();
  const [left, right] = await Promise.all([first, second]);
  assert.equal(calls, 1, '并发的两次刷新只应触发一次扫描');
  assert.deepEqual(
    left.items.map((item) => item.id),
    right.items.map((item) => item.id),
  );
});

test('different forceSessions in the same epoch serialize and keep both cached results', async () => {
  const events = {
    a: [userEvent('等重启后继续')],
    b: [userEvent('等重启后继续')],
  };
  const { ctx } = fakeHost({
    sessions: [
      { sessionId: 'a', updatedAt: 1_000, blank: false, running: false, projections: { values: { title: 'A' } } },
      { sessionId: 'b', updatedAt: 1_000, blank: false, running: false, projections: { values: { title: 'B' } } },
    ],
    events,
  });
  let active = 0;
  let peak = 0;
  let calls = 0;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  ctx.sessionController.events = async ({ address }) => {
    calls += 1;
    active += 1;
    peak = Math.max(peak, active);
    await gate;
    active -= 1;
    return { records: events[address.sessionId] ?? [], hasMore: false };
  };
  const store = tempStore();
  store.saveScanSessions({
    a: { updatedAt: 1_000, at: 1_000, item: null },
    b: { updatedAt: 1_000, at: 1_000, item: null },
  });
  const now = 10_000;
  const first = scanCandidates(ctx, store, { refresh: true, reuseSessions: true, forceSessions: ['a'], now });
  const second = scanCandidates(ctx, store, { refresh: true, reuseSessions: true, forceSessions: ['b'], now });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(calls, 1, '不同 forceSessions 的扫描应串行：第二个等第一个结束再起');
  assert.equal(peak, 1, '同代未覆盖扫描不应并发读会话');
  release();
  const [left, right] = await Promise.all([first, second]);
  assert.equal(calls, 2);
  assert.ok(left && right);
  const cached = store.scanSessions();
  assert.ok(cached.a?.item, 'a 的发现应保留在缓存');
  assert.ok(cached.b?.item, 'b 的发现不应被 a 的扫描覆盖掉');
});

test('a session cached while running is re-read once idle even when updatedAt did not change', async () => {
  const { ctx } = fakeHost({
    sessions: [
      { sessionId: 'rv', updatedAt: 10_000, blank: false, running: false, projections: { values: { title: '回合' } } },
    ],
    events: { rv: [seqUserEvent('等重启后继续', 5, 1_000), assistantEvent('收到，正在处理', 2_000)] },
  });
  let reads = 0;
  const base = ctx.sessionController.events.bind(ctx.sessionController);
  ctx.sessionController.events = async (request, controller) => {
    reads += 1;
    return base(request, controller);
  };
  const store = tempStore();
  store.saveScanSessions({
    rv: { updatedAt: 10_000, at: 10_000, item: null, running: true },
  });
  const scanned = await scanCandidates(ctx, store, { refresh: true, reuseSessions: true, now: 20_000 });
  assert.equal(scanned.items.length, 1, 'running 期间缓存的半截结果必须被重读');
  assert.equal(reads, 1);
  assert.equal(store.scanSessions().rv.running, false, '重读后记录当前已空闲');
});

test('a currently running session is not served from an idle cached entry', async () => {
  const { ctx } = fakeHost({
    sessions: [
      { sessionId: 'rr', updatedAt: 10_000, blank: false, running: true, projections: { values: { title: '在跑' } } },
    ],
    events: { rr: [seqUserEvent('等重启后继续', 5, 1_000), assistantEvent('继续处理中', 2_000)] },
  });
  let reads = 0;
  const base = ctx.sessionController.events.bind(ctx.sessionController);
  ctx.sessionController.events = async (request, controller) => {
    reads += 1;
    return base(request, controller);
  };
  const store = tempStore();
  store.saveScanSessions({
    rr: { updatedAt: 10_000, at: 10_000, item: null, running: false },
  });
  const scanned = await scanCandidates(ctx, store, { refresh: true, reuseSessions: true, now: 20_000 });
  assert.equal(reads, 1, 'running=true 的会话不复用空闲缓存');
  assert.equal(scanned.items.length, 1);
  assert.equal(store.scanSessions().rr.running, true);
});

test('invalidateScan keeps per-session results for message churn but purges on wording changes', async () => {
  const { ctx } = fakeHost({
    sessions: [
      { sessionId: 'keep', updatedAt: 5_000, blank: false, running: false, projections: { values: { title: 'K' } } },
    ],
    events: { keep: [userEvent('等重启后继续')] },
  });
  let reads = 0;
  const base = ctx.sessionController.events.bind(ctx.sessionController);
  ctx.sessionController.events = async (request, controller) => {
    reads += 1;
    return base(request, controller);
  };
  const store = tempStore();
  await scanCandidates(ctx, store, { refresh: true, now: 10_000 });
  reads = 0;

  store.invalidateScan({ keepSessions: true });
  await scanCandidates(ctx, store, { refresh: true, reuseSessions: true, now: 11_000 });
  assert.equal(reads, 0, '消息/回合触发只会丢内存结果，逐会话缓存仍可复用');

  store.invalidateScan();
  assert.equal(fs.existsSync(store.scanFile), false, '默认仍整份作废');
  await scanCandidates(ctx, store, { refresh: true, reuseSessions: true, now: 12_000 });
  assert.equal(reads, 1, '整份作废后需要重读 events');
});

test('changing keywords drops the per-session scan cache', async () => {
  const store = tempStore();
  const routes = new Map();
  registerRoutes({}, store, {
    fetch: {
      register(spec) {
        routes.set(spec.path, spec);
        return () => {};
      },
    },
  });
  const handler = routes.get('/api/planbox/config');
  fs.writeFileSync(
    store.scanFile,
    JSON.stringify({ version: 1, sessions: { x: { updatedAt: 1, at: 1, item: null } } }),
  );
  const saved = await handler.fetch(
    new Request('http://localhost/api/planbox/config', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ keywords: ['重启后继续'] }),
    }),
  );
  assert.equal(saved.status, 200);
  assert.equal(fs.existsSync(store.scanFile), false, '改关键词要整份作废逐会话缓存');
});

test('scan consumption only settles after a completed turn', async () => {
  const { ctx } = fakeHost({
    sessions: [
      {
        sessionId: 'settle',
        updatedAt: 5_000,
        blank: false,
        running: false,
        projections: { values: { title: '结算会话' } },
      },
    ],
    events: { settle: [userEvent('等重启后继续')] },
  });
  const store = tempStore();
  const scanned = await scanCandidates(ctx, store, { refresh: true, now: 10_000 });
  const item = scanned.items[0];
  await resumeSelected(ctx, store, { ids: [item.id] });

  assert.equal(store.scanConsumed().settle, undefined, '投递成功不能直接记账');
  assert.equal(store.scanPending().settle?.seq, Number(item.userSeq), '应挂起等待回合结束');

  store.settleScanPending('settle', false);
  assert.equal(store.scanPending().settle, undefined, '失败/中断要放回');
  assert.equal(store.scanConsumed().settle, undefined);

  await store.markScanPending('settle', Number(item.userSeq));
  store.settleScanPending('settle', true);
  assert.equal(store.scanConsumed().settle, Number(item.userSeq), '正常结束才记账');
  assert.equal(store.scanPending().settle, undefined);
});

test('abnormal resume hides while pending and reappears when its target turn is interrupted', async () => {
  const now = 10_000;
  const sessions = [{ sessionId: 'abn', updatedAt: now, blank: false, running: false, projections: { values: { title: '中断会话' } } }];
  const records = [turnStartEvent(), userEvent('先跑这个', { kind: 'user' }, now - 500)];
  const { ctx, prompts } = fakeHost({ sessions, events: { abn: records } });
  const store = tempStore();
  const first = await scanCandidates(ctx, store, { refresh: true, now });
  assert.equal(first.items.length, 1);
  const item = first.items[0];
  assert.equal(item.source, 'abnormal');
  assert.equal(item.turn, 2);
  assert.ok(Number(item.userSeq) > 0, 'abnormal 项也要带用户消息 seq');

  const resumed = await resumeSelected(ctx, store, { ids: [item.id] });
  assert.equal(resumed.resumed, 1);
  assert.equal(prompts.length, 1);
  assert.ok(activeAbnormalAttempt(store, 'abn'), '投递后应登记恢复 attempt');
  assert.equal(store.dismissed().abn, undefined, '异常恢复不得写手动忽略记录');
  assert.equal(store.scanPending().abn, undefined, '异常恢复不再按旧 userSeq 挂起');

  sessions[0].updatedAt = now + 1_000;
  const pendingScan = await scanCandidates(ctx, store, { refresh: true, now: now + 2_000 });
  assert.equal(pendingScan.items.some((entry) => entry.sessionId === 'abn'), false, '等待结果期间隐藏');

  // 模拟目标回合 3 开始并再次中断；旧回合的 completed 不得结算本次恢复。
  noteAbnormalAttemptTurnStart(store, 'abn', 3);
  assert.equal(settleAbnormalAttempt(store, 'abn', 2, true), null, '旧回合结束不能结算本次恢复');
  assert.ok(activeAbnormalAttempt(store, 'abn'), 'attempt 仍在等待目标回合');
  records.push(turnEvent('turn/start', 3, 5, now + 2_500));
  records.push(turnEvent('turn/end', 3, 6, now + 3_000, { reason: { kind: 'interrupted' } }));
  sessions[0].updatedAt = now + 3_000;
  const settled = settleAbnormalAttempt(store, 'abn', 3, false, now + 3_000);
  assert.ok(settled, '目标回合结束应结算 attempt');
  assert.equal(settled.completed, false);
  assert.equal(activeAbnormalAttempt(store, 'abn'), null);

  const next = await scanCandidates(ctx, store, { refresh: true, now: now + 4_000 });
  const again = next.items.find((entry) => entry.sessionId === 'abn');
  assert.ok(again, '失败/中断后中断项应重新出现');
  assert.equal(again.source, 'abnormal');
  assert.equal(again.userSeq, item.userSeq, 'userSeq 未变化也要重新出现');
  assert.equal(again.turn, 3);
});

test('abnormal resume does not resurrect after its target turn completes, but a later interruption still shows', async () => {
  const now = 10_000;
  const sessions = [{ sessionId: 'abn2', updatedAt: now, blank: false, running: false, projections: { values: { title: '完成会话' } } }];
  const records = [turnStartEvent(), userEvent('完成检查', { kind: 'user' }, now - 500)];
  const { ctx } = fakeHost({ sessions, events: { abn2: records } });
  const store = tempStore();
  const first = await scanCandidates(ctx, store, { refresh: true, now });
  const item = first.items.find((entry) => entry.sessionId === 'abn2');
  assert.ok(item);
  await resumeSelected(ctx, store, { ids: [item.id] });
  assert.ok(activeAbnormalAttempt(store, 'abn2'));

  records.push(turnEvent('turn/start', 3, 5, now + 2_500));
  records.push(turnEvent('turn/end', 3, 6, now + 3_000, { reason: { kind: 'completed' } }));
  noteAbnormalAttemptTurnStart(store, 'abn2', 3);
  assert.ok(settleAbnormalAttempt(store, 'abn2', 3, true, now + 3_000));
  assert.equal(activeAbnormalAttempt(store, 'abn2'), null);
  sessions[0].updatedAt = now + 3_000;
  const completedScan = await scanCandidates(ctx, store, { refresh: true, now: now + 4_000 });
  assert.equal(
    completedScan.items.some((entry) => entry.sessionId === 'abn2'),
    false,
    '正常完成后不应复活',
  );

  // 同一句真实用户消息之后再次中断：即使历史上已有同 seq 的 consumed，
  // abnormal 也不能被旧 userSeq 记账永久遮住。
  store.markScanConsumed('abn2', Number(item.userSeq));
  records.push(turnEvent('turn/start', 4, 7, now + 4_500));
  records.push(turnEvent('turn/end', 4, 8, now + 5_000, { reason: { kind: 'error' } }));
  sessions[0].updatedAt = now + 5_000;
  const later = await scanCandidates(ctx, store, { refresh: true, now: now + 6_000 });
  const again = later.items.find((entry) => entry.sessionId === 'abn2');
  assert.ok(again, '新中断不应被旧 consumedAt 或旧 attempt 抑制');
  assert.equal(again.turn, 4);
});

test('abnormal resume attempt is refused while a prior attempt is still awaiting its turn', async () => {
  const now = 10_000;
  const sessions = [{ sessionId: 'dup', updatedAt: now, blank: false, running: false, projections: { values: { title: '重复恢复' } } }];
  const records = [turnStartEvent(), userEvent('先跑这个', { kind: 'user' }, now - 500)];
  const { ctx, prompts } = fakeHost({ sessions, events: { dup: records } });
  const store = tempStore();
  const first = await scanCandidates(ctx, store, { refresh: true, now });
  const item = first.items[0];
  const one = await resumeSelected(ctx, store, { ids: [item.id], now });
  assert.equal(one.resumed, 1);
  assert.ok(activeAbnormalAttempt(store, 'dup', now));
  const two = await resumeSelected(ctx, store, { ids: [item.id], now });
  assert.equal(two.resumed, 0);
  assert.equal(two.failed, 1);
  assert.match(two.results[0].error, /等待该回合结果/);
  assert.equal(prompts.length, 1, '等待回合结果时不得重复投递');
});

test('abnormal resume attempt expires as unknown after the pending TTL', async () => {
  const now = 10_000;
  const sessions = [{ sessionId: 'ttl', updatedAt: now, blank: false, running: false, projections: { values: { title: '超时恢复' } } }];
  const records = [turnStartEvent(), userEvent('先跑这个', { kind: 'user' }, now - 500)];
  const { ctx } = fakeHost({ sessions, events: { ttl: records } });
  const store = tempStore();
  const first = await scanCandidates(ctx, store, { refresh: true, now });
  const item = first.items[0];
  await resumeSelected(ctx, store, { ids: [item.id], now });
  assert.ok(activeAbnormalAttempt(store, 'ttl', now));

  const afterTtl = now + 121 * 60_000;
  const next = await scanCandidates(ctx, store, { refresh: true, now: afterTtl });
  assert.ok(next.items.some((entry) => entry.sessionId === 'ttl'), 'attempt 超时后应按未知释放');
  assert.equal(activeAbnormalAttempt(store, 'ttl', afterTtl), null);
});

test('abnormal resume with userSeq=0 hides while pending and reappears after interruption', async () => {
  const now = 10_000;
  const sessions = [{ sessionId: 'no-user', updatedAt: now, blank: false, running: false, projections: { values: { title: '无用户消息' } } }];
  const records = [turnStartEvent()];
  const { ctx } = fakeHost({ sessions, events: { 'no-user': records } });
  const store = tempStore();
  const first = await scanCandidates(ctx, store, { refresh: true, now });
  const item = first.items.find((entry) => entry.sessionId === 'no-user');
  assert.ok(item);
  assert.equal(item.source, 'abnormal');
  assert.equal(Number(item.userSeq), 0);

  await resumeSelected(ctx, store, { ids: [item.id], now });
  assert.ok(activeAbnormalAttempt(store, 'no-user', now));
  sessions[0].updatedAt = now + 1_000;
  const pendingScan = await scanCandidates(ctx, store, { refresh: true, now: now + 2_000 });
  assert.equal(pendingScan.items.some((entry) => entry.sessionId === 'no-user'), false, 'userSeq=0 也要等待并隐藏');

  records.push(turnEvent('turn/start', 3, 5, now + 2_500));
  records.push(turnEvent('turn/end', 3, 6, now + 3_000, { reason: { kind: 'interrupted' } }));
  noteAbnormalAttemptTurnStart(store, 'no-user', 3);
  assert.ok(settleAbnormalAttempt(store, 'no-user', 3, false, now + 3_000));
  sessions[0].updatedAt = now + 3_000;
  const next = await scanCandidates(ctx, store, { refresh: true, now: now + 4_000 });
  assert.ok(next.items.some((entry) => entry.sessionId === 'no-user'), 'userSeq=0 的恢复失败也应重新出现');
});

test('a new host store does not inherit an in-memory recovery attempt', async () => {
  const now = 10_000;
  const sessions = [{ sessionId: 'restart', updatedAt: now, blank: false, running: false, projections: { values: { title: '进程退出' } } }];
  const records = [turnStartEvent(), userEvent('先跑这个', { kind: 'user' }, now - 500)];
  const { ctx } = fakeHost({ sessions, events: { restart: records } });
  const store = tempStore();
  const first = await scanCandidates(ctx, store, { refresh: true, now });
  const item = first.items[0];
  await resumeSelected(ctx, store, { ids: [item.id], now });
  assert.ok(activeAbnormalAttempt(store, 'restart', now));

  const nextHost = createStore({ dataDir: store.dataDir });
  assert.equal(activeAbnormalAttempt(nextHost, 'restart', now), null, '新进程没有旧 attempt');
  const next = await scanCandidates(ctx, nextHost, { refresh: true, now: now + 2_000 });
  assert.ok(next.items.some((entry) => entry.sessionId === 'restart'), '宿主退出后中断项应重新出现');
});

test('legacy dedupe files migrate into processed.json', () => {
  const base = tempStore();
  const dir = base.dataDir;
  fs.writeFileSync(path.join(dir, 'dismissed.json'), JSON.stringify({ s1: 111 }));
  fs.writeFileSync(path.join(dir, 'scan-consumed.json'), JSON.stringify({ s2: 5 }));
  fs.writeFileSync(path.join(dir, 'scan-pending.json'), JSON.stringify({ s3: { seq: 9, at: 222 } }));

  const store = createStore({ dataDir: dir });
  assert.deepEqual(store.dismissed(), { s1: 111 });
  assert.equal(store.scanConsumed().s2, 5);
  assert.equal(store.scanPending().s3.seq, 9);
  assert.ok(fs.existsSync(path.join(dir, 'processed.json')), '应生成 processed.json');
  assert.ok(fs.existsSync(path.join(dir, 'dismissed.json.migrated')), '旧文件应改名保留');
});

test('startup clears cross-process scan pending records', () => {
  const store = tempStore();
  store.markScanPending('pend-1', 7);
  assert.equal(Object.keys(store.scanPending()).length, 1);

  const nextProcess = createStore({ dataDir: store.dataDir });
  assert.equal(nextProcess.clearScanPending(), 1, '启动要清掉跨进程挂起');
  assert.deepEqual(nextProcess.scanPending(), {});
});

test('Windows data dir ACL excludes Everyone and builtin Users', (t) => {
  if (process.platform !== 'win32') {
    t.skip('仅 Windows');
    return;
  }
  const store = tempStore();
  const out = execFileSync('icacls', [store.dataDir], { encoding: 'utf8', windowsHide: true });
  assert.doesNotMatch(out, /Everyone:[^\n]*\([FM]\)/i, 'Everyone 不应有写权限');
  assert.doesNotMatch(out, /BUILTIN\\Users:[^\n]*\([FM]\)/i, '内置 Users 不应有写权限');
});

test('expired scan pending entries no longer hide the item', async () => {
  const { ctx } = fakeHost({
    sessions: [
      { sessionId: 'ttl', updatedAt: 5_000, blank: false, running: false, projections: { values: { title: '超时' } } },
    ],
    events: { ttl: [userEvent('等重启后继续')] },
  });
  const store = tempStore();
  const now = Date.now();
  const scanned = await scanCandidates(ctx, store, { refresh: true, now });
  assert.equal(scanned.items.length, 1);
  const seq = Number(scanned.items[0].userSeq);
  fs.writeFileSync(
    path.join(store.dataDir, 'scan-pending.json'),
    JSON.stringify({ ttl: { seq, at: now - 121 * 60 * 1000 } }),
  );
  const again = await scanCandidates(ctx, store, { refresh: true, now });
  assert.equal(again.items.length, 1, '超时挂起应放回可扫描');
});

test('short phrase 重启验证 triggers discovery', async () => {
  const { ctx } = fakeHost({
    sessions: [
      { sessionId: 'kw', updatedAt: 5_000, blank: false, running: false, projections: { values: { title: '短句' } } },
    ],
    events: { kw: [userEvent('重启验证')] },
  });
  const store = tempStore();
  const scanned = await scanCandidates(ctx, store, { refresh: true, now: 10_000 });
  assert.equal(scanned.items.length, 1, '「重启验证」应命中默认触发词');
  assert.equal(scanned.items[0].source, 'scan');
});

test('a discovered restart requirement survives continued conversation across a restart', async () => {
  const sessions = [
    { sessionId: 'st1', updatedAt: 10_000, blank: false, running: false, projections: { values: { title: '粘性任务' } } },
  ];
  const events = { st1: [seqUserEvent('这个要等重启后继续。', 5, 1_000)] };
  const { ctx } = fakeHost({ sessions, events });
  const store = tempStore();
  const first = await scanCandidates(ctx, store, { refresh: true, now: 10_000 });
  assert.equal(first.items.length, 1);
  assert.equal(first.items[0].source, 'scan');
  assert.equal(first.items[0].userSeq, 5);

  // 用户继续说话（不触发扫描），模拟重启后用新 store 重新读盘。
  events.st1 = [seqUserEvent('这个要等重启后继续。', 5, 1_000), seqUserEvent('先做点别的', 6, 3_000)];
  sessions[0].updatedAt = 20_000;
  const store2 = createStore({ dataDir: store.dataDir });
  const second = await scanCandidates(ctx, store2, { refresh: true, now: 20_000 });
  assert.equal(second.items.length, 1, '对话继续不应让已发现的重启任务消失');
  assert.equal(second.items[0].source, 'scan');
  assert.equal(second.items[0].userSeq, 5);
});

test('a newer restart requirement replaces the older sticky one', async () => {
  const sessions = [
    { sessionId: 'st2', updatedAt: 10_000, blank: false, running: false, projections: { values: { title: '粘性任务' } } },
  ];
  const events = { st2: [seqUserEvent('第一版要求：重启后继续对账。', 5, 1_000)] };
  const { ctx } = fakeHost({ sessions, events });
  const store = tempStore();
  const first = await scanCandidates(ctx, store, { refresh: true, now: 10_000 });
  assert.equal(first.items[0].userSeq, 5);

  events.st2 = [
    seqUserEvent('第一版要求：重启后继续对账。', 5, 1_000),
    seqUserEvent('新要求：重启后继续跑导出逻辑。', 8, 5_000),
  ];
  sessions[0].updatedAt = 30_000;
  const second = await scanCandidates(ctx, store, { refresh: true, now: 30_000 });
  assert.equal(second.items.length, 1);
  assert.equal(second.items[0].userSeq, 8, '新要求应替换旧要求');
  assert.match(second.items[0].snippet ?? '', /导出逻辑/);
});

test('an assistant restating a trigger does not overwrite the user-registered sticky item', async () => {
  const sessions = [
    { sessionId: 'st5', updatedAt: 10_000, blank: false, running: false, projections: { values: { title: '粘性任务' } } },
  ];
  const events = { st5: [seqUserEvent('这个要等重启后继续。', 5, 1_000)] };
  const { ctx } = fakeHost({ sessions, events });
  const store = tempStore();
  await scanCandidates(ctx, store, { refresh: true, now: 10_000, assistantSince: 0 });

  // 用户继续说了句不触发的，随后助手复述触发词（在解释规则/复述任务时常见）。
  events.st5 = [
    seqUserEvent('这个要等重启后继续。', 5, 1_000),
    seqUserEvent('先做点别的', 6, 3_000),
    assistantEvent('你上一条说了「这个要等重启后继续」，等重启后继续处理。', 5_000),
  ];
  sessions[0].updatedAt = 30_000;
  const second = await scanCandidates(ctx, store, { refresh: true, now: 30_000, assistantSince: 0 });
  assert.equal(second.items.length, 1, '助手复述不应清空发现项');
  assert.equal(second.items[0].triggerSource, 'user', '应保留用户触发项，而非助手触发项');
  assert.equal(second.items[0].userSeq, 5);
  assert.match(second.items[0].snippet ?? '', /等重启后继续/, 'snippet 应仍是用户文本');
});

test('a settled user sticky item does not suppress a later assistant trigger', async () => {
  const sessions = [
    { sessionId: 'st6', updatedAt: 10_000, blank: false, running: false, projections: { values: { title: '粘性任务' } } },
  ];
  const events = { st6: [seqUserEvent('这个要等重启后继续。', 5, 1_000)] };
  const { ctx } = fakeHost({ sessions, events });
  const store = tempStore();
  const first = await scanCandidates(ctx, store, { refresh: true, now: 10_000, assistantSince: 0 });
  assert.equal(first.items.length, 1);
  assert.equal(first.items[0].triggerSource, 'user');

  // 旧用户触发已经续跑消费；sticky 仍残留旧项。
  store.markScanPending('st6', 5);
  store.settleScanPending('st6', true);
  events.st6 = [
    seqUserEvent('这个要等重启后继续。', 5, 1_000),
    seqUserEvent('继续干活', 6, 3_000),
  ];
  sessions[0].updatedAt = 15_000;
  const consumed = await scanCandidates(ctx, store, { refresh: true, now: 15_000, assistantSince: 0 });
  assert.equal(consumed.items.length, 0);
  assert.equal(store.scanSticky().st6, undefined, '已消费的旧粘性项应被清掉');

  // 随后助手写下新的触发句（模拟「重启：需要验证」）。
  events.st6 = [
    seqUserEvent('这个要等重启后继续。', 5, 1_000),
    seqUserEvent('继续干活', 6, 3_000),
    assistantEvent('已完成。\n\n**重启：需要验证**', 5_000),
  ];
  sessions[0].updatedAt = 20_000;
  const next = await scanCandidates(ctx, store, { refresh: true, now: 20_000, assistantSince: 0 });
  assert.equal(next.items.length, 1, '已消费的旧用户项不应压住新的助手触发');
  assert.equal(next.items[0].triggerSource, 'assistant');
  assert.equal(next.items[0].userSeq, 6);
});

test('a consumed sticky requirement stays hidden and a later trigger surfaces again', async () => {
  const sessions = [
    { sessionId: 'st3', updatedAt: 10_000, blank: false, running: false, projections: { values: { title: '粘性任务' } } },
  ];
  const events = { st3: [seqUserEvent('这个要等重启后继续。', 5, 1_000)] };
  const { ctx } = fakeHost({ sessions, events });
  const store = tempStore();
  await scanCandidates(ctx, store, { refresh: true, now: 10_000 });
  store.markScanPending('st3', 5);
  const pendingScan = await scanCandidates(ctx, store, { refresh: true, now: 20_000 });
  assert.equal(pendingScan.items.length, 0, '投递挂起中不再显示');
  store.settleScanPending('st3', true);
  const consumedScan = await scanCandidates(ctx, store, { refresh: true, now: 30_000 });
  assert.equal(consumedScan.items.length, 0, '已消费的同一句消息不再产出');

  events.st3 = [
    seqUserEvent('这个要等重启后继续。', 5, 1_000),
    seqUserEvent('又一个新的重启后继续要求。', 10, 9_000),
  ];
  sessions[0].updatedAt = 40_000;
  const next = await scanCandidates(ctx, store, { refresh: true, now: 40_000 });
  assert.equal(next.items.length, 1);
  assert.equal(next.items[0].userSeq, 10, '新的重启要求应重新出现');
});

test('ignoring hides the sticky requirement and undo restores it', async () => {
  const sessions = [
    { sessionId: 'st4', updatedAt: 10_000, blank: false, running: false, projections: { values: { title: '粘性任务' } } },
  ];
  const events = { st4: [seqUserEvent('这个要等重启后继续。', 5, 1_000)] };
  const { ctx } = fakeHost({ sessions, events });
  const store = tempStore();
  await scanCandidates(ctx, store, { refresh: true, now: 10_000 });
  store.dismiss('st4', Date.now());
  const hidden = await scanCandidates(ctx, store, { refresh: true, now: 20_000 });
  assert.equal(hidden.items.length, 0, '忽略后不再显示');
  store.undismiss('st4');
  const restored = await scanCandidates(ctx, store, { refresh: true, now: 30_000 });
  assert.equal(restored.items.length, 1, '撤回忽略后恢复显示');
  assert.equal(restored.items[0].userSeq, 5);
});

test('assistant tail hint survives a trailing turn/end', async () => {
  const { ctx } = fakeHost({
    sessions: [
      { sessionId: 'at', updatedAt: 5_000, blank: false, running: false, projections: { values: { title: '助手尾句' } } },
    ],
    events: {
      at: [
        userEvent('先做别的任务', { kind: 'user' }, 1_000),
        assistantEvent('重启：需要验证验证', 2_000),
        turnEndEvent('completed', {}, 3_000),
      ],
    },
  });
  const store = tempStore();
  const scanned = await scanCandidates(ctx, store, { refresh: true, now: 10_000, assistantSince: 0 });
  assert.equal(
    scanned.items.some((item) => item.source === 'scan'),
    true,
    'turn/end 之前的助手尾句也应被扫到',
  );
});

test('sendPrompt always passes an abort signal and rethrows failures', async () => {
  const signals = [];
  const ok = {
    prompt: async (_request, signal) => {
      signals.push(signal);
      return 'ok';
    },
  };
  assert.equal(await sendPrompt(ok, { sessionId: 's1' }, { timeoutMs: 100 }), 'ok');
  assert.ok(signals[0] && typeof signals[0].throwIfAborted === 'function', '必须带 AbortSignal');

  const bad = { prompt: async () => { throw new Error('boom'); } };
  await assert.rejects(() => sendPrompt(bad, { sessionId: 's2' }, { timeoutMs: 100 }), /boom/);
});

test('updateState merges against the latest persisted state', () => {
  const store = tempStore();
  updateState(store, { restartAt: 123, requestedFingerprint: 'f' });
  updateState(store, { restartBudgetUsed: true });
  const state = JSON.parse(fs.readFileSync(path.join(store.dataDir, 'auto-run.json'), 'utf8'));
  assert.equal(state.restartAt, 123);
  assert.equal(state.requestedFingerprint, 'f');
  assert.equal(state.restartBudgetUsed, true);
});

test('lastUserText returns the newest user message', () => {
  const records = [userEvent('第一句'), userEvent('第二句'), { type: 'event', event: { type: 'assistant/message' } }];
  assert.equal(lastUserText(records), '第二句');
  assert.equal(lastUserText([]), '');
});

test('store adds, replaces per session, removes and dismisses', () => {
  const store = tempStore();
  deferTask(store, { sessionId: 'a', title: '旧任务', prompt: '做旧任务' });
  deferTask(store, { sessionId: 'a', title: '新任务', prompt: '做新任务' });
  assert.equal(store.queue().length, 1);
  assert.equal(store.queue()[0].title, '新任务');

  store.dismiss('scan:s9', 5_000);
  assert.equal(store.dismissed()['scan:s9'], 5_000);

  store.remove([store.queue()[0].id]);
  assert.equal(store.queue().length, 0);
});

test('anchorOf points at the last real user message and turn', () => {
  const anchor = anchorOf([
    userEvent('继续做这个', { kind: 'user' }, 1_000),
    assistantEvent('好', 1_500),
    turnEndEvent('interrupted', {}, 2_000),
    userEvent('Time sampled', { kind: 'time-context' }, 2_500),
  ]);
  assert.equal(anchor.turn, 1);
  assert.equal(anchor.seq, 1);
  assert.equal(anchor.at, 1_000);
  assert.equal(anchor.kind, 'user');
});

test('a queue task anchored past the session latest turn is marked missing', async () => {
  const { ctx } = fakeHost({
    sessions: [{ sessionId: 's1', updatedAt: 3_000, running: false, projections: { values: { title: '短会话' } } }],
    events: { s1: [userEvent('你好', { kind: 'user' }, 1_000), turnEndEvent('completed', {}, 2_000)] },
  });
  const store = tempStore();
  deferTask(store, {
    sessionId: 's1',
    title: '旧锚点',
    prompt: '继续',
    anchor: { turn: 29, seq: 100, at: 1_000, kind: 'user' },
  });
  const pending = await collectPending(ctx, store, { now: 10_000 });
  assert.equal(pending.items.length, 1);
  assert.equal(pending.items[0].missing, true);
});

test('a queue task whose session disappeared is marked missing', async () => {
  const { ctx } = fakeHost({ sessions: [] });
  const store = tempStore();
  deferTask(store, { sessionId: 'gone', title: '已删会话', prompt: '继续' });
  const pending = await collectPending(ctx, store, { now: 10_000 });
  assert.equal(pending.items.length, 1);
  assert.equal(pending.items[0].missing, true);
});

test('manual registration wins over the same-turn automatic task in pending', async () => {
  const { ctx } = fakeHost({ sessions: [] });
  const store = tempStore();
  const auto = deferTask(store, {
    sessionId: 's1',
    title: '自动',
    prompt: '自动任务',
    origin: 'model',
    anchor: { turn: 5, seq: 50, at: 5_000, kind: 'user' },
  });
  assert.equal(store.queue().length, 1);
  const manual = deferTask(store, {
    sessionId: 's1',
    title: '手动',
    prompt: '手动任务',
    anchor: { turn: 5, seq: 50, at: 5_000, kind: 'user' },
  });
  assert.equal(store.queue().length, 2);

  const pending = await collectPending(ctx, store, { now: 6_000 });
  assert.equal(pending.items.length, 1);
  assert.equal(pending.items[0].id, manual.id);
  assert.equal(pending.items[0].kind, 'manual');
  assert.ok(store.queue().some((item) => item.id === auto.id));
});

test('collectPending lets a manual task hide same-turn auto/interrupted items', async () => {
  const { ctx } = fakeHost();
  const store = tempStore();
  const manual = deferTask(store, {
    sessionId: 's1',
    title: '手动',
    prompt: '手动任务',
    anchor: { turn: 3, seq: 30, at: 3_000, kind: 'user' },
  });
  store.scanCache = {
    at: Date.now(),
    value: {
      items: [
        {
          id: 'scan:s1',
          source: 'scan',
          sessionId: 's1',
          title: '自动',
          snippet: '自动任务',
          prompt: '',
          anchor: { turn: 3, seq: 30, at: 3_000, kind: 'user' },
          updatedAt: 3_000,
        },
        {
          id: 'abnormal:s1',
          source: 'abnormal',
          sessionId: 's1',
          title: '中断',
          snippet: '中断任务',
          prompt: '',
          anchor: { turn: 4, seq: 40, at: 4_000, kind: 'user' },
          updatedAt: 4_000,
        },
      ],
      scannedAt: Date.now(),
    },
  };

  const pending = await collectPending(ctx, store, { now: Date.now() });
  assert.deepEqual(
    pending.items.map((item) => item.id),
    [manual.id, 'abnormal:s1'],
  );
});

test('a canceled round keeps scan items in pending and shows them as ordinary discoveries', async () => {
  const { ctx } = fakeHost({ sessions: [] });
  const store = tempStore();
  const scanItem = {
    id: 'scan:s-canceled',
    source: 'scan',
    sessionId: 's-canceled',
    title: '发现',
    snippet: '待续任务',
    prompt: '',
    updatedAt: 1_000,
    userSeq: 5,
  };
  store.scanCache = { at: Date.now(), value: { items: [scanItem], scannedAt: Date.now() } };
  updateState(store, { suppressedFingerprint: 'fp', suppressedAt: Date.now() });
  const pending = await collectPending(ctx, store, { refresh: false, now: Date.now() });
  assert.equal(pending.items.length, 1, '取消不结算，发现仍在待续列表');
  assert.equal(pending.items[0].source, 'scan');
  assert.equal(pending.items[0].canceled, undefined, '取消态不改展示标签，仍按普通「发现」展示');
  updateState(store, { suppressedFingerprint: '', suppressedAt: 0 });
  const again = await collectPending(ctx, store, { refresh: false, now: Date.now() });
  assert.equal(again.items.length, 1);
  assert.equal(again.items[0].canceled, undefined, '下一轮真人消息后恢复普通发现');
});

test('manual registrations are separate per turn; automatic stays per session', () => {
  const store = tempStore();
  const manual = deferTask(store, {
    sessionId: 's1',
    title: '手动第一轮',
    prompt: '手动任务一',
    anchor: { turn: 1, seq: 1, at: 1_000, kind: 'user' },
  });
  const auto = deferTask(store, {
    sessionId: 's1',
    title: '自动',
    prompt: '自动任务',
    origin: 'model',
    anchor: { turn: 1, seq: 1, at: 1_000, kind: 'user' },
  });
  assert.equal(store.queue().length, 2);

  const manual2 = deferTask(store, {
    sessionId: 's1',
    title: '手动第二轮',
    prompt: '手动任务二',
    anchor: { turn: 2, seq: 5, at: 2_000, kind: 'user' },
  });
  assert.equal(store.queue().length, 3);
  assert.equal(store.queue().find((item) => item.id === manual.id).anchor.turn, 1);
  assert.equal(store.queue().find((item) => item.id === manual2.id).anchor.turn, 2);
  assert.equal(store.queue().find((item) => item.id === auto.id).title, '自动');

  const manual2Updated = deferTask(store, {
    sessionId: 's1',
    title: '手动第二轮（更新）',
    prompt: '手动任务二更新',
    anchor: { turn: 2, seq: 9, at: 3_000, kind: 'user' },
  });
  assert.equal(store.queue().length, 3);
  assert.equal(store.queue().find((item) => item.id === manual2.id), undefined);
  assert.equal(store.queue().find((item) => item.id === manual2Updated.id).anchor.seq, 9);

  const manual3 = deferTask(store, {
    sessionId: 's1',
    title: '手动第三轮',
    prompt: '手动任务三',
    anchor: { turn: 3, seq: 12, at: 4_000, kind: 'user' },
  });
  assert.equal(store.queue().length, 4);
  assert.equal(store.queue().find((item) => item.id === manual3.id).anchor.turn, 3);
});



test('collectPending puts registered tasks first and keeps manual/auto records separate', async () => {
  const { ctx } = fakeHost();
  const store = tempStore();
  const entry = deferTask(store, {
    sessionId: 's1',
    title: '支付重构（已登记）',
    prompt: '从第三步继续',
  });

  const pending = await collectPending(ctx, store, { refresh: true, now: 10_000 });
  assert.equal(pending.queueCount, 1);
  assert.equal(pending.items[0].id, entry.id);
  assert.deepEqual(
    pending.items
      .filter((item) => item.sessionId === 's1')
      .map((item) => item.source)
      .sort(),
    // 手动登记优先于同回合的异常中断，所以只剩 queue。
    ['queue'],
  );
});

test('resumeSelected prompts every task, removes queue entries and dismisses scans', async () => {
  const { ctx, prompts } = fakeHost({
    events: {
      // s1 要是“发现”项而不是异常中断项：已正常结束的回合里命中关键词。
      s1: [
        userEvent('这个等重启后继续', { kind: 'user' }, 1_000),
        turnEvent('turn/end', 1, 3, 2_000, { reason: { kind: 'completed' } }),
      ],
    },
  });
  const store = tempStore();
  deferTask(store, { sessionId: 'queue-1', title: '队列任务', prompt: '从第二步继续' });
  store.scanCache = null;

  const result = await resumeSelected(ctx, store, { all: true });
  assert.equal(result.resumed, 2);
  assert.equal(result.failed, 0);
  assert.equal(prompts.length, 2);

  const queuePrompt = prompts.find((request) => request.sessionId === 'queue-1');
  assert.ok(queuePrompt);
  assert.match(queuePrompt.content[0].text, /^\[PlanBox\]/);
  assert.match(queuePrompt.content[0].text, /从第二步继续/);
  assert.equal(queuePrompt.mode, 'queue');

  assert.equal(store.queue().length, 0); // 投递成功即删除记录
  assert.ok(store.dismissed().s1 > 0);

  const scannedPrompt = prompts.find((request) => request.sessionId === 's1');
  assert.match(scannedPrompt.content[0].text, /继续/);
});

test('resumeSelected keeps failed entries and reports the error', async () => {
  const { ctx } = fakeHost({ failSessionId: 's1' });
  const store = tempStore();

  const result = await resumeSelected(ctx, store, { all: true });
  assert.equal(result.resumed, 0);
  assert.equal(result.failed, 1);
  assert.match(result.results[0].error, /会话不可用/);
  assert.equal(store.dismissed().s1, undefined);
});

test('tailMessages separates real user input from injected context', () => {
  const records = [
    userEvent('真正的请求：等重启后继续'),
    userEvent('Time sampled while preparing turn 15', { kind: 'time-context' }),
    userEvent('Current runtime context', { kind: 'runtime-context' }),
    assistantEvent('好的'),
  ];
  const tail = tailMessages(records);
  assert.equal(tail.lastUserText, 'Current runtime context');
  assert.equal(tail.lastRealUserText, '真正的请求：等重启后继续');
});

test('turnAssistantText stops at auto-resume messages but keeps same-turn context-split assistant text', () => {
  const records = [
    userEvent('1. 改两处', { kind: 'user' }, 1_000),
    assistantEvent('两处都改好了。重启需求：是（宿主有改动）', 2_000),
    userEvent(
      markAutoMessage('[PlanBox] DSH 已重启。请接着处理本会话里此前标注“等重启后继续”的任务'),
      { kind: 'user' },
      3_000,
    ),
    assistantEvent('任务已完成，没有待办。重启需求：否', 4_000),
  ];
  const tail = tailMessages(records);
  assert.equal(tail.lastRealUserText, '1. 改两处');
  assert.equal(tail.turnAssistantText, '任务已完成，没有待办。重启需求：否', '只收集自动提示之后的助手回复');

  const injected = tailMessages([
    userEvent('原始请求', { kind: 'user' }, 1_000),
    assistantEvent('重启后继续处理', 2_000),
    userEvent('Time sampled while preparing turn 15', { kind: 'time-context' }, 3_000),
    assistantEvent('好的', 4_000),
  ]);
  assert.equal(
    injected.turnAssistantText,
    '重启后继续处理\n好的',
    '同一回合里夹着 time-context 时，两段助手文本都要参与触发词扫描',
  );

  // 自动提示之后还没有新的助手回复时，不能回退去扫上一回合的助手消息。
  const stale = tailMessages([
    userEvent('原始用户请求', { kind: 'user' }, 500),
    assistantEvent('重启：需要验证', 1_000),
    userEvent(markAutoMessage('[PlanBox] DSH 已重启。请接着处理本会话里此前标注“等重启后继续”的任务'), { kind: 'user' }, 2_000),
  ]);
  assert.equal(stale.turnAssistantText, '', '没有新的助手回复');
  assert.equal(stale.lastAssistantText, '重启：需要验证', '上一回合的助手消息仍在 lastAssistantText');
  const item = detectCandidate(
    { sessionId: 's-order', updatedAt: 2_000 },
    stale,
    { open: false, at: 0, message: '' },
    {
      now: 3_000,
      keywords: [...DEFAULT_CONFIG.keywords],
      excludeKeywords: [],
      assistantSince: 0,
      abnormalWindowMs: 60_000,
      staleRunningMs: 0,
    },
  );
  assert.equal(item, null, '上一回合的助手触发句不再被当作新发现');
});



test('deferFromSession derives the prompt from the real user message', async () => {
  const { ctx } = fakeHost({
    sessions: [
      {
        sessionId: 'r2',
        updatedAt: 12_000,
        blank: false,
        running: false,
        projections: { values: { title: '注入后的会话' } },
      },
    ],
    events: {
      r2: [
        userEvent('把弹窗标题改成会话名'),
        userEvent('Time sampled while preparing turn 3', { kind: 'time-context' }),
      ],
    },
  });
  const store = tempStore();
  const entry = await deferFromSession(ctx, store, 'r2');
  assert.equal(entry.title, '注入后的会话');
  assert.equal(entry.prompt, '把弹窗标题改成会话名');
});

test('registered task detail uses the end of the last assistant message', async () => {
  const store = tempStore();
  const prompt = '从开头继续的登记说明。';
  const entry = deferTask(store, { sessionId: 's1', title: '助手结尾', prompt });

  const { ctx } = fakeHost({
    sessions: [
      {
        sessionId: 's1',
        updatedAt: 5_000,
        blank: false,
        running: false,
        projections: { values: { title: '助手结尾' } },
      },
    ],
    events: {
      s1: [
        userEvent('继续'),
        assistantEvent(`${'中间过程说明。'.repeat(60)}最后一句：验证通过后删旧副本。`),
      ],
    },
  });

  const pending = await collectPending(ctx, store, { refresh: true, now: Date.now() });
  const item = pending.items.find((candidate) => candidate.id === entry.id);
  assert.equal(item.prompt, prompt);
  assert.equal(item.detailSource, 'assistant');
  assert.match(item.snippet, /验证通过后删旧副本/);
  assert.ok(item.snippet.startsWith('…'));
  assert.ok(!item.snippet.includes('从开头继续的登记说明'));
});

test('registered task title always uses the session name', async () => {
  const store = tempStore();
  const entry = deferTask(store, {
    sessionId: 's1',
    title: '模型自定义标题',
    prompt: '续跑说明',
  });

  const { ctx } = fakeHost();
  const pending = await collectPending(ctx, store, { refresh: true, now: Date.now() });
  const item = pending.items.find((candidate) => candidate.id === entry.id);
  assert.ok(item);
  assert.equal(item.title, '支付重构');
  assert.notEqual(item.title, '模型自定义标题');
});

test('a registered task shows the tail of its prompt as the detail', async () => {
  const store = tempStore();
  const prompt = `${'前置背景说明。'.repeat(60)}最后一步：重启后跑测试，并删掉旧副本。`;
  const entry = deferTask(store, { sessionId: 's1', title: '长任务', prompt });

  // 不提供助手文本，确保详情取的是 prompt 尾部。
  const { ctx } = fakeHost({ events: { s1: [turnStartEvent()], s2: [] } });
  const pending = await collectPending(ctx, store, { refresh: true, now: Date.now() });
  const item = pending.items.find((candidate) => candidate.id === entry.id);
  assert.ok(item, 'queue item is present');
  assert.equal(item.prompt, prompt);
  assert.ok(item.snippet.startsWith('…'), item.snippet.slice(0, 20));
  assert.match(item.snippet, /最后一步/);
  assert.ok(item.snippet.length <= 181, String(item.snippet.length));

  assert.equal(tailOf('短任务', 180), '短任务');
});



test('deferFromSession honours the turn anchor sent by the manual button', async () => {
  const { ctx } = fakeHost({
    sessions: [
      {
        sessionId: 'a2',
        updatedAt: 9_000,
        blank: false,
        running: false,
        projections: { values: { title: '手动锚点' } },
      },
    ],
    events: {
      a2: [
        userEvent('第一轮', { kind: 'user' }, 1_000),
        turnEndEvent('completed', {}, 2_000),
        userEvent('第二轮', { kind: 'user' }, 3_000),
        turnEndEvent('completed', {}, 4_000),
      ],
    },
  });
  const store = tempStore();
  const entry = await deferFromSession(ctx, store, 'a2', {
    anchor: { turn: 1, seq: 3, at: 2_000, kind: 'user' },
  });
  assert.equal(entry.anchor.turn, 1);
  assert.equal(entry.anchor.seq, 3);
});

test('deferFromSession stores the latest conversation anchor', async () => {
  const { ctx } = fakeHost({
    sessions: [
      {
        sessionId: 'a1',
        updatedAt: 9_000,
        blank: false,
        running: false,
        projections: { values: { title: '锚点会话' } },
      },
    ],
    events: {
      a1: [
        userEvent('把第三步做完', { kind: 'user' }, 1_000),
        assistantEvent('做到一半', 1_500),
        turnEndEvent('completed', {}, 2_000),
      ],
    },
  });
  const store = tempStore();
  const entry = await deferFromSession(ctx, store, 'a1');
  assert.equal(entry.anchor.turn, 1);
  assert.equal(entry.anchor.seq, 1);
  assert.equal(entry.anchor.at, 1_000);
  assert.equal(entry.anchor.kind, 'user');
});

test('deferFromSession derives the title and resume prompt from the session', async () => {
  const { ctx } = fakeHost();
  const store = tempStore();

  const entry = await deferFromSession(ctx, store, 's1');
  assert.equal(entry.sessionId, 's1');
  assert.equal(entry.title, '支付重构');
  assert.match(entry.prompt, /等重启后继续/);

  const explicit = await deferFromSession(ctx, store, 's2', {
    title: '显式标题',
    prompt: '显式续跑说明',
  });
  assert.equal(explicit.title, '显式标题');
  assert.equal(explicit.prompt, '显式续跑说明');

  await assert.rejects(() => deferFromSession(ctx, store, ''), /sessionId/);
});

test('the defer route registers the current session for one click', async () => {
  const { ctx } = fakeHost();
  const store = tempStore();
  const routes = new Map();
  const connection = {
    fetch: {
      register(spec) {
        routes.set(spec.path, spec);
        return () => {};
      },
    },
  };
  registerRoutes(ctx, store, connection);

  const handler = routes.get('/api/planbox/defer');
  assert.ok(handler, 'defer route registered');

  const response = await handler.fetch(
    new Request('http://localhost/api/planbox/defer', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId: 's1' }),
    }),
  );
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.equal(data.item.title, '支付重构');
  assert.equal(store.queue().length, 1);
  assert.equal(store.queue()[0].origin, 'manual');
  assert.match(store.queue()[0].prompt, /等重启后继续/);

  const bad = await handler.fetch(
    new Request('http://localhost/api/planbox/defer', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    }),
  );
  assert.equal(bad.status, 400);
});

test('apply registers routes, tools and listeners then cleans up', () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'planbox-apply-'));
  const before = process.env.DSH_PLANBOX_DIR;
  process.env.DSH_PLANBOX_DIR = dataDir;
  try {
    const routes = new Map();
    const tools = new Map();
    const handlers = [];
    const disposers = [];
    const ctx = {
      get() {
        return undefined;
      },
      connection: {
        fetch: {
          register(spec) {
            routes.set(spec.path, spec);
            return () => routes.delete(spec.path);
          },
        },
      },
      tools: {
        register(definition) {
          tools.set(definition.name, definition);
          return () => tools.delete(definition.name);
        },
      },
      on(event, handler) {
        handlers.push({ event, handler });
        return () => {};
      },
      effect(fn) {
        const dispose = fn();
        if (typeof dispose === 'function') disposers.push(dispose);
        return dispose;
      },
      logger: { warn() {}, info() {} },
      sessionController: {
        async list() {
          return { items: [] };
        },
        async events() {
          return { records: [] };
        },
        async search() {
          return { items: [], hasMore: false };
        },
        async prompt() {
          return { accepted: true };
        },
      },
    };

    apply(ctx);

    assert.ok(routes.has('/api/planbox/config'), 'config route registered');
    assert.ok(routes.has('/api/planbox/state'), 'state route registered');
    assert.deepEqual([...tools.keys()], ['planbox_list']);
    const events = handlers.map((entry) => entry.event);
    assert.ok(events.includes('api-session/status'));
    assert.ok(events.includes('session/event'));

    for (const dispose of disposers) {
      try {
        dispose();
      } catch {
        /* 忽略清理异常 */
      }
    }
    assert.equal(routes.size, 0, 'routes released');
    assert.equal(tools.size, 0, 'tools released');
  } finally {
    if (before === undefined) delete process.env.DSH_PLANBOX_DIR;
    else process.env.DSH_PLANBOX_DIR = before;
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('model tools expose listing only after registration was removed', () => {
  const { ctx } = fakeHost();
  const store = tempStore();
  const tools = createToolDefinitions(ctx, store);
  assert.deepEqual(tools.map((tool) => tool.name), ['planbox_list']);
  assert.equal(tools.some((tool) => tool.name === 'planbox_defer'), false);
  assert.equal(tools.some((tool) => tool.name === 'planbox_resume'), false);
});

test('assistant trigger counts anywhere in the full reply', async () => {
  const run = async (assistant) => {
    const { ctx } = fakeHost({
      sessions: [
        { sessionId: 't1', updatedAt: 9_000, projections: { values: { title: '结尾扫描' } } },
      ],
      events: {
        t1: [userEvent('干活', { kind: 'user' }, 1_000), assistantEvent(assistant, 2_000)],
      },
    });
    const scanned = await scanCandidates(ctx, tempStore(), {
      refresh: true,
      now: 10_000,
      assistantSince: 0,
    });
    return scanned.items.filter((item) => item.source === 'scan').length;
  };

  // 触发句在开头或结尾都应认领。
  assert.equal(await run('重启：需要验证' + '。'.repeat(600)), 1);
  assert.equal(await run('。'.repeat(600) + '重启：需要验证'), 1);
});

test('event-stream assistant hint covers lagging scan views', async () => {
  const { ctx } = fakeHost({
    sessions: [
      { sessionId: 'h1', updatedAt: 9_000, projections: { values: { title: '事件流兜底' } } },
    ],
    events: {
      // events() 视图里还没有助手消息（落盘滞后）
      h1: [userEvent('干活', { kind: 'user' }, 1_000)],
    },
  });
  const store = tempStore();
  // session/event 已经收到了助手消息：作为 hint 兜底
  store.scanHint = { h1: { sessionId: 'h1', text: '重启：需要验证', at: 2_000 } };
  const scanned = await scanCandidates(ctx, store, {
    refresh: true,
    now: 10_000,
    assistantSince: 0,
  });
  const items = scanned.items.filter((item) => item.source === 'scan');
  assert.equal(items.length, 1);
  assert.equal(items[0].sessionId, 'h1');
});

test('processed.json keeps pending entries and caps growing sessions', () => {
  const store = tempStore();
  const sessions = {};
  for (let index = 0; index < 600; index += 1) {
    sessions['session-' + index] = { seq: index + 1, consumedAt: 1_000 + index };
  }
  sessions['session-pending'] = { seq: 1, pendingAt: 1 };
  fs.writeFileSync(
    path.join(store.dataDir, 'processed.json'),
    JSON.stringify({ version: 1, sessions }),
  );

  store.markScanConsumed('session-new', 7);

  const saved = JSON.parse(fs.readFileSync(path.join(store.dataDir, 'processed.json'), 'utf8'));
  const ids = Object.keys(saved.sessions);
  assert.ok(ids.length <= 500, 'session count ' + ids.length);
  assert.ok(ids.includes('session-new'));
  assert.ok(ids.includes('session-pending'), 'pending entry must be kept');
  assert.equal(saved.sessions['session-new'].seq, 7);
});

test('tailMessages returns the newest user and assistant messages', () => {
  const records = [
    userEvent('第一句'),
    assistantEvent('第一句回答'),
    userEvent('第二句'),
    assistantEvent('最后回答：重启 DSH'),
    { type: 'event', event: { type: 'turn/end', seq: 9, data: {} } },
  ];
  const tail = tailMessages(records);
  assert.equal(tail.lastUserText, '第二句');
  assert.equal(tail.lastAssistantText, '最后回答：重启 DSH');
  assert.equal(tail.lastType, 'assistant/message');
});



test('scan ignores sessions this plugin already resumed', async () => {
  const { ctx } = fakeHost({
    sessions: [
      {
        sessionId: 'a4',
        updatedAt: 8_000,
        blank: false,
        running: false,
        projections: { values: { title: '已续跑过' } },
      },
    ],
    events: {
      a4: [
        userEvent('[自动继续] DSH 已重启。请接着处理此前标注的任务。'),
        assistantEvent('收到，自动继续链路验证通过。'),
      ],
    },
  });
  const store = tempStore();
  const scanned = await scanCandidates(ctx, store, { refresh: true, now: 10_000 });
  assert.equal(scanned.items.length, 0);
});

test('scan marks an errored turn as abnormally interrupted', async () => {
  const { ctx } = fakeHost({
    sessions: [
      {
        sessionId: 'e1',
        updatedAt: 13_000,
        blank: false,
        running: false,
        projections: { values: { title: '异常会话' } },
      },
    ],
    events: {
      e1: [
        userEvent('跑一下构建'),
        assistantEvent('开始构建'),
        turnEndEvent('error', { error: { message: 'build failed: missing dependency' } }),
      ],
    },
  });
  const store = tempStore();
  const scanned = await scanCandidates(ctx, store, { refresh: true, now: 14_000 });
  assert.equal(scanned.items.length, 1);
  assert.equal(scanned.items[0].source, 'abnormal');
  assert.equal(scanned.items[0].title, '异常会话');
  assert.match(scanned.items[0].snippet, /异常中断/);
  assert.match(scanned.items[0].snippet, /missing dependency/);
});

test('scan marks crashed/interrupted turns but not manual aborts or completed turns', async () => {
  const sessions = [
    { sessionId: 'i1', updatedAt: 20_000, running: false, projections: { values: { title: '崩溃' } } },
    { sessionId: 'a1', updatedAt: 21_000, running: false, projections: { values: { title: '手动停止' } } },
    { sessionId: 'c1', updatedAt: 22_000, running: false, projections: { values: { title: '正常完成' } } },
  ];
  const { ctx } = fakeHost({
    sessions,
    events: {
      i1: [userEvent('干活'), turnEndEvent('interrupted')],
      a1: [userEvent('干活'), turnEndEvent('aborted', { reason: { kind: 'user' } })],
      c1: [userEvent('干活'), turnEndEvent('completed')],
    },
  });
  const store = tempStore();
  const scanned = await scanCandidates(ctx, store, { refresh: true, now: 23_000 });
  assert.deepEqual(
    scanned.items.map((item) => item.sessionId),
    ['i1'],
  );
  assert.equal(scanned.items[0].source, 'abnormal');
});

test('scan marks aborted+disposed (host teardown) as abnormal, but not user/hook/legacy aborts', async () => {
  const { ctx } = fakeHost({
    sessions: [
      { sessionId: 'd1', updatedAt: 24_000, running: false, projections: { values: { title: '宿主销毁' } } },
      { sessionId: 'd2', updatedAt: 24_100, running: false, projections: { values: { title: '用户停止' } } },
      { sessionId: 'd3', updatedAt: 24_200, running: false, projections: { values: { title: '旧版中止' } } },
      { sessionId: 'd4', updatedAt: 24_300, running: false, projections: { values: { title: '插件钩子' } } },
    ],
    events: {
      d1: [userEvent('干活'), turnEndEvent('aborted', { reason: { kind: 'disposed' } })],
      d2: [userEvent('干活'), turnEndEvent('aborted', { reason: { kind: 'user' } })],
      d3: [userEvent('干活'), turnEndEvent('aborted', { reason: { kind: 'legacy' } })],
      d4: [userEvent('干活'), turnEndEvent('aborted', { reason: { kind: 'hook', reason: 'user' } })],
    },
  });
  const store = tempStore();
  const scanned = await scanCandidates(ctx, store, { refresh: true, now: 25_000 });
  assert.deepEqual(
    scanned.items.map((item) => item.sessionId),
    ['d1'],
  );
  assert.equal(scanned.items[0].source, 'abnormal');
});

test('tailTurnState records the aborted cause; only disposed counts as abnormal', () => {
  const events = (kind, extra) => [userEvent('干活'), turnEndEvent(kind, extra)];
  const disposed = tailTurnState(events('aborted', { reason: { kind: 'disposed' } }));
  assert.equal(disposed.kind, 'aborted');
  assert.equal(disposed.cause, 'disposed');
  assert.equal(isAbnormalTurn(disposed), true);
  assert.equal(isAbnormalTurn(tailTurnState(events('aborted', { reason: { kind: 'user' } }))), false);
  assert.equal(isAbnormalTurn(tailTurnState(events('aborted', { reason: { kind: 'legacy' } }))), false);
  assert.equal(isAbnormalTurn(tailTurnState(events('interrupted'))), true);
  assert.equal(isAbnormalTurn(tailTurnState(events('error', { error: { message: 'boom' } }))), true);
  assert.equal(isAbnormalTurn(tailTurnState(events('completed'))), false);
  assert.equal(isAbnormalTurn(tailTurnState([userEvent('干活'), turnStartEvent()])), true);
});

test('latestEventTime uses the newest event time and skips rewound seqs', () => {
  const records = [
    { type: 'event', event: { type: 'user/message', seq: 1, time: 1_000, data: {} } },
    { type: 'event', event: { type: 'tool/result', seq: 2, time: 5_000, data: {} } },
    { type: 'event', event: { type: 'turn/end', seq: 3, time: 9_000, data: {} } },
  ];
  assert.equal(latestEventTime(records), 9_000);
  const hidden = {
    type: 'event',
    surfaceOp: { op: 'replace', startSeq: 2, endSeq: 2 },
    event: { type: 'tool/result', seq: 2, time: 20_000, data: {} },
  };
  assert.equal(latestEventTime([records[0], hidden]), 1_000, '被 rewind 隐藏的事件不算活动');
  assert.equal(latestEventTime([]), 0);
});

test('a running session with no new events past the stale threshold becomes abnormal', async () => {
  const openTurn = (seq, time) => ({ type: 'event', event: { type: 'turn/start', seq, time, data: { turn: 1 } } });
  const sessions = [
    { sessionId: 'sr1', updatedAt: 1_000_000, blank: false, running: true, projections: { values: { title: '疑似卡住' } } },
    { sessionId: 'sr2', updatedAt: 5_000_000, blank: false, running: true, projections: { values: { title: '正在运行' } } },
    { sessionId: 'sr3', updatedAt: 1_000_000, blank: false, running: true, projections: { values: { title: '已完成' } } },
  ];
  const { ctx } = fakeHost({
    sessions,
    events: {
      sr1: [userEvent('干活', { kind: 'user' }, 100_000), openTurn(4, 200_000)],
      sr2: [userEvent('干活', { kind: 'user' }, 4_900_000), openTurn(4, 4_900_000)],
      sr3: [userEvent('干活', { kind: 'user' }, 100_000), turnEndEvent('completed', {}, 200_000)],
    },
  });
  const store = tempStore();
  const scanned = await scanCandidates(ctx, store, { refresh: true, now: 5_000_000, staleRunningMs: 30 * 60_000 });
  assert.deepEqual(scanned.items.map((item) => item.sessionId), ['sr1']);
  assert.equal(scanned.items[0].source, 'abnormal');
  assert.match(scanned.items[0].snippet, /疑似卡住/);

  const disabled = await scanCandidates(ctx, store, { refresh: true, now: 5_000_000, staleRunningMs: 0 });
  assert.equal(disabled.items.some((item) => item.sessionId === 'sr1'), false, '阈值 0 关闭超时判定');
});

test('staleRunningMs honors env override and defaults to 30 minutes', () => {
  const prev = process.env.DSH_PLANBOX_STALE_RUNNING_MINUTES;
  try {
    delete process.env.DSH_PLANBOX_STALE_RUNNING_MINUTES;
    assert.equal(staleRunningMs(), 30 * 60_000);
    process.env.DSH_PLANBOX_STALE_RUNNING_MINUTES = '0';
    assert.equal(staleRunningMs(), 0);
    process.env.DSH_PLANBOX_STALE_RUNNING_MINUTES = '5';
    assert.equal(staleRunningMs(), 5 * 60_000);
    process.env.DSH_PLANBOX_STALE_RUNNING_MINUTES = 'abc';
    assert.equal(staleRunningMs(), 30 * 60_000);
  } finally {
    if (prev === undefined) delete process.env.DSH_PLANBOX_STALE_RUNNING_MINUTES;
    else process.env.DSH_PLANBOX_STALE_RUNNING_MINUTES = prev;
  }
});

test('stale-running boundary: newest tool event counts and the threshold is inclusive', async () => {
  const toolEvent = (seq, time) => ({ type: 'event', event: { type: 'tool/result', seq, time, data: {} } });
  const openTurn = (seq, time) => ({ type: 'event', event: { type: 'turn/start', seq, time, data: { turn: 1 } } });
  const limit = 30 * 60_000;
  const now = 5_000_000;
  const { ctx } = fakeHost({
    sessions: [
      { sessionId: 'q1', updatedAt: 1_000_000, blank: false, running: true, projections: { values: { title: '安静但活跃' } } },
      { sessionId: 'q2', updatedAt: 1_000_000, blank: false, running: true, projections: { values: { title: '刚好超时' } } },
    ],
    events: {
      // q1：turn 很久前开始，但最新 tool 事件在 100 秒前 → 未超时，不算 stale。
      q1: [userEvent('干活', { kind: 'user' }, 100_000), openTurn(4, 200_000), toolEvent(5, now - 100_000)],
      // q2：最新事件恰好等于阈值时刻 → 按 >= 判为超时。
      q2: [userEvent('干活', { kind: 'user' }, 100_000), openTurn(4, 200_000), toolEvent(5, now - limit)],
    },
  });
  const store = tempStore();
  const scanned = await scanCandidates(ctx, store, { refresh: true, now, staleRunningMs: limit });
  assert.deepEqual(scanned.items.map((item) => item.sessionId), ['q2']);
  assert.equal(scanned.items[0].source, 'abnormal');
  assert.match(scanned.items[0].snippet, /疑似卡住/);
});

test('eventLossFallbackConfig reads env and disables with zero', () => {
  const keys = ['DSH_PLANBOX_FALLBACK_SCAN_MINUTES', 'DSH_PLANBOX_FALLBACK_SCAN_MAX'];
  const prev = keys.map((key) => process.env[key]);
  try {
    for (const key of keys) delete process.env[key];
    assert.deepEqual(eventLossFallbackConfig(), { idleMs: 5 * 60_000, maxScans: 3 });
    process.env.DSH_PLANBOX_FALLBACK_SCAN_MINUTES = '0';
    assert.deepEqual(eventLossFallbackConfig(), { idleMs: 0, maxScans: 3 });
    process.env.DSH_PLANBOX_FALLBACK_SCAN_MINUTES = '2';
    process.env.DSH_PLANBOX_FALLBACK_SCAN_MAX = '0';
    assert.deepEqual(eventLossFallbackConfig(), { idleMs: 2 * 60_000, maxScans: 0 });
    process.env.DSH_PLANBOX_FALLBACK_SCAN_MAX = 'x';
    assert.deepEqual(eventLossFallbackConfig(), { idleMs: 2 * 60_000, maxScans: 3 });
  } finally {
    keys.forEach((key, index) => {
      if (prev[index] === undefined) delete process.env[key];
      else process.env[key] = prev[index];
    });
  }
});

test('event-loss fallback rescans at a low rate for a bounded number of times and resets on events', async () => {
  let clock = 1_000;
  let scans = 0;
  let after = 0;
  const queue = new Map();
  let nextId = 0;
  const timers = {
    setTimeout(cb, ms) {
      const handle = { id: ++nextId };
      queue.set(handle, { cb, ms });
      return handle;
    },
    clearTimeout(handle) {
      queue.delete(handle);
    },
  };
  const fire = () => {
    const entries = [...queue.values()];
    queue.clear();
    for (const entry of entries) entry.cb();
  };
  const fallback = createEventLossFallback({
    runScan: () => {
      scans += 1;
    },
    afterScan: () => {
      after += 1;
    },
    idleMs: 60_000,
    maxScans: 2,
    now: () => clock,
    timers,
  });
  assert.equal(queue.size, 1);
  assert.equal([...queue.values()][0].ms, 60_000);
  clock += 60_000;
  fire();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(scans, 1);
  assert.equal(after, 1);
  assert.equal(queue.size, 1, '下一次兜底仍相隔一个 idle 周期');
  clock += 60_000;
  fire();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(scans, 2);
  assert.equal(queue.size, 1);
  clock += 60_000;
  fire();
  assert.equal(queue.size, 0, '达到上限后不再安排');
  assert.equal(scans, 2, '有限次：不再继续扫');
  fallback.noteEvent();
  assert.equal(queue.size, 1, '重新收到事件后恢复计时与次数');
  clock += 60_000;
  fire();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(scans, 3, '事件重置次数后可再次兜底');
  assert.equal(fallback.fallbackScans(), 1);
  fallback.dispose();
  assert.equal(queue.size, 0, 'dispose 取消待触发的兜底');
});

test('carried resume ignores non-scan entries left by older versions', async () => {
  const store = tempStore();
  const prompts = [];
  const controller = {
    prompt: async (request) => {
      prompts.push(request);
      return { ok: true };
    },
  };
  const resumed = await resumeCarriedSessions(
    { get: (name) => (name === 'sessionController' ? controller : undefined) },
    store,
    {
      restartItems: [
        { sessionId: 'abn', source: 'abnormal' },
        { sessionId: 'man', source: 'queue', origin: 'manual' },
        { sessionId: 'legacy' },
        { sessionId: 'scan-ok', source: 'scan', userSeq: 5 },
      ],
    },
  );
  assert.equal(resumed, 1);
  assert.deepEqual(prompts.map((request) => request.sessionId), ['scan-ok']);
});

test('a non-running open turn is abnormal; a running one is not', async () => {
  const { ctx } = fakeHost({
    sessions: [
      { sessionId: 'o1', updatedAt: 24_000, running: false, projections: { values: { title: '崩溃中断' } } },
      { sessionId: 'o2', updatedAt: 25_000, running: true, projections: { values: { title: '还在跑' } } },
    ],
    events: {
      o1: [userEvent('干活'), turnStartEvent()],
      o2: [userEvent('干活'), turnStartEvent()],
    },
  });
  const store = tempStore();
  const scanned = await scanCandidates(ctx, store, { refresh: true, now: 26_000 });
  assert.deepEqual(
    scanned.items.map((item) => item.sessionId),
    ['o1'],
  );
  assert.equal(scanned.items[0].source, 'abnormal');
});

test('scan hides an interrupted turn once a newer user message follows', async () => {
  const { ctx } = fakeHost({
    sessions: [
      { sessionId: 'e9', updatedAt: 30_000, running: false, projections: { values: { title: '已继续' } } },
    ],
    events: {
      e9: [
        userEvent('干活', { kind: 'user' }, 1_000),
        turnEndEvent('interrupted', {}, 2_000),
        userEvent('继续', { kind: 'user' }, 3_000),
      ],
    },
  });
  const scanned = await scanCandidates(ctx, tempStore(), { refresh: true, now: 40_000 });
  assert.equal(scanned.items.length, 0);
});

test('resumeSelected skips a cached abnormal item that was already continued', async () => {
  const { ctx, prompts } = fakeHost({
    sessions: [
      { sessionId: 'c1', updatedAt: 30_000, running: false, projections: { values: { title: '已继续' } } },
    ],
    events: {
      c1: [
        userEvent('干活', { kind: 'user' }, 1_000),
        turnEndEvent('error', {}, 2_000),
        userEvent('继续', { kind: 'user' }, 3_000),
      ],
    },
  });
  const store = tempStore();
  store.scanCache = {
    at: Date.now(),
    value: {
      items: [
        {
          id: 'abnormal:c1',
          source: 'abnormal',
          sessionId: 'c1',
          title: '缓存里的异常',
          snippet: '',
          prompt: '',
          updatedAt: 30_000,
        },
      ],
      scannedAt: Date.now(),
    },
  };

  const result = await resumeSelected(ctx, store, { ids: ['abnormal:c1'] });
  assert.equal(result.resumed, 0);
  assert.equal(result.failed, 0);
  assert.equal(result.skipped, 1);
  assert.equal(result.results[0].skipped, true);
  assert.equal(prompts.length, 0);
  assert.ok(store.dismissed().c1 > 0, '已继续的异常项应写忽略，不留待续');
});

test('resumeSelected skips an abnormal item whose session is already running', async () => {
  const { ctx, prompts } = fakeHost({
    sessions: [
      { sessionId: 'c2', updatedAt: 30_000, running: true, projections: { values: { title: '自动续跑中' } } },
    ],
    events: {
      c2: [userEvent('干活', { kind: 'user' }, 1_000), turnEndEvent('interrupted', {}, 2_000)],
    },
  });
  const store = tempStore();
  store.scanCache = {
    at: Date.now(),
    value: {
      items: [
        {
          id: 'abnormal:c2',
          source: 'abnormal',
          sessionId: 'c2',
          title: '运行中',
          snippet: '',
          prompt: '',
          updatedAt: 30_000,
        },
      ],
      scannedAt: Date.now(),
    },
  };

  const result = await resumeSelected(ctx, store, { ids: ['abnormal:c2'] });
  assert.equal(result.resumed, 0);
  assert.equal(result.skipped, 1);
  assert.equal(prompts.length, 0);
});

test('the dismiss route accepts abnormal ids', async () => {
  const store = tempStore();
  const routes = new Map();
  const connection = {
    fetch: {
      register(spec) {
        routes.set(spec.path, spec);
        return () => {};
      },
    },
  };
  registerRoutes({}, store, connection);

  const handler = routes.get('/api/planbox/dismiss');
  assert.ok(handler, 'dismiss route registered');
  const response = await handler.fetch(
    new Request('http://localhost/api/planbox/dismiss', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ids: ['abnormal:s1'] }),
    }),
  );
  assert.equal(response.status, 200);
  assert.ok(store.dismissed().s1 > 0);
});

test('locate does not claim an old turn is missing when only a tail window was read', async () => {
  const records = Array.from({ length: 5 }, (_, index) => ({
    type: 'event',
    event: { type: 'turn/end', seq: index + 1, data: { turn: index + 5, reason: { kind: 'completed' } } },
  }));
  const { ctx } = fakeHost({
    sessions: [{ sessionId: 'long', updatedAt: 3_000, running: false }],
    events: { long: records },
  });
  const store = tempStore();
  const routes = new Map();
  registerRoutes(ctx, store, {
    fetch: { register(spec) { routes.set(spec.path, spec); return () => {}; } },
  });
  const handler = routes.get('/api/planbox/locate');
  const oldTurn = await handler.fetch(
    new Request('http://localhost/api/planbox/locate?sessionId=long&turn=1'),
  );
  const oldData = await oldTurn.json();
  assert.equal(oldData.sessionExists, true);
  assert.equal(oldData.turnExists, null);
  assert.equal(oldData.latestTurn, 9);

  const future = await handler.fetch(
    new Request('http://localhost/api/planbox/locate?sessionId=long&turn=10'),
  );
  const futureData = await future.json();
  assert.equal(futureData.turnExists, false);
  assert.equal(futureData.latestTurn, 9);

  const original = ctx.sessionController.events;
  ctx.sessionController.events = async () => { throw new Error('read failed'); };
  const failed = await handler.fetch(
    new Request('http://localhost/api/planbox/locate?sessionId=long&turn=5'),
  );
  const failedData = await failed.json();
  assert.equal(failedData.turnCheckUnavailable, true);
  assert.equal(failedData.turnExists, null);
  ctx.sessionController.events = original;
});

test('stale ids do not create empty undo steps', async () => {
  const store = tempStore();
  const routes = new Map();
  registerRoutes({}, store, {
    fetch: { register(spec) { routes.set(spec.path, spec); return () => {}; } },
  });
  const dismiss = routes.get('/api/planbox/dismiss');
  const response = await dismiss.fetch(
    new Request('http://localhost/api/planbox/dismiss', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ids: ['queue:missing'] }),
    }),
  );
  const data = await response.json();
  assert.equal(data.changed, 0);
  assert.equal(data.undoCount, 0);
  assert.equal(store.undoCount(), 0);
});

test('ignoring one queue item does not remove other scan items for the same session', async () => {
  const store = tempStore();
  const entry = deferTask(store, { sessionId: 'same', title: '手动', prompt: '继续' });
  store.scanCache = {
    at: 1_000,
    value: {
      items: [
        { id: 'scan:same', sessionId: 'same', updatedAt: 900 },
        { id: 'abnormal:same', sessionId: 'same', updatedAt: 950 },
      ],
      scannedAt: 1_000,
    },
  };
  const routes = new Map();
  registerRoutes({}, store, {
    fetch: { register(spec) { routes.set(spec.path, spec); return () => {}; } },
  });
  const dismiss = routes.get('/api/planbox/dismiss');
  await dismiss.fetch(
    new Request('http://localhost/api/planbox/dismiss', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ids: [entry.id] }),
    }),
  );
  assert.equal(store.scanCache.value.items.length, 2);
});

test('resumeSelected reports missing ids instead of treating them as success', async () => {
  const { ctx } = fakeHost();
  const store = tempStore();
  const result = await resumeSelected(ctx, store, { ids: ['queue:missing'] });
  assert.equal(result.resumed, 0);
  assert.equal(result.failed, 1);
  assert.equal(result.results[0].ok, false);
  assert.equal(result.results[0].source, 'unknown');
  assert.match(result.results[0].error, /不存在|已处理/);
});

test('locate route preflights session and turn existence', async () => {
  const { ctx } = fakeHost({
    sessions: [{ sessionId: 's1', updatedAt: 3_000, running: false, projections: { values: { title: '定位' } } }],
    events: { s1: [userEvent('做完了', { kind: 'user' }, 1_000), turnEndEvent('completed', {}, 2_000)] },
  });  const store = tempStore();
  const routes = new Map();
  const connection = {
    fetch: {
      register(spec) {
        routes.set(spec.path, spec);
        return () => {};
      },
    },
  };
  registerRoutes(ctx, store, connection);
  const handler = routes.get('/api/planbox/locate');
  assert.ok(handler, 'locate route registered');

  const existing = await handler.fetch(
    new Request('http://localhost/api/planbox/locate?sessionId=s1&turn=1'),
  );
  assert.equal(existing.status, 200);
  assert.deepEqual(await existing.json(), {
    ok: true,
    sessionExists: true,
    turnExists: true,
    latestTurn: 1,
  });

  const missingTurn = await handler.fetch(
    new Request('http://localhost/api/planbox/locate?sessionId=s1&turn=99'),
  );
  assert.deepEqual(await missingTurn.json(), {
    ok: true,
    sessionExists: true,
    turnExists: false,
    latestTurn: 1,
  });

  const missingSession = await handler.fetch(
    new Request('http://localhost/api/planbox/locate?sessionId=nope&turn=1'),
  );
  assert.deepEqual(await missingSession.json(), {
    ok: true,
    sessionExists: false,
    turnExists: false,
    latestTurn: 0,
  });
});

test('undo restores a queue entry and its previous dismissal state', async () => {
  const store = tempStore();
  const entry = deferTask(store, { sessionId: 'u1', title: '撤回任务', prompt: '继续' });
  store.dismiss('s1', 1_000);
  store.scanCache = {
    at: 2_000,
    value: {
      items: [{ id: 'abnormal:s1', sessionId: 's1', updatedAt: 2_000 }],
      scannedAt: 2_000,
    },
  };
  const routes = new Map();
  const connection = {
    fetch: {
      register(spec) {
        routes.set(spec.path, spec);
        return () => {};
      },
    },
  };
  registerRoutes({}, store, connection);

  const dismiss = routes.get('/api/planbox/dismiss');
  const response = await dismiss.fetch(
    new Request('http://localhost/api/planbox/dismiss', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ids: [entry.id, 'abnormal:s1'] }),
    }),
  );
  assert.equal(response.status, 200);
  assert.equal((await response.json()).undoCount, 1);
  assert.equal(store.queue().length, 0);
  assert.equal(store.dismissed().s1, 2_000);
  assert.equal(store.undoCount(), 1);

  const undo = routes.get('/api/planbox/undo');
  const undone = await undo.fetch(new Request('http://localhost/api/planbox/undo', { method: 'POST' }));
  assert.equal(undone.status, 200);
  const data = await undone.json();
  assert.equal(data.queueRestored, 1);
  assert.equal(data.dismissedRestored, 1);
  assert.equal(data.undoCount, 0);
  assert.equal(store.queue().length, 1);
  assert.equal(store.dismissed().s1, 1_000);
  assert.equal(store.scanCache, null);

  const empty = await undo.fetch(new Request('http://localhost/api/planbox/undo', { method: 'POST' }));
  assert.equal(empty.status, 409);
});

test('undo history is capped at 100 steps', () => {
  const store = tempStore();
  for (let index = 0; index < 105; index += 1) {
    store.pushUndo({ queue: [], dismissed: [] });
  }
  assert.equal(store.undoCount(), 100);
  store.popUndo();
  assert.equal(store.undoCount(), 99);
});

test('persistent scan cache is reused across store instances and capped', async () => {
  const dir = makeTempDir('dsh-planbox-cache-');
  const store = createStore({ dataDir: dir });
  const { ctx } = fakeHost();
  const first = await scanCandidates(ctx, store, { refresh: true, now: 4_000 });
  assert.equal(first.items.length, 1);
  assert.ok(fs.existsSync(store.scanFile));
  const cached = createStore({ dataDir: dir });
  assert.equal(Object.keys(cached.scanSessions()).length, 2);

  const originalEvents = ctx.sessionController.events;
  ctx.sessionController.events = async () => {
    throw new Error('不该重读未变化的会话');
  };
  const second = await scanCandidates(ctx, cached, { now: 4_500 });
  assert.equal(second.items.length, 1);
  assert.equal(second.items[0].sessionId, 's1');

  let reads = 0;
  const wrapped = ctx.sessionController.events;
  ctx.sessionController.events = async (...args) => {
    reads += 1;
    return wrapped(...args);
  };
  await scanCandidates(ctx, cached, { refresh: true, now: 4_600 });
  assert.ok(reads > 0, 'refresh=1 must bypass the persistent cache');
  ctx.sessionController.events = originalEvents;

  const sessions = {};
  for (let index = 0; index < 205; index += 1) {
    sessions[`s${index}`] = { updatedAt: index + 1, at: index + 1, item: null };
  }
  cached.saveScanSessions(sessions);
  assert.equal(Object.keys(cached.scanSessions()).length, 200);

  cached.invalidateScan();
  assert.equal(fs.existsSync(cached.scanFile), false, '忽略记录变化仍应丢缓存');
});

test('resumeSelected can resume an abnormal item by id', async () => {
  const { ctx, prompts } = fakeHost({
    sessions: [
      { sessionId: 'e2', updatedAt: 27_000, running: false, projections: { values: { title: '异常续跑' } } },
    ],
    events: { e2: [userEvent('干活'), assistantEvent('中断了'), turnEndEvent('error')] },
  });
  const store = tempStore();
  const result = await resumeSelected(ctx, store, { ids: ['abnormal:e2'] });
  assert.equal(result.resumed, 1);
  assert.equal(prompts.length, 1);
  assert.equal(
    prompts[0].content[0].text,
    `修复中断异常然后继续\n(Fix the interruption and continue.)${AUTO_MESSAGE_MARKER}`,
    '异常续跑先要求修复中断异常、兼容中英文，并带插件标记',
  );
  assert.equal(isAutoPrompt(prompts[0].content[0].text), true);
});



test('a single resume resolves the target without a full rescan', async () => {
  let listCalls = 0;
  let eventCalls = 0;
  const { ctx, prompts } = fakeHost({
    sessions: [
      {
        sessionId: 's1',
        updatedAt: Date.now(),
        blank: false,
        running: false,
        projections: { values: { title: '单条继续' } },
      },
    ],
    events: { s1: [turnStartEvent(), userEvent('这个等重启后继续', { kind: 'user' }, 1_000)] },
  });
  const originalList = ctx.sessionController.list;
  const originalEvents = ctx.sessionController.events;
  ctx.sessionController.list = async (...args) => {
    listCalls += 1;
    return originalList(...args);
  };
  ctx.sessionController.events = async (...args) => {
    eventCalls += 1;
    return originalEvents(...args);
  };

  const store = tempStore(); // 冷缓存：没有先打开面板
  const result = await resumeSelected(ctx, store, { ids: ['abnormal:s1'] });

  assert.equal(result.resumed, 1);
  assert.equal(result.failed, 0);
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].sessionId, 's1');
  assert.equal(listCalls, 2); // 解析 id 与取会话各一次，不做全量扫描
  assert.equal(eventCalls, 2); // 解析 id + 读目标会话；不做 80 会话全扫
  assert.equal(store.dismissed().s1, undefined, '异常恢复不再写忽略记录');
  assert.ok(activeAbnormalAttempt(store, 's1'), '异常恢复应登记 attempt');
});

test('a second resume for the same session reports busy instead of reusing the first result', async () => {
  const { ctx, prompts } = fakeHost({
    sessions: [
      {
        sessionId: 'c1',
        updatedAt: Date.now(),
        blank: false,
        running: false,
        projections: { values: { title: '并发会话' } },
      },
    ],
    events: { c1: [turnStartEvent(), userEvent('这个等重启后继续', { kind: 'user' }, 1_000)] },
  });

  const original = ctx.sessionController.prompt;
  let entered = 0;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  ctx.sessionController.prompt = async (...args) => {
    entered += 1;
    await gate;
    return original(...args);
  };

  const store = tempStore();
  const winner = resumeSelected(ctx, store, { ids: ['abnormal:c1'] });
  await waitFor(() => entered === 1); // 第一条已经占住这个会话

  const loser = await resumeSelected(ctx, store, { ids: ['abnormal:c1'] });
  assert.equal(loser.resumed, 0);
  assert.equal(loser.failed, 1);
  assert.equal(loser.results[0].ok, false);
  assert.match(loser.results[0].error, /正在继续中/);
  assert.equal(entered, 1); // 第二条没有真的投递

  release();
  const first = await winner;
  assert.equal(first.resumed, 1);
  assert.equal(first.results[0].id, 'abnormal:c1');
  assert.equal(prompts.length, 1);
});

test('resuming one session does not block a different session', async () => {
  const { ctx, prompts } = fakeHost({
    sessions: [
      {
        sessionId: 'p1',
        updatedAt: Date.now(),
        blank: false,
        running: false,
        projections: { values: { title: '并行一' } },
      },
      {
        sessionId: 'p2',
        updatedAt: Date.now() - 1_000,
        blank: false,
        running: false,
        projections: { values: { title: '并行二' } },
      },
    ],
    events: {
      p1: [turnStartEvent(), userEvent('等重启后继续一', { kind: 'user' }, 1_000)],
      p2: [turnStartEvent(), userEvent('等重启后继续二', { kind: 'user' }, 1_000)],
    },
  });

  const original = ctx.sessionController.prompt;
  let inFlight = 0;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  ctx.sessionController.prompt = async (...args) => {
    inFlight += 1;
    if (inFlight === 2) release(); // 两个会话都进到投递阶段才算没被串行化
    await gate;
    return original(...args);
  };

  const store = tempStore();
  const both = Promise.all([
    resumeSelected(ctx, store, { ids: ['abnormal:p1'] }),
    resumeSelected(ctx, store, { ids: ['abnormal:p2'] }),
  ]);
  const timeout = new Promise((_, reject) => {
    const timer = setTimeout(() => reject(new Error('两个会话被串行化了')), 2_000);
    timer.unref?.();
  });
  const [left, right] = await Promise.race([both, timeout]);

  assert.equal(left.resumed, 1);
  assert.equal(right.resumed, 1);
  assert.equal(prompts.length, 2);
});

test('abnormal entries older than the window are hidden from the scan', async () => {
  const now = 1_700_000_000_000;
  const { ctx } = fakeHost({
    sessions: [
      {
        sessionId: 'stale',
        updatedAt: now - 8 * DAY_MS,
        running: false,
        projections: { values: { title: '上个月的中断' } },
      },
      {
        sessionId: 'recent',
        updatedAt: now - 1 * DAY_MS,
        running: false,
        projections: { values: { title: '昨天的中断' } },
      },
    ],
    events: {
      stale: [userEvent('干活'), turnEndEvent('error')],
      recent: [userEvent('干活'), turnEndEvent('error')],
    },
  });
  const store = tempStore();
  const scanned = await scanCandidates(ctx, store, {
    refresh: true,
    now,
    abnormalWindowMs: 7 * DAY_MS,
  });
  assert.deepEqual(
    scanned.items.map((item) => item.sessionId),
    ['recent'],
  );
});

test('an unlimited abnormal window still lists old interrupts', async () => {
  const now = 1_700_000_000_000;
  const { ctx } = fakeHost({
    sessions: [
      {
        sessionId: 'stale',
        updatedAt: now - 30 * DAY_MS,
        running: false,
        projections: { values: { title: '一个月前的中断' } },
      },
    ],
    events: { stale: [userEvent('干活'), turnEndEvent('interrupted')] },
  });
  const store = tempStore();
  const scanned = await scanCandidates(ctx, store, {
    refresh: true,
    now,
    abnormalWindowMs: Number.POSITIVE_INFINITY,
  });
  assert.equal(scanned.items.length, 1);
  assert.equal(scanned.items[0].source, 'abnormal');
});

test('abnormalWindowMs defaults to 7 days and honours planbox/legacy env', () => {
  const saved = process.env.DSH_PLANBOX_ABNORMAL_DAYS;
  const savedLegacy = process.env.DSH_AUTO_RESUME_ABNORMAL_DAYS;
  try {
    delete process.env.DSH_PLANBOX_ABNORMAL_DAYS;
    delete process.env.DSH_AUTO_RESUME_ABNORMAL_DAYS;
    assert.equal(abnormalWindowMs(), 7 * DAY_MS);

    process.env.DSH_PLANBOX_ABNORMAL_DAYS = '3';
    assert.equal(abnormalWindowMs(), 3 * DAY_MS);

    process.env.DSH_PLANBOX_ABNORMAL_DAYS = '0';
    assert.equal(abnormalWindowMs(), Number.POSITIVE_INFINITY);

    process.env.DSH_PLANBOX_ABNORMAL_DAYS = '不知道';
    assert.equal(abnormalWindowMs(), 7 * DAY_MS);

    delete process.env.DSH_PLANBOX_ABNORMAL_DAYS;
    process.env.DSH_AUTO_RESUME_ABNORMAL_DAYS = '2';
    assert.equal(abnormalWindowMs(), 2 * DAY_MS);
  } finally {
    if (saved === undefined) delete process.env.DSH_PLANBOX_ABNORMAL_DAYS;
    else process.env.DSH_PLANBOX_ABNORMAL_DAYS = saved;
    if (savedLegacy === undefined) delete process.env.DSH_AUTO_RESUME_ABNORMAL_DAYS;
    else process.env.DSH_AUTO_RESUME_ABNORMAL_DAYS = savedLegacy;
  }
});

test('planbox_list lists model-registered tasks under 发现', async () => {
  const { ctx } = fakeHost({
    sessions: [
      {
        sessionId: 'm1',
        updatedAt: 7_000,
        blank: false,
        running: false,
        projections: { values: { title: '模型登记会话' } },
      },
    ],
    events: { m1: [userEvent('做一半'), assistantEvent('第一步已经完成。')] },
  });
  const store = tempStore();
  deferTask(store, { sessionId: 'm1', title: '模型登记的任务', prompt: '从第二步继续', origin: 'model' });

  const tools = createToolDefinitions(ctx, store);
  const list = tools.find((tool) => tool.name === 'planbox_list');
  const value = await list.execute({}, { agent: { session: { id: 'm1' } } });
  assert.equal(value.count, 1);

  const text = list.output.render({}, value)[0].text;
  assert.match(text, /【发现 \/ Found】/);
  assert.match(text, /模型登记会话/);
  assert.doesNotMatch(text, /【手动 \/ Manual】/);
});

test('a turn ending triggers one immediate tick, coalescing bursty events', async () => {
  let calls = 0;
  const scheduler = createQuickTickScheduler(() => {
    calls += 1;
  }, 10);
  scheduler.schedule();
  scheduler.schedule();
  scheduler.schedule();
  assert.equal(calls, 0, '合并窗口内不重复触发');
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(calls, 1);

  scheduler.schedule();
  scheduler.cancel();
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(calls, 1, '取消后不再执行');
});

test('a finished turn schedules three quiet scans', async () => {
  const calls = [];
  const burst = createStatusBurst((quiet) => calls.push(quiet), { count: 3, gapMs: 20, firstMs: 5 });
  burst.fire();
  burst.fire(); // 重复触发应重置整串，而不是叠加成 6 次
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.equal(calls.length, 3);
  assert.deepEqual(calls, [true, true, true], '三连扫都走并发安静模式');
  burst.dispose();
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(calls.length, 3, 'dispose 后不再触发');
});

test('a quick tick retries once when the turn still looks busy', async () => {
  let calls = 0;
  const scheduler = createQuickTickScheduler(
    () => {
      calls += 1;
      return calls === 1 ? { action: 'busy' } : { action: 'countdown' };
    },
    10,
    1,
    80,
  );
  scheduler.schedule();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(calls, 1);
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.equal(calls, 2, 'busy 时应重试一次');
});

test('turning auto-restart off keeps the scan cache', () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  store.scanCache = { at: 1, value: { items: [], scannedAt: 1 } };
  store.saveConfig({ autoResume: false });
  assert.notEqual(store.scanCache, null, '关开关不该触发全量重扫');
  assert.equal(store.config().autoResume, false);
});

test('restorePendingRestart only resumes the same boot and cancels stale ones', () => {
  const store = tempStore();
  const autoRun = path.join(store.dataDir, 'auto-run.json');

  fs.writeFileSync(autoRun, JSON.stringify({ restartAt: 50_000, restartBootId: PROCESS_BOOT_ID }), 'utf8');
  let scheduled = 0;
  assert.equal(
    restorePendingRestart(store, { now: 10_000, bootId: PROCESS_BOOT_ID, scheduleDeadline: (at) => { scheduled = at; } }),
    'rescheduled',
  );
  assert.equal(scheduled, 50_000);

  fs.writeFileSync(autoRun, JSON.stringify({ restartAt: 5_000, restartBootId: PROCESS_BOOT_ID }), 'utf8');
  let ticks = 0;
  assert.equal(
    restorePendingRestart(store, { now: 10_000, bootId: PROCESS_BOOT_ID, scheduleTick: () => { ticks += 1; } }),
    'expired',
  );
  assert.equal(ticks, 1);

  fs.writeFileSync(autoRun, JSON.stringify({ restartAt: 50_000, restartBootId: 'old:1' }), 'utf8');
  let staleScheduled = 0;
  assert.equal(
    restorePendingRestart(store, { now: 10_000, bootId: PROCESS_BOOT_ID, scheduleDeadline: (at) => { staleScheduled = at; } }),
    'stale',
  );
  assert.equal(staleScheduled, 0, '跨进程不得重挂 timer');
  const stale = JSON.parse(fs.readFileSync(autoRun, 'utf8'));
  assert.equal(stale.restartAt, 0);
  assert.ok(stale.canceledNotice?.message, '应留一条取消提示');

  fs.writeFileSync(autoRun, JSON.stringify({}), 'utf8');
  assert.equal(restorePendingRestart(store), 'idle');
});

test('nested quantified groups and repeated unbounded atoms are rejected', () => {
  assert.equal(isSafeRegexSource('((a+))+$'), false, '嵌套组的量词要向上传递');
  assert.equal(isSafeRegexSource('(?:a*a*)b'), false, '相邻无界量词要拒绝');
  assert.equal(isSafeRegexSource('(?:foo|bar)c'), true, '普通分支不受影响');
});

test('clearStaleBridge keeps a same-process countdown', () => {
  const store = tempStore();
  const autoRun = path.join(store.dataDir, 'auto-run.json');
  const future = Date.now() + 60_000;
  fs.writeFileSync(
    autoRun,
    JSON.stringify({ bootId: PROCESS_BOOT_ID, restartAt: future, desktopBridge: 1 }),
    'utf8',
  );
  assert.equal(clearStaleBridge(store), false, '同进程重载不能清倒计时');
  assert.equal(Number(JSON.parse(fs.readFileSync(autoRun, 'utf8')).restartAt), future);

  fs.writeFileSync(autoRun, JSON.stringify({ bootId: 'old-boot', restartAt: future }), 'utf8');
  assert.equal(clearStaleBridge(store), true, '跨进程残留才清');
  const cleared = JSON.parse(fs.readFileSync(autoRun, 'utf8'));
  assert.equal(cleared.restartAt, 0);
  assert.ok(Number(cleared.canceledNotice?.at) > 0, '跨进程取消必须留下可见提示');
  assert.match(String(cleared.canceledNotice?.message ?? ''), /取消|canceled/);
});

test('restoreQueue refuses to overwrite an unreadable queue file', () => {
  const store = tempStore();
  store.add({ source: 'queue', origin: 'manual', sessionId: 'lock-1', title: 'A', anchor: { turn: 1, seq: 1 } });
  fs.rmSync(store.queueFile);
  fs.mkdirSync(store.queueFile);
  assert.throws(() => store.restoreQueue([{ id: 'queue:c', sessionId: 'lock-1' }]), '读不到队列时应抛错而不是覆盖');
  fs.rmSync(store.queueFile, { recursive: true, force: true });
});

test('a locked queue file is never overwritten by add()', () => {
  const store = tempStore();
  store.add({ source: 'queue', origin: 'manual', sessionId: 'lock-1', title: 'A', anchor: { turn: 1, seq: 1 } });
  const file = path.join(store.dataDir, 'pending.json');
  const before = fs.readFileSync(file, 'utf8');
  const original = fs.readFileSync;
  fs.readFileSync = function readFileSync(target, ...rest) {
    if (String(target) === file) {
      const error = new Error('locked');
      error.code = 'EPERM';
      throw error;
    }
    return original.call(fs, target, ...rest);
  };
  try {
    assert.throws(
      () => store.add({ source: 'queue', origin: 'manual', sessionId: 'lock-2', title: 'B', anchor: { turn: 1, seq: 1 } }),
      /locked/,
    );
  } finally {
    fs.readFileSync = original;
  }
  assert.equal(original.call(fs, file, 'utf8'), before, '读不到队列时不能写回空列表');
});

test('planbox_list never returns another session\'s task content', async () => {
  const { ctx } = fakeHost({
    sessions: [
      { sessionId: 'a1', updatedAt: 7_000, blank: false, running: false, projections: { values: { title: '会话 A' } } },
      { sessionId: 'b1', updatedAt: 7_000, blank: false, running: false, projections: { values: { title: '会话 B' } } },
    ],
    events: {
      a1: [userEvent('A 的任务')],
      b1: [userEvent('B 的机密任务')],
    },
  });
  const store = tempStore();
  deferTask(store, { sessionId: 'a1', title: 'A 的登记', prompt: 'A 的内容', origin: 'model' });
  deferTask(store, { sessionId: 'b1', title: 'B 的登记', prompt: 'B 的机密内容', origin: 'model' });

  const list = createToolDefinitions(ctx, store).find((tool) => tool.name === 'planbox_list');
  const mine = await list.execute({}, { agent: { session: { id: 'a1' } } });
  assert.equal(mine.count, 1);
  assert.equal(mine.items[0].sessionId, 'a1');
  assert.doesNotMatch(JSON.stringify(mine), /机密/);

  const anonymous = await list.execute({}, {});
  assert.equal(anonymous.count, 0, '拿不到会话 id 时应 fail closed');
});






test('normalizeSnapshot trims, limits and returns null when empty', () => {
  assert.equal(normalizeSnapshot({}), null);
  assert.equal(normalizeSnapshot({ nextSteps: ['', '   '] }), null);

  const snapshot = normalizeSnapshot({
    nextSteps: ['  补样式 ', '', '重跑测试'],
    filesTouched: ['client.js', 'index.js'],
    verifyCommand: '  node test/host.test.mjs  ',
    lastFailedCommand: 'node test/client.test.mjs',
  });
  assert.deepEqual(snapshot.nextSteps, ['补样式', '重跑测试']);
  assert.deepEqual(snapshot.filesTouched, ['client.js', 'index.js']);
  assert.equal(snapshot.verifyCommand, 'node test/host.test.mjs');
  assert.equal(snapshot.lastFailedCommand, 'node test/client.test.mjs');

  const many = normalizeSnapshot({ nextSteps: Array.from({ length: 20 }, (_, i) => `第${i}步`) });
  assert.equal(many.nextSteps.length, 12);
});

test('planbox_defer stores the snapshot and the resume prompt carries it', async () => {
  const { ctx, prompts } = fakeHost();
  const store = tempStore();
  const value = deferTask(store, {
    sessionId: 's1',
    title: '结构化续跑',
    prompt: '把 0.3.0 收尾',
    nextSteps: ['补 client 样式', '重跑两套测试'],
    filesTouched: ['dsh-planbox-dyb/client.js'],
    verifyCommand: 'node test/host.test.mjs',
    lastFailedCommand: 'node test/client.test.mjs',
    origin: 'manual',
  });
  assert.equal(store.queue()[0].snapshot.nextSteps.length, 2);

  await resumeSelected(ctx, store, { ids: [value.id] });
  const text = prompts[prompts.length - 1].content[0].text;
  assert.match(text, /上次进度快照/);
  assert.match(text, /1\) 补 client 样式；2\) 重跑两套测试/);
  assert.match(text, /涉及文件：dsh-planbox-dyb\/client\.js/);
  assert.match(text, /改完后验证：node test\/host\.test\.mjs/);
  assert.match(text, /上次失败的命令：node test\/client\.test\.mjs/);
});

test('entries without a snapshot keep the plain resume prompt', async () => {
  const { ctx, prompts } = fakeHost();
  const store = tempStore();
  const entry = deferTask(store, { sessionId: 's1', title: '普通任务', prompt: '继续做' });

  assert.equal(store.queue()[0].snapshot, null);
  await resumeSelected(ctx, store, { ids: [entry.id] });
  const text = prompts[prompts.length - 1].content[0].text;
  assert.match(text, /继续做/);
  assert.doesNotMatch(text, /上次进度快照/);
  assert.equal(store.queue().length, 0);
});

test('pending items carry a suggestion text without the auto prefix', async () => {
  const { ctx } = fakeHost();
  const store = tempStore();
  deferTask(store, {
    sessionId: 's1',
    title: '建议文本',
    prompt: '把样式补完',
    nextSteps: ['补 client 样式', '重跑测试'],
    verifyCommand: 'node test/host.test.mjs',
  });

  const pending = await collectPending(ctx, store, { refresh: true, now: 10_000 });
  const item = pending.items.find((candidate) => candidate.source === 'queue');
  assert.ok(item, 'queue item exists');
  assert.doesNotMatch(item.suggestion, /^\[PlanBox\]/);
  assert.match(item.suggestion, /把样式补完/);
  assert.match(item.suggestion, /上次进度快照/);
  assert.match(item.suggestion, /1\) 补 client 样式；2\) 重跑测试/);
  assert.match(item.suggestion, /改完后验证：node test\/host\.test\.mjs/);
});

test('scan reads session tails with bounded concurrency', async () => {
  const sessions = Array.from({ length: 12 }, (_, index) => ({
    sessionId: `c${index}`,
    updatedAt: 1_000 + index,
    running: false,
    projections: { values: { title: `会话${index}` } },
  }));
  const { ctx } = fakeHost({ sessions, events: {} });

  let active = 0;
  let peak = 0;
  ctx.sessionController.events = async () => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 5));
    active -= 1;
    return { records: [] };
  };

  await scanCandidates(ctx, tempStore(), { refresh: true, now: 10_000 });
  assert.ok(peak >= 2, `并发度过低：${peak}`);
  assert.ok(peak <= 6, `并发度超过 6：${peak}`);
});

test('queue changes keep the scan cache instead of forcing a rescan', async () => {
  const { ctx } = fakeHost();
  const store = tempStore();

  const first = await scanCandidates(ctx, store, { refresh: true, now: 10_000 });
  const entry = deferTask(store, { sessionId: 's9', title: '临时', prompt: '做点事' });
  store.remove([entry.id]);

  assert.equal(store.scanCache.value, first);
  const second = await scanCandidates(ctx, store, { now: 10_001 });
  assert.equal(second, first); // 30 秒内命中缓存，不重扫
});

test('resume consumes both kinds of records in batch', async () => {
  const { ctx } = fakeHost({
    sessions: [
      { sessionId: 's1', updatedAt: 3_000, running: false, projections: { values: { title: '扫描项' } } },
      { sessionId: 'e1', updatedAt: 4_000, running: false, projections: { values: { title: '中断项' } } },
    ],
    events: {
      s1: [userEvent('这个等重启后继续')],
      e1: [userEvent('干活'), turnEndEvent('error')],
    },
  });
  const store = tempStore();
  const queue = deferTask(store, { sessionId: 's1', title: '登记项', prompt: '继续' });

  const pending = await collectPending(ctx, store, { refresh: true, now: 10_000 });
  const abnormal = pending.items.find((item) => item.source === 'abnormal');
  assert.ok(abnormal, '异常中断项存在');

  const result = await resumeSelected(ctx, store, { ids: [queue.id, abnormal.id] });
  assert.equal(result.resumed, 2);

  assert.equal(store.queue().length, 0); // 登记项被删除
  assert.equal(store.dismissed().e1, undefined, '异常项不再写手动忽略记录');
  assert.ok(activeAbnormalAttempt(store, 'e1'), '异常项应登记恢复 attempt');
});

test('by-id resume applies the built-in exclusion keywords', async () => {
  const { ctx, prompts } = fakeHost({
    sessions: [
      { sessionId: 'x1', updatedAt: 30_000, running: false, projections: { values: { title: '排除词' } } },
    ],
    events: { x1: [userEvent('其实不用重启后继续，我已经改完了')] },
  });
  const store = tempStore();

  const scanned = await scanCandidates(ctx, store, { refresh: true, now: 31_000 });
  assert.equal(scanned.items.length, 0);

  const result = await resumeSelected(ctx, store, { ids: ['scan:x1'] });
  assert.equal(prompts.length, 0);
  assert.equal(result.resumed, 0);
});

test('resume by id never resumes a mismatched task', async () => {
  const { ctx, prompts } = fakeHost({
    sessions: [
      { sessionId: 'y1', updatedAt: 30_000, running: false, projections: { values: { title: '已恢复' } } },
    ],
    events: { y1: [userEvent('干活'), assistantEvent('做完了'), turnEndEvent('completed')] },
  });
  const store = tempStore();

  const result = await resumeSelected(ctx, store, { ids: ['abnormal:y1'] });
  assert.equal(prompts.length, 0);
  assert.equal(result.resumed, 0);
});



test('hardenDataDir tightens directory and files', (t) => {
  if (process.platform === 'win32') {
    t.skip('Windows 由 ACL 管理');
    return;
  }
  const dir = makeTempDir('planbox-perm-');
  fs.writeFileSync(path.join(dir, 'pending.json'), '{}');
  fs.chmodSync(dir, 0o755);
  fs.chmodSync(path.join(dir, 'pending.json'), 0o644);
  hardenDataDir(dir, ['pending.json']);
  assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
  assert.equal(fs.statSync(path.join(dir, 'pending.json')).mode & 0o777, 0o600);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('resume by id rejects an id whose candidate differs', async () => {
  const { ctx, prompts } = fakeHost({
    sessions: [
      { sessionId: 'z1', updatedAt: 30_000, running: false, projections: { values: { title: '类型不符' } } },
    ],
    events: { z1: [userEvent('这个等重启后继续'), turnEndEvent('completed')] },
  });
  const store = tempStore();

  const result = await resumeSelected(ctx, store, { ids: ['abnormal:z1'] });
  assert.equal(prompts.length, 0);
  assert.equal(result.resumed, 0);
});

test('the dismiss route validates the session before ignoring', async () => {
  const { ctx } = fakeHost();
  const store = tempStore();
  const routes = new Map();
  registerRoutes(ctx, store, {
    fetch: {
      register(spec) {
        routes.set(spec.path, spec);
        return () => {};
      },
    },
  });
  const handler = routes.get('/api/planbox/dismiss');
  const post = (ids) =>
    handler.fetch(
      new Request('http://localhost/api/planbox/dismiss', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ids }),
      }),
    );

  await post(['scan:ghost']);
  assert.equal(store.dismissed().ghost, undefined);

  await post(['scan:s1']);
  assert.ok(store.dismissed().s1 > 0);
});





test('createStore hardens the legacy data dir permissions', (t) => {
  if (process.platform === 'win32') {
    t.skip('Windows 由 ACL 管理');
    return;
  }
  const home = makeTempDir('planbox-home-');
  const legacy = path.join(home, '.dsh', 'auto-resume');
  fs.mkdirSync(legacy, { recursive: true });
  const file = path.join(legacy, 'pending.json');
  fs.writeFileSync(file, '{"version":1,"items":[]}');
  fs.chmodSync(legacy, 0o755);
  fs.chmodSync(file, 0o644);

  const plugin = path.resolve(TEST_DIR, '..', 'index.js');
  const target = path.join(home, '.dsh', 'planbox');
  execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `const m = await import(${JSON.stringify(plugin)}); m.createStore();`,
    ],
    { env: { ...process.env, HOME: home }, stdio: 'pipe' },
  );

  assert.equal(fs.statSync(legacy).mode & 0o777, 0o700);
  assert.equal(fs.existsSync(file), false, '迁移后应删除旧文件');
  const migrated = path.join(target, 'pending.json');
  assert.equal(fs.existsSync(migrated), true);
  assert.equal(fs.statSync(migrated).mode & 0o777, 0o600);
  fs.rmSync(home, { recursive: true, force: true });
});

test('dismiss rejects a cached id whose session no longer exists', async () => {
  const { ctx } = fakeHost({ sessions: [], events: {} });
  const store = tempStore();
  store.scanCache = {
    at: Date.now(),
    value: {
      items: [{ id: 'scan:ghost', sessionId: 'ghost', updatedAt: 1 }],
      scannedAt: Date.now(),
    },
  };
  const routes = new Map();
  registerRoutes(ctx, store, {
    fetch: {
      register(spec) {
        routes.set(spec.path, spec);
        return () => {};
      },
    },
  });
  const handler = routes.get('/api/planbox/dismiss');
  await handler.fetch(
    new Request('http://localhost/api/planbox/dismiss', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ids: ['scan:ghost'] }),
    }),
  );
  assert.equal(store.dismissed().ghost, undefined);
});

test('dismiss falls back consistently when the session list fails', async () => {
  const { ctx } = fakeHost();
  ctx.sessionController.list = async () => {
    throw new Error('list unavailable');
  };
  const store = tempStore();
  const routes = new Map();
  registerRoutes(ctx, store, {
    fetch: {
      register(spec) {
        routes.set(spec.path, spec);
        return () => {};
      },
    },
  });
  const handler = routes.get('/api/planbox/dismiss');
  await handler.fetch(
    new Request('http://localhost/api/planbox/dismiss', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ids: ['scan:u1', 'scan:u2'] }),
    }),
  );
  assert.ok(store.dismissed().u1 > 0);
  assert.ok(store.dismissed().u2 > 0);
});











test('auto config defaults, clamps and merges field by field', () => {
  const base = normalizeConfig({});
  assert.equal(base.autoResume, false);
  assert.equal(base.idleMinutes, 0);
  assert.equal(normalizeConfig({ idleMinutes: 0 }).idleMinutes, 0);
  assert.equal(normalizeConfig({ idleMinutes: 999 }).idleMinutes, 120);
  assert.equal(normalizeConfig({ idleMinutes: 'abc' }).idleMinutes, 0);
  assert.equal(base.autoResume, false);
  assert.equal(normalizeConfig({ autoRestartLimit: 3 }).autoResume, true, '旧字段按开启迁移');
  assert.equal(normalizeConfig({ autoRestartLimit: 0 }).autoResume, false);
  assert.equal(normalizeConfig({ autoResume: true }).autoResume, true);

  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const afterSwitch = store.saveConfig({ autoResume: false });
  assert.equal(afterSwitch.autoResume, false);
  assert.equal(afterSwitch.autoResume, false);
});

test('PROCESS_BOOT_ID stays stable across module reloads', async () => {
  const first = await import('../index.js?boot=1');
  const second = await import('../index.js?boot=2');
  const base = await import('../index.js');
  assert.equal(first.PROCESS_BOOT_ID, second.PROCESS_BOOT_ID);
  assert.equal(first.PROCESS_BOOT_ID, base.PROCESS_BOOT_ID);
});

test('boot auto-resume runs once per process', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  let resumed = 0;
  const pending = { items: [{ id: 'scan:a', source: 'scan', updatedAt: 10 }] };
  const first = await autoResumeOnBoot({}, store, {
    bootId: 'boot-1',
    listed: { items: [] },
    pending,
    resumable: pending.items,
    resume: async () => {
      resumed += 1;
      return { resumed: 1, failed: 0 };
    },
  });
  assert.equal(first.resumed, 1);
  assert.equal(resumed, 1);

  const second = await autoResumeOnBoot({}, store, {
    bootId: 'boot-1',
    listed: { items: [] },
    pending,
    resumable: pending.items,
    resume: async () => {
      resumed += 1;
      return { resumed: 1, failed: 0 };
    },
  });
  assert.equal(second.skipped, 'already-ran');
  assert.equal(resumed, 1);

  const third = await autoResumeOnBoot({}, store, {
    bootId: 'boot-2',
    listed: { items: [] },
    pending: { items: [] },
    resume: async () => ({ resumed: 0, failed: 0 }),
  });
  assert.equal(third.items, 0);
});

test('boot auto-resume stays off when the switch is off', async () => {
  const store = tempStore();
  const result = await autoResumeOnBoot({}, store, {
    bootId: 'boot-off',
    listed: { items: [] },
    pending: { items: [{ id: 'scan:a', source: 'scan', updatedAt: 1 }] },
    resume: async () => ({ resumed: 1, failed: 0 }),
  });
  assert.equal(result.skipped, 'disabled');
});

test('hasRunningSession only reports running sessions', () => {
  assert.equal(hasRunningSession({ items: [{ running: true }] }), true);
  assert.equal(hasRunningSession({ items: [{ running: false }] }), false);
  assert.equal(hasRunningSession({ items: [] }), false);
  assert.equal(hasRunningSession(undefined), false);
});

test('tick arms a countdown right after a real turn even when sessions are very recent', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const now = 10_000_000;
  const items = [{ id: 'scan:rt', source: 'scan', sessionId: 'rt', updatedAt: now, userSeq: 7 }];
  const result = await autoRestartTick({}, store, {
    now,
    listed: { items: [{ sessionId: 'rt', running: false, updatedAt: now }] },
    pending: { items },
    resumable: items,
    exit: () => {},
  });
  assert.equal(result.action, 'countdown', '不应再按 idleMinutes 挡，最近活动即可倒计时');
});

test('tick still defers while a session is running', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [{ id: 'scan:run', source: 'scan', sessionId: 'run', updatedAt: 1, userSeq: 5 }];
  const result = await autoRestartTick({}, store, {
    now: 10_000_000,
    listed: { items: [{ sessionId: 'run', running: true, updatedAt: 1 }] },
    pending: { items },
    resumable: items,
    exit: () => {},
  });
  assert.equal(result.action, 'busy');
});

test('auto restart prefers supervisor and fires once per fingerprint', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const exits = [];
  const items = [{ id: 'scan:r1', source: 'scan', updatedAt: 5 }];
  const options = {
    now: 10_000_000,
    listed: { items: [{ running: false, updatedAt: 1 }] },
    pending: { items },
    resumable: items,
    noticeMs: 0,
    exit: (code) => exits.push(code),
  };

  const previous = process.env.DSH_PLANBOX_SUPERVISOR;
  process.env.DSH_PLANBOX_SUPERVISOR = '1';
  try {
    const first = await autoRestartTick({}, store, options);
    assert.equal(first.action, 'restart-supervisor');
    assert.deepEqual(exits, [75]);
    const second = await autoRestartTick({}, store, options);
    assert.equal(second.action, 'pending');
    assert.deepEqual(exits, [75]);
  } finally {
    if (previous === undefined) delete process.env.DSH_PLANBOX_SUPERVISOR;
    else process.env.DSH_PLANBOX_SUPERVISOR = previous;
  }
});

test('auto restart falls back to the builtin relauncher', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const exits = [];
  let spawned = 0;
  const pending = { items: [{ id: 'scan:b1', source: 'scan', updatedAt: 7 }] };
  const options = {
    now: 10_000_000,
    listed: { items: [{ running: false, updatedAt: 1 }] },
    pending,
    resumable: pending.items,
    noticeMs: 0,
    exit: (code) => exits.push(code),
    spawnRelaunch: () => {
      spawned += 1;
      return true;
    },
  };
  const result = await autoRestartTick({}, store, options);
  assert.equal(result.action, 'restart-builtin');
  assert.equal(spawned, 1);
  assert.deepEqual(exits, [0]);

  const again = await autoRestartTick({}, store, options);
  assert.equal(again.action, 'pending');
});

test('auto restart stops when no restart path is available', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const exits = [];
  const result = await autoRestartTick({}, store, {
    now: 10_000_000,
    listed: { items: [{ running: false, updatedAt: 1 }] },
    pending: { items: [{ id: 'scan:c1', source: 'scan', updatedAt: 3 }] },
    resumable: [{ id: 'scan:c1', source: 'scan', updatedAt: 3 }],
    noticeMs: 0,
    exit: (code) => exits.push(code),
    spawnRelaunch: () => false,
  });
  assert.equal(result.action, 'no-restart-path');
  assert.deepEqual(exits, []);
  const state = JSON.parse(fs.readFileSync(path.join(store.dataDir, 'auto-run.json'), 'utf8'));
  assert.equal(state.restartBlocked, true);
});

test('auto restart skips busy sessions and empty lists', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const exits = [];
  const busy = await autoRestartTick({}, store, {
    now: 10_000_000,
    listed: { items: [{ running: true, updatedAt: 1 }] },
    pending: { items: [{ id: 'scan:d1', source: 'scan', updatedAt: 1 }] },
    exit: (code) => exits.push(code),
  });
  assert.equal(busy.action, 'busy');

  const empty = await autoRestartTick({}, store, {
    now: 10_000_000,
    listed: { items: [{ running: false, updatedAt: 1 }] },
    pending: { items: [] },
    exit: (code) => exits.push(code),
  });
  assert.equal(empty.action, 'empty');
  assert.deepEqual(exits, []);
  assert.equal(pendingFingerprint([{ id: 'a', updatedAt: 1 }]), pendingFingerprint([{ id: 'a', updatedAt: 1 }]));
  assert.notEqual(pendingFingerprint([{ id: 'a', updatedAt: 1 }]), pendingFingerprint([{ id: 'a', updatedAt: 2 }]));
});

test('detectResumePlugins finds other resume bundles only', () => {
  assert.deepEqual(
    detectResumePlugins(['dsh-planbox-dyb', 'dsh-auto-resume', 'dsh-continue-helper', 'unrelated']),
    ['dsh-auto-resume', 'dsh-continue-helper'],
  );
  assert.deepEqual(detectResumePlugins(undefined), []);
  assert.deepEqual(detectResumePlugins(['plain-name']), []);
});

test('auto features stay disabled when another resume plugin is installed', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  store.conflictPlugins = ['dsh-auto-resume'];

  const boot = await autoResumeOnBoot({}, store, {
    bootId: 'boot-conflict',
    listed: { items: [] },
    pending: { items: [{ id: 'scan:a', updatedAt: 1 }] },
    resume: async () => {
      throw new Error('must not resume when another plugin is present');
    },
  });
  assert.equal(boot.skipped, 'conflict');
  assert.deepEqual(boot.plugins, ['dsh-auto-resume']);

  const tick = await autoRestartTick({}, store, { now: 10_000_000 });
  assert.equal(tick.action, 'conflict');
});

test('auto-resume still resumes sessions the user kept talking in', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [
    { id: 'scan:a', source: 'scan', sessionId: 'a', anchor: { seq: 5 }, updatedAt: 1 },
    { id: 'scan:b', source: 'scan', sessionId: 'b', anchor: { seq: 5 }, updatedAt: 2 },
  ];
  let resumedIds = null;
  const result = await autoResumeOnBoot({}, store, {
    bootId: 'boot-anchor',
    listed: { items: [] },
    pending: { items },
    events: async (sessionId) => ({
      records:
        sessionId === 'a'
          ? [{ event: { seq: 5, type: 'user/message' } }, { event: { seq: 6, type: 'assistant/message' } }]
          : [
              { event: { seq: 5, type: 'user/message' } },
              { event: { seq: 9, type: 'user/message' } },
            ],
    }),
    resume: async (_ctx, _store, opts) => {
      resumedIds = opts.ids;
      return { resumed: opts.ids.length, failed: 0 };
    },
  });
  assert.deepEqual([...resumedIds].sort(), ['scan:a', 'scan:b']);
  assert.equal(result.resumed, 2, '后来发的消息不再取消已登记任务');
});

test('unreadable events are classified apart from advanced items', async () => {
  const items = [{ id: 'scan:x', sessionId: 'x', anchor: { seq: 3 } }];
  const events = async () => {
    throw new Error('unavailable');
  };
  // filterUnchangedAnchors 保持旧签名：读不到时不出现在可续跑列表里。
  assert.deepEqual(await filterUnchangedAnchors({}, items, { events }), []);
  const classified = await classifyAnchors({}, items, { events });
  assert.deepEqual(classified.keep, []);
  assert.deepEqual(classified.advanced, []);
  assert.equal(classified.unreadable.length, 1, '读不到 ≠ 已推进');
  assert.equal(classified.unreadable[0].id, 'scan:x');
});

test('boot auto-resume keeps queue items when a session is unreadable', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  store.add({ sessionId: 'x', title: '读不到也要留着', prompt: '继续', origin: 'scan' });
  const items = store.queue();
  assert.equal(items.length, 1);
  const scanItem = { id: 'scan:x', source: 'scan', sessionId: 'x', updatedAt: 1, anchor: { seq: 3 } };

  const result = await autoResumeOnBoot({}, store, {
    bootId: 'boot-unreadable',
    listed: { items: [{ sessionId: 'x', running: false, updatedAt: 1 }] },
    pending: { items: [scanItem] },
    events: async () => {
      throw new Error('unavailable');
    },
    resume: async () => {
      throw new Error('must not resume unreadable sessions');
    },
  });

  assert.equal(result.skipped, 'unverified');
  assert.equal(result.unreadable, 1);
  assert.equal(store.queue().length, 1, '队列不能被当成“已推进”消费掉');
  assert.deepEqual(store.dismissed(), {});
});

test('idle tick never settles or restarts on unreadable sessions', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  store.add({ sessionId: 'y', title: '读不到', prompt: '继续', origin: 'scan' });
  assert.equal(store.queue().length, 1);
  const items = [{ id: 'scan:y', source: 'scan', sessionId: 'y', updatedAt: 1, anchor: { seq: 3 } }];
  const exits = [];

  const result = await autoRestartTick({}, store, {
    now: 10_000_000,
    listed: { items: [{ sessionId: 'y', running: false, updatedAt: 1 }] },
    pending: { items },
    events: async () => {
      throw new Error('unavailable');
    },
    exit: (code) => exits.push(code),
  });

  assert.equal(result.action, 'unreadable');
  assert.deepEqual(exits, [], '读不到时不能触发重启');
  assert.equal(store.queue().length, 1, '读不到的条目必须保留');
  assert.deepEqual(store.dismissed(), {});
});

test('tick clears a stale countdown when nothing is pending', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const autoRun = path.join(store.dataDir, 'auto-run.json');
  fs.writeFileSync(
    autoRun,
    JSON.stringify({ restartAt: 10_000_500, requestedFingerprint: 'fp-1' }),
    'utf8',
  );

  const result = await autoRestartTick({}, store, {
    now: 10_000_000,
    listed: { items: [{ running: false, updatedAt: 1 }] },
    pending: { items: [] },
  });

  assert.equal(result.action, 'empty');
  const state = JSON.parse(fs.readFileSync(autoRun, 'utf8'));
  assert.equal(state.restartAt, 0, '终止分支必须清掉倒计时');
  assert.equal(state.requestedFingerprint, '');
});

test('a transient unreadable read keeps the armed countdown', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [{ id: 'queue:u1', source: 'scan', origin: 'scan', sessionId: 'u1', updatedAt: 1, anchor: { seq: 1 } }];
  const autoRun = path.join(store.dataDir, 'auto-run.json');
  fs.writeFileSync(autoRun, JSON.stringify({ restartAt: 10_000_030, requestedFingerprint: 'fp' }), 'utf8');

  const result = await autoRestartTick({}, store, {
    now: 10_000_000,
    listed: { items: [{ running: false, updatedAt: 1 }] },
    pending: { items },
    events: async () => {
      throw new Error('unavailable');
    },
    exit: () => {},
  });

  assert.equal(result.action, 'unreadable');
  const state = JSON.parse(fs.readFileSync(autoRun, 'utf8'));
  assert.equal(state.restartAt, 10_000_030, '倒计时不能被一次读失败清掉');
});

test('starting a new turn cancels an armed countdown', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [{ id: 'queue:t1', source: 'queue', sessionId: 't1', updatedAt: 1, anchor: { seq: 1 } }];
  const autoRun = path.join(store.dataDir, 'auto-run.json');
  fs.writeFileSync(autoRun, JSON.stringify({ restartAt: 10_000_180, requestedFingerprint: 'fp' }), 'utf8');

  const result = await autoRestartTick({}, store, {
    now: 10_000_000,
    listed: { items: [{ running: true, updatedAt: 9_999_900 }] },
    pending: { items },
    resumable: items,
    exit: () => {},
  });

  assert.equal(result.action, 'busy');
  const state = JSON.parse(fs.readFileSync(autoRun, 'utf8'));
  assert.equal(state.restartAt, 0, '新轮次开始时必须撤掉倒计时');
});

test('a running turn right after the countdown banner keeps the armed countdown', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const future = Date.now() + 60_000;
  fs.writeFileSync(
    path.join(store.dataDir, 'auto-run.json'),
    JSON.stringify({ restartAt: future, requestedFingerprint: 'fp', restartItems: [{ sessionId: 's', source: 'scan' }] }),
  );
  restartRuntime.countdownNoticeAt = Date.now();
  try {
    const result = await autoRestartTick({}, store, {
      listed: { items: [{ running: true, updatedAt: Date.now() }] },
    });
    assert.equal(result.action, 'busy');
    const state = JSON.parse(fs.readFileSync(path.join(store.dataDir, 'auto-run.json'), 'utf8'));
    assert.equal(Number(state.restartAt), future, '横幅自己的回合不能清掉倒计时');
  } finally {
    restartRuntime.countdownNoticeAt = 0;
  }
});

test('a written desktopBridge is not re-armed by the next tick', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [{ id: 'queue:b1', source: 'queue', sessionId: 'b1', updatedAt: 1, anchor: { seq: 1 } }];
  const autoRun = path.join(store.dataDir, 'auto-run.json');
  fs.writeFileSync(
    autoRun,
    JSON.stringify({ restartAt: 0, desktopBridge: 1796488049586, requestedFingerprint: '' }),
    'utf8',
  );

  const result = await autoRestartTick({}, store, {
    now: 10_000_000,
    listed: { items: [{ running: false, updatedAt: 1 }] },
    pending: { items },
    resumable: items,
    exit: () => {},
  });

  assert.equal(result.action, 'bridge-pending');
  const state = JSON.parse(fs.readFileSync(autoRun, 'utf8'));
  assert.equal(state.restartAt, 0, '等页面调桥期间不能重新起倒计时');
});

test('a deferred desktop restart is not re-announced by ticks when the fingerprint drifts', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [
    {
      id: 'scan:x',
      source: 'scan',
      origin: 'scan',
      sessionId: 's1',
      updatedAt: 5,
      anchor: { seq: 3, turn: 2 },
      turn: 2,
      userSeq: 7,
    },
  ];
  const armedFp = pendingFingerprint(items);
  const autoRun = path.join(store.dataDir, 'auto-run.json');
  fs.writeFileSync(
    autoRun,
    JSON.stringify({
      restartAt: 9_000,
      requestedFingerprint: armedFp,
      restartBootId: 'boot-x',
      restartItems: [{ sessionId: 's1', source: 'scan', userSeq: 7 }],
      restartBudgetUsed: true,
      restartBudgetUserSeq: 7,
      deferAt: 9_500,
    }),
    'utf8',
  );
  const prompts = [];
  const ctx = {
    get() {
      return undefined;
    },
    sessionController: {
      async prompt(request) {
        prompts.push(request);
        return { accepted: true };
      },
      async list() {
        return { items: [{ sessionId: 's1', running: false, updatedAt: 999, blank: false }] };
      },
    },
  };
  // 「重启中」提示自己开了回合 → 会话 updatedAt 变了 → 指纹漂移。
  const drifted = [{ ...items[0], updatedAt: 999 }];
  const result = await autoRestartTick(ctx, store, {
    now: 10_000_000,
    listed: { items: [{ sessionId: 's1', running: false, updatedAt: 999, blank: false }] },
    pending: { items: drifted },
    resumable: drifted,
    exit: () => {},
  });
  assert.equal(result.action, 'deferred-busy', '延后重试期间 tick 不插手');
  assert.equal(prompts.length, 0, '延后期间不再发「重启中」（否则又开一个回合，永远等不到空闲）');
  const state = JSON.parse(fs.readFileSync(autoRun, 'utf8'));
  assert.equal(state.requestedFingerprint, armedFp, '不能把指纹改成漂移值，否则 3 秒重试链会断');
  assert.equal(state.restartAt, 9_000, '倒计时窗口不能被 tick 清掉');
});

test('clearing a restart window also clears a pending defer marker', () => {
  const store = tempStore();
  const state = { restartAt: 9_000, requestedFingerprint: 'fp', restartItems: [], deferAt: 9_500 };
  clearRestartWindow(store, state, 'test', { keepItems: true });
  const written = JSON.parse(fs.readFileSync(path.join(store.dataDir, 'auto-run.json'), 'utf8'));
  assert.equal(written.restartAt, 0);
  assert.equal(written.deferAt, 0, '撤销窗口后延后标记也要清掉，别挡住下一轮倒计时');
});

test('session activity cancels the countdown immediately', () => {
  const store = tempStore();
  const autoRun = path.join(store.dataDir, 'auto-run.json');
  fs.writeFileSync(autoRun, JSON.stringify({ restartAt: 10_000_180, requestedFingerprint: 'fp' }), 'utf8');

  assert.equal(cancelCountdownForActivity(store), true);
  let state = JSON.parse(fs.readFileSync(autoRun, 'utf8'));
  assert.equal(state.restartAt, 0);
  assert.equal(state.requestedFingerprint, '');

  assert.equal(cancelCountdownForActivity(store), false, '没有倒计时时不做写盘');
});

test('countdown posts one visible notice into the session', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [{ id: 'scan:n1', source: 'scan', sessionId: 'n1', updatedAt: 1, anchor: { seq: 1 } }];
  const sent = [];
  const ctx = {
    sessionController: {
      prompt: async (request) => {
        sent.push(request);
        return { ok: true };
      },
    },
  };
  const result = await autoRestartTick(ctx, store, {
    now: 10_000_000,
    listed: { items: [{ sessionId: 'n1', running: false, updatedAt: 1 }] },
    pending: { items },
    resumable: items,
    exit: () => {},
  });
  assert.equal(result.action, 'countdown');
  assert.equal(sent.length, 1, '起倒计时时留一条可见提示');
  const text = sent[0].content?.[0]?.text ?? '';
  assert.match(text, /将在 3 分钟后自动重启/);
  assert.ok(text.endsWith(AUTO_MESSAGE_MARKER), '提示要带零宽标记，避免被当成真人发言');
});

test('countdown notice is posted once per armed window', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [{ id: 'scan:n2', source: 'scan', sessionId: 'n2', updatedAt: 1, anchor: { seq: 1 } }];
  const sent = [];
  const ctx = {
    sessionController: {
      prompt: async (request) => {
        sent.push(request);
        return { ok: true };
      },
    },
  };
  const options = {
    now: 10_000_000,
    listed: { items: [{ sessionId: 'n2', running: false, updatedAt: 1 }] },
    pending: { items },
    resumable: items,
    exit: () => {},
  };
  await autoRestartTick(ctx, store, options);
  await autoRestartTick(ctx, store, { ...options, now: 10_000_010 });
  assert.equal(sent.length, 1, '同一批同一窗口只提示一次');
});

test('runtime-context injection does not count as an advanced anchor', async () => {
  const items = [{ id: 'scan:i', sessionId: 'i', anchor: { seq: 5 }, updatedAt: 1 }];
  const classified = await classifyAnchors({}, items, {
    events: async () => ({
      records: [
        { event: { seq: 5, type: 'user/message' } },
        { event: { seq: 9, type: 'user/message', data: { source: { kind: 'runtime-context' } } } },
      ],
    }),
  });
  assert.equal(classified.keep.length, 1, '注入上下文不是用户推进');
  assert.deepEqual(classified.advanced, []);

  const real = await classifyAnchors({}, items, {
    events: async () => ({
      records: [
        { event: { seq: 5, type: 'user/message' } },
        { event: { seq: 9, type: 'user/message', data: { source: { kind: 'user' } } } },
      ],
    }),
  });
  assert.deepEqual(real.keep, []);
  assert.equal(real.advanced.length, 1, '真的用户消息仍算推进');
});

test('renameWithRetry retries transient locks and surfaces real errors', () => {
  const calls = [];
  const flaky = (_from, _to) => {
    calls.push(1);
    if (calls.length < 3) {
      const error = new Error('locked');
      error.code = 'EPERM';
      throw error;
    }
  };
  assert.equal(renameWithRetry('a.tmp', 'a.json', { rename: flaky, delayMs: 0 }), 3);

  const fatal = () => {
    const error = new Error('gone');
    error.code = 'ENOENT';
    throw error;
  };
  assert.throws(() => renameWithRetry('a.tmp', 'a.json', { rename: fatal, attempts: 5 }),
    /gone/);
});

test('auto restart settles advanced items and skips when nothing is resumable', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const exits = [];
  const items = [{ id: 'scan:old', source: 'scan', sessionId: 'old', updatedAt: 4 }];
  const result = await autoRestartTick({}, store, {
    now: 10_000_000,
    listed: { items: [{ running: false, updatedAt: 1 }] },
    pending: { items },
    resumable: [],
    exit: (code) => exits.push(code),
  });
  assert.equal(result.action, 'no-resumable');
  assert.deepEqual(exits, []);
  assert.ok(store.dismissed().old > 0, '已推进的扫描项应写忽略');
});

test('auto restart respects the attempt cap and silence window', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [{ id: 'scan:f1', source: 'scan', updatedAt: 9 }];
  const fingerprint = pendingFingerprint(items);
  fs.writeFileSync(
    path.join(store.dataDir, 'auto-run.json'),
    JSON.stringify({
      attempts: 2,
      lastFailure: { at: 1, fingerprint, items: [{ id: 'scan:f1', error: 'boom' }] },
    }),
    'utf8',
  );
  const exits = [];
  const limited = await autoRestartTick({}, store, {
    now: 10_000_000,
    listed: { items: [{ running: false, updatedAt: 1 }] },
    pending: { items },
    resumable: items,
    exit: (code) => exits.push(code),
  });
  assert.equal(limited.action, 'failed-limit');
  assert.deepEqual(exits, []);

  fs.writeFileSync(
    path.join(store.dataDir, 'auto-run.json'),
    JSON.stringify({ lastResumedAt: 10_000_000 - 30_000 }),
    'utf8',
  );
  const silent = await autoRestartTick({}, store, {
    now: 10_000_000,
    listed: { items: [{ running: false, updatedAt: 1 }] },
    pending: { items },
    resumable: items,
    exit: (code) => exits.push(code),
  });
  assert.equal(silent.action, 'silence');
});

test('deadline timer performs the restart without re-running the budget gate', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [
    { id: 'scan:dead', source: 'scan', sessionId: 'dead', updatedAt: 2, anchor: { seq: 1 } },
  ];
  const exits = [];
  const armed = await autoRestartTick({}, store, {
    now: 1_000_000,
    listed: { items: [{ running: false, updatedAt: 1 }] },
    pending: { items },
    resumable: items,
    noticeMs: 60,
    exit: (code) => exits.push(code),
    spawnRelaunch: () => true,
  });
  assert.equal(armed.action, 'countdown');
  const armedState = JSON.parse(fs.readFileSync(path.join(store.dataDir, 'auto-run.json'), 'utf8'));
  assert.ok(Number(armedState.restartAt) > 0);

  // 等过 deadline：不再依赖巡检重算，直接退出重启。
  await new Promise((resolve) => setTimeout(resolve, 250));
  assert.deepEqual(exits, [0], '到点应直接执行内置 relaunch');
});

test('userSpokeSince detects a newer real user message', async () => {
  const ctx = {
    sessionController: {
      events: async () => ({
        records: [
          {
            type: 'event',
            event: {
              type: 'user/message',
              seq: 11,
              time: 2,
              data: { content: [{ type: 'text', text: '我又说了一句' }] },
            },
          },
        ],
      }),
    },
  };
  assert.equal(await userSpokeSince(ctx, { restartItems: [{ sessionId: 's1', userSeq: 10 }] }), true);
  assert.equal(await userSpokeSince(ctx, { restartItems: [{ sessionId: 's1', userSeq: 11 }] }), false);
  assert.equal(await userSpokeSince({}, { restartItems: [{ sessionId: 's1', userSeq: 10 }] }), false);
});

test('userSpokeDetailsSince returns the seq and event time that canceled the countdown', async () => {
  const ctx = {
    sessionController: {
      events: async () => ({
        records: [
          {
            type: 'event',
            event: {
              type: 'user/message',
              seq: 11,
              time: 2345,
              data: { content: [{ type: 'text', text: '我取消' }] },
            },
          },
        ],
      }),
    },
  };
  assert.deepEqual(await userSpokeDetailsSince(ctx, { restartItems: [{ sessionId: 's1', userSeq: 10 }] }), {
    spoke: true,
    seq: 11,
    at: 2345,
  });
  assert.deepEqual(await userSpokeDetailsSince(ctx, { restartItems: [{ sessionId: 's1', userSeq: 11 }] }), {
    spoke: false,
    seq: 0,
    at: 0,
  });
});

test('userSpokeDetailsSince detects a cross-session user message after the budget baseline', async () => {
  const calls = [];
  const ctx = {
    sessionController: {
      list: async () => ({
        items: [
          { sessionId: 'armed', running: false, updatedAt: 1_000 },
          { sessionId: 'other', running: false, updatedAt: 6_000 },
        ],
      }),
      events: async (request) => {
        const id = request?.address?.sessionId;
        calls.push(id);
        if (id === 'other') {
          return {
            records: [
              {
                type: 'event',
                event: {
                  type: 'user/message',
                  seq: 7,
                  time: 6_000,
                  data: { source: { kind: 'user' }, content: [{ type: 'text', text: '另一会话又发言' }] },
                },
              },
            ],
          };
        }
        return { records: [] };
      },
    },
  };
  const state = { restartItems: [{ sessionId: 'armed', userSeq: 10 }], restartBudgetAt: 5_000 };
  assert.deepEqual(await userSpokeDetailsSince(ctx, state), { spoke: true, seq: 7, at: 6_000 });
  assert.deepEqual(calls.sort(), ['armed', 'other'], '倒计时绑定会话查完后，再按预算时间查有更新的其他会话');
});

test('deadline cancels the restart when the user keeps talking', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [
    { id: 'scan:talk', source: 'scan', sessionId: 'talk', updatedAt: 2, userSeq: 5, anchor: { seq: 5 } },
  ];
  const exits = [];
  const ctx = {
    sessionController: {
      events: async () => ({
        records: [
          {
            type: 'event',
            event: { type: 'user/message', seq: 6, time: 3, data: { content: [{ type: 'text', text: '等等' }] } },
          },
        ],
      }),
    },
  };
  const armed = await autoRestartTick(ctx, store, {
    now: Date.now(),
    listed: { items: [{ sessionId: 'talk', running: false, updatedAt: 2 }] },
    pending: { items },
    resumable: items,
    noticeMs: 60,
    exit: (code) => exits.push(code),
    spawnRelaunch: () => true,
  });
  assert.equal(armed.action, 'countdown');
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.deepEqual(exits, [], '用户继续发言后不应重启');
  const state = JSON.parse(fs.readFileSync(path.join(store.dataDir, 'auto-run.json'), 'utf8'));
  assert.equal(Number(state.restartAt ?? 0), 0, '倒计时应被撤销');
});

test('quiet tick keeps no-op logs out', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const logs = [];
  const original = console.log;
  console.log = (...args) => {
    logs.push(args.map(String).join(' '));
  };
  try {
    const result = await autoRestartTick({}, store, {
      quiet: true,
      now: 10_000_000,
      listed: { items: [] },
      pending: { items: [] },
      resumable: [],
    });
    assert.ok(['empty', 'no-resumable', 'manual-only'].includes(result.action), result.action);
    assert.equal(
      logs.some((line) => line.startsWith('[planbox-dyb] tick ')),
      false,
      '空转结果不应写 tick 日志',
    );
  } finally {
    console.log = original;
  }
});

test('quiet tick does not repeat an armed countdown log', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [{ id: 'scan:q', source: 'scan', sessionId: 'q', updatedAt: 1, userSeq: 1 }];
  const options = {
    now: 10_000_000,
    listed: { items: [{ sessionId: 'q', running: false, updatedAt: 1 }] },
    pending: { items },
    resumable: items,
    noticeMs: 60_000,
    exit: () => {},
  };
  const armed = await autoRestartTick({}, store, options);
  assert.equal(armed.action, 'countdown');

  const logs = [];
  const original = console.log;
  console.log = (...args) => {
    logs.push(args.map(String).join(' '));
  };
  try {
    const again = await autoRestartTick({}, store, { ...options, quiet: true, now: 10_000_010 });
    assert.equal(again.action, 'countdown');
    assert.equal(
      logs.some((line) => line.startsWith('[planbox-dyb] tick ')),
      false,
      '重复报告已有倒计时不应再写日志',
    );
  } finally {
    console.log = original;
  }
});

test('rememberBounded keeps only the newest entries', () => {
  const set = new Set();
  rememberBounded(set, 'a', 2);
  rememberBounded(set, 'b', 2);
  rememberBounded(set, 'c', 2);
  assert.deepEqual([...set], ['b', 'c']);
});

test('anyRunningSessions treats read failures as busy', async () => {
  assert.equal(await anyRunningSessions({}), false, '没有会话服务时按不忙处理');
  assert.equal(
    await anyRunningSessions({
      sessionController: { list: async () => ({ items: [{ running: true }] }) },
    }),
    true,
  );
  assert.equal(
    await anyRunningSessions({
      sessionController: {
        list: async () => {
          throw new Error('boom');
        },
      },
    }),
    true,
    '读失败按忙处理，避免撞退出确认',
  );
});

test('restartDeferExpired bounds the busy deferral window', () => {
  const now = 1_000_000;
  assert.equal(restartDeferExpired(0, now), false, '没有延后记录不算过期');
  assert.equal(restartDeferExpired(now - 1_000, now), false, '刚延后不算过期');
  assert.equal(restartDeferExpired(now - RESTART_DEFER_MAX_MS, now), true, '到上限即过期');
  assert.equal(restartDeferExpired(now - 10, now, 5), true, '可自定义上限');
});

test('tickStalled detects a hung tick', () => {
  const now = 1_000_000;
  assert.equal(tickStalled(0, now), false, '没有开始时间不算卡死');
  assert.equal(tickStalled(now - 1_000, now), false, '刚开始不算卡死');
  assert.equal(tickStalled(now - TICK_STALE_MS, now), true, '到上限即卡死');
  assert.equal(tickStalled(now - 5, now, 5), true, '可自定义上限');
});

test('raceWithTimeout falls back when the host call never resolves', async () => {
  const never = new Promise(() => {});
  assert.equal(await raceWithTimeout(never, 20, 'fallback'), 'fallback');
  assert.equal(await raceWithTimeout(Promise.resolve('ok'), 100), 'ok');
});

test('boot resumes carried restart items even when only model tasks are queued', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const sessionId = 'carry-boot';
  fs.writeFileSync(
    path.join(store.dataDir, 'auto-run.json'),
    JSON.stringify({ restartItems: [{ sessionId, source: 'scan' }], bootId: 'old-boot' }),
  );
  const prompts = [];
  const controller = {
    prompt: async (request) => {
      prompts.push(request);
      return { ok: true };
    },
  };
  const tick = await autoRestartTick(
    { get: (name) => (name === 'sessionController' ? controller : undefined) },
    store,
    {
      now: 10_000,
      listed: { items: [{ sessionId, running: false, updatedAt: 1 }] },
      pending: {
        items: [{ id: 'queue:1', source: 'queue', origin: 'model', sessionId: 'm', updatedAt: 1 }],
      },
      resumable: [],
      exit: () => {},
    },
  );
  assert.equal(tick.action, 'carried-resume', '没有可扫项时也要用 restartItems 续跑');
  assert.equal(tick.resumed, 1);
  assert.equal(prompts.length, 1, '应给触发会话发续跑提示');
});

test('canceled countdown does not resend carried resume', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const sessionId = 'same-process';
  fs.writeFileSync(
    path.join(store.dataDir, 'auto-run.json'),
    JSON.stringify({
      bootId: PROCESS_BOOT_ID,
      restartItems: [{ sessionId, source: 'scan' }],
      restartBudgetUsed: false,
    }),
  );
  const prompts = [];
  const controller = { prompt: async (request) => { prompts.push(request); } };
  const tick = await autoRestartTick(
    { get: (name) => (name === 'sessionController' ? controller : undefined) },
    store,
    {
      now: 10_000,
      listed: { items: [{ sessionId, running: false, updatedAt: 1 }] },
      pending: { items: [] },
      exit: () => {},
    },
  );
  assert.equal(tick.action, 'empty', '同进程取消后不应走 carried-resume');
  assert.equal(prompts.length, 0, '不能误发「已重启」续跑提示');
});

test('clearRestartWindow clears captured restart items', () => {
  const store = tempStore();
  fs.writeFileSync(
    path.join(store.dataDir, 'auto-run.json'),
    JSON.stringify({ restartAt: 1, requestedFingerprint: 'f', restartItems: [{ sessionId: 'a' }] }),
  );
  clearRestartWindow(store, {
    restartAt: 1,
    requestedFingerprint: 'f',
    desktopBridge: 0,
    restartItems: [{ sessionId: 'a' }],
  });
  const state = JSON.parse(fs.readFileSync(path.join(store.dataDir, 'auto-run.json'), 'utf8'));
  assert.deepEqual(state.restartItems, []);
  assert.equal(state.restartAt, 0);

  // 倒计时已被取消（restartAt=0）但 restartItems 残留时，也要清空。
  fs.writeFileSync(
    path.join(store.dataDir, 'auto-run.json'),
    JSON.stringify({ restartAt: 0, requestedFingerprint: '', desktopBridge: 0, restartItems: [{ sessionId: 'b' }] }),
  );
  clearRestartWindow(store, { restartAt: 0, requestedFingerprint: '', desktopBridge: 0, restartItems: [{ sessionId: 'b' }] });
  const cleared = JSON.parse(fs.readFileSync(path.join(store.dataDir, 'auto-run.json'), 'utf8'));
  assert.deepEqual(cleared.restartItems, [], '倒计时已取消时也要清空待续项');
});

test('clearing a countdown records the reason', () => {
  const store = tempStore();
  const reasons = [];
  setClearLogger((reason) => reasons.push(reason));
  try {
    fs.writeFileSync(
      path.join(store.dataDir, 'auto-run.json'),
      JSON.stringify({ restartAt: 5, requestedFingerprint: 'f2', restartItems: [{ sessionId: 'c' }] }),
      'utf8',
    );
    clearRestartWindow(
      store,
      { restartAt: 5, requestedFingerprint: 'f2', desktopBridge: 0, restartItems: [{ sessionId: 'c' }] },
      'unit-test',
    );
    assert.deepEqual(reasons, ['unit-test']);
  } finally {
    setClearLogger(null);
  }
});

test('appendPluginLog writes diagnostics into the data dir', () => {
  const store = tempStore();
  appendPluginLog(store, 'unit-test line');
  const text = fs.readFileSync(path.join(store.dataDir, 'plugin.log'), 'utf8');
  assert.match(text, /unit-test line/);
});

test('cancelling a countdown keeps restart items for the next real turn', () => {
  const store = tempStore();
  fs.writeFileSync(
    path.join(store.dataDir, 'auto-run.json'),
    JSON.stringify({
      restartAt: Date.now() + 60_000,
      desktopBridge: 0,
      requestedFingerprint: 'fp',
      restartItems: [{ sessionId: 'a' }],
      restartBudgetUsed: true,
    }),
  );
  assert.equal(cancelCountdownForActivity(store), true);
  const state = JSON.parse(fs.readFileSync(path.join(store.dataDir, 'auto-run.json'), 'utf8'));
  assert.equal(state.restartAt, 0, '叫停应清掉倒计时');
  assert.deepEqual(state.restartItems, [{ sessionId: 'a' }], '叫停应保留待续项');
  assert.equal(state.restartBudgetUsed, true, '这个底层 helper 只清窗口；真实消息路径随后按新一轮释放预算');
});

test('model queue items stay out of the automatic path', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  store.add({ sessionId: 'q1', title: '模型登记', prompt: '继续', origin: 'model' });
  const items = store.queue();
  assert.equal(items.length, 1);

  const exits = [];
  const tick = await autoRestartTick({}, store, {
    now: 10_000_000,
    listed: { items: [{ running: false, updatedAt: 1 }] },
    pending: { items },
    resumable: items,
    exit: (code) => exits.push(code),
  });
  assert.equal(tick.action, 'manual-only', '模型登记任务不参与自动重启');
  assert.deepEqual(exits, []);

  let resumed = null;
  const boot = await autoResumeOnBoot({}, store, {
    bootId: 'boot-model-queue',
    listed: { items: [] },
    pending: { items },
    resumable: items,
    resume: async () => {
      resumed = true;
      return { resumed: items.length, failed: 0, results: [] };
    },
  });
  assert.deepEqual(boot, { resumed: 0, failed: 0, items: 0 }, '模型登记任务不自动续跑');
  assert.equal(resumed, null);
  assert.equal(store.queue().length, 1, '任务留在面板等待人工审核');
});
test('boot resumes carried restart items when rescan finds nothing', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const sessionId = 'session-carry';
  fs.writeFileSync(
    path.join(store.dataDir, 'auto-run.json'),
    JSON.stringify({
      status: 'done',
      resumed: 1,
      failed: 0,
      restartItems: [{ sessionId, source: 'scan' }],
      restartBudgetUsed: true,
      bootId: 'old-boot',
    }),
  );
  const prompts = [];
  const controller = {
    prompt: async (request) => {
      prompts.push(request);
      return { ok: true };
    },
  };
  const boot = await autoResumeOnBoot(
    { get: (name) => (name === 'sessionController' ? controller : undefined) },
    store,
    {
      bootId: 'boot-carry',
      listed: { items: [{ sessionId, running: false, updatedAt: 1 }] },
      pending: { items: [] },
    },
  );
  assert.deepEqual(boot, { resumed: 1, failed: 0, items: 0 });
  assert.equal(prompts.length, 1, '重启后应给触发会话发续跑提示');
  const afterCarry = JSON.parse(fs.readFileSync(path.join(store.dataDir, 'auto-run.json'), 'utf8'));
  assert.deepEqual(afterCarry.restartItems, [], '成功后必须清空 carried 项，避免下次重启重复提示');
  assert.equal(prompts[0].mode, 'queue');
  assert.match(prompts[0].content[0].text, /^\[PlanBox\] /);
});

test('carried resume failure keeps that item for the next boot', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  fs.writeFileSync(
    path.join(store.dataDir, 'auto-run.json'),
    JSON.stringify({
      status: 'done',
      restartItems: [
        { sessionId: 'bad', source: 'scan', userSeq: 2 },
        { sessionId: 'ok', source: 'scan', userSeq: 3 },
      ],
      bootId: 'old-boot',
    }),
  );
  const controller = {
    prompt: async (request) => {
      if (request.sessionId === 'bad') throw new Error('busy');
      return { ok: true };
    },
  };
  const boot = await autoResumeOnBoot(
    { get: (name) => (name === 'sessionController' ? controller : undefined) },
    store,
    { bootId: 'new-boot', listed: { items: [] }, pending: { items: [] } },
  );
  assert.equal(boot.resumed, 1);
  const state = JSON.parse(fs.readFileSync(path.join(store.dataDir, 'auto-run.json'), 'utf8'));
  assert.deepEqual(state.restartItems.map((entry) => entry.sessionId), ['bad'], '失败项必须保留');
  assert.equal(state.status, 'error');
  assert.equal(state.failed, 1);
});

test('boot auto-resume records failures and the ack route clears them', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [{ id: 'scan:bad', source: 'scan', sessionId: 'bad', updatedAt: 2 }];
  await autoResumeOnBoot({}, store, {
    bootId: 'boot-fail',
    listed: { items: [] },
    pending: { items },
    resumable: items,
    resume: async () => ({
      resumed: 0,
      failed: 1,
      results: [{ id: 'scan:bad', source: 'scan', ok: false, error: '投递失败' }],
    }),
  });
  const state = JSON.parse(fs.readFileSync(path.join(store.dataDir, 'auto-run.json'), 'utf8'));
  assert.equal(state.attempts, 1);
  assert.equal(state.lastFailure.items[0].id, 'scan:bad');

  const routes = new Map();
  registerRoutes({}, store, {
    fetch: {
      register(spec) {
        routes.set(spec.path, spec);
        return () => {};
      },
    },
  });
  const ack = routes.get('/api/planbox/auto-ack');
  const response = await ack.fetch(
    new Request('http://localhost/api/planbox/auto-ack', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ids: ['scan:bad'] }),
    }),
  );
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.deepEqual(data.autoFailures, []);
  const cleared = JSON.parse(fs.readFileSync(path.join(store.dataDir, 'auto-run.json'), 'utf8'));
  assert.equal(cleared.lastFailure, null);
});

test('pending exposes the last auto restart result with a timestamp', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [{ id: 'scan:ok', source: 'scan', sessionId: 'ok', updatedAt: 5 }];
  await autoResumeOnBoot({}, store, {
    bootId: 'boot-last',
    listed: { items: [] },
    pending: { items },
    resumable: items,
    resume: async () => ({ resumed: 1, failed: 0, results: [{ id: 'scan:ok', ok: true }] }),
  });

  const { ctx } = fakeHost();
  const routes = new Map();
  registerRoutes(ctx, store, {
    fetch: {
      register(spec) {
        routes.set(spec.path, spec);
        return () => {};
      },
    },
  });
  const handler = routes.get('/api/planbox/pending');
  const response = await handler.fetch(new Request('http://localhost/api/planbox/pending'));
  const data = await response.json();
  assert.ok(data.lastAuto);
  assert.equal(data.lastAuto.resumed, 1);
  assert.ok(Number(data.lastAuto.at) > 0);
  assert.equal(typeof data.lastAuto.status, 'string');

  const ack = routes.get('/api/planbox/auto-ack');
  const ackResponse = await ack.fetch(
    new Request('http://localhost/api/planbox/auto-ack', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ auto: true }),
    }),
  );
  assert.equal((await ackResponse.json()).ok, true);
  const after = await handler.fetch(new Request('http://localhost/api/planbox/pending'));
  const afterData = await after.json();
  assert.equal(afterData.lastAuto, null, '确认后横幅应消失');
});

test('boot auto-resume retries when sessions are not ready yet', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const first = await autoResumeOnBoot({}, store, { bootId: 'boot-slow', listed: null });
  assert.equal(first.skipped, 'no-sessions');
  const state = JSON.parse(fs.readFileSync(path.join(store.dataDir, 'auto-run.json'), 'utf8'));
  assert.equal(state.status, 'no-sessions');
  assert.equal(state.bootId, '', 'no-sessions 不能记 bootId，否则再也没机会重试');

  const items = [{ id: 'scan:x', source: 'scan', sessionId: 'x', updatedAt: 1 }];
  const result = await autoRestartTick({}, store, {
    now: 10_000_000,
    bootId: 'boot-slow',
    listed: { items: [{ running: false, updatedAt: 1 }] },
    pending: { items },
    resumable: items,
    resume: async () => ({ resumed: 1, failed: 0, results: [{ id: 'scan:x', ok: true }] }),
  });
  assert.equal(result.action, 'boot-retry');
  const retried = JSON.parse(fs.readFileSync(path.join(store.dataDir, 'auto-run.json'), 'utf8'));
  assert.equal(retried.bootId, 'boot-slow');
  assert.equal(retried.status, 'done');
  assert.equal(retried.resumed, 1);
});

test('failed boot resume still allows one restart attempt before the cap', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [{ id: 'scan:r', source: 'scan', sessionId: 'r', updatedAt: 1 }];
  const fail = async () => ({
    resumed: 0,
    failed: 1,
    results: [{ id: 'scan:r', ok: false, error: 'boom' }],
  });
  await autoResumeOnBoot({}, store, {
    bootId: 'b-fail-1',
    listed: { items: [] },
    pending: { items },
    resumable: items,
    resume: fail,
  });
  const afterBoot = JSON.parse(fs.readFileSync(path.join(store.dataDir, 'auto-run.json'), 'utf8'));
  assert.equal(afterBoot.attempts, 1);
  assert.equal(afterBoot.fingerprint, '', '失败后不能锁死处理指纹');

  const exits = [];
  const first = await autoRestartTick({}, store, {
    now: 10_000_000,
    listed: { items: [{ running: false, updatedAt: 1 }] },
    pending: { items },
    resumable: items,
    noticeMs: 0,
    exit: (code) => exits.push(code),
    spawnRelaunch: () => true,
  });
  assert.equal(first.action, 'restart-builtin', '失败后还应允许再重启一次');
  assert.deepEqual(exits, [0]);

  await autoResumeOnBoot({}, store, {
    bootId: 'b-fail-2',
    listed: { items: [] },
    pending: { items },
    resumable: items,
    resume: fail,
  });
  const capped = await autoRestartTick({}, store, {
    now: 20_000_000,
    listed: { items: [{ running: false, updatedAt: 1 }] },
    pending: { items },
    resumable: items,
    exit: (code) => exits.push(code),
    spawnRelaunch: () => true,
  });
  assert.equal(capped.action, 'failed-limit', '第二次失败后应停止自动重试');
  assert.deepEqual(exits, [0]);
});

test('acknowledging a failed batch suppresses automatic retry', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [{ id: 'scan:q', source: 'scan', sessionId: 'q', updatedAt: 3 }];
  await autoResumeOnBoot({}, store, {
    bootId: 'b-ack',
    listed: { items: [] },
    pending: { items },
    resumable: items,
    resume: async () => ({
      resumed: 0,
      failed: 1,
      results: [{ id: 'scan:q', ok: false, error: 'boom' }],
    }),
  });
  const routes = new Map();
  registerRoutes({}, store, {
    fetch: {
      register(spec) {
        routes.set(spec.path, spec);
        return () => {};
      },
    },
  });
  await routes.get('/api/planbox/auto-ack').fetch(
    new Request('http://localhost/api/planbox/auto-ack', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ auto: true }),
    }),
  );

  const exits = [];
  const result = await autoRestartTick({}, store, {
    now: 10_000_000,
    listed: { items: [{ running: false, updatedAt: 1 }] },
    pending: { items },
    resumable: items,
    exit: (code) => exits.push(code),
    spawnRelaunch: () => true,
  });
  assert.equal(result.action, 'acknowledged', '确认过的批次不应再自动重启');
  assert.deepEqual(exits, []);
});

test('acknowledged batch is skipped on boot without resurfacing the banner', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [{ id: 'scan:z', source: 'scan', sessionId: 'z', updatedAt: 3 }];
  await autoResumeOnBoot({}, store, {
    bootId: 'b-ack-1',
    listed: { items: [] },
    pending: { items },
    resumable: items,
    resume: async () => ({
      resumed: 0,
      failed: 1,
      results: [{ id: 'scan:z', ok: false, error: 'boom' }],
    }),
  });
  const routes = new Map();
  registerRoutes({}, store, {
    fetch: {
      register(spec) {
        routes.set(spec.path, spec);
        return () => {};
      },
    },
  });
  await routes.get('/api/planbox/auto-ack').fetch(
    new Request('http://localhost/api/planbox/auto-ack', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ auto: true }),
    }),
  );
  const before = JSON.parse(fs.readFileSync(path.join(store.dataDir, 'auto-run.json'), 'utf8'));

  const skipped = await autoResumeOnBoot({}, store, {
    bootId: 'b-ack-2',
    listed: { items: [] },
    pending: { items },
    resumable: items,
    resume: async () => {
      throw new Error('must not resume an acknowledged batch');
    },
  });
  assert.equal(skipped.skipped, 'acknowledged');
  const after = JSON.parse(fs.readFileSync(path.join(store.dataDir, 'auto-run.json'), 'utf8'));
  assert.equal(after.ranAt, before.ranAt, '已确认批次不应刷新横幅时间');
  assert.equal(after.bootId, 'b-ack-2');
});

test('auto notice only appears for real resume or failure', () => {
  assert.equal(autoNoticeVisible({ status: 'empty', resumed: 0, failed: 0 }), false);
  assert.equal(autoNoticeVisible({ status: 'no-sessions' }), false);
  assert.equal(autoNoticeVisible({ status: 'skipped-advanced' }), false);
  assert.equal(autoNoticeVisible({ status: 'acknowledged' }), false);
  assert.equal(autoNoticeVisible({ status: 'done', resumed: 0, failed: 0 }), false);
  assert.equal(autoNoticeVisible({ status: 'done', resumed: 2, failed: 0 }), true);
  assert.equal(autoNoticeVisible({ status: 'done', resumed: 0, failed: 1 }), true);
  assert.equal(autoNoticeVisible({ status: 'error', message: 'boom' }), true);
  assert.equal(autoNoticeVisible(null), false);
});

test('pending hides a fake last-Auto banner for non-restart boots', async () => {
  const store = tempStore();
  const { ctx } = fakeHost();
  const routes = new Map();
  registerRoutes(ctx, store, {
    fetch: {
      register(spec) {
        routes.set(spec.path, spec);
        return () => {};
      },
    },
  });
  const handler = routes.get('/api/planbox/pending');
  const write = (value) => fs.writeFileSync(path.join(store.dataDir, 'auto-run.json'), JSON.stringify(value));

  write({ ranAt: 1000, status: 'empty', resumed: 0, failed: 0 });
  let data = await (await handler.fetch(new Request('http://localhost/api/planbox/pending'))).json();
  assert.equal(data.lastAuto, null);

  write({ ranAt: 1000, status: 'done', resumed: 2, failed: 0 });
  data = await (await handler.fetch(new Request('http://localhost/api/planbox/pending'))).json();
  assert.ok(data.lastAuto);
  assert.equal(data.lastAuto.resumed, 2);
});

test('rewind-injected or hidden user messages do not count as advanced', async () => {
  const items = [{ id: 'scan:r', sessionId: 'r', anchor: { seq: 5 }, updatedAt: 1 }];
  const hidden = await filterUnchangedAnchors({}, items, {
    events: async () => ({
      records: [
        { event: { seq: 5, type: 'user/message' } },
        // rewind 注入的假用户消息
        { event: { seq: 9, type: 'user/message', data: { source: { kind: 'dsh-rewind' } } } },
      ],
    }),
  });
  assert.equal(hidden.length, 1, 'rewind 注入不应删除任务');

  const hiddenSeq = await filterUnchangedAnchors({}, items, {
    events: async () => ({
      records: [
        { event: { seq: 5, type: 'user/message' } },
        { event: { seq: 9, type: 'user/message' } },
        {
          event: {
            type: 'surface/op',
            surfaceOp: { op: 'replace', startSeq: 8, endSeq: 10 },
          },
        },
      ],
    }),
  });
  assert.equal(hiddenSeq.length, 1, '被 rewind 隐藏的 seq 不应算推进');

  const real = await filterUnchangedAnchors({}, items, {
    events: async () => ({
      records: [
        { event: { seq: 5, type: 'user/message' } },
        { event: { seq: 9, type: 'user/message' } },
      ],
    }),
  });
  assert.equal(real.length, 0, '真实的新用户消息仍应判定为已推进');
});

test('relaunch log redaction hides URL tokens and key shapes', () => {
  const text = [
    'dsh web: http://127.0.0.1:3080/?token=SECRET123&x=1',
    'Authorization: Bearer abcdefgh123456',
    'keys: sk-abcdefgh123456 gh*_unused npm_abcdefgh123456',
  ].join('\n');
  const out = scrubSecrets(text);
  assert.equal(out.includes('SECRET123'), false);
  assert.equal(out.includes('abcdefgh123456'), false);
  assert.ok(out.includes('token=***'));
  assert.ok(out.includes('Bearer ***'));
  assert.ok(out.includes('sk-***'));
  assert.ok(out.includes('npm_***'));
  assert.equal(scrubSecrets(null), '');
});

test('relauncher writes a redacted log under the configured data dir', () => {
  const home = makeTempDir('planbox-relaunch-');
  const dir = path.join(home, 'custom-data');
  fs.mkdirSync(dir, { recursive: true });
  const script = path.resolve(TEST_DIR, '..', 'scripts', 'planbox-relaunch.mjs');
  const childScript = 'console.log("dsh web: http://127.0.0.1:3080/?token=SECRET123")';
  execFileSync(
    process.execPath,
    [script],
    {
      env: {
        ...process.env,
        HOME: home,
        DSH_PLANBOX_DIR: dir,
        PLANBOX_RELAUNCH_PID: '999999',
        PLANBOX_RELAUNCH_ARGV: JSON.stringify([process.execPath, '-e', childScript]),
        PLANBOX_RELAUNCH_CWD: home,
      },
      stdio: 'pipe',
    },
  );
  const log = fs.readFileSync(path.join(dir, 'relaunch.log'), 'utf8');
  assert.equal(log.includes('SECRET123'), false);
  assert.ok(log.includes('token=***'));
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(path.join(dir, 'relaunch.log')).mode & 0o777, 0o600);
  }
  fs.rmSync(home, { recursive: true, force: true });
});

test('scan cache prunes sessions that no longer exist', async () => {
  const store = tempStore();
  fs.writeFileSync(
    store.scanFile,
    JSON.stringify({
      version: 1,
      sessions: {
        a: { updatedAt: 1, at: 1, item: null },
        ghost: { updatedAt: 1, at: 1, item: { id: 'scan:ghost' } },
      },
    }),
  );
  const { ctx } = fakeHost({
    sessions: [{ sessionId: 'a', updatedAt: 5_000, running: false, projections: { values: { title: 'A' } } }],
    events: { a: [userEvent('干活', { kind: 'user' }, 1_000)] },
  });
  const scanned = await scanCandidates(ctx, store, { refresh: true, now: 10_000 });
  assert.ok(scanned);
  const sessions = store.scanSessions();
  assert.ok(sessions.a, '仍存在的会话应保留');
  assert.equal(sessions.ghost, undefined, '已删除会话应从缓存剪掉');
});

test('injectPolicy defaults on and can be turned off', () => {
  assert.equal(normalizeConfig({}).injectPolicy, true);
  assert.equal(normalizeConfig({ injectPolicy: true }).injectPolicy, true);
  assert.equal(normalizeConfig({ injectPolicy: false }).injectPolicy, false);
  const store = tempStore();
  store.saveConfig({ injectPolicy: false });
  assert.equal(store.config().injectPolicy, false);
});

test('idle restart waits the notice window before acting', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [{ id: 'scan:w', source: 'scan', sessionId: 'w', updatedAt: 5 }];
  const exits = [];
  const base = {
    listed: { items: [{ running: false, updatedAt: 1 }] },
    pending: { items },
    resumable: items,
    exit: (code) => exits.push(code),
    spawnRelaunch: () => true,
  };

  const first = await autoRestartTick({}, store, { ...base, now: 10_000_000 });
  assert.equal(first.action, 'countdown');
  assert.deepEqual(exits, [], '倒计时期间不能退出');
  const saved = JSON.parse(fs.readFileSync(path.join(store.dataDir, 'auto-run.json'), 'utf8'));
  assert.ok(saved.restartAt > 10_000_000);

  const second = await autoRestartTick({}, store, { ...base, now: 10_000_000 + 179_000 });
  assert.equal(second.action, 'countdown');

  const third = await autoRestartTick({}, store, { ...base, now: 10_000_000 + 181_000 });
  assert.equal(third.action, 'restart-builtin');
  assert.deepEqual(exits, [0]);
});

test('restart route can fire now or postpone the batch without switching off', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const exits = [];
  const ctx = {
    get(name) {
      return name === 'appExit' ? (code) => exits.push(code) : undefined;
    },
  };
  const routes = new Map();
  registerRoutes(ctx, store, {
    fetch: {
      register(spec) {
        routes.set(spec.path, spec);
        return () => {};
      },
    },
  });
  const handler = routes.get('/api/planbox/restart');
  const post = (body) =>
    handler.fetch(
      new Request('http://localhost/api/planbox/restart', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    );

  const previous = process.env.DSH_PLANBOX_SUPERVISOR;
  process.env.DSH_PLANBOX_SUPERVISOR = '1';
  try {
    fs.writeFileSync(
      path.join(store.dataDir, 'auto-run.json'),
      JSON.stringify({ restartAt: Date.now() + 30_000, requestedFingerprint: 'f-1' }),
    );
    const nowResponse = await post({ action: 'now' });
    assert.equal((await nowResponse.json()).ok, true);
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.deepEqual(exits, [75], '立即重启应调用 appExit(75)');
  } finally {
    if (previous === undefined) delete process.env.DSH_PLANBOX_SUPERVISOR;
    else process.env.DSH_PLANBOX_SUPERVISOR = previous;
  }

  fs.writeFileSync(
    path.join(store.dataDir, 'auto-run.json'),
    JSON.stringify({ restartAt: Date.now() + 30_000, requestedFingerprint: 'f-2' }),
  );
  const cancelResponse = await post({ action: 'cancel' });
  const cancelData = await cancelResponse.json();
  assert.equal(cancelData.ok, true);
  assert.equal(store.config().autoResume, true, '取消不应关闭总开关');
  const state = JSON.parse(fs.readFileSync(path.join(store.dataDir, 'auto-run.json'), 'utf8'));
  assert.equal(Number(state.restartAt), 0);
  assert.notEqual(state.ackFingerprint, 'f-2', '取消不再用 ack 长期压住同一批指纹');
  assert.equal(state.restartBudgetUsed, true, '取消后本轮预算继续挡住立刻重弹');
  assert.equal(state.suppressedFingerprint, 'f-2', '记录本轮取消的内部标记');
  assert.ok(Number(state.suppressedAt ?? 0) > 0);
});

test('desktopHostDetected follows the Desktop marker', () => {
  const before = process.env.DSH_DESKTOP_PROFILE;
  try {
    delete process.env.DSH_DESKTOP_PROFILE;
    assert.equal(desktopHostDetected(), process.connected === true);
    process.env.DSH_DESKTOP_PROFILE = 'desktop';
    assert.equal(desktopHostDetected(), true);
  } finally {
    if (before === undefined) delete process.env.DSH_DESKTOP_PROFILE;
    else process.env.DSH_DESKTOP_PROFILE = before;
  }
});

test('desktopHostDetected recognizes dsh-desktop-host argv', () => {
  const before = process.argv;
  try {
    process.argv = [
      'F:\\Program Files\\DSH Desktop\\DeepSeek Harness.exe',
      '--expose-internals',
      'F:\\Program Files\\DSH Desktop\\resources\\app.asar\\dsh\\node_modules\\@deepseek-ai\\dsh-desktop-host\\lib\\index.js',
    ];
    assert.equal(desktopHostDetected(), true, 'argv 带 dsh-desktop-host = Desktop');
  } finally {
    process.argv = before;
  }
});

test('desktopHostDetected recognizes Desktop install signals', () => {
  const before = {
    install: process.env.DSH_INSTALL_DIR,
    node: process.env.DSH_NODE_EXECUTABLE,
    profile: process.env.DSH_DESKTOP_PROFILE,
  };
  try {
    delete process.env.DSH_DESKTOP_PROFILE;
    delete process.env.DSH_INSTALL_DIR;
    delete process.env.DSH_NODE_EXECUTABLE;
    assert.equal(desktopHostDetected(), process.connected === true);

    process.env.DSH_INSTALL_DIR =
      'F:\\Program Files\\DSH Desktop\\resources\\app.asar\\node_modules\\@deepseek-ai\\dsh';
    assert.equal(desktopHostDetected(), true, 'app.asar 安装目录 = Desktop');

    delete process.env.DSH_INSTALL_DIR;
    process.env.DSH_NODE_EXECUTABLE = 'F:\\Program Files\\DSH Desktop\\DSH Desktop.exe';
    assert.equal(desktopHostDetected(), true, 'Desktop 可执行文件当 node = Desktop');
  } finally {
    for (const [key, value] of [
      ['DSH_INSTALL_DIR', before.install],
      ['DSH_NODE_EXECUTABLE', before.node],
      ['DSH_DESKTOP_PROFILE', before.profile],
    ]) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('desktop host hands the restart to the client bridge instead of exiting', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [{ id: 'scan:d', source: 'scan', sessionId: 'd', updatedAt: 1 }];
  const exits = [];
  const spawned = [];
  const before = process.env.DSH_DESKTOP_PROFILE;
  process.env.DSH_DESKTOP_PROFILE = 'desktop';
  try {
    const countdown = await autoRestartTick({}, store, {
      now: 10_000_000,
      listed: { items: [{ running: false, updatedAt: 1 }] },
      pending: { items },
      resumable: items,
      exit: (code) => exits.push(code),
      spawnRelaunch: () => {
        spawned.push(1);
        return true;
      },
    });
    assert.equal(countdown.action, 'countdown');
    assert.deepEqual(exits, [], '桌面版不能直接退出');

    const fired = await autoRestartTick({}, store, {
      now: Number(countdown.restartAt) + 1,
      listed: { items: [{ running: false, updatedAt: 1 }] },
      pending: { items },
      resumable: items,
      exit: (code) => exits.push(code),
      spawnRelaunch: () => {
        spawned.push(1);
        return true;
      },
    });
    assert.equal(fired.action, 'desktop-bridge');
    assert.deepEqual(exits, [], '桌面版不能直接退出');
    assert.deepEqual(spawned, [], '桌面版不能裸 spawn 重启器');
    const state = JSON.parse(fs.readFileSync(path.join(store.dataDir, 'auto-run.json'), 'utf8'));
    assert.ok(Number(state.desktopBridge) > 0, '要给客户端留下重启标记');
    assert.equal(Number(state.restartAt), 0);
  } finally {
    if (before === undefined) delete process.env.DSH_DESKTOP_PROFILE;
    else process.env.DSH_DESKTOP_PROFILE = before;
  }
});

test('clearStaleBridge drops the bridge flag left by the previous process', () => {
  const store = tempStore();
  const file = path.join(store.dataDir, 'auto-run.json');
  fs.writeFileSync(
    file,
    JSON.stringify({ restartAt: 10_000_123, requestedFingerprint: 'fp-old', desktopBridge: 1796488049586 }),
    'utf8',
  );
  assert.equal(clearStaleBridge(store), true);
  const after = JSON.parse(fs.readFileSync(path.join(store.dataDir, 'auto-run.json'), 'utf8'));
  assert.equal(after.pendingFingerprint ?? '', '', '桥陈旧时必须清掉 pendingFingerprint');
  const state = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(state.desktopBridge, 0);
  assert.equal(state.restartAt, 0, '跨进程的旧 deadline 也要清掉');
  assert.equal(state.requestedFingerprint, '');
  assert.equal(clearStaleBridge(store), false, '没有标记时不做写盘');
});

test('a stale desktopBridge is cleared so the countdown can restart', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [{ id: 'queue:s1', source: 'scan', origin: 'scan', sessionId: 's1', updatedAt: 1, anchor: { seq: 1 } }];
  const autoRun = path.join(store.dataDir, 'auto-run.json');
  fs.writeFileSync(autoRun, JSON.stringify({ desktopBridge: 10_000_000 - 6 * 60 * 1000 }), 'utf8');

  const result = await autoRestartTick({}, store, {
    now: 10_000_000,
    listed: { items: [{ running: false, updatedAt: 1 }] },
    pending: { items },
    resumable: items,
    exit: () => {},
  });

  assert.equal(result.action, 'countdown', '陈旧桥标记不能把巡检永久卡住');
  const state = JSON.parse(fs.readFileSync(autoRun, 'utf8'));
  assert.ok(Number(state.restartAt) > 10_000_000);
});

test('acknowledging the banner clears stale messages and failures', async () => {
  const store = tempStore();
  const autoRun = path.join(store.dataDir, 'auto-run.json');
  fs.writeFileSync(
    autoRun,
    JSON.stringify({
      status: 'error',
      message: '旧的限次提示',
      ranAt: 10,
      lastAutoAckAt: 0,
      restartBlocked: true,
      lastFailure: { fingerprint: 'fp', items: [] },
    }),
    'utf8',
  );
  const routes = new Map();
  registerRoutes({}, store, {
    fetch: {
      register(spec) {
        routes.set(spec.path, spec);
        return () => {};
      },
    },
  });
  const handler = routes.get('/api/planbox/auto-ack');
  const response = await handler.fetch(
    new Request('http://localhost/api/planbox/auto-ack', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ auto: true }),
    }),
  );
  assert.equal(response.status, 200);
  const state = JSON.parse(fs.readFileSync(autoRun, 'utf8'));
  assert.equal(state.message, '', '确认后旧提示不能留到下一次');
  assert.equal(state.restartBlocked, false);
  assert.equal(state.lastFailure, null);
  assert.ok(Number(state.lastAutoAckAt) > 10);
});

test('re-enabling auto-resume releases the suppressed batch', () => {
  const store = tempStore();
  const autoRun = path.join(store.dataDir, 'auto-run.json');
  fs.writeFileSync(
    autoRun,
    JSON.stringify({ ackFingerprint: 'fp-acked', restartBlocked: true, message: '旧的限次提示' }),
    'utf8',
  );

  assert.equal(releaseAckOnEnable(store, { autoResume: false }, { autoResume: true }), true);
  const released = JSON.parse(fs.readFileSync(autoRun, 'utf8'));
  assert.equal(released.ackFingerprint, '');
  assert.equal(released.restartBlocked, false, '重新开启要清掉旧的 blocked 标记');
  assert.equal(released.message, '', '重新开启要清掉旧的提示文案');

  fs.writeFileSync(autoRun, JSON.stringify({ ackFingerprint: 'fp-acked' }), 'utf8');
  assert.equal(releaseAckOnEnable(store, { autoResume: true }, { autoResume: true }), false, '已经是开的就不动');
  assert.equal(JSON.parse(fs.readFileSync(autoRun, 'utf8')).ackFingerprint, 'fp-acked');
});

test('enabling auto-resume requires explicit cost acknowledgement', async () => {
  const store = tempStore();
  const routes = new Map();
  registerRoutes({}, store, {
    fetch: {
      register(spec) {
        routes.set(spec.path, spec);
        return () => {};
      },
    },
  });
  const handler = routes.get('/api/planbox/config');
  const post = (body) =>
    handler.fetch(
      new Request('http://localhost/api/planbox/config', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    );

  const denied = await post({ autoResume: true });
  assert.equal(denied.status, 428);
  assert.equal((await denied.json()).code, 'cost-ack-required');
  assert.equal(store.config().autoResume, false, '未确认费用时不能打开');

  const accepted = await post({ autoResume: true, costAck: true });
  assert.equal(accepted.status, 200);
  assert.equal((await accepted.json()).config.autoResume, true);

  const off = await post({ autoResume: false });
  assert.equal(off.status, 200);
  const onAgain = await post({ autoResume: true });
  assert.equal(onAgain.status, 428, '重新打开仍需确认');
});

test('an empty DSH_PLANBOX_DIR falls back to the default data dir', () => {
  const previous = process.env.DSH_PLANBOX_DIR;
  process.env.DSH_PLANBOX_DIR = '';
  try {
    const store = createStore({});
    assert.equal(store.dataDir, path.join(os.homedir(), '.dsh', 'planbox'), '空环境变量不能把数据目录变成 CWD');
  } finally {
    if (previous === undefined) delete process.env.DSH_PLANBOX_DIR;
    else process.env.DSH_PLANBOX_DIR = previous;
  }
});

test('legacy migration keeps a backup instead of silently deleting old data', () => {
  const home = makeTempDir('planbox-migrate-');
  const legacy = path.join(home, '.dsh', 'auto-resume');
  const target = path.join(home, '.dsh', 'planbox');
  fs.mkdirSync(legacy, { recursive: true });
  fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(path.join(legacy, 'pending.json'), JSON.stringify({ version: 1, items: [{ title: 'old' }] }));
  fs.writeFileSync(path.join(target, 'pending.json'), JSON.stringify({ version: 1, items: [{ title: 'new' }] }));

  const plugin = path.resolve(TEST_DIR, '..', 'index.js');
  const pluginUrl = pathToFileURL(plugin).href;
  execFileSync(
    process.execPath,
    ['--input-type=module', '-e', `const m = await import(${JSON.stringify(pluginUrl)}); m.createStore();`],
    // Windows 的 os.homedir() 读 USERPROFILE，不读 HOME，两个都要指到临时目录。
    { env: { ...process.env, HOME: home, USERPROFILE: home }, stdio: 'pipe' },
  );

  const current = JSON.parse(fs.readFileSync(path.join(target, 'pending.json'), 'utf8'));
  assert.equal(current.items[0].title, 'new', '当前数据不能被覆盖');
  assert.equal(fs.existsSync(path.join(legacy, 'pending.json')), false, '旧文件应移走');
  const backups = fs.readdirSync(target).filter((name) => name.startsWith('pending.json.legacy-'));
  assert.equal(backups.length, 1, '应留下旧数据备份');
  const backup = JSON.parse(fs.readFileSync(path.join(target, backups[0]), 'utf8'));
  assert.equal(backup.items[0].title, 'old', '旧数据不能丢');
  fs.rmSync(home, { recursive: true, force: true });
});

test('scrubSecrets covers PAT, AWS, Basic, env-var and Chinese credential shapes', () => {
  const cases = [
    ['github_pat_11ABCDEFG0123456789_abcdefghijklmnop', 'github_pat_***'],
    ['AKIAIOSFODNN7EXAMPLE', 'AKIA***'],
    ['Authorization: Basic dXNlcjpwYXNz', 'Authorization: Basic ***'],
    ['GITHUB_TOKEN=ghp_abcdefgh', 'GITHUB_TOKEN=***'],
    ['访问码：ABC123', '访问码：***'],
  ];
  for (const [input, expected] of cases) {
    assert.equal(scrubSecrets(input), expected, input);
  }
});

test('line scrubber catches tokens split across stream chunks', () => {
  let output = '';
  const scrubber = createLineScrubber((text) => {
    output += text;
  });
  scrubber.push('dsh web: http://127.0.0.1:3080/?tok');
  scrubber.push('en=SECRET123456\n');
  scrubber.push('tail: ?token=SECRET123456');
  scrubber.flush();
  assert.equal(output.includes('SECRET123456'), false);
  assert.ok(output.includes('token=***'));
});

test('redaction covers command-line, header, colon and JWT shapes', () => {
  const text = [
    'run --token abcdef123456',
    'token: zzzz11112222',
    'Cookie: dsh_token=cookieSECRET; path=/',
    'jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature123',
  ].join('\n');
  const out = scrubSecrets(text);
  assert.equal(out.includes('abcdef123456'), false);
  assert.equal(out.includes('zzzz11112222'), false);
  assert.equal(out.includes('cookieSECRET'), false);
  assert.equal(out.includes('eyJhbGciOiJIUzI1NiJ9'), false);
});


test('package version matches CLIENT_VERSION', () => {
  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const src = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8');
  const match = src.match(/CLIENT_VERSION\s*=\s*"([^"]+)"/);
  assert.ok(match, 'client.js 必须声明 CLIENT_VERSION');
  assert.equal(match[1], pkg.version, 'package.json 与 CLIENT_VERSION 必须一致');
});

test('boot early returns keep the 30-minute restart budget', async () => {
  for (const scenario of ['no-sessions', 'skipped-advanced']) {
    const store = tempStore();
    store.saveConfig({ autoResume: true });
    fs.writeFileSync(
      path.join(store.dataDir, 'auto-run.json'),
      JSON.stringify({ autoRestarts: [{ at: 1, fingerprint: 'a' }, { at: 2, fingerprint: 'b' }] }),
      'utf8',
    );
    const items = [{ id: 'scan:x', source: 'scan', sessionId: 'x', updatedAt: 1, anchor: { seq: 1 } }];
    const options =
      scenario === 'no-sessions'
        ? { bootId: `boot-${scenario}`, listed: null }
        : { bootId: `boot-${scenario}`, listed: { items: [] }, pending: { items }, resumable: [] };
    await autoResumeOnBoot({}, store, options);
    const state = JSON.parse(fs.readFileSync(path.join(store.dataDir, 'auto-run.json'), 'utf8'));
    assert.equal(state.autoRestarts.length, 2, `${scenario} 分支不能清空重启预算`);
  }
});

test('desktop bridge records how the restart was requested', async () => {
  if (process.env.DSH_PLANBOX_SUPERVISOR === '1') return;
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [{ id: 'scan:d', source: 'scan', sessionId: 'd', updatedAt: 1, anchor: { seq: 1 } }];
  const previous = process.env.DSH_INSTALL_DIR;
  process.env.DSH_INSTALL_DIR = '/Applications/DSH.app/Contents/Resources/app.asar';
  try {
    const result = await autoRestartTick({}, store, {
      now: 10_000_000,
      listed: { items: [{ running: false, updatedAt: 1 }] },
      pending: { items },
      resumable: items,
      noticeMs: 0,
    });
    assert.equal(result.action, 'desktop-bridge');
    const state = JSON.parse(fs.readFileSync(path.join(store.dataDir, 'auto-run.json'), 'utf8'));
    assert.equal(state.autoRestarts.at(-1).via, 'desktop');
  } finally {
    if (previous === undefined) delete process.env.DSH_INSTALL_DIR;
    else process.env.DSH_INSTALL_DIR = previous;
  }
});

test('automatic restart happens at most once per process', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [{ id: 'scan:once', source: 'scan', sessionId: 'once', updatedAt: 1, anchor: { seq: 1 } }];
  const exits = [];
  const base = {
    now: 10_000_000,
    bootId: 'boot-once',
    listed: { items: [{ running: false, updatedAt: 1 }] },
    pending: { items },
    resumable: items,
    noticeMs: 0,
    exit: (code) => exits.push(code),
    spawnRelaunch: () => true,
  };
  const first = await autoRestartTick({}, store, base);
  assert.equal(first.action, 'restart-builtin');
  const second = await autoRestartTick({}, store, base);
  assert.ok(!String(second.action).startsWith('restart'), '同一进程第二次不能再重启');
  assert.deepEqual(exits, [0], '只能真正退出一次');
});

test('test processes never spawn the real relauncher', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [{ id: 'scan:nospawn', source: 'scan', sessionId: 'nospawn', updatedAt: 1, anchor: { seq: 1 } }];
  const exits = [];
  const result = await autoRestartTick({}, store, {
    now: 10_000_000,
    bootId: 'boot-nospawn',
    listed: { items: [{ running: false, updatedAt: 1 }] },
    pending: { items },
    resumable: items,
    noticeMs: 0,
    exit: (code) => exits.push(code),
  });
  assert.equal(process.env.DSH_PLANBOX_DISABLE_RELAUNCH, '1');
  assert.notEqual(result.action, 'restart-builtin');
  assert.deepEqual(exits, [], '测试进程不能真的退出并拉起测试运行器');
});

test('historical assistant messages older than the process start are ignored', async () => {
  const { ctx } = fakeHost({
    sessions: [{ sessionId: 'old', updatedAt: 5_000, running: false, projections: { values: { title: '旧会话' } } }],
    events: {
      old: [
        userEvent('改完给我结论', { kind: 'user' }, 1_000),
        assistantEvent('**DSH 重启：需要验证**', 4_000),
        turnEndEvent('completed', {}, 4_500),
      ],
    },
  });
  const scanned = await scanCandidates(ctx, tempStore(), {
    refresh: true,
    now: 6_000,
    assistantSince: 5_000,
  });
  assert.equal(scanned.items.length, 0, '进程启动前的助手消息不应触发扫描');
});



test('pending and state expose autoResume without the removed limit', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const routes = new Map();
  registerRoutes({}, store, {
    fetch: {
      register(spec) {
        routes.set(spec.path, spec);
        return () => {};
      },
    },
  });
  for (const path of ['/api/planbox/pending', '/api/planbox/state']) {
    const handler = routes.get(path);
    assert.ok(handler, `${path} 应存在`);
    const response = await handler.fetch(new Request(`http://localhost${path}`));
    const data = await response.json();
    assert.equal('autoRestartLimit' in data, false, `${path} 不应再返回已移除的 autoRestartLimit`);
    assert.equal(data.autoResume, true);
  }
});

test('deferTask caps prompt, note and queue size', () => {
  const store = tempStore();
  const big = 'x'.repeat(1_000_000);
  const entry = deferTask(store, { sessionId: 'cap', title: '上限', prompt: big, note: big });
  assert.equal(entry.prompt.length, 4000);
  assert.equal(entry.note.length, 2000);
  for (let index = 0; index < 205; index += 1) {
    deferTask(store, { sessionId: `cap-${index}`, title: `任务 ${index}`, prompt: '继续' });
  }
  assert.equal(store.queue().length, 200, '队列最多 200 条');
});

test('redaction covers DSH cookies and URL credentials', () => {
  assert.equal(scrubSecrets('Cookie: dsh-auth-abc123=SECRETCOOKIE; path=/').includes('SECRETCOOKIE'), false);
  assert.equal(scrubSecrets('https://user:pass@example.com/x').includes('user:pass'), false);
  assert.equal(scrubSecrets('https://user:pass@example.com/x').includes('example.com'), true);
});

test('keyword scan applies include regexes then exclude regexes', async () => {
  const make = (text) =>
    fakeHost({
      sessions: [{ sessionId: 'kw', updatedAt: 10_000_000, running: false, projections: { values: { title: '关键词' } } }],
      events: { kw: [turnStartEvent(), userEvent(text, { kind: 'user' }, 9_999_000), turnEndEvent('completed', {}, 9_999_500)] },
    }).ctx;

  const hit = await scanCandidates(make('必须改完后重启'), tempStore(), { refresh: true, now: 10_000_000 });
  assert.equal(hit.items.length, 1);
  assert.equal(hit.items[0].source, 'scan', '命中的应是「发现」任务');

  const excludedStore = tempStore();
  excludedStore.saveConfig({ excludeKeywords: '必须' });
  const excluded = await scanCandidates(make('必须改完后重启'), excludedStore, { refresh: true, now: 10_000_000 });
  assert.equal(excluded.items.length, 0, '命中排除正则不应登记');
});

test('keyword config accepts one regex per line and defaults', () => {
  const parsed = normalizeConfig({ keywords: '甲.*乙\n丙', excludeKeywords: '不用重启\n别继续' });
  assert.deepEqual(parsed.keywords, ['甲.*乙', '丙']);
  assert.deepEqual(parsed.excludeKeywords, ['不用重启', '别继续']);
  assert.deepEqual(normalizeConfig({}).keywords, [...DEFAULT_CONFIG.keywords]);
  assert.deepEqual(normalizeConfig({}).excludeKeywords, [...DEFAULT_CONFIG.excludeKeywords]);
});

test('countdown wakes itself at the deadline without a periodic tick', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [{ id: 'scan:timer', source: 'scan', sessionId: 'timer', updatedAt: 1, anchor: { seq: 1 } }];
  const exits = [];
  const options = {
    now: Date.now(),
    bootId: 'boot-timer',
    listed: { items: [{ running: false, updatedAt: 1 }] },
    pending: { items },
    resumable: items,
    noticeMs: 40,
    exit: (code) => exits.push(code),
    spawnRelaunch: () => true,
  };
  const first = await autoRestartTick({}, store, options);
  assert.equal(first.action, 'countdown');
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.deepEqual(exits, [0], '到点应自动执行重启');
});

test('legacy default keyword list migrates to condensed regexes', () => {
  const migrated = normalizeConfig({
    keywords: ['重启后继续', '重启后验证', 'resume after restart'],
  });
  assert.deepEqual(migrated.keywords, [...DEFAULT_CONFIG.keywords]);
  const custom = normalizeConfig({ keywords: ['自定义词'] });
  assert.deepEqual(custom.keywords, ['自定义词'], '自定义词不能被迁移覆盖');
});



test('auto restart leaves a restarting notice in the session', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [{ id: 'scan:note', source: 'scan', sessionId: 'note', updatedAt: 1, anchor: { seq: 1 } }];
  const prompts = [];
  const records = [
    { type: 'event', seq: 1, event: { type: 'turn/start', seq: 1, time: 1_000, data: { turn: 1 } } },
    { type: 'event', seq: 2, event: { type: 'user/message', seq: 2, time: 1_000, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '允许重启' }] } } },
    { type: 'event', seq: 3, event: { type: 'turn/end', seq: 3, time: 1_500, data: { turn: 1, reason: { kind: 'completed' } } } },
  ];
  const ctx = {
    sessionController: {
      async list() {
        return { items: [] };
      },
      async events() {
        return { records };
      },
      async prompt(request) {
        prompts.push(request);
        return { accepted: true };
      },
    },
    get() {
      return undefined;
    },
  };
  const exits = [];
  const result = await autoRestartTick(ctx, store, {
    now: 10_000_000,
    bootId: 'boot-note',
    listed: { items: [{ running: false, updatedAt: 1 }] },
    pending: { items },
    resumable: items,
    noticeMs: 0,
    exit: (code) => exits.push(code),
    spawnRelaunch: () => true,
  });
  assert.equal(result.action, 'restart-builtin');
  assert.equal(exits.length, 1);
  const notice = prompts.find((request) => String(request?.content?.[0]?.text ?? '').includes('重启中'));
  assert.ok(notice, '重启前应在会话里发「重启中」');
  assert.equal(notice.sessionId, 'note');
});




test('keyword regexes are capped in length', () => {
  const long = 'a'.repeat(500);
  const config = normalizeConfig({ keywords: [long] });
  assert.equal(config.keywords[0].length, 120);
});

test('unsafe regexes are dropped by normalization and rejected at save', async () => {
  assert.equal(isSafeRegexSource('(?:重启后.{0,5}(?:继续|验证))'), true, '默认规则应通过');
  assert.equal(isSafeRegexSource('(?:不需要|无需)(?:重启|继续)'), true);
  assert.equal(isSafeRegexSource('(?:a|b)c'), true, '分支不量化时允许');
  assert.equal(isSafeRegexSource('(a|b)+'), false, '量化分支会重叠回溯，保守拒绝');
  assert.equal(isSafeRegexSource('(a|a)*b'), false, '重叠分支 + 量化必须拒绝');
  assert.equal(isSafeRegexSource('(?<![区分])别'), true, '默认排除用的后顾允许');
  assert.equal(isSafeRegexSource('(a+)+$'), false, '嵌套量词必须拒绝');
  assert.equal(isSafeRegexSource('(a*)*'), false);
  assert.equal(isSafeRegexSource('(a+){2,}'), false);
  assert.equal(isSafeRegexSource('(x)\\1'), false, '反向引用必须拒绝');

  const config = normalizeConfig({ keywords: ['(a+)+$', '重启后继续'] });
  assert.equal(config.keywords.includes('(a+)+$'), false, '归一化要丢掉危险写法');
  assert.ok(config.keywords.length >= 1);

  const store = tempStore();
  const routes = new Map();
  registerRoutes({}, store, {
    fetch: {
      register(spec) {
        routes.set(spec.path, spec);
        return () => {};
      },
    },
  });
  const handler = routes.get('/api/planbox/config');
  const rejected = await handler.fetch(
    new Request('http://localhost/api/planbox/config', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ keywords: ['(a+)+$'] }),
    }),
  );
  assert.equal(rejected.status, 400);
  assert.match((await rejected.json()).message, /可能导致卡顿/);

  const saved = await handler.fetch(
    new Request('http://localhost/api/planbox/config', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ keywords: ['(?:重启后继续|继续收尾)'] }),
    }),
  );
  assert.equal(saved.status, 200);
});

test('auto marker survives trailing whitespace and JSON round-trips', () => {
  const marked = markAutoMessage('[自动继续] 重启中 / restarting');
  assert.equal(isAutoPrompt(marked), true);
  assert.equal(isAutoPrompt(`${marked}\n`), true, '尾部换行不应破坏标记');
  assert.equal(isAutoPrompt(`${marked}   `), true, '尾部空格不应破坏标记');
  const restored = JSON.parse(JSON.stringify({ text: marked })).text;
  assert.equal(isAutoPrompt(restored), true, 'JSON 往返不应破坏标记');
  assert.equal(isAutoPrompt('[自动继续] 重启中 / restarting'), false, '只有前缀不算插件消息');
});

test('manual restart announces before exiting', async () => {
  const store = tempStore();
  store.add({
    id: 'queue:manual-notice',
    source: 'queue',
    sessionId: 'manual-notice',
    title: '手动重启提示',
    prompt: '继续',
    updatedAt: 1,
  });
  const prompts = [];
  const ctx = {
    sessionController: {
      async prompt(request) {
        prompts.push(request);
      },
    },
  };
  const count = await announceManualRestart(ctx, store);
  assert.equal(count, 1);
  assert.match(prompts[0].content[0].text, /重启中 \/ restarting/);
  assert.equal(prompts[0].sessionId, 'manual-notice');
});

test('assistant tail that says a restart is needed becomes a found task', async () => {
  const now = Date.now();
  const { ctx } = fakeHost({
    sessions: [{ sessionId: 'as1', updatedAt: now, running: false, projections: { values: { title: '助手扫描' } } }],
    events: {
      as1: [
        turnStartEvent(),
        userEvent('改完这个文件', { kind: 'user' }, now - 2_000),
        assistantEvent('改完了，重启：需要验证', now - 1_000),
        turnEndEvent('completed', {}, now - 500),
      ],
    },
  });
  const scanned = await scanCandidates(ctx, tempStore(), { refresh: true, now });
  assert.equal(scanned.items.length, 1);
  assert.equal(scanned.items[0].source, 'scan');
  assert.match(scanned.items[0].snippet, /重启/);
});

test('negated assistant tail does not become a found task', async () => {
  const now = Date.now();
  const { ctx } = fakeHost({
    sessions: [{ sessionId: 'as2', updatedAt: now, running: false, projections: { values: { title: '否定' } } }],
    events: {
      as2: [
        turnStartEvent(),
        userEvent('看看', { kind: 'user' }, now - 2_000),
        assistantEvent('不需要重启，直接看日志即可。', now - 1_000),
        turnEndEvent('completed', {}, now - 500),
      ],
    },
  });
  const scanned = await scanCandidates(ctx, tempStore(), { refresh: true, now });
  assert.equal(scanned.items.length, 0);
});

test('negative phrase earlier in the tail does not cancel a later explicit trigger', async () => {
  const now = Date.now();
  const { ctx } = fakeHost({
    sessions: [
      { sessionId: 'as4', updatedAt: now, running: false, projections: { values: { title: '先否定后触发' } } },
    ],
    events: {
      as4: [
        turnStartEvent(),
        userEvent('测自动重启', { kind: 'user' }, now - 2_000),
        assistantEvent('如果你不想，回一句「先别重启」。\n\n重启：需要验证', now - 1_000),
        turnEndEvent('completed', {}, now - 500),
      ],
    },
  });
  const scanned = await scanCandidates(ctx, tempStore(), { refresh: true, now });
  assert.equal(scanned.items.length, 1, '末尾的显式触发句应被认领');
});

test('a trigger followed by a later negation is not claimed', async () => {
  const now = Date.now();
  const { ctx } = fakeHost({
    sessions: [
      { sessionId: 'as5', updatedAt: now, running: false, projections: { values: { title: '先触发后否定' } } },
    ],
    events: {
      as5: [
        turnStartEvent(),
        userEvent('看看', { kind: 'user' }, now - 2_000),
        assistantEvent('重启：需要验证\n\n算了，不需要重启。', now - 1_000),
        turnEndEvent('completed', {}, now - 500),
      ],
    },
  });
  const scanned = await scanCandidates(ctx, tempStore(), { refresh: true, now });
  assert.equal(scanned.items.length, 0, '末尾否定应压住前面的触发句');
});

test('assistant scan covers every assistant message in the current turn', async () => {
  const now = Date.now();
  const { ctx } = fakeHost({
    sessions: [{ sessionId: 'as3', updatedAt: now, running: false, projections: { values: { title: '整回合' } } }],
    events: {
      as3: [
        turnStartEvent(),
        userEvent('改完它', { kind: 'user' }, now - 3_000),
        assistantEvent('改动已完成，重启：需要验证', now - 2_000),
        assistantEvent('补充：日志已贴出', now - 1_000),
        turnEndEvent('completed', {}, now - 500),
      ],
    },
  });
  const scanned = await scanCandidates(ctx, tempStore(), { refresh: true, now });
  assert.equal(scanned.items.length, 1, '不能只看最后一条助手消息');
  assert.equal(scanned.items[0].source, 'scan');
});

test('assistant scan ignores the previous turn and only reads the last turn', async () => {
  const now = Date.now();
  const { ctx } = fakeHost({
    sessions: [{ sessionId: 'as4', updatedAt: now, running: false, projections: { values: { title: '上一轮' } } }],
    events: {
      as4: [
        turnStartEvent(),
        userEvent('先改配置', { kind: 'user' }, now - 8_000),
        assistantEvent('改好了，重启：需要验证', now - 7_000),
        turnEndEvent('completed', {}, now - 6_000),
        turnStartEvent(),
        userEvent('先看日志', { kind: 'user' }, now - 4_000),
        assistantEvent('日志正常，没有其他问题。', now - 3_000),
        turnEndEvent('completed', {}, now - 2_000),
      ],
    },
  });
  const scanned = await scanCandidates(ctx, tempStore(), { refresh: true, now });
  assert.equal(scanned.items.length, 0, '上一轮助手消息不能触发');
});

test('restart: yes footer is a trigger', () => {
  const keywords = DEFAULT_CONFIG.keywords;
  assert.equal(regexListMatches('**重启**：是（装 643a1ed5e1ff）', keywords), true);
  assert.equal(regexListMatches('重启：是', keywords), true);
  assert.equal(regexListMatches('**重启**：否（未触发）', keywords), false);
  assert.equal(regexListMatches('重启：是否有问题', keywords), false);
});

test('previous default keyword set migrates to include the yes trigger', () => {
  const previous = [
    '重启后?[^。；\n]{0,6}(?:继续|验证|复验|检查|测试|核对)',
    '重启[：:]\\s*需要(?:\\s*(?:验证|继续|复验|检查|测试|核对)|[。.!！?？\\s]|$)',
    '(?:(?:需要|必须|记得|别忘了)[^。；\n]{0,10}后(?:重启|重新启动))',
    '(?:resume|continue) after restart',
    '(?:(?:restart|relaunch)[^\n.]{0,20}(?:needed|required)|needs? (?:a )?restart)',
  ];
  const migrated = normalizeConfig({ keywords: previous }).keywords;
  assert.equal(migrated.length, DEFAULT_CONFIG.keywords.length);
  assert.ok(migrated.some((word) => word.includes('是')));
});

test('clearing keyword lists means none, while missing fields use defaults', () => {
  const cleared = normalizeConfig({ keywords: [], excludeKeywords: '' });
  assert.deepEqual(cleared.keywords, []);
  assert.deepEqual(cleared.excludeKeywords, []);
  assert.deepEqual(normalizeConfig({}).keywords, [...DEFAULT_CONFIG.keywords]);
  assert.deepEqual(normalizeConfig({}).excludeKeywords, [...DEFAULT_CONFIG.excludeKeywords]);
});

test('previous regex defaults migrate to the improved defaults', () => {
  const migrated = normalizeConfig({
    keywords: [...PREVIOUS_DEFAULT_KEYWORDS],
    excludeKeywords: [...PREVIOUS_DEFAULT_EXCLUDES],
  });
  assert.deepEqual(migrated.keywords, [...DEFAULT_CONFIG.keywords]);
  assert.deepEqual(migrated.excludeKeywords, [...DEFAULT_CONFIG.excludeKeywords]);
  const migratedOlder = normalizeConfig({
    keywords: [...PREVIOUS_DEFAULT_KEYWORD_SETS[1]],
    excludeKeywords: [...PREVIOUS_DEFAULT_EXCLUDES],
  });
  assert.deepEqual(migratedOlder.keywords, [...DEFAULT_CONFIG.keywords], '旧压缩版默认也要迁移');
  const custom = normalizeConfig({ keywords: ['自定义正则'], excludeKeywords: ['自定义排除'] });
  assert.deepEqual(custom.keywords, ['自定义正则']);
  assert.deepEqual(custom.excludeKeywords, ['自定义排除']);
});

test('0.9.9 default exclusions migrate, while custom exclusions are preserved', () => {
  const migrated = normalizeConfig({
    excludeKeywords: [...PREVIOUS_DEFAULT_EXCLUDE_SETS[0]],
  });
  assert.deepEqual(migrated.excludeKeywords, [...DEFAULT_CONFIG.excludeKeywords]);
  const custom = normalizeConfig({ excludeKeywords: ['自定义排除'] });
  assert.deepEqual(custom.excludeKeywords, ['自定义排除']);
});

test('config v5 default exclusions migrate and persist with the current config version', () => {
  const store = tempStore();
  fs.writeFileSync(
    path.join(store.dataDir, 'config.json'),
    JSON.stringify({
      version: 5,
      autoResume: true,
      idleMinutes: 1,
      restartNoticeSeconds: 180,
      injectPolicy: true,
      chatNotice: false,
      keywords: [...DEFAULT_CONFIG.keywords],
      excludeKeywords: [...PREVIOUS_DEFAULT_EXCLUDE_SETS[0]],
    }),
  );
  const config = store.config();
  assert.deepEqual(config.excludeKeywords, [...DEFAULT_CONFIG.excludeKeywords]);
  assert.equal(config.autoResume, true, '迁移不能把自动继续关掉');
  assert.equal(config.chatNotice, false, '迁移不能把静默模式改回会话提示');
  assert.equal(config.idleMinutes, 1, '迁移不能丢掉空闲分钟数');
  assert.equal(config.injectPolicy, true, '迁移不能丢掉系统提示开关');
  const written = JSON.parse(fs.readFileSync(path.join(store.dataDir, 'config.json'), 'utf8'));
  assert.equal(written.version, CONFIG_VERSION);
  assert.equal(written.autoResume, true);
  assert.equal(written.chatNotice, false);
});

test('regex defaults cover common restart wording and skip questions/negations', () => {
  const hit = (text) =>
    regexListMatches(text, DEFAULT_CONFIG.keywords) &&
    !regexListMatches(text, DEFAULT_CONFIG.excludeKeywords);
  for (const text of ['重启：需要', '重启：需要验证', '重启后验证', '重启验证', '必须改完后重启', '需要重启', '需重启', '记得完成后重启', '等待重启后执行，继续处理', '特别等待重启后继续', '没有等待很久以后重启后继续', 'restart needed', 'needs a restart', 'continue after restart']) {
    assert.equal(hit(text), true, text);
  }
  for (const text of ['重启：需要多久', '不需要重启', '无需重启', '重启不是必须的', '暂时不用重启', '没有等待重启后执行', '没有等待重启后执行，继续处理', '无等待重启后执行，继续处理', '不要等待重启后执行，继续处理', '未等待重启后执行，继续处理', '没有等待重启后继续', '重启后没有继续', '重启后执行没有继续', 'restart not needed', 'without restart']) {
    assert.equal(hit(text), false, text);
  }
});

test('default exclusions reject negations within three characters of a trigger word', () => {
  const excluded = (text) => regexListMatches(text, DEFAULT_CONFIG.excludeKeywords);
  for (const text of [
    '没有等待重启后执行',
    '没有等待重启后执行，继续处理',
    '无等待重启后执行，继续处理',
    '不要等待重启后执行，继续处理',
    '未等待重启后执行，继续处理',
    '没有等待重启后继续',
    '重启后没有继续',
    '重启后执行没有继续',
    '重启后不能继续',
    '没有等待的重启后继续',
  ]) {
    assert.equal(excluded(text), true, text);
  }
  for (const text of [
    '等待重启后执行，继续处理',
    '重启后执行完继续验证',
    '特别等待重启后继续',
    '没有等待很久以后重启后继续',
  ]) {
    assert.equal(excluded(text), false, text);
  }
});

test('not-owner tick and state expose lease ownership', async () => {
  const store = tempStore();
  fs.writeFileSync(
    path.join(store.dataDir, 'instance.json'),
    JSON.stringify({ version: 1, bootId: '1:1', pid: 1, startedAt: 1 }),
  );
  assert.equal(instanceLeaseOwner(store), false);
  const ticked = await autoRestartTick({}, store);
  assert.equal(ticked.action, 'not-owner');

  const routes = new Map();
  const connection = {
    fetch: {
      register(definition) {
        routes.set(definition.path, definition);
        return () => {};
      },
    },
  };
  registerRoutes({}, store, connection);
  const response = await routes.get('/api/planbox/state').fetch(
    new Request('http://localhost/api/planbox/state'),
  );
  const data = await response.json();
  assert.equal(data.leaseOwner, false);
  assert.equal(typeof data.instancePid, 'number');
  assert.equal(data.instanceId, store.instanceId, 'state 要暴露实例标识供双实例取证');

  const restartResponse = await routes.get('/api/planbox/restart').fetch(
    new Request('http://localhost/api/planbox/restart', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'now' }),
    }),
  );
  assert.equal(restartResponse.status, 409, '非持有者不能直接重启');
});

test('not-owner tick logs bootId/pid/instanceId and writes nothing', async () => {
  const store = tempStore();
  fs.writeFileSync(
    path.join(store.dataDir, 'instance.json'),
    JSON.stringify({ version: 1, bootId: '1:1', pid: 1, startedAt: 1 }),
  );
  const autoRun = path.join(store.dataDir, 'auto-run.json');
  const logs = [];
  const originalLog = console.log;
  const originalWarn = console.warn;
  console.log = (...args) => logs.push(args.join(' '));
  console.warn = (...args) => logs.push(args.join(' '));
  let resumed = 0;
  try {
    const ticked = await autoRestartTick({}, store, {
      pending: { items: [{ id: 'x' }] },
      resume: async () => {
        resumed += 1;
        return { resumed: 1, results: [] };
      },
    });
    assert.equal(ticked.action, 'not-owner');
    const boot = await autoResumeOnBoot({}, store, { bootId: 'other:2' });
    assert.equal(boot.skipped, 'not-owner');
  } finally {
    console.log = originalLog;
    console.warn = originalWarn;
  }
  assert.equal(resumed, 0, '旧实例不能触发续跑');
  assert.equal(fs.existsSync(autoRun), false, '旧实例不能写 auto-run.json（含 bridge）');
  const line = logs.find((entry) => entry.includes('"action":"not-owner"'));
  assert.ok(line, `缺少 not-owner 日志：${logs.join('\n')}`);
  assert.ok(line.includes(`bootId=${PROCESS_BOOT_ID}`), line);
  assert.ok(line.includes(`pid=${process.pid}`), line);
  assert.ok(line.includes(`instanceId=${store.instanceId}`), line);
});

test('instance lease hands the automatic chain to the newest boot only', () => {
  const store = tempStore();
  const other = tempStore();
  assert.ok(store.instanceId && other.instanceId);
  assert.notEqual(store.instanceId, other.instanceId, '不同实例要有不同 instanceId');
  assert.equal(instanceLeaseOwner(store), true, '无租约时视为单实例');
  assert.equal(claimInstanceLease(store, '100:1000'), true);
  assert.equal(claimInstanceLease(store, '200:2000'), true, '更新启动的实例应接管');
  assert.equal(instanceLeaseOwner(store, '100:1000'), false, '旧实例失去租约');
  assert.equal(instanceLeaseOwner(store, '200:2000'), true);
  assert.equal(claimInstanceLease(store, '100:1000'), false, '旧实例不能抢回');
  assert.equal(claimInstanceLease(store, '300:3000'), true, '更新实例可再次接管');
});

test('second apply disposes the previous runtime routes and tools', async () => {
  const previousDir = process.env.DSH_PLANBOX_DIR;
  process.env.DSH_PLANBOX_DIR = tempStore().dataDir;
  const makeContext = () => {
    const routes = new Map();
    const tools = new Map();
    const handlers = new Map();
    const ctx = {
      get() { return undefined; },
      connection: {
        fetch: {
          register(spec) { routes.set(spec.path, spec); return () => routes.delete(spec.path); },
        },
      },
      tools: {
        register(definition) { tools.set(definition.name, definition); return () => tools.delete(definition.name); },
      },
      on(event, handler) {
        if (!handlers.has(event)) handlers.set(event, new Set());
        handlers.get(event).add(handler);
        return () => handlers.get(event)?.delete(handler);
      },
      effect(fn) {
        const dispose = fn();
        return typeof dispose === 'function' ? dispose : () => {};
      },
      logger: { warn() {}, info() {} },
      sessionController: {
        async list() { return { items: [] }; },
        async events() { return { records: [] }; },
        async search() { return { items: [], hasMore: false }; },
        async prompt() { return { accepted: true }; },
      },
    };
    return { ctx, routes, tools, handlers };
  };
  const first = makeContext();
  const second = makeContext();
  try {
    await apply(first.ctx);
    assert.ok(first.routes.has('/api/planbox/config'));
    assert.equal(first.tools.size, 1);
    await apply(second.ctx);
    assert.equal(first.routes.size, 0, '上一代路由应被清理');
    assert.equal(first.tools.size, 0, '上一代工具应被清理');
    assert.ok(second.routes.has('/api/planbox/config'), '新一代路由仍在');
  } finally {
    try { globalThis[Symbol.for('dsh-planbox-dyb:runtime')]?.dispose?.(); } catch {}
    if (previousDir === undefined) delete process.env.DSH_PLANBOX_DIR;
    else process.env.DSH_PLANBOX_DIR = previousDir;
  }
});

test('apply wires the event-loss fallback: one bounded rescan when events stay silent', async () => {
  const prevDir = process.env.DSH_PLANBOX_DIR;
  const prevMin = process.env.DSH_PLANBOX_FALLBACK_SCAN_MINUTES;
  const prevMax = process.env.DSH_PLANBOX_FALLBACK_SCAN_MAX;
  const store = tempStore();
  process.env.DSH_PLANBOX_DIR = store.dataDir;
  process.env.DSH_PLANBOX_FALLBACK_SCAN_MINUTES = '0.01';
  process.env.DSH_PLANBOX_FALLBACK_SCAN_MAX = '1';
  const listeners = [];
  const ctx = {
    get() {
      return undefined;
    },
    connection: { fetch: { register() { return () => {}; } } },
    tools: { register() { return () => {}; } },
    on(_event, handler) {
      listeners.push(handler);
      return () => {};
    },
    effect(fn) {
      const dispose = fn();
      return typeof dispose === 'function' ? dispose : () => {};
    },
    logger: { warn() {}, info() {} },
    sessionController: {
      async list() {
        return { items: [] };
      },
      async events() {
        return { records: [] };
      },
      async search() {
        return { items: [], hasMore: false };
      },
      async prompt() {
        return { accepted: true };
      },
    },
  };
  try {
    await apply(ctx);
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    const pluginLog = fs.readFileSync(path.join(store.dataDir, 'plugin.log'), 'utf8');
    const hits = pluginLog.match(/事件静默兜底：全量重扫一次/g) ?? [];
    assert.equal(hits.length, 1, '静默期内兜底一次（max=1）且写入日志');
    assert.ok(listeners.length >= 1, '事件处理器已挂上（用于 noteEvent）');
  } finally {
    try {
      globalThis[Symbol.for('dsh-planbox-dyb:runtime')]?.dispose?.();
    } catch {
      /* 清理失败不影响断言 */
    }
    if (prevDir === undefined) delete process.env.DSH_PLANBOX_DIR;
    else process.env.DSH_PLANBOX_DIR = prevDir;
    if (prevMin === undefined) delete process.env.DSH_PLANBOX_FALLBACK_SCAN_MINUTES;
    else process.env.DSH_PLANBOX_FALLBACK_SCAN_MINUTES = prevMin;
    if (prevMax === undefined) delete process.env.DSH_PLANBOX_FALLBACK_SCAN_MAX;
    else process.env.DSH_PLANBOX_FALLBACK_SCAN_MAX = prevMax;
  }
});

test('two imports each apply once and leave a single listener set without touching the old store', async () => {
  const runtimeKey = Symbol.for('dsh-planbox-dyb:runtime');
  // 前面的用例可能已推进到更高代；本用例需要从干净的第 1 代开始。
  try { globalThis[runtimeKey]?.dispose?.(); } catch {}
  delete globalThis[runtimeKey];
  const previousDir = process.env.DSH_PLANBOX_DIR;
  const oldDir = makeTempDir('dsh-planbox-dyb-old-');
  const newDir = makeTempDir('dsh-planbox-dyb-new-');
  const makeContext = () => {
    const routes = new Map();
    const tools = new Map();
    const handlers = new Map();
    return {
      routes,
      tools,
      handlers,
      ctx: {
        get() { return undefined; },
        connection: {
          fetch: {
            register(spec) { routes.set(spec.path, spec); return () => routes.delete(spec.path); },
          },
        },
        tools: {
          register(definition) { tools.set(definition.name, definition); return () => tools.delete(definition.name); },
        },
        on(event, handler) {
          if (!handlers.has(event)) handlers.set(event, new Set());
          handlers.get(event).add(handler);
          return () => handlers.get(event)?.delete(handler);
        },
        effect(fn) {
          const dispose = fn();
          return typeof dispose === 'function' ? dispose : () => {};
        },
        logger: { warn() {}, info() {} },
        sessionController: {
          async list() { return { items: [] }; },
          async events() { return { records: [] }; },
          async search() { return { items: [], hasMore: false }; },
          async prompt() { return { accepted: true }; },
        },
      },
    };
  };
  const first = makeContext();
  const firstModule = await import('../index.js?hot-reload=a');
  process.env.DSH_PLANBOX_DIR = oldDir;
  await firstModule.apply(first.ctx);
  // 旧 store 里放一份「用户消息会改写」的状态：残留监听或定时器一旦还活着就会写盘。
  const oldAutoRunFile = path.join(oldDir, 'auto-run.json');
  const oldAutoRun = `${JSON.stringify({
    version: 1,
    restartAt: Date.now() + 60_000,
    requestedFingerprint: 'old-batch',
    restartBudgetUsed: true,
    restartItems: [{ sessionId: 'old-session' }],
  }, null, 2)}\n`;
  fs.writeFileSync(oldAutoRunFile, oldAutoRun);

  const second = makeContext();
  const secondModule = await import('../index.js?hot-reload=b');
  process.env.DSH_PLANBOX_DIR = newDir;
  try {
    await secondModule.apply(second.ctx);
    const runtime = globalThis[runtimeKey];
    assert.equal(runtime.generation, 2, '第二次 apply 应进入第 2 代');

    // 旧一代的 effect/on 全部撤销。
    const oldListeners = [...first.handlers.values()].reduce((sum, set) => sum + set.size, 0);
    assert.equal(oldListeners, 0, '旧实例的 session/event、api-session/status 监听应被清掉');
    assert.equal(first.routes.size, 0, '旧实例的路由应被清掉');
    assert.equal(first.tools.size, 0, '旧实例的工具应被清掉');
    if (process.platform !== 'win32') {
      assert.equal(process.listenerCount('SIGUSR2'), 1, '旧实例的 SIGUSR2 监听应被撤销');
    }

    // 新一代只有一套监听。
    assert.equal(second.handlers.get('session/event')?.size, 1);
    assert.equal(second.handlers.get('api-session/status')?.size, 1);

    // 旧监听表即使被外部持有，也没有可触发的 handler；旧 store 保持原样。
    for (const handler of first.handlers.get('session/event') ?? []) {
      handler(
        { id: 'old-session' },
        {
          type: 'user/message',
          data: { source: { kind: 'user' }, content: [{ type: 'text', text: '继续' }] },
        },
      );
    }
    assert.equal(fs.readFileSync(oldAutoRunFile, 'utf8'), oldAutoRun, '旧 store 不应再被写入');
  } finally {
    try { globalThis[runtimeKey]?.dispose?.(); } catch {}
    if (previousDir === undefined) delete process.env.DSH_PLANBOX_DIR;
    else process.env.DSH_PLANBOX_DIR = previousDir;
  }
});

test('自身安装目录消失时判定为正在被移除，apply 不再挂事件', () => {
  const installed = path.join(TEST_DIR, '..');
  assert.equal(selfInstallMissing(installed), false, '真实插件目录应判定为已安装');
  const gone = path.join(os.tmpdir(), `planbox-missing-${process.pid}-${Date.now()}`);
  assert.equal(selfInstallMissing(gone), true, '目录不存在应判定为已被移除');
});

test('替换到一半（package.json 还在、index.js 已删）也算正在被移除', () => {
  const dir = makeTempDir('planbox-half-');
  fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"dsh-planbox-dyb"}');
  assert.equal(selfInstallMissing(dir), true, '缺 index.js 应视为正在被移除');
  fs.writeFileSync(path.join(dir, 'index.js'), 'export const x = 1;\n');
  assert.equal(selfInstallMissing(dir), false, '两个文件都在才算完整安装');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('安装目录内容被换掉时能识别为正在替换', () => {
  const dir = makeTempDir('planbox-replaced-');
  fs.writeFileSync(path.join(dir, 'index.js'), 'export const v = 1;\n');
  const fp = selfFingerprint(dir);
  assert.equal(fp.length, 64, '应返回 sha256');
  assert.equal(selfReplaced(fp, dir), false, '内容没变不算替换');
  fs.writeFileSync(path.join(dir, 'index.js'), 'export const v = 2;\n');
  assert.equal(selfReplaced(fp, dir), true, '内容变了应判定为正在替换');
  assert.equal(selfReplaced('', dir), false, '没有基准指纹时不做判断，避免误报');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a changed install directory no longer skips the auto-restart tick', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [
    {
      id: 'scan:r',
      source: 'scan',
      origin: 'scan',
      sessionId: 's1',
      updatedAt: 1,
      anchor: { seq: 1, turn: 1 },
      turn: 1,
      userSeq: 2,
    },
  ];
  const future = 10_000_060_000;
  fs.writeFileSync(
    path.join(store.dataDir, 'auto-run.json'),
    JSON.stringify({
      restartAt: future,
      requestedFingerprint: pendingFingerprint(items),
      restartItems: [{ sessionId: 's1', source: 'scan', userSeq: 2 }],
      restartBudgetUsed: true,
      restartBudgetUserSeq: 2,
    }),
    'utf8',
  );
  const result = await autoRestartTick({}, store, {
    now: 10_000_000,
    listed: { items: [{ sessionId: 's1', running: false, updatedAt: 1 }] },
    pending: { items },
    resumable: items,
    exit: () => {},
    selfFingerprint: 'not-the-loaded-build',
  });
  assert.equal(result.action, 'countdown', '安装目录内容变了也要继续自动链路（重启即加载新代码）');
});

test('writeJsonAtomic 每次写入前保留上一版 .bak', () => {
  const dir = makeTempDir('planbox-bak-');
  const file = path.join(dir, 'pending.json');
  writeJsonAtomic(file, { version: 1 });
  assert.equal(fs.existsSync(`${file}.bak`), false, '首次写入没有上一版可备份');
  writeJsonAtomic(file, { version: 2 });
  assert.deepEqual(JSON.parse(fs.readFileSync(`${file}.bak`, 'utf8')), { version: 1 });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { version: 2 });
});

test('store.onChange fires for the writes that change what the page shows', () => {
  const store = tempStore();
  claimInstanceLease(store);
  let count = 0;
  store.onChange = () => {
    count += 1;
  };
  const before = count;
  store.saveConfig({ idleMinutes: 3 });
  assert.ok(count > before, '配置写入要通知页面');
  const beforeQueue = count;
  store.add({ id: 'q1', sessionId: 's1', title: 't', prompt: 'p', origin: 'manual', anchor: null });
  assert.ok(count > beforeQueue, '登记队列写入要通知页面');
  const beforeRemove = count;
  store.remove(['q1']);
  assert.ok(count > beforeRemove, '删除登记要通知页面');
  const beforeAuto = count;
  updateState(store, { ranAt: Date.now() });
  assert.ok(count > beforeAuto, 'auto-run 写入要通知页面');
  const beforeDismiss = count;
  store.dismiss('s1', Date.now());
  assert.ok(count > beforeDismiss, '忽略/记账写入要通知页面');
  const beforeScan = count;
  store.invalidateScan();
  assert.ok(count > beforeScan, '扫描缓存失效要通知页面');
});

test('the change broadcaster coalesces writes and isolates throwing subscribers', async () => {
  const broadcaster = createChangeBroadcaster({ delayMs: 10 });
  const got = [];
  const off = broadcaster.subscribe((topic) => got.push(topic));
  const off2 = broadcaster.subscribe(() => {
    throw new Error('subscriber failed');
  });
  broadcaster.notify();
  broadcaster.notify();
  broadcaster.notify();
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.deepEqual(got, ['changed'], '多次写入合并成一帧');
  off();
  broadcaster.notify();
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(got.length, 1, '退订后不再收到');
  off2();
  broadcaster.dispose();
});

test('a stream response sends ready and changed frames, and unsubscribes on disconnect', async () => {
  const broadcaster = createChangeBroadcaster({ delayMs: 5 });
  const abort = new AbortController();
  const request = new Request('http://localhost/api/planbox/stream', { signal: abort.signal });
  let closedCount = 0;
  const response = createPlanboxStreamResponse(broadcaster, request, {
    heartbeatMs: 50,
    onClose: () => {
      closedCount += 1;
    },
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') ?? '', /^text\/event-stream/);
  assert.equal(broadcaster.size(), 1, '建立连接即登记订阅者');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  const next = async (needle) => {
    while (!text.includes(needle)) {
      const { value, done } = await reader.read();
      if (done) throw new Error(`stream ended before ${needle}`);
      text += decoder.decode(value, { stream: true });
    }
  };
  await next('"type":"ready"');
  await next(': ping');
  assert.match(text, /: ping/, '心跳行也会出现（忽略即可）');
  broadcaster.notify();
  await next('"type":"changed"');
  abort.abort();
  await waitFor(() => broadcaster.size() === 0, 1_000);
  assert.equal(broadcaster.size(), 0, '客户端断开后取消订阅');
  assert.equal(closedCount, 1, '断开回调只触发一次');
  await reader.cancel().catch(() => {});
});

test('the stream route pushes after real state writes and restores the hook on cleanup', async () => {
  const store = tempStore();
  const routes = new Map();
  const dispose = registerRoutes({}, store, {
    fetch: {
      register(spec) {
        routes.set(spec.path, spec);
        return () => {};
      },
    },
  });
  const handler = routes.get('/api/planbox/stream');
  assert.ok(handler, 'stream 路由已注册');
  const abort = new AbortController();
  const response = await handler.fetch(new Request('http://localhost/api/planbox/stream', { signal: abort.signal }));
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  const next = async (needle) => {
    const deadline = Date.now() + 2_000;
    while (!text.includes(needle)) {
      if (Date.now() > deadline) throw new Error(`等待 ${needle} 超时`);
      const { value, done } = await reader.read();
      if (done) throw new Error(`stream ended before ${needle}`);
      text += decoder.decode(value, { stream: true });
    }
  };
  await next('"type":"ready"');
  store.saveConfig({ idleMinutes: 7 });
  await next('"type":"changed"');
  assert.match(text, /"type":"changed"/, '真实写入 → 宿主推送 changed');
  dispose();
  assert.equal(store.onChange, undefined, 'cleanup 恢复之前的 onChange 钩子');
  store.saveConfig({ idleMinutes: 8 });
  await reader.cancel().catch(() => {});
});

test('scan cache writes notify the page only when their visible content changes', () => {
  const store = tempStore();
  let count = 0;
  store.onChange = () => {
    count += 1;
  };
  const sessions = { s1: { updatedAt: 1, at: 2, item: null } };
  store.saveScanSessions(sessions);
  assert.equal(count, 1, '首次写入要通知页面');
  store.saveScanSessions(sessions);
  assert.equal(count, 1, '内容没变不重复通知（也不让页面反复刷新）');
  store.saveScanSessions({ s1: { updatedAt: 1, at: 99, item: null } });
  assert.equal(count, 1, '只有扫描时间 at 变化不通知（SA-10）');
  const sticky = { s1: { item: { id: 'scan:s1' }, at: 5 } };
  store.saveScanSticky(sticky);
  assert.equal(count, 2, 'sticky 首次写入要通知');
  store.saveScanSticky(sticky);
  assert.equal(count, 2, 'sticky 没变不重复通知');
  store.saveScanSticky({ s1: { item: { id: 'scan:s1' }, at: 42 } });
  assert.equal(count, 2, 'sticky 只有 at 变化不通知');
  store.saveScanSessions({ s1: { updatedAt: 1, at: 2, item: { id: 'scan:s1', updatedAt: 3 } } });
  assert.equal(count, 3, '内容变了要通知');
});

test('client error reports are scrubbed before logging and rate-limited per window', async () => {
  const store = tempStore();
  const routes = new Map();
  registerRoutes({}, store, {
    fetch: {
      register(spec) {
        routes.set(spec.path, spec);
        return () => {};
      },
    },
  });
  const handler = routes.get('/api/planbox/client-error');
  assert.ok(handler, 'client-error 路由已注册');
  const post = (body) =>
    handler.fetch(
      new Request('http://localhost/api/planbox/client-error', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    );
  const first = await post({
    kind: 'error',
    message: 'boom sk-abcdefgh12345678 ?token=zzzsecret',
    stack: 'Authorization: Basic abcdefghijkl',
  });
  assert.equal(first.status, 200);
  let limited = 0;
  for (let i = 0; i < 40; i += 1) {
    const data = await (await post({ kind: 'error', message: `flood ${i}`, stack: '' })).json();
    if (data.limited === true) limited += 1;
  }
  assert.ok(limited >= 1, '超过窗口上限（30 条/10 秒）后返回 limited');
  const log = fs.readFileSync(path.join(store.dataDir, 'plugin.log'), 'utf8');
  assert.doesNotMatch(log, /sk-abcdefgh12345678/, 'sk- 密钥不能原文落盘');
  assert.match(log, /sk-\*\*\*/, 'sk- 被替换为打码形式');
  assert.doesNotMatch(log, /token=zzzsecret/, '查询串 token 不能原文落盘');
});

test('client-error strips newlines, enforces size limits and isolates kind rate limits', async () => {
  const store = tempStore();
  const routes = new Map();
  registerRoutes({}, store, {
    fetch: {
      register(spec) {
        routes.set(spec.path, spec);
        return () => {};
      },
    },
  });
  const handler = routes.get('/api/planbox/client-error');
  const post = (body, extraHeaders = {}) =>
    handler.fetch(
      new Request('http://localhost/api/planbox/client-error', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...extraHeaders },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      }),
    );
  await post({ kind: 'error', message: 'boom\nFAKE LINE', stack: 'x\ny' });
  let log = fs.readFileSync(path.join(store.dataDir, 'plugin.log'), 'utf8');
  assert.match(log, /boom FAKE LINE/, '换行被折叠为空格');
  assert.doesNotMatch(log, /\nFAKE LINE/, '不能向日志注入伪行');
  const sensitive = await post({
    kind: 'error',
    message: 'X-Api-Key: header-secret; {"apiKey":"json-secret"}\u2028STILL SAME LINE',
    stack: 'Authorization: Token token-secret',
  });
  assert.equal(sensitive.status, 200);
  log = fs.readFileSync(path.join(store.dataDir, 'plugin.log'), 'utf8');
  assert.doesNotMatch(log, /header-secret/, 'X-Api-Key 头值不能原文落盘');
  assert.doesNotMatch(log, /json-secret/, 'JSON 对象里的敏感字段值不能原文落盘');
  assert.doesNotMatch(log, /token-secret/, 'Authorization: Token 不能原文落盘');
  assert.doesNotMatch(log, /[\u2028\u202e]/, 'Unicode 行分隔/双向控制字符必须清除');

  const big = 'x'.repeat(20_000);
  const tooBig = await post(big, { 'content-length': String(big.length) });
  assert.equal(tooBig.status, 413, '超过 16KB 的请求体被拒');
  const chunked = new Request('http://localhost/api/planbox/client-error', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode(JSON.stringify({ kind: 'error', message: 'y'.repeat(20_000), stack: '' })),
        );
        controller.close();
      },
    }),
    duplex: 'half',
  });
  assert.equal(chunked.headers.get('content-length'), null, '流式请求没有 Content-Length');
  const chunkedResult = await handler.fetch(chunked);
  assert.equal(chunkedResult.status, 413, '没有 Content-Length 的超大正文也必须被拒');

  for (let i = 0; i < 35; i += 1) await post({ kind: 'focus', message: `focus ${i}` });
  const errorAfterFocusFlood = await (await post({ kind: 'error', message: 'still logged' })).json();
  assert.equal(errorAfterFocusFlood.limited, undefined, 'focus 洪泛不挤占 error 配额');
  log = fs.readFileSync(path.join(store.dataDir, 'plugin.log'), 'utf8');
  assert.match(log, /still logged/);
});

test('loopback guard rejects Origin:null and cross-port loopback origins on reads and writes', async () => {
  const store = tempStore();
  const routes = new Map();
  registerRoutes({}, store, {
    fetch: {
      register(spec) {
        routes.set(spec.path, spec);
        return () => {};
      },
    },
  });
  const configHandler = routes.get('/api/planbox/config');
  const post = (headers) =>
    configHandler.fetch(
      new Request('http://localhost:59701/api/planbox/config', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify({ idleMinutes: 4 }),
      }),
    );
  assert.equal((await post({ origin: 'null' })).status, 403, 'Origin:null 被拒');
  assert.equal(
    (await post({ origin: 'http://localhost:59999', host: 'localhost:59701' })).status,
    403,
    '跨端口回环来源被拒',
  );
  assert.equal(
    (await post({ origin: 'http://localhost:59701', host: 'localhost:59701' })).status,
    200,
    '同源回环通过',
  );
  assert.equal(
    (await post({ origin: 'http://127.0.0.1:59701', host: '127.0.0.1:59701' })).status,
    200,
    '127.0.0.1 同源通过',
  );
  assert.equal(
    (await post({ origin: 'dsh-app://app', host: 'localhost:59701' })).status,
    200,
    'dsh-app 页面放行',
  );
  const pendingHandler = routes.get('/api/planbox/pending');
  const badRead = await pendingHandler.fetch(
    new Request('http://localhost:59701/api/planbox/pending', { headers: { origin: 'null' } }),
  );
  assert.equal(badRead.status, 403, '读接口同样拒绝 Origin:null');
  const stateHandler = routes.get('/api/planbox/state');
  const evilRead = await stateHandler.fetch(
    new Request('http://localhost:59701/api/planbox/state', { headers: { origin: 'https://evil.example' } }),
  );
  assert.equal(evilRead.status, 403, '读接口拒绝外部 Origin');
  const okRead = await stateHandler.fetch(
    new Request('http://localhost:59701/api/planbox/state', {
      headers: { origin: 'http://localhost:59701', host: 'localhost:59701' },
    }),
  );
  assert.equal(okRead.status, 200, '同源读请求正常');
});

test('config POST rejects non-loopback origins', async () => {
  const store = tempStore();
  const routes = new Map();
  registerRoutes({}, store, {
    fetch: {
      register(spec) {
        routes.set(spec.path, spec);
        return () => {};
      },
    },
  });
  const handler = routes.get('/api/planbox/config');
  const blocked = await handler.fetch(
    new Request('http://localhost/api/planbox/config', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
      body: JSON.stringify({ idleMinutes: 4 }),
    }),
  );
  assert.equal(blocked.status, 403, '非本机来源的配置写入被拒');
  const allowed = await handler.fetch(
    new Request('http://localhost/api/planbox/config', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ idleMinutes: 4 }),
    }),
  );
  assert.equal(allowed.status, 200, '本机来源照常保存');
  assert.equal(store.config().idleMinutes, 4);
});

test('chatNotice defaults to true and /state exposes the flag with restart count', async () => {
  const store = tempStore();
  assert.equal(store.config().chatNotice, true, '默认在会话里发倒计时/重启中提示');
  store.saveConfig({ chatNotice: false });
  assert.equal(store.config().chatNotice, false);
  updateState(store, { restartAt: Date.now() + 30_000, restartItems: [{ sessionId: 'a', source: 'scan' }] });
  const routes = new Map();
  registerRoutes({}, store, {
    fetch: {
      register(spec) {
        routes.set(spec.path, spec);
        return () => {};
      },
    },
  });
  const handler = routes.get('/api/planbox/state');
  const data = await (await handler.fetch(new Request('http://localhost/api/planbox/state'))).json();
  assert.equal(data.chatNotice, false, '/state 返回 chatNotice=false 供页面决定是否弹窗');
  assert.equal(data.restartCount, 1, '/state 返回待续任务数量给弹窗文案');
  assert.deepEqual(data.restartSessions, ['a'], '/state 返回待续会话 id，供页面把判断卡挂到输入区');
  store.saveConfig({ chatNotice: true });
  const again = await (await handler.fetch(new Request('http://localhost/api/planbox/state'))).json();
  assert.equal(again.chatNotice, true);
});

test('a new real user message releases the per-turn restart budget when no countdown is active', () => {
  const store = tempStore();
  updateState(store, { restartBudgetUsed: true, restartBudgetUserSeq: 100 });
  assert.equal(releaseRestartBudgetForUser(store, 90), false, '旧消息 seq 不重置');
  assert.equal(releaseRestartBudgetForUser(store, 0), false, '无效 seq 不重置');
  assert.equal(releaseRestartBudgetForUser(store, 150), true, '新的真人消息 seq 重置');
  const state = JSON.parse(fs.readFileSync(path.join(store.dataDir, 'auto-run.json'), 'utf8'));
  assert.equal(state.restartBudgetUsed, false);
  assert.equal(state.restartBudgetUserSeq, 150);
  assert.equal(releaseRestartBudgetForUser(store, 160), false, '额度未占用时无需重置');
});

test('a cross-session real user event releases the budget after the budget timestamp', () => {
  const store = tempStore();
  updateState(store, {
    restartBudgetUsed: true,
    restartBudgetUserSeq: 38994,
    restartBudgetAt: 1000,
  });
  assert.equal(
    releaseRestartBudgetForUser(store, 6339, 1001),
    true,
    '新会话音序较小，但事件时间晚于预算时间，应释放额度',
  );
});

test('a legacy budget without a timestamp releases on the next real user event', () => {
  const store = tempStore();
  updateState(store, { restartBudgetUsed: true, restartBudgetUserSeq: 38994 });
  assert.equal(releaseRestartBudgetForUser(store, 6339, 1001), true);
});

test('an old real user event before the budget timestamp does not release the budget', () => {
  const store = tempStore();
  updateState(store, {
    restartBudgetUsed: true,
    restartBudgetUserSeq: 10,
    restartBudgetAt: 1000,
  });
  assert.equal(releaseRestartBudgetForUser(store, 11, 900), false);
});

test('a legacy budget gets a load-time timestamp baseline', () => {
  const store = tempStore();
  updateState(store, { restartBudgetUsed: true, restartBudgetUserSeq: 38994 });
  assert.equal(ensureRestartBudgetTimestamp(store, 5000), 5000);
  assert.equal(ensureRestartBudgetTimestamp(store, 6000), 0, '已有时间戳不重复迁移');
  const state = JSON.parse(fs.readFileSync(path.join(store.dataDir, 'auto-run.json'), 'utf8'));
  assert.equal(state.restartBudgetAt, 5000);
  assert.equal(state.restartBudgetUsed, true);
});

test('rememberRestartBudgetSeq advances the seq watermark without releasing the budget', () => {
  const store = tempStore();
  updateState(store, { restartBudgetUsed: true, restartBudgetUserSeq: 100, restartBudgetAt: 1000 });
  assert.equal(rememberRestartBudgetSeq(store, 90), false, '旧 seq 不推进');
  assert.equal(rememberRestartBudgetSeq(store, 90, 900), false, '旧的 seq 与时间都不推进');
  assert.equal(rememberRestartBudgetSeq(store, 120, 2000), true, '新 seq 与时间推进水位');
  const state = JSON.parse(fs.readFileSync(path.join(store.dataDir, 'auto-run.json'), 'utf8'));
  assert.equal(state.restartBudgetUsed, true, '额度保持已用');
  assert.equal(state.restartBudgetUserSeq, 120);
  assert.equal(state.restartBudgetAt, 2000, '时间基线同步推进到叫停消息');
  assert.equal(releaseRestartBudgetForUser(store, 120, 2000), false, '同一句发言不会再释放额度');
});

test('pruneNotes removes only notes whose session no longer exists', () => {
  const store = tempStore();
  store.setNote('scan:alive', '发现备注');
  store.setNote('abnormal:gone', '中断备注');
  store.setNote('scan:also-alive', '另一个发现');
  const removed = store.pruneNotes(new Set(['alive', 'also-alive']));
  assert.equal(removed, 1);
  assert.equal(store.noteFor('scan:alive'), '发现备注');
  assert.equal(store.noteFor('scan:also-alive'), '另一个发现');
  assert.equal(store.noteFor('abnormal:gone'), '');
});

test('assistant-triggered scan items without userSeq are cleared after time-based settlement', async () => {
  const store = tempStore();
  const item = {
    id: 'scan:s-settled',
    source: 'scan',
    kind: 'auto',
    sessionId: 's-settled',
    title: '助手触发的发现',
    snippet: '说明',
    prompt: '',
    anchor: { turn: 1, seq: 1, at: 1_000, kind: 'user' },
    updatedAt: 1_000,
    running: false,
    userSeq: 0,
    triggerSource: 'assistant',
  };
  store.saveScanSessions({
    's-settled': { at: 1_000, updatedAt: 1_000, item, running: false },
  });
  const { ctx } = fakeHost({
    sessions: [
      { sessionId: 's-settled', updatedAt: 1_000, running: false, projections: { values: { title: '助手触发的发现' } } },
    ],
    events: { 's-settled': [] },
  });
  const before = await scanCandidates(ctx, store, { refresh: true, reuseSessions: true, now: 10_000 });
  assert.ok(before.items.some((entry) => entry.id === 'scan:s-settled'), '结算前仍显示');
  store.markScanSettled('s-settled', 5_000);
  const after = await scanCandidates(ctx, store, { refresh: true, reuseSessions: true, now: 11_000 });
  assert.equal(after.items.some((entry) => entry.id === 'scan:s-settled'), false, '按时间水位结算后不再残留');
});

test('manual task note can be edited and is used by suggestions', async () => {
  const store = tempStore();
  const routes = new Map();
  registerRoutes({}, store, {
    fetch: {
      register(spec) {
        routes.set(spec.path, spec);
        return () => {};
      },
    },
  });
  const entry = deferTask(store, {
    sessionId: 'note-s1',
    title: '任务',
    prompt: '原续跑说明',
    origin: 'manual',
    anchor: { turn: 1, seq: 2, at: Date.now() },
  });
  const handler = routes.get('/api/planbox/note');
  assert.ok(handler, 'note 路由已注册');
  const blocked = await handler.fetch(
    new Request('http://localhost/api/planbox/note', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'null' },
      body: JSON.stringify({ id: entry.id, note: '改后备注' }),
    }),
  );
  assert.equal(blocked.status, 403, '非回环来源拒绝');
  const saved = await handler.fetch(
    new Request('http://localhost/api/planbox/note', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: entry.id, note: '  改后备注  ' }),
    }),
  );
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).item.note, '改后备注', '备注两端空白被裁剪');
  const stored = store.queue().find((item) => item.id === entry.id);
  assert.equal(stored.note, '改后备注');
  assert.equal(stored.prompt, '原续跑说明', '原续跑说明保留');
  assert.match(suggestionFor({ ...stored, source: 'queue' }), /改后备注/, '建议使用编辑后的备注');
  assert.doesNotMatch(suggestionFor({ ...stored, source: 'queue' }), /原续跑说明/);

  const cleared = await handler.fetch(
    new Request('http://localhost/api/planbox/note', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: entry.id, note: '' }),
    }),
  );
  assert.equal((await cleared.json()).item.note, '');
  assert.match(
    suggestionFor({ ...store.queue().find((item) => item.id === entry.id), source: 'queue' }),
    /原续跑说明/,
    '清空备注退回原续跑说明',
  );
  const missing = await handler.fetch(
    new Request('http://localhost/api/planbox/note', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'queue:nope', note: 'x' }),
    }),
  );
  assert.equal(missing.status, 404);
});

test('scan and abnormal tasks also have editable notes merged into pending items', async () => {
  const store = tempStore();
  const routes = new Map();
  registerRoutes({}, store, {
    fetch: {
      register(spec) {
        routes.set(spec.path, spec);
        return () => {};
      },
    },
  });
  const handler = routes.get('/api/planbox/note');
  const post = (body) =>
    handler.fetch(
      new Request('http://localhost/api/planbox/note', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    );
  const savedScan = await post({ id: 'scan:s-note', note: '  发现的备注  ' });
  assert.equal(savedScan.status, 200);
  assert.equal((await savedScan.json()).item.note, '发现的备注', '发现项备注两端空白被裁剪');
  assert.equal(store.noteFor('scan:s-note'), '发现的备注');
  const savedAbnormal = await post({ id: 'abnormal:s-abn', note: '中断备注' });
  assert.equal((await savedAbnormal.json()).item.note, '中断备注');
  assert.equal(store.noteFor('abnormal:s-abn'), '中断备注');

  const { ctx } = fakeHost({
    sessions: [
      { sessionId: 's-note', updatedAt: 3_000, running: false, projections: { values: { title: '发现会话' } } },
      { sessionId: 's-abn', updatedAt: 2_000, running: false, projections: { values: { title: '中断会话' } } },
    ],
    events: { 's-note': [userEvent('重启后继续', { kind: 'user' }, 1_000)] },
  });
  const pending = await collectPending(ctx, store, { now: 10_000 });
  const scanItem = pending.items.find((item) => item.id === 'scan:s-note');
  assert.ok(scanItem, '扫描发现项存在');
  assert.equal(scanItem.note, '发现的备注', '/pending 把 notes.json 的备注合并进发现项');

  const cleared = await post({ id: 'scan:s-note', note: '' });
  assert.equal((await cleared.json()).item.note, '');
  assert.equal(store.noteFor('scan:s-note'), '', '清空备注即删除');
  assert.equal(store.noteFor('abnormal:s-abn'), '中断备注', '清空一条不影响其它备注');
  const unknown = await post({ id: 'weird:123', note: 'x' });
  assert.equal(unknown.status, 404, '无法识别的任务 id 被拒');
});

test('disposing the routes ends open push streams', async () => {
  const store = tempStore();
  const routes = new Map();
  const dispose = registerRoutes({}, store, {
    fetch: {
      register(spec) {
        routes.set(spec.path, spec);
        return () => {};
      },
    },
  });
  const handler = routes.get('/api/planbox/stream');
  const response = await handler.fetch(new Request('http://localhost/api/planbox/stream'));
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  while (!text.includes('"type":"ready"')) {
    const { value, done } = await reader.read();
    if (done) throw new Error('stream ended before ready');
    text += decoder.decode(value, { stream: true });
  }
  dispose();
  // 插件卸载/热重载时，已打开的推送流必须结束（否则页面会挂着一条永远等不到数据的连接）。
  const end = await Promise.race([
    reader.read().then((result) => result.done === true),
    new Promise((resolve) => setTimeout(() => resolve(false), 1_000)),
  ]);
  assert.equal(end, true, 'dispose 后推送流结束');
});
