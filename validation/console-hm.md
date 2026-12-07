# console-hm 与宿主切换：联调注意事项 / 手机连接排障

> 适用：macOS / Windows 的 DSH Desktop 与 `dsh web` 顺序切换；`dsh-console-hm` 0.7.6 / 0.8.2。
> 结论先行：切换后手机连不上，优先查 **8899 端口占用、旧 harness 残留、两个 profile 版本不一致、隧道残留**，不是 DSH 会话本身。

## 1. 已知故障现象

- 切换前手机正常；切换 Desktop ↔ Web 后 App 一直“连接中”或提示离线；
- 本机日志出现：
  - `端口 8899 被占用`
  - `手机只认 8899，请关掉占用它的程序（多半是旧的 dsh-console 实例）`
  - `局域网服务起不来`
- 或没有报错，但服务实际换到了 8900，而手机只认 8899。

## 2. 根因清单

| # | 根因 | 证据/说明 |
|---|---|---|
| 1 | 旧宿主/旧 harness 未退出，仍占 8899 | 旧 Desktop 进程或 `.ignored_*` 实例残留；`lsof -iTCP:8899` 仍能看到旧 PID |
| 2 | 新宿主端口被占后自动换端口 | `allowShiftPort=true` 时 8899 被占会退到 8900；手机端只认 8899，表现为“连不上” |
| 3 | Desktop 与 Web profile 的 console-hm 版本不一致 | 当前：Desktop 0.8.2、Web 0.7.6；配对/接口可能不兼容 |
| 4 | 共享 `~/.dsh/dsh-console-*.json`，但两个实例同时运行 | token/设备/隧道文件共享，端口与隧道互相抢 |
| 5 | 公网隧道/frpc 残留 | 切换前未停隧道，旧隧道占用配置；新实例起不来或手机走错链路 |
| 6 | token 文件损坏/被重建 | `dsh-console-token.json` 不可读时会生成新 token，手机必须重新配对 |
| 7 | 把“切换宿主模式”当成“切换设备” | mac 与 win 的 IP/token/配对独立，换设备要重新配对或走云端 |

## 3. 联调铁律

1. **同一时间只允许一个 console-hm 实例**：先停旧宿主，确认旧 harness 退出、8899 释放，再启新宿主。
2. **两个 profile 的 console-hm 版本保持一致**（建议都 0.8.2）；不一致时先升级/降级，再切换。
3. **固定 8899，禁止自动换端口**：`allowShiftPort: false`；失败要显式报错，不能悄悄换 8900。
4. **保留 `~/.dsh/dsh-console-token.json`**：不要删除/覆盖；手机配对依赖它。损坏时先备份再生成。
5. **切换前停隧道/frpc，切换后再启动**；避免旧隧道占端口/配置。
6. **切换后必须做 console 健康检查**，再让手机重连。
7. **设备切换 ≠ 模式切换**：mac/win 各自配对，不共享 token 预期。

## 4. 切换前检查

macOS：

```bash
lsof -nP -iTCP:8899 -sTCP:LISTEN
ps aux | grep -E 'DSH Desktop|dsh web' | grep -v grep
```

Windows PowerShell：

```powershell
Get-NetTCPConnection -LocalPort 8899 -State Listen -ErrorAction SilentlyContinue
Get-Process | Where-Object { $_.ProcessName -match 'DSH Desktop|node' }
```

有旧监听 → 先优雅退出当前 DSH；30 秒未退出 → 结束进程（含 harness 子进程），再确认 8899 为空。

## 5. 切换后健康检查

1. 确认新宿主已起：Web 用 `dsh web --profile web --port <port> --no-open`；Desktop 用正常方式启动；
2. 检查 8899：
   - `lsof -iTCP:8899`（macOS）/ `Get-NetTCPConnection -LocalPort 8899`（Windows）；
   - 必须是**新宿主 PID**，不能是旧 PID；
3. 检查 console-hm 状态：打开 DSH 设置里的「DSH 控制台」面板，确认状态灯/配对码正常；必要时请求 `/api/dsh-console/state`；
4. 检查 token 未变：记录切换前后 `dsh-console-token.json` 的大小/哈希（不打印内容）；
5. 手机：同一 Wi-Fi 打开 App，等待发现；仍失败再重新扫码配对。

## 6. 失败对照表

| 现象 | 优先处理 |
|---|---|
| 日志 `端口 8899 被占用` | 杀旧 harness/旧 DSH，等端口释放再启 |
| 服务起在 8900 | 关闭 allowShiftPort，或让手机端显式改 8900（不推荐） |
| 手机一直连接中、本机状态正常 | 检查手机与电脑是否同一网段/防火墙；重启 App 发现 |
| 提示 token 无效/需重新配对 | 确认 token 是否被重建；恢复备份或重新扫码 |
| 只有公网模式失败 | 停/重启隧道，检查 frpc 残留与配置 |
| 切换后 Web 页面正常但手机不行 | console-hm 端口/版本问题，不是 DSH Web 鉴权 |

## 7. 双设备协同验证要求

- mac / win 各自执行本轮 `console-hm` 手工任务；
- 每次切换记录：模式、宿主 PID、8899 归属 PID、console-hm 版本、token 哈希、手机是否重连、失败日志；
- 两台设备不要共享同一个手机配对预期：手机一次只连一台；切设备需重新配对/云端；
- 若要求“手机不断线”，只能采用单宿主双客户端，不能用两个宿主抢 8899。

## 8. 验收判据

- 切换后 8899 由新宿主持有；
- console-hm 面板状态正常，token 未变；
- 手机在同一局域网可重连；需要时重新扫码一次即成功；
- 回滚到原模式同样通过；
- 以上结果写入 `validation/evidence/<round>/<device>.md`。
