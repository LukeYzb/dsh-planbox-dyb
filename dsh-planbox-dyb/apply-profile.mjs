// 把插件以 link 方式接入一个 DSH profile。
// 用法：node apply-profile.mjs <ProfileDir> <SourceDir>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGE_NAME = 'dsh-planbox-dyb';

const [profileDirArg, sourceDirArg] = process.argv.slice(2);
if (!profileDirArg || !sourceDirArg) {
  console.error('用法：node apply-profile.mjs <ProfileDir> <SourceDir>');
  process.exit(2);
}

const profileDir = path.resolve(profileDirArg);
const sourceDir = path.resolve(sourceDirArg);
const profileManifestPath = path.join(profileDir, 'package.json');
const sourceManifestPath = path.join(sourceDir, 'package.json');

if (!fs.existsSync(profileManifestPath)) {
  console.error(`profile 不存在：${profileManifestPath}`);
  process.exit(2);
}
if (!fs.existsSync(sourceManifestPath)) {
  console.error(`插件 manifest 不存在：${sourceManifestPath}`);
  process.exit(2);
}

const sourceManifest = JSON.parse(fs.readFileSync(sourceManifestPath, 'utf8').replace(/^\uFEFF/, ''));
if (sourceManifest.name !== PACKAGE_NAME) {
  console.error(`包名不是 ${PACKAGE_NAME}：${sourceManifest.name}`);
  process.exit(2);
}
if (!fs.existsSync(path.join(sourceDir, 'cordis.patch.yml'))) {
  console.error('缺少 cordis.patch.yml，安装后不会被 bundle 加载。');
  process.exit(2);
}

const raw = fs.readFileSync(profileManifestPath, 'utf8').replace(/^\uFEFF/, '');
let manifest;
try {
  manifest = JSON.parse(raw);
} catch (error) {
  console.error(`无法解析 ${profileManifestPath}：${error.message}`);
  process.exit(2);
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const backupPath = `${profileManifestPath}.bak-${PACKAGE_NAME}-${stamp}`;
fs.copyFileSync(profileManifestPath, backupPath);

// 先完成 node_modules 链接校验与建链，再写 manifest：失败时 profile 必须保持原样。
const linkPath = path.join(profileDir, 'node_modules', PACKAGE_NAME);
fs.mkdirSync(path.join(profileDir, 'node_modules'), { recursive: true });
let previousLink = null;
let linkSpec = null;
try {
  const stats = fs.lstatSync(linkPath);
  if (stats.isSymbolicLink()) {
    previousLink = fs.readlinkSync(linkPath);
    fs.unlinkSync(linkPath);
  } else {
    console.error(
      `目标已存在且不是符号链接：${linkPath}\n` +
        '这通常是之前用 pnpm 安装留下的副本。先删除该目录，再重跑本脚本。',
    );
    process.exit(2);
  }
} catch (error) {
  if (error.code !== 'ENOENT') {
    console.error(`检查链接失败：${error.message}`);
    process.exit(2);
  }
}

try {
  fs.symlinkSync(sourceDir, linkPath, process.platform === 'win32' ? 'junction' : 'dir');

  linkSpec = `link:${sourceDir.replace(/\\/g, '/')}`;
  manifest.dependencies = manifest.dependencies ?? {};
  manifest.dependencies[PACKAGE_NAME] = linkSpec;

  manifest.dsh = manifest.dsh ?? {};
  manifest.dsh.profile = manifest.dsh.profile ?? {};
  const bundles = new Set(Array.isArray(manifest.dsh.profile.bundles) ? manifest.dsh.profile.bundles : []);
  bundles.add(PACKAGE_NAME);
  manifest.dsh.profile.bundles = [...bundles];

  fs.writeFileSync(profileManifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
} catch (error) {
  // 回滚：manifest 与链接都恢复到本次执行前。
  try {
    fs.rmSync(linkPath, { recursive: true, force: true });
    if (previousLink !== null) {
      fs.symlinkSync(previousLink, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
    }
    fs.copyFileSync(backupPath, profileManifestPath);
  } catch {
    /* 回滚失败仍以原始错误退出，备份文件保留 */
  }
  console.error(`安装失败，已回滚 profile：${error.message}`);
  process.exit(1);
}

console.log(`已备份 profile：${backupPath}`);
console.log(`依赖：${PACKAGE_NAME} -> ${linkSpec}`);
console.log(`bundle：${PACKAGE_NAME}`);
console.log(`链接：${linkPath} -> ${sourceDir}`);
console.log('完成。重启 DSH 后生效。');
