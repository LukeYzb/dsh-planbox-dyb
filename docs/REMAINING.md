# 0.9.0 剩余任务（发布前）

> 基线：`main @ 3f432af`；macOS 测试 229 全过（151 / 41 / 33 + 4）；npm latest 0.8.7。
> 2026-12-06 七人终审结论：**代码/测试 PASS，发布标准 FAIL**（不含已暂停的 GitHub/npm/市场动作）。
> 逐条判定（哪些是误报、哪些真阻断、清单外新阻断）见 [FINAL-REVIEW-2026-12-06.md](./FINAL-REVIEW-2026-12-06.md)。
> 本文件随仓库同步；Windows 拉取后按此清单继续。

## P0 发布标准阻断（终审新增）

- [ ] **B1 兼容性元数据**
  - 问题：`package.json:26` 的 `engines.dsh`（`>=0.2.2-rc.1 <0.3.0`）在严格 semver 下不含 Windows 实录宿主 `0.2.3-alpha.3`；DSH 可能拒绝安装/启动。
  - 修复：改为 `>=0.2.2-rc.1 <0.3.0 || >=0.2.3-alpha.0 <0.3.0`（已用 semver 验证覆盖 0.2.2-rc.5 / 0.2.3-alpha.3 / 0.2.3），同步 `market/index.json`、`PUBLISHING.md`、`CHANGELOG.md`、`RELEASE.md`。
  - 验收：新增 `test/engines.test.mjs`，对上述版本断言；或证伪 Windows 的 `dsh --version` 记录。

- [ ] **B2 安装 / 升级证据**
  - 问题：Windows 0.8.7 → 0.9.0 端到端升级、`install-target.ps1` 的 `DSH_HOME` 复验均无实跑记录；`apply-profile.mjs:62-84` 非原子，失败会留下「manifest 说 link、node_modules 仍是旧版」的半升级态（已复现）。
  - 修复：Windows 用本地 tarball 覆盖 0.8.7 profile，记录 `--dump-config`、`client v0.9.0`、升级前后 `pending.json` 不变；再以 `DSH_HOME` 跑一次安装脚本；`apply-profile.mjs` 改为先建链后改 manifest，或失败时回滚。
  - 验收：`RELEASE.md` 出现上述命令输出。

- [ ] **B3 发布记录失实**
  - 问题：`RELEASE.md` 仍写 212/35 项/19+4/29 文件/2.51MB/0.9.0 仍是开发分支/`injectPolicy` 不可配；`HANDOFF.md` 写 226；`REMAINING.md` 基线旧；`screenshots.json` 9 条 `uiCommit` 为 docs 提交 `3c4f0fc`；`dshmarket-entry.yml` 有过期注释。
  - 修复：统一为 **229 = 151 + 41 + 33 + 4**、Windows **227 通过 + 2 skip**、**23 文件 / 1.41 MB**、**仅 main**、`injectPolicy` 可配置关闭（无 UI 开关）；`screenshots.json` 逐条 `uiCommit` 改为 `7416f7e`。
  - 验收：`grep -n "212\|29 个文件\|2.51" RELEASE.md` 为空；`screenshots.json` 顶层与 9 条一致。

- [ ] **B4 前端无障碍与反馈**
  - 问题：列表行 `role="button"`（`client.js:955-970`）内嵌 3 个可聚焦按钮，ARIA 嵌套交互违规（WCAG 4.1.2）；「加入计划任务」成功后无可见反馈，`added` 与 `[data-state="done"]` 是死代码（`client.js:2400-2422`）。
  - 修复：行容器改 `role="group"`（或去掉 role/tabIndex），可访问名移到内部按钮；成功态 `setState("done")` + `t("added")` 2.5s 回落，或删除死代码并书面接受。
  - 验收：改后 `client.test.mjs` 全绿，补对应断言。

- [ ] **B5 安全项**
  - R1：`planbox_list`（`index.js:3442-3458`）返回**其他会话**的 `prompt/snippet`（已复现）；修复：按当前 `sessionId` 过滤，或在 README/市场条目明确披露。
  - R2：`prompt/note` 无长度上限（1MB 输入 → `pending.json` 2MB）；修复：prompt ≤ 4000、note ≤ 2000、队列上限 200，schema 加 maxLength。
  - 验收：A 会话看不到 B 的任务；1MB 输入落盘 < 64KB。

## P0 发布动作（已暂停，解禁后再做）

- [ ] 推送公开 GitHub（落后；raw 截图 404）
- [ ] `npm publish` 0.9.0
- [ ] 校正 `market/index.json` `publishTimestamp`、打 `v0.9.0` tag
- [ ] 市场条目 PR

## P1 收尾

- [ ] `clearStaleBridge` 清 `pendingFingerprint`（Architect 复现的低概率卡死；`index.js:1866-1874`）
- [ ] 实机走查 12-06 新增的键盘冒泡 / Esc 清 `pendingFill` / 浅色主题（当前仅单测）
- [ ] `autoRestartModelTasks` 的 boot 续跑 + config 路由白名单补测试（TAE：mutation 存活）
- [ ] 徽标 `aria-label` 带数量；overlay 轮询在自动继续关闭时降频
- [ ] Windows `icacls` 记录数据目录权限
- [ ] `anchor-unverified` 分支预算保留测试（可选）

## 已接受、不再阻断

- `NOTICE` 未进发布包
- 费用确认 / 追加确认客户端测试缺口
- CI（GitHub Actions）暂不接入
- `injectPolicy` 无 UI 开关（config.json 可关，需重启）

## 同步说明

- 代码/文档：CodeArts `origin/main`，HEAD `3f432af`
- 公开 GitHub：**落后**，尚未推送
- `~/.dsh/planbox` 计划任务队列是本地状态，不随仓库同步
