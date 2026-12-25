# 发布说明与检查清单

## 当前状态

**npm latest 为 `0.9.9`（2026-12-25T09:04:14.930Z，registry.npmjs.org，`gitHead=3b3c222`，`publishTimestamp=1798189454`）；0.9.9 已发布。** 0.9.9 的主要变更是倒计时「否」改为取消但保留：点「否」只撤销当前窗口，发现项保留，下一句真人消息后按新一轮重新判断并再次倒计时；同时修复宿主提问收到空回答/`NO_PROVIDER` 后不重试的问题，补充提问监听顺序诊断，并记录 console-hm 0.9.3 的监听生命周期问题。详见 `docs/release-notes/0.9.9.md` 与 `docs/evidence/2026-12-25-0.9.9-console-hm-listener/README.md`。`v0.9.9`（annotated，对象 `bfb33f01fbad3f0085f128e23845177df7b1eeff`）已推 origin 与 GitHub；`market/index.json` 已回填真实时间戳；GitHub Release `v0.9.9` 已发布（2026-12-25T09:07:42Z）；GitHub Actions run `51760147759`（main）与 `51760147544`（0.9.9）四 job 全部 success；dshmarket 上游条目 PR #26006 已合并，公开目录待平台按 npm 重建后刷新。

**上一版：`0.9.8`（2026-12-24T05:34:30.480Z，registry.npmjs.org，`gitHead=9921d6e`，`publishTimestamp=1798090470`）；0.9.8 已发布。** 0.9.8 是 0.9.7 的维护补丁：仅移除 `startScanTracked` 硬超时守卫定时器的 `unref()`，修复 Node 20 的 `node:test` 提前收尾、`host.test.mjs` 用例被取消（退出码 1）的问题；功能与 0.9.7 相同。详见 `docs/release-notes/0.9.8.md` 与 `docs/evidence/2026-12-24-0.9.7-ci-node20-failure/README.md`。`v0.9.8`（annotated）已推 origin 与 GitHub；`market/index.json` 已回填真实时间戳；GitHub Release `v0.9.8` 已发布（2026-12-24T06:02:05Z）；GitHub Actions run `51514424025`（`2e00e73`）Node 20/24 四 job 全部 success。

**上一版：`0.9.7`（2026-12-24T02:06:50.050Z，registry.npmjs.org，`gitHead=af2abc0`，`publishTimestamp=1798078010`）；0.9.7 已发布。** 0.9.7 是维护补丁（自定义文本否定解析、异常中断恢复状态机、跨会话重启额度、取消倒计时后残留与误重启、`RestartBanner`、安全加固与 6 张面板截图重渲）；详见 `docs/release-notes/0.9.7.md` 与 `docs/evidence/2026-12-23-0.9.7-maintenance/README.md`。`v0.9.7`（annotated）已推 origin 与 GitHub；`market/index.json` 已回填真实时间戳；GitHub Release `v0.9.7` 已发布（2026-12-24T03:01:23Z）；awesome-dsh-plugin 描述更新 PR #26006 已打开、待合并；Mac 与 Windows 均已实机验证。

**上一版：`0.9.6`（2026-12-18T10:08:02.098Z，registry.npmjs.org，`gitHead=c526ec7`，`publishTimestamp=1797588482`）；0.9.6 已发布。** 主题是 console-hm 手机端可见的判断卡（宿主提问桥，默认 root scope）、默认倒计时 180 秒、取消倒计时后结算旧发现项、续跑冷却弹卡延迟修复、多会话选最新在线会话、恢复提示改「修复中断异常然后继续」；详见 `docs/release-notes/0.9.6.md` 与 `docs/evidence/2026-12-18-0.9.6-release-gates/README.md`。`v0.9.6`（annotated）已推 origin 与 GitHub；`market/index.json` 已回填 0.9.6 真实时间戳；GitHub Release `v0.9.6` 已发布（2026-12-18T10:19:44Z）；已验证 Windows 与 macOS（Mac 由用户 2026-12-18 确认）；历史 GitHub Release `v0.9.5`（10:23:36Z）、`v0.9.4`（10:25:11Z）也已补建。

**上一版：`0.9.5`（2026-12-17T08:44:22.179Z，registry.npmjs.org，`gitHead=c3325ed`，`publishTimestamp=1797497062`）；0.9.5 已发布。** 主题是输入区接管式判断卡（仿审批卡「等待审批」+ 否 / 是，兼容 notify-me 快捷审批）与备注 / 设置 / 额度修复、打包换行统一 LF；详见 `docs/release-notes/0.9.5.md` 与 `docs/evidence/2026-12-17-0.9.5-release-gates/README.md`。`v0.9.5` 标签已推，`market/index.json` 已回填；GitHub Release 已于 2026-12-18（10:23:36Z）补建。

**更早：`0.9.4`（2026-12-17T03:52:20.510Z，registry.npmjs.org，`gitHead=8f54afa`，`publishTimestamp=1797479540`）；0.9.4 已发布。** 0.9.4 主题是中断判定补齐、扫描可靠性与缓存修复、客户端刷新收敛与安全 P2（见下方 0.9.4 小节与 `docs/release-notes/0.9.4.md`）；`v0.9.4` 标签已推，GitHub Release 已于 2026-12-18（10:25:11Z）补建。

**更早版本：`0.9.3` 及以前已发布；历史发布记录保留在下方对应小节和 `docs/evidence/`。** 当前基线以顶部 0.9.9/0.9.8/0.9.7 信息与各版本小节为准，不再在此重复旧版打包快照。

## 0.9.9（已发布 2026-12-25T09:04:14Z）

- 分支：`0.9.9`，从 `main` 的 `a3b3e1c` 分出；版本号与 `CLIENT_VERSION` 为 0.9.9。
- 范围：倒计时「否」改为取消但保留（发现项保留、本轮预算保持已用、取消不再写 ack、下一句真人消息后释放预算并按新一轮重新倒计时、移除「本轮已取消」标签）；宿主提问收到空回答/`NO_PROVIDER` 后每约 5 秒重试同一提问直到截止；首次发问记录 `user-questions/request` 监听顺序；记录 console-hm 0.9.3 监听生命周期问题（`claimed` 监听随 `mp-ws` 断线消失，修复在 console-hm 侧）。详见 `CHANGELOG.md`、`docs/release-notes/0.9.9.md` 与 `docs/evidence/2026-12-25-0.9.9-console-hm-listener/README.md`。
- 测试清单：**414** 项（宿主 290 = 288 通过 + 2 项 Windows 跳过、客户端 58、生命周期 53、生命周期客户端 2、提问桥 11）。2026-12-25 全量 `npm run ci`（带子进程权限）通过：客户端重建、测试、EOL（30 个文本文件全 LF）与产物一致性检查均通过；Node 20.5 五个测试文件全部通过（host 288 通过 + 2 跳过、client 58、auto-lifecycle 53、auto-lifecycle-client 2、countdown-question 11）；Node 24.21 `npm run ci` 通过。
- 发布（2026-12-25，本机 `npm publish --ignore-scripts --registry https://registry.npmjs.org --access public`）：`dsh-planbox-dyb@0.9.9`，`publishTimestamp=1798189454`（`2026-12-25T09:04:14.930Z`），`gitHead=3b3c222d939ce51134dbefb0cc75dcfd53b3b6ea`，37 文件 / 1,552,051 B unpacked / 965,611 B packed，shasum `6af4c48d613f379f4d68393a5db7fdcd3b581fc9`，`dist-tags.latest=0.9.9`。
- `main` 已快进到 `0.9.9`（`3b3c222`）；annotated tag `v0.9.9`（对象 `bfb33f01fbad3f0085f128e23845177df7b1eeff`，指向 `3b3c222`）已推 origin 与 GitHub；`market/index.json` 发布前预置 0.9.9 条目（预估 `1798189930`），发布后 `main` 回填真实值 `1798189454`；GitHub Release `v0.9.9` 已发布（2026-12-25T09:07:42Z，id `497138652`，https://github.com/LukeYzb/dsh-planbox-dyb/releases/tag/v0.9.9）。
- CI：GitHub Actions run `51760147759`（main，`3b3c222`）与 `51760147544`（`0.9.9`）ubuntu/windows × node 20/24 四个 job 全部 success；本地 Node 20.5 与 Node 24.21 均 414 项全通过。
- 实机：Windows 桌面端 2026-12-25 拉取并加载 0.9.9 最新代码，此前已实测「否」保留、下一句真人消息重排与随后的重启续跑；Mac 侧在 0.9.9 分支（诊断版 `470f29b`，后续 `82662fa` 仅追加记录和 CHANGELOG）完成 console-hm 0.9.3 漏卡现场记录，并验证 PlanBox 触发、重试、「否」保留与下一句真人消息重排正常；用户确认发布。
- dshmarket：上游条目已收录；awesome-dsh-plugin PR #26006 已合并（2026-12-24T16:31:18Z，描述更新为 180 秒默认倒计时）；平台目录从 npm 读取，`dsh-plugin-catalog` 最新构建 `2026.1225.40680`（2026-12-25T07:22:22Z）早于本次 npm 发布（09:04:14Z），因此 dshmarket 目录下一次平台重建前不会包含 0.9.9；2026-12-25 发布后核对 awesome-dsh-plugin 页仍显示旧版本/60 秒文案。

