#!/usr/bin/env node
/**
 * 用本机 Chrome 无头模式渲染 mockup/panel.html，生成市场/README 截图。
 * 零 npm 依赖；输出到 assets/screenshots，并写 screenshots.json 清单。
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const mock = path.join(root, 'mockup', 'panel.html');
const outDir = path.join(root, 'assets', 'screenshots');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

// 每张图高度按当前面板内容估算，裁剪掉多余空白（宽度固定 460，含 20px 边距）。
const SHOTS = [
  { file: '01-overview.zh.png', state: 'overview', lang: 'zh', height: 740 },
  { file: '02-fee-confirm.zh.png', state: 'confirm', lang: 'zh', height: 740 },
  { file: '03-restart-status.zh.png', state: 'status', lang: 'zh', height: 790 },
  { file: '04-work-info.zh.png', state: 'work-info', lang: 'zh', height: 920 },
  { file: '05-settings.zh.png', state: 'settings', lang: 'zh', height: 400 },
  { file: '06-failure.zh.png', state: 'failure', lang: 'zh', height: 1000 },
  { file: '01-overview.en.png', state: 'overview', lang: 'en', height: 760 },
  { file: '04-work-info.en.png', state: 'work-info', lang: 'en', height: 940 },
  { file: '05-settings.en.png', state: 'settings', lang: 'en', height: 420 },
];

if (!fs.existsSync(CHROME)) {
  console.error('找不到 Chrome，无法渲染截图。');
  process.exit(1);
}
fs.mkdirSync(outDir, { recursive: true });

let commit = 'unknown';
try {
  commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root }).toString().trim();
} catch {
  /* 不在 git 仓库里 */
}

const manifest = [];
for (const shot of SHOTS) {
  const target = path.join(outDir, shot.file);
  const url = `file://${mock}?state=${shot.state}&lang=${shot.lang}`;
  try {
    execFileSync(
      CHROME,
      [
        '--headless=new',
        '--disable-gpu',
        '--hide-scrollbars',
        '--no-first-run',
        '--no-default-browser-check',
        '--force-device-scale-factor=2',
        `--window-size=460,${shot.height}`,
        `--screenshot=${target}`,
        '--virtual-time-budget=1200',
        url,
      ],
      { stdio: 'pipe' },
    );
  } catch (error) {
    // macOS 无头 Chrome 偶尔在 teardown watchdog 上报错，但截图已经写出。
    if (!fs.existsSync(target) || fs.statSync(target).size === 0) throw error;
    console.warn('chrome exited non-zero after writing', shot.file);
  }
  const size = fs.statSync(target).size;
  manifest.push({ file: `assets/screenshots/${shot.file}`, state: shot.state, lang: shot.lang, width: 920, height: shot.height * 2, uiCommit: commit, bytes: size });
  console.log('rendered', shot.file, size, 'bytes');
}

// 中文 6 张给市场；英文 3 张给英文 README
const zh = manifest.filter((entry) => entry.lang === 'zh');
const en = manifest.filter((entry) => entry.lang === 'en');
fs.writeFileSync(
  path.join(root, 'screenshots.json'),
  JSON.stringify({ version: 2, uiCommit: commit, zh, en }, null, 2) + '\n',
);
console.log('manifest written:', manifest.length, 'shots, commit', commit);
