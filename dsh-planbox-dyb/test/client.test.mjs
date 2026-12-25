import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const source = fs.readFileSync(path.join(here, '..', 'client.js'), 'utf8');

// 用中文词表实现一个最小 t()，让快照文案断言可读（真实 t 由 DSH 注入）。
function zhT(key, vars) {
  const templates = {
    snapshotNextStep: '下一步：{step}{more}',
    snapshotMore: '（+{count}）',
    snapshotFiles: '文件：{list}',
    snapshotVerify: '验证：{command}',
    snapshotFailed: '上次失败：{command}',
    detailFiles: '涉及文件：\n{list}',
  };
  const template = templates[key];
  if (template === undefined) return key;
  return template.replace(/\{(\w+)\}/g, (_, name) => String(vars?.[name] ?? ''));
}

function fakeReact() {
  return {
    createElement(type, props, ...children) {
      return { type, props: props ?? {}, children };
    },
    useMemo() {
      throw new Error('components are not rendered by this test');
    },
    useState() {
      throw new Error('components are not rendered by this test');
    },
    useCallback() {
      throw new Error('components are not rendered by this test');
    },
    useEffect() {
      throw new Error('components are not rendered by this test');
    },
    useRef() {
      throw new Error('components are not rendered by this test');
    },
  };
}

function loadClientModule() {
  const appended = [];
  const fakeDocument = {
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
    createElement(tag) {
      return {
        tag,
        dataset: {},
        textContent: '',
        parentNode: null,
      };
    },
    head: {
      appendChild(node) {
        appended.push(node);
      },
    },
  };
  const storage = new Map();
  const window = {
    __ModuleLoader__: {
      load(definition) {
        window.definition = definition;
      },
    },
    localStorage: {
      getItem(key) {
        return storage.has(key) ? storage.get(key) : null;
      },
      setItem(key, value) {
        storage.set(key, String(value));
      },
    },
  };
  const run = new Function('window', 'document', source);
  run(window, fakeDocument);
  assert.ok(window.definition, 'client module registered through window.__ModuleLoader__');
  assert.equal(window.definition.id, 'dsh-planbox-dyb');

  const module = window.definition.factory((id) => {
    if (id === 'react') return fakeReact();
    if (id === 'react-dom') return { createPortal: () => null };
    throw new Error(`unexpected module ${id}`);
  });

  return { module, appended, fakeDocument, window };
}


/** 带 hooks 的假 React + 强制 open=true：用来真正执行组件体，抓未定义引用这类运行时错误。 */
function loadForRender(source, patches = []) {
  let patched = source.replace(
    'const [open, setOpen] = React.useState(panelState.open);',
    'const [open, setOpen] = React.useState(true);',
  );
  for (const [from, to] of patches) {
    // 补丁必须命中：源码改名后测试不能静默降级成「原样渲染」。
    if (!patched.includes(from)) throw new Error(`patch target not found: ${from.slice(0, 60)}`);
    patched = patched.replace(from, to);
  }
  const window = {
    __ModuleLoader__: {
      load(definition) {
        window.definition = definition;
      },
    },
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval() {},
    addEventListener() {},
    removeEventListener() {},
    location: { assign() {} },
  };
  const fakeDocument = {
    querySelector: () => null,
    createElement: (tag) => ({ tag, dataset: {}, textContent: '', parentNode: null }),
    head: { appendChild() {} },
    body: {},
  };
  new Function('window', 'document', patched)(window, fakeDocument);

  const react = {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    Fragment: Symbol('Fragment'),
    useState: (value) => [typeof value === 'function' ? value() : value, () => {}],
    useEffect: () => {},
    useMemo: (fn) => fn(),
    useCallback: (fn) => fn,
    useRef: (value) => ({ current: value }),
  };
  return window.definition.factory((id) => {
    if (id === 'react') return react;
    if (id === 'react-dom') return { createPortal: (node) => node };
    throw new Error(`unexpected module ${id}`);
  });
}

/** 递归调用函数组件，等价于 React 的一次渲染遍历。 */
function renderTree(node) {
  if (node === null || node === undefined || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const child of node) renderTree(child);
    return;
  }
  if (typeof node.type === 'function') {
    renderTree(node.type(node.props));
    return;
  }
  for (const child of node.children ?? []) renderTree(child);
}

test('client module declares the expected injection points', () => {
  const { module } = loadClientModule();
  assert.deepEqual(module.inject, ['slots', 'locale']);
  assert.equal(typeof module.apply, 'function');
});

test('bridge gate dedupes per bridgeAt and resets when the host clears the bridge', () => {
  const { module } = loadClientModule();
  const gate = module.__test?.bridgeGate;
  assert.ok(gate, 'bridgeGate exposed for tests');
  gate.clearBridgeHandled();
  assert.equal(gate.bridgeAlreadyHandled(111), false);
  gate.markBridgeHandled(111);
  assert.equal(gate.bridgeAlreadyHandled(111), true, '同一 bridgeAt 只触发一次');
  assert.equal(gate.bridgeAlreadyHandled(222), false, '新的 bridgeAt 应可再次触发');
  gate.markBridgeHandled(222);
  assert.equal(gate.bridgeAlreadyHandled(222), true);
  gate.clearBridgeHandled();
  assert.equal(gate.bridgeAlreadyHandled(222), false, '宿主清桥后复位');
  assert.equal(gate.bridgeAlreadyHandled(0), false, 'bridgeAt 为 0 永不视为已处理');
});

test('tagFor shows only manual registration as 手动', () => {
  const { module } = loadClientModule();
  const tagFor = module.__test?.tagFor;
  assert.equal(typeof tagFor, 'function');

  assert.deepEqual(tagFor({ source: 'queue', origin: 'manual' }), {
    key: 'queueTag',
    className: 'queue',
  });
  assert.deepEqual(tagFor({ source: 'queue', origin: 'model' }), {
    key: 'queueTag',
    className: 'queue',
  });
  assert.deepEqual(tagFor({ source: 'scan' }), { key: 'scanTag', className: 'scan' });
  assert.deepEqual(tagFor({ source: 'scan', canceled: true }), {
    key: 'scanTag',
    className: 'scan',
  });
  assert.deepEqual(tagFor({ source: 'abnormal' }), {
    key: 'abnormalTag',
    className: 'abnormal',
  });
});

test('groupSessions mixes manual/auto/interrupted per session, oldest turn first', () => {
  const { module } = loadClientModule();
  const groupSessions = module.__test?.groupSessions;
  assert.equal(typeof groupSessions, 'function');

  const groups = groupSessions([
    { id: 'manual-s1-t3', source: 'queue', origin: 'manual', sessionId: 's1', title: '会话 A', anchor: { turn: 3, at: 3_000 }, updatedAt: 300 },
    { id: 'auto-s1', source: 'scan', sessionId: 's1', title: '会话 A', anchor: { turn: 3, at: 3_000 }, updatedAt: 500 },
    { id: 'interrupt-s1', source: 'abnormal', sessionId: 's1', title: '会话 A', anchor: { turn: 5, at: 5_000 }, updatedAt: 400 },
    { id: 'manual-s2-t1', source: 'queue', origin: 'manual', sessionId: 's2', title: '会话 B', anchor: { turn: 1, at: 1_000 }, updatedAt: 100 },
  ]);

  assert.deepEqual(
    groups.map((group) => group.sessionId),
    ['s1', 's2'],
  );
  assert.deepEqual(
    groups[0].items.map((item) => item.id),
    ['manual-s1-t3', 'auto-s1', 'interrupt-s1'],
  );
  assert.deepEqual(
    groups[1].items.map((item) => item.id),
    ['manual-s2-t1'],
  );
});

test('groupSessions puts the most recently opened session first', () => {
  const { module } = loadClientModule();
  const groups = module.__test.groupSessions(
    [
      { id: 's1', source: 'queue', origin: 'manual', sessionId: 's1', title: '较早的任务会话', updatedAt: 1_000 },
      { id: 's2', source: 'queue', origin: 'manual', sessionId: 's2', title: '较新的任务会话', updatedAt: 2_000 },
    ],
    new Map([['s1', 5_000]]),
  );
  assert.deepEqual(
    groups.map((group) => group.sessionId),
    ['s1', 's2'],
  );
});

