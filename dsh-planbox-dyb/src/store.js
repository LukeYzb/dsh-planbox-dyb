/**
 * 持久化：数据目录、JSON 读写、权限收紧与 store 方法。
 * 从 index.js 拆出；依赖 config.js 与 scan.js。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

import {
  CONFIG_VERSION,
  DEFAULT_CONFIG,
  LEGACY_DEFAULT_KEYWORDS,
  LEGACY_DEFAULT_EXCLUDES,
  normalizeConfig,
} from './config.js';
import { countdownQuestionBridge } from './countdown-question.js';

export const DEFAULT_DATA_DIR = path.join(os.homedir(), '.dsh', 'planbox');
/** 0.7.0 及更早版本的数据目录；首次启动时做一次只读迁移。 */
export const LEGACY_DATA_DIR = path.join(os.homedir(), '.dsh', 'auto-resume');

export function resolveDataDir() {
  // 空字符串视为未设置：否则 dataDir 会变成 ''，状态文件写到进程 CWD。
  const explicit = process.env.DSH_PLANBOX_DIR?.trim();
  if (explicit) return explicit;
  const legacy = process.env.DSH_AUTO_RESUME_DIR?.trim();
  if (legacy) return legacy;
  return DEFAULT_DATA_DIR;
}

export function hardenDataDir(dir, files = []) {
  try {
    fs.chmodSync(dir, 0o700);
  } catch {
    /* 目录不存在或平台不支持 */
  }
  for (const file of files) {
    try {
      fs.chmodSync(path.join(dir, file), 0o600);
    } catch {
      /* 文件尚未创建或平台不支持 */
    }
  }
}

export function migrateLegacyData(target) {
  if (target !== DEFAULT_DATA_DIR) return;
  try {
    fs.mkdirSync(target, { recursive: true });
    for (const file of ['pending.json', 'dismissed.json']) {
      const source = path.join(LEGACY_DATA_DIR, file);
      const destination = path.join(target, file);
      if (!fs.existsSync(source)) continue;
      if (!fs.existsSync(destination)) {
        fs.copyFileSync(source, destination);
        try {
          fs.chmodSync(destination, 0o600);
        } catch {
          /* 平台不支持时忽略 */
        }
        fs.rmSync(source, { force: true });
        continue;
      }
      // 目标已存在：先在目标目录留一份旧数据备份，绝不静默删除。
      let same = false;
      try {
        same = fs.readFileSync(source).equals(fs.readFileSync(destination));
      } catch {
        same = false;
      }
      if (same) {
        fs.rmSync(source, { force: true });
        continue;
      }
      const backup = `${destination}.legacy-${Date.now()}`;
      fs.copyFileSync(source, backup);
      try {
        fs.chmodSync(backup, 0o600);
      } catch {
        /* 平台不支持时忽略 */
      }
      fs.rmSync(source, { force: true });
    }
  } catch {
    /* 迁移失败不阻塞启动，旧版本仍可继续使用 */
  }
}

export function readJson(file, fallback) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (error) {
    // 只有「文件不存在」才算空数据；其余读错误（占用/权限）必须让调用方知道，
    // 否则「读不到 → 当空 → 写回」会把整条队列覆盖掉。
    if (error?.code === 'ENOENT') return fallback;
    throw error;
  }
  try {
    return JSON.parse(raw);
  } catch (error) {
    // 文件存在但解析失败：备份成 .corrupt-<时间戳> 再按空数据继续，避免被后续写入静默覆盖。
    try {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      fs.renameSync(file, `${file}.corrupt-${stamp}`);
      console.warn(`[planbox-dyb] ${path.basename(file)} 解析失败，已备份为 .corrupt-* 并按空数据处理`);
    } catch (renameError) {
      /* 备份失败也不阻断 */
    }
    return fallback;
  }
}

export function readJsonForWrite(file, fallback) {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return readJson(file, fallback);
    } catch (error) {
      lastError = error;
      if (attempt < 2) sleepSync(20 * (attempt + 1));
    }
  }
  throw lastError;
}

