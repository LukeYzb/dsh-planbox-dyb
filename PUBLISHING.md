# 发布到 dsh-market（及官方 Discover）

本文是操作手册。**当前 npm latest 为 `0.9.9`**（2026-12-25T09:04:14Z，`gitHead=3b3c222`，`v0.9.9` 标签已推 origin 与 GitHub，`market/index.json` 已回填）；GitHub Release `v0.9.9` 已发布（2026-12-25T09:07:42Z），v0.9.8 及更早版本已发布。dshmarket / `dsh-plugin-catalog` 由平台定期重建，版本与安装信息从 npm 读取；**awesome-dsh-plugin 描述更新 PR #26006 已合并（2026-12-24T16:31:18Z，180 秒文案），但目录包最新 `2026.1225.40680` 构建于 2026-12-25T07:22:22Z，早于本次 npm 发布；平台下一次重建前公开目录仍显示旧版本/旧文案**。

**发布完成定义**：npm 包、仓库 README/截图、GitHub Release 三项必须完成；dsh-market / awesome-dsh-plugin 条目、npm 页面、dshmarket 目录、仓库 About/项目描述属于下游同步面，延迟或人工字段必须在 `RELEASE.md` 的同步表里单独记录，不能默认已完成。

## 0. 先决条件

| 项 | 状态 | 说明 |
|---|---|---|
| npm 包 | ✅ 已发布 `0.9.9`（latest，2026-12-25T09:04:14Z；上一版 0.9.8 为 2026-12-24） | 再发新版需要 **granular access token**（read and write）；classic token 现在会被 403 拒绝 |
| `engines.dsh` | ✅ 已声明 `>=0.2.2-rc.1 <0.3.0` | 市场卡片据此显示兼容性 |
| Desktop 自动重启 | ⚠️ 需 DSH Desktop ≥ `0.2.3-alpha.3`（preload `restartHarness`） | `0.2.2-rc.x` 只支持「手动重启 + 重启后自动续跑」 |
| 平台适配 | ✅ 无需额外处理 | 见文末「平台兼容」 |
| GitHub 仓库 | ✅ `https://github.com/LukeYzb/dsh-planbox-dyb` | dsh-market 目录 CI 需要公开 GitHub 仓库 |

## 1. 发 npm

```bash
cd dsh-planbox-dyb
npm publish --registry https://registry.npmjs.org --access public
npm view dsh-planbox-dyb version --registry https://registry.npmjs.org   # 发布后应为最新版
```

> 注意：本机用户级 `~/.npmrc` 的默认 registry 是 npmmirror，发布必须显式带 `--registry https://registry.npmjs.org`。
> npm 现在拒绝用 classic token（`npm login` 会话 token 也一样）发布；需要在 https://www.npmjs.com/settings/<user>/tokens 创建 **Granular Access Token**（Read and write + 包范围），写进 `~/.npmrc` 的 `//registry.npmjs.org/:_authToken`。

## 2. 进 dsh-market（社区目录）

dsh-market 自己不维护条目，目录来自 **awesome-dsh-plugin** 仓库（`data/plugins/`，一个插件一个 YAML）。规则见该仓库 `contributing.md`：

- `url` 必须是 GitHub 地址（`https://github.com/owner/repo`；monorepo 子目录可写 `…/tree/main/<subdir>`，与上游 `contributing.md` 一致）；
- 文件名 = `<owner>__<repo>.yml`；
- `category` 必须在允许列表里，本插件用 `workflow`；
- `description.en` 必填、单行、以句号结尾；
- `icon` 可选，必须是 GitHub 托管的位图（png/jpg/webp）。

公开 GitHub 仓库已建立：`https://github.com/LukeYzb/dsh-planbox-dyb`。提交一个文件：

