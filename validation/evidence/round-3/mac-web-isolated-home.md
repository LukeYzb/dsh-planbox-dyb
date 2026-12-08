# mac · round 3 Web 完整隔离（DSH_HOME）

- 时间：2026-12-08 11:35
- 方法：临时 `DSH_HOME=/tmp/dshhome-web-r4`，复制 web profile 的 `package.json/cordis.yml/cordis.patch.yml`，`node_modules` 软链到原 profile
- 启动：`DSH_HOME=<tmp> DSH_PLANBOX_DIR=<tmp>/planbox node dsh --profile web --port 64500 --no-open`
- 结果：
  - `[planbox-dyb] host=cli`、ready；
  - `/api/planbox/state` = `desktop:false`、`autoResume:false`、`leaseOwner:true`、`instancePid:32655`；
  - 会话目录在临时 DSH_HOME，未与 Desktop 共享；
  - **未再出现** `session already owned by an active write handle`。
- 结论：双宿主 DSH_HOME 隔离方案在 mac 可行；已脚本化 `validation/scripts/start-web-isolated.sh`。
