import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const source = fs.readFileSync(path.join(here, '..', 'client.js'), 'utf8');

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
  const window = { __ModuleLoader__: { load(definition) { window.definition = definition; } } };
  const run = new Function('window', 'document', source);
  run(window, fakeDocument);
  assert.ok(window.definition, 'client module registered through window.__ModuleLoader__');
  assert.equal(window.definition.id, 'dsh-planbox-dyb');

  const module = window.definition.factory((id) => {
    if (id === 'react') return fakeReact();
    if (id === 'react-dom') return { createPortal: () => null };
    throw new Error(`unexpected module ${id}`);
  });

  return { module, appended, fakeDocument };
}


/** 带 hooks 的假 React + 强制 open=true：用来真正执行组件体，抓未定义引用这类运行时错误。 */
function loadForRender(source) {
  const patched = source.replace(
    'const [open, setOpen] = React.useState(panelState.open);',
    'const [open, setOpen] = React.useState(true);',
  );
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

test('tagFor shows only manual registration as 已登记', () => {
  const { module } = loadClientModule();
  const tagFor = module.__test?.tagFor;
  assert.equal(typeof tagFor, 'function');

  assert.deepEqual(tagFor({ source: 'queue', origin: 'manual' }), {
    key: 'queueTag',
    className: 'queue',
  });
  assert.deepEqual(tagFor({ source: 'queue', origin: 'model' }), {
    key: 'scanTag',
    className: 'scan',
  });
  assert.deepEqual(tagFor({ source: 'scan' }), { key: 'scanTag', className: 'scan' });
  assert.deepEqual(tagFor({ source: 'abnormal' }), {
    key: 'abnormalTag',
    className: 'abnormal',
  });
});

test('groupBySession groups by session, orders by turn and recent visits', () => {
  const { module } = loadClientModule();
  const { groupBySession } = module.__test;

  const items = [
    { id: 'a', sessionId: 's1', turn: 3, updatedAt: 3, title: '会话一' },
    { id: 'b', sessionId: 's2', turn: 1, updatedAt: 5, title: '会话二' },
    { id: 'c', sessionId: 's1', turn: 1, updatedAt: 1, title: '会话一' },
  ];
  const groups = groupBySession(items, []);
  assert.deepEqual(groups.map((group) => group.sessionId), ['s2', 's1']);
  assert.deepEqual(groups[1].items.map((item) => item.id), ['c', 'a']);

  const recent = groupBySession(items, ['s1']);
  assert.equal(recent[0].sessionId, 's1'); // 最近点开的会话优先
});

test('detailLines renders prompt and snapshot fields', () => {
  const { module } = loadClientModule();
  const { detailLines } = module.__test;
  const t = (key) => key;
  const item = {
    id: 'queue:1',
    source: 'queue',
    prompt: '把样式补完',
    snippet: '摘要',
    snapshot: {
      nextSteps: ['第一步', '第二步'],
      filesTouched: ['client.js'],
      verifyCommand: 'npm test',
      lastFailedCommand: 'node x.mjs',
    },
  };
  const lines = detailLines(item, t);
  const byKey = Object.fromEntries(lines.map((line) => [line.key, line.value]));
  assert.equal(byKey.prompt, '把样式补完');
  assert.match(byKey.steps, /1\. 第一步/);
  assert.equal(byKey.files, 'client.js');
  assert.equal(byKey.verify, 'npm test');
  assert.equal(byKey.failed, 'node x.mjs');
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
  assert.equal(tree.props['data-expanded'], undefined);
  const expandedTree = Row({ item, t, busy: false, expanded: true, onOpen() {}, onDismiss() {} });
  assert.equal(expandedTree.props['data-expanded'], 'true');
  const actions = tree.children[1];
  assert.equal(actions.props.className, 'dpb-row-actions');
  assert.deepEqual(
    actions.children.map((button) => button.children[0]),
    ['suggest', 'view', 'dismiss'],
  );
  assert.equal(actions.children[0].props.disabled, true); // 忙碌时「建议」也禁用
  assert.equal(actions.children[2].props.disabled, true);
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

  assert.deepEqual(languages.sort(), ['planbox:en', 'planbox:zh']);
  assert.ok(effects.some((label) => /styles/.test(label)));
  assert.ok(effects.some((label) => /dictionaries/.test(label)));
  assert.equal(appended.length, 1);
  assert.equal(appended[0].tag, 'style');
  assert.equal(appended[0].dataset.plugin, 'dsh-planbox-dyb');
  assert.match(appended[0].textContent, /\.dpb-panel/);
  assert.match(appended[0].textContent, /\.dpb-tail-btn/);
});

test('clicking the row opens the session while row actions stay isolated', () => {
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
  const tree = Row({
    item,
    t,
    onOpen: (sessionId, id) => opened.push([sessionId, id]),
    onDismiss: (id) => dismissed.push(id),
  });

  assert.equal(tree.props.role, 'button');
  assert.equal(tree.props.tabIndex, 0);
  assert.equal(tree.props['aria-label'], 'view');

  // 点整行 = 点「查看」
  tree.props.onClick({});
  assert.deepEqual(opened, [['session-1', 'queue:1']]);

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

  // 行内按钮阻止冒泡，各自只做自己的事
  const actions = tree.children[1];
  const stopped = [];
  const suggested = [];
  const withSuggest = Row({
    item,
    t,
    onOpen: (sessionId, id) => opened.push([sessionId, id]),
    onDismiss: (id) => dismissed.push(id),
    onSuggest: (target) => suggested.push(target.id),
  }).children[1];
  withSuggest.children[0].props.onClick({ stopPropagation: () => stopped.push('suggest') });
  assert.deepEqual(suggested, ['queue:1']);

  const toggled = [];
  const withDetail = Row({
    item,
    t,
    onOpen: (sessionId, id) => opened.push([sessionId, id]),
    onDismiss: (id) => dismissed.push(id),
    onSuggest: (target) => suggested.push(target.id),
    onToggleDetail: (id) => toggled.push(id),
  }).children[1];
  withDetail.children[1].props.onClick({ stopPropagation: () => stopped.push('detail') });
  actions.children[2].props.onClick({ stopPropagation: () => stopped.push('dismiss') });

  assert.deepEqual(stopped, ['suggest', 'detail', 'dismiss']);
  assert.deepEqual(toggled, ['queue:1']); // 「详情」只展开，不跳转
  assert.deepEqual(dismissed, ['queue:1']);
  assert.equal(opened.length, 3); // 行内按钮都不会误触发整行跳转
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
  const actions = tree.children[1];
  assert.deepEqual(
    actions.children.map((button) => button.children[0]),
    ['suggest', 'view', 'dismiss'],
  );
});

test('Row surfaces the first next step when a snapshot exists', () => {
  const { module } = loadClientModule();
  const { Row, nextStep } = module.__test;
  const t = (key) => key;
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

  const next = nextStep(item);
  assert.equal(next.text, '下一步：补样式（+1）');
  assert.match(next.full, /2\. 重跑测试/);
  assert.match(next.full, /文件：client\.js/);
  assert.match(next.full, /验证：node test\/host\.test\.mjs/);

  const row = Row({ item, t, onOpen() {}, onDismiss() {} });
  const nextNode = row.children[0].children.find(
    (child) => child && child.props && child.props.className === 'dpb-next',
  );
  assert.ok(nextNode, 'next-step line is rendered');
  assert.equal(nextNode.props.title, next.full);

  assert.equal(nextStep({ ...base, snapshot: null }), null);
  assert.equal(nextStep({ ...base, snapshot: { nextSteps: [] } }), null);
});

test('the sidebar entry and its panel render without throwing', () => {
  const module = loadForRender(source);
  const Action = module.__test.AutoResumeAction;
  assert.equal(typeof Action, 'function');

  // AutoResumeAction 内部会渲染触发按钮 + 面板；任何未定义引用都会在这里抛。
  assert.doesNotThrow(() => renderTree(Action({ wide: true })));
});

test('anchorLabel renders the conversation turn and message seq', () => {
  const { module } = loadClientModule();
  const { anchorLabel } = module.__test;
  const t = (key, params) =>
    key === 'turnWithSeq' ? `第 ${params.n} 轮 · #${params.seq}` : `第 ${params.n} 轮`;

  assert.equal(anchorLabel({ anchor: { turn: 2, seq: 12 } }, t), '第 2 轮 · #12');
  assert.equal(anchorLabel({ anchor: { turn: 3, seq: 0 } }, t), '第 3 轮');
  assert.equal(anchorLabel({ anchor: null }, t), '');
  assert.equal(anchorLabel({}, t), '');
});

test('Row renders the anchor chip when the item has one', () => {
  const { module } = loadClientModule();
  const Row = module.__test.Row;
  const t = (key) => (key === 'turnWithSeq' ? '第 2 轮 · #12' : key);
  const item = {
    id: 'queue:1',
    source: 'queue',
    origin: 'manual',
    sessionId: 's1',
    title: '标题',
    prompt: '说明',
    snippet: '详情',
    updatedAt: 1,
    anchor: { turn: 2, seq: 12, at: 1, messageId: 'm1' },
  };
  const tree = Row({ item, t, onOpen() {}, onDismiss() {} });
  const meta = tree.children[0].children.find(
    (child) => child && child.props && child.props.className === 'dpb-meta',
  );
  assert.ok(meta, 'meta row exists');
  const chip = meta.children.find(
    (child) => child && child.props && child.props.className === 'dpb-anchor',
  );
  assert.ok(chip, 'anchor chip rendered');
  assert.equal(chip.children[0], '第 2 轮 · #12');
});

test('turnLabels covers Chinese and English turn navigation labels', () => {
  const { module } = loadClientModule();
  const labels = module.__test.turnLabels(7);
  assert.ok(labels.includes('跳转到第 7 轮'));
  assert.ok(labels.includes('加载并跳转到第 7 轮'));
  assert.ok(labels.some((label) => /turn 7/i.test(label)));
});

test('Row shows the jumping indicator while navigating', () => {
  const { module } = loadClientModule();
  const Row = module.__test.Row;
  const t = (key) => key;
  const item = {
    id: 'queue:1',
    source: 'queue',
    origin: 'manual',
    sessionId: 's1',
    title: '标题',
    prompt: '说明',
    snippet: '详情',
    updatedAt: 1,
    anchor: { turn: 2, seq: 5 },
  };
  const tree = Row({ item, t, jumping: true, onOpen() {}, onDismiss() {} });
  const head = tree.children[0].children[0];
  const chip = head.children.find(
    (child) => child && child.props && child.props.className === 'dpb-jumping',
  );
  assert.ok(chip, 'jumping chip rendered');
  assert.equal(chip.children[0], 'jumping');
});
