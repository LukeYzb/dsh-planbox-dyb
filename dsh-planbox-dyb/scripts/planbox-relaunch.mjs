#!/usr/bin/env node
/**
 * 内置重启器：等旧 DSH 进程退出后，用原 argv / cwd / env 重新拉起。
 * 由插件以 detached 方式启动；日志写入 ~/.dsh/planbox/relaunch.log。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createLineScrubber } from './redact.mjs';

// 与宿主保持一致的数据目录解析：自定义 DSH_PLANBOX_DIR 时日志不能写回真实 HOME。
// 空字符串视为未设置：否则日志会写到进程 CWD。
const configured =
  process.env.DSH_PLANBOX_DIR?.trim() || process.env.DSH_AUTO_RESUME_DIR?.trim();
const dataDir = configured || path.join(os.homedir(), '.dsh', 'planbox');
const logFile = path.join(dataDir, 'relaunch.log');

// 数据目录可能还没建（自定义 HOME / 首次运行）：先补上，别让日志静默丢掉。
try {
  fs.mkdirSync(path.dirname(logFile), { recursive: true, mode: 0o700 });
} catch {
  /* 建不出来时 log() 自己会吞掉写入错误 */
}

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

// 同一时刻只允许一个内置重启器：并发实例会在旧进程退出后同时拉起多个宿主。
// 锁文件放数据目录；持有者 PID 已不存在或锁过旧时自动回收，避免崩溃后永久卡住。
const lockFile = path.join(dataDir, 'relaunch.lock');
let lockOwned = false;

function acquireLock() {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = fs.openSync(lockFile, 'wx', 0o600);
      fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, at: Date.now() }), 'utf8');
      fs.closeSync(fd);
      lockOwned = true;
      return true;
    } catch (error) {
      if (error?.code !== 'EEXIST') {
        // 数据目录不可写时不把重启卡死；仍然继续，但记录原因。
        log(`无法获取 relaunch 锁：${error?.message ?? error}`);
        return true;
      }
      let holder = null;
      try {
        holder = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
      } catch {
        /* 锁文件损坏按过期处理 */
      }
      const holderPid = Number(holder?.pid ?? 0) || 0;
      const holderAt = Number(holder?.at ?? 0) || 0;
      const stale =
        holderPid <= 0 ||
        !alive(holderPid) ||
        (holderAt > 0 && Date.now() - holderAt > 120_000);
      if (stale) {
        try {
          fs.unlinkSync(lockFile);
        } catch {
          /* 已被别的实例清理 */
        }
        continue;
      }
      log(`另一个重启器正在运行（pid=${holderPid}），本次放弃`);
      return false;
    }
  }
  log('relaunch 锁竞争失败，放弃');
  return false;
}

function releaseLock() {
  if (!lockOwned) return;
  lockOwned = false;
  try {
    fs.unlinkSync(lockFile);
  } catch {
    /* 已不存在 */
  }
}

process.on('exit', releaseLock);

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
  if (!acquireLock()) process.exit(0);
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

  const waitMs = Math.max(1_000, Number(process.env.PLANBOX_RELAUNCH_WAIT_MS) || 15_000);
  log(`等待旧进程 ${pid} 退出`);
  if (!(await waitGone(pid, waitMs))) {
    if (process.env.PLANBOX_RELAUNCH_ALLOW_KILL !== '1') {
      log('旧进程未退出，且未授权终止（Desktop/未知宿主），放弃');
      process.exit(3);
    }
    // 旧宿主可能卡在退出确认/渲染进程里。不能直接放弃，否则用户看到的是
    // “计划任务已触发但 DSH 没重启”；也不能在旧进程还活着时拉起新宿主，
    // 否则会出现双宿主/双租约。先终止旧进程，确认退出后再拉起。
    log(`旧进程 ${pid} 在 ${waitMs}ms 内未退出，发送终止信号`);
    try {
      process.kill(pid, 'SIGTERM');
    } catch (error) {
      log(`终止旧进程失败：${error?.message ?? error}`);
    }
    if (!(await waitGone(pid, 10_000))) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch (error) {
        log(`强制终止旧进程失败：${error?.message ?? error}`);
      }
      if (!(await waitGone(pid, 5_000))) {
        log('旧进程强制终止后仍未退出，放弃启动新宿主');
        process.exit(3);
      }
    }
    log(`旧进程 ${pid} 已退出，继续启动新宿主`);
  }

  const [node, entry, ...rest] = argv;
  const env = { ...process.env };
  delete env.PLANBOX_RELAUNCH_PID;
  delete env.PLANBOX_RELAUNCH_ARGV;
  delete env.PLANBOX_RELAUNCH_CWD;

  // 拉起新进程，并把它的输出脱敏后写进日志（启动 URL 里的 token 会被替换成 ***）。
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    let child;
    try {
      child = spawn(node || process.execPath, [entry, ...rest], {
        cwd,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      const write = (text) => {
        try {
          fs.appendFileSync(logFile, text, { mode: 0o600 });
        } catch {
          /* 忽略 */
        }
      };
      const scrubber = createLineScrubber(write);
      child.stdout?.on('data', (chunk) => scrubber.push(chunk));
      child.stderr?.on('data', (chunk) => scrubber.push(chunk));
      // spawn 的失败是异步事件：等 'spawn' 之后才能说“已拉起”。
      await new Promise((resolve, reject) => {
        child.once('spawn', resolve);
        child.once('error', reject);
      });
      child.on('error', (error) => log(`子进程错误：${error?.message ?? error}`));
      child.on('exit', (code) => {
        scrubber.flush();
        log(`DSH 退出，code=${code ?? 'null'}`);
        process.exit(typeof code === 'number' ? code : 0);
      });
      log(`已拉起（第 ${attempt} 次尝试），pid=${child.pid}`);
      return;
    } catch (error) {
      try {
        child?.kill();
      } catch {
        /* 没起来就没有可杀的 */
      }
      log(`重启失败（第 ${attempt} 次）：${error?.message ?? error}`);
      await sleep(1000);
    }
  }
  log('三次尝试均失败');
  process.exit(4);
}

void main();
