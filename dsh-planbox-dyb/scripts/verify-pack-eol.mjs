#!/usr/bin/env node
/**
 * 发布前换行守卫：保证 npm tarball 里所有文本文件都是 LF。
 *
 * 背景：npm pack 读的是工作区字节，不是 Git 里的规范化内容。Windows 工作区
 * 若残留 CRLF，就会打出与 macOS 不同的 tarball；`scripts/planbox-supervise.sh`
 * 带 CRLF 在 POSIX 上还有执行风险（0.9.4 与 0.9.3 均出现过）。
 * 本脚本按 package.json 的 files 清单 + npm 必带文件检查工作区；发现 CR 就失败。
 */
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

const binaryExt = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.ico', '.webp', '.zip', '.tgz', '.gz', '.woff', '.woff2', '.ttf',
]);
const files = Array.isArray(pkg.files) ? pkg.files : [];
const entries = new Set(['package.json', ...files]);
for (const name of ['README.md', 'LICENSE', 'LICENSE.md', 'LICENSE.txt']) {
  if (fs.existsSync(path.join(root, name))) entries.add(name);
}

const collected = [];
const walk = (relativePath) => {
  const full = path.join(root, relativePath);
  if (!fs.existsSync(full)) return;
  const stat = fs.statSync(full);
  if (stat.isDirectory()) {
    for (const child of fs.readdirSync(full).sort()) {
      if (child === 'node_modules' || child === '.git') continue;
      walk(path.join(relativePath, child));
    }
    return;
  }
  collected.push(relativePath.replaceAll('\\', '/'));
};
for (const entry of entries) walk(entry);

const bad = [];
const checked = [];
for (const rel of [...new Set(collected)].sort()) {
  const ext = path.extname(rel).toLowerCase();
  if (binaryExt.has(ext) || rel.endsWith('.map')) continue;
  const buf = fs.readFileSync(path.join(root, rel));
  checked.push(rel);
  if (buf.includes(0x0d)) bad.push(`${rel} (${[...buf].filter((b) => b === 0x0d).length} CR)`);
}

if (bad.length > 0) {
  console.error('[eol] 发布包里的文本文件必须是 LF，发现 CR：');
  for (const item of bad) console.error(`  - ${item}`);
  console.error('[eol] 请重新 checkout / 用 LF 保存这些文件后重试（git 会按 .gitattributes 规范化）。');
  process.exit(1);
}
console.log(`[eol] OK：${checked.length} 个打包文本文件均为 LF（含 .sh / .ps1 / LICENSE）。`);
