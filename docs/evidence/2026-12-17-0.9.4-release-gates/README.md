# 0.9.4 发布门禁（2026-12-17）

分支：`0.9.4`（从 `main` 的 `9ef1bb3` 分出）；本文件记录 0.9.4 发布前的自动化门禁。
证据运行时工作区在 `0.9.4` 分支上、`main` 待合并（发布后 fast-forward 合并 `main`）。

## 1. 代码与测试

- `node scripts/build-client.mjs` → `client.js` 与 4 个片段一致（012·…；`CLIENT_VERSION = 0.9.4`，`package.json` = 0.9.4）；
- `DSH_PLANBOX_DISABLE_RELAUNCH=1 npm test`：**361** 项全过
  - 宿主 268 = 266 通过 + 2 项 Windows POSIX 权限用例跳过
  - 客户端 52
  - 生命周期 39
  - 生命周期客户端 2
- `npm run ci`：提交后复跑通过（`[ci] OK：测试通过，client.js 与片段一致。`）。

## 2. 打包

`npm pack`（0.9.4）：35 文件 / **1,080,378 B packed** / 1,588,795 B unpacked /
shasum `65b48e9ef5d3403da02155d5c5dc1594c0fb14c4`。

## 3. 本轮未覆盖 / 待用户验证

- 干净 profile（独立 `DSH_HOME`）tarball 安装 + `dsh web --port 0 --no-open` 启动冒烟：**未跑**；
- Windows 实机 UI 走查（面板、开关、忽略/撤回、倒计时通知）：**未跑**（本次改动含客户端刷新/看门狗/退避，需实机验证）；
- Mac 网页端复核：**未跑**；
- 自动重启 E2E 复验：0.9.3 已通过；0.9.4 只做了单测（流/扫描/安全）与打包，未重跑实机 E2E；
- 发布动作：`npm publish`、`v0.9.4` tag、`market/index.json` 回填与 GitHub Release 见发布提交；GitHub Release 需用户在网页创建。

## 4. 对应结论

- 自动化门禁（测试 + pack）：通过；实机/跨平台验证：待用户确认。
- 回滚：`0.9.3`（`v0.9.3` tag）不受影响；0.9.4 仅新增向后兼容的数据字段（`scan-cache` 的 `running`）与更严格的本机校验。
