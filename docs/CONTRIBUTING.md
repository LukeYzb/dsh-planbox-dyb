# 贡献说明与提交约定

## 提交身份（2026-12-14 起）

- 自 2026-12-14 起，本仓库新提交统一使用邮箱 `1355958493@qq.com`，姓名沿用 `yuzhibindyb`；
- 历史提交的作者/提交者元数据**不再做重写**，保持原样（2026-12-14 决定：不改历史，只约定今后用法）；
- 本机仓库级配置已设置：`git config user.name yuzhibindyb`、`git config user.email 1355958493@qq.com`。提交前可用 `git config --get user.email` 核对；
- 若已误用旧邮箱提交（尚未推送），用 `git commit --amend --reset-author` 修正后再推送；已推送的不再返工。

## 本地验证

- `npm test`：330 项（宿主 242 = 240 通过 + 2 项 Windows 跳过的 POSIX 权限用例、客户端 49、生命周期 37 + 2）；
- `node --check dsh-planbox-dyb/index.js` 与 `dsh-planbox-dyb/client.js`；
- 提交前保持 `git status` 干净。
