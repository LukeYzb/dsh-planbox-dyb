import test from 'node:test';
import assert from 'node:assert/strict';

import {
  COUNTDOWN_QUESTION_ID,
  buildCountdownQuestion,
  countdownDecisionFromAnswer,
  createCountdownQuestionBridge,
} from '../src/countdown-question.js';

const settle = () => new Promise((resolve) => setImmediate(resolve));

function fakeCtx(ask) {
  return {
    get(name) {
      return name === 'userQuestions' ? { ask } : undefined;
    },
  };
}

test('countdownDecisionFromAnswer maps yes/no, custom text and empty answers', () => {
  const answer = (fields) => ({ answers: [{ id: COUNTDOWN_QUESTION_ID, ...fields }] });
  assert.equal(countdownDecisionFromAnswer(answer({ selected: ['是'] })), 'now');
  assert.equal(countdownDecisionFromAnswer(answer({ selected: ['否'] })), 'cancel');
  assert.equal(countdownDecisionFromAnswer(answer({ selected: ['Yes'] })), 'now');
  assert.equal(countdownDecisionFromAnswer(answer({ selected: ['No'] })), 'cancel');
  assert.equal(countdownDecisionFromAnswer(answer({ selected: [], custom: '立即重启' })), 'now');
  assert.equal(countdownDecisionFromAnswer(answer({ selected: [], custom: '不要重启' })), 'cancel');
  assert.equal(countdownDecisionFromAnswer(answer({ selected: [], custom: 'cancel' })), 'cancel');
  assert.equal(countdownDecisionFromAnswer(answer({ selected: [] })), '');
  assert.equal(countdownDecisionFromAnswer({ answers: [] }), '');
  assert.equal(countdownDecisionFromAnswer(null), '');
  assert.equal(countdownDecisionFromAnswer(answer({ selected: ['未知选项'] })), 'cancel');
  assert.equal(countdownDecisionFromAnswer(answer({ selected: ['是', '否'] })), 'cancel');
  // 问题 id 不匹配时回退到第一条答案，仍能识别手机端回传。
  assert.equal(
    countdownDecisionFromAnswer({ answers: [{ id: 'other', selected: ['是'] }] }),
    'now',
  );
});

test('custom answers reject negations before matching positive words', () => {
  const answer = (custom) => ({ answers: [{ id: COUNTDOWN_QUESTION_ID, selected: [], custom }] });
  for (const custom of [
    'not now',
    'do not restart',
    "don't restart",
    'no, wait',
    '这个不太好',
    '重启不太方便',
    '先不重启',
    '不要重启',
    'no restart',
    'cancel',
  ]) {
    assert.equal(countdownDecisionFromAnswer(answer(custom)), 'cancel', `否定/拒绝回答应取消：${custom}`);
  }
  for (const custom of ['是', '好的', '可以', '立即重启', '现在重启吧', '好的，立即重启', 'yes', 'ok', 'okay', 'YES, restart now', 'restart now']) {
    assert.equal(countdownDecisionFromAnswer(answer(custom)), 'now', `明确肯定回答应批准：${custom}`);
  }
  assert.equal(countdownDecisionFromAnswer(answer('稍后再看')), 'cancel', '无法识别的自定义回答默认取消');
  assert.equal(countdownDecisionFromAnswer(answer('')), '', '空自定义回答不动作');
});

test('buildCountdownQuestion carries the countdown, count and yes/no labels', () => {
  const question = buildCountdownQuestion({ seconds: 59.2, count: 2 });
  assert.equal(question.id, COUNTDOWN_QUESTION_ID);
  assert.match(question.question, /将在 60 秒后自动重启 DSH（2 条待续任务）/);
  assert.match(question.question, /DSH will restart automatically in 60s \(2 pending\)/);
  assert.deepEqual(question.options.map((option) => option.label), ['是', '否']);
  assert.equal(question.multiSelect, false);
});