export function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  // 留一版 .bak：插件状态被外部清空/覆盖后还能捞回上一份，而不是从零开始。
  try {
    if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak`);
  } catch {
    /* 备份失败不阻塞主写入 */
  }
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  renameWithRetry(temporary, file);
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    /* Windows ACL 由系统管理；chmod 失败不阻塞写入 */
  }
}

export function createStore(options = {}) {
  const dataDir = options.dataDir ?? resolveDataDir();
  if (options.dataDir === undefined && dataDir === DEFAULT_DATA_DIR) {
    migrateLegacyData(dataDir);
  }
  hardenDataDir(dataDir, ['pending.json', 'dismissed.json', 'config.json', 'undo.json', 'scan-cache.json', 'scan-sticky.json', 'auto-run.json', 'processed.json', 'relaunch.log', 'plugin.log', 'plugin.log.1', 'notes.json']);
  // 旧目录（~/.dsh/auto-resume）不再写入，但一并收紧权限，避免留下全局可读的历史数据。
  hardenDataDir(LEGACY_DATA_DIR, ['pending.json', 'dismissed.json']);
  const queueFile = path.join(dataDir, 'pending.json');
  const dismissedFile = path.join(dataDir, 'dismissed.json');
  const configFile = path.join(dataDir, 'config.json');
  const undoFile = path.join(dataDir, 'undo.json');
  const scanFile = path.join(dataDir, 'scan-cache.json');
  const scanStickyFile = path.join(dataDir, 'scan-sticky.json');
  const scanConsumedFile = path.join(dataDir, 'scan-consumed.json');
  const scanPendingFile = path.join(dataDir, 'scan-pending.json');
  const processedFile = path.join(dataDir, 'processed.json');
  const notesFile = path.join(dataDir, 'notes.json');
  const PROCESSED_VERSION = 1;
  // 去重表上限：pending 项始终保留，其余按最后活动时间保留最近的若干条。
  const PROCESSED_LIMIT = 500;

  /** 统一去重表：{ version, sessions: { sessionId: { seq, seqAt, consumedAt, pendingAt, dismissedAt } } } */
  const normalizeProcessed = (value) => {
    const sessions =
      value && typeof value.sessions === 'object' && !Array.isArray(value.sessions)
        ? value.sessions
        : {};
    const result = {};
    for (const [sessionId, entry] of Object.entries(sessions)) {
      if (typeof sessionId !== 'string' || !entry || typeof entry !== 'object') continue;
      const normalized = {};
      const seq = Number(entry.seq) || 0;
      if (seq > 0) normalized.seq = seq;
      const seqAt = Number(entry.seqAt ?? entry.at) || 0;
      if (seqAt > 0) normalized.seqAt = seqAt;
      const consumedAt = Number(entry.consumedAt) || 0;
      if (consumedAt > 0) normalized.consumedAt = consumedAt;
      const pendingAt = Number(entry.pendingAt) || 0;
      if (pendingAt > 0) normalized.pendingAt = pendingAt;
      const dismissedAt = Number(entry.dismissedAt) || 0;
      if (dismissedAt > 0) normalized.dismissedAt = dismissedAt;
      result[sessionId] = normalized;
    }
    const ids = Object.keys(result);
    if (ids.length > PROCESSED_LIMIT) {
      const score = (entry) =>
        Math.max(
          Number(entry.seqAt) || 0,
          Number(entry.consumedAt) || 0,
          Number(entry.pendingAt) || 0,
          Number(entry.dismissedAt) || 0,
        );
      const keep = new Set(ids.filter((id) => Number(result[id].pendingAt) > 0));
      const rest = ids
        .filter((id) => !keep.has(id))
        .sort((a, b) => score(result[b]) - score(result[a]));
      for (const id of rest) {
        if (keep.size >= PROCESSED_LIMIT) break;
        keep.add(id);
      }
      for (const id of ids) {
        if (!keep.has(id)) delete result[id];
      }
    }
    return { version: PROCESSED_VERSION, sessions: result };
  };

  /** 首次读取时把 dismissed / scan-consumed / scan-pending 三个旧文件合并进 processed.json。 */
  const migrateProcessed = () => {
    if (fs.existsSync(processedFile)) return;
    const sessions = {};
    const merge = (sessionId, patch) => {
      if (typeof sessionId !== 'string' || sessionId === '') return;
      sessions[sessionId] = { ...(sessions[sessionId] ?? {}), ...patch };
    };
    const dismissed = readJson(dismissedFile, {});
    for (const [sessionId, at] of Object.entries(dismissed ?? {})) {
      merge(sessionId, { dismissedAt: Number(at) || 0 });
    }
    const consumed = readJson(scanConsumedFile, {});
    for (const [sessionId, seq] of Object.entries(consumed ?? {})) {
      merge(sessionId, { seq: Number(seq) || 0, consumedAt: Date.now() });
    }
    const pending = readJson(scanPendingFile, {});
    for (const [sessionId, entry] of Object.entries(pending ?? {})) {
      const seq = Number(entry?.seq ?? entry ?? 0) || 0;
      const at = Number(entry?.at ?? 0) || Date.now();
      merge(sessionId, { seq, seqAt: at, pendingAt: at });
    }
    const hasLegacy =
      fs.existsSync(dismissedFile) ||
      fs.existsSync(scanConsumedFile) ||
      fs.existsSync(scanPendingFile);
    if (!hasLegacy) return;
    writeJsonAtomic(processedFile, { version: PROCESSED_VERSION, sessions });
    for (const legacy of [dismissedFile, scanConsumedFile, scanPendingFile]) {
      try {
        if (fs.existsSync(legacy)) fs.renameSync(legacy, `${legacy}.migrated`);
      } catch {
        /* 迁移失败时保留旧文件，下次再试 */
      }
    }
  };

  const readProcessed = () => {
    migrateProcessed();
    return normalizeProcessed(readJson(processedFile, { version: PROCESSED_VERSION, sessions: {} }));
  };

  const updateProcessed = (mutator) => {
    const current = readProcessed();
    const next = mutator(current) ?? current;
    writeJsonAtomic(processedFile, normalizeProcessed(next));
    changed();
    return next;
  };

  /**
   * 任何会影响页面（任务列表 / 自动继续状态 / 配置）的写入都通过这里通知。
   * 宿主在 apply 里挂 store.onChange，把它转成「推给已连接页面的一条 changed 帧」，
   * 页面不再需要常驻轮询（见 index.js 的 /api/planbox/stream）。
   */
  const changed = () => {
    try {
      store.onChange?.();
    } catch {
      /* 订阅者失败不影响写盘 */
    }
  };

  const store = {
    dataDir,
    // 同一进程内可能多次 apply（热重载）；instanceId 让日志能区分具体插件实例。
    instanceId: options.instanceId ?? randomUUID(),
    queueFile,
    dismissedFile,
    processedFile,
    configFile,
    undoFile,
    scanFile,
    scanCache: null,
    scanEpoch: 0,
    scanRefresh: null,

    /** 当前关键词配置；旧版默认值自动迁移，文件不存在或损坏时回退默认值。 */
    config() {
      const raw = readJson(configFile, null);
      if (raw === null) return normalizeConfig(DEFAULT_CONFIG);
      const normalized = normalizeConfig(raw);
      const version = Number(raw?.version ?? 0);
      if (version >= CONFIG_VERSION) return normalized;
      let keywords = normalized.keywords;
      if (version < 2) {
        const legacy = new Set(LEGACY_DEFAULT_KEYWORDS.map((word) => word.toLowerCase()));
        const custom = normalized.keywords.filter((word) => !legacy.has(word.toLowerCase()));
        keywords = [...DEFAULT_CONFIG.keywords, ...custom];
      }
      const legacyExcludes = new Set(LEGACY_DEFAULT_EXCLUDES.map((word) => word.toLowerCase()));
      const filteredExcludes = normalized.excludeKeywords.filter(
        (word) => !legacyExcludes.has(word.toLowerCase()),
      );
      // 旧配置里若只有旧版默认排除词，按「整份默认」迁到新默认词；
      // 过滤成空会把「默认排除」变成「不排除」，设置页看起来就是排除词空了。
      const excludeKeywords =
        normalized.excludeKeywords.length > 0 && filteredExcludes.length === 0
          ? [...DEFAULT_CONFIG.excludeKeywords]
          : filteredExcludes;
      // 迁移只换关键词集合，不能顺手丢掉用户的其它开关（autoResume/chatNotice 等）。
      const migrated = normalizeConfig({ ...raw, keywords, excludeKeywords });
      writeJsonAtomic(configFile, { version: CONFIG_VERSION, ...migrated });
      return migrated;
    },

    /** 保存配置（字段级合并，只传一部分不会重置其它字段），并让下一次扫描丢弃旧结果。 */
    saveConfig(value) {
      const merged = { ...store.config(), ...(value ?? {}) };
      const next = normalizeConfig(merged);
      writeJsonAtomic(configFile, { version: CONFIG_VERSION, ...next });
      if (next.autoResume !== true) clearRestartState(store);
      changed();
      return next;
    },

    /**
     * 配置或忽略记录变化后，强制下一次扫描重新读会话。
     * `keepSessions: true` 只丢内存结果：会话没变（updatedAt 相同）时逐会话缓存继续复用，
     * 扫描只重读真正变化的会话——回合结束连扫时不再把每个会话的 events 全读一遍。
     * 口径类改动（关键词/排除词）与忽略记录仍要连逐会话缓存一起作废（默认行为）。
     */
    invalidateScan(options = {}) {
      store.scanEpoch = (store.scanEpoch ?? 0) + 1;
      store.scanCache = null;
      // 不在这里清 scanRefresh：在飞扫描交给 scanCandidates 的「按代复用」判断处理——
      // 跨代不共享、也不缓存旧结果，避免失效后立刻起第二份扫描。
      if (options?.keepSessions === true) {
        changed();
        return;
      }
      try {
        fs.rmSync(store.scanFile, { force: true });
      } catch {
        /* 缓存删除失败不阻塞主流程 */
      }
      changed();
    },

    /** 读取按会话持久化的扫描缓存；文件损坏时 readJson 会先备份再回退。 */
    scanSessions() {
      const value = readJson(store.scanFile, { version: 1, sessions: {} });
      const sessions = value && typeof value.sessions === 'object' ? value.sessions : {};
      const result = {};
      for (const [sessionId, entry] of Object.entries(sessions)) {
        if (typeof sessionId !== 'string' || entry === null || typeof entry !== 'object') continue;
        if (!Number.isFinite(Number(entry.updatedAt))) continue;
        result[sessionId] = {
          updatedAt: Number(entry.updatedAt),
          at: Number(entry.at) || 0,
          item: entry.item ?? null,
          running: entry.running === true,
        };
      }
      return result;
    },

    /** 批量保存扫描缓存，最多保留最近 200 个会话。 */
    saveScanSessions(sessions) {
      const entries = Object.entries(sessions ?? {})
        .filter(([sessionId, entry]) => typeof sessionId === 'string' && entry && typeof entry === 'object')
        .sort((left, right) => Number(right[1].at ?? 0) - Number(left[1].at ?? 0))
        .slice(0, 200);
      const value = {
        version: 1,
        sessions: Object.fromEntries(entries),
      };
      const text = JSON.stringify(value);
      writeJsonAtomic(store.scanFile, value);
      // 内容没变就不再广播：扫描每轮都会刷新 at/写入缓存，但页面不必为「一样的发现项」重新拉取。
      // 比较可见内容（会话项/更新时间/running），忽略纯扫描时间 at（SA-10）。
      const signature = JSON.stringify(
        entries
          .map(([sessionId, entry]) => [
            sessionId,
            Number(entry.updatedAt ?? 0),
            entry.running === true,
            entry.item ?? null,
          ])
          .sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0)),
      );
      if (store.__scanSessionsText === signature) return;
      store.__scanSessionsText = signature;
      changed();
    },

    /**
     * 粘性发现表：{ sessions: { sessionId: { item, at } } }。
     * 与扫描缓存不同：缓存会随会话更新/超时被丢弃，粘性表只被以下动作清除：
     * - 新的重启要求覆盖（新 item 替换旧 item）；
     * - 该会话被删除（扫描列表里不再存在）；
     * - 续跑消费 / 忽略（由 liveItems 过滤，记录可保留以便撤回）。
     * 目的：对话继续（用户又发了不触发扫描的消息）不应让已发现的重启任务消失。
     */
    scanSticky() {
      const value = readJson(scanStickyFile, { version: 1, sessions: {} });
      const sessions = value && typeof value.sessions === 'object' ? value.sessions : {};
      const result = {};
      for (const [sessionId, entry] of Object.entries(sessions)) {
        if (typeof sessionId !== 'string' || !entry || typeof entry !== 'object') continue;
        if (!entry.item || typeof entry.item !== 'object') continue;
        result[sessionId] = {
          item: entry.item,
          at: Number(entry.at) || 0,
        };
      }
      return result;
    },

    /** 批量保存粘性发现表，最多保留最近 200 个会话。 */
    saveScanSticky(sessions) {
      const entries = Object.entries(sessions ?? {})
        .filter(([sessionId, entry]) => typeof sessionId === 'string' && entry && typeof entry === 'object' && entry.item)
        .sort((left, right) => Number(right[1].at ?? 0) - Number(left[1].at ?? 0))
        .slice(0, 200);
      const value = {
        version: 1,
        sessions: Object.fromEntries(entries),
      };
      const text = JSON.stringify(value);
      writeJsonAtomic(scanStickyFile, value);
      // 粘性项内容（item）没变时，仅 at 变化不必广播。
      const signature = JSON.stringify(
        entries
          .map(([sessionId, entry]) => [sessionId, entry.item ?? null])
          .sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0)),
      );
      if (store.__scanStickyText === signature) return;
      store.__scanStickyText = signature;
      changed();
    },

    /** 当前登记队列。 */
    queue() {
      try {
        return asQueue(readJson(queueFile, { version: 1, items: [] })).filter(
          (item) => item && typeof item.sessionId === 'string',
        );
      } catch {
        // 读视图失败按空列表处理（不写盘）；写路径用 readJsonForWrite 严格读取。
        return [];
      }
    },

    /** 非队列任务（发现/中断）的备注表：{ version: 1, notes: { [itemId]: string } }。 */
    notes() {
      try {
        const raw = readJson(notesFile, { version: 1, notes: {} });
        const map = raw && typeof raw.notes === 'object' && !Array.isArray(raw.notes) ? raw.notes : {};
        const result = {};
        for (const [id, value] of Object.entries(map)) {
          if (typeof id === 'string' && id !== '' && typeof value === 'string') {
            const text = value.trim().slice(0, 2000);
            if (text !== '') result[id] = text;
          }
        }
        return result;
      } catch {
        return {};
      }
    },

    /** 读取一条发现/中断任务的备注（空字符串表示没有）。 */
    noteFor(id) {
      if (typeof id !== 'string' || id === '') return '';
      return store.notes()[id] ?? '';
    },

    /** 写入/清除一条发现/中断任务的备注（最多 2000 字，表上限 500 条）。 */
    setNote(id, note) {
      if (typeof id !== 'string' || id === '') return '';
      const value = String(note ?? '').trim().slice(0, 2000);
      const raw = readJsonForWrite(notesFile, { version: 1, notes: {} });
      const map =
        raw && typeof raw.notes === 'object' && !Array.isArray(raw.notes) ? { ...raw.notes } : {};
      if (value === '') delete map[id];
      else map[id] = value;
      const entries = Object.entries(map).filter(([key, item]) => typeof key === 'string' && key !== '' && typeof item === 'string' && item !== '');
      const bounded = Object.fromEntries(entries.length > 500 ? entries.slice(-500) : entries);
      writeJsonAtomic(notesFile, { version: 1, notes: bounded });
      changed();
      return value;
    },

    /**
     * 清理已删除会话的发现/中断备注（只处理 scan:<sessionId> / abnormal:<sessionId> 两类 id；
     * 手动队列备注在 pending.json，不在这里）。
     * @param {Set<string>} liveSessionIds - 当前仍存在的会话 id 集合。
     * @returns {number} 删除的备注条数。
     */
    pruneNotes(liveSessionIds) {
      if (!(liveSessionIds instanceof Set)) return 0;
      let raw;
      try {
        raw = readJsonForWrite(notesFile, { version: 1, notes: {} });
      } catch {
        return 0;
      }
      const map = raw && typeof raw.notes === 'object' && !Array.isArray(raw.notes) ? raw.notes : {};
      let removed = 0;
      const next = {};
      for (const [id, value] of Object.entries(map)) {
        const match = /^(?:scan|abnormal):(.+)$/.exec(id);
        if (match && !liveSessionIds.has(match[1])) {
          removed += 1;
          continue;
        }
        next[id] = value;
      }
      if (removed === 0) return 0;
      writeJsonAtomic(notesFile, { version: 1, notes: next });
      changed();
      return removed;
    },

    /** 新增：自动按会话更新；手动只在同一回合内更新，不同回合分别保留。 */
    add(entry) {
      const automatic = entry.origin === 'model';
      const entryTurn = automatic
        ? 0
        : Number(entry.anchor?.turn ?? 0) || Number(entry.anchor?.seq ?? 0) || 0;
      // 写前严格读：读不到就抛错，不能用空列表覆盖已有任务。
      const current = asQueue(readJsonForWrite(queueFile, { version: 1, items: [] }));
      const items = current.filter((item) => {
        if (item.sessionId !== entry.sessionId) return true;
        if ((item.origin === 'model') !== automatic) return true;
        if (automatic) return false;
        const itemTurn = Number(item.anchor?.turn ?? 0) || Number(item.anchor?.seq ?? 0) || 0;
        return itemTurn !== entryTurn;
      });
      items.unshift(entry);
      // 队列上限 200：防止模型/异常写入无限放大本地文件。
      writeJsonAtomic(queueFile, { version: 1, items: items.slice(0, 200) });
      changed();
      return entry;
    },

    /** 按 id 更新一条登记任务（备注等）；字段未变时不写盘也不通知。 */
    update(id, patch) {
      if (typeof id !== 'string' || !patch || typeof patch !== 'object') return null;
      const current = asQueue(readJsonForWrite(queueFile, { version: 1, items: [] }));
      const index = current.findIndex((item) => item?.id === id);
      if (index < 0) return null;
      const existing = current[index];
      const next = { ...existing, ...patch, id: existing.id, sessionId: existing.sessionId };
      if (JSON.stringify(next) === JSON.stringify(existing)) return next;
      const items = current.slice();
      items[index] = next;
      writeJsonAtomic(queueFile, { version: 1, items });
      changed();
      return next;
    },

    /** 按 id 删除登记。 */
    remove(ids) {
      const wanted = new Set(ids);
      const before = asQueue(readJsonForWrite(queueFile, { version: 1, items: [] }));
      const after = before.filter((item) => !wanted.has(item.id));
      if (after.length !== before.length) writeJsonAtomic(queueFile, { version: 1, items: after });
      if (after.length !== before.length) changed();
      return before.length - after.length;
    },

    /** 撤回历史：最多保留 100 步。 */
    undoHistory() {
      const value = readJson(undoFile, { version: 1, items: [] });
      return value && Array.isArray(value.items) ? value.items : [];
    },

    /** 当前可撤回步数。 */
    undoCount() {
      return store.undoHistory().length;
    },

    /** 记录一次忽略操作；单条与全部忽略各占一步。 */
    pushUndo(record) {
      const items = store.undoHistory();
      items.push({
        at: Date.now(),
        queue: Array.isArray(record?.queue) ? record.queue : [],
        dismissed: Array.isArray(record?.dismissed) ? record.dismissed : [],
      });
      while (items.length > 100) items.shift();
      writeJsonAtomic(undoFile, { version: 1, items });
      changed();
      return items.length;
    },

    /** 取出最近一步撤回记录；没有时返回 null。 */
    popUndo() {
      const items = store.undoHistory();
      const record = items.pop();
      if (record === undefined) return null;
      writeJsonAtomic(undoFile, { version: 1, items });
      changed();
      return record;
    },

    /** 把被删除的登记项按 id 去重后放回队列。 */
    restoreQueue(entries) {
      const wanted = (Array.isArray(entries) ? entries : []).filter(
        (entry) => entry && typeof entry.id === 'string' && typeof entry.sessionId === 'string',
      );
      if (wanted.length === 0) return 0;
      // 写路径必须用会抛错的读：宽松读在文件被锁时会返回 []，再把队列整体覆盖掉。
      const data = readJsonForWrite(queueFile, { version: 1, items: [] });
      const current = Array.isArray(data?.items) ? data.items : [];
      const ids = new Set(current.map((entry) => entry.id));
      const restored = wanted.filter((entry) => !ids.has(entry.id));
      if (restored.length === 0) return 0;
      writeJsonAtomic(queueFile, { version: 1, items: [...restored, ...current] });
      changed();
      return restored.length;
    },

    /** 恢复忽略记录：previous 为空表示这次之前没有忽略记录。 */
    restoreDismissed(entries) {
      const list = Array.isArray(entries) ? entries : [];
      if (list.length === 0) return 0;
      let changed = 0;
      updateProcessed((current) => {
        for (const entry of list) {
          if (!entry || typeof entry.sessionId !== 'string') continue;
          const sessionId = entry.sessionId;
          if (!current.sessions[sessionId]) current.sessions[sessionId] = {};
          if (entry.previous === null || entry.previous === undefined) {
            if (current.sessions[sessionId].dismissedAt) {
              delete current.sessions[sessionId].dismissedAt;
              changed += 1;
            }
          } else {
            current.sessions[sessionId].dismissedAt = Number(entry.previous) || 0;
            changed += 1;
          }
        }
        return current;
      });
      return changed;
    },
    /** 会话 id -> 忽略时间（由 processed 表推导）。 */
    dismissed() {
      const processed = readProcessed();
      const result = {};
      for (const [sessionId, entry] of Object.entries(processed.sessions)) {
        if (Number(entry.dismissedAt) > 0) result[sessionId] = Number(entry.dismissedAt);
      }
      return result;
    },

    /** 会话 id -> 已续跑消费到的真实用户消息 seq（pending 不算）。 */
    scanConsumed() {
      const processed = readProcessed();
      const result = {};
      for (const [sessionId, entry] of Object.entries(processed.sessions)) {
        // 只有正式记账（consumedAt）才算已消费；失败放回的挂起项不抑制扫描。
        if (Number(entry.consumedAt) > 0 && !Number(entry.pendingAt)) result[sessionId] = Number(entry.seq);
      }
      return result;
    },

    /** 会话 id -> { seq, at }：已消费/挂起记账的水位与时间（区分「记账之后才出现的新要求」）。 */
    scanSettled() {
      const processed = readProcessed();
      const result = {};
      for (const [sessionId, entry] of Object.entries(processed.sessions)) {
        const pendingAt = Number(entry.pendingAt) || 0;
        const at = pendingAt > 0 ? pendingAt : Number(entry.consumedAt) || 0;
        if (at <= 0) continue;
        result[sessionId] = { seq: Number(entry.seq) || 0, at };
      }
      return result;
    },

    /**
     * 记录某个会话已续跑到的用户消息 seq。
     * @param {string} sessionId - 会话 id。
     * @param {number} seq - 已消费的消息 seq。
     * @returns {number} 写入的 seq（0 表示未变）。
     */
    markScanConsumed(sessionId, seq) {
      if (typeof sessionId !== 'string' || sessionId === '') return 0;
      const next = Number(seq) || 0;
      if (next <= 0) return 0;
      const current = store.scanConsumed();
      if (Number(current[sessionId] ?? 0) >= next) return 0;
      updateProcessed((processed) => {
        const entry = processed.sessions[sessionId] ?? {};
        entry.seq = next;
        entry.seqAt = Date.now();
        entry.consumedAt = Date.now();
        delete entry.pendingAt;
        processed.sessions[sessionId] = entry;
        return processed;
      });
      return next;
    },

    /**
     * 按时间水位结算扫描项（用于没有 userSeq 的助手触发项：seq 无法前进，但已经续跑/处理过）。
     * 只推进 consumedAt；settledNow 会用这个时间判断「结算之后才出现的新要求」。
     * @param {string} sessionId - 会话 id。
     * @param {number} [at] - 结算时间戳（默认当前时间）。
     * @returns {number} 写入的结算时间戳（0 表示无效）。
     */
    markScanSettled(sessionId, at = Date.now()) {
      if (typeof sessionId !== 'string' || sessionId === '') return 0;
      const stamp = Number(at) || Date.now();
      updateProcessed((processed) => {
        const entry = processed.sessions[sessionId] ?? {};
        entry.consumedAt = Math.max(Number(entry.consumedAt) || 0, stamp);
        processed.sessions[sessionId] = entry;
        return processed;
      });
      return stamp;
    },

    /** 会话 id -> 已投递但尚未确认完成的用户消息 seq。 */
    scanPending() {
      const processed = readProcessed();
      const result = {};
      for (const [sessionId, entry] of Object.entries(processed.sessions)) {
        if (Number(entry.pendingAt) > 0) {
          result[sessionId] = { seq: Number(entry.seq) || 0, at: Number(entry.pendingAt) };
        }
      }
      return result;
    },

    /**
     * 续跑投递成功后先挂起：扫描时跳过，但不算已消费。
     * @param {string} sessionId - 会话 id。
     * @param {number} seq - 命中的用户消息 seq。
     * @returns {number} 挂起的 seq（0 表示未变）。
     */
    markScanPending(sessionId, seq) {
      if (typeof sessionId !== 'string' || sessionId === '') return 0;
      const next = Number(seq) || 0;
      if (next <= 0) return 0;
      const current = store.scanPending();
      const prev = Number(current[sessionId]?.seq ?? 0) || 0;
      if (prev >= next) return 0;
      updateProcessed((processed) => {
        const now = Date.now();
        const entry = processed.sessions[sessionId] ?? {};
        entry.seq = next;
        entry.seqAt = now;
        entry.pendingAt = now;
        processed.sessions[sessionId] = entry;
        return processed;
      });
      return next;
    },

    /**
     * 结算挂起的 scan 记账。
     * @param {string} sessionId - 会话 id。
     * @param {boolean} completed - 回合是否正常结束。
     * @returns {number} 结算的 seq（0 表示没有挂起项）。
     */
    settleScanPending(sessionId, completed) {
      if (typeof sessionId !== 'string' || sessionId === '') return 0;
      const pending = store.scanPending();
      const seq = Number(pending[sessionId]?.seq ?? 0) || 0;
      if (seq <= 0) return 0;
      updateProcessed((processed) => {
        const entry = processed.sessions[sessionId] ?? {};
        delete entry.pendingAt;
        if (completed) entry.consumedAt = Date.now();
        processed.sessions[sessionId] = entry;
        return processed;
      });
      return seq;
    },

    /**
     * 启动时清空挂起记录：跨进程后旧回合不会再有 turn/end。
     * @returns {number} 清掉的条数。
     */
    clearScanPending() {
      const pending = store.scanPending();
      const count = Object.keys(pending).length;
      if (count === 0) return 0;
      updateProcessed((processed) => {
        for (const entry of Object.values(processed.sessions)) delete entry.pendingAt;
        return processed;
      });
      return count;
    },

    /** 忽略某个扫描结果，直到该会话再次更新。 */
    dismiss(sessionId, at) {
      store.dismissMany([{ sessionId, at }]);
    },

    /**
     * 批量写忽略记录：一次读、一次写。
     * @param {{ sessionId: string, at?: number }[]} entries - 要忽略的会话及忽略时间。
     */
    dismissMany(entries) {
      if (!Array.isArray(entries) || entries.length === 0) return;
      updateProcessed((processed) => {
        for (const entry of entries) {
          if (!entry || typeof entry.sessionId !== 'string') continue;
          const session = processed.sessions[entry.sessionId] ?? {};
          session.dismissedAt = Number(entry.at) || Date.now();
          processed.sessions[entry.sessionId] = session;
        }
        return processed;
      });
    },

    /** 清掉某个会话的忽略记录（会话更新后自动失效，无需手动清理）。 */
    undismiss(sessionId) {
      const processed = readProcessed();
      if (!processed.sessions[sessionId]?.dismissedAt) return;
      updateProcessed((current) => {
        if (current.sessions[sessionId]) delete current.sessions[sessionId].dismissedAt;
        return current;
      });
    },

  };

  return store;
}
const RENAME_RETRYABLE = new Set(['EPERM', 'EACCES', 'EBUSY', 'EEXIST']);

export function renameWithRetry(from, to, options = {}) {
  const rename = options.rename ?? fs.renameSync;
  const attempts = Math.max(1, Number(options.attempts ?? 5));
  const delayMs = Math.max(0, Number(options.delayMs ?? 20));
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      rename(from, to);
      return attempt;
    } catch (error) {
      lastError = error;
      if (!RENAME_RETRYABLE.has(error?.code) || attempt === attempts) throw error;
      sleepSync(delayMs * attempt);
    }
  }
  throw lastError;
}

export function sleepSync(ms) {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {
    /* 环境不支持时不等待 */
  }
}

export function asQueue(value) {
  if (Array.isArray(value)) return value;
  if (value && Array.isArray(value.items)) return value.items;
  return [];
}

export function clearRestartState(store) {
  countdownQuestionBridge.stop('state-cleared');
  const state = readAutoRun(store);
  const hasPending =
    Number(state.restartAt ?? 0) > 0 ||
    (typeof state.requestedFingerprint === 'string' && state.requestedFingerprint !== '') ||
    (typeof state.pendingFingerprint === 'string' && state.pendingFingerprint !== '') ||
    state.restartBlocked === true;
  if (!hasPending) return;
  writeAutoRun(store, {
    ...state,
    restartAt: 0,
    requestedFingerprint: '',
    pendingFingerprint: '',
    deferAt: 0,
    restartBlocked: false,
  });
}

export const AUTO_RUN_FILE = 'auto-run.json';

export function autoRunPath(store) {
  return path.join(store.dataDir, AUTO_RUN_FILE);
}

export function readAutoRun(store) {
  let value = null;
  try {
    value = readJson(autoRunPath(store), null);
  } catch (error) {
    // 状态文件被锁/被替换成目录时不能让整个插件加载失败：按空状态继续并告警。
    console.warn('[planbox-dyb] auto-run.json 读取失败，按空状态继续：', error?.message ?? error);
    value = null;
  }
  if (value === null || typeof value !== 'object') return {};
  // 旧版本用「授权 seq」记录额度：有记录说明当时已经占用过一次重启，
  // 迁移成 restartBudgetUsed，避免升级后的第一轮又立即重启。
  if (value.restartPermissionSeqs !== undefined) {
    if (value.restartBudgetUsed === undefined) {
      value.restartBudgetUsed =
        value.restartPermissionSeqs !== null &&
        typeof value.restartPermissionSeqs === 'object' &&
        Object.keys(value.restartPermissionSeqs).length > 0;
    }
    delete value.restartPermissionSeqs;
  }
  // 旧的每进程计数已废弃，顺手清掉，避免状态文件里留死字段。
  delete value.restartCount;
  delete value.restartCountBootId;
  return value;
}

const INSTANCE_FILE = 'instance.json';

/** 读取实例租约；没有文件时返回 null。 */
export function readInstanceLease(store) {
  try {
    const value = readJson(path.join(store.dataDir, INSTANCE_FILE), null);
    return value && typeof value.bootId === 'string' ? value : null;
  } catch {
    return null;
  }
}

/** 是否由当前进程持有租约；没有租约文件时视为单实例（测试/首次启动）。 */
export function instanceLeaseOwner(store, bootId = PROCESS_BOOT_ID) {
  const lease = readInstanceLease(store);
  if (lease === null) return true;
  return lease.bootId === bootId;
}

/** 抢占实例租约：只有启动时间更新的进程可以接管；返回是否持有。 */
export function claimInstanceLease(store, bootId = PROCESS_BOOT_ID) {
  const lease = readInstanceLease(store);
  if (lease !== null) {
    if (lease.bootId === bootId) return true;
    if (bootStartedAt(lease.bootId) >= bootStartedAt(bootId)) return false;
  }
  try {
    writeJsonAtomic(path.join(store.dataDir, INSTANCE_FILE), {
      version: 1,
      bootId,
      pid: process.pid,
      startedAt: bootStartedAt(bootId),
      at: Date.now(),
    });
  } catch {
    return false;
  }
  return true;
}

export function writeAutoRun(store, value) {
  // 多实例共享数据目录：旧实例在租约被新实例接管后只能读，不能继续写自动状态。
  if (!instanceLeaseOwner(store)) return;
  try {
    writeJsonAtomic(autoRunPath(store), value);
  } catch {
    /* 锁文件写失败不阻塞 */
  }
  try {
    store.onChange?.();
  } catch {
    /* 页面推送失败不影响状态写入 */
  }
}

/**
 * 写插件自己的诊断日志：宿主 harness.log 会整段停写（实测 5 分钟不动），
 * 关键动作额外落一份到数据目录，排查时不依赖宿主日志。
 * @param {object} store - 持久存储。
 * @param {string} line - 一行日志文本。
 */
export function appendPluginLog(store, line) {
  try {
    const file = path.join(store.dataDir, 'plugin.log');
    let size = 0;
    try {
      size = fs.statSync(file).size;
    } catch {
      size = 0;
    }
    // 超过 256 KB 就滚动一份，避免长期运行无限增长。
    if (size > 256 * 1024) {
      try {
        fs.renameSync(file, `${file}.1`);
      } catch {
        /* 滚动失败就继续追加 */
      }
    }
    fs.appendFileSync(file, `${new Date().toISOString()} ${String(line).replace(/[\r\n]+/g, ' ')}\n`, {
      encoding: 'utf8',
      mode: 0o600,
    });
    try {
      fs.chmodSync(file, 0o600);
    } catch {
      /* Windows ACL 由系统管理；chmod 失败不阻塞写入 */
    }
  } catch {
    /* 诊断日志失败不影响主流程 */
  }
}

export function updateState(store, patch) {
  const current = readAutoRun(store);
  const next = typeof patch === 'function' ? patch(current) : { ...current, ...patch };
  writeAutoRun(store, next);
  return next;
}

const BOOT_ID_KEY = Symbol.for('dsh-planbox-dyb:boot-id');
/** 从 `${pid}:${启动毫秒}` 取启动毫秒；无效返回 0。 */
export function bootStartedAt(bootId) {
  const ms = Number(String(bootId ?? '').split(':')[1]);
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

export const PROCESS_BOOT_ID =
  globalThis[BOOT_ID_KEY] ??
  (globalThis[BOOT_ID_KEY] = `${process.pid}:${Math.round(performance.timeOrigin)}`);
