import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { afterEach } from 'node:test';

// 在 DSH 里跑测试时会继承 Desktop 的环境变量，会让宿主判定把用例带偏，先清干净。
process.env.DSH_PLANBOX_WAKE_WINDOW = '0';
for (const key of ['DSH_DESKTOP_PROFILE', 'DSH_INSTALL_DIR', 'DSH_NODE_EXECUTABLE']) {
  delete process.env[key];
}
// 提问 scope 由各用例显式指定；外部 shell 若导出该变量，不应影响默认 root 的断言。
delete process.env.DSH_PLANBOX_QUESTION_SCOPE;
// 生命周期测试同样禁止真实 relaunch，避免测试运行器被当成 DSH 重启目标。
process.env.DSH_PLANBOX_DISABLE_RELAUNCH = '1';

import {
  AUTO_MESSAGE_MARKER,
  autoEligible,
  autoResumeOnBoot,
  autoRestartTick,
  cancelCountdownForActivity,
  createStore,
  disposeAutoRestartState,
  filterUnchangedAnchors,
  pendingFingerprint,
  releaseAckOnEnable,
  rememberRestartBudgetSeq,
  registerRoutes,
} from '../index.js';
import { countdownQuestionBridge } from '../src/countdown-question.js';

// auto-run.json 是自动继续的唯一持久状态；测试直接读文件核对，避免依赖内部函数。
const AUTO_RUN_FILE = 'auto-run.json';
const AUTO_SILENCE_MS = 60 * 1000;

afterEach(() => {
  disposeAutoRestartState();
});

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
  const dir = makeTempDir('dsh-planbox-auto-');
  return createStore({ dataDir: dir });
}

function autoPath(store) {
  return path.join(store.dataDir, AUTO_RUN_FILE);
}

function readAuto(store) {
  if (!fs.existsSync(autoPath(store))) return null;
  return JSON.parse(fs.readFileSync(autoPath(store), 'utf8'));
}

function seedAuto(store, value) {
  fs.writeFileSync(autoPath(store), JSON.stringify(value), 'utf8');
}

function fakeCtx(sessions = []) {
  return {
    sessionController: {
      async list() {
        return { items: sessions };
      },
      async search() {
        return { items: [], hasMore: false };
      },
      async events() {
        return { records: [], hasMore: false };
      },
      async prompt() {
        return { accepted: true };
      },
    },
  };
}

function testRoutes(ctx, store) {
  const routes = new Map();
  registerRoutes(ctx, store, {
    fetch: {
      register(spec) {
        routes.set(spec.path, spec);
        return () => {};
      },
    },
  });
  return routes;
}

async function pendingPayload(ctx, store) {
  const routes = testRoutes(ctx, store);
  const handler = routes.get('/api/planbox/pending');
  const response = await handler.fetch(new Request('http://localhost/api/planbox/pending'));
  return response.json();
}

