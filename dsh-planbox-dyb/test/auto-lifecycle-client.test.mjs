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

/** 只加载模块并取 __test 里的纯函数；不执行组件。 */
function loadClientModule() {
  const fakeDocument = {
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
    createElement(tag) {
      return { tag, dataset: {}, textContent: '', parentNode: null };
    },
    head: { appendChild() {} },
    body: {},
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
  new Function('window', 'document', source)(window, fakeDocument);
  assert.ok(window.definition, 'client module registered through window.__ModuleLoader__');
  return window.definition.factory((id) => {
    if (id === 'react') return fakeReact();
    if (id === 'react-dom') return { createPortal: () => null };
    throw new Error(`unexpected module ${id}`);
  });
}

/** 带 hooks 的假 React + 强制打开设置/面板，用来真正执行组件体。 */
function loadForRender(patches = []) {
  let patched = source.replace(
    'const [open, setOpen] = React.useState(panelState.open);',
    'const [open, setOpen] = React.useState(true);',
  );
  for (const [from, to] of patches) {
    const next = patched.replace(from, to);
    assert.notEqual(next, patched, `patch did not apply: ${from}`);
    patched = next;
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

function collectElements(node, predicate, found = []) {
  if (node === null || node === undefined || typeof node !== 'object') return found;
  if (Array.isArray(node)) {
    for (const child of node) collectElements(child, predicate, found);
    return found;
  }
  if (predicate(node)) found.push(node);
  if (typeof node.type === 'function') {
    collectElements(node.type(node.props), predicate, found);
    return found;
  }
  for (const child of node.children ?? []) collectElements(child, predicate, found);
  return found;
}

function renderPanel(module) {
  const Action = module.__test.AutoResumeAction;
  assert.equal(typeof Action, 'function');
  return Action({ wide: true });
}

// ---------------------------------------------------------------------------
// 5. 关键词设置（客户端解析与渲染）
// ---------------------------------------------------------------------------

test('keyword input helpers split commas, 顿号 and newlines and join with 、', () => {
  const { __test } = loadClientModule();
  const { splitKeywordLines, joinKeywordLines } = __test;
  const nl = String.fromCharCode(10);
  const crlf = String.fromCharCode(13) + nl;

  assert.deepEqual(
    splitKeywordLines(` 重启后继续，重启后复验、重启完再继续;resume after restart；继续检查${crlf}${crlf}  `),
    ['重启后继续', '重启后复验', '重启完再继续', 'resume after restart', '继续检查'],
  );
  assert.deepEqual(splitKeywordLines('a,,b、 、c'), ['a', 'b', 'c']);
  assert.deepEqual(splitKeywordLines(''), []);
  assert.deepEqual(splitKeywordLines(null), []);
  assert.deepEqual(splitKeywordLines(undefined), []);

  assert.equal(joinKeywordLines([' 重启后继续 ', '', '不用重启']), '重启后继续、不用重启');
  assert.equal(joinKeywordLines(['CUSTOM', '  ']), 'CUSTOM');
  assert.equal(joinKeywordLines([]), '');
  assert.equal(joinKeywordLines(null), '');
});

test('keyword settings render two single-line inputs with default placeholders', () => {
  const module = loadForRender([
    [
      'const [settingsOpen, setSettingsOpen] = React.useState(false);',
      'const [settingsOpen, setSettingsOpen] = React.useState(true);',
    ],
  ]);
  const tree = renderPanel(module);
  const inputs = collectElements(tree, (node) => node.type === 'input');
  const textareas = collectElements(tree, (node) => node.type === 'textarea');

  assert.equal(inputs.length, 2);
  assert.equal(textareas.length, 0, '关键词编辑必须是单行输入，不能退化成 textarea');
  assert.deepEqual(
    inputs.map((node) => node.props.id),
    ['dpb-keywords', 'dpb-exclude-keywords'],
  );
  for (const input of inputs) {
    assert.equal(input.props.type, 'text');
    assert.equal(input.props.rows, undefined);
    assert.equal(input.props.value, '', '默认词表时输入框留空');
  }
  assert.equal(inputs[0].props.placeholder, '默认：重启后继续、重启后复验');
  assert.equal(inputs[1].props.placeholder, '默认：不排除');
});

test('keyword settings show configured words joined with 、 and their placeholders', () => {
  const module = loadForRender([
    [
      'const [settingsOpen, setSettingsOpen] = React.useState(false);',
      'const [settingsOpen, setSettingsOpen] = React.useState(true);',
    ],
    [
      'const [settingsDraft, setSettingsDraft] = React.useState({ keywords: "", excludeKeywords: "" });',
      'const [settingsDraft, setSettingsDraft] = React.useState({ keywords: "自定义、另一个", excludeKeywords: "不用重启" });',
    ],
    [
      'const [settingsDefaults, setSettingsDefaults] = React.useState({ keywords: "", excludeKeywords: "" });',
      'const [settingsDefaults, setSettingsDefaults] = React.useState({ keywords: "默认一、默认二", excludeKeywords: "默认排除" });',
    ],
  ]);
  const inputs = collectElements(renderPanel(module), (node) => node.type === 'input');
  assert.equal(inputs.length, 2);
  assert.equal(inputs[0].props.value, '自定义、另一个');
  assert.equal(inputs[1].props.value, '不用重启');
  assert.equal(inputs[0].props.placeholder, '默认：默认一、默认二');
  assert.equal(inputs[1].props.placeholder, '默认：默认排除');
});

// ---------------------------------------------------------------------------
// 6. 旧标签页关闭
// ---------------------------------------------------------------------------

test('stale boot comparison uses process start time and ignores pid or malformed ids', () => {
  const { __test } = loadClientModule();
  const { bootStartedAt, isStaleBoot } = __test;

  assert.equal(bootStartedAt('123:1700000000123'), 1700000000123);
  assert.equal(bootStartedAt('123'), 0);
  assert.equal(bootStartedAt('123:'), 0);
  assert.equal(bootStartedAt('123:not-a-number'), 0);
  assert.equal(bootStartedAt(''), 0);
  assert.equal(bootStartedAt(undefined), 0);

  assert.equal(isStaleBoot('100:1700000000000', '200:1700000000001'), true, '新进程启动更晚');
  assert.equal(isStaleBoot('200:1700000000001', '100:1700000000000'), false, '本页比对方新');
  assert.equal(isStaleBoot('100:1700000000000', '200:1700000000000'), false, '同毫秒启动不算过期');
  assert.equal(isStaleBoot('100:1700000000000', ''), false);
  assert.equal(isStaleBoot('', '100:1700000000000'), false);
  assert.equal(isStaleBoot('100:not-a-time', '200:1700000000000'), false, '本页启动时间不可读时不关闭');
  assert.equal(isStaleBoot('100:1700000000000', '200:not-a-time'), false, '对方启动时间不可读时不关闭');
  assert.equal(isStaleBoot('100:0', '200:1'), false, '启动时间 0 不参与比较');
});