## 0.9.8（已发布 2026-12-24T05:34:30Z）

- 分支：`0.9.8`，从 `main` 的 `9a5ff4d`（合并 0.9.7 后的 `main`）分出；版本号与 `CLIENT_VERSION` 为 0.9.8。
- 范围：仅修复 0.9.7 引入的扫描硬超时守卫 `timer?.unref?.()` 导致的 Node 20 CI 失败（删除 `dsh-planbox-dyb/index.js` 该 1 行；`tracked.finally()` 中的 `clearTimeout(timer)` 保持不变），以及文档/市场索引同步。功能与 0.9.7 相同。
- 测试清单：**409** 项（宿主 289 = 287 通过 + 2 项 Windows 跳过、客户端 58、生命周期 53、生命周期客户端 2、提问桥 7）。2026-12-24 全量 `npm run ci`（带子进程权限）通过：客户端重建、测试、EOL（30 个文本文件全 LF）与产物一致性检查均通过；Node 20.5 五个测试文件全部通过（host 287 通过 + 2 跳过 + 0 cancelled、client 58、auto-lifecycle 53、auto-lifecycle-client 2、countdown-question 7）。
- 发布（2026-12-24，本机 `npm publish --ignore-scripts --registry https://registry.npmjs.org --access public`）：`dsh-planbox-dyb@0.9.8`，`publishTimestamp=1798090470`（`2026-12-24T05:34:30.480Z`），`gitHead=9921d6e0afdb404479f160ec196056b392a69278`，37 文件 / 1,546,436 B unpacked / 964,101 B packed，shasum `a75537549c78403082d12d45aac6483e3526d789`，`dist-tags.latest=0.9.8`。
- `main` 已快进到 `0.9.8`（`9921d6e`）；annotated tag `v0.9.8`（对象 `06db376b2833ada130f76794707a63ce8a213ac9`，指向 `9921d6e`）已推 origin 与 GitHub；`market/index.json` 发布前预置 0.9.8 条目（预估 `1798089800`），发布后 `main` 回填真实值 `1798090470`；GitHub Release `v0.9.8` 已发布（2026-12-24T06:02:05Z）。
- CI：GitHub Actions run `51514424025`（`2e00e73`，即修复提交，0.9.7 分支 / 0.9.8 代码相同）ubuntu/windows × node 20/24 四个 job 全部 success；分析见 `docs/evidence/2026-12-24-0.9.7-ci-node20-failure/README.md`。

## 0.9.7（已发布 2026-12-24T02:06:50Z）

- 分支：`0.9.7`，从 `main` 的 `eefff76` 分出；版本号与 `CLIENT_VERSION` 为 0.9.7。
- 范围：自定义文本回答的否定解析（P1）、取消批次后扫描缓存失效、倒计时到点后的判断卡文案与 `RestartBanner` 请求/乱序保护、测试环境隔离、异常中断恢复的 attempt/回合级状态机修复、跨会话重启额度按事件时间释放与更深尾部核对、取消倒计时后预算时间基线修复、扫描代际复查与硬超时、到点跨会话核对、前端细节与安全请求体/脱敏加固，以及 0.9.7 时期 6 张面板截图重渲；详见 `CHANGELOG.md` 与 `docs/release-notes/0.9.7.md`。
- 测试清单：**409** 项（宿主 289 = 287 通过 + 2 项 Windows 跳过、客户端 58、生命周期 53、生命周期客户端 2、提问桥 7）。2026-12-24 全量 `npm run ci`（带子进程权限）在 `3e42fbb`、`8c5db80` 与合并后的 `main`（`af2abc0`）均通过：客户端重建、测试、EOL 与产物一致性检查均通过；Node 20.5 四个非宿主测试文件 7 / 53 / 58 / 2 通过。
- 发布（2026-12-24，本机 `npm publish --ignore-scripts --registry https://registry.npmjs.org --access public`）：`dsh-planbox-dyb@0.9.7`，`publishTimestamp=1798078010`（`2026-12-24T02:06:50.050Z`），`gitHead=af2abc049f44f9013a367ebf082bd05476465224`，37 文件 / 1,546,232 B unpacked / 964,094 B packed，shasum `afbff47de48f5ccb878870623c29745f87436c45`，`dist-tags.latest=0.9.7`。此前本地 `~/.npmrc` 的 npm token 曾过期（两次 401/404）；用户重新生成 granular access token 后 `npm whoami` 通过再发布。
- `main` 已快进到 `0.9.7`（`af2abc0`）；annotated tag `v0.9.7`（对象 `4539ea6108ad48d1bb1b276f2a7a851069bdc209`，指向 `af2abc0`）已推 origin 与 GitHub；`0.9.7` 分支与 `main` 指向 `af2abc0`，回填文档随后提交到 `main`；`market/index.json` 发布前预置 0.9.7 条目（包内 `publishTimestamp` 为预估值 `1798072952`），发布后 `main` 回填真实值 `1798078010`。
- 发布材料：三个历史 GitHub Release 的规范化正文在 `docs/release-notes/github/`；awesome-dsh-plugin 的 PR 材料在 `docs/pr/awesome-dsh-plugin/`。
- 本分支 `npm pack --ignore-scripts --dry-run`（`8c5db80`）：**37 文件 / 964,094 B packed / 1,546,232 B unpacked**（tarball sha256 `2abef671604f81ba7465c2a09afe2fd560124cd693bf889ad2f1458321f4898a`；含 `market/index.json` 0.9.7 预置条目及其打包时间戳预估值）；验证记录见 `docs/evidence/2026-12-23-0.9.7-maintenance/README.md`。
- 干净 profile（2026-12-24 最终构建 `8c5db80`，DSH CLI 0.2.3-alpha.4）：隔离 `DSH_HOME` 安装 0.9.7 tarball 成功（`plugin --profile web list` 显示 `dsh-planbox-dyb@0.9.7`，`--dump-config` 含 `planbox-dyb`）；连续 3 次 `dsh web --port 0 --no-open` 均输出 `[planbox-dyb] ready (apply generation 1)`（端口 50972 / 50974 / 50979，bootId `29344:1798075443045` / `30328:1798075446992` / `30032:1798075450863`）；临时进程与目录已清理。此前 `b6ae216` 构建同样 3 次通过（bootId `22880:1798072991202` / `26672:1798073003814` / `268:1798073008099`）。
- 实机：Mac 设备 2026-12-24 09:05–09:16 完成最终代码（`b6ae216` / `e874b7d` / `8c5db80`）真实触发 → countdown → root 宿主提问 → console-hm 手机推卡 → 点「是」自动重启并 `resumed=1 / failed=0`，以及「否」取消不重启双路径验证；Windows 设备 2026-12-24 08:48–09:00 记录到扫描发现、会话尾部预算重置、root 提问发出、桌面桥自动重启（`autoRestarts via:desktop`，`1-b6rygt` / `1-14gai4g`）、新 boot `23784:1798073940429` `resumed=1 / failed=0`、发现项归零；Windows 尚未单独复测「否」取消路径（Mac 已覆盖）。详见 `docs/evidence/2026-12-23-0.9.7-maintenance/README.md`。

