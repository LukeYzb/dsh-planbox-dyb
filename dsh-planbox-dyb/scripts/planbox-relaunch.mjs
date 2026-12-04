#!/usr/bin/env node
/**
 * 内置重启器：等旧 DSH 进程退出后，用原 argv / cwd / env 重新拉起。
 * 由插件以 detached 方式启动；日志写入 ~/.dsh/planbox/relaunch.log。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const logFile = path.join(os.homedir(), '.dsh', 'planbox', 'relaunch.log');

// 超过 1MB 先轮转一次，避免探针/频繁重启把日志撑大。
try {
  if (fs.statSync(logFile).size > 1_000_000) fs.renameSync(logFile, `${logFile}.1`);
} catch {
  /* 文件不存在 */
}

// 日志里会带启动 URL 的 token，创建即 0600，老文件也收紧。
try {
  fs.chmodSync(logFile, 0o600);
} catch {
  /* 文件还不存在 */
}

/** 追加一行日志；日志失败不影响重启。 */
function log(message) {
  try {
    fs.appendFileSync(logFile, `${new Date().toISOString()} ${message}\n`, { mode: 0o600 });
  } catch {
    /* 忽略 */
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 进程是否还活着。 */
function alive(target) {
  try {
    process.kill(target, 0);
    return true;
  } catch {
    return false;
  }
}

/** 等旧进程退出；超时返回 false。 */
async function waitGone(pid, timeoutMs) {
  const started = Date.now();
  while (alive(pid) && Date.now() - started < timeoutMs) await sleep(200);
  return !alive(pid);
}

async function main() {
  const pid = Number(process.env.PLANBOX_RELAUNCH_PID);
  const cwd = process.env.PLANBOX_RELAUNCH_CWD || process.cwd();
  let argv;
  try {
    argv = JSON.parse(process.env.PLANBOX_RELAUNCH_ARGV ?? '');
  } catch {
    log('argv 解析失败，放弃');
    process.exit(2);
  }
  if (!Number.isFinite(pid) || pid <= 0 || !Array.isArray(argv) || argv.length < 2) {
    log('缺少 PID 或 argv，放弃');
    process.exit(2);
  }

  log(`等待旧进程 ${pid} 退出`);
  if (!(await waitGone(pid, 60_000))) {
    log('旧进程 60s 内未退出，放弃');
    process.exit(3);
  }

  const [node, entry, ...rest] = argv;
  const env = { ...process.env };
  delete env.PLANBOX_RELAUNCH_PID;
  delete env.PLANBOX_RELAUNCH_ARGV;
  delete env.PLANBOX_RELAUNCH_CWD;

  // 把新进程的输出（含带 token 的启动 URL）追加到日志，避免自动重启后找不到入口。
  const output = fs.openSync(logFile, 'a', 0o600);
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const child = spawn(node || process.execPath, [entry, ...rest], {
        cwd,
        env,
        detached: true,
        stdio: ['ignore', output, output],
      });
      child.unref();
      log(`已重启（第 ${attempt} 次尝试），pid=${child.pid}`);
      fs.closeSync(output);
      return;
    } catch (error) {
      log(`重启失败（第 ${attempt} 次）：${error?.message ?? error}`);
      await sleep(1000);
    }
  }
  try {
    fs.closeSync(output);
  } catch {
    /* 已关闭 */
  }
  log('三次尝试均失败');
  process.exit(4);
}

void main();