test('orderPending pins the viewed item above session groups', () => {
  const { module } = loadClientModule();
  const orderPending = module.__test?.orderPending;
  assert.equal(typeof orderPending, 'function');

  const items = [
    { id: 'manual-s1', source: 'queue', origin: 'manual', sessionId: 's1', title: '会话 A', anchor: { turn: 2 }, updatedAt: 200 },
    { id: 'auto-s1', source: 'scan', sessionId: 's1', title: '会话 A', anchor: { turn: 3 }, updatedAt: 300 },
    { id: 'interrupt-s1', source: 'abnormal', sessionId: 's1', title: '会话 A', anchor: { turn: 4 }, updatedAt: 400 },
  ];
  const ordered = orderPending(items, 'auto-s1');
  assert.equal(ordered.pinned.id, 'auto-s1');
  assert.deepEqual(
    ordered.sessions[0].items.map((item) => item.id),
    ['manual-s1', 'interrupt-s1'],
  );

  const none = orderPending(items, null);
  assert.equal(none.pinned, null);
  assert.equal(
    none.sessions.reduce((sum, group) => sum + group.items.length, 0),
    items.length,
  );
});

test('Row renders both row actions without relying on missing props', () => {
  const { module } = loadClientModule();
  const Row = module.__test?.Row;
  assert.equal(typeof Row, 'function');

  const t = (key) => key;
  const item = {
    id: 'queue:1',
    source: 'queue',
    sessionId: 'session-1',
    title: '任务',
    prompt: '续跑说明',
    snippet: '详情',
    updatedAt: Date.now(),
  };

  const tree = Row({ item, t, busy: true, onOpen() {}, onDismiss() {} });
  assert.equal(tree.type, 'div');
  assert.equal(tree.props['data-pinned'], undefined);
  const pinnedTree = Row({ item, t, busy: false, pinned: true, onOpen() {}, onDismiss() {} });
  assert.equal(pinnedTree.props['data-pinned'], 'true');
  const actions = tree.children.find(
    (child) => child && child.props && child.props.className === 'dpb-row-actions',
  );
  assert.equal(actions.props.className, 'dpb-row-actions');
  assert.deepEqual(
    actions.children.map((button) => button.children[0]),
    ['suggest', 'view', 'dismiss'],
  );
  assert.equal(actions.children[0].props.disabled, true); // 忙碌时「建议」也禁用
  assert.equal(actions.children[2].props.disabled, true);
});

test('manual task row swaps to an editable note and keeps the auto intro in details', () => {
  const { module } = loadClientModule();
  const Row = module.__test.Row;
  const t = (key) => key;
  const queueItem = {
    id: 'queue:1',
    source: 'queue',
    origin: 'manual',
    sessionId: 's',
    title: '标题',
    prompt: '原续跑说明',
    snippet: '自动生成的介绍',
    updatedAt: 1,
    anchor: { turn: 3, seq: 4, at: Date.UTC(2026, 11, 17, 5, 30, 34) },
  };
  const tree = Row({ item: queueItem, t, expanded: true, onOpen() {}, onDismiss() {}, onEditNote() {} });
  const main = tree.children[0];
  const textarea = main.children.find((child) => child && child.props && child.props.className === 'dpb-note-input');
  assert.ok(textarea, '手动任务上方是备注输入框');
  assert.equal(textarea.type, 'textarea');
  assert.equal(textarea.props.defaultValue, '原续跑说明', '默认备注取续跑说明（旧下方内容）');
  const detail = main.children.find((child) => child && child.props && child.props.className === 'dpb-detail');
  assert.ok(detail, '详情块保留');
  assert.match(detail.children[0].children.join(''), /自动生成的介绍/, '下方详情保留自动生成的对话摘要（旧上方内容）');

  let edited = null;
  const tree2 = Row({
    item: { ...queueItem, note: '我的备注' },
    t,
    onOpen() {},
    onDismiss() {},
    onEditNote(item, note) {
      edited = { item, note };
    },
  });
  const area2 = tree2.children[0].children.find((child) => child && child.props && child.props.className === 'dpb-note-input');
  assert.equal(area2.props.defaultValue, '我的备注', '已保存的备注优先显示');
  area2.props.onBlur({ currentTarget: { value: '  新备注  ' } });
  assert.deepEqual(edited, { item: { ...queueItem, note: '我的备注' }, note: '新备注' });

  let called = 0;
  const tree3 = Row({
    item: { ...queueItem, note: '我的备注' },
    t,
    onOpen() {},
    onDismiss() {},
    onEditNote() {
      called += 1;
    },
  });
  const area3 = tree3.children[0].children.find((child) => child && child.props && child.props.className === 'dpb-note-input');
  area3.props.onBlur({ currentTarget: { value: '我的备注' } });
  assert.equal(called, 0, '内容未变时失焦不保存');

  const longNote = Row({
    item: { ...queueItem, note: '第一行\n第二行\n第三行\n第四行\n第五行' },
    t,
    onOpen() {},
    onDismiss() {},
  });
  const longArea = longNote.children[0].children.find(
    (child) => child && child.props && child.props.className === 'dpb-note-input',
  );
  assert.equal(longArea.props.rows, 3, '备注框最多展示 3 行，超出靠滚动');
  assert.match(source, /\.dpb-note-input\{[^}]*resize:none/, '备注框不可拖拽调整大小');
  assert.match(source, /\.dpb-note-input\{[^}]*max-height:61px/, '最多 3 行高度');
  assert.match(source, /\.dpb-note-input\{[^}]*overflow-y:auto/, '超出部分在框内滚动');

  const scan = Row({
    item: { id: 'scan:1', source: 'scan', sessionId: 's', title: '发现', snippet: '触发说明', updatedAt: 1 },
    t,
    expanded: true,
    onOpen() {},
    onDismiss() {},
  });
  const scanMain = scan.children[0];
  const scanNote = scanMain.children.find((child) => child && child.props && child.props.className === 'dpb-note-input');
  assert.ok(scanNote, '发现项也有可编辑备注框');
  assert.equal(scanNote.props.defaultValue, '触发说明', '发现项备注默认取自动生成的介绍');
  const scanDetail = scanMain.children.find((child) => child && child.props && child.props.className === 'dpb-detail');
  assert.match(scanDetail.children[0].children.join(''), /触发说明/, '发现项下方详情保留自动生成的介绍');

  let scanEdited = null;
  const scanWithNote = Row({
    item: {
      id: 'scan:1',
      source: 'scan',
      sessionId: 's',
      title: '发现',
      snippet: '触发说明',
      note: '发现的备注',
      updatedAt: 1,
    },
    t,
    onOpen() {},
    onDismiss() {},
    onEditNote(item, note) {
      scanEdited = { item, note };
    },
  });
  const scanNote2 = scanWithNote.children[0].children.find(
    (child) => child && child.props && child.props.className === 'dpb-note-input',
  );
  assert.equal(scanNote2.props.defaultValue, '发现的备注', '发现项显示已保存备注');
  scanNote2.props.onBlur({ currentTarget: { value: '改发现备注' } });
  assert.equal(scanEdited?.note, '改发现备注', '发现项备注失焦也保存');

  const abnormal = Row({
    item: { id: 'abnormal:1', source: 'abnormal', sessionId: 's', title: '中断', snippet: '异常中断', updatedAt: 1 },
    t,
    expanded: true,
    onOpen() {},
    onDismiss() {},
  });
  const abnormalMain = abnormal.children[0];
  assert.ok(
    abnormalMain.children.find((child) => child && child.props && child.props.className === 'dpb-note-input'),
    '中断项同样有可编辑备注框',
  );
  const abnormalDetail = abnormalMain.children.find(
    (child) => child && child.props && child.props.className === 'dpb-detail',
  );
  assert.match(abnormalDetail.children[0].children.join(''), /异常中断/, '中断项下方详情保留原说明');
});


test('Row shows the conversation anchor in its meta line', () => {
  const { module } = loadClientModule();
  const Row = module.__test.Row;
  const t = (key) => key;
  const tree = Row({
    item: {
      id: 'queue:1',
      source: 'queue',
      sessionId: 'session-1',
      title: '任务',
      prompt: '续跑说明',
      updatedAt: Date.now(),
      anchor: { turn: 3, seq: 12, at: Date.now() },
    },
    t,
    busy: false,
    onOpen() {},
    onDismiss() {},
  });
  const meta = tree.children[0].children[3];
  assert.equal(meta.props.className, 'dpb-meta');
  assert.equal(meta.children[0].props.className, 'dpb-anchor');
  assert.deepEqual(meta.children[0].children, ['anchorTurnSeq']);
});


