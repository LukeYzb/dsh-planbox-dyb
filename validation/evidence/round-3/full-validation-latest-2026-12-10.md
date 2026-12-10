# 完整验证（2026-12-10，HEAD 5bb10d2 / 代码 9259f9f）

## 自动测试

- `npm test`：295 项通过（宿主 213 = 212 通过 + 1 跳过；客户端 43；生命周期 37 + 2）
- `npm run ci`：OK

## Desktop

- 当前 PID 3298，boot `3298:1796867824677`
- 面板显示“上次自动重启：12-10 09:57，已完成，续跑 1 条”
- 面板无重复倒计时横幅
- 自动重启链路：countdown → wake → 新 boot → `resumed=1`

## Web（隔离宿主）

- `dsh --profile web`，端口 64540，`host=cli`，`desktop:false`，leaseOwner=true
- 面板/设置可打开；无登录时出现开始使用模态，不影响 PlanBox
- 手动重启路由：新 host PID 3982，旧 Chrome CDP page target 清空（旧页退役）

## 未覆盖

- B2 真实双次 install_bundle
- Windows 当前 HEAD
- B6 发布、B5 历史 PII、专家复评
