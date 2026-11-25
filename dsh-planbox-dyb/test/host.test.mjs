import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  abnormalWindowMs,
  anchorOf,
  collectPending,
  continuedAfterTurnEnd,
  createStore,
  createToolDefinitions,
  deferTask,
  deferFromSession,
  isAutoPrompt,
  kindOf,
  restartHintIn,
  turnOf,
  normalizeSnapshot,
  lastUserText,
  markerIn,
  registerRoutes,
  resumeSelected,
  scanCandidates,
  snippetAround,
  tailMessages,
  tailOf,
} from '../index.js';

const DAY_MS = 24 * 60 * 60 * 1000;

async function waitFor(predicate, timeoutMs = 2_000) {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('等待超时');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

function tempStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-planbox-dyb-'));
  return createStore({ dataDir: dir });
}

function userEvent(text, source = { kind: 'user' }) {
  return {
    type: 'event',
    event: {
      type: 'user/message',
      seq: 1,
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

function turnEndEvent(kind, extra = {}) {
  return {
    type: 'event',
    event: {
      type: 'turn/end',
      seq: 3,
      time: Date.now(),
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

function fakeHost(options = {}) {
  const sessions = options.sessions ?? [
    {
      sessionId: 's1',
      updatedAt: 3_000,
      blank: false,
      running: false,
      cwd: 'C:/work/one',
      projections: { values: { title: '支付重构' } },
    },
    {
      sessionId: 's2',
      updatedAt: 2_000,
      blank: false,
      running: true,
      projections: { values: { title: '文档迁移' } },
    },
  ];
  const prompts = [];
  const events = options.events ?? {
    s1: [userEvent('这个任务先放着，等重启后继续。')],
    s2: [userEvent('等重启后继续'), userEvent('好了，问题解决了')],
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

test('markerIn recognizes deferral phrases and ignores unrelated text', () => {
  assert.equal(markerIn('这个等重启后继续'), true);
  assert.equal(markerIn('重启后接着做第三步'), true);
  assert.equal(markerIn('please continue after restart'), true);
  assert.equal(markerIn('今天重启了服务'), false);
  assert.equal(markerIn(''), false);
});

test('isAutoPrompt excludes our own prompts', () => {
  assert.equal(isAutoPrompt('[自动继续] DSH 已重启'), true);
  assert.equal(isAutoPrompt('  [自动继续] x'), true);
  assert.equal(isAutoPrompt('用户说等重启后继续'), false);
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

test('scan finds only sessions whose latest user message still asks to continue', async () => {
  const { ctx } = fakeHost({
    sessions: [
      {
        sessionId: 's1',
        updatedAt: 3_000,
        blank: false,
        running: false,
        cwd: 'C:/work/one',
        projections: { values: { title: '支付重构' } },
      },
      {
        sessionId: 's2',
        updatedAt: 2_000,
        blank: false,
        running: true,
        projections: { values: { title: '文档迁移' } },
      },
      {
        sessionId: 's3',
        updatedAt: 4_000,
        blank: false,
        running: false,
        projections: { values: { title: '已忽略会话' } },
      },
    ],
    events: {
      s1: [userEvent('这个任务先放着，等重启后继续。')],
      s2: [userEvent('等重启后继续'), userEvent('好了，问题解决了')],
      s3: [userEvent('等重启后继续')],
    },
  });
  const store = tempStore();
  store.dismiss('s3', 5_000); // s3 的更新时间 4000 <= 5000，应被忽略

  const scanned = await scanCandidates(ctx, store, { refresh: true, now: 10_000 });
  assert.equal(scanned.scanError, undefined);
  assert.deepEqual(
    scanned.items.map((item) => item.sessionId),
    ['s1'],
  );
  assert.equal(scanned.items[0].title, '支付重构');
  assert.equal(scanned.items[0].source, 'scan');
  assert.equal(scanned.items[0].id, 'scan:s1');
});

test('collectPending puts registered tasks first and dedupes the same session', async () => {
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
  assert.equal(pending.items.filter((item) => item.sessionId === 's1').length, 1);
});

test('resumeSelected prompts every task, removes queue entries and dismisses scans', async () => {
  const { ctx, prompts } = fakeHost();
  const store = tempStore();
  deferTask(store, { sessionId: 'queue-1', title: '队列任务', prompt: '从第二步继续' });
  store.scanCache = null;

  const result = await resumeSelected(ctx, store, { all: true });
  assert.equal(result.resumed, 2);
  assert.equal(result.failed, 0);
  assert.equal(prompts.length, 2);

  const queuePrompt = prompts.find((request) => request.sessionId === 'queue-1');
  assert.ok(queuePrompt);
  assert.match(queuePrompt.content[0].text, /^\[自动继续\]/);
  assert.match(queuePrompt.content[0].text, /从第二步继续/);
  assert.equal(queuePrompt.mode, 'queue');

  assert.equal(store.queue().length, 0); // 投递成功即删除记录
  assert.ok(store.dismissed().s1 > 0);

  const scannedPrompt = prompts.find((request) => request.sessionId === 's1');
  assert.match(scannedPrompt.content[0].text, /等重启后继续/);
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

test('scan uses the last real user message even when injections follow it', async () => {
  const { ctx } = fakeHost({
    sessions: [
      {
        sessionId: 'r1',
        updatedAt: 11_000,
        blank: false,
        running: false,
        projections: { values: { title: '注入后面的真实请求' } },
      },
    ],
    events: {
      r1: [
        userEvent('这个任务等重启后继续'),
        userEvent('Time sampled while preparing turn 2', { kind: 'time-context' }),
        assistantEvent('收到，等你重启。'),
      ],
    },
  });
  const store = tempStore();
  const scanned = await scanCandidates(ctx, store, { refresh: true, now: 12_000 });
  assert.equal(scanned.items.length, 1);
  assert.match(scanned.items[0].snippet, /等重启后继续/);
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

  const pending = await collectPending(ctx, store, { refresh: true, now: 10_000 });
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
  const pending = await collectPending(ctx, store, { refresh: true, now: 10_000 });
  const item = pending.items.find((candidate) => candidate.id === entry.id);
  assert.ok(item);
  assert.equal(item.title, '支付重构');
  assert.notEqual(item.title, '模型自定义标题');
});

test('a registered task shows the tail of its prompt as the detail', async () => {
  const store = tempStore();
  const prompt = `${'前置背景说明。'.repeat(60)}最后一步：重启后跑测试，并删掉旧副本。`;
  const entry = deferTask(store, { sessionId: 's1', title: '长任务', prompt });

  const { ctx } = fakeHost();
  const pending = await collectPending(ctx, store, { refresh: true, now: 10_000 });
  const item = pending.items.find((candidate) => candidate.id === entry.id);
  assert.ok(item, 'queue item is present');
  assert.equal(item.prompt, prompt);
  assert.ok(item.snippet.startsWith('…'), item.snippet.slice(0, 20));
  assert.match(item.snippet, /最后一步/);
  assert.ok(item.snippet.length <= 181, String(item.snippet.length));

  assert.equal(tailOf('短任务', 180), '短任务');
});

test('planbox_defer tool records the acting session id', async () => {
  const store = tempStore();
  const { ctx } = fakeHost();
  const tools = createToolDefinitions(ctx, store);
  const defer = tools.find((tool) => tool.name === 'planbox_defer');
  assert.ok(defer);

  const value = await defer.execute(
    { title: '重启后重建索引', prompt: '从索引 42 页继续' },
    { agent: { id: 'session-xyz' } },
  );
  assert.equal(value.ok, true);
  assert.equal(store.queue()[0].sessionId, 'session-xyz');
  assert.equal(store.queue()[0].title, '重启后重建索引');
  assert.equal(store.queue()[0].origin, 'model');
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

test('planbox_resume tool reports canonical counts', async () => {
  const { ctx } = fakeHost();
  const store = tempStore();
  const tools = createToolDefinitions(ctx, store);
  const resume = tools.find((tool) => tool.name === 'planbox_resume');
  assert.ok(resume);

  const value = await resume.execute({ all: true });
  assert.equal(value.ok, true);
  assert.equal(value.resumed, 1); // 只有 s1 可续
  assert.equal(value.failed, 0);
  assert.equal(value.results.length, 1);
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

test('restart-like assistant text becomes a discovered task', async () => {
  const { ctx } = fakeHost({
    sessions: [
      {
        sessionId: 'a1',
        updatedAt: 5_000,
        blank: false,
        running: false,
        projections: { values: { title: '消息弹窗收尾' } },
      },
    ],
    events: {
      a1: [
        userEvent('有个问题，点击后没有跳转到对应标签页'),
        assistantEvent('找到原因了。宿主半需要重启 DSH 才生效；客户端半刷新页面即可。两个都做一下。'),
      ],
    },
  });
  const store = tempStore();

  const scanned = await scanCandidates(ctx, store, { refresh: true, now: 10_000 });
  assert.equal(scanned.items.length, 1);
  assert.equal(scanned.items[0].discovery, 'restart');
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
  assert.equal(prompts[0].content[0].text, '继续');
});

test('snippetAround centers the detail on the keyword segment', () => {
  const text = `${'前置说明。'.repeat(80)}宿主半需要重启 DSH 才能生效；客户端半刷新页面即可。${'后置补充。'.repeat(80)}`;
  const detail = snippetAround(text, [/重启\s*(?:DSH|dsh)\b/], 180);
  assert.match(detail, /重启 DSH/);
  assert.ok(detail.startsWith('…'), detail.slice(0, 20));
  assert.ok(detail.endsWith('…'), detail.slice(-20));
  assert.ok(detail.length <= 200, String(detail.length));

  const fallback = snippetAround('没有关键词的普通文本'.repeat(40), [/重启/], 60);
  assert.ok(fallback.endsWith('…'));
  assert.ok(!fallback.startsWith('…'));
  assert.equal(snippetAround('', [/重启/]), '');
});

test('a single resume resolves the target without a full rescan', async () => {
  let listCalls = 0;
  let eventCalls = 0;
  const { ctx, prompts } = fakeHost({
    sessions: [
      {
        sessionId: 's1',
        updatedAt: 3_000,
        blank: false,
        running: false,
        projections: { values: { title: '单条继续' } },
      },
    ],
    events: { s1: [userEvent('这个等重启后继续')] },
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
  const result = await resumeSelected(ctx, store, { ids: ['scan:s1'] });

  assert.equal(result.resumed, 1);
  assert.equal(result.failed, 0);
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].sessionId, 's1');
  assert.equal(listCalls, 1);
  assert.equal(eventCalls, 1); // 只读目标会话，不做 80 会话全扫
  assert.ok(store.dismissed().s1 > 0);
});

test('a second resume for the same session reports busy instead of reusing the first result', async () => {
  const { ctx, prompts } = fakeHost({
    sessions: [
      {
        sessionId: 'c1',
        updatedAt: 5_000,
        blank: false,
        running: false,
        projections: { values: { title: '并发会话' } },
      },
    ],
    events: { c1: [userEvent('这个等重启后继续')] },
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
  const winner = resumeSelected(ctx, store, { ids: ['scan:c1'] });
  await waitFor(() => entered === 1); // 第一条已经占住这个会话

  const loser = await resumeSelected(ctx, store, { ids: ['scan:c1'] });
  assert.equal(loser.resumed, 0);
  assert.equal(loser.failed, 1);
  assert.equal(loser.results[0].ok, false);
  assert.match(loser.results[0].error, /正在继续中/);
  assert.equal(entered, 1); // 第二条没有真的投递

  release();
  const first = await winner;
  assert.equal(first.resumed, 1);
  assert.equal(first.results[0].id, 'scan:c1');
  assert.equal(prompts.length, 1);
});

test('resuming one session does not block a different session', async () => {
  const { ctx, prompts } = fakeHost({
    sessions: [
      {
        sessionId: 'p1',
        updatedAt: 6_000,
        blank: false,
        running: false,
        projections: { values: { title: '并行一' } },
      },
      {
        sessionId: 'p2',
        updatedAt: 7_000,
        blank: false,
        running: false,
        projections: { values: { title: '并行二' } },
      },
    ],
    events: { p1: [userEvent('等重启后继续一')], p2: [userEvent('等重启后继续二')] },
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
    resumeSelected(ctx, store, { ids: ['scan:p1'] }),
    resumeSelected(ctx, store, { ids: ['scan:p2'] }),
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

test('abnormalWindowMs defaults to 7 days and honours DSH_AUTO_RESUME_ABNORMAL_DAYS', () => {
  const saved = process.env.DSH_AUTO_RESUME_ABNORMAL_DAYS;
  try {
    delete process.env.DSH_AUTO_RESUME_ABNORMAL_DAYS;
    assert.equal(abnormalWindowMs(), 7 * DAY_MS);

    process.env.DSH_AUTO_RESUME_ABNORMAL_DAYS = '3';
    assert.equal(abnormalWindowMs(), 3 * DAY_MS);

    process.env.DSH_AUTO_RESUME_ABNORMAL_DAYS = '0';
    assert.equal(abnormalWindowMs(), Number.POSITIVE_INFINITY);

    process.env.DSH_AUTO_RESUME_ABNORMAL_DAYS = '不知道';
    assert.equal(abnormalWindowMs(), 7 * DAY_MS);
  } finally {
    if (saved === undefined) delete process.env.DSH_AUTO_RESUME_ABNORMAL_DAYS;
    else process.env.DSH_AUTO_RESUME_ABNORMAL_DAYS = saved;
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
    events: { m1: [userEvent('做一半'), assistantEvent('重启后继续做第二步')] },
  });
  const store = tempStore();
  deferTask(store, { sessionId: 'm1', title: '模型登记的任务', prompt: '从第二步继续', origin: 'model' });

  const tools = createToolDefinitions(ctx, store);
  const list = tools.find((tool) => tool.name === 'planbox_list');
  const value = await list.execute({});
  assert.equal(value.count, 1);

  const text = list.output.render({}, value)[0].text;
  assert.match(text, /【发现】/);
  assert.match(text, /模型登记会话/);
  assert.doesNotMatch(text, /【手动】/);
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
  const tools = createToolDefinitions(ctx, store);
  const defer = tools.find((tool) => tool.name === 'planbox_defer');

  const value = await defer.execute(
    {
      title: '结构化续跑',
      prompt: '把 0.3.0 收尾',
      nextSteps: ['补 client 样式', '重跑两套测试'],
      filesTouched: ['dsh-planbox-dyb/client.js'],
      verifyCommand: 'node test/host.test.mjs',
      lastFailedCommand: 'node test/client.test.mjs',
    },
    { agent: { id: 's1' } },
  );
  assert.equal(value.ok, true);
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
  assert.doesNotMatch(item.suggestion, /^\[自动继续\]/);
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
  assert.ok(store.dismissed().e1 > 0); // 异常项写入忽略记录
});

test('continuedAfterTurnEnd spots a new user message after the interruption', () => {
  assert.equal(continuedAfterTurnEnd([userEvent('干活'), turnEndEvent('error')]), false);
  assert.equal(
    continuedAfterTurnEnd([userEvent('干活'), turnEndEvent('error'), userEvent('继续')]),
    true,
  );
  // 注入的上下文不算
  assert.equal(
    continuedAfterTurnEnd([
      userEvent('干活'),
      turnEndEvent('error'),
      userEvent('runtime context', { kind: 'runtime-context' }),
    ]),
    false,
  );
  // 新回合已经开始
  assert.equal(
    continuedAfterTurnEnd([userEvent('干活'), turnEndEvent('error'), turnStartEvent()]),
    false,
  );
});

test('an interrupted session that was already continued is not listed', async () => {
  const { ctx } = fakeHost({
    sessions: [
      { sessionId: 'k1', updatedAt: 20_000, running: false, projections: { values: { title: '已继续' } } },
      { sessionId: 'k2', updatedAt: 21_000, running: false, projections: { values: { title: '仍中断' } } },
    ],
    events: {
      k1: [userEvent('干活'), turnEndEvent('error'), userEvent('继续')],
      k2: [userEvent('干活'), turnEndEvent('error')],
    },
  });
  const scanned = await scanCandidates(ctx, tempStore(), { refresh: true, now: 22_000 });
  assert.deepEqual(
    scanned.items.map((item) => item.sessionId),
    ['k2'],
  );
});

test('restoring an already-continued interrupted item is skipped', async () => {
  const { ctx, prompts } = fakeHost({
    sessions: [
      { sessionId: 'k3', updatedAt: 20_000, running: false, projections: { values: { title: '已继续' } } },
    ],
    events: { k3: [userEvent('干活'), turnEndEvent('error'), userEvent('继续')] },
  });
  const store = tempStore();
  const result = await resumeSelected(ctx, store, { ids: ['abnormal:k3'] });
  assert.equal(result.resumed, 1);
  assert.equal(result.results[0].skipped, true);
  assert.equal(prompts.length, 0); // 没有重复投递
  assert.ok(store.dismissed().k3 > 0);
});

test('manual and model registrations coexist for the same session', () => {
  const store = tempStore();
  deferTask(store, { sessionId: 's1', title: '手动', prompt: 'a' });
  deferTask(store, { sessionId: 's1', title: '模型', prompt: 'b', origin: 'model' });
  assert.equal(store.queue().length, 2);
  deferTask(store, { sessionId: 's1', title: '模型2', prompt: 'c', origin: 'model' });
  assert.equal(store.queue().length, 2); // 同类只留最新
  assert.ok(store.queue().some((item) => item.title === '模型2'));
});

test('deferring records the conversation anchor', async () => {
  const { ctx } = fakeHost({
    sessions: [{ sessionId: 's1', updatedAt: 5_000, running: false, projections: { values: { title: '锚点' } } }],
    events: { s1: [userEvent('做一半'), turnStartEvent(), assistantEvent('继续做第二步')] },
  });
  const store = tempStore();
  const tools = createToolDefinitions(ctx, store);
  const defer = tools.find((tool) => tool.name === 'planbox_defer');
  const value = await defer.execute({ title: '锚点任务', prompt: '继续' }, { agent: { id: 's1' } });
  assert.equal(value.ok, true);

  const entry = store.queue().find((item) => item.id === value.id);
  assert.ok(entry.anchor, 'anchor recorded');
  assert.equal(entry.anchor.turn, 2);
  assert.ok(entry.anchor.seq > 0);
});

test('the pending route serves the cached scan first', async () => {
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
  const handler = routes.get('/api/planbox/pending');
  const request = (query) => new Request(`http://localhost/api/planbox/pending${query}`);

  const warm = await (await handler.fetch(request('?refresh=1'))).json();
  assert.equal(warm.cached, undefined);
  const cached = await (await handler.fetch(request(''))).json();
  assert.equal(cached.cached, true);
  assert.equal(cached.scannedAt, warm.scannedAt);
});

test('restartHintIn matches either order and skips 不需要', () => {
  assert.equal(restartHintIn('宿主半需要重启 DSH 才生效'), true);
  assert.equal(restartHintIn('重启 DSH 需要重新加载客户端'), true);
  assert.equal(restartHintIn('这里不需要重启'), false);
  assert.equal(restartHintIn('重启之后再说，不需要等待'), false);
  assert.equal(restartHintIn(`重启${'x'.repeat(10)}需要`), true); // 默认间隔 10
  assert.equal(restartHintIn(`重启${'x'.repeat(12)}需要`), false);
  assert.equal(restartHintIn(`重启${'x'.repeat(12)}需要`, 12), true);
});

test('manual registrations keep one row per turn, discovered one per session', () => {
  const store = tempStore();
  const turnAnchor = (turn) => ({ turn, seq: turn * 10, at: 1, messageId: `m${turn}` });

  deferTask(store, { sessionId: 's1', title: '第2轮', prompt: 'a', anchor: turnAnchor(2) });
  deferTask(store, { sessionId: 's1', title: '第3轮', prompt: 'b', anchor: turnAnchor(3) });
  assert.equal(store.queue().length, 2); // 不同回合各保留一条

  deferTask(store, { sessionId: 's1', title: '第3轮-新', prompt: 'c', anchor: turnAnchor(3) });
  assert.equal(store.queue().length, 2); // 同回合只留最新
  assert.ok(store.queue().some((item) => item.title === '第3轮-新'));

  deferTask(store, { sessionId: 's2', title: '发现1', prompt: 'd', origin: 'model', anchor: turnAnchor(1) });
  deferTask(store, { sessionId: 's2', title: '发现2', prompt: 'e', origin: 'model', anchor: turnAnchor(5) });
  assert.equal(store.queue().filter((item) => item.sessionId === 's2').length, 1);
  assert.equal(store.queue().find((item) => item.sessionId === 's2').title, '发现2');
});

test('kindOf and turnOf classify task records', () => {
  assert.equal(kindOf({ source: 'queue', origin: 'manual' }), 'manual');
  assert.equal(kindOf({ source: 'queue', origin: 'model' }), 'discovered');
  assert.equal(kindOf({ source: 'scan' }), 'discovered');
  assert.equal(kindOf({ source: 'abnormal' }), 'interrupted');
  assert.equal(turnOf({ anchor: { turn: 4 } }), 4);
  assert.equal(turnOf({ anchor: null }), 0);
  assert.equal(turnOf({}), 0);
});

test('anchorOf takes the turn from step events when turn/start is outside the window', () => {
  const records = [
    userEvent('继续'),
    {
      type: 'event',
      event: { type: 'step/start', seq: 7, time: 1_000, data: { turn: 12, step: 1 } },
    },
    assistantEvent('做完了'),
  ];
  const anchor = anchorOf(records);
  assert.equal(anchor.turn, 12);
  assert.ok(anchor.seq > 0);
});

test('restart hints skip backwards-looking wording', () => {
  assert.equal(restartHintIn('重启之前需要先备份'), false);
  assert.equal(restartHintIn('重启以后可能需要重新登录'), false);
  assert.equal(restartHintIn('重启之后需要重新加载'), true);
  assert.equal(restartHintIn('重启完继续做下一步'), false); // 不是「需要」句式
});

test('an unfinished turn is not treated as continued', () => {
  // 真实顺序：turn/start 之后才是这条用户消息
  const records = [turnStartEvent(), userEvent('干活'), assistantEvent('做到一半')];
  assert.equal(continuedAfterTurnEnd(records), false);
});

test('an unfinished turn still shows up as abnormally interrupted', async () => {
  const { ctx } = fakeHost({
    sessions: [
      { sessionId: 'u1', updatedAt: 30_000, running: false, projections: { values: { title: '未收尾' } } },
    ],
    events: { u1: [turnStartEvent(), userEvent('干活'), assistantEvent('做到一半')] },
  });
  const scanned = await scanCandidates(ctx, tempStore(), { refresh: true, now: 31_000 });
  assert.deepEqual(
    scanned.items.map((item) => item.sessionId),
    ['u1'],
  );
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
  const resume = tools.find((tool) => tool.name === 'planbox_resume');
  await assert.rejects(() => resume.execute({}), /planbox_list|all: true/);
});
