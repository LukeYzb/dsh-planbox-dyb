# 发布前最小闭环修复（2026-12-09）

## 代码

- F1 `index.js`：`resumeCarriedSessions` 只移除成功投递项；失败项保留，状态 `error`；
- F2 `clearStaleBridge`：跨进程取消写 `canceledNotice`，不再静默；
- F3 scan 续跑成功/失败写 `restartItems: []`；
- F4 `restorePendingRestart` 仅租约持有者调用；`performAutoRestartInner` 与 `/restart now` 加 lease 拒绝；
- 回归测试新增：失败保留、取消提示、重启项清空、非持有者 `/restart` 409；
- 测试：269 项（宿主 187 = 186 通过 + 1 跳过、客户端 43、生命周期 37 + 2）。

## 安装/市场

- `apply-profile.mjs` 先校验/建链再写 manifest；失败恢复 manifest 与旧链接。
  - 真目录残留：exit 2，manifest 字节不变；
  - 干净 profile：exit 0，link + bundle 正确。
- `market/index.json` 移除未发布的 0.9.0 幽灵条目；
- 新增 `market/dshmarket-index.json`，dshmarket `loadExtra` 结果 `{"status":"ok","count":1,"skipped":0}`；
- `market/LukeYzb__dsh-planbox-dyb.yml` 按 awesome-dsh-plugin 命名。

## 升级

- 隔离 DSH_HOME：`dsh plugin add dsh-planbox-dyb@0.8.7` → 本地 0.9.0 tarball；
- 包版本 0.9.0，bundle 保留；临时 profile 缺 web services，运行时加载未完成 → 运行时升级仍未验证。

## PII

- 删除 `validation/evidence/session-2782200e-*.md`（备份在仓库外）；
- 当前树替换内网 CodeHub URL、LAN IP、用户名；
- 旧提交历史仍含 PII，公开前必须 filter-repo/fresh clone（见 docs/BLOCKING.md B-PII）。

## 仍未关闭

B2 真实双次 install_bundle、Windows 当前 HEAD、B6 发布元数据、旧历史 PII、专家复评。