test('resolveConversationRoot waits then falls back to the conversation scroller', () => {
  const { module } = loadClientModule();
  const resolve = module.__test?.resolveConversationRoot;
  assert.equal(typeof resolve, 'function');

  const scroller = { id: 'scroll' };
  const scopedNode = { id: 'scoped', querySelector: () => ({}) };
  const withScoped = {
    querySelectorAll: () => [scopedNode],
    querySelector: () => scroller,
  };
  assert.equal(resolve('s1', 0, withScoped), scopedNode, '精确匹配优先');

  const withoutScoped = {
    querySelectorAll: () => [],
    querySelector: (selector) => (selector === '[data-conversation-scroll]' ? scroller : null),
  };
  assert.equal(resolve('s1', 0, withoutScoped), null, '前几次先等新会话挂载');
  assert.equal(resolve('s1', 8, withoutScoped), scroller, '等待结束后退到会话滚动容器');
  assert.equal(resolve('', 0, withoutScoped), withoutScoped, '无 sessionId 时用 document');
});

test('the header shows an auto-restart switch', () => {
  const source = fs.readFileSync(path.join(here, '..', 'client.js'), 'utf8');
  assert.match(source, /className: "dpb-switch"/, '标题栏应有开关');
  assert.match(source, /role: "switch"/);
  assert.equal(source.includes('dpb-help-btn'), false, '问号说明已移除');
});