## 0.9.6（已发布 2026-12-18T10:08:02Z）

- 主题：console-hm 手机端可见的判断卡（宿主提问桥，默认 root scope）、默认倒计时 180 秒、取消倒计时时结算旧发现项、续跑冷却导致的弹卡延迟修复、多会话选最新在线会话、中断恢复提示改为「修复中断异常然后继续」。
- 门禁：`npm run ci` 通过；测试 **387** 项（宿主 276 = 274 通过 + 2 项 Windows 跳过、客户端 55、生命周期 48、生命周期客户端 2、提问桥单测 6）；Node 20.5 五项测试文件全通过；`verify-pack-eol` 30 个打包文本文件全 LF；本地 pack **37 文件 / 1,101,059 B packed / 1,671,196 B unpacked**，shasum `2c8adeb1…`，sha256 `83589bef…`；干净 `DSH_HOME` + 干净数据目录 tarball 安装后 3 次 `dsh web --port 0 --no-open` 均 `ready (apply generation 1)`（bootId `32128:1797588286284` / `45960:1797588293010` / `32640:1797588299566`），安装版本 0.9.6。
- 实机验证：Windows root-scope 手机弹卡并点「否」（17:23）与 root-default 手机「否」（17:38）、「是」立即执行并自动续跑（17:40–17:41，`resumed=1 / failed=0`）；macOS 0.9.6 已验证通过（用户确认，2026-12-18）；旧 host SIGKILL 按用户决定不作为 host/DSH 层问题处理；手机离线时 root scope 无手机卡（操作前提）。
- 发布（2026-12-18，本机 `npm publish --ignore-scripts --registry https://registry.npmjs.org --access public`）：`dsh-planbox-dyb@0.9.6`，`publishTimestamp=1797588482`（`2026-12-18T10:08:02.098Z`），`gitHead=c526ec76b418b74621f5ded46253765608551916`，37 文件 / 1,671,196 B unpacked / 1,101,059 B packed，shasum `2c8adeb1c7675c75550804979133f3906226efa9`，`dist-tags.latest=0.9.6`。
- `v0.9.6`（annotated，对象 `b64feaa49e6681eb2b2aa850ef7a709ab16328cc`，指向 `c526ec7`）已推 origin 与 GitHub；`0.9.6` 分支与 tag 指向 `c526ec7`，`main` 随后包含发布后文档提交（当前为 `eefff76`）；`market/index.json` 发布前预置 0.9.6 条目（包内 `publishTimestamp` 为预估值 `1797587573`），发布后仓库 main 回填真实值 `1797588482`；GitHub Release `v0.9.6` 已由用户创建并发布（2026-12-18T10:19:44Z，https://github.com/LukeYzb/dsh-planbox-dyb/releases/tag/v0.9.6）；历史遗留的 `v0.9.5`、`v0.9.4` 已由用户补建（10:23:36Z / 10:25:11Z）；dshmarket 外部目录在 2026-12-18 核对时仍只到 0.9.5 且描述为旧的 60 秒，后续状态需复查；awesome-dsh-plugin 页面在 2026-12-23 核对时仍为旧的 60 秒文案，PR 材料已准备。
- 历史遗留：0.9.4 Windows UI 走查与 0.9.5 完整 Windows/Mac UI 走查未见新增记录；专家验收未单独记录（按用户指示推进发布）；Linux/iOS 未验证。

## 0.9.5（已发布 2026-12-17T08:44:22Z）

- 主题：输入区接管式判断卡（仿审批卡「等待审批」+ 否 / 是，与输入卡同宽，兼容 notify-me Windows Toast「同意 / 拒绝」）、`chatNotice` 设置开关、所有任务可编辑备注、发现项结算与重启额度修复、长回合助手文本边界收窄、打包换行统一 LF + 守卫、死代码清理与 GitHub Actions。
- 门禁：测试 **376** 项（宿主 276 = 274 + 2 Windows 跳过、客户端 55、生命周期 43、生命周期客户端 2）；Node 20.5 与 Node 24.21 均通过；`npm run ci` 通过；`verify-pack-eol` → 29 个文本文件全 LF；本地 pack 36 文件 / **1,093,243 B packed** / shasum `5777896f…` / sha256 `db5a9387…`；解包后文本文件 0 个 CRLF。
- 发布（2026-12-17，本机 `npm publish --registry https://registry.npmjs.org --access public --ignore-scripts`）：`dsh-planbox-dyb@0.9.5`，`publishTimestamp=1797497062`（`2026-12-17T08:44:22.179Z`），`gitHead=c3325ed`，shasum `5777896ff2b5a5cc38f83429dc2f05ea3a05daf7`，36 文件 / 1,648,467 B unpacked / 1,093,243 B packed，`dist-tags.latest=0.9.5`；
- `v0.9.5`（annotated）已推 origin 与 GitHub；`market/index.json` 已回填 0.9.5 条目（`publishTimestamp=1797497062`）；GitHub Release 已于 2026-12-18（10:23:36Z）补建；用户对判断卡 / 通知验证反馈“满意”，完整 Windows / Mac 0.9.5 UI 走查待补。
- 安全 / 兼容：数据格式向后兼容；0.9.4 用户可直接升级；`chatNotice` 默认仍为 `true`（会话提示），静默模式为显式配置。

## 0.9.4（已发布 2026-12-17T03:52:20Z）

- 变更：`aborted + disposed` 计入「中断」；`running=true` 超时（默认 30 分钟）判「疑似卡住」；自动继续只处理「发现」项（手动/模型/中断不触发）；修复失效粘性发现遮挡助手触发；SA-1 扫描串行化；running 会话/运行中缓存不复用（`updatedAt` 问题）；SA-10 广播去重忽略 `at`；事件全丢低频有限兜底重扫（默认 5 分钟 × 3 次）；客户端刷新单飞/合并/看门狗/退避等；安全 P2（loopback Origin、读接口守卫、client-error 分桶限流与清洗、plugin.log 权限）；测试 **361** 项（宿主 268 = 266 + 2 跳过、客户端 52、生命周期 39 + 2）。
- 门禁：`npm test` 361 项全过；`npm run ci` 通过（提交后）；`npm pack` 35 文件 / **1,080,378 B packed** / 1,594,955 B unpacked（shasum `65b48e9e…`）。
- 发布（2026-12-17，本机 `npm publish --registry https://registry.npmjs.org --access public`）：`dsh-planbox-dyb@0.9.4`，`publishTimestamp=1797479540`（`2026-12-17T03:52:20.510Z`），`gitHead=8f54afa4334d8023379b6c5074eed6359339d9ec`，35 文件 / 1,080,378 B packed / 1,594,955 B unpacked，`shasum=65b48e9ef5d3403da02155d5c5dc1594c0fb14c4`，dist-tags `latest=0.9.4`；标签 `v0.9.4` 已推两远端；`market/index.json` 已回填 0.9.4；GitHub Release 已于 2026-12-18（10:25:11Z）补建。
- 补验（2026-12-17 晚）：干净 profile 本地 tarball 3 次启动通过（Desktop 0.15.1）；Mac 网页端（推送流、bridge-ping、无轮询）通过；Mac 插件 UI 用户确认无误；自动恢复功能链路通过（扫描 0→1 → 倒计时 → 到点复核 → 桌面桥 → 新 boot → resumed=1/failed=0 → 发现项 1→0；旧 host 的 SIGKILL 已确认是 Trae 强制结束，后续一次干净重试因本会话仍 running 触发 5 分钟忙碌超时被取消，属预期保护）；13:52 的启动为手动重启，autoRestarts 无新增。详见 `docs/evidence/2026-12-17-0.9.4-release-gates/README.md` §5。
- 未覆盖 / 待办：Windows 0.9.4 实机 UI 走查记录仍缺；GitHub Release 已于 2026-12-18（10:25:11Z）补建（不再 404）；缺一个排除 Trae 干预且宿主退出码 0 的完整 E2E 样本（可选）；CRLF 打包差异已在 `main`（0.9.5-dev）修复（`.gitattributes` 固定 LF + `scripts/verify-pack-eol.mjs` 守卫接入 `prepack`/`ci`），0.9.4 已发布不回改（`scripts/planbox-supervise.sh` 工作区 CRLF 有 POSIX 隐患，0.9.3 也存在）。

