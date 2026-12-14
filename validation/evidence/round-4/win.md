# Windows 复验与 B2 实机证据（round 4 草稿）

> 环境：Windows 10 + DSH Desktop 0.15.0；profile `desktop`；Node v24.15.0（E:\Program Files\nodejs）。
> 仓库 commit：main `369017f`（台账提交后）；测试时工作树干净。
> 记录时间：2026-12-13。

## 一、npm test（自动部分，通过）

| 目标 | 数量 | 结果 |
| --- | --- | --- |
| main（369017f 后树，功能未并入） | 宿主 214（212 通过 + 2 跳过 Windows）、客户端 43、生命周期 37 + 2 = **296** | 全绿，exit 0 |
| 0.9.2 功能分支（8fb4f72） | 218 + 44 + 37 + 2 = **301** | 全绿，exit 0 |

- `node --check index.js client.js` 通过（随 npm test 前置检查执行）。
- pretest 重建 client.js 与 src/client/* 一致，diff 仅版本行。

### install-target.ps1 隔离安装（2026-12-13，通过，并修复一个脚本 bug）

- 在临时 profile（%TEMP%\pbwin-profile，DSH_HOME 隔离）执行 `install-target.ps1 -ProfileName test -ProfileDir <temp>`：
  - 首跑失败：`apply-profile.mjs:105` `ReferenceError: linkSpec is not defined` —— `linkSpec` 声明在 try 块内（const 块级作用域）却在块外引用；安装实际已写入（link+manifest），脚本却在收尾日志处崩溃并误报失败。
  - 修复：`apply-profile.mjs` 把 `linkSpec` 提为外层 `let` 声明、块内赋值。重跑 exit 0。
- 校验：junction 建链成功；安装目录 index.js/client.js 与 HEAD **sha256 完全一致**（index.js 513CF129…、client.js BA2D5EF5…）；profile manifest 依赖写入 `link:E:/AI/插件开发-判断继续/dsh-planbox-dyb` 且 bundles 加入 planbox。
- icacls 未单独记录（junction 目标即工作树，权限由源目录决定）。

## 二、B2 热重载隔离 · 实机一轮（2026-12-13）

操作序列（plugin_manager）：

1. `remove_bundle dsh-planbox-dyb` → 管理器 staging：`generation-remove: staged dsh-planbox-dyb for removal on restart`（application: applied）。
2. 14:41:59Z 宿主 harness 子进程 `exited (code 0)` → Desktop shell 自动 relaunch（06:42:03Z）：`projected generations: 8 linked, 1 unlinked`，`swept 1 unreferenced plugin generation(s)`（planbox 代际被清）。
3. 14:44:17Z harness 再次 `exited (code 0)` → 再 relaunch（06:44:21Z）：`8 linked, 0 unlinked`；profile package.json 依赖已无 planbox（移除全量完成）。
4. `install_bundle "dsh-planbox-dyb@0.9.0"`（registry spec）→ pnpm 2s → **热启用**：06:46:29Z `ready (apply generation 1)`，全程无重启。

证据判读：

- **install 是热的、remove 是 restart-scoped（设计行为）**。用户视角的"两次应用自动重启"来自 remove 的两阶段落盘（清扫代际 → 更新 profile 清单），不是崩溃。
- **无残留监听**：第二次 boot 中 planbox 已不在投影内（0 unlinked），期间 harness.log 无任何 planbox 输出；重装后 plugin.log 仅新增一条 `ready`、单实例租约（bootId `26012:1797144261394`、pid 26012 与宿主一致）、probe/bridge-ping 单流。旧 instance.json 被新 apply 原子接管。
- **历史 exit(0) 模式与 planbox 无关**：13 次 `Harness process exited (code 0)` 均为此"shell 自动重启通道"；本次第 13 次发生在 planbox 未加载期间，直接排除 planbox 代码触发。

宿主 bug 记录（DSH 侧，非本插件）：

- URL 安装路径：`install_bundle <github url>` → `Error: settled.error?.incompatible?.find is not a function`（兼容性检查返回非数组）。
- registry spec 安装正常。

## 三、待执行（需人工/择时）

- [x] install-target.ps1 安装核对（sha256 / link）——2026-12-13 隔离执行通过（修复 linkSpec 作用域 bug 后）。
- [ ] UI 冒烟（面板/开关/设置正则/取消倒计时/旧标签提示）——需 GUI 人工。
- [ ] 自动链路真实触发（本机 autoResume 未开启，tick 恒为 `{"action":"disabled"}`）——需开启开关走真实扫描→空闲→倒计时→自动重启。
- [ ] B2 第二轮 remove+install（会再次引发两次 shell 自动重启，建议用户择时或由隔离 web 宿主补）。

## 四、结论

B2 代码层（复评）＋ Windows 实机一轮：remove/install 全链路无残留监听、无重复 apply、租约唯一；install 热装不重启、remove 走宿主 restart-scoped 通道。可关闭 B2 的"Windows 实机证据"子项，完整两轮留用户择时执行。
