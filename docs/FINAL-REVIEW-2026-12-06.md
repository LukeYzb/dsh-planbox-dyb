# 0.9.0 终审复核结论（2026-12-06，七人专家团）

> 基线：`main @ 01c0e4c`；`npm test` 229 项（151 = 149 + 2 skip / 41 / 33 + 4）全绿；`npm pack` 23 文件 / 1,414,379 B。
> 目的：判定 `REMAINING.md` 里 B1–B5、P1 是否真是发布阻断，并记录清单外的新阻断。
> 只判定、未改代码；修复动作在后续提交中完成。

## 一、B1–B5 逐条判定

| 项 | 判定 | 依据 | 处理 |
|---|---|---|---|
| B1 `engines.dsh` 不含 `0.2.3-alpha.3` | **误报** | DSH 用 `semver.satisfies(runtime, range, { includePrerelease: true })`（`dsh-app-boot/lib/index.js`）；本机 Desktop 0.2.3-alpha.3 已加载 0.9.0 | **不改** `engines`；删除该项 |
| B2 安装/升级证据缺失 | **误报（证据已足）** | 隔离 profile 实测 0.8.7→0.9.0（pending 保留）；`install-target.ps1` 在隔离 `DSH_HOME` 实测通过；Desktop 侧 12-05 日志有 remove 0.8.7 → install 0.9.0 → `swept 1` | 把时间线写入发布记录即可 |
| B2 `apply-profile.mjs` 非原子 | **真缺陷，但不阻断**（不在 npm 包内） | `apply-profile.mjs:62` 先写 manifest，`:84` 才建 junction；链接冲突时 exit 2 但 manifest 已改 | 建议修：先建链后写 manifest，失败回滚 |
| B3 发布记录失实 | **真阻断（文档）** | `RELEASE.md:32/48/68/140/253-259`、`HANDOFF.md:25-26/76`、`screenshots.json` 9 条 `uiCommit=3c4f0fc`、`CHANGELOG.md:57` | 统一为 229 = 151/41/33+4、23 文件/1.41 MB、仅 main |
| B4 列表 ARIA 嵌套 | **建议修，不阻断** | `client.js:964-982` 行 `role="button"` 内嵌按钮；0.8.7 已存在 | 建议：行改 group + 新增「打开会话」按钮 |
| B4「加入计划任务」无反馈 | **真阻断（回归）** | 0.8.7 有 `setState("done")`；0.9.0 `client.js:2415` 直接回 idle，`added` / `data-state="done"` 成死代码 | 恢复 done 态 + 2.5s 回落 + 测试 |
| B5-R1 `planbox_list` 跨会话 | **真阻断（低危）** | `index.js:3442-3459` 无 session 过滤，A 会话可拿到 B 的 `prompt/snippet` | 按当前 `sessionId` 过滤，非当前会话置空 |
| B5-R2 prompt/note 无上限 | **建议修**（`autoRestartModelTasks` 开启时升 P1） | `index.js:2733-2734` 无截断；1 MB 输入 → `pending.json` 约 2 MB | prompt ≤ 4000 / note ≤ 2000 / 队列 ≤ 200 + schema `maxLength` |

## 二、P1 六条

全部**可延后**。建议顺手修 `clearStaleBridge` 补清 `pendingFingerprint`（`index.js:1866-1874`，2 行）；其余补记录或补测试。

## 三、清单外的新阻断

| # | 问题 | 依据 | 最小修法 |
|---|---|---|---|
| N1 | 包内 README 承诺「模型任务不会自动重启/续跑」，与 `autoRestartModelTasks` 矛盾 | `dsh-planbox-dyb/README.md:122`（在 npm 包内）、`CHANGELOG.md:43`、工具描述 `index.js:3273-3277` | 三处加「默认…；开启后…」限定 |
| N2 | 文档仍写 `0.9.0` 是开发分支，`git clone --branch 0.9.0` 会失败 | `README.md:75-80/117`、`NEW-DEVICE.md:6/61-62/117` | 统一 main-only |
| N3 | README 只给 `--profile web`，Desktop 用户装错 profile | `README.md:15-19` | 补一行 Desktop 安装说明 |
| N4 | `readJson` 把任何读错误当空数据，随后 `store.add` 覆盖整条队列（数据丢失） | `index.js:658-664` + `:844-858`，已复现 | 只对 `ENOENT` 回退，其余重试后抛出 |
| N5 | 在飞 tick 用旧快照写盘，抹掉 `lastFailure/attempts` | `index.js:2539` 写 `{...state}`，已复现 | 改用 `{...latest}` 或检测 `ranAt` 变化 |
| N6 | 倒计时 `role="alert"` 每秒播报，读屏被打断 | `client.js:2571-2576` | 计数文本 `aria-live="off"`，另放一次性 `role=status` |
| N7 | `market/index.json` 已列 0.9.0，但 npm 未发布 | `npm view` 只有 0.8.7 | **先 npm publish，再推仓库/市场** |

## 四、修复顺序（本轮执行）

1. N4（队列读失败不覆盖）＋ N5（在飞写盘用最新状态）＋ B5-R1（跨会话过滤）
2. B4 反馈回归、N6 倒计时播报
3. 文档批：B3、N1、N2、N3、CHANGELOG:57
4. 测试补齐并重跑 229+；`npm pack` 复核
5. 之后才进入发布动作（npm publish → 回填时间戳 → 推 GitHub → 市场 PR）

## 五、未验证项

- Desktop 市场原地更新（不 remove）未实跑；`apply-profile.mjs` 半升级已复现但脚本不在发布包内。
- 真实浏览器 + 读屏（NVDA/VoiceOver）未实测；浅色主题对比度未实机。
- `raw.githubusercontent.com` 本机不可达，市场 icon/截图 200 未验证。

## 六、修复状态（本轮落地）

| 项 | 状态 | 测试 |
|---|---|---|
| N4 队列读失败不再覆盖 | 已修：`readJson` 只对 ENOENT 回退，写路径用 `readJsonForWrite` 重试后抛出 | 新增「locked queue file」用例 |
| N5 在飞写盘用最新状态 | 已修：倒计时/到点执行改用重读的 `latest` | 现有竞态用例覆盖 |
| B5-R1 跨会话 | 已修：`planbox_list` 按调用会话过滤，拿不到 sessionId 返回空 | 新增 A/B 会话用例 |
| B4 加入反馈 | 已修：成功进入 `done` 态并 2.5s 回落 | 新增源码级断言 |
| N6 倒计时播报 | 已修：去掉 `role=alert`，计数文本 `aria-hidden`，另给 `role=status` 静态说明 | 新增源码级断言 |
| B3 / N1 / N2 / N3 文档 | 已修：计数 232、tarball 23 文件/1.41 MB、main-only、Desktop 安装说明、`autoRestartModelTasks` 限定、截图 `uiCommit=7416f7e` | `npm pack` / grep 复核 |
| B1 engines | 判定误报，未改 |
| B2 apply-profile 原子性、B5-R2 上限、B4 ARIA、P1 六项 | 留 0.9.1 |