## 0.9.3（已发布 2026-12-16T09:16:08Z）

- 主题：**去掉常驻轮询**——宿主新增变更广播（`store.onChange` → `createChangeBroadcaster`，60ms 合并）与推送流 `GET /api/planbox/stream`（`ready`/`changed` 帧、15s 心跳、断开清理、`dispose` 结束连接）；客户端删除 0.5s 徽标轮询、5s 状态轮询与 5s 重启横幅拾取，改由推送流 + 焦点/可见性 + 自身操作事件驱动刷新（`startPlanboxStream`：重连退避 500ms×1.8 封顶 15s，重连收到 `ready` 后 load 并 `announceBoot` 退役旧标签页；无轮询兜底）；
- 诊断捕获（保留）：window error/unhandledrejection、`console.error` 过滤（subscriber failed / #185 / session-status / reading acknowledgement）、`fetch`/`XHR` 4xx/5xx（URL+状态+响应体片段，跳过 `client-error`，10s 去重）、focus/blur/visibilitychange（300ms 节流）；React #185 根因已定位为 DSH 官方 `ui-primitives` Menu effect（讨论 #14605），插件侧仅做诊断，不修 DSH；
- P2 收尾：`/api/planbox/client-error` 服务端限流（30 条/10 秒）+ `scrubSecrets` 脱敏；`/api/planbox/config` POST 加 loopback 校验（403）；`saveScanSessions`/`saveScanSticky` 内容未变不再广播 `changed`；`dispose` 结束已打开的推送流（补测试）；清理提到旧轮询的过时注释；`package.json`/`CLIENT_VERSION` 升 0.9.3；README/RELEASE/HANDOFF 分支说明更新；
- 测试 **340** 项全过（宿主 251 = 249 通过 + 2 项 Windows 跳过、客户端 50、生命周期 37 + 2），2026-12-16 在 `d8ea726` 复跑；
- 2026-12-16 测试路由事故修复：测试进程不再触发真实 `planbox-relaunch.mjs`（显式禁用 + 入口识别 + 定时器清理 + relaunch 锁）；本机 mac **341** 项通过（宿主 252 = 251 + 1 跳过、客户端 50、生命周期 37 + 2）；Windows 复跑 **341** 项通过（2026-12-16，HEAD `01467fd`：宿主 252 = 250 通过 + 2 跳过、客户端 50、生命周期 37 + 2）；见 `docs/INCIDENT-2026-12-16-test-relaunch-loop.md`；
- 发布门禁（2026-12-16，Windows Desktop 0.15.1 / DSH 0.2.3-alpha.4）：`npm pack` 35 文件 / 1,073,620 B packed / 1,570,482 B unpacked；干净 profile（独立 `DSH_HOME`+数据目录，临时 `.credentials.yaml`，验证后删除）安装 tarball 后 3 次 `dsh web --port 0 --no-open` 启动通过（bootId `10532:1797403987902` / `28128:1797403992956` / `30324:1797403997890`，端口 58124/58129/58134，均 `ready (apply generation 1)`，无 import/启动错误）；运行中的桌面宿主（bootId `23924:1797393501950`，03:58:26Z 起未重启）日志确认 `03:58:28.581Z 页面接入推送流`、推送流断开/重连正常、无推送流报错与 403/429、`bridge-ping` 无周期；`#185` 仍会出现（今日 29 次，DSH 官方问题）；
- 自动重启 E2E 复验（2026-12-16 16:27–16:29 本地 / 08:27–08:29Z，0.9.3）：用户触发句（seq=50121）→ `running=true` 后 181 ms 扫描 0→1 → 60 秒倒计时（restartAt=1797409731110）→ 到点复核 → 「重启中」提示回合 busy 延后 1 次 → tick deferred-busy → wake 543 ms → exit code 0 → 桌面拉起 → 新 `bootId=29944:1797409737350` → boot 续跑 `resumed=1`/`failed=0` → 发现项 1→0；无自循环；`auto-run.json` status=done、restartAt=0、desktopBridge=0；详见证据 §7；
- 手动 UI 走查（2026-12-16，用户确认无误）：面板条目详情、忽略+撤回、设置保存（正则）、角标视觉时延、刷新后 `[planbox-dyb] client v0.9.3`、无「上一代」提示（用户确认）；刷新页面推送流重连日志 08:30:40.974–08:30:41.494 正常；详见证据 §8；
- 发布（2026-12-16，本机 `npm publish --registry https://registry.npmjs.org --access public`）：`dsh-planbox-dyb@0.9.3`，`publishTimestamp=1797412568`（`2026-12-16T09:16:08.110Z`），`gitHead=d46cc899210f08dd9baa23b6dc83c51570e87cfb`，tarball 35 文件 / 1,074,714 B packed / 1,573,432 B unpacked / `shasum 61547a804806e517146eba4986449b69b8a0f657`，`latest=0.9.3`；标签 `v0.9.3` 已推（annotated 对象 `5fcf81f`，指向 `d46cc89`），CodeArts 与 GitHub 两远端一致；`market/index.json` 已回填 0.9.3；发布后冒烟：独立 `DSH_HOME` 干净 profile 从 npm registry 安装 `dsh-planbox-dyb@0.9.3` 成功并启动一次（`ready (apply generation 1)`，已清理临时目录）；GitHub Release `v0.9.3` 已由用户发布（2026-12-16T09:19:59Z，https://github.com/LukeYzb/dsh-planbox-dyb/releases/tag/v0.9.3）；
- Mac 网页端复核（2026-12-16，Mac 0.15.0 / DSH 0.2.3-alpha.3，HEAD `96261df`）：页面接入推送流、bridge-ping、无轮询、`autoResume=false` 均通过；页面仍有宿主侧 `api/changes.summary` 404 与 React #185（非 PlanBox 路由）；**视觉点击走查（面板、设置、忽略/撤回）：用户 2026-12-16 确认无误**（证据 §9）。
- 发布后复验（2026-12-17，`main` `7262b85` / npm 0.9.3）：测试 341 项 + `npm run ci` 通过；已发布 tarball 与仓库 `npm pack` 产物文件清单一致（35 文件），逐文件哈希仅 `market/index.json` 不同（发布后回填了 0.9.3 条目，属预期；其余 34 文件一致）；独立 `DSH_HOME` 干净 profile 从 npm 安装 `dsh-planbox-dyb@0.9.3` + 3 次 `dsh web --port 0 --no-open` 启动通过（bootId `16280:1797467717512` / `14284:1797467721495` / `3444:1797467725413`）；运行中宿主今日日志无 stream/403/429 错误（详见证据 §11）；
- 自动重启 E2E 再复验（2026-12-17 08:36–08:38 本地 / 00:36–00:38Z，0.9.3 发布版）：用户触发句「重启验证」（seq=50773）→ `running=true` 后 **157 ms** 扫描 0→1 → 重置重启额度 → 60 秒倒计时（restartAt=1797467887482）→ 到点复核 armed seq=50773 → 「重启中」提示回合 busy 延后 1 次 → tick deferred-busy → wake 494 ms → exit code 0 → 桌面拉起 → 新 `bootId=6044:1797467893361` → 新页面 00:38:20.004Z 接入推送流 → boot 续跑 `resumed=1 failed=0` → 发现项 1→0；auto-run status=done、restartAt=0、desktopBridge=0、autoRestarts=[{via:desktop, fingerprint:1-1uumxsl}]；无自循环；新进程页面另有 DSH 宿主侧 `api/changes.summary` 404（非 PlanBox 路由）；证据 §12；
- 未覆盖/待办（历史记录）：dshmarket 目录待平台每日重建；`user/message` 路径仅单测；headless「1 回合」不可行（未覆盖，非失败）；Linux/iOS 未验证。

