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
  assert.equal(window.definition.id, 'dsh-auto-resume-dyb');

  const module = window.definition.factory((id) => {
    if (id === 'react') return fakeReact();
    if (id === 'react-dom') return { createPortal: () => null };
    throw new Error(`unexpected module ${id}`);
  });

  return { module, appended, fakeDocument };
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

test('restorableItems only selects initial abnormal tasks', () => {
  const { module } = loadClientModule();
  const restorableItems = module.__test?.restorableItems;
  assert.equal(typeof restorableItems, 'function');

  const items = [
    { id: 'abnormal:pending', source: 'abnormal', state: 'pending' },
    { id: 'abnormal:fresh', source: 'abnormal' },
    { id: 'abnormal:resuming', source: 'abnormal', state: 'resuming' },
    { id: 'abnormal:done', source: 'abnormal', state: 'done' },
    { id: 'abnormal:failed', source: 'abnormal', state: 'failed' },
    { id: 'queue:pending', source: 'queue', origin: 'manual', state: 'pending' },
    { id: 'scan:s1', source: 'scan' },
  ];
  assert.deepEqual(
    restorableItems(items).map((item) => item.id),
    ['abnormal:pending', 'abnormal:fresh'],
  );
});

test('groupPending keeps manual registrations above everything automatic', () => {
  const { module } = loadClientModule();
  const groupPending = module.__test?.groupPending;
  assert.equal(typeof groupPending, 'function');

  const groups = groupPending([
    { id: 'scan:1', source: 'scan' },
    { id: 'queue:manual', source: 'queue', origin: 'manual' },
    { id: 'queue:model', source: 'queue', origin: 'model' },
    { id: 'abnormal:1', source: 'abnormal' },
    { id: 'scan:2', source: 'scan' },
  ]);
  assert.deepEqual(
    groups.registered.map((item) => item.id),
    ['queue:manual'],
  );
  assert.deepEqual(
    groups.abnormal.map((item) => item.id),
    ['abnormal:1'],
  );
  assert.deepEqual(
    groups.scanned.map((item) => item.id),
    ['scan:1', 'queue:model', 'scan:2'],
  );
});

test('orderPending pins the viewed item above both sections', () => {
  const { module } = loadClientModule();
  const orderPending = module.__test?.orderPending;
  assert.equal(typeof orderPending, 'function');

  const items = [
    { id: 'queue:manual', source: 'queue', origin: 'manual' },
    { id: 'queue:model', source: 'queue', origin: 'model' },
    { id: 'scan:1', source: 'scan' },
    { id: 'abnormal:1', source: 'abnormal' },
  ];
  const ordered = orderPending(items, 'scan:1');
  assert.equal(ordered.pinned.id, 'scan:1');
  assert.deepEqual(
    ordered.registered.map((item) => item.id),
    ['queue:manual'],
  );
  assert.deepEqual(
    ordered.abnormal.map((item) => item.id),
    ['abnormal:1'],
  );
  assert.deepEqual(
    ordered.scanned.map((item) => item.id),
    ['queue:model'],
  );

  const none = orderPending(items, null);
  assert.equal(none.pinned, null);
  assert.equal(
    none.registered.length + none.abnormal.length + none.scanned.length,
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
  const actions = tree.children[1];
  assert.equal(actions.props.className, 'dar-row-actions');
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
  assert.equal(tail.id, 'auto-resume-tail');
  assert.equal(tail.order, -10);
  assert.equal(typeof tail.inject, 'function');
  assert.deepEqual(tail.inject('session-1'), { sessionId: 'session-1' });
  assert.equal(typeof tail.component, 'function');

  const footer = specs.get('sidebar.footer.action');
  assert.equal(footer.id, 'auto-resume');
  assert.equal(footer.order, 20);
  assert.equal(footer.locale, 'auto-resume');
  assert.equal(typeof footer.component, 'function');

  assert.deepEqual(languages.sort(), ['auto-resume:en', 'auto-resume:zh']);
  assert.ok(effects.some((label) => /styles/.test(label)));
  assert.ok(effects.some((label) => /dictionaries/.test(label)));
  assert.equal(appended.length, 1);
  assert.equal(appended[0].tag, 'style');
  assert.equal(appended[0].dataset.plugin, 'dsh-auto-resume-dyb');
  assert.match(appended[0].textContent, /\.dar-panel/);
  assert.match(appended[0].textContent, /\.dar-tail-btn/);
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

  actions.children[1].props.onClick({ stopPropagation: () => stopped.push('view') });
  actions.children[2].props.onClick({ stopPropagation: () => stopped.push('dismiss') });

  assert.deepEqual(stopped, ['suggest', 'view', 'dismiss']);
  assert.deepEqual(dismissed, ['queue:1']);
  assert.equal(opened.length, 4); // 行内三个按钮都不会误触发整行跳转
});

test('done tasks leave the active sections and land in their own group', () => {
  const { module } = loadClientModule();
  const { groupPending, isDone } = module.__test;

  const items = [
    { id: 'queue:a', source: 'queue', origin: 'manual', state: 'pending' },
    { id: 'queue:b', source: 'queue', origin: 'model', state: 'resuming' },
    { id: 'queue:c', source: 'queue', origin: 'manual', state: 'done' },
    { id: 'scan:s', source: 'scan' },
    { id: 'abnormal:x', source: 'abnormal' },
  ];

  assert.equal(isDone(items[2]), true);
  assert.equal(isDone(items[0]), false);
  assert.equal(isDone(items[3]), false);

  const groups = groupPending(items);
  assert.deepEqual(groups.registered.map((item) => item.id), ['queue:a']);
  assert.deepEqual(groups.scanned.map((item) => item.id), ['queue:b', 'scan:s']);
  assert.deepEqual(groups.abnormal.map((item) => item.id), ['abnormal:x']);
  assert.deepEqual(groups.done.map((item) => item.id), ['queue:c']);
});

test('Row shows the lifecycle chip only for queue items past pending', () => {
  const { module } = loadClientModule();
  const Row = module.__test.Row;
  const t = (key) => key;
  const base = {
    id: 'queue:1',
    source: 'queue',
    origin: 'manual',
    sessionId: 's',
    title: '标题',
    prompt: '说明',
    snippet: '详情',
    updatedAt: 1,
  };
  const head = (item) =>
    Row({ item, t, onOpen() {}, onDismiss() {} }).children[0].children[0];

  // 未推进到 pending 之后时不渲染状态标签（第三个子节点是 null 占位）
  assert.equal(head({ ...base, state: 'pending' }).children[2], null);
  assert.equal(head({ ...base, source: 'scan', state: 'done' }).children[2], null);

  const running = head({ ...base, state: 'resuming' });
  assert.equal(running.children.filter(Boolean).length, 3);
  assert.equal(running.children[2].props.className, 'dar-state dar-state-resuming');
  assert.equal(running.children[2].children[0], 'stateResuming');

  const failed = head({ ...base, state: 'failed' });
  assert.equal(failed.children[2].children[0], 'stateFailed');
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
    (child) => child && child.props && child.props.className === 'dar-next',
  );
  assert.ok(nextNode, 'next-step line is rendered');
  assert.equal(nextNode.props.title, next.full);

  assert.equal(nextStep({ ...base, snapshot: null }), null);
  assert.equal(nextStep({ ...base, snapshot: { nextSteps: [] } }), null);
});
