#!/usr/bin/env node
/** 双设备验证 runner：拉取、执行本设备任务、写结果、可选推送。 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const pluginDir = path.join(root, 'dsh-planbox-dyb');
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};
const device = option('--device', process.env.DSH_VALIDATION_DEVICE ?? '');
const loop = args.includes('--loop');
const push = args.includes('--push');
const pull = !args.includes('--no-pull');
const intervalSeconds = Math.max(5, Number(option('--interval', '45')) || 45);
if (!['mac', 'win'].includes(device)) {
  console.error('用法: node validate-device.mjs --device mac|win [--loop] [--push] [--interval 45]');
  process.exit(2);
}

const readJson = (file, fallback) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
};
const writeJson = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
};
const redact = (text) => String(text ?? '')
  .replace(/(https?:\/\/[^\s?]+)\?[^\s]*token=[^\s&]+/gi, '$1?token=***')
  .replace(/([?&](?:token|auth|key)=)[^&\s]+/gi, '$1***')
  .replace(/(Authorization:\s*Bearer\s+)[^\s]+/gi, '$1***')
  .replace(/(Cookie:\s*)[^\n]+/gi, '$1***')
  .replace(/\bsk-[A-Za-z0-9_-]{10,}/g, 'sk-***');
const tail = (text, limit = 4000) => {
  const value = redact(text);
  return value.length > limit ? `…${value.slice(-limit)}` : value;
};
const git = (gitArgs, cwd = root, allowFail = false) => {
  try {
    return execFileSync('git', gitArgs, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    if (allowFail) return '';
    throw error;
  }
};
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const commandParts = (command) => command.map((part) => (part === 'npm' ? npm : part));

const lockFile = path.join(root, 'validation', `.lock-${device}`);
const acquireLock = () => {
  try { fs.writeFileSync(lockFile, JSON.stringify({ pid: process.pid, at: Date.now() }), { flag: 'wx' }); return true; }
  catch {
    const old = readJson(lockFile, null);
    if (old && Date.now() - Number(old.at ?? 0) > 30 * 60 * 1000) {
      fs.rmSync(lockFile, { force: true });
      return acquireLock();
    }
    return false;
  }
};
const releaseLock = () => { try { fs.rmSync(lockFile, { force: true }); } catch {} };

const pullLatest = () => {
  if (!pull) return true;
  try { git(['pull', '--rebase', '--autostash']); return true; }
  catch (error) { console.warn('git pull 失败，稍后重试:', tail(error.stderr ?? error.message, 600)); return false; }
};

const runCommand = (command, cwd) => {
  const started = Date.now();
  const parts = commandParts(command);
  // Windows 的 npm.cmd 需要 shell；普通 node/git 保持 execFile 语义。
  const needsShell = process.platform === 'win32' && /\.cmd$/i.test(parts[0]);
  try {
    const output = execFileSync(parts[0], parts.slice(1), {
      cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 20 * 60 * 1000,
      ...(needsShell ? { shell: true } : {}),
    });
    return { command: command.join(' '), code: 0, seconds: ((Date.now() - started) / 1000).toFixed(1), output: tail(output) };
  } catch (error) {
    return {
      command: command.join(' '), code: Number(error.status ?? 1),
      seconds: ((Date.now() - started) / 1000).toFixed(1),
      output: tail(`${error.stdout ?? ''}\n${error.stderr ?? error.message}`),
    };
  }
};

const doneIds = (resultFile) => {
  const previous = readJson(resultFile, { tasks: [] });
  return new Set((previous.tasks ?? []).filter((task) => task.status !== 'pending').map((task) => task.id));
};

const writeResult = (round, tasks) => {
  const resultFile = path.join(root, 'validation', 'results', `${device}.json`);
  const previous = readJson(resultFile, { tasks: [] });
  const merged = new Map((previous.tasks ?? []).map((task) => [task.id, task]));
  for (const task of tasks) merged.set(task.id, task);
  const value = {
    version: 1,
    device,
    round,
    commit: git(['rev-parse', '--short', 'HEAD'], root, true).trim(),
    platform: `${process.platform}/${process.arch}`,
    hostname: os.hostname(),
    node: process.version,
    ranAt: new Date().toISOString(),
    tasks: [...merged.values()],
  };
  writeJson(resultFile, value);
  const evidenceDir = path.join(root, 'validation', 'evidence', `round-${round}`);
  fs.mkdirSync(evidenceDir, { recursive: true });
  const lines = [
    `# ${device} · round ${round}`, '',
    `- commit: \`${value.commit}\``, `- platform: ${value.platform}`, `- hostname: ${value.hostname}`, `- node: ${value.node}`, '',
    ...tasks.map((task) => {
      if (task.kind === 'manual') return `## ${task.id} (manual)\n\n${(task.checklist ?? []).map((item) => `- [ ] ${item}`).join('\n')}\n`;
      return `## ${task.id}\n\n\`\`\`\n${(task.commands ?? []).map((cmd) => `$ ${cmd.command} → ${cmd.code}\n${cmd.output}`).join('\n\n')}\n\`\`\`\n`;
    }),
  ];
  fs.writeFileSync(path.join(evidenceDir, `${device}.md`), lines.join('\n'), 'utf8');
  return resultFile;
};

const commitPush = (resultFile, round) => {
  if (!push) return;
  const evidenceDir = path.join(root, 'validation', 'evidence', `round-${round}`);
  git(['add', path.relative(root, resultFile), path.relative(root, evidenceDir)]);
  try { git(['commit', '-m', `validation(${device}): round ${round} [skip ci]`]); }
  catch { return; }
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try { git(['push']); return; }
    catch { pullLatest(); }
  }
  console.warn('推送失败，保留本地提交');
};

const runTask = (task, round) => {
  if (task.kind === 'manual') {
    return { id: task.id, kind: 'manual', mode: task.mode, status: 'needs-human', checklist: task.checklist ?? [] };
  }
  const cwd = task.cwd ? path.join(root, task.cwd) : root;
  const commands = Array.isArray(task.commands) && task.commands.length > 0
    ? task.commands
    : [['npm', 'test']];
  const runs = commands.map((command) => runCommand(command, cwd));
  return {
    id: task.id, kind: 'automated', mode: task.mode,
    status: runs.every((run) => run.code === 0) ? 'passed' : 'failed',
    commands: runs,
  };
};

const runOnce = () => {
  if (!pullLatest()) return false;
  const state = readJson(path.join(root, 'validation', 'state.json'), {});
  if (state.stop === true) { console.log('[validation] state.stop=true，退出'); return 'stop'; }
  const queue = readJson(path.join(root, 'validation', 'queue.json'), { tasks: [] });
  const resultFile = path.join(root, 'validation', 'results', `${device}.json`);
  const done = doneIds(resultFile);
  const pending = (queue.tasks ?? []).filter((task) => task.device === device && !done.has(task.id));
  if (pending.length === 0) { console.log('[validation] 没有本设备的 pending 任务'); return false; }
  console.log(`[validation] round ${queue.round ?? state.round ?? '?'}：${pending.length} 个任务`);
  const results = pending.map((task) => runTask(task, queue.round ?? state.round ?? 0));
  writeResult(queue.round ?? state.round ?? 0, results);
  commitPush(resultFile, queue.round ?? state.round ?? 0);
  return true;
};

if (!acquireLock()) {
  console.error(`[validation] ${device} 已有 runner 在运行（${lockFile}）`);
  process.exit(3);
}
try {
  if (!loop) {
    runOnce();
  } else {
    for (;;) {
      const outcome = runOnce();
      if (outcome === 'stop') break;
      await new Promise((resolve) => setTimeout(resolve, intervalSeconds * 1000));
    }
  }
} finally {
  releaseLock();
}