## 0.9.2（已发布 2026-12-15T08:56:33Z）

- 面向 0.9.1 的「回合结束但界面迟迟不显示」修复：回合结束首扫延后 600ms 并强制重读刚结束的会话、不再在 `turn/end`/`assistant/message` 清缓存、静默窗口（`scanQuietUntil`）；扫描降载（`reuseSessions`）、单飞按要求合并 + 代际复查；`running=true` 与 `user/message` 立即强制重读；客户端 0.5 秒轻量徽标轮询 + 5 秒刷新（`createBadgePoller`）；关键词/排除词默认值与旧配置迁移；客户端脚本错误上报（监听随卸载清理）；`/pending` 轮询只读缓存不再触发扫描（详见 CHANGELOG `[0.9.2]`）；
- 测试 **331 项**（宿主 243 = 241 通过 + 2 项 Windows 跳过的 POSIX 权限用例、客户端 49、生命周期 37 + 2）；
- 发布（2026-12-15，本机直接 `npm publish --registry https://registry.npmjs.org --access public`）：`dsh-planbox-dyb@0.9.2`，`publishTimestamp=1797324993`，`gitHead=39b7831`，tarball 35 文件 / 1,065,985 B / `shasum 811c67cf1e23536125221c549252adac722ff191`，`latest=0.9.2`；标签 `v0.9.2` 已推（annotated，指向 `39b7831`）；`market/index.json` 已回填 0.9.2；GitHub Release `v0.9.2` 已发布（2026-12-15，https://github.com/LukeYzb/dsh-planbox-dyb/releases/tag/v0.9.2，正文 `docs/release-notes/0.9.2.md`）；仓库 About 中英文案已粘贴（2026-12-15）；剩余仅 dshmarket 目录平台侧重重建；
- 评审：planbox专家团 7 人只读评审（2026-12-15）结论为文档与验证门禁未闭环；已按评审补强代码/测试/文档，仍需做的验证见下；
- 发布前门禁结果（2026-12-15 实机，`docs/evidence/2026-12-15-0.9.2-release-gates/README.md`）：① 桥 E2E 正向（含活动回合延后一次）与取消一次**通过**；② 浸泡 5 条真人轮次 + 3 条插件提示 + 1 条续跑，回复全部正常显示**通过**；③ 角标：`running=true` 强制重读 0.257 秒、助手触发经 600ms 延迟扫描 0.671 秒；`user/message` 事件在本窗口未投递，该路径仅单测覆盖（未实机覆盖）；④ 长回合助手触发发现**通过**（人工清粘性项后，`triggerSource=assistant`）；⑤ 干净 profile（独立 DSH_HOME + `--port 0`）tarball 安装 + 3 次启动**通过**（无 import/启动错误）；「1 回合」在无 UI 的 headless profile 不可行（插件要求 `connection`/`sessionController`，headless 模板没有）——记为未覆盖，非失败；⑥ **Mac 网页端验证：用户 2026-12-15 确认无误**；⑦ 待做：`npm publish`、`market/index.json` 回填（真实 `publishTimestamp`）、`v0.9.2` 标签 + GitHub Release、`validation/state.json` 更新；
- 实机问题修复（2026-12-15）：Mac 复现的「桌面重启延后自锁」（`06c5dab`：延后期间 tick 返回 `deferred-busy`，提示去重按重启轮次）；「安装目录内容更新后 tick 被 self-replaced 跳过」（`cb0315b`：改为继续自动链路，目录缺失/半删除仍停手）；「续跑后助手触发被已消费 `userSeq` 吞掉」（`c40aa4f`：`scanSettled` 记账时间判定）；修复后自动重启端到端**通过**（证据 §7/§8）；
- 已知残留（P2，可随后）：`/pending` 的 0.5 秒轮询在非静默期仍会触发过期缓存后台刷新（只影响扫描时机，不影响功能；**0.9.3 已移除该轮询**）；`/api/planbox/client-error` 无服务端限流/脱敏、`/config` 无 loopbackGuard（存量；**0.9.3 已处理**：client-error 限流 + `scrubSecrets` 脱敏、config POST 回环校验）；web profile 仍保留 `hmr.root`（本地开发切 web profile 仍会热重载，不影响发布物）。

## 0.9.1（已发布 2026-12-14T10:01:40Z）

- 功能改动在分支 `0.9.1`（原 `0.9.2` 更名，包版本随之回到 0.9.1）：粘性发现语义、按 bridgeAt 桥去重、移除诊断探针；
- 测试 306 项本机复跑全绿（宿主 222 = 220 通过 + 2 项 Windows 跳过、客户端 45、生命周期 37 + 2）；
- npm `latest` 已更新为 **0.9.1**（2026-12-14T10:01:40.169Z），`gitHead=0ca4ae6`，tarball 35 个文件 / 653.5 kB / `shasum 4e97742c…`；npm 页面 README 与截图随新 tarball 刷新；
- 端到端实测（2026-12-14 09:49–09:50 UTC）：真人回合结束触发 → 60 秒倒计时 → 到点复核无新发言 → 写桌面桥 → 页面 `restartHarness` → 进程 code 0 退出 → 桌面重新拉起 → `boot-resume resumed=1` → 本会话被续跑（证据 `docs/evidence/2026-12-14-auto-restart-e2e/`）；
- Windows 5 项手动验证已通过（见 `validation/state.json`，2026-12-14）；
- `market/index.json` 已回填 0.9.1 条目（`publishTimestamp=1797242500`）；`v0.9.1` 标签指向发布提交 `0ca4ae6`；GitHub Release 见 `docs/release-notes/0.9.1.md`；
- GitHub Release `v0.9.1` 已发布（2026-12-14T10:10:03Z，https://github.com/LukeYzb/dsh-planbox-dyb/releases/tag/v0.9.1）；
- dshmarket 条目文案已按 0.9.1 语义更新：PR **awesome-dsh-plugin#23007**（2026-12-14T10:31:41Z，fork 分支 `LukeYzb:planbox-0.9.1-copy`，commit `0525236`，1 文件 +2/-2，只改 `description.zh` / `description.en`，不再写「空闲自动重启」）；PR 材料同步在 `dsh-planbox-dyb/market/LukeYzb__dsh-planbox-dyb.yml`；
- 发布后同步项（dshmarket 目录重建、仓库 About 文案、npm 页面人工确认）单独跟踪，不影响本次发布完成判定。

## 发布范围与宣传材料同步

发布不是"npm publish 就结束"。每次发版按下表同步；能自动化的进仓库，不能自动化的在发布当天人工确认：

| 面 | 载体 | 谁更新 | 状态（0.9.9 已发布） |
|---|---|---|---|
| npm 包 | registry tarball | `npm publish` | ✅ 0.9.9（2026-12-25，latest）；0.9.8 为上一版 |
| npm 页面 | 包内 README / screenshots.json | 只能随新版本发布 | ✅ 随 0.9.9 tarball 发布；README/截图未改，沿用 0.9.7 面板图（6 张 3200×1800，模拟数据） |
| GitHub / CodeArts README | 仓库 README + assets | git push | ✅ 已随 0.9.9 发布与回填推送到 `main` |
| 仓库 About / 项目描述 | GitHub / CodeArts 网页字段 | 网页或 API | ✅ 已设置（发布者维护；本轮未改动） |
| awesome-dsh-plugin 条目 | 上游 `data/plugins/…yml` | PR | ✅ PR #26006 已合并（2026-12-24T16:31:18Z，60 → 180 秒描述）；上游条目已更新 |
| dshmarket 目录 | dsh-plugin-catalog | 平台重建 | ⏳ 目录包最新 `2026.1225.40680` 构建于 2026-12-25T07:22:22Z，早于本次 09:04:14Z 发布；平台下一次重建前仍为旧版本/旧描述，等重建后复查 0.9.9 |
| dshmarket 截图 | 仓库 README（raw HEAD） | git push 即生效 | ✅ 6 张 3200×1800（0.9.7 时期面板状态示意；模拟数据） |
| GitHub Release | Releases 页 | 网页/API | ✅ v0.9.9 已发布（2026-12-25T09:07:42Z）；v0.9.4–v0.9.8 已公开 |

