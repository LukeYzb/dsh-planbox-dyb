# 0.9.0 计划：计划箱、自动继续开关与自动运行

> 状态：计划已同步，代码尚未开始修改。
> 整合分支：`release/0.9.0`（当前 `261bc0c`）。
> 发布门禁：Windows + macOS 测试、Mac UI、专家复核；当前 npm latest 仍是 0.8.7。

## 分支现状

- `snbc_win` `933d219` 与 `mac` `7476213` 都已是 `release/0.9.0` 的祖先，已通过 `8d8bf8c` 合并进 0.9.0 整合线。
- `main` `d3d21b4` 已包含 0.9.0 发布候选树；发布仍从 `main` 打包。
- `snbc_win`、`mac` 分支保留，不删除。
- 0.9.0 候选当前验证：Windows 宿主 91 通过 + 2 项 POSIX 跳过（共 93）、客户端 26 通过；macOS 待复跑 93/26 与 UI 确认。

## 目标

### 1. 改名：计划任务 → 计划箱

只改用户可见文案：

- 侧栏入口、面板标题、空状态、数量、错误提示、系统提示、工具描述；
- “加入计划任务” → “加入计划箱”；
- README、INSTALL、USAGE、OPERATIONS、DESIGN、RELEASE、HANDOFF、市场索引；
- 6 张中英截图与 mock 源；
- 测试中的界面文案断言。

保留内部标识不变：

```text
dsh-planbox-dyb
~/.dsh/planbox
/api/planbox/*
planbox_defer
planbox_list
```

历史 CHANGELOG 不改写，只在新版本说明“计划箱（原计划任务）”。

### 2. 面板标题右侧「自动继续」开关

- 位置：面板标题「计划箱」右侧，数量/齿轮之前；
- 控件：`role="switch"`、`aria-checked`，使用 DSH 主题变量；
- 默认关闭，配置持久化；
- 开启只作用于**下一次 DSH 重启**，不立即发送；
- 首次开启提示会唤醒会话、可能产生模型调用和费用；
- 开关失败回滚 UI，不留下假开启状态。

配置模型：

```json
{
  "version": 5,
  "autoResume": false,
  "keywords": [],
  "excludeKeywords": []
}
```

配置更新必须支持部分写入：切换 `autoResume` 不能覆盖自定义关键词，保存关键词也不能重置开关。

### 3. 重启后自动运行所有任务

流程：

```text
DSH 启动
→ 插件 apply
→ 等待 sessionController / 会话恢复就绪
→ 读取 autoResume
→ 若开启且本进程未执行过：
     collectPending(refresh)
     resumeSelected({ all: true })
→ 记录结果并设置单次锁
→ 失败的条目保留，不循环重试
```

约束：

- 每个 DSH 进程最多自动运行一次；
- 覆盖手动/发现/中断 pending 条目；
- 已忽略、已撤回、正在运行的不重复发送；
- 会话不存在或投递失败时保留条目并记录日志；
- 不增加成功 toast；
- 启动就绪信号必须经过实际验证；没有可靠事件时使用有上限的就绪探测，不能只写死 `setTimeout`；
- 插件热重载或重复 apply 不得再次发送。

## 改动范围

| 文件 | 内容 |
|---|---|
| `dsh-planbox-dyb/client.js` | 改名、标题右侧开关、配置读取/写入、样式 |
| `dsh-planbox-dyb/index.js` | 改名、`autoResume` 配置、启动自动运行与单次锁 |
| `dsh-planbox-dyb/test/host.test.mjs` | 配置迁移、自动运行、幂等、失败保留、重启就绪 |
| `dsh-planbox-dyb/test/client.test.mjs` | 开关渲染/aria/保存、改名文案 |
| `README.md` / 文档 | 用户可见名称与自动继续说明 |
| `dsh-planbox-dyb/market/index.json` | 标题/描述改为计划箱 |
| `dsh-planbox-dyb/assets/screenshots/` | 6 张中英截图重拍并显示开关 |
| `mockup/planbox-mock.html` | 补「计划箱」和开关 |

不改：

- npm 包名、数据目录、API 路由、工具名；
- 已发布历史 CHANGELOG 条目；
- 与本次功能无关的逻辑。

## 实施顺序

1. 在 `release/0.9.0` 从主候选确认启动就绪机制；
2. 改名（UI/服务端文案/文档/截图/测试）；
3. 配置 `autoResume` 与面板开关（先不自动执行）；
4. 实现启动自动运行、单次锁、失败保留；
5. Windows 单元测试 + 实际重启验证；
6. 合并回 `main`，Mac 复跑 93/26 与 UI；
7. 专家 delta 复核；
8. 发布 0.9.0，更新 market/CHANGELOG/标签。

## 验收

- 中英界面均显示「计划箱」「自动继续」；
- 开关默认关闭，重启后保持状态；
- 开启后重启：所有 pending 任务各发送一次；
- 关闭后重启：不发送；
- 连续重启/热重载：不重复发送；
- 失败条目保留且可重试；
- 关键词配置不被开关覆盖；
- 现有缺失徽标、撤回、撤回中、模糊匹配、配置迁移不回归；
- Windows 与 macOS 测试及 Mac UI 全部通过。

## 风险

- **启动时序**：DSH 何时完成会话恢复尚未作为本项目验证项；这是自动运行的主要技术风险。
- **费用/误唤醒**：自动继续会实际调用模型；必须默认关闭、单次执行、失败不循环。
- 改名会触及 54 处文案和截图，必须做一次完整 UI/文档走查。
- 这些改动进入 0.9.0 后，之前的 Mac 机器侧结果不能直接复用，必须重新验证最终候选。
