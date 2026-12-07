# 双设备协同验证协议

仓库是唯一消息总线。每个设备只写自己的结果文件，协调者（mac）负责读结果、改代码、写下一轮任务。

## 目录

- `state.json`：轮次、基线 commit、是否停止、当前阻断摘要。
- `queue.json`：本轮任务；任务 `device` 为 `mac` 或 `win`。
- `results/<device>.json`：设备写入；只由该设备提交，避免冲突。
- `evidence/<round>/<device>.md`：可读摘要；不含 token/cookie/原始截图。

## 循环

1. 协调者更新 `queue.json` 与 `state.json`，推送到 `main`；
2. 设备运行 `validate-device.mjs --device <id> --loop --push`；
3. 设备每轮先 `git pull --rebase --autostash`，只执行自己未完成的 pending 任务；
4. 结果写入 `results/<device>.json` 并提交推送；
5. 协调者读到两边结果，判定阻断是否关闭；关闭则 `state.json.stop=true`，否则写下一轮。

## 规则

- 同一时间同一设备只跑一个 runner（脚本有锁文件）。
- 不允许两个设备同时编辑同一文件；任务结果按设备分文件。
- 自动任务只跑测试/检查；安装/重启/UI 走查默认是 `manual`，由设备本地完成并在 evidence 记录。
- 不在仓库保存 token、cookie、登录 URL、原始截图；只保存脱敏摘要。
- 桌面端与网页端**顺序验证**；共享 profile/数据目录时不要同时跑两个宿主。
- 停止条件：`state.json.stop=true`，或 `queue.json` 中本设备无 pending 任务且 `state.json.round` 已确认完成。

## console-hm / 手机连接

切换宿主前后按 `validation/console-hm.md`：确认旧 8899 释放、版本一致、固定端口、切换后健康检查。

## 启动

macOS：

```bash
node validation/scripts/validate-device.mjs --device mac --loop --push
```

Windows：

```powershell
node validation\scripts\validate-device.mjs --device win --loop --push
```

单次运行去掉 `--loop`；只跑不推送加 `--no-push`。