test('the client reports script errors to the host', () => {
  assert.match(source, /installErrorReporter\(\)/, 'apply 里要装错误上报');
  assert.match(source, /\/client-error`/, '错误要 POST 到宿主路由');
  assert.match(source, /addEventListener\("unhandledrejection"/);
});

test('the client refreshes on change events, not with resident badge polling', () => {
  assert.doesNotMatch(source, /createBadgePoller|fastBadge|badgeKey|badgeInFlight/, '不再有徽标轮询');
  assert.doesNotMatch(source, /\}, 500\);/, '不再有 0.5 秒定时器');
  assert.doesNotMatch(source, /\}, 5_000\);/, '不再有 5 秒轮询定时器');
  assert.match(source, /function startPlanboxStream\(/, '改用宿主推送流');
  assert.match(source, /`\$\{API\}\/stream`/, '连接 /api/planbox/stream');
  assert.match(source, /dsh-planbox-dyb:changed/, '推送到达后派发刷新事件');
  assert.match(source, /retryDelay/, '断线按退避重连');
  assert.match(source, /parseStreamChunk/, '流帧解析抽成纯函数');
});

test('the client coalesces refreshes, avoids loading jitter and keeps stream cleanup own', () => {
  assert.match(source, /loadingRef\.current = true;/, '单飞在途标记');
  assert.match(
    source,
    /pendingLoadRef\.current = \{ refresh: previous\?\.refresh === true \|\| wantRefresh \}/,
    '在途/忙碌期间的刷新合并为待办',
  );
  assert.match(source, /if \(itemsRef\.current\.length === 0 \|\| wantRefresh\) setLoading\(true\);/, '后台刷新不抖动 loading');
  assert.match(source, /\}, \[load\]\);/, '面板打开不再重跑刷新 effect');
  assert.match(source, /flushPendingLoad\(\)/, '忙碌结束后补拉');
  assert.doesNotMatch(source, /formatCountdown|setClock/, '清理死时钟/死代码');
  assert.match(source, /heartbeatTimeoutMs/, '流心跳看门狗');
  assert.match(source, /scheduleRetry\(\)/, '横幅失败改为退避重试');
  assert.match(source, /ownStop = startPlanboxStream\(\)/, '流在 effect 内持有自己的 stop');
  assert.doesNotMatch(source, /responseText\)/, 'HTTP 失败上报不再携带响应体');
  assert.match(source, /split\(\/\[\?#\]\/\)\[0\]/, 'HTTP 失败上报去掉查询串与哈希');
});

test('the stream parser ignores comments, keeps incomplete frames and skips bad JSON', () => {
  const { module } = loadClientModule();
  const parse = module.__test.parseStreamChunk;
  assert.equal(typeof parse, 'function', '__test 暴露 parseStreamChunk');
  const first = parse('', 'data: {"type":"ready"}\n\n: ping\n\ndata: {"ty');
  assert.deepEqual(first.frames, [{ type: 'ready' }], 'ready 帧解析出来，心跳与半帧不算帧');
  assert.equal(first.rest, 'data: {"ty', '未完成的尾部留给下一块');
  const second = parse(first.rest, 'pe":"changed"}\n\ndata: not-json\n\ndata: {"type":"changed"}\n\n');
  assert.deepEqual(second.frames, [{ type: 'changed' }, { type: 'changed' }], '坏 JSON 被跳过，其余帧照常');
  assert.equal(second.rest, '');
});

test('the change stream pushes refreshes, reconnects with backoff and stops cleanly', async () => {
  const { module } = loadClientModule();
  const start = module.__test.startPlanboxStream;
  assert.equal(typeof start, 'function', '__test 暴露 startPlanboxStream');
  const encoder = new TextEncoder();
  const chunks = ['data: {"type":"ready"}\n\n', ': ping\n\n', 'data: {"type":"changed"}\n\n'];
  let fetchCalls = 0;
  let index = 0;
  const fakeFetch = async (url) => {
    fetchCalls += 1;
    assert.equal(url, '/api/planbox/stream');
    index = 0;
    return {
      ok: true,
      status: 200,
      body: {
        getReader() {
          return {
            async read() {
              if (index < chunks.length) return { value: encoder.encode(chunks[index++]), done: false };
              return { value: undefined, done: true };
            },
          };
        },
      },
    };
  };
  const events = [];
  const listeners = [];
  const host = {
    addEventListener(type, fn) {
      listeners.push([type, fn]);
    },
    removeEventListener(type, fn) {
      const at = listeners.findIndex((entry) => entry[0] === type && entry[1] === fn);
      if (at >= 0) listeners.splice(at, 1);
    },
    dispatchEvent(event) {
      events.push(event.type);
    },
  };
  const timers = [];
  const cleared = [];
  class FakeCustomEvent {
    constructor(type, init) {
      this.type = type;
      this.detail = init?.detail;
    }
  }
  const stop = start({
    host,
    document: undefined,
    CustomEvent: FakeCustomEvent,
    fetch: fakeFetch,
    setTimeout(fn, ms) {
      timers.push({ fn, ms });
      return timers.length;
    },
    clearTimeout(id) {
      cleared.push(id);
    },
  });
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(fetchCalls, 1, '启动时连一次推送流');
  assert.deepEqual(
    events.filter((type) => type === 'dsh-planbox-dyb:changed').length,
    2,
    'ready 与 changed 各派发一次刷新（心跳不算）',
  );
  assert.equal(timers.length, 1, '流断开后安排一次重连');
  assert.equal(timers[0].ms, 500, '首次重连退避 500ms');
  timers[0].fn();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(fetchCalls, 2, '重连会新建一个请求');
  assert.equal(timers.length, 2, '再次断开安排下一次重连');
  assert.ok(timers[1].ms > timers[0].ms, '退避递增');
  stop();
  assert.ok(cleared.length >= 1, 'stop 清掉待触发的重连定时器');
  assert.deepEqual(
    listeners.map(([type]) => type),
    [],
    'stop 移除 online/focus/visibilitychange 监听',
  );
});

test('the change stream watchdog aborts a silent connection and reconnects', async () => {
  const { module } = loadClientModule();
  const start = module.__test.startPlanboxStream;
  const signals = [];
  let fetchCalls = 0;
  const fakeFetch = async (_url, init) => {
    fetchCalls += 1;
    signals.push(init.signal);
    return {
      ok: true,
      status: 200,
      body: {
        getReader() {
          return {
            read() {
              return new Promise((_resolve, reject) => {
                init.signal?.addEventListener?.("abort", () => reject(new Error("aborted")));
              });
            },
          };
        },
      },
    };
  };
  const host = {
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
  };
  const timers = [];
  const watchdogTimers = [];
  class FakeCustomEvent {
    constructor(type) {
      this.type = type;
    }
  }
  const stop = start({
    host,
    document: undefined,
    CustomEvent: FakeCustomEvent,
    fetch: fakeFetch,
    heartbeatTimeoutMs: 100,
    setTimeout(fn, ms) {
      timers.push({ fn, ms });
      return timers.length;
    },
    clearTimeout() {},
    watchdogSetTimeout(fn, ms) {
      watchdogTimers.push({ fn, ms });
      return watchdogTimers.length;
    },
    watchdogClearTimeout() {},
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(fetchCalls, 1);
  assert.ok(watchdogTimers.length >= 1, '连接后挂上心跳看门狗');
  assert.equal(watchdogTimers[0].ms, 100);
  watchdogTimers[0].fn();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(signals[0].aborted, true, '看门狗触发时 abort 静默连接');
  assert.ok(timers.length >= 1, '断开后走退避重连');
  stop();
});


test('the auto-continue switch ignores clicks and polls while a toggle is in flight', () => {
  const source = fs.readFileSync(path.join(here, '..', 'client.js'), 'utf8');
  // 旧轮询响应 / 连点会把开关翻回原状态（用户报的「关了又开」），切换必须独占 busy 并作废在途 load。
  assert.match(source, /if \(busyRef\.current\) return;[\s\S]{0,160}?setBusyAction\("config"\)/);
  assert.match(source, /loadSeq\.current \+= 1;[\s\S]{0,60}?setBusyAction\("config"\)/);
  assert.match(source, /if \(saved\) await load\(false\);/, '保存成功后才刷新，失败不要覆盖错误提示');
  assert.match(
    source,
    /"aria-checked": auto\?\.autoResume === true \? "true" : "false",[\s\S]{0,200}?disabled: busy,[\s\S]{0,120}?if \(busy\) return;/,
    '开关在切换期间禁用且点击被挡住',
  );
  assert.match(source, /dpb-switch\[disabled\]/, '禁用态要有可见样式');
});

test('tail add shows a done state and countdown card copy is wired', () => {
  const source = fs.readFileSync(path.join(here, '..', 'client.js'), 'utf8');
  assert.match(source, /setState\("done"\)/, '加入成功要有 done 态');
  assert.match(source, /state === "done"[\s\S]{0,40}?t\("added"\)/, 'done 态要显示「已加入」');
  assert.doesNotMatch(source, /className: "dpb-topbanner"/, '倒计时不再渲染全屏横幅');
  assert.doesNotMatch(source, /autoRestartBannerLabel/, '不再使用旧的全屏横幅文案');
  assert.match(source, /countdownApprovalHeader/, '静默模式的仿审批卡文案已接入');
});

test('silent mode renders an approval-style yes/no judgment card', () => {
  const source = fs.readFileSync(path.join(here, '..', 'client.js'), 'utf8');
  assert.match(source, /className: "dpb-approval-wrap"/, '静默模式渲染仿审批卡');
  assert.match(source, /className: "dpb-approval-strip"/, '使用审批卡同款顶部条带');
  assert.match(source, /t\("countdownApprovalHeader"\)/, '标题为「等待审批」');
  assert.match(source, /t\("countdownYes"\)/, '按钮文案为「是」');
  assert.match(source, /t\("countdownNo"\)/, '按钮文案为「否」');
  assert.match(source, /className: "dpb-approval-btn dpb-approval-reject"/, '否在左（outline）');
  assert.match(source, /className: "dpb-approval-btn dpb-approval-allow"/, '是在右（primary）');
  assert.match(source, /ReactDOM\.createPortal\(/, '渲染到 body 的叠加层');
  assert.match(source, /setInterval\(\(\) => setNow\(Date\.now\(\)\), 1_000\)/, '本地倒计时时钟');
  assert.doesNotMatch(source, /dpb-countdown-modal|countdownTitle|countdownBanner/, '旧的自绘 modal 不回归');
  assert.match(source, /dpb-bridge-sentinel/, 'overlay 仍用于接桌面桥');
  assert.match(source, /conversation\.composer/, '挂在输入区 composer takeover（与审批卡同位置）');
  assert.match(source, /registerPendingInteraction\(/, '通过 ui-session 发布待交互');
  assert.match(
    source,
    /registerPendingInteraction\(\(pending\) =>[\s\S]{0,220}\? 3 : 0/,
    'PlanBox 待交互优先级 3，高于原生提问卡（1）与 plan-review（2）',
  );
  assert.match(source, /kind: "approval"/, '沿用 notify-me 认识的 approval kind');
  assert.match(source, /planboxKind: "restart"/, '用 planboxKind 与真实审批区分');
  assert.match(source, /answer: \(outcome\) =>/, '提供 notify-me 快捷裁决所需的 answer(outcome)');
  assert.match(
    source,
    /outcome === "allowed-once"[\s\S]{0,80}?postRestartAction\("now"\)/,
    '同意 = 立即重启',
  );
  assert.match(
    source,
    /outcome === "rejected"[\s\S]{0,80}?postRestartAction\("cancel"\)/,
    '拒绝 = 取消',
  );
  assert.match(source, /get title\(\)/, '给 Toast 正文提供动态 title');
  assert.match(
    source,
    /fallbackT\(\)\(delayed \? "countdownDelayedTitle" : "countdownApprovalTitle"/,
    '到点后标题切换延迟文案',
  );
  assert.match(source, /restartSessions/, '按待续会话挂卡片');
  assert.match(source, /pendingInteraction\.planboxKind === "restart"/, 'composer chain 只接管自己的待交互');
  assert.match(source, /className: "dpb-approval-overlay"/, '无 ui-session 时退回页面浮层');
});

test('settings modal exposes and saves the chatNotice toggle', () => {
  const source = fs.readFileSync(path.join(here, '..', 'client.js'), 'utf8');
  assert.match(source, /id: "dpb-chat-notice"/, '设置页有 chatNotice 复选框');
  assert.match(source, /chatNotice: config\.chatNotice !== false/, '打开设置时读取当前 chatNotice');
  assert.match(source, /chatNotice: settingsDraft\.chatNotice !== false/, '保存设置时提交 chatNotice');
  assert.match(source, /chatNoticeLabel/, '中英文案已接入');
});

test('stale tabs are only closed on the web client, never in Desktop', () => {
  const { module } = loadClientModule();
  const shouldClose = module.__test?.shouldCloseStaleTab;
  assert.equal(typeof shouldClose, 'function');
  assert.equal(shouldClose(null), true, 'Web/CLI 下可以尝试关闭标签页');
  assert.equal(
    shouldClose(() => {}),
    false,
    'Desktop 下不能 window.close()，否则会关掉整个窗口',
  );
});

test('apply registers the footer entry and the turn-tail entry', () => {
  const { module, appended } = loadClientModule();
  const slotNames = [];
  const specs = new Map();
  const languages = [];
  const effects = [];

  const ctx = {
    effect(callback, label) {
      effects.push(label);
      const dispose = callback();
      return typeof dispose === 'function' ? dispose : () => {};
    },
    locale: {
      register(namespace, language) {
        languages.push(`${namespace}:${language}`);
        return () => {};
      },
    },
    slots: {
      inject(name, callback) {
        slotNames.push(name);
        callback();
      },
      register(value, component) {
        specs.set(value.name, { ...value, component });
        return () => {};
      },
    },
  };

  module.apply(ctx);

  assert.deepEqual(slotNames.sort(), [
    'conversation.chat.turnTail',
    'conversation.composer',
    'shell.overlay',
    'sidebar.footer.action',
  ]);

  const tail = specs.get('conversation.chat.turnTail');
  assert.equal(tail.id, 'planbox-tail');
  assert.equal(tail.order, -10);
  assert.equal(typeof tail.inject, 'function');
  assert.deepEqual(tail.inject('session-1'), { sessionId: 'session-1' });
  assert.equal(typeof tail.component, 'function');

  const footer = specs.get('sidebar.footer.action');
  assert.equal(footer.id, 'planbox');
  assert.equal(footer.order, 20);
  assert.equal(footer.locale, 'planbox');
  assert.equal(typeof footer.component, 'function');

  const banner = specs.get('shell.overlay');
  assert.equal(banner.id, 'planbox-restart-banner');
  assert.equal(banner.order, -50);
  assert.equal(typeof banner.component, 'function');

  assert.deepEqual(languages.sort(), ['planbox:en', 'planbox:zh']);
  assert.ok(effects.some((label) => /styles/.test(label)));
  assert.ok(effects.some((label) => /dictionaries/.test(label)));
  assert.equal(appended.length, 1);
  assert.equal(appended[0].tag, 'style');
  assert.equal(appended[0].dataset.plugin, 'dsh-planbox-dyb');
  assert.match(appended[0].textContent, /\.dpb-panel/);
  assert.match(appended[0].textContent, /\.dpb-tail-btn/);
});

test('clicking the row opens the session while the detail button toggles details', () => {
  const { module } = loadClientModule();
  const Row = module.__test?.Row;
  assert.equal(typeof Row, 'function');

  const t = (key) => key;
  const item = {
    id: 'queue:1',
    source: 'queue',
    sessionId: 'session-1',
    title: '任务',
    prompt: '续跑说明',
    snippet: '详情',
    updatedAt: Date.now(),
  };
  const opened = [];
  const dismissed = [];
  const details = [];
  const tree = Row({
    item,
    t,
    onOpen: (sessionId, id) => opened.push([sessionId, id]),
    onDismiss: (id) => dismissed.push(id),
    onDetail: (target) => details.push(target.id),
  });

  assert.equal(tree.props.role, 'button');
  assert.equal(tree.props.tabIndex, 0);
  assert.equal(tree.props['aria-label'], 'view');

  // 点整行仍跳会话
  tree.props.onClick({});
  assert.deepEqual(opened, [['session-1', 'queue:1']]);
  assert.deepEqual(details, []);

  // 键盘：Enter / 空格触发，其它键不拦截
  let prevented = 0;
  const preventDefault = () => {
    prevented += 1;
  };
  tree.props.onKeyDown({ key: 'Enter', preventDefault });
  tree.props.onKeyDown({ key: ' ', preventDefault });
  tree.props.onKeyDown({ key: 'a', preventDefault });
  assert.equal(prevented, 2);
  assert.equal(opened.length, 3);

  // 子按钮的 Enter/Space 冒泡到整行时不能触发“打开会话”
  const openedBefore = opened.length;
  tree.props.onKeyDown({
    key: 'Enter',
    preventDefault,
    target: { tag: 'button' },
    currentTarget: { tag: 'row' },
  });
  assert.equal(opened.length, openedBefore, '子按钮不应被行键盘处理吞掉');
  assert.equal(prevented, 2, '子按钮事件不应被 preventDefault');

  // 行内按钮阻止冒泡，各自只做自己的事
  const actions = tree.children.find(
    (child) => child && child.props && child.props.className === 'dpb-row-actions',
  );
  const stopped = [];
  const suggested = [];
  const withSuggest = Row({
    item,
    t,
    onOpen: (sessionId, id) => opened.push([sessionId, id]),
    onDismiss: (id) => dismissed.push(id),
    onSuggest: (target) => suggested.push(target.id),
    onDetail: (target) => details.push(target.id),
  }).children.find(
    (child) => child && child.props && child.props.className === "dpb-row-actions",
  );
  withSuggest.children[0].props.onClick({ stopPropagation: () => stopped.push('suggest') });
  assert.deepEqual(suggested, ['queue:1']);

  actions.children[1].props.onClick({ stopPropagation: () => stopped.push('view') });
  actions.children[2].props.onClick({ stopPropagation: () => stopped.push('dismiss') });

  assert.deepEqual(stopped, ['suggest', 'view', 'dismiss']);
  assert.deepEqual(dismissed, ['queue:1']);
  assert.deepEqual(details, ['queue:1']);
  assert.equal(opened.length, 3);
});

test('anchorText labels the task conversation anchor', () => {
  const { module } = loadClientModule();
  const { anchorText } = module.__test;
  const t = (key, vars) => `${key}:${JSON.stringify(vars ?? {})}`;

  assert.equal(anchorText(t, { anchor: { turn: 3, seq: 12 } }), 'anchorTurnSeq:{"turn":3,"seq":12}');
  assert.equal(anchorText(t, { anchor: { turn: 3 } }), 'anchorTurn:{"turn":3}');
  assert.equal(anchorText(t, { anchor: { seq: 12 } }), 'anchorSeq:{"seq":12}');
  assert.equal(anchorText(t, {}), '');
});

test('scrollTurnStart scrolls the first node after the previous turn boundary', () => {
  const { module, fakeDocument } = loadClientModule();
  let scrolled = null;
  const first = {
    previousElementSibling: null,
    scrollIntoView: () => {
      scrolled = 'first';
    },
  };
  const middle = {
    previousElementSibling: first,
    matches: () => false,
  };
  const tail = {
    previousElementSibling: middle,
    matches: () => false,
  };
  fakeDocument.querySelector = () => tail;

  assert.equal(module.__test.scrollTurnStart(3), true);
  assert.equal(scrolled, 'first');
});

test('revealTurn clicks the matching DSH turn navigator button', () => {
  const { module, fakeDocument } = loadClientModule();
  const previousSetTimeout = globalThis.setTimeout;
  let clicked = 0;
  let finished = 0;
  fakeDocument.querySelector = () => null;
  fakeDocument.querySelectorAll = () => [
    {
      getAttribute: () => '跳转到第 3 轮',
      click: () => {
        clicked += 1;
      },
    },
  ];
  globalThis.setTimeout = (callback) => {
    callback();
    return 0;
  };
  try {
    module.__test.revealTurn(3, undefined, () => {
      finished += 1;
    });
    assert.equal(clicked, 1);
    assert.equal(finished, 1);
  } finally {
    globalThis.setTimeout = previousSetTimeout;
  }
});

test('revealTurn reports failure when the target session never renders', () => {
  const { module, fakeDocument } = loadClientModule();
  const previousSetTimeout = globalThis.setTimeout;
  let result = null;
  fakeDocument.querySelector = () => null;
  fakeDocument.querySelectorAll = () => [];
  globalThis.setTimeout = (callback) => {
    callback();
    return 0;
  };
  try {
    module.__test.revealTurn(3, 'missing-session', (found) => {
      result = found;
    });
    assert.equal(result, false);
  } finally {
    globalThis.setTimeout = previousSetTimeout;
  }
});

test('nudgeTurnRail scrolls the virtual turn rail toward the target turn', () => {
  const { module } = loadClientModule();
  const scroller = {
    scrollHeight: 1_000,
    clientHeight: 100,
    scrollTop: 0,
    style: { overflowY: 'auto' },
    parentElement: null,
  };
  const button = {
    parentElement: scroller,
    getAttribute(name) {
      if (name === 'data-index') return '60';
      if (name === 'aria-label') return '跳转到第 61 轮';
      return null;
    },
  };
  const root = {
    querySelectorAll: () => [button],
  };
  assert.equal(module.__test.nudgeTurnRail(root, 69), true);
  assert.ok(scroller.scrollTop > 0);
});

test('Row shows the animated jumping indicator next to the tag', () => {
  const { module } = loadClientModule();
  const tree = module.__test.Row({
    item: {
      id: 'queue:1',
      source: 'queue',
      origin: 'manual',
      sessionId: 'session-1',
      title: '任务',
      prompt: '说明',
      updatedAt: Date.now(),
    },
    t: (key) => key,
    busy: false,
    jumping: true,
    onOpen() {},
    onDismiss() {},
  });
  const head = tree.children[0].children[0];
  const jumping = head.children.find((child) => child?.props?.className === 'dpb-jumping');
  assert.ok(jumping);
  assert.equal(jumping.children[0], 'jumping');
  assert.equal(jumping.children[1].props.className, 'dpb-dots');
});

test('restorableItems only picks abnormally interrupted sessions', () => {
  const { module } = loadClientModule();
  const { restorableItems } = module.__test;
  const items = [
    { id: 'abnormal:1', source: 'abnormal' },
    { id: 'queue:1', source: 'queue', origin: 'manual' },
    { id: 'queue:2', source: 'queue', origin: 'model' },
    { id: 'scan:1', source: 'scan' },
  ];
  assert.deepEqual(
    restorableItems(items).map((item) => item.id),
    ['abnormal:1'],
  );
  assert.deepEqual(restorableItems([]), []);
});

test('Row renders three actions and no lifecycle chip', () => {
  const { module } = loadClientModule();
  const Row = module.__test.Row;
  const t = (key) => key;
  const item = {
    id: 'queue:1',
    source: 'queue',
    origin: 'manual',
    sessionId: 's',
    title: '标题',
    prompt: '说明',
    snippet: '详情',
    updatedAt: 1,
    state: 'done', // 旧数据里残留的字段也不该渲染成标签
  };

  const tree = Row({ item, t, onOpen() {}, onDismiss() {} });
  const head = tree.children[0].children[0];
  assert.equal(head.children.filter(Boolean).length, 2);
  const actions = tree.children.find(
    (child) => child && child.props && child.props.className === 'dpb-row-actions',
  );
  assert.deepEqual(
    actions.children.map((button) => button.children[0]),
    ['suggest', 'view', 'dismiss'],
  );
});

test('Row surfaces the first next step when a snapshot exists', () => {
  const { module } = loadClientModule();
  const { Row, nextStep } = module.__test;
  const t = zhT;
  const base = {
    id: 'queue:1',
    source: 'queue',
    origin: 'model',
    sessionId: 's',
    title: '标题',
    prompt: '说明',
    snippet: '详情',
    updatedAt: 1,
    state: 'pending',
  };
  const item = {
    ...base,
    snapshot: {
      nextSteps: ['补样式', '重跑测试'],
      filesTouched: ['client.js'],
      verifyCommand: 'node test/host.test.mjs',
      lastFailedCommand: '',
    },
  };

  const next = nextStep(item, t);
  assert.equal(next.text, '下一步：补样式（+1）');
  assert.match(next.full, /2\. 重跑测试/);
  assert.match(next.full, /文件：client\.js/);
  assert.match(next.full, /验证：node test\/host\.test\.mjs/);

  const row = Row({ item, t, expanded: true, onOpen() {}, onDismiss() {} });
  const nextNode = row.children[0].children.find(
    (child) => child && child.props && child.props.className === 'dpb-next',
  );
  assert.ok(nextNode, 'next-step line is rendered');
  const detailNode = row.children[0].children.find(
    (child) => child && child.props && child.props.className === 'dpb-detail',
  );
  assert.ok(detailNode, 'details are rendered on demand');
  assert.match(detailNode.children[0].children.join(''), /2\. 重跑测试/);

  assert.equal(nextStep({ ...base, snapshot: null }), null);
  assert.equal(nextStep({ ...base, snapshot: { nextSteps: [] } }), null);
});

test('resume button label is not replaced while undo is running', () => {
  const { module } = loadClientModule();
  const { resumeButtonLabel } = module.__test;
  const t = (key) => key;
  assert.equal(resumeButtonLabel(t, true, 'undo', 2), 'resumeAllCount');
  assert.equal(resumeButtonLabel(t, true, 'dismiss', 2), 'resumeAllCount');
  assert.equal(resumeButtonLabel(t, true, 'resume', 2), 'resuming');
  assert.equal(resumeButtonLabel(t, false, null, 0), 'resumeAll');
});

test('keyword input helpers accept one regex per line', () => {
  const { module } = loadClientModule();
  const { splitKeywordLines, joinKeywordLines } = module.__test;
  assert.deepEqual(splitKeywordLines('甲.*乙\n 丙 '), ['甲.*乙', '丙']);
  assert.deepEqual(splitKeywordLines(''), []);
  assert.equal(joinKeywordLines(['甲.*乙', '', '丙']), '甲.*乙\n丙');
  assert.deepEqual(splitKeywordLines(null), []);
  assert.equal(joinKeywordLines(null), '');
});

test('keyword helpers keep a stored regex with raw newlines on one line', () => {
  const { module } = loadClientModule();
  const { joinKeywordLines } = module.__test;
  const joined = joinKeywordLines(['重启后?[^。；\n]{0,6}(?:继续|验证)']);
  assert.equal(joined.split('\n').length, 1, '真实换行要被还原成 \\n，不能把一条正则拆成两行');
  assert.match(joined, /\[\^。；\\n\]/);
});

test('the settings view asks for include and exclude regex lists', () => {
  const module = loadForRender(source, [
    [
      'const [settingsOpen, setSettingsOpen] = React.useState(false);',
      'const [settingsOpen, setSettingsOpen] = React.useState(true);',
    ],
  ]);
  const Action = module.__test.AutoResumeAction;
  const tree = Action({ wide: true });
  const found = [];
  const visit = (node) => {
    if (node === null || node === undefined) return;
    if (Array.isArray(node)) {
      for (const child of node) visit(child);
      return;
    }
    if (typeof node !== 'object') return;
    if (node.type === 'textarea') found.push(node);
    if (typeof node.type === 'function') {
      visit(node.type(node.props));
      return;
    }
    for (const child of node.children ?? []) visit(child);
  };
  visit(tree);
  assert.equal(found.length, 2, '应有「纳入」「排除」两个正则输入框');
  assert.ok(source.includes('每行一个正则'), '提示应说明每行一个正则');
});

test('EN dictionary covers the settings placeholders without Chinese text', () => {
  const { module } = loadClientModule();
  const EN = module.__test.EN;
  for (const key of ['defaultPrefix', 'defaultKeywords', 'defaultExclude', 'resumeAllCount', 'fillCopied']) {
    assert.equal(typeof EN?.[key], 'string', key);
    assert.equal(/[\u4e00-\u9fff]/.test(EN[key]), false, `${key} 不能含中文`);
  }
  assert.equal(EN.resumeAllCount.includes('（'), false, '英文不能用全角括号');
});

test('Row shows the red missing badge next to the type tag', () => {
  const { module } = loadClientModule();
  const item = {
    id: 'queue:missing',
    source: 'queue',
    origin: 'manual',
    sessionId: 'gone',
    title: '已删会话',
    prompt: '继续',
    snippet: '继续',
    updatedAt: 1,
  };
  const tree = module.__test.Row({
    item,
    t: (key) => key,
    missing: true,
    onOpen() {},
    onDismiss() {},
  });
  const rowHead = tree.children[0].children[0];
  const badge = rowHead.children.find(
    (child) => child && child.props && child.props.className === 'dpb-missing',
  );
  assert.ok(badge, 'missing badge rendered');
  assert.equal(badge.children[0], 'missing');
});

test('the sidebar entry and its panel render without throwing', () => {
  const module = loadForRender(source);
  const Action = module.__test.AutoResumeAction;
  assert.equal(typeof Action, 'function');

  // AutoResumeAction 内部会渲染触发按钮 + 面板；任何未定义引用都会在这里抛。
  assert.doesNotThrow(() => renderTree(Action({ wide: true })));
});

test('snapshot labels follow the EN dictionary', () => {
  const { module } = loadClientModule();
  const { nextStep, EN } = module.__test;
  const t = (key, vars) => {
    const template = EN?.[key] ?? key;
    return String(template).replace(/\{(\w+)\}/g, (_, name) => String(vars?.[name] ?? ''));
  };
  const item = {
    snapshot: {
      nextSteps: ['补样式', '重跑测试'],
      filesTouched: ['client.js'],
      verifyCommand: 'npm test',
      lastFailedCommand: '',
    },
  };

  const next = nextStep(item, t);
  assert.equal(next.text, 'Next step: 补样式 (+1)');
  assert.match(next.full, /Files: client\.js/);
  assert.match(next.full, /Verify: npm test/);
});

test('expanded detail does not repeat snapshot metadata', () => {
  const { module } = loadClientModule();
  const Row = module.__test.Row;
  const t = zhT;
  const item = {
    id: 'queue:1',
    source: 'queue',
    origin: 'manual',
    sessionId: 's1',
    title: '标题',
    prompt: '说明',
    snippet: '摘要',
    updatedAt: 1,
    snapshot: {
      nextSteps: ['补样式', '重跑测试'],
      filesTouched: ['client.js'],
      verifyCommand: 'npm test',
      lastFailedCommand: 'node broken.mjs',
    },
  };
  const tree = Row({ item, t, expanded: true, onOpen() {}, onDismiss() {} });
  const main = tree.children[0];
  const detail = main.children.find(
    (child) => child && child.props && child.props.className === 'dpb-detail',
  );
  assert.ok(detail, 'detail block rendered');
  const text = detail.children[0].children[0];
  const count = (needle) => text.split(needle).length - 1;
  assert.equal(count('验证'), 1, text);
  assert.equal(count('上次失败'), 1, text);
  assert.equal(count('client.js'), 1, text);
});

test('missing badges expire and legacy string entries still load', () => {
  const { module, window } = loadClientModule();
  const { readStoredMissing } = module.__test;
  const key = 'dsh-planbox-dyb:missing';

  window.localStorage.setItem(key, JSON.stringify([{ id: 'old', at: 1 }]));
  assert.equal(readStoredMissing().size, 0);

  window.localStorage.setItem(key, JSON.stringify(['legacy-id']));
  assert.equal(readStoredMissing().has('legacy-id'), true);
});

test('pruneMissingState drops vanished, refreshed and expired badges', () => {
  const { module } = loadClientModule();
  const { pruneMissingState } = module.__test;
  const now = 1_000_000;
  const items = [
    { id: 'a', updatedAt: 10 },
    { id: 'b', updatedAt: 20 },
  ];
  const result = pruneMissingState(
    new Set(['a', 'b', 'gone']),
    new Map([
      ['a', now - 1000],
      ['b', now - 1000],
    ]),
    new Map([
      ['a', 10],
      ['b', 5], // 条目已刷新
    ]),
    items,
    now,
    600_000,
  );
  assert.deepEqual([...result.ids], ['a']);

  const expired = pruneMissingState(
    new Set(['a']),
    new Map([['a', now - 700_000]]),
    new Map([['a', 10]]),
    items,
    now,
    600_000,
  );
  assert.equal(expired.ids.size, 0);
});

test('panel renders the numeric auto-restart selector', () => {
  const module = loadForRender(source);
  const Panel = module.__test.Panel;
  const base = {
    t: (key) => key,
    items: [],
    loading: false,
    busy: null,
    busyAction: null,
    error: null,
    result: null,
    notice: null,
    missingIds: new Set(),
    pinnedId: null,
    jumpingId: null,
    undoCount: 0,
    onClose() {},
    onRefresh() {},
    onResume() {},
    onOpen() {},
    onDismiss() {},
    onSuggest() {},
    onDismissAll() {},
    onUndo() {},
    onToggleAutoResume() {},
  };
  const findAll = (node, className, found = []) => {
    if (node === null || node === undefined) return found;
    if (Array.isArray(node)) {
      for (const child of node) findAll(child, className, found);
      return found;
    }
    if (typeof node !== 'object') return found;
    if (node.props?.className === className) found.push(node);
    for (const child of node.children ?? []) findAll(child, className, found);
    return found;
  };
  const tree = Panel({
    ...base,
    auto: { autoResume: true, idleMinutes: 10, supervisor: true, pendingRestart: false, restartBlocked: false },
  });
  // 标题栏只留一个自动重启开关。
  const switches = findAll(tree, 'dpb-switch');
  assert.equal(switches.length, 1, '应有且仅有一个开关');
  assert.equal(switches[0].props.role, 'switch');
  assert.equal(switches[0].props['aria-checked'], 'true');
  assert.equal(typeof switches[0].props.onClick, 'function');
  assert.equal(findAll(tree, 'dpb-limit-value').length, 0, '不再显示次数');
});
test('panel shows a conflict banner when another resume plugin is installed', () => {
  const module = loadForRender(source);
  const Panel = module.__test.Panel;
  const base = {
    t: (key) => key,
    items: [],
    loading: false,
    busy: null,
    busyAction: null,
    error: null,
    result: null,
    notice: null,
    missingIds: new Set(),
    pinnedId: null,
    jumpingId: null,
    undoCount: 0,
    onClose() {},
    onRefresh() {},
    onResume() {},
    onOpen() {},
    onDismiss() {},
    onSuggest() {},
    onDismissAll() {},
    onUndo() {},
    onToggleAutoResume() {},
  };
  const findBanner = (node, found = []) => {
    if (node === null || node === undefined) return found;
    if (Array.isArray(node)) {
      for (const child of node) findBanner(child, found);
      return found;
    }
    if (typeof node !== 'object') return found;
    if (node.props?.className === 'dpb-banner') found.push(node);
    for (const child of node.children ?? []) findBanner(child, found);
    return found;
  };
  const tree = Panel({
    ...base,
    auto: {
      autoResume: true,
      idleMinutes: 10,
      supervisor: false,
      pendingRestart: false,
      restartBlocked: false,
      conflictPlugins: ['dsh-auto-resume'],
    },
  });
  const banners = findBanner(tree);
  assert.equal(banners.length, 1);
  assert.equal(banners[0].children[0], 'autoConflict');
});

test('stale tab detection compares process start times', () => {
  const { module } = loadClientModule();
  const { isStaleBoot } = module.__test;
  assert.equal(isStaleBoot('100:1700000000000', '200:1700000001000'), true);
  assert.equal(isStaleBoot('200:1700000001000', '100:1700000000000'), false);
  assert.equal(isStaleBoot('', '100:1700000000000'), false);
  assert.equal(isStaleBoot('100:5', '100:5'), false);
});

test('failed auto-resume items sort first and show a notice above actions', () => {
  const { module } = loadClientModule();
  const { Row, orderPending } = module.__test;
  const items = [
    { id: 'scan:old', sessionId: 'old', source: 'scan', title: '旧', updatedAt: 1 },
    { id: 'scan:new', sessionId: 'new', source: 'scan', title: '新', updatedAt: 99 },
  ];
  const ordered = orderPending(items, null, { 'scan:old': 'boom' });
  assert.equal(ordered.sessions[0].sessionId, 'old', '失败项所在会话应排最前');

  const tree = Row({
    item: { id: 'scan:old', sessionId: 'old', source: 'scan', snippet: '', title: '旧', updatedAt: 1 },
    t: (key) => key,
    expanded: true,
    autoFailure: 'boom',
    onAckAuto() {},
    onOpen() {},
    onDismiss() {},
  });
  const classes = tree.children.map((child) => child?.props?.className).filter(Boolean);
  assert.ok(classes.includes('dpb-auto-fail'));
  assert.ok(
    classes.indexOf('dpb-auto-fail') < classes.indexOf('dpb-row-actions'),
    '失败提示应在底部按钮上方',
  );
  const notice = tree.children.find((child) => child?.props?.className === 'dpb-auto-fail');
  assert.equal(notice.children[0].children[0], 'autoFailureHint');
  assert.equal(notice.children[1].children[0], 'autoFailureAck');
});

test('restart result banner shows success and failure with last time', () => {
  const module = loadForRender(source);
  const Panel = module.__test.Panel;
  const base = {
    t: (key) => key,
    items: [],
    loading: false,
    busy: null,
    busyAction: null,
    error: null,
    result: null,
    notice: null,
    missingIds: new Set(),
    pinnedId: null,
    jumpingId: null,
    undoCount: 0,
    onClose() {},
    onRefresh() {},
    onResume() {},
    onOpen() {},
    onDismiss() {},
    onSuggest() {},
    onDismissAll() {},
    onUndo() {},
    onToggleAutoResume() {},
  };
  const findBanner = (node, found = []) => {
    if (node === null || node === undefined) return found;
    if (Array.isArray(node)) {
      for (const child of node) findBanner(child, found);
      return found;
    }
    if (typeof node !== 'object') return found;
    if (typeof node.props?.className === 'string' && node.props.className.startsWith('dpb-banner')) {
      found.push(node);
    }
    for (const child of node.children ?? []) findBanner(child, found);
    return found;
  };
  const makeAuto = (lastAuto) => ({
    autoResume: true,
    idleMinutes: 10,
    supervisor: false,
    pendingRestart: false,
    restartBlocked: false,
    conflictPlugins: [],
    lastAuto,
  });

  const okTree = Panel({ ...base, auto: makeAuto({ at: 1796403338191, status: 'done', resumed: 2, failed: 0, message: '' }) });
  const okBanner = findBanner(okTree)[0];
  assert.ok(okBanner.props.className.includes('ok'));
  assert.equal(okBanner.children[0].children[0], 'autoRestartDone');
  assert.equal(okBanner.children[1].children[0], 'autoFailureAck');

  const badTree = Panel({ ...base, auto: makeAuto({ at: 1796403338191, status: 'error', resumed: 0, failed: 1, message: 'boom' }) });
  const badBanner = findBanner(badTree)[0];
  assert.ok(badBanner.props.className.includes('bad'));
  assert.equal(badBanner.children[0].children[0], 'autoRestartFailed');
  assert.equal(badBanner.children[1].children[0], 'autoFailureAck');
});

test('EN and ZH locale dictionaries stay in key parity', () => {
  const { module } = loadClientModule();
  const { locales } = module.__test;
  const zhKeys = Object.keys(locales.zh).sort();
  const enKeys = Object.keys(locales.en).sort();
  assert.deepEqual(enKeys, zhKeys, '中英词表键必须一致');
  const cjk = /[\u4e00-\u9fff]/;
  const leaked = enKeys.filter((key) => cjk.test(String(locales.en[key])));
  assert.deepEqual(leaked, [], '英文词表不应含中文');
});

test('panel keeps a bounded number of interactive controls', () => {
  const module = loadForRender(source);
  const Panel = module.__test.Panel;
  const item = (id) => ({
    id,
    source: 'scan',
    sessionId: id,
    title: id,
    snippet: 's',
    updatedAt: 1,
    anchor: { turn: 1, seq: 1, at: 1 },
  });
  const tree = Panel({
    t: (key) => key,
    items: [item('a'), item('b'), item('c'), item('d'), item('e')],
    loading: false,
    busy: null,
    busyAction: null,
    error: null,
    result: null,
    notice: null,
    missingIds: new Set(),
    pinnedId: null,
    jumpingId: null,
    undoCount: 0,
    auto: { autoResume: false, idleMinutes: 1, supervisor: false, pendingRestart: false, restartBlocked: false, conflictPlugins: [], lastAuto: null },
    onClose() {},
    onRefresh() {},
    onResume() {},
    onOpen() {},
    onDismiss() {},
    onSuggest() {},
    onDismissAll() {},
    onUndo() {},
    onToggleAutoResume() {},
    onAckAuto() {},
    onAckAutoBanner() {},
  });
  const count = (node) => {
    if (node === null || node === undefined || typeof node !== 'object') return 0;
    if (Array.isArray(node)) return node.reduce((sum, child) => sum + count(child), 0);
    if (typeof node.type === 'function') return count(node.type(node.props));
    const own = node.type === 'button' && typeof node.props?.onClick === 'function' ? 1 : 0;
    return own + (node.children ?? []).reduce((sum, child) => sum + count(child), 0);
  };
  // 5 条任务时头部 4 + 每行 3 + 底部 3 = 22；留 2 的余量防止误加控件。
  const total = count(tree);
  assert.ok(total <= 24, `按钮数量超出预算：${total}`);
});

test('batch restore button only appears for interrupted items and passes ids', () => {
  const module = loadForRender(source);
  const Panel = module.__test.Panel;
  const restored = [];
  const base = {
    t: (key) => key,
    loading: false,
    busy: null,
    busyAction: null,
    error: null,
    result: null,
    notice: null,
    missingIds: new Set(),
    pinnedId: null,
    jumpingId: null,
    undoCount: 0,
    auto: { autoResume: false, idleMinutes: 1, supervisor: false, pendingRestart: false, restartBlocked: false, conflictPlugins: [], lastAuto: null },
    onClose() {},
    onRefresh() {},
    onResume: (ids) => restored.push(ids),
    onOpen() {},
    onDismiss() {},
    onSuggest() {},
    onDismissAll() {},
    onUndo() {},
    onToggleAutoResume() {},
    onAckAuto() {},
    onAckAutoBanner() {},
  };
  const normal = Panel({ ...base, items: [{ id: 'scan:a', source: 'scan', sessionId: 'a', title: 'a', snippet: '', updatedAt: 1 }] });
  const findRestore = (node, found = []) => {
    if (node === null || node === undefined || typeof node !== 'object') return found;
    if (Array.isArray(node)) {
      for (const child of node) findRestore(child, found);
      return found;
    }
    if (typeof node.type === 'function') return findRestore(node.type(node.props), found);
    if (node.type === 'button' && Array.isArray(node.children) && String(node.children[0]).startsWith('resumeAll')) {
      found.push(node);
    }
    for (const child of node.children ?? []) findRestore(child, found);
    return found;
  };
  const disabled = findRestore(normal)[0];
  assert.ok(disabled);
  assert.equal(disabled.props.disabled, true);

  const withAbnormal = Panel({
    ...base,
    items: [
      { id: 'scan:a', source: 'scan', sessionId: 'a', title: 'a', snippet: '', updatedAt: 1 },
      { id: 'abnormal:b', source: 'abnormal', sessionId: 'b', title: 'b', snippet: '', updatedAt: 2 },
    ],
  });
  const button = findRestore(withAbnormal)[0];
  assert.equal(button.props.disabled, false);
  button.props.onClick();
  assert.deepEqual(restored, [['abnormal:b']]);
});

test('panel does not duplicate the countdown banner', () => {
  const module = loadForRender(source);
  const Panel = module.__test.Panel;
  const tree = Panel({
    t: (key) => key,
    items: [],
    loading: false,
    busy: null,
    busyAction: null,
    error: null,
    result: null,
    notice: null,
    missingIds: new Set(),
    pinnedId: null,
    jumpingId: null,
    undoCount: 0,
    auto: {
      autoResume: true,
      idleMinutes: 1,
      supervisor: false,
      pendingRestart: false,
      restartBlocked: false,
      conflictPlugins: [],
      lastAuto: null,
      restartAt: Date.now() + 30_000,
    },
    onClose() {},
    onRefresh() {},
    onResume() {},
    onOpen() {},
    onDismiss() {},
    onSuggest() {},
    onDismissAll() {},
    onUndo() {},
    onToggleAutoResume() {},
    onAckAuto() {},
    onAckAutoBanner() {},
    onRestartNow() {},
    onRestartCancel() {},
  });
  const find = (node, found = []) => {
    if (node === null || node === undefined || typeof node !== 'object') return found;
    if (Array.isArray(node)) {
      for (const child of node) find(child, found);
      return found;
    }
    if (typeof node.type === 'function') return find(node.type(node.props), found);
    if (typeof node.props?.className === 'string' && node.props.className.startsWith('dpb-banner')) found.push(node);
    for (const child of node.children ?? []) find(child, found);
    return found;
  };
  const banner = find(tree)[0];
  assert.equal(banner, undefined, '倒计时已改为对话消息，面板不再重复横幅');
});

test('stale-boot comparison retires only older tabs', () => {
  const module = loadForRender(source);
  const { isStaleBoot } = module.__test;
  assert.equal(isStaleBoot('100:1000', '200:2000'), true, '旧进程应判为过期');
  assert.equal(isStaleBoot('200:2000', '200:2000'), false, '同一进程不算过期');
  assert.equal(isStaleBoot('300:3000', '200:2000'), false, '新页不应被旧广播关掉');
  assert.equal(isStaleBoot('', '200:2000'), false, '未知 bootId 不误伤');
  assert.equal(isStaleBoot('100:abc', '200:2000'), false, '无效时间戳不误伤');
});


test('panel styles follow light/dark theme tokens', () => {
  assert.equal(source.includes('background:#e5484d'), false, '徽标不能写死浅色主题色');
  assert.equal(source.includes('color:#ff9a9d'), false, '错误色不能写死');
  assert.ok(source.includes('body[data-ds-dark-theme]'), '必须有深色主题变量');
  assert.ok(source.includes('--dpb-error'), '必须有主题变量');
});

test('restart banner timer stops once the deadline is in the past', () => {
  const { module } = loadClientModule();
  const delay = module.__test?.restartBannerDelay;
  assert.equal(typeof delay, 'function');
  assert.equal(delay(500, 1_000), 0, '已过期不再排定时器');
  assert.equal(delay(1_000, 1_000), 0, '到点不再每 500ms 重排');
  assert.equal(delay(1_001, 1_000), 801, '临近到点只唤醒一次');
  assert.equal(delay(5_000, 1_000), 4_800, '未来到点保持一次性唤醒');
});

test('restart banner latest-response gate rejects slow earlier responses', () => {
  const { module } = loadClientModule();
  const makeGate = module.__test?.createLatestGate;
  assert.equal(typeof makeGate, 'function');
  const gate = makeGate();
  const older = gate.begin();
  const newer = gate.begin();
  assert.equal(gate.isLatest(older), false, '慢的旧响应不得覆盖较新的状态');
  assert.equal(gate.isLatest(newer), true);
  const latest = gate.begin();
  assert.equal(gate.isLatest(newer), false, '更新的请求开始后旧请求失效');
  assert.equal(gate.isLatest(latest), true);
});

test('delayed countdown copy is available for both locales', () => {
  assert.ok(source.includes('countdownDelayedTitle'), '必须包含倒计时到点后的提示文案');
  assert.ok(source.includes('倒计时已到点'), '中文提示必须存在');
  assert.ok(source.includes('The countdown has ended'), '英文提示必须存在');
  const { module } = loadClientModule();
  assert.match(String(module.__test?.EN?.countdownDelayedTitle ?? ''), /countdown has ended/i);
});