**约定：**

1. 代码、README、市场条目、截图在同一次发布窗口内提交，避免"代码已发、介绍还是旧的"；
2. npm 页面无法回改已发布版本；README / 截图改动必须随下一次版本发布，不再单独发 docs-only 补丁；
3. 下游目录/镜像的刷新滞后单独记录，不把它当作发布未完成，但必须在发布说明里注明；
4. 仓库 About、CodeArts 项目描述这类网页字段，发布清单里必须有人名列一条，不能默认"有人会改"。

## 当前待办

| 项 | 现状 | 需要 |
|---|---|---|
| 干净 profile 的 UI 冒烟 | 0.9.9 未单独复跑隔离 profile；发布时运行中的 0.9.9 已加载，`npm run ci` 与 GitHub Actions 四 job 通过 | 无（发布后按需真机 UI 走查或补隔离 profile 冒烟） |
| CI | `.github/workflows/ci.yml` 已存在；0.9.9 `main` 的 `npm run ci` 已通过（2026-12-25，414 项测试、EOL 与产物一致）；Actions run `51760147759`（main）与 `51760147544`（0.9.9）四 job 全 success | 无；回填提交触发的新 run 可按需复查 |
| 外部 GitHub Release 正文 | v0.9.9 已发布；v0.9.6 / v0.9.5 / v0.9.4 仍含过时的“待创建”行 | v0.9.9 无待办；历史三版可选替换为 `docs/release-notes/github/` 的新正文 |
| awesome-dsh-plugin 描述 | PR #26006 已合并（2026-12-24T16:31:18Z）；上游条目已是 180 秒描述，平台页面缓存待重建 | 等平台重建后复查页面文案 |
| dshmarket 目录 | 目录包最新 `2026.1225.40680` 构建于 2026-12-25T07:22:22Z，早于 0.9.9 发布；平台目录仍为旧版本/旧描述 | 等平台每日从 npm 重建后复查 0.9.9 与新描述 |
| 后续维护项 | 0.9.7 未纳入的安全/架构 P2；0.9.9 的 console-hm 监听生命周期问题在 console-hm 侧 | 另开后续版本或安全批次评估；跟踪 console-hm 修复 |

## 代码改动发布门禁

任何功能代码改动，发布前按顺序执行：

1. **专家验收**：先让对应专家审查实现、边界和测试，不以“本机测试过了”替代；
2. **Windows 本机验证**：跑 `npm test`（当前 414 项 = 宿主 290（288 通过 + 2 项 Windows 跳过）+ 客户端 58 + 生命周期 53 + 生命周期客户端 2 + 提问桥 11；带子进程权限的全量 `npm run ci` 已通过；Node 20.5 五个测试文件通过）；
3. **Mac 验证按用户确认记录**：不默认 Mac 浏览器已覆盖，也不额外索要逐项验证材料；用户确认后即写入本文件；
4. Mac 验证结果记录到本文件；未确认前不发布正式版本。

0.8.7 只有文档、截图和版本号变更，不触发此门禁；0.9.0 功能改动必须执行。

## 发布前检查清单

### 包与元数据

- [x] `package.json` 去掉 `"private": true`
- [x] `version` 与 `client.js` 的 `CLIENT_VERSION` 一致（0.9.0）
- [x] 加 `license`、`repository`（含 `directory: "dsh-planbox-dyb"`）、`author`
- [x] 加 `keywords`：`dsh`, `dsh-plugin`, `deepseek-harness`, `plan`, `resume`
- [x] 加 `engines`（Node ≥ 20）
- [x] `files` 包含 `LICENSE` / `README.md`，不包含测试、临时文件
- [x] `npm pack --dry-run` 检查 tarball 内容（0.9.0：38 个文件 / 1,760,769 B packed / 2,164,299 B unpacked；0.8.7：313.2 kB）

### 安装与运行

- [x] npm publish `0.8.3`（已发布，2026-11-24）
- [x] npm publish `0.8.4`（latest，2026-11-24；macOS 验证后发布）
- [x] npm publish `0.8.5`（2026-11-25；Windows/macOS 验证后发布）
- [x] npm publish `0.8.6`（latest，2026-12-01；市场分发准备）
- [x] npm publish `0.8.7`（latest，2026-12-04；截图/界面示意与平台文案）
- [x] 在**空 profile** 里安装 tarball（从内置 Web 模板新建空 profile，`dsh plugin add <tgz>`）
- [x] `dsh --profile <name> --dump-config` 能看到 `planbox-dyb`
- [x] 重启 DSH 后侧栏入口、工具、系统提示都在（0.9.0 Windows，2026-12-04）
- [x] 登记 / 异常中断 / 扫描 / 建议 / 中断恢复 / 全部忽略各走一次；设置保存、单条/全部忽略撤回、缺失徽标均已走查
- [x] 0.9.0-mac.1 macOS：**已验证**（工具门禁、权限 0700/0600、面板/详情/回合定位/忽略）
- [x] Mac 网页端：用户确认 UI/功能验证通过（2026-12-06；不要求 macOS 宿主测试）
- [x] 卸载后配置树里的工具、入口、系统提示条目消失（`dsh plugin remove` 后 dump 为 0）
- [x] 数据目录与卸载清理写入文档

### 质量

- [x] 测试通过（0.9.9 `main`：414 项 = 宿主 290（288 通过 + 2 项 Windows 跳过）+ 客户端 58 + 生命周期 53 + 生命周期客户端 2 + 提问桥 11；Node 20.5 与 Node 24.21 均全通过；历史数量见下方 CHANGELOG/版本小节）
- [x] macOS 上 0.7.0 同样 41 + 11 全过（DSH 0.2.2-rc.5 / Node 24.19.0，`node --check` 通过）
- [x] CI 工作流已配置（`.github/workflows/ci.yml`）；本地 `npm run ci` 以发布门禁结果为准，远端 Actions 运行结果发布前另核
- [x] 至少一张面板截图或 GIF（用于 README 和社区目录验证；当前中文 3 张 + 英文 3 张，含设置齿轮与撤回忽略）
- [x] 兼容性写清：DSH 版本、Node、仅 Web、iOS 客户端
- [x] 已知限制、与自动续跑插件的兼容性说明写入文档

### 合规与安全

- [x] LICENSE 与第三方许可核对（MIT；仓库只含自有代码，React 等运行时由 DSH 提供，不随包分发）
- [x] 不读取凭据、无外部网络请求；不执行外部 shell 命令；自动继续的重启器只以 Node 拉起本插件自带脚本（`scripts/` 随包分发）
- [x] 0.9.0 自动继续：Windows 桌面端启动续跑已实测（证据见 `docs/evidence/2026-12-05-auto-resume/`）；关闭开关 UI 已在 Desktop 走查；空 profile 安装已在隔离 `DSH_HOME` 复验（`--dump-config` 含 `planbox-dyb`）
- [ ] 系统提示注入可通过配置关闭（`injectPolicy` 已实现，暂无 UI 开关）
- [x] 数据文件权限与隐私说明（OPERATIONS「安全与隐私」+「数据」；POSIX 目录 0700/文件 0600，Windows 依赖用户目录继承 ACL）
- [x] 模型工具不暴露恢复入口：只注册只读的 `planbox_list`；`resume` / `defer` 仅由浏览器侧栏调用

## 0.8.3 Windows 验证记录（已发布）

- `node --check index.js/client.js` 通过；
- 宿主 47 项、客户端 13 项全过；
- tarball：6 个文件、30.0 kB，含 `index.js` / `client.js` / `cordis.patch.yml` / `README.md` / `LICENSE` / `package.json`；
- 隔离 `DSH_HOME` 的 verify profile 从 tarball 安装成功，`--dump-config` 显示 `planbox-dyb`，宿主模块 import 正常；
- 隔离 DSH 实例（127.0.0.1:3097）API 冒烟：无 token 返回 401；带 token 后 `defer → pending → 同会话更新 → dismiss → 空列表` 全部符合预期；
- 包内 README 只保留用户操作说明，无 API/工具/测试/版本号等内部信息。

