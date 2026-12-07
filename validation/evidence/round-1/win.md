# win · round 1

- commit: `6ede5a8`（验证脚手架）→ 插件构建 `b599d640c038`（= `00d8674`）
- platform: win32/x64
- hostname: [host]
- node: v24.21.0
- 插件版本: 0.9.0

## win-r1-tests（automated）

- `npm test`：通过（264 项：182/43/37/2，0 失败）
- `node --check index.js`：通过
- `node --check client.js`：通过

## win-r1-desktop（manual）

- [x] 安装/升级 0.9.0 到 Desktop profile（generation `b599d640c038`）
- [x] 倒计时：`tick {"action":"countdown"}`；到点后 1.4–2.2 秒 `launch requested`
- [x] 取消：点取消后 `restartAt=0`、`restartItems=[]`，无假续跑
- [x] 桥/看门狗：窗口最小化到点时被唤醒并接桥重启；桥未被接住时 90 秒看门狗清桥退额度
- [ ] 面板开关（autoResume/关键词）本轮未逐项点按走查
- [ ] 双实例：旧实例只读、唤醒当前窗口——**未完成明确双实例测试**（当前只有一组实例；旧实例已手工清理）
- [x] ACL：`~/.dsh/planbox` 仅 SYSTEM/Administrators/当前用户（icacls 已核）
- [x] bootId/instance.json：`instance.json.bootId = auto-run.bootId = 8876:1796659010832`，pid 存在
- [ ] `processed` 裁剪与旧标签页 UI 未在本轮重复走查

## win-r1-web（manual）

- [ ] 独立端口 / 独立 `DSH_PLANBOX_DIR` 启动 Web：本轮未做（需另起 Web 宿主，避免与本桌面实例抢数据目录）
- [ ] 重启器 / 旧标签页 / 设置：本轮未在独立 Web 实例验证

## 结论

- 自动任务通过；
- 桌面主链路（安装、倒计时、取消、桥、看门狗、租约一致性）已验证；
- **B1 的双实例部分仍缺验证**：需要第二个 DSH 实例同时运行，确认旧实例只读、唤醒命中当前窗口；
- Web 独立实例验证未做。
