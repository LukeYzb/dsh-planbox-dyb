# B1 not-owner 可观测性增强

- 文件：`dsh-planbox-dyb/index.js:1695`
- 旧：`tick {"action":"not-owner"}`
- 新：`tick {"action":"not-owner","bootId":"<pid:start>","pid":<pid>,"leaseBootId":"<holder>"}`
- 目的：旧实例触发 tick 时可直接从日志确认租约归属，满足 trae-r3-b1-owner-gate 的取证要求。
- 验证：`npm test` 265 项通过（宿主 183 = 182 + 1 跳过；客户端 43；生命周期 37 + 2）。
