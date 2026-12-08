#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const device = process.argv.includes('--device') ? process.argv[process.argv.indexOf('--device') + 1] : '';
const read = (file, fallback) => { try { return JSON.parse(fs.readFileSync(path.join(root, file), 'utf8')); } catch { return fallback; } };
const state = read('validation/state.json', {});
const queue = read('validation/queue.json', { tasks: [] });
const result = device ? read(`validation/results/${device}.json`, { tasks: [] }) : { tasks: [] };
const done = new Set((result.tasks ?? []).filter((task) => task.status !== 'pending' && task.status !== 'needs-human').map((task) => task.id));
const pending = (queue.tasks ?? []).filter((task) => task.device === device && !done.has(task.id));
console.log(JSON.stringify({
  device,
  round: queue.round ?? state.round,
  stop: state.stop === true,
  blockers: state.blockers ?? [],
  pending: pending.map((task) => ({ id: task.id, kind: task.kind, mode: task.mode, status: (result.tasks ?? []).find((item) => item.id === task.id)?.status ?? 'pending' })),
}, null, 2));
process.exit(pending.length > 0 ? 10 : 0);