## 0.8.4 验证记录（已发布）

- `node --check index.js/client.js` 通过；
- 宿主 52 项、客户端 18 项全过；
- tarball：6 个文件、34.3 kB，内容仍只含 `index.js` / `client.js` / `cordis.patch.yml` / `README.md` / `LICENSE` / `package.json`；
- 隔离 `DSH_HOME` 的 verify profile 从 tarball 安装成功，`--dump-config` 显示 `planbox-dyb`，宿主模块 import 正常；
- 包内 README 只保留用户操作说明；
- 新增 `revealTurn` 单元断言：能按 `第 N 轮` / `Turn N` 定位并点击 DSH 回合导航按钮；
- macOS 实机已验证面板分组、详情展开、点击整行跳转与详情按钮交互。

> macOS 实机验证已完成，0.8.4 已发布 npm latest。

## 0.8.5 验证记录（已发布）

- 宿主 55 项、客户端 18 项全过；
- tarball：6 个文件、35.0 kB；
- 新增断言：重启结论间隔 10 字符与反向说法、未收尾回合、损坏数据备份、批量恢复必须显式 `all: true`；
- 0.8.5 tarball 安装、宿主导入与 npm 安装均已验证；macOS 实机面板验证完成。

## 0.8.6 验证记录（已发布）

- 宿主 55 项、客户端 18 项全过；
- tarball：7 个文件、35.0 kB，新增 `market/index.json`；
- `engines.dsh` 为 `>=0.2.2-rc.1 <0.3.0`；Desktop 自动重启需 DSH Desktop ≥ `0.2.3-alpha.3`（preload `restartHarness`），`0.2.2-rc.x` 只支持手动重启 + 自动续跑；
- jsDelivr 索引 `https://cdn.jsdelivr.net/npm/dsh-planbox-dyb@0.8.6/market/index.json` 返回 200，format-1 校验通过；
- 空 profile 从 npm 安装 `0.8.6`、`--dump-config` 显示 `planbox-dyb`；
- 0.8.6 无功能代码变化；macOS 实机验证沿用 0.8.5。

## 0.8.7 发布验证记录

- 宿主 55 项、客户端 18 项全过；
- 仅改文档、平台承诺、版本号；无功能代码变化；
- 平台承诺收敛为 Windows / macOS 宿主 + DSH Web 客户端；Linux / iOS 未验证，不再宣称；
- 三张界面示意已加入 `assets/screenshots/` 与 `screenshots.json`；
- tarball：11 个文件、313.2 kB；
- npm `0.8.7` 已发布为 `latest`（2026-12-04）；dist-tag 已确认；
- 干净安装 `dsh-planbox-dyb@0.8.7` 成功，`screenshots.json` 与详情截图随包安装。

## 0.9.0 发布候选验证记录（未发布）
### 0.9.0 已知问题（发布前记录）

- 倒计时操作只在顶部 overlay；面板内仅显示剩余时间，避免重复按钮；
- 浅色主题未实机验证（DSH 当前显式深色）；
- macOS 宿主已在当前代码 `36b155e` 加载并完成重启/续跑（2026-12-10）；Linux / iOS 不作承诺；
- 旧标签页关闭受浏览器 `window.close()` 限制，关不掉时显示「此标签页已失效」遮罩；
- `relaunch.tail.log` 证据文件缺失（无法恢复）；
- `package.json` 已有 `prepack`（`node scripts/build-client.mjs`），发布前仍建议跑一次 `npm test` 确认。


- 功能：关键词模糊匹配与配置迁移、100 步持久化撤回栈、按会话持久化扫描缓存、`/locate` 跳转预检、缺失徽标、行内与详情元信息去重、重启后续识别；
- 整合历史：0.9.0 曾由 `release/0.9.0` 合并 Windows 线与 `0.9.0-mac.1`–`.7`，现在统一收敛到 `main`；
- Windows：宿主 185 通过 + 2 项 POSIX 测试跳过（共 187）、客户端 43 通过、生命周期 37 + 2 通过；`node --check` 通过；
- Mac 网页端：用户确认 UI/功能通过；macOS 宿主已在当前代码 `36b155e` 加载并完成重启/续跑；
- 专家评审：首轮 5 位专家 NO-GO；已修复 `/locate` 未知状态、撤回空步、恢复 missing id、缓存刷新、权限与截图缺口；最终候选仍待 Mac UI 和发布前 delta 复核；
- Windows UI 走查通过（2026-12-04）：设置保存、单条/全部忽略撤回、撤回中提示、缺失徽标、无成功提示；
- 安全收口：模型不暴露 `planbox_resume`；启动/迁移时 best-effort 收紧目录与文件权限；旧配置迁移到 `version: 5`（按默认值集合识别，不需要升版号）；
- tarball 0.9.0：38 个文件 / 1,760,769 B packed / 2,164,299 B unpacked；工作区临时目录干净 `npm install` 成功，版本 0.9.0 且 9 张截图资源存在；空 profile 安装已在隔离 `DSH_HOME` 复验（`--dump-config` 含 `planbox-dyb`）；
- 当前截图为 0.9.0 中文 6 张 + 英文 3 张示意图，仍不是真实 UI；市场发布时保留“示意图”标注。

### 2026-12-06 Windows Desktop 复验（受控重启）

- 设备：Windows 10 22H2（10.0.19045），DSH Desktop，harness 0.2.3-alpha.3，profile `desktop`；
- 宿主识别：`[planbox-dyb] host=desktop`（16:27:35）。此前误判为 CLI，因为本机 `DSH_DESKTOP_PROFILE` 未设置且 `process.connected` 为假；现改用 `DSH_INSTALL_DIR` 含 `app.asar` 与 `DSH_NODE_EXECUTABLE=DSH Desktop.exe` 判断，且**不能用 `process.execPath`**（DSH 子进程的 execPath 同样是 Desktop 可执行文件，会把测试进程一起误判）；
- 受控重启链路：倒计时到点后宿主只写 `desktopBridge` 标记、不 spawn 不 exit；页面调用 `window.dshDesktop.restartHarness()`（preload 暴露，主进程 `restartDesktop` 带 URL 重起）。实测 `desktopBridge=1796488049586`（16:27:29.586Z）→ 16:27:30 新宿主启动 → 16:27:37 `Harness is ready`；
- 反证：`relaunch.log` 全程无新增「已拉起」行（最后一次是 16:01:57 旧代码的裸 spawn）；重启后 boot 自动续跑 `status=done, resumed=1`；
- 测试：189 项全绿（宿主 131 / 客户端 35 / 生命周期 19 + 4，Windows 下 2 项 POSIX 跳过）；
- 已修并随本机验证：读不到会话时不再把队列当「已推进」消费；`renameSync` 对 EPERM/EBUSY 重试；重启器改为等 `spawn` 事件再记「已拉起」；终止分支清理倒计时；
- 打包与日志：`*.sh` 已随 `.gitattributes`（`*.sh text eol=lf`）修复，重新打出的 0.9.0 tarball 共 38 个文件、`planbox-supervise.sh` 的 CR 计数为 0；`relaunch.log` 改为写前先建数据目录（实测空 HOME 下仍能落盘 4 行、退出码 4）；Desktop 外的 CLI 路径未在本轮复验。

### 2026-12-06 macOS 旧标签页关闭实测（用户确认）

- 触发：内置重启器手动重启（`等待旧进程 99573 退出` → `已拉起 pid=99799`）；
- 结果：重启后旧标签页**自动关闭**，新进程 bootId 正常、启动续跑 `resumed=1`；
- 说明：`window.close()` 对脚本打开的标签页有效；若浏览器拒绝关闭，仍保留「DSH 已重启，此标签页已失效」遮罩兜底。

### 2026-12-07 最新 main 自动续跑复核

