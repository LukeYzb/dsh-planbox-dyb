#!/usr/bin/env node
/**
 * 最小 CI：跑全量测试，并校验提交的 client.js 与 src/client/ 片段一致。
 * 用法：npm run ci
 */
import { execFileSync } from 'node:child_process';
import process from 'node:process';

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

const run = (command, args, options = {}) => {
  console.log(`[ci] ${command} ${args.join(' ')}`);
  return execFileSync(command, args, {
    stdio: 'inherit',
    // Windows 的 npm 是 .cmd，必须交给 shell 启动。
    shell: process.platform === 'win32',
    ...options,
  });
};

run(npm, ['test']);

// npm pack 读工作区字节：若换行未规范化，Windows 会打出与 macOS 不同的 tarball。
execFileSync(process.execPath, ['scripts/verify-pack-eol.mjs'], { stdio: 'inherit' });

// pretest 已重建 client.js；若构建产物与工作区提交不一致，说明有人直接改了片段却没提交产物。
try {
  execFileSync('git', ['diff', '--quiet', '--', 'client.js'], { stdio: 'inherit' });
} catch {
  console.error(
    '[ci] client.js 与 src/client/ 片段不一致：运行 npm run build:client，提交生成物后再试。',
  );
  process.exit(1);
}

console.log('[ci] OK：测试通过，client.js 与片段一致。');