test('bridge sends one host question with the live agent, sessionId and question shape', async () => {
  let answer = null;
  const requests = [];
  const agent = { id: 's-question' };
  const bridge = createCountdownQuestionBridge({ now: () => 1_000 });
  let nowCount = 0;
  let cancelCount = 0;
  const started = bridge.start({
    ctx: fakeCtx((request) => {
      requests.push(request);
      return new Promise((resolve) => {
        answer = resolve;
      });
    }),
    agent,
    deadline: 61_000,
    now: 1_000,
    items: [{ sessionId: 's-question' }],
    onNow: () => {
      nowCount += 1;
    },
    onCancel: () => {
      cancelCount += 1;
    },
  });
  assert.equal(started, true);
  assert.equal(bridge.active, true);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].agent, agent, '带 live agent，console-hm 才会收到宿主提问');
  assert.equal(requests[0].sessionId, 's-question', '供 console-hm 关联会话');
  assert.equal(requests[0].questions[0].id, COUNTDOWN_QUESTION_ID);
  assert.match(requests[0].questions[0].question, /将在 60 秒后自动重启 DSH（1 条待续任务）/);
  assert.ok(requests[0].signal instanceof AbortSignal);

  // 同一 deadline 的重复 tick 不会重复发问。
  assert.equal(
    bridge.start({ ctx: fakeCtx(() => new Promise(() => {})), deadline: 61_000, now: 2_000, items: [] }),
    true,
  );
  assert.equal(requests.length, 1);

  answer({ answers: [{ id: COUNTDOWN_QUESTION_ID, selected: ['是'] }] });
  await settle();
  assert.equal(nowCount, 1);
  assert.equal(cancelCount, 0);
  assert.equal(bridge.active, false);
});

test('bridge maps a phone "否" answer to cancel and ignores late answers after stop', async () => {
  let answer = null;
  let request = null;
  let nowCount = 0;
  let cancelCount = 0;
  const bridge = createCountdownQuestionBridge();
  bridge.start({
    ctx: fakeCtx((value) => {
      request = value;
      return new Promise((resolve) => {
        answer = resolve;
      });
    }),
    deadline: 10_000,
    now: 0,
    items: [{ sessionId: 's-cancel' }],
    onNow: () => {
      nowCount += 1;
    },
    onCancel: () => {
      cancelCount += 1;
    },
  });
  answer({ answers: [{ id: COUNTDOWN_QUESTION_ID, selected: ['否'] }] });
  await settle();
  assert.equal(nowCount, 0);
  assert.equal(cancelCount, 1);
  assert.equal(bridge.active, false);

  // 停止活动提问会 abort；之后迟到的回答不再触发回调。
  let lateAnswer = null;
  let lateNow = 0;
  const second = createCountdownQuestionBridge();
  second.start({
    ctx: fakeCtx((value) => {
      request = value;
      return new Promise((resolve) => {
        lateAnswer = resolve;
      });
    }),
    deadline: 20_000,
    now: 0,
    items: [],
    onNow: () => {
      lateNow += 1;
    },
  });
  assert.equal(second.stop('countdown-cleared'), true);
  assert.equal(request.signal.aborted, true, '停止时 abort 宿主提问信号');
  lateAnswer({ answers: [{ id: COUNTDOWN_QUESTION_ID, selected: ['是'] }] });
  await settle();
  assert.equal(lateNow, 0, '停止后的迟到回答不触发回调');
});

test('bridge tolerates a missing answerer and does not retry the same deadline', async () => {
  let calls = 0;
  const errors = [];
  const bridge = createCountdownQuestionBridge();
  const ctx = fakeCtx(() => {
    calls += 1;
    return Promise.reject(Object.assign(new Error('no answerer'), { code: 'NO_PROVIDER' }));
  });
  assert.equal(bridge.start({ ctx, deadline: 30_000, now: 0, items: [], onError: (e) => errors.push(e) }), true);
  await settle();
  assert.equal(calls, 1);
  assert.equal(errors[0].code, 'NO_PROVIDER');
  assert.equal(bridge.active, false);
  assert.equal(bridge.start({ ctx, deadline: 30_000, now: 1_000, items: [] }), false, '同一 deadline 不反复发问');
  await settle();
  assert.equal(calls, 1);
  assert.equal(bridge.start({ ctx: {}, deadline: 40_000, now: 0, items: [] }), false, '没有 userQuestions 服务时静默跳过');
});

test('bridge retries once in root scope when the agent-scoped question has no provider', async () => {
  const requests = [];
  let resolveRoot = null;
  let retries = 0;
  let nowCount = 0;
  const errors = [];
  const bridge = createCountdownQuestionBridge();
  const ctx = fakeCtx((request) => {
    requests.push(request);
    if (request.agent) {
      return Promise.reject(Object.assign(new Error('no answerer in agent scope'), { code: 'NO_PROVIDER' }));
    }
    return new Promise((resolve) => {
      resolveRoot = resolve;
    });
  });
  const started = bridge.start({
    ctx,
    agent: { id: 's-agent' },
    deadline: 30_000,
    now: 0,
    items: [{ sessionId: 's-agent' }],
    onRetry: () => {
      retries += 1;
    },
    onNow: () => {
      nowCount += 1;
    },
    onError: (error) => errors.push(error),
  });
  assert.equal(started, true);
  await settle();
  assert.equal(requests.length, 2, 'agent scope 无 provider 后只回退 root scope 一次');
  assert.equal(requests[0].agent?.id, 's-agent');
  assert.equal('agent' in requests[1], false, 'root scope 请求不带 agent');
  assert.equal(requests[1].sessionId, 's-agent');
  assert.equal(retries, 1);
  assert.equal(errors.length, 0);
  assert.equal(typeof resolveRoot, 'function');
  resolveRoot({ answers: [{ id: COUNTDOWN_QUESTION_ID, selected: ['是'] }] });
  await settle();
  assert.equal(nowCount, 1);
  assert.equal(bridge.active, false);
});