- 最新 `main`（`1942568`）空闲自动重启后成功续跑 1 条任务：`status=done`、`resumed=1`、`failed=0`、`pending` 空；
- 证据见 `docs/evidence/2026-12-07-auto-resume/`；
- 本次日志显示新进程 `host=cli`，走的是内置重启器，不是 Desktop 重启桥；Desktop 桥的 2026-12-06 证据仍有效，但最新提交尚未重新覆盖该路径；
- 当前全套测试：宿主 176（174 通过 + 2 跳过）/ 客户端 43 / 生命周期 36 + 2，共 257，0 失败。

### 2026-12-06 自动重启全链路实测（Windows Desktop）

同一台机器，tick 日志（`harness.log`）记录到的完整序列：

```
16:52:25 tick {"action":"silence"}          ← 续跑后冷却期
16:53:05 tick {"action":"silence"}
16:53:25 tick {"action":"countdown","seconds":30}
16:53:45 tick {"action":"countdown","seconds":10}
16:53:55 tick {"action":"desktop-bridge","fingerprint":"1-uv09ks"}
16:54:02 [planbox-dyb] host=desktop          ← 新宿主，窗口重连
```

- `relaunch.log` 全程无新增「已拉起」；重启后 boot 自动续跑 `status=done, resumed=1`；
- 本轮修掉两个导致「登记了任务但没有重启」的缺陷：
  1. **读失败被当成没有可续跑项**：`classifyAnchors` 把读不到的会话归入 `unreadable`，而 tick 只要 `safe=0` 就清倒计时。现在 `unreadable>0` 时返回 `action:'unreadable'` 并保留倒计时；
  2. **续跑后 5 分钟全局静默期**：开机自动续跑会刷新 `lastResumedAt`，等于每次重启后 5 分钟内不可能再自动重启。现缩短为 60 秒冷却（同一批仍由 fingerprint 拦截）；
- 新增 `[planbox-dyb] tick {...}` 诊断日志，每次巡检的判定都会落到宿主日志，便于定位；
- 顶部横幅：`shell.overlay` 注册的红色倒计时横幅（含「立即重启 / 取消」），并在读到 `bridgeReady` 时由页面自动调桥；后台窗口受 Chromium 定时器节流影响，横幅发现可能晚几秒，倒计时本身以绝对时间为准；
- 任务栏闪烁：Electron 需主进程 `win.flashFrame(true)`，当前 `dshDesktop` 桥未暴露任何 attention/flash 方法，插件侧无法实现，已留 `requestDesktopAttention()` 调用点备用。

复跑一次（17:00，冷却期已过，用于确认冷却不再挡路）：tick 日志为 `countdown(30) → countdown(10)`，客户端在 deadline 直接调桥，17:00:33 新宿主启动（`launch requested` 仅一条），`relaunch.log` 仍无新增，boot 续跑 `resumed=1`。说明两条触发路径（宿主 tick 写 `desktopBridge` / 页面按 `restartAt` 调桥）可以并存，Desktop 侧的重启锁保证只会重启一次。60 秒冷却的边界值仍只有单测覆盖。

### 2026-12-06 最终 Windows 验证（历史记录，非当前 HEAD 证据）

- 构建：generation `b1b810df75cd`（= HEAD `2830a1a` + 本轮竞态用例），profile = desktop；
- 测试：`npm test` **230 项**（宿主 151 通过 + 2 项 POSIX 跳过 / 客户端 42 / 生命周期 33 + 4），0 失败；`node --check` 通过；
- 装机一致性：generation 的 index.js / client.js / scripts 与 HEAD 逐文件 sha256 相同；
- 实机走查：1 分钟倒计时 → 取消压住该批（开关保持开）→ 立即重启生效；boot 续跑 `resumed=1`；
- 模型登记任务已改为始终参与自动链路（旧开关 `autoRestartModelTasks` 已移除）；
- 新增竞态用例：在飞 tick 被 boot 续跑抢先时返回 `already-handled`；批次已处理后点确认卡不再重启。

### 2026-12-06 自动重启交互收口

- 倒计时由 3 分钟改为 **1 分钟**，顶部横幅按 `m:ss` 显示（`1:00` → `0:00`）；
- 倒计时开始的同时挂一张 DSH 提问卡（`ctx.userQuestions.ask`，通知/手机端可代答），三态：

| 选择 | 行为 |
|---|---|
| 确认 | 立刻重启（不等倒计时） |
| 取消 | 清倒计时并把该批指纹写 `ackFingerprint`，**总开关保持开启**，该批不再自动重启 |
| 不选 | 倒计时走满后照常自动重启，卡片随重启消失 |

- 新轮次开始（订阅 `api-session/status` 的 `running`）**立即**撤掉倒计时并 abort 卡片；巡检的 `busy` 分支保留兜底；
- 顶部横幅只保留文字与「立即重启 / 取消」，去掉图标、提示音、系统通知、标题闪烁；按钮补 `-webkit-app-region: no-drag` 修复顶部拖拽区吞点击；
- 任务不再因为「用户后来又发消息」被判成已推进（自动链路传 `ignoreAdvance`），只有显式忽略/续跑成功才出队；
- 实测（17:34）：`tick countdown seconds:60` → 用户点「确认」→ 17:35:26 单次重启 → boot 续跑 `resumed=1`，`relaunch.log` 无新增。
- 实测（17:38）：横幅与卡片的取消动作都已点击验证（当时文案为「取消」，后曾改「暂缓」，现又改回「取消」）——倒计时消失、该批任务保留且被压住、自动继续开关保持开启；「不选」路径同轮验证（到点自动重启）。

## 建议的 npm 元数据模板

```json
{
  "name": "dsh-planbox-dyb",
  "version": "0.9.0",
  "description": "DSH 计划任务收件箱：重启前登记、重启后审核并恢复中断任务",
  "license": "MIT",
  "author": "yuzhibindyb",
  "repository": {
    "type": "git",
    "url": "git+https://github.com/LukeYzb/dsh-planbox-dyb.git",
    "directory": "dsh-planbox-dyb"
  },
  "keywords": ["dsh", "dsh-plugin", "deepseek-harness", "plan", "resume", "task-inbox", "cross-platform"],
  "engines": { "node": ">=20" }
}
```

发布前请按实际仓库地址与许可调整。

## 打包与发布流程

```powershell
cd <repo>\dsh-planbox-dyb
git switch main
npm test
npm pack --dry-run
npm test
npm publish --access public
```

发布后：

1. 打 git tag（如 `v0.9.0`）并推送；
2. 更新 CHANGELOG 的发布日期；
3. 在 README/INSTALL 加 npm 安装方式；
4. 提交社区目录（如 dshbase）并附运行截图/日志；
5. 观察首批安装的兼容性反馈。

## 版本策略

- 语义化版本；破坏性行为变更升 minor（0.x）或 major（1.x）；
- 每次发布更新 `CHANGELOG.md`；
- 不把未验证的 DSH 版本写进 `engines` 的宽范围；
- 发布前在 `main` 上复跑全部测试并确认工作区干净。

## 分支与发布

- `main`：唯一长期分支，开发、Windows 桌面端 + Mac 网页端验证、打包发布都在这里；
- `0.9.6`：当前版本分支（从 `main` 的 `ca4980c` 分出），已合并回 `main` 并发布 `v0.9.6`；`0.9.5`、`0.9.4`、`0.9.3` 保留为已发布版本分支；`0.9.0`–`0.9.2` 分支已从本地与两个远端删除（历史在 `v0.9.x` / `archive/*` 标签）；`win-legacy` 为最初原型分支（保留）；
- 功能改动走短命 `feat/*` 分支，测试通过后合回 `main`；
- 历史分支已合并并删除，不再保留 `0.9.0`–`0.9.2` 的远端引用；
- 已删除的 `snbc_win`、`mac`、`release/0.9.0`、`publish` 保留在 `archive/*` 标签；
- 发布产物从验收后的 `main` 生成，发布前打 `vX.Y.Z` tag。

## 明确不做

- 不在发布前移除 `private` 后直接推 npm 而不做空 profile 验证；
- 不把 profile、会话、队列数据打进包；
- 不在发布说明中把自动继续写成“完全无需审核”；默认关闭，开启后仍需用户承担模型调用与重启影响。
