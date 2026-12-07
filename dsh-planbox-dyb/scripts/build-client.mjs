import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// client.js 由本脚本拼接生成：DSH 客户端以单脚本方式加载，不能使用 ESM import。
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const parts = ["01-helpers","02-panel","03-actions","04-banner-apply"];
const chunks = parts.map((name) => {
  const text = fs.readFileSync(path.join(root, 'src', 'client', `${name}.js`), 'utf8');
  return text.replace(/^\/\/ 片段：[^\n]*\n/, '');
});
// 片段各自以换行结尾；去掉拼接后多出的一个换行，保持产物与源码 EOF 一致。
const output = chunks.join('').replace(/\n$/, '');
fs.writeFileSync(path.join(root, 'client.js'), output);
console.log('client.js rebuilt from', parts.length, 'parts');