test('bridge retries an empty answer and still applies a later yes', async () => {
  let calls = 0;
  let ignored = 0;
  let nowCount = 0;
  let retryInfo = null;
  const bridge = createCountdownQuestionBridge({ now: () => 1_000, retryMs: 15 });
  const started = bridge.start({
    ctx: fakeCtx(() => {
      calls += 1;
      if (calls === 1) return Promise.resolve({ answers: [] });
      return Promise.resolve({ answers: [{ id: COUNTDOWN_QUESTION_ID, selected: ['是'] }] });
    }),
    deadline: 60_000,
    now: 1_000,
    items: [{ sessionId: 's-retry' }],
    onIgnored: () => {
      ignored += 1;
    },
    onRetryAttempt: (info) => {
      retryInfo = info;
    },
    onNow: () => {
      nowCount += 1;
    },
  });
  assert.equal(started, true);
  await settle();
  assert.equal(calls, 1);
  assert.equal(ignored, 1, '空回答先记为 ignored');
  assert.equal(bridge.active, false);
  assert.equal(
    bridge.start({ ctx: fakeCtx(() => new Promise(() => {})), deadline: 60_000, now: 1_000, items: [] }),
    false,
    '重试等待期间同一 deadline 不会被 tick 重复发问',
  );
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(calls, 2, '空回答后按 retryMs 重试');
  assert.equal(retryInfo?.attempt, 1);
  assert.equal(retryInfo?.deadline, 60_000);
  assert.equal(nowCount, 1, '重试得到的明确回答仍驱动立即重启');
  assert.equal(bridge.active, false);
});

test('bridge retries NO_PROVIDER and stops retrying after a cancel answer', async () => {
  let calls = 0;
  let errors = 0;
  let cancels = 0;
  const bridge = createCountdownQuestionBridge({ now: () => 1_000, retryMs: 15 });
  bridge.start({
    ctx: fakeCtx(() => {
      calls += 1;
      if (calls === 1) {
        return Promise.reject(Object.assign(new Error('no answerer'), { code: 'NO_PROVIDER' }));
      }
      return Promise.resolve({ answers: [{ id: COUNTDOWN_QUESTION_ID, selected: ['否'] }] });
    }),
    deadline: 60_000,
    now: 1_000,
    items: [],
    onError: () => {
      errors += 1;
    },
    onCancel: () => {
      cancels += 1;
    },
  });
  await settle();
  assert.equal(calls, 1);
  assert.equal(errors, 1);
  assert.equal(bridge.active, false);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(calls, 2, 'NO_PROVIDER 后继续重试同一提问');
  assert.equal(cancels, 1);
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(calls, 2, '明确取消后不再重试');
});

test('bridge stop cancels a pending retry timer and does not send after cancel', async () => {
  let calls = 0;
  let ignored = 0;
  const bridge = createCountdownQuestionBridge({ now: () => 1_000, retryMs: 15 });
  bridge.start({
    ctx: fakeCtx(() => {
      calls += 1;
      return Promise.resolve({ answers: [] });
    }),
    deadline: 60_000,
    now: 1_000,
    items: [],
    onIgnored: () => {
      ignored += 1;
    },
  });
  await settle();
  assert.equal(calls, 1);
  assert.equal(ignored, 1);
  bridge.stop('countdown-cleared');
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(calls, 1, '倒计时取消后不应再发重试提问');
});

test('bridge does not schedule a retry when the deadline has passed', async () => {
  let now = 1_000;
  let calls = 0;
  const bridge = createCountdownQuestionBridge({ now: () => now, retryMs: 15 });
  bridge.start({
    ctx: fakeCtx(() => {
      calls += 1;
      return Promise.resolve({ answers: [] });
    }),
    deadline: 1_010,
    now: 1_000,
    items: [],
    onIgnored: () => {
      now = 1_010;
    },
  });
  await settle();
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(calls, 1, '窗口结束前没有剩余时间就不重试');
  assert.equal(bridge.active, false);
});
