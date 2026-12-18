# 0.9.6 发布门禁与发布记录（2026-12-18）

分支：`main`（由 `0.9.6` 合并，提交 `c526ec7`）；发布目录：`dsh-planbox-dyb/`；状态：**已发布（2026-12-18T10:08:02.098Z）**。

## 1. 版本与来源

- `package.json` = `0.9.6`，`src/client/01-helpers.js` 的 `CLIENT_VERSION` = `0.9.6`；
- CHANGELOG 标题 `[0.9.6] — 2026-12-18`；发布说明 `docs/release-notes/0.9.6.md`；
- `0.9.6` 分支已快进合并回 `main`；`v0.9.6`（annotated 对象 `b64feaa49e6681eb2b2aa850ef7a709ab16328cc`）指向 `c526ec7`，已推 origin 与 GitHub；
- npm `gitHead = c526ec76b418b74621f5ded46253765608551916`。

## 2. 最终门禁（main `c526ec7`）

- `npm run ci`：通过（全量测试、`client.js` 与片段一致、换行守卫）；
- 全量测试 **387** 项：宿主 276（274 通过 + 2 项 Windows 跳过）、客户端 55、生命周期 48、生命周期客户端 2、提问桥单测 6；
- Node 20.5 五项测试文件同为 **387** 项全过；npm/CI 使用 Node 24.21；
- `verify-pack-eol`：30 个打包文本文件全部 LF；
- 本地 `npm pack --ignore-scripts`：**37 文件** / **1,101,059 B packed** / unpacked 1,671,196 B / shasum `2c8adeb1c7675c75550804979133f3906226efa9` / sha256 `83589bef32b462a91ace3dc9d7c4135389b08d4c0438de5bc946fc4e360b52fa`（npm 9.8 的 prepack 环境问题继续用 `--ignore-scripts`，先手工执行 `build-client` 与 `verify-pack-eol`）；
- 干净 `DSH_HOME`（`.clean-096\home`）+ 干净数据目录，`dsh plugin --profile web add` 安装本地 tarball 成功（profile 版本 **0.9.6**），3 次 `node <dsh>/lib/bin.js web --port 0 --no-open`：
  - boot1 `32128:1797588286284`，ready `10:04:49.264Z`，`http://127.0.0.1:52852`；
  - boot2 `45960:1797588293010`，ready `10:04:56.094Z`，`http://127.0.0.1:52861`；
  - boot3 `32640:1797588299566`，ready `10:05:02.472Z`，`http://127.0.0.1:52875`；
  - 三次均 `ready (apply generation 1)`，stderr 为空；验证后已停止三个临时宿主进程（PID 32128/45960/32640，端口 52852/52861/52875）并清理 `.clean-096` 临时目录（首次清理时子进程仍在运行导致文件占用，确认后停止再清理成功）。
- 发布前干净安装过程中曾因 PowerShell `$home` 为只读变量，误把临时 web profile 建到 `C:\Users\yuzhibin\profiles`（18:03 创建、只含本次 tarball）；已确认路径与创建时间后立即删除，随后在真正隔离的 `.clean-096\home` 中重做安装与 3 次启动。

## 3. 实机验证引用

- Windows root-scope 手机弹卡 + 「否」：本机 17:23，host 21752 / `e10a8aa`，详见 `docs/evidence/2026-12-18-0.9.6-host-question-bridge/README.md` §21；
- Windows root 默认版本手机「否」（17:38，host 79780）与「是」立即执行 + 新 boot 续跑（17:40–17:41，host 79780 → 80060，`resumed=1 / failed=0`）：同文件 §22、§23（另一台设备提交 `317a737`、`a5d2629`，已合并入 main）；
- macOS：用户 2026-12-18 确认「mac 设备验证无误」（具体 Mac 宿主/DSH 版本与逐项记录待补）；
- 已知不阻塞项：旧 host 退出 SIGKILL（用户决定不按 host/DSH 缺陷处理）；手机离线时 root scope 无手机卡（操作前提）。

## 4. 发布与回填

- npm publish（`--ignore-scripts --registry https://registry.npmjs.org --access public`）：`dsh-planbox-dyb@0.9.6`；
  - 时间：`2026-12-18T10:08:02.098Z`（`publishTimestamp = 1797588482`），`dist-tags.latest = 0.9.6`；
  - tarball：37 文件 / packed 1,101,059 B / unpacked 1,671,196 B / shasum `2c8adeb1c7675c75550804979133f3906226efa9` / integrity `sha512-dsX2XFVTD5gY4v4CZIUKZ4HM7ozWGLt2bUWY/Ei62mKXpqSZmukBiu6ptXkFTJDXNI/MuOZIE40LtuwwCq6fsA==`；
- `market/index.json`：发布前已把 0.9.6 写入发布包（`publishTimestamp` 先记为预估值 `1797587573`）；发布后仓库 main 回填真实值 `1797588482`（发布包内保留预估值——`npm publish` 后 tarball 不可修改）；
- GitHub Release：`v0.9.6` 已由用户发布（2026-12-18T10:19:44Z，https://github.com/LukeYzb/dsh-planbox-dyb/releases/tag/v0.9.6，API 标记为 latest）；历史遗留的 `v0.9.5`（2026-12-18T10:23:36Z）、`v0.9.4`（2026-12-18T10:25:11Z）也已补建（GitHub API 现列出 7 个 Release：v0.9.0–v0.9.6，均为非 draft、非 prerelease）；
- 发布后观察（2026-12-18 傍晚核对）：`dsh-plugin-catalog` 外部索引仍只列出 `0.9.5`，且 `awesome-dsh-plugin` 描述仍是旧的 60 秒倒计时；0.9.6 的收录与描述更新待平台重建/外部条目 PR；jsDelivr 自索引本次未确认；
- 流程说明：RELEASE.md 的通用门禁列有「专家验收」，本次按用户 2026-12-18 指示直接推进发布，未单独记录专家评审；0.9.4 Windows UI 记录、0.9.5 完整 Windows/Mac UI 走查仍为历史未覆盖项。