async function postJson(routes, routePath, body) {
  const handler = routes.get(routePath);
  const response = await handler.fetch(
    new Request(`http://localhost${routePath}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
  return response.json();
}

async function withSupervisor(enabled, fn) {
  const previous = process.env.DSH_PLANBOX_SUPERVISOR;
  if (enabled) process.env.DSH_PLANBOX_SUPERVISOR = '1';
  else delete process.env.DSH_PLANBOX_SUPERVISOR;
  try {
    return await fn();
  } finally {
    if (previous === undefined) delete process.env.DSH_PLANBOX_SUPERVISOR;
    else process.env.DSH_PLANBOX_SUPERVISOR = previous;
  }
}

function restartOptions(items, extra = {}) {
  return {
    now: 10_000_000,
    listed: { items: [{ sessionId: 'idle', running: false, updatedAt: 1 }] },
    pending: { items },
    resumable: items,
    noticeMs: 0,
    exit: () => {},
    // 测试绝不能拉起真实重启器：它会写真实 HOME，并用测试 argv 重跑整套用例。
    spawnRelaunch: () => true,
    ...extra,
  };
}

function okResume() {
  return async (_ctx, _store, options) => ({
    resumed: options.ids.length,
    failed: 0,
    results: options.ids.map((id) => ({ id, ok: true })),
  });
}

// ---------------------------------------------------------------------------
// 1. 启动自动续跑
// ---------------------------------------------------------------------------

test('boot auto-resume runs once per bootId and again for a new boot', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [{ id: 'scan:one', sessionId: 'one', source: 'scan', updatedAt: 1 }];
  let calls = 0;
  const resume = async () => {
    calls += 1;
    return { resumed: 1, failed: 0, results: [{ id: 'scan:one', ok: true }] };
  };
  const options = {
    listed: { items: [] },
    pending: { items },
    resumable: items,
    resume,
  };

  const first = await autoResumeOnBoot({}, store, { ...options, bootId: 'boot-A' });
  assert.deepEqual(first, { resumed: 1, failed: 0, items: 1 });
  assert.equal(readAuto(store).bootId, 'boot-A');
  assert.equal(calls, 1);

  const sameBoot = await autoResumeOnBoot({}, store, { ...options, bootId: 'boot-A' });
  assert.equal(sameBoot.skipped, 'already-ran');
  assert.equal(calls, 1, '同一 bootId 不能再次续跑');

  const nextBoot = await autoResumeOnBoot({}, store, { ...options, bootId: 'boot-B' });
  assert.deepEqual(nextBoot, { resumed: 1, failed: 0, items: 1 });
  assert.equal(calls, 2);
  assert.equal(readAuto(store).bootId, 'boot-B');
});

test('boot auto-resume skips disabled and conflicting setups without writing state', async () => {
  const disabledStore = tempStore();
  const wouldResume = async () => {
    throw new Error('disabled 时不应续跑');
  };
  const disabled = await autoResumeOnBoot({}, disabledStore, {
    bootId: 'boot-off',
    listed: { items: [] },
    pending: { items: [{ id: 'scan:a', updatedAt: 1 }] },
    resume: wouldResume,
  });
  assert.equal(disabled.skipped, 'disabled');
  assert.equal(fs.existsSync(autoPath(disabledStore)), false);

  const disabledTick = await autoRestartTick({}, disabledStore, { now: 10_000_000 });
  assert.equal(disabledTick.action, 'disabled');
  assert.equal(fs.existsSync(autoPath(disabledStore)), false);

  const conflictStore = tempStore();
  conflictStore.saveConfig({ autoResume: true });
  conflictStore.conflictPlugins = ['dsh-auto-resume'];
  const conflict = await autoResumeOnBoot({}, conflictStore, {
    bootId: 'boot-conflict',
    listed: { items: [] },
    pending: { items: [{ id: 'scan:a', updatedAt: 1 }] },
    resume: wouldResume,
  });
  assert.equal(conflict.skipped, 'conflict');
  assert.deepEqual(conflict.plugins, ['dsh-auto-resume']);
  assert.equal(fs.existsSync(autoPath(conflictStore)), false);
});

test('a boot with no sessions stays retryable for the same bootId', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [{ id: 'scan:late', sessionId: 'late', source: 'scan', updatedAt: 4 }];
  let resumed = 0;

  const first = await autoResumeOnBoot({}, store, {
    bootId: 'boot-slow',
    listed: null,
    pending: { items },
    resume: async () => {
      throw new Error('找不到会话时不应续跑');
    },
  });
  assert.equal(first.skipped, 'no-sessions');
  const waiting = readAuto(store);
  assert.equal(waiting.status, 'no-sessions');
  assert.equal(waiting.bootId, '', '未拿到会话时不能写 bootId，否则同一进程再也不会重试');
  assert.ok(Number(waiting.ranAt) > 0);

  const retry = await autoResumeOnBoot({}, store, {
    bootId: 'boot-slow',
    listed: { items: [] },
    pending: { items },
    resumable: items,
    resume: async () => {
      resumed += 1;
      return { resumed: 1, failed: 0, results: [{ id: 'scan:late', ok: true }] };
    },
  });
  assert.deepEqual(retry, { resumed: 1, failed: 0, items: 1 });
  assert.equal(resumed, 1);
  assert.equal(readAuto(store).bootId, 'boot-slow');
  assert.equal(readAuto(store).status, 'done');
});

test('concurrent boot calls share one execution for the same bootId', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const item = { id: 'scan:concurrent', sessionId: 'concurrent', source: 'scan', updatedAt: 1 };
  let resumeCalls = 0;
  const options = {
    bootId: 'same-boot',
    pending: { items: [item] },
    resumable: [item],
    resume: async (_ctx, _store, input) => {
      resumeCalls += 1;
      return { resumed: input.ids.length, failed: 0, results: input.ids.map((id) => ({ id, ok: true })) };
    },
  };
  const ctx = fakeCtx([]);
  const [first, second] = await Promise.all([
    autoResumeOnBoot(ctx, store, options),
    autoResumeOnBoot(ctx, store, options),
  ]);
  assert.equal(resumeCalls, 1);
  assert.deepEqual(first, second);
});

test('boot auto-resume treats an empty pending list as done without resuming', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const result = await autoResumeOnBoot({}, store, {
    bootId: 'boot-empty',
    listed: { items: [] },
    pending: { items: [] },
    resume: async () => {
      throw new Error('空列表不应调用续跑');
    },
  });
  assert.deepEqual(result, { resumed: 0, failed: 0, items: 0 });
  const state = readAuto(store);
  assert.equal(state.bootId, 'boot-empty');
  assert.equal(state.status, 'empty');
  assert.equal(state.fingerprint, '');
});

// ---------------------------------------------------------------------------
// 2. 空闲重启决策
// ---------------------------------------------------------------------------

test('idle restart requires resumable tasks and settles advanced siblings', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const safe = { id: 'scan:safe', sessionId: 'safe', source: 'scan', updatedAt: 5 };
  const advanced = { id: 'scan:advanced', sessionId: 'advanced', source: 'scan', updatedAt: 6 };
  const exits = [];

  const result = await withSupervisor(true, () =>
    autoRestartTick({}, store, {
      now: 10_000_000,
      listed: { items: [{ sessionId: 'idle', running: false, updatedAt: 1 }] },
      pending: { items: [safe, advanced] },
      resumable: [safe],
      noticeMs: 0,
      exit: (code) => exits.push(code),
    }),
  );

  assert.equal(result.action, 'restart-supervisor');
  assert.deepEqual(exits, [75]);
  assert.equal(store.dismissed().advanced, 6);
  assert.equal(store.dismissed().safe, undefined);
  const state = readAuto(store);
  assert.equal(state.pendingFingerprint, pendingFingerprint([safe]));
  assert.notEqual(state.restartBlocked, true);
});

test('idle restart honours the exact one-minute cooldown before listing sessions', async () => {
  const now = 10_000_000;
  const items = [{ id: 'scan:silent', sessionId: 'silent', source: 'scan', updatedAt: 5 }];

  const quietStore = tempStore();
  quietStore.saveConfig({ autoResume: true });
  seedAuto(quietStore, { lastResumedAt: now - AUTO_SILENCE_MS + 1 });
  let listCalls = 0;
  const quiet = await autoRestartTick(
    {
      sessionController: {
        async list() {
          listCalls += 1;
          return { items: [] };
        },
      },
    },
    quietStore,
    { now, exit: () => {} },
  );
  assert.equal(quiet.action, 'silence');
  assert.equal(listCalls, 0, '静默期内不应读取会话列表');

  const elapsedStore = tempStore();
  elapsedStore.saveConfig({ autoResume: true });
  seedAuto(elapsedStore, { lastResumedAt: now - AUTO_SILENCE_MS });
  const exits = [];
  const elapsed = await withSupervisor(true, () =>
    autoRestartTick(
      {},
      elapsedStore,
      restartOptions(items, { now, exit: (code) => exits.push(code) }),
    ),
  );
  assert.equal(elapsed.action, 'restart-supervisor', '刚好满 1 分钟应允许重启');
  assert.deepEqual(exits, [75]);
});

test('cooldown is bypassed when a newer real user message arrived after the auto-resume', async () => {
  const now = 10_000_000;
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  seedAuto(store, {
    lastResumedAt: now - 10_000,
    lastResumeUserSeq: 50,
    restartBudgetUserSeq: 50,
    restartBudgetUsed: true,
  });
  store.scanCache = {
    at: now,
    value: {
      items: [
        {
          id: 'scan:new-user-activity',
          source: 'scan',
          sessionId: 's-new',
          userSeq: 51,
          updatedAt: 5,
          triggerSource: 'assistant',
        },
      ],
    },
  };
  let listCalls = 0;
  const result = await autoRestartTick(
    {
      sessionController: {
        async list() {
          listCalls += 1;
          return { items: [] };
        },
      },
    },
    store,
    { now, exit: () => {} },
  );
  assert.notEqual(result.action, 'silence', '续跑后出现更新的真人消息时不应继续冷却');
  assert.ok(listCalls > 0, '越过冷却去读取会话列表');
});

test('the failure attempt cap blocks only a matching failed batch', async () => {
  const now = 10_000_000;
  const items = [{ id: 'scan:capped', sessionId: 'capped', source: 'scan', updatedAt: 5 }];
  const fingerprint = pendingFingerprint(items);

  async function decide(seed, extra = {}) {
    const store = tempStore();
    store.saveConfig({ autoResume: true });
    seedAuto(store, seed);
    const exits = [];
    const result = await withSupervisor(true, () =>
      autoRestartTick(
        {},
        store,
        restartOptions(items, { now, exit: (code) => exits.push(code), ...extra }),
      ),
    );
    return { result, exits, state: readAuto(store) };
  }

  const firstAttempt = await decide({
    attempts: 1,
    lastFailure: { at: 1, fingerprint, items: [{ id: 'scan:capped', error: 'boom' }] },
  });
  assert.equal(firstAttempt.result.action, 'restart-supervisor');
  assert.deepEqual(firstAttempt.exits, [75]);

  const capped = await decide({
    attempts: 2,
    lastFailure: { at: 1, fingerprint, items: [{ id: 'scan:capped', error: 'boom' }] },
  });
  assert.equal(capped.result.action, 'failed-limit');
  assert.deepEqual(capped.exits, []);
  assert.equal(capped.state.attempts, 2);
  assert.equal(capped.state.pendingFingerprint, undefined);

  const otherBatch = await decide({
    attempts: 2,
    lastFailure: { at: 1, fingerprint: 'another-batch', items: [] },
  });
  assert.equal(otherBatch.result.action, 'restart-supervisor', '失败次数按批次记录，不能跨批次封顶');
  assert.deepEqual(otherBatch.exits, [75]);
});

test('supervisor mode exits 75 without spawning while builtin mode spawns and exits 0', async () => {
  const items = [{ id: 'scan:path', sessionId: 'path', source: 'scan', updatedAt: 7 }];
  let spawnCalls = 0;

  const supervisorStore = tempStore();
  supervisorStore.saveConfig({ autoResume: true });
  const supervisorExits = [];
  const supervisor = await withSupervisor(true, () =>
    autoRestartTick({}, supervisorStore, {
      ...restartOptions(items, { exit: (code) => supervisorExits.push(code) }),
      spawnRelaunch: () => {
        spawnCalls += 1;
        throw new Error('supervisor 模式不应拉内置重启器');
      },
    }),
  );
  assert.equal(supervisor.action, 'restart-supervisor');
  assert.deepEqual(supervisorExits, [75]);
  assert.equal(spawnCalls, 0);

  const builtinStore = tempStore();
  builtinStore.saveConfig({ autoResume: true });
  const builtinExits = [];
  const builtin = await withSupervisor(false, () =>
    autoRestartTick({}, builtinStore, {
      ...restartOptions(items, { exit: (code) => builtinExits.push(code) }),
      spawnRelaunch: () => {
        spawnCalls += 1;
        return true;
      },
    }),
  );
  assert.equal(builtin.action, 'restart-builtin');
  assert.deepEqual(builtinExits, [0]);
  assert.equal(spawnCalls, 1);
  const state = readAuto(builtinStore);
  assert.equal(state.pendingFingerprint, pendingFingerprint(items));
  assert.equal(state.attemptFingerprint, pendingFingerprint(items));
});







test('restart announcements skip abnormal sessions', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [
    { id: 'scan:a', source: 'scan', sessionId: 's-scan', updatedAt: 1 },
    { id: 'abnormal:b', source: 'abnormal', sessionId: 's-abn', updatedAt: 1 },
  ];
  const prompted = [];
  const ctx = {
    sessionController: {
      prompt: async (request) => {
        prompted.push(request.sessionId);
      },
    },
  };
  const result = await autoRestartTick(ctx, store, restartOptions(items, { exit: () => {} }));
  assert.equal(result.action, 'restart-builtin');
  assert.deepEqual(prompted, ['s-scan'], '中断会话不能收到「重启中」，否则会覆盖中断尾巴');
});

test('a restart announces 重启中 in the target session before exiting', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [{ id: 'scan:notice', source: 'scan', sessionId: 's-notice', updatedAt: 1 }];
  const sent = [];
  const exits = [];
  const ctx = {
    sessionController: {
      events: async () => ({
        records: [
          { type: 'event', event: { seq: 1, type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '允许重启' }] } } },
          { type: 'event', event: { seq: 2, type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } } },
        ],
      }),
      prompt: async (request) => {
        sent.push(request.content[0].text);
      },
    },
  };

  const result = await autoRestartTick(
    ctx,
    store,
    restartOptions(items, { exit: (code) => exits.push(code), spawnRelaunch: () => true }),
  );

  assert.equal(result.action, 'restart-builtin');
  assert.equal(sent.length, 1);
  assert.ok(sent[0].startsWith('[PlanBox] 重启中 / restarting'), '重启前应先在会话里留一句');
  assert.ok(sent[0].endsWith(AUTO_MESSAGE_MARKER), '插件代发消息要带不可见标记');
  assert.deepEqual(exits, [0]);
});

test('userSeq-less assistant discovery can release the budget via session events fallback', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  let eventReads = 0;
  const base = {
    id: 'scan:fallback',
    source: 'scan',
    sessionId: 'fallback',
    updatedAt: 1,
    triggerSource: 'assistant',
    userSeq: 0,
  };
  const run = (items, now, ctx = {}) =>
    autoRestartTick(ctx, store, {
      now,
      listed: { items: [{ sessionId: 'fallback', running: false, updatedAt: 1 }] },
      pending: { items },
      resumable: items,
      noticeMs: 60_000,
      exit: () => {},
    });
  const first = await run([{ ...base, userSeq: 10 }], 10_000_000);
  assert.equal(first.action, 'countdown');
  assert.equal(cancelCountdownForActivity(store), true);
  assert.equal((await run([base], 10_000_100)).action, 'user-limit', '事件不可用且没有 userSeq 时仍挡住');
  const ctx = {
    sessionController: {
      events: async () => {
        eventReads += 1;
        return {
          records: [
            {
              type: 'event',
              event: {
                seq: 11,
                type: 'user/message',
                 time: 10_000_100,
                data: { source: { kind: 'user' }, content: [{ type: 'text', text: '我再说一句' }] },
              },
            },
          ],
        };
      },
    },
  };
  const again = await run([base], 10_000_200, ctx);
  assert.equal(again.action, 'countdown', '会话尾部出现更新的真实用户 seq 时，额度兜底释放');
  assert.equal(readAuto(store).restartBudgetUserSeq, 11, '占用额度时记住兜底读到的 seq');
  assert.equal(cancelCountdownForActivity(store), true);
  const blocked = await run([base], 10_000_300, ctx);
  assert.equal(blocked.action, 'user-limit', '同一句发言不会再次释放额度');
  assert.equal(eventReads, 1, '15 秒内不重复读取会话尾部（兜底读取已节流）');
});

test('chatNotice=false keeps countdown and restart silent in chat', async () => {
  const sent = [];
  const ctx = {
    get(name) {
      if (name === 'agents') return { get: (sessionId) => (sessionId === 's-quiet' ? { id: sessionId } : undefined) };
      if (name === 'userQuestions') return { ask: () => new Promise(() => {}) };
      return undefined;
    },
    sessionController: {
      prompt: async (request) => {
        sent.push(request.content[0].text);
      },
      events: async () => ({
        records: [
          { type: 'event', event: { seq: 1, type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '允许重启' }] } } },
          { type: 'event', event: { seq: 2, type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } } },
        ],
      }),
      list: async () => ({ items: [] }),
    },
  };
  const items = [{ id: 'scan:quiet', source: 'scan', sessionId: 's-quiet', updatedAt: 1 }];

  const countdownStore = tempStore();
  countdownStore.saveConfig({ autoResume: true, chatNotice: false });
  const counted = await autoRestartTick(ctx, countdownStore, restartOptions(items, { noticeMs: 60_000 }));
  assert.equal(counted.action, 'countdown', '静默模式倒计时照常建立');
  assert.equal(Number(readAuto(countdownStore).restartAt ?? 0) > 0, true, '倒计时仍写入状态给页面弹窗');
  assert.deepEqual(sent, [], '静默模式倒计时不往会话发提示');

  const restartStore = tempStore();
  restartStore.saveConfig({ autoResume: true, chatNotice: false });
  const exits = [];
  const result = await autoRestartTick(
    ctx,
    restartStore,
    restartOptions(items, { exit: (code) => exits.push(code), spawnRelaunch: () => true }),
  );
  assert.equal(result.action, 'restart-builtin');
  assert.deepEqual(sent, [], '静默模式重启前不发「重启中」提示');
  assert.deepEqual(exits, [0]);
});

test('chatNotice=false keeps the local card and emits one host question for external channels', async () => {
  countdownQuestionBridge.reset();
  const items = [{ id: 'scan:card', source: 'scan', sessionId: 's-card', updatedAt: 1 }];
  const sent = [];
  let asked = 0;
  const askRequests = [];
  const ctx = {
    get(name) {
      if (name === 'agents') return { get: (id) => (id === 's-card' ? { id } : undefined) };
      if (name === 'userQuestions') {
        return {
          ask: (request) => {
            asked += 1;
            askRequests.push(request);
            return new Promise(() => {});
          },
        };
      }
      return undefined;
    },
    sessionController: {
      prompt: async (request) => {
        sent.push(request.content[0].text);
      },
    },
  };
  const store = tempStore();
  store.saveConfig({ autoResume: true, chatNotice: false });
  const result = await autoRestartTick(ctx, store, restartOptions(items, { noticeMs: 60_000 }));
  assert.equal(result.action, 'countdown');
  const state = readAuto(store);
  assert.ok(state.restartAt > 0, '倒计时状态留给页面渲染仿审批卡');
  assert.equal(asked, 1, '静默模式额外发一个宿主提问供 console-hm 等外部通道使用');
  const request = askRequests[0];
  assert.equal('agent' in request, false, '默认 root scope 提问不带 agent，console-hm 的 root 监听才收得到');
  assert.equal(request.sessionId, 's-card', 'sessionId 供 console-hm 关联会话标题');
  assert.equal(request.questions.length, 1);
  assert.equal(request.questions[0].id, 'planbox-countdown-restart');
  assert.match(request.questions[0].question, /将在 60 秒后自动重启 DSH（1 条待续任务）/);
  assert.deepEqual(request.questions[0].options.map((option) => option.label), ['是', '否']);
  assert.equal(request.questions[0].multiSelect, false);
  assert.ok(request.signal instanceof AbortSignal, '宿主提问带可撤销的信号');
  assert.deepEqual(sent, [], '静默模式不发会话提示');
  assert.equal(cancelCountdownForActivity(store), true, '取消倒计时会清理状态');
  assert.equal(request.signal.aborted, true, '取消倒计时会 abort 宿主提问');
});

test('host question prefers the newest live session and pairs agent with its sessionId', async () => {
  countdownQuestionBridge.reset();
  const previousScope = process.env.DSH_PLANBOX_QUESTION_SCOPE;
  process.env.DSH_PLANBOX_QUESTION_SCOPE = 'agent';
  try {
    const items = [
      { id: 'scan:old', source: 'scan', sessionId: 's-old', updatedAt: 1, userSeq: 1 },
      { id: 'scan:new', source: 'scan', sessionId: 's-new', updatedAt: 2, userSeq: 2 },
    ];
    const requests = [];
    const ctx = {
      get(name) {
        if (name === 'agents') return { get: (id) => ({ id }) };
        if (name === 'userQuestions') {
          return {
            ask: (request) => {
              requests.push(request);
              return new Promise(() => {});
            },
          };
        }
        return undefined;
      },
      sessionController: { prompt: async () => {} },
    };
    const store = tempStore();
    store.saveConfig({ autoResume: true, chatNotice: false });
    const result = await autoRestartTick(ctx, store, restartOptions(items, { noticeMs: 60_000 }));
    assert.equal(result.action, 'countdown');
    assert.equal(requests.length, 1);
    assert.equal(requests[0].agent?.id, 's-new', '应选择最近的待续会话 agent，避免把卡发到旧会话');
    assert.equal(requests[0].sessionId, 's-new', 'sessionId 必须与所选 agent 来自同一项');
    assert.equal(cancelCountdownForActivity(store), true);
  } finally {
    if (previousScope === undefined) delete process.env.DSH_PLANBOX_QUESTION_SCOPE;
    else process.env.DSH_PLANBOX_QUESTION_SCOPE = previousScope;
    countdownQuestionBridge.reset();
  }
});

test('root-scope countdown question omits the agent but keeps the target sessionId', async () => {
  countdownQuestionBridge.reset();
  const previous = process.env.DSH_PLANBOX_QUESTION_SCOPE;
  process.env.DSH_PLANBOX_QUESTION_SCOPE = 'root';
  try {
    const requests = [];
    const ctx = {
      get(name) {
        if (name === 'agents') return { get: (id) => ({ id }) };
        if (name === 'userQuestions') {
          return {
            ask: (request) => {
              requests.push(request);
              return new Promise(() => {});
            },
          };
        }
        return undefined;
      },
      sessionController: { prompt: async () => {} },
    };
    const store = tempStore();
    store.saveConfig({ autoResume: true, chatNotice: false });
    const items = [{ id: 'scan:root', source: 'scan', sessionId: 's-root', updatedAt: 1, userSeq: 1 }];
    const result = await autoRestartTick(ctx, store, restartOptions(items, { noticeMs: 60_000 }));
    assert.equal(result.action, 'countdown');
    assert.equal(requests.length, 1);
    assert.equal('agent' in requests[0], false, 'root scope 请求不能携带 agent');
    assert.equal(requests[0].sessionId, 's-root', 'sessionId 仍保留，供 console-hm 关联会话');
    assert.equal(cancelCountdownForActivity(store), true);
  } finally {
    if (previous === undefined) delete process.env.DSH_PLANBOX_QUESTION_SCOPE;
    else process.env.DSH_PLANBOX_QUESTION_SCOPE = previous;
    countdownQuestionBridge.reset();
  }
});

test('a host-question "否" answer cancels the armed countdown batch', async () => {
  countdownQuestionBridge.reset();
  let answer = null;
  const ctx = {
    get(name) {
      if (name === 'agents') {
        return { get: (sessionId) => (sessionId === 's-phone' ? { id: sessionId } : undefined) };
      }
      if (name === 'userQuestions') {
        return {
          ask: () =>
            new Promise((resolve) => {
              answer = resolve;
            }),
        };
      }
      return undefined;
    },
  };
  const store = tempStore();
  store.saveConfig({ autoResume: true, chatNotice: false });
  const items = [{ id: 'scan:phone-cancel', source: 'scan', sessionId: 's-phone', updatedAt: 1, userSeq: 7 }];
  const counted = await autoRestartTick(ctx, store, restartOptions(items, { noticeMs: 60_000 }));
  assert.equal(counted.action, 'countdown');
  const armed = readAuto(store);
  assert.ok(armed.restartAt > 0);
  assert.equal(typeof answer, 'function', '宿主提问已发出');

  store.scanCache = {
    at: Date.now(),
    value: { items: [...items], scannedAt: Date.now() },
  };
  const epochBefore = Number(store.scanEpoch ?? 0);
  answer({ answers: [{ id: 'planbox-countdown-restart', selected: ['否'] }] });
  await new Promise((resolve) => setImmediate(resolve));
  const cleared = readAuto(store);
  assert.equal(cleared.restartAt, 0, '手机点「否」会撤掉倒计时');
  assert.equal(cleared.requestedFingerprint, '');
  assert.deepEqual(cleared.restartItems, []);
  assert.equal(cleared.ackFingerprint, armed.requestedFingerprint, '同一批任务记入 ack，避免立刻再起倒计时');
  assert.equal(store.scanConsumed()['s-phone'], 7, '手机取消后旧触发项必须结算，避免压住后续助手触发');
  assert.equal(store.scanCache, null, '取消后扫描缓存必须失效，不能继续返回已取消的旧项');
  assert.ok(Number(store.scanEpoch ?? 0) > epochBefore, '取消后扫描代际递增，旧结果不再被复用');
  countdownQuestionBridge.reset();
});

test('chatNotice=false skips the host question when no live agent is available', async () => {
  countdownQuestionBridge.reset();
  let asked = 0;
  const ctx = {
    get(name) {
      if (name === 'userQuestions') {
        return {
          ask: () => {
            asked += 1;
            return new Promise(() => {});
          },
        };
      }
      return undefined;
    },
    sessionController: { prompt: async () => {} },
  };
  const store = tempStore();
  store.saveConfig({ autoResume: true, chatNotice: false });
  const items = [{ id: 'scan:no-agent', source: 'scan', sessionId: 's-offline', updatedAt: 1 }];
  const counted = await autoRestartTick(ctx, store, restartOptions(items, { noticeMs: 60_000 }));
  assert.equal(counted.action, 'countdown');
  assert.equal(asked, 0, '没有在线会话 agent 时不发宿主提问（避免手机收到无会话归属的卡）');
  assert.equal(cancelCountdownForActivity(store), true);
  countdownQuestionBridge.reset();
});

test('default chatNotice mode still sends the countdown notice in chat', async () => {
  const sent = [];
  let asked = 0;
  const ctx = {
    get(name) {
      if (name === 'userQuestions') {
        return {
          ask: () => {
            asked += 1;
            return new Promise(() => {});
          },
        };
      }
      return undefined;
    },
    sessionController: {
      prompt: async (request) => {
        sent.push(request.content[0].text);
      },
    },
  };
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [{ id: 'scan:notice', source: 'scan', sessionId: 's-notice', updatedAt: 1 }];
  const result = await autoRestartTick(ctx, store, restartOptions(items, { noticeMs: 60_000 }));
  assert.equal(result.action, 'countdown');
  assert.equal(sent.length, 1, '默认模式仍发一条会话倒计时提示');
  assert.match(sent[0], /将在 1 分钟后自动重启 DSH/);
  assert.equal(asked, 0, '默认模式不走提问卡');
});

test('auto restart uses a one-shot budget per user message', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [{ id: 'scan:budget', source: 'scan', sessionId: 'budget', updatedAt: 1 }];
  const options = {
    now: 10_000_000,
    listed: { items: [{ sessionId: 'budget', running: false, updatedAt: 1 }] },
    pending: { items },
    resumable: items,
    noticeMs: 60_000,
    exit: () => {},
  };

  const first = await autoRestartTick({}, store, options);
  assert.equal(first.action, 'countdown');
  assert.equal(readAuto(store).restartBudgetUsed, true, '起倒计时即占用本轮额度');

  // 倒计时被用户叫停：本轮额度不退款，restartItems 保留，等下一次新的真人发言再判断。
  assert.equal(cancelCountdownForActivity(store), true);
  const blocked = await autoRestartTick({}, store, options);
  assert.equal(blocked.action, 'user-limit');
  const afterCancel = readAuto(store);
  assert.ok(
    Array.isArray(afterCancel.restartItems) && afterCancel.restartItems.length > 0,
    '叫停不应清掉 restartItems',
  );
});

test('a newer real user message refreshes the budget without session events', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const base = { id: 'scan:seq1', source: 'scan', sessionId: 'seqs', updatedAt: 1, userSeq: 10 };
  const run = (items, now) =>
    autoRestartTick({}, store, {
      now,
      listed: { items: [{ sessionId: 'seqs', running: false, updatedAt: 1 }] },
      pending: { items },
      resumable: items,
      noticeMs: 60_000,
      exit: () => {},
    });

  const first = await run([base], 10_000_000);
  assert.equal(first.action, 'countdown');
  assert.equal(readAuto(store).restartBudgetUserSeq, 10, '占用额度时记住当时的真人消息 seq');
  assert.equal(cancelCountdownForActivity(store), true);

  // 同一轮：seq 没前进，仍然被额度挡住（防止同一句触发反复重启）。
  const blocked = await run([base], 10_000_100);
  assert.equal(blocked.action, 'user-limit');

  // 用户又说了一句：seq 前进，额度自动刷新，全程不依赖 session/event。
  const next = { ...base, id: 'scan:seq2', userSeq: 11 };
  const again = await run([next], 10_000_200);
  assert.equal(again.action, 'countdown', 'seq 前进后额度应自动刷新');
});

test('a lower-seq real user message in another session releases the old budget', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  seedAuto(store, {
    restartBudgetUsed: true,
    restartBudgetUserSeq: 38994,
    restartBudgetAt: 10_000_000,
  });
  const item = {
    id: 'scan:cross-session',
    source: 'scan',
    sessionId: 'new-session',
    triggerSource: 'assistant',
    userSeq: 6339,
    updatedAt: 10_019_000,
  };
  const ctx = {
    sessionController: {
      events: async () => ({
        records: [
          {
            type: 'event',
            event: {
              seq: 6340,
              type: 'user/message',
              time: 10_000_100,
              data: { source: { kind: 'user' }, content: [{ type: 'text', text: '新消息' }] },
            },
          },
        ],
      }),
    },
  };
  const result = await autoRestartTick(ctx, store, {
    now: 10_000_200,
    listed: { items: [{ sessionId: 'new-session', running: false, updatedAt: 10_000_150 }] },
    pending: { items: [item] },
    resumable: [item],
    noticeMs: 60_000,
    exit: () => {},
  });
  assert.equal(result.action, 'countdown', '跨会话低 seq 的新真人消息也应释放额度');
  assert.equal(readAuto(store).restartBudgetAt, 10_000_200, '新一轮预算记录当前时间');
});

test('budget fallback reads deep enough when a long active turn follows the user message', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  seedAuto(store, {
    restartBudgetUsed: true,
    restartBudgetUserSeq: 38994,
    restartBudgetAt: 10_000_000,
  });
  const item = {
    id: 'scan:long-turn',
    source: 'scan',
    sessionId: 'long-turn',
    triggerSource: 'assistant',
    userSeq: 6339,
    updatedAt: 10_000_050,
  };
  const records = [
    {
      type: 'event',
      event: {
        seq: 6340,
        type: 'user/message',
        time: 10_019_000,
        data: { source: { kind: 'user' }, content: [{ type: 'text', text: '新消息' }] },
      },
    },
  ];
  for (let i = 0; i < 60; i += 1) {
    records.push({
      type: 'event',
      event: {
        seq: 6341 + i,
        type: 'assistant/message',
        time: 10_019_001 + i,
        data: { content: [{ type: 'text', text: `步骤 ${i}` }] },
      },
    });
  }
  const ctx = {
    sessionController: {
      events: async (request) => ({
        records: records.slice(-(Number(request?.maxMessages ?? 40) || 40)),
      }),
    },
  };
  const result = await autoRestartTick(ctx, store, {
    now: 10_020_000,
    listed: { items: [{ sessionId: 'long-turn', running: false, updatedAt: 10_019_000 }] },
    pending: { items: [item] },
    resumable: [item],
    noticeMs: 60_000,
    exit: () => {},
  });
  assert.equal(result.action, 'countdown', '真实用户消息在 40 条之前时仍应被尾部兜底读到');
});

test('legacy permission seqs migrate to a spent budget', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  fs.writeFileSync(
    autoPath(store),
    JSON.stringify({ restartPermissionSeqs: { 'session-old': 99 } }),
    'utf8',
  );
  const items = [{ id: 'scan:migrate', source: 'scan', sessionId: 'migrate', updatedAt: 1 }];
  const result = await autoRestartTick({}, store, {
    now: 10_000_000,
    listed: { items: [{ sessionId: 'migrate', running: false, updatedAt: 1 }] },
    pending: { items },
    resumable: items,
    noticeMs: 60_000,
    exit: () => {},
  });
  assert.equal(result.action, 'user-limit', '旧授权记录应视为本轮额度已用');
});

test('a deadline tick still restarts after the budget was spent', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [{ id: 'scan:deadline', source: 'scan', sessionId: 'dl', updatedAt: 1 }];
  const base = {
    now: 10_000_000,
    listed: { items: [{ sessionId: 'dl', running: false, updatedAt: 1 }] },
    pending: { items },
    resumable: items,
    noticeMs: 60_000,
    exit: () => {},
    spawnRelaunch: () => true,
  };

  const armed = await autoRestartTick({}, store, base);
  assert.equal(armed.action, 'countdown');

  const exits = [];
  const done = await autoRestartTick(
    {},
    store,
    { ...base, now: Number(armed.restartAt) + 1, exit: (code) => exits.push(code) },
  );
  assert.equal(done.action, 'restart-builtin', '到点不能被额度挡住');
  assert.deepEqual(exits, [0]);
});

test('the builtin path blocks when no relauncher is available and never queues a restart', async () => {
  const items = [{ id: 'scan:blocked', sessionId: 'blocked', source: 'scan', updatedAt: 3 }];
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const exits = [];
  let spawnCalls = 0;

  const result = await withSupervisor(false, () =>
    autoRestartTick({}, store, {
      ...restartOptions(items, { exit: (code) => exits.push(code) }),
      spawnRelaunch: () => {
        spawnCalls += 1;
        return false;
      },
    }),
  );
  assert.equal(result.action, 'no-restart-path');
  assert.equal(spawnCalls, 1);
  assert.deepEqual(exits, []);
  const state = readAuto(store);
  assert.equal(state.restartBlocked, true);
  assert.equal(state.pendingFingerprint, undefined, '没有重启器时不能留下待重启指纹');
  assert.equal(state.attemptFingerprint, undefined);
});

test('an async relauncher that fails never exits the host', async () => {
  const items = [{ id: 'scan:async-fail', sessionId: 'async-fail', source: 'scan', updatedAt: 3 }];
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const exits = [];

  const result = await withSupervisor(false, () =>
    autoRestartTick({}, store, {
      ...restartOptions(items, { exit: (code) => exits.push(code) }),
      // 真实实现是异步的：spawn 失败要等到 error 事件才知道。
      spawnRelaunch: async () => false,
    }),
  );
  assert.equal(result.action, 'no-restart-path');
  assert.deepEqual(exits, [], 'spawn 失败时不能 exit(0)，否则没人拉起 DSH');
  assert.equal(readAuto(store).restartBlocked, true);
  assert.equal(readAuto(store).restartAt, 0, '失败后不能留着 0:00 的倒计时');
});

test('a missing appExit stops before the relauncher and writes no state', async () => {
  const items = [{ id: 'scan:no-exit', sessionId: 'no-exit', source: 'scan', updatedAt: 3 }];
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  let spawnCalls = 0;

  const result = await autoRestartTick({}, store, {
    now: 10_000_000,
    listed: { items: [{ running: false, updatedAt: 1 }] },
    pending: { items },
    resumable: items,
    spawnRelaunch: () => {
      spawnCalls += 1;
      return true;
    },
  });
  assert.equal(result.action, 'no-exit');
  assert.equal(spawnCalls, 0);
  // 没有 appExit 时明确标记 blocked，面板才能提示，而不是静默失败。
  assert.equal(JSON.parse(fs.readFileSync(autoPath(store), 'utf8')).restartBlocked, true);
});

// ---------------------------------------------------------------------------
// 3. 失败记录与确认
// ---------------------------------------------------------------------------

test('boot failures accumulate attempts and a later success resets the failure record', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [
    { id: 'scan:a', sessionId: 'a', source: 'scan', updatedAt: 5 },
    { id: 'scan:b', sessionId: 'b', source: 'scan', updatedAt: 6 },
  ];
  const failedResume = async () => ({
    resumed: 0,
    failed: 2,
    results: [
      { id: 'scan:a', source: 'scan', ok: false, error: 'A 失败' },
      { id: 'scan:b', source: 'scan', ok: false, error: 'B 失败' },
    ],
  });

  const first = await autoResumeOnBoot({}, store, {
    bootId: 'boot-fail-1',
    listed: { items: [] },
    pending: { items },
    resumable: items,
    resume: failedResume,
  });
  assert.deepEqual(first, { resumed: 0, failed: 2, items: 2 });
  const afterFirst = readAuto(store);
  assert.equal(afterFirst.status, 'done');
  assert.equal(afterFirst.attempts, 1);
  assert.equal(afterFirst.failed, 2);
  assert.equal(afterFirst.lastFailure.fingerprint, pendingFingerprint(items));
  assert.deepEqual(
    afterFirst.lastFailure.items.map((entry) => ({ id: entry.id, error: entry.error })),
    [
      { id: 'scan:a', error: 'A 失败' },
      { id: 'scan:b', error: 'B 失败' },
    ],
  );
  assert.equal(afterFirst.pendingFingerprint, '');

  await autoResumeOnBoot({}, store, {
    bootId: 'boot-fail-2',
    listed: { items: [] },
    pending: { items },
    resumable: items,
    resume: failedResume,
  });
  const afterSecond = readAuto(store);
  assert.equal(afterSecond.attempts, 2);
  assert.ok(afterSecond.lastFailure.at >= afterFirst.lastFailure.at);

  const success = await autoResumeOnBoot({}, store, {
    bootId: 'boot-success',
    listed: { items: [] },
    pending: { items },
    resumable: items,
    resume: okResume(),
  });
  assert.deepEqual(success, { resumed: 2, failed: 0, items: 2 });
  const afterSuccess = readAuto(store);
  assert.equal(afterSuccess.attempts, 0);
  assert.equal(afterSuccess.lastFailure, null);
  assert.ok(Number(afterSuccess.lastResumedAt) > 0);
  assert.equal(afterSuccess.status, 'done');
});

test('a thrown resume is recorded as an error and exposed through lastAuto', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [{ id: 'scan:error', sessionId: 'error', source: 'scan', updatedAt: 5 }];
  const result = await autoResumeOnBoot({}, store, {
    bootId: 'boot-error',
    listed: { items: [] },
    pending: { items },
    resumable: items,
    resume: async () => {
      throw new Error('会话服务不可用');
    },
  });
  assert.deepEqual(result, { error: '会话服务不可用' });
  const state = readAuto(store);
  assert.equal(state.status, 'error');
  assert.equal(state.message, '会话服务不可用');
  assert.equal(state.bootId, 'boot-error');

  const data = await pendingPayload(fakeCtx(), store);
  assert.deepEqual(data.lastAuto, {
    at: state.ranAt,
    status: 'error',
    resumed: 0,
    failed: 0,
    message: '会话服务不可用',
  });
  assert.deepEqual(data.autoFailures, []);
});

test('lastAuto success payload has the documented shape and auto-ack hides the banner', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [
    { id: 'scan:a', sessionId: 'a', source: 'scan', updatedAt: 5 },
    { id: 'scan:b', sessionId: 'b', source: 'scan', updatedAt: 6 },
  ];
  await autoResumeOnBoot({}, store, {
    bootId: 'boot-banner',
    listed: { items: [] },
    pending: { items },
    resumable: items,
    resume: okResume(),
  });
  const state = readAuto(store);

  const routes = testRoutes(fakeCtx(), store);
  const handler = routes.get('/api/planbox/pending');
  const before = await (await handler.fetch(new Request('http://localhost/api/planbox/pending'))).json();
  assert.deepEqual(before.lastAuto, {
    at: state.ranAt,
    status: 'done',
    resumed: 2,
    failed: 0,
    message: '',
  });
  assert.deepEqual(Object.keys(before.lastAuto).sort(), ['at', 'failed', 'message', 'resumed', 'status']);

  const ack = await postJson(routes, '/api/planbox/auto-ack', { auto: true });
  assert.deepEqual(ack, { ok: true, autoFailures: [], lastAuto: null });
  const cleared = readAuto(store);
  assert.ok(Number(cleared.lastAutoAckAt) > 0);
  assert.equal(cleared.lastFailure, null);
  assert.equal(cleared.attempts, 0);

  const after = await (await handler.fetch(new Request('http://localhost/api/planbox/pending'))).json();
  assert.equal(after.lastAuto, null);
  assert.deepEqual(after.autoFailures, []);
});

test('the auto-ack route clears acknowledged failures and keeps the retry budget until the list is empty', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const items = [
    { id: 'scan:a', sessionId: 'a', source: 'scan', updatedAt: 5 },
    { id: 'scan:b', sessionId: 'b', source: 'scan', updatedAt: 6 },
  ];
  await autoResumeOnBoot({}, store, {
    bootId: 'boot-ack',
    listed: { items: [] },
    pending: { items },
    resumable: items,
    resume: async () => ({
      resumed: 0,
      failed: 2,
      results: [
        { id: 'scan:a', source: 'scan', ok: false, error: 'A 失败' },
        { id: 'scan:b', source: 'scan', ok: false, error: 'B 失败' },
      ],
    }),
  });

  const routes = testRoutes(fakeCtx(), store);
  const handler = routes.get('/api/planbox/pending');
  const before = await (await handler.fetch(new Request('http://localhost/api/planbox/pending'))).json();
  assert.deepEqual(before.autoFailures, [
    { id: 'scan:a', error: 'A 失败' },
    { id: 'scan:b', error: 'B 失败' },
  ]);
  assert.equal(before.lastAuto.failed, 2);
  assert.equal(before.lastAuto.message, '2 条续跑失败');

  const unknown = await postJson(routes, '/api/planbox/auto-ack', { ids: ['scan:unknown'] });
  assert.deepEqual(unknown.autoFailures, before.autoFailures, '未知 id 不应清掉已有失败');
  assert.equal(readAuto(store).attempts, 1);

  const first = await postJson(routes, '/api/planbox/auto-ack', { ids: ['scan:a'] });
  assert.deepEqual(first.autoFailures, [{ id: 'scan:b', error: 'B 失败' }]);
  let state = readAuto(store);
  assert.equal(state.attempts, 1, '还有失败项时保留重试次数');
  assert.deepEqual(state.lastFailure.items, [{ id: 'scan:b', error: 'B 失败' }]);

  const second = await postJson(routes, '/api/planbox/auto-ack', { ids: ['scan:b'] });
  assert.deepEqual(second.autoFailures, []);
  state = readAuto(store);
  assert.equal(state.attempts, 0);
  assert.equal(state.lastFailure, null);

  const ackAuto = await postJson(routes, '/api/planbox/auto-ack', { auto: true });
  assert.deepEqual(ackAuto, { ok: true, autoFailures: [], lastAuto: null });
  assert.ok(Number(readAuto(store).lastAutoAckAt) > 0);
});

// ---------------------------------------------------------------------------
// 4. 锚点守卫
// ---------------------------------------------------------------------------

test('anchor guard ignores assistant follow-ups but skips later user messages', async () => {
  const items = [
    { id: 'scan:a', sessionId: 'a', anchor: { seq: 5 } },
    { id: 'scan:b', sessionId: 'b', anchor: { seq: 5 } },
    { id: 'scan:c', sessionId: 'c', anchor: { seq: 5 } },
    { id: 'scan:d', sessionId: 'd', anchor: { seq: 5 } },
    { id: 'scan:e', sessionId: 'e' },
    { id: 'scan:f1', sessionId: 'f', anchor: { seq: 5 } },
    { id: 'scan:f2', sessionId: 'f', anchor: { seq: 10 } },
  ];
  const events = async (sessionId) => {
    if (sessionId === 'a') {
      return {
        records: [
          { event: { seq: 5, type: 'user/message' } },
          { event: { seq: 9, type: 'assistant/message' } },
        ],
      };
    }
    if (sessionId === 'b') {
      return {
        records: [
          { event: { seq: 5, type: 'user/message' } },
          { event: { seq: 9, type: 'user/message' } },
        ],
      };
    }
    if (sessionId === 'c') {
      // 直接 event 记录也要支持；turn/end 不是用户消息。
      return { records: [{ seq: 5, type: 'user/message' }, { seq: 9, type: 'turn/end' }] };
    }
    if (sessionId === 'd') return { records: null };
    if (sessionId === 'e') return { records: [] };
    if (sessionId === 'f') return { records: [{ event: { seq: 9, type: 'user/message' } }] };
    throw new Error(`unexpected session ${sessionId}`);
  };

  const kept = await filterUnchangedAnchors({}, items, { events });
  assert.deepEqual(kept.map((item) => item.id), ['scan:a', 'scan:c', 'scan:d', 'scan:e', 'scan:f2']);
});

test('anchor guard conservatively skips unreadable sessions but keeps readable siblings', async () => {
  const items = [
    { id: 'scan:x', sessionId: 'x', anchor: { seq: 3 } },
    { id: 'scan:y', sessionId: 'y', anchor: { seq: 3 } },
    { id: 'scan:z', sessionId: 'z', anchor: { seq: 3 } },
  ];
  const kept = await filterUnchangedAnchors({}, items, {
    events: async (sessionId) => {
      if (sessionId === 'x') throw new Error('会话读取失败');
      if (sessionId === 'y') return { records: [] };
      return { records: 'broken' };
    },
  });
  assert.deepEqual(kept.map((item) => item.id), ['scan:y', 'scan:z']);
});

test('boot early-return keeps the 30-minute restart budget', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const now = Date.now();
  const autoRun = path.join(store.dataDir, 'auto-run.json');
  fs.writeFileSync(
    autoRun,
    JSON.stringify({
      autoRestarts: [
        { at: now - 1_000, fingerprint: 'a', via: 'builtin' },
        { at: now - 2_000, fingerprint: 'b', via: 'builtin' },
        { at: now - 3_000, fingerprint: 'c', via: 'builtin' },
      ],
    }),
    'utf8',
  );

  const result = await autoResumeOnBoot({}, store, {
    bootId: 'boot-budget',
    listed: { items: [] },
    pending: { items: [] },
  });

  assert.equal(result.items, 0);
  const state = JSON.parse(fs.readFileSync(autoRun, 'utf8'));
  assert.equal(state.autoRestarts.length, 3, '启动时空扫描不能把重启预算清掉');
});

test('a stale desktop bridge rolls back its budget entry', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const now = Date.now();
  const bridgeAt = now - 10 * 60 * 1000;
  const items = [{ id: 'scan:br1', source: 'scan', origin: 'scan', sessionId: 'br1', updatedAt: 1, anchor: { seq: 1 } }];
  const autoRun = path.join(store.dataDir, 'auto-run.json');
  fs.writeFileSync(
    autoRun,
    JSON.stringify({
      desktopBridge: bridgeAt,
      autoRestarts: [
        { at: bridgeAt, fingerprint: 'br1', via: 'desktop' },
        { at: bridgeAt - 60_000, fingerprint: 'x', via: 'builtin' },
      ],
    }),
    'utf8',
  );

  const result = await autoRestartTick({}, store, {
    now,
    listed: { items: [{ running: false, updatedAt: 1 }] },
    pending: { items },
    resumable: items,
    exit: () => {},
  });

  assert.notEqual(result.action, 'bridge-pending');
  const state = JSON.parse(fs.readFileSync(autoRun, 'utf8'));
  assert.equal(state.autoRestarts.length, 1, '写桥没真重启，要把它记的预算扣回来');
  assert.equal(state.autoRestarts[0].via, 'builtin');
});

test('a tick that was already in flight does not arm a countdown after boot resumed', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const item = { id: 'scan:race1', source: 'scan', sessionId: 'race1', updatedAt: 1 };
  const fingerprint = pendingFingerprint([item]);
  const autoRun = path.join(store.dataDir, 'auto-run.json');

  // 巡检已经过了 boot-in-flight 守卫、正在 await list：此时启动续跑把这一批处理掉了。
  const ctx = {
    sessionController: {
      list: () =>
        new Promise((resolve) => {
          setTimeout(() => {
            fs.writeFileSync(
              autoRun,
              JSON.stringify({ pendingFingerprint: fingerprint, fingerprint }),
              'utf8',
            );
            resolve({ items: [{ running: false, updatedAt: 1 }] });
          }, 5);
        }),
    },
  };

  const result = await autoRestartTick(ctx, store, {
    now: 10_000_000,
    pending: { items: [item] },
    resumable: [item],
    exit: () => {},
  });

  assert.equal(result.action, 'already-handled');
  assert.equal(Number(readAuto(store).restartAt ?? 0), 0, '不能给已被续跑处理的批次挂倒计时');
});

test('model-registered tasks join the auto chain', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  store.add({ source: 'queue', origin: 'model', sessionId: 'm9', updatedAt: 1, anchor: { seq: 1 } });
  const items = store.queue();
  const base = {
    now: 10_000_000,
    listed: { items: [{ running: false, updatedAt: 1 }] },
    pending: { items },
    resumable: items,
    exit: () => {},
  };

  const tick = await autoRestartTick({}, store, base);
  assert.equal(tick.action, 'manual-only', '模型登记任务不参与自动重启');
});

test('manual-only queue does not trigger an automatic restart', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  store.add({ source: 'queue', origin: 'manual', sessionId: 'm1', updatedAt: 1, anchor: { seq: 1 } });
  const items = store.queue();
  const exits = [];
  const result = await autoRestartTick({}, store, {
    now: 10_000_000,
    listed: { items: [{ running: false, updatedAt: 1 }] },
    pending: { items },
    resumable: items,
    exit: (code) => exits.push(code),
  });

  assert.equal(result.action, 'manual-only');
  assert.deepEqual(exits, [], '只有手动任务时不能自动重启');
  assert.equal(store.queue().length, 1, '手动任务原样保留');
});

test('a manually registered task without a source field is still excluded', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  // 面板登记的真实形状：只有 origin=manual，没有 source/updatedAt。
  store.add({ origin: 'manual', sessionId: 'm3', title: '插件开发', anchor: { turn: 3, seq: 9 } });
  const items = store.queue();
  const exits = [];

  const result = await autoRestartTick({}, store, {
    now: 10_000_000,
    listed: { items: [{ running: false, updatedAt: 1 }] },
    pending: { items },
    resumable: items,
    exit: (code) => exits.push(code),
  });

  assert.equal(result.action, 'manual-only');
  assert.deepEqual(exits, []);
  assert.equal(store.queue().length, 1);
});

test('boot auto-resume skips manual tasks', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  store.add({ source: 'queue', origin: 'manual', sessionId: 'm2', updatedAt: 2, anchor: { seq: 3 } });
  const items = store.queue();
  const resumed = [];
  const result = await autoResumeOnBoot({}, store, {
    bootId: 'boot-manual',
    listed: { items: [{ sessionId: 'm2', running: false, updatedAt: 2 }] },
    pending: { items },
    resume: async (request) => {
      resumed.push(request);
      return { ok: true };
    },
  });

  assert.equal(result.resumed, 0);
  assert.deepEqual(resumed, [], '手动任务不自动续跑');
  assert.equal(store.queue().length, 1, '手动任务保留在队列');
});

test('boot auto-resume still resumes entries after the user kept chatting', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const queueItem = {
    id: 'scan:q1',
    sessionId: 'q1',
    source: 'scan',
    updatedAt: 2,
    title: '扫描任务',
    anchor: { seq: 5 },
  };
  const advanced = {
    id: 'scan:advanced',
    sessionId: 'advanced',
    source: 'scan',
    updatedAt: 3,
    title: '已推进',
    anchor: { seq: 5 },
  };
  const items = [queueItem, advanced];
  let resumedIds = null;

  const result = await autoResumeOnBoot({}, store, {
    bootId: 'boot-mixed',
    listed: { items: [] },
    pending: { items },
    events: async (sessionId) => ({
      records:
        sessionId === 'q1'
          ? [
              { event: { seq: 5, type: 'user/message' } },
              { event: { seq: 9, type: 'assistant/message' } },
            ]
          : [
              { event: { seq: 5, type: 'user/message' } },
              { event: { seq: 9, type: 'user/message' } },
            ],
    }),
    resume: async (_ctx, _store, options) => {
      resumedIds = options.ids;
      return { resumed: options.ids.length, failed: 0, results: options.ids.map((id) => ({ id, ok: true })) };
    },
  });

  // 模型登记与扫描项都参与自动链路；用户后续发言不会在 boot 阶段取消它们。
  assert.deepEqual(result, { resumed: 2, failed: 0, items: 2 });
  assert.deepEqual([...resumedIds].sort(), ['scan:advanced', 'scan:q1'], '扫描任务都应续跑');
  const state = readAuto(store);
  assert.equal(state.status, 'done');
  assert.equal(state.resumed, 2);
  assert.equal(state.fingerprint, pendingFingerprint([queueItem, advanced]));
});

test('boot auto-resume does not settle a batch just because the user replied', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const queueItem = {
    id: 'scan:q1',
    sessionId: 'q1',
    source: 'scan',
    updatedAt: 2,
    title: '已推进的扫描任务',
    anchor: { seq: 5 },
  };
  const scanItem = {
    id: 'scan:s1',
    sessionId: 's1',
    source: 'scan',
    updatedAt: 3,
    title: '已推进的扫描任务',
    anchor: { seq: 5 },
  };
  const items = [queueItem, scanItem];

  const result = await autoResumeOnBoot({}, store, {
    bootId: 'boot-all-advanced',
    listed: { items: [] },
    pending: { items },
    events: async () => ({
      records: [
        { event: { seq: 5, type: 'user/message' } },
        { event: { seq: 9, type: 'user/message' } },
      ],
    }),
    resume: async (_ctx, _store, options) => ({
      resumed: options.ids.length,
      failed: 0,
      results: options.ids.map((id) => ({ id, ok: true })),
    }),
  });

  assert.deepEqual(result, { resumed: 2, failed: 0, items: 2 });
  assert.equal(store.dismissed().s1, undefined, '不能因为用户说话就把扫描项写忽略');
  const state = readAuto(store);
  assert.equal(state.status, 'done');
  assert.equal(state.fingerprint, pendingFingerprint([queueItem, scanItem]));
});

test('cancel during the in-flight restart wins over execution', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const item = { id: 'scan:cancel-race', source: 'scan', sessionId: 'race-cancel', userSeq: 3, updatedAt: 1 };
  const exits = [];
  let releasePrompt;
  const ctx = {
    sessionController: {
      prompt: () =>
        new Promise((resolve) => {
          releasePrompt = resolve;
        }),
    },
  };
  const base = {
    listed: { items: [{ running: false, updatedAt: 1 }] },
    pending: { items: [item] },
    resumable: [item],
    noticeMs: 60_000,
    exit: (code) => exits.push(code),
    spawnRelaunch: () => true,
  };
  const armed = await autoRestartTick(ctx, store, { ...base, now: 10_000_000 });
  assert.equal(armed.action, 'countdown');

  const running = autoRestartTick(ctx, store, { ...base, now: 10_100_000 });
  await new Promise((resolve) => setTimeout(resolve, 50));
  cancelCountdownForActivity(store);
  releasePrompt?.();
  const result = await running;
  assert.equal(typeof releasePrompt, 'function', 'announce 应已开始，才能覆盖在飞取消');
  assert.equal(result.action, 'canceled-before-execute', '取消应让执行阶段直接放弃');
  assert.deepEqual(exits, [], '取消后不能调用 exit');
});

// ---------------------------------------------------------------------------
// 5. 关键词设置
// ---------------------------------------------------------------------------



// ---------------------------------------------------------------------------
// 7. 自动重启总闸 + 启动续跑竞态
// ---------------------------------------------------------------------------



test('a performed restart is recorded and old budget entries expire with the window', async () => {
  const now = 10_000_000;
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  seedAuto(store, { autoRestarts: [{ at: now - 31 * 60_000, fingerprint: 'old' }] });
  const items = [{ id: 'scan:S', sessionId: 'S', source: 'scan', updatedAt: now - 1_000 }];
  const exits = [];
  const result = await withSupervisor(true, () =>
    autoRestartTick({}, store, restartOptions(items, { now, exit: (code) => exits.push(code) })),
  );
  assert.equal(result.action, 'restart-supervisor');
  assert.deepEqual(exits, [75]);
  const state = readAuto(store);
  assert.equal(state.autoRestarts.length, 1, '窗口外的旧记录要丢掉');
  assert.equal(state.autoRestarts[0].fingerprint, pendingFingerprint(items));
});

test('re-enabling and acknowledging reset the restart budget', async () => {
  const now = 10_000_000;
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  seedAuto(store, { autoRestarts: [{ at: now, fingerprint: 'a' }] });
  const routes = testRoutes({}, store);
  await postJson(routes, '/api/planbox/auto-ack', { auto: true });
  assert.equal(readAuto(store).autoRestarts.length, 0);

  seedAuto(store, { autoRestarts: [{ at: now, fingerprint: 'a' }], ackFingerprint: 'x' });
  assert.equal(releaseAckOnEnable(store, { autoResume: false }, { autoResume: true }), true);
  assert.equal(readAuto(store).autoRestarts.length, 0);
  assert.equal(readAuto(store).ackFingerprint, '');
});

test('a tick never arms a countdown while the boot resume is still in flight', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const item = { id: 'scan:S', sessionId: 'S', source: 'scan', updatedAt: Date.now() - 60_000 };
  let release = () => {};
  const boot = autoResumeOnBoot({}, store, {
    bootId: 'pid-slow:1',
    listed: { items: [{ sessionId: 'S', running: false, updatedAt: Date.now() }] },
    pending: { items: [item] },
    resumable: [item],
    resume: async (_ctx, _store, options) => {
      await new Promise((resolve) => {
        release = resolve;
      });
      return { resumed: options.ids.length, failed: 0, results: options.ids.map((id) => ({ id, ok: true })) };
    },
  });
  await new Promise((resolve) => setTimeout(resolve, 10));
  const tick = await autoRestartTick({}, store, {
    now: Date.now() + 61_000,
    listed: { items: [{ sessionId: 'S', running: false, updatedAt: Date.now() }] },
    pending: { items: [item] },
    resumable: [item],
    noticeMs: 60_000,
    exit: () => {},
  });
  assert.equal(tick.action, 'boot-in-flight');
  const running = readAuto(store);
  assert.equal(running.restartAt, 0, '续跑进行中不能留下倒计时');
  release();
  const booted = await boot;
  assert.equal(booted.resumed, 1);
  assert.equal(readAuto(store).fingerprint, pendingFingerprint([item]));
});

test('only discovered (scan) items are auto-eligible', () => {
  assert.equal(autoEligible({ id: 'scan:s', source: 'scan', sessionId: 's' }), true);
  assert.equal(autoEligible({ id: 'abnormal:s', source: 'abnormal', sessionId: 's' }), false);
  assert.equal(autoEligible({ id: 'manual:m', source: 'queue', origin: 'manual', sessionId: 'm' }), false);
  assert.equal(autoEligible({ id: 'model:m', source: 'queue', origin: 'model', sessionId: 'm' }), false);
  assert.equal(autoEligible({ id: 'queue:q', source: 'queue', sessionId: 'q' }), false);
  assert.equal(autoEligible({ id: 'scan:manual', source: 'scan', origin: 'manual', sessionId: 'x' }), false);
  assert.equal(autoEligible(null), false);
  assert.equal(autoEligible(undefined), false);
});

test('an abnormal-only pending batch never arms a countdown or boot resume', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const item = { id: 'abnormal:S', source: 'abnormal', sessionId: 'S', updatedAt: 1 };
  const exits = [];
  const tick = await autoRestartTick({}, store, {
    now: 10_000_000,
    listed: { items: [{ sessionId: 'S', running: false, updatedAt: 1 }] },
    pending: { items: [item] },
    resumable: [item],
    exit: (code) => exits.push(code),
  });
  assert.equal(tick.action, 'manual-only');
  assert.deepEqual(exits, []);
  assert.equal(Number((readAuto(store) ?? {}).restartAt ?? 0), 0);

  let resumed = null;
  const boot = await autoResumeOnBoot({}, store, {
    bootId: 'boot-abnormal-only',
    listed: { items: [{ sessionId: 'S', running: false, updatedAt: 1 }] },
    pending: { items: [item] },
    resumable: [item],
    resume: async (_ctx, _store, options) => {
      resumed = options.ids;
      return { resumed: options.ids.length, failed: 0, results: options.ids.map((id) => ({ id, ok: true })) };
    },
  });
  assert.equal(boot.resumed, 0);
  assert.equal(resumed, null, '中断项不参与自动续跑');
  assert.equal((readAuto(store) ?? {}).resumed ?? 0, 0);
});

test('a canceling user message advances the budget baseline and does not re-arm', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const base = {
    id: 'scan:cancel',
    source: 'scan',
    sessionId: 'cancel',
    triggerSource: 'user',
    userSeq: 10,
    updatedAt: 1,
  };
  const run = (items, now, ctx = {}) =>
    autoRestartTick(ctx, store, {
      now,
      listed: { items: [{ sessionId: 'cancel', running: false, updatedAt: 100_000_150 }] },
      pending: { items },
      resumable: items,
      noticeMs: 60_000,
      exit: () => {},
    });

  const first = await run([base], 100_000_000);
  assert.equal(first.action, 'countdown');
  assert.equal(cancelCountdownForActivity(store), true);
  // 模拟 session/event 的 user/message 取消路径：同一句取消发言推进时间基线。
  assert.equal(rememberRestartBudgetSeq(store, 11, 100_000_050), true);
  const ctx = {
    sessionController: {
      events: async () => ({
        records: [
          {
            type: 'event',
            event: {
              seq: 11,
              type: 'user/message',
              time: 100_000_050,
              data: { source: { kind: 'user' }, content: [{ type: 'text', text: '取消' }] },
            },
          },
        ],
      }),
    },
  };
  const blocked = await run([base], 100_000_100, ctx);
  assert.equal(blocked.action, 'user-limit', '叫停消息本身不能被时间兜底当新一轮');
  assert.equal(readAuto(store).restartAt, 0);
  assert.equal(readAuto(store).restartBudgetUsed, true);

  const newer = {
    sessionController: {
      events: async () => ({
        records: [
          {
            type: 'event',
            event: {
              seq: 12,
              type: 'user/message',
              time: 100_020_100,
              data: { source: { kind: 'user' }, content: [{ type: 'text', text: '新的一轮' }] },
            },
          },
        ],
      }),
    },
  };
  const next = await run([base], 100_020_200, newer);
  assert.equal(next.action, 'countdown', '叫停之后更晚的新真人消息仍应释放额度');
});

test('a cross-session cancel message does not release the budget via the time fallback', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  const item = {
    id: 'scan:budget',
    source: 'scan',
    sessionId: 'budget',
    triggerSource: 'assistant',
    userSeq: 10,
    updatedAt: 1,
  };
  const first = await autoRestartTick({}, store, {
    now: 200_000_000,
    listed: {
      items: [
        { sessionId: 'budget', running: false, updatedAt: 1 },
        { sessionId: 'other', running: false, updatedAt: 200_000_010 },
      ],
    },
    pending: { items: [item] },
    resumable: [item],
    noticeMs: 60_000,
    exit: () => {},
  });
  assert.equal(first.action, 'countdown');
  assert.equal(cancelCountdownForActivity(store), true);
  // 取消消息来自 another session；事件路径仍必须把它的时间记为预算基线。
  assert.equal(rememberRestartBudgetSeq(store, 21, 200_000_050), true);
  const ctx = {
    sessionController: {
      events: async () => ({
        records: [
          {
            type: 'event',
            event: {
              seq: 21,
              type: 'user/message',
              time: 200_000_050,
              data: { source: { kind: 'user' }, content: [{ type: 'text', text: '取消' }] },
            },
          },
        ],
      }),
    },
  };
  const blocked = await autoRestartTick(ctx, store, {
    now: 200_000_100,
    listed: {
      items: [
        { sessionId: 'budget', running: false, updatedAt: 1 },
        { sessionId: 'other', running: false, updatedAt: 200_000_050 },
      ],
    },
    pending: { items: [item] },
    resumable: [item],
    noticeMs: 60_000,
    exit: () => {},
  });
  assert.equal(blocked.action, 'user-limit', '跨会话叫停消息也不能被时间兜底释放');
  assert.equal(readAuto(store).restartAt, 0);
});

test('autoRestartTick drops a stale batch when the scan epoch changes during an await', async () => {
  const store = tempStore();
  store.saveConfig({ autoResume: true });
  let scheduled = 0;
  store.scheduleTick = () => {
    scheduled += 1;
  };
  const item = {
    id: 'scan:epoch',
    source: 'scan',
    sessionId: 'epoch',
    triggerSource: 'user',
    userSeq: 10,
    updatedAt: 1,
  };
  const ctx = {
    sessionController: {
      list: async () => {
        store.invalidateScan();
        return { items: [{ sessionId: 'epoch', running: false, updatedAt: 1 }] };
      },
    },
  };
  const result = await autoRestartTick(ctx, store, {
    now: 300_000_000,
    pending: { items: [item] },
    resumable: [item],
    noticeMs: 60_000,
    exit: () => {},
  });
  assert.equal(result.action, 'scan-changed');
  assert.equal(scheduled, 1, '过期批次不应挂倒计时，应请求下一轮重算');
  assert.equal(Number((readAuto(store) ?? {}).restartAt ?? 0), 0);
});