上游实际文件：`awesome-dsh-plugin/awesome-dsh-plugin` 仓库的 `data/plugins/LukeYzb__dsh-planbox-dyb--dsh-planbox-dyb.yml`（monorepo 子目录约定；条目已在列表中）。**描述文案更新才需要 PR**；当前 PR 材料见 `docs/pr/awesome-dsh-plugin/`（只更新 60 → 180 秒）。README 由上游生成，不要手工提交；截图/图标走仓库自身 `screenshots.json`，重渲即生效。仓库内旧的 `market/LukeYzb__dsh-planbox-dyb.yml` 是历史模板，不作为上游格式依据。

```yaml
url: https://github.com/<owner>/<repo>
name: <owner>/<repo>
category: workflow
description:
  en: 'Plan-task inbox for DSH: register work before a restart, then review and restore it after.'
  zh: 'DSH 计划任务收件箱：重启前登记、重启后审核并恢复中断任务。自动继续默认关闭；开启后真人回合结束且无会话运行时，自动重启并续跑，可能产生模型调用费用。'
```

> 描述里含 `: `（冒号+空格）必须加引号，否则 YAML 解析失败。
> 若要图标：`icon: https://raw.githubusercontent.com/<owner>/<repo>/main/dsh-planbox-dyb/assets/icon-180.png`。

PR 合并后，`awesome-dsh-plugin.com` 与 dsh-market 通常一天内自动收录。

## 3. 官方 Discover 索引（不需要 GitHub）

`market/index.json` 是**官方 Discover format-1**，不是 dshmarket 的自定义目录源。dshmarket 用单独的 `market/dshmarket-index.json`（每项含 `name/url/category`，已用 dshmarket 1.86.1 `loadExtra` 验证 `status:"ok", count:1`）。
不要把 `market/index.json` 加进 dshmarket 的「自定义目录源」，两者格式不同。

`market/index.json` 已随包发布。**推荐用 GitHub 端这份**（永远包含最新版本条目）：

```
https://cdn.jsdelivr.net/gh/LukeYzb/dsh-planbox-dyb@main/dsh-planbox-dyb/market/index.json
```

包的副本 `https://cdn.jsdelivr.net/npm/dsh-planbox-dyb@<version>/market/index.json` 也能用，但它是发布那一刻打包的，永远会漏掉自己这一版，只在核对历史版本时用。

用户操作：开启实验性 **Custom plugin indexes** → **Plugins → Discover → Index sources** → 粘贴上面的 URL。dshmarket 用户则用 `market/dshmarket-index.json` 的自托管 URL。

自托管也可以：把 `market/index.json` 放到任意静态主机（UTF-8、2xx、无重定向）。

本地校验索引（格式 1）：

```bash
node --input-type=module -e "
import { parseMarketIndex } from '<dsh>/node_modules/@deepseek-ai/dsh-plugin-market-index/lib/index.js';
import { readFileSync } from 'node:fs';
parseMarketIndex(JSON.parse(readFileSync('market/index.json','utf8')), 'https://example.com/index.json');
console.log('ok');
"
```

## 4. 平台兼容

插件没有按操作系统分支的代码：宿主半只用 `os.homedir()`、`path` 等可移植 API，客户端半是普通 Web 组件。

- **桌面端宿主**：同一份 npm 包支持 Windows；macOS 0.9.6 已验证通过（用户确认，2026-12-18）；0.9.7 由用户确认（2026-12-23，范围未逐项记录），Linux 未实机验证，不作兼容承诺。客户端为 DSH Web；源码安装时 Windows 用 `install-target.ps1`，其余用 `apply-profile.mjs`；
- **客户端**：DSH Web；iOS/iPadOS 未实机验证，不作兼容承诺；
- **DSH 版本**：`engines.dsh` 已声明；低版本缺失的接口有降级（composer 接口不可用时「建议」退化为复制到剪贴板）。

## 5. 发布后检查

```bash
npm view dsh-planbox-dyb version dist.unpackedSize
dsh plugin --profile web add dsh-planbox-dyb@0.9.9   # 空 profile 冒烟
dsh --profile web --dump-config | grep planbox-dyb
```

清单见 [RELEASE.md](./RELEASE.md)。
