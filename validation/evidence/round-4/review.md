# round 4 专家复评（B-REVIEW）— review-expert @ dd778e6（历史重写后等价 `2aabbf1`）

日期：2026-12-13
结论：**有条件通过**。代码本体无必须修复的 P0 安全/正确性缺陷；发布仍被代码之外的流程性阻塞项卡住。

## P0 发现

- 代码内：无。
- 非代码 P0（沿用审计，代码评审无法修复）：
  1. 公开历史 PII（4b15123 引入 / 330332c 删除，均在 main 祖先）——2026-12-13 已对 CodeArts 全量重写，GitHub 待同步；
  2. B2 热重载：代码防护完备，但「Windows 两轮 install_bundle」实机证据缺失；
  3. B-WIN：desktop-ui / web-isolated / console-hm 三项 Windows 端到端未执行。

## P1/P2 建议（代码）

- P1：`POST /api/planbox/config` 未加 loopbackGuard（index.js:2867-2938；其余 8 个写端点自 index.js:3110 起全有 guard）。实操风险低：宿主 401 鉴权 + JSON body + autoResume 需 costAck(428)。建议补齐一致。
- P2：`disposeAutoRestartState` 未清 `deferTimer`（src/restart.js:43-52 vs index.js:2606-2616）——热重载时旧代际 3s 延迟重试可能用旧 ctx 再触发桌面重启；有 restartAt+fingerprint 重读、instanceLeaseOwner、globalThis inFlight 三重兜底。
- P2：loopbackGuard 与 8 处 403 分支零单元测试覆盖。
- P2：README.md:9（zh）称 macOS 宿主已验证 c13f383 vs README.md:112（en）称 not verified；HANDOFF.md:25-26 计数 286 过期（现 296）；HANDOFF.md:32 CodeArts/GitHub URL 混写。

## 安全面已核实

- 子进程：数组 spawn 无 shell 插值；ALLOW_KILL 门控；supervise 仅按退出码 75 循环。
- 脱敏：redact.mjs 18 条规则（URL token/Bearer/JWT/github_pat/AWS/Basic/Cookie/dsh-auth-hash/中文口令），行缓冲 64KB 上限，4 个专项测试。
- 数据：目录 0700/文件 0600、原子写保留 .bak、Windows ACL 排除 Everyone/Users（host.test.mjs:683）；DSH_PLANBOX_DIR 可覆盖但文件名固定无穿越面。
- 注入面：keywords 正则宿主 isSafeRegexSource + 客户端同口径双校验；planbox_list 仅返回调用方会话（host.test.mjs:2283）；不可见标记防伪（host.test.mjs:491）。
- 状态机：autoResume 默认关闭（index.js:1976-78）；桌面走 desktop-bridge 不 exit、无桥降级手动；supervisor exit 75 / builtin exit 0；租约 newest-boot-wins、指纹去重、30 分钟预算/每用户发言一次、真人消息取消——均有专项测试。
- 生命周期：selfInstallMissing/selfReplaced + 二次 apply 单监听器 + 安装目录消失/半替换识别（测试 5060/5113/5212/5219/5228）。

## 一致性核对（全部通过）

- client.js 与 src/client/ 四片段逐字节一致（node 实测 equal=true，102737 字符）。
- package.json 0.9.0 == CLIENT_VERSION（host.test.mjs:4472）。
- market/index.json 双版本（0.8.7+0.9.0）；yml 的 icon+6 截图指向存在的 raw.githubusercontent main 文件；screenshots.json 与 assets 一致；cordis.patch.yml 正确。

## 六阻塞项逐项判断

| 阻塞项 | 判断 |
|---|---|
| B-PII 公开历史 | 不通过（需历史重写）→ CodeArts 已重写，GitHub 待同步 |
| B2 热重载 | 代码通过、证据不足——有条件通过 |
| B-WIN | 不通过（三项 E2E 未执行） |
| B-REVIEW | 有条件通过（本报告） |
| npm 发布物 | 有条件通过（代码零差异；market 索引仅 0.8.7+旧 9 图，需 docs-only 0.9.1 刷新） |
| 0.9.1 双重定义 | 不通过（033474b 功能分支未并入 main，与 RELEASE.md:33 docs-only 冲突；该分支已改版为 0.9.2） |

## 评审范围声明

- 逐行已读：index.js（4063 行）、src/ 全部 7 文件、src/client/ 4 片段、scripts/ 全部（build-client、planbox-relaunch、planbox-supervise.ps1/.sh、wake-window、redact、ci）、install-target.ps1、apply-profile.mjs、cordis.patch.yml、package.json、README.md、HANDOFF.md、market/ 3 文件、screenshots.json。
- 测试：296 项用例名全集已核对，关键用例正文抽查。
- 未读：mockup/（不进 npm 包）、assets/ 图片像素、LICENSE 全文、宿主 app.asar（超出插件范围）。
- 0.9.1 分支差异沿用此前审计结论（+114 行测试），本次以 main 为准。
