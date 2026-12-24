# Contributing

## 贡献许可

向本仓库提交代码、文档或其他内容，即表示你同意：

- 你的贡献以本项目的 MIT License 授权；
- 你有权提交该内容，且内容不侵犯第三方权利；
- 你保留贡献的版权，不要求额外署名以外的回报。

我们不要求签署 CLA，但要求每次提交带 DCO 签名。

## DCO

提交时使用：

```bash
git commit -s -m "feat: describe the change"
```

提交信息会包含：

```text
Signed-off-by: Your Name <you@example.com>
```

没有 `Signed-off-by` 的 PR 可能不会被合并。

## 提交前检查

```bash
cd dsh-planbox-dyb
npm test            # 5 个测试文件，当前 0.9.7 分支 409 项
npm run ci          # 构建客户端、测试、EOL 与产物一致性
npm pack --dry-run
```

根目录 `test/` 是旧原型测试，不用于当前插件；当前测试全部在 `dsh-planbox-dyb/test/` 下。

请同时说明：

- 改了什么、为什么改；
- 是否影响 Windows / macOS / iOS Safari；
- 是否涉及数据文件格式或兼容性；
- 测试命令和结果。

## AI 辅助

允许使用 AI 辅助开发，但提交者对所提交内容负责，包括：

- 没有复制来源不明的代码；
- 没有提交密钥、token、私有路径；
- 能解释改动的行为和边界。

## 安全与隐私

- 不要在 issue 中粘贴 API Key、token、完整会话内容或个人信息；
- 安全问题请通过仓库的私密安全报告渠道联系作者，不要先公开细节；
- 插件数据默认保存在本机 `~/.dsh/planbox`，不要提交到仓库。

## 行为

保持技术讨论，尊重不同平台和使用场景；不发布夸大兼容性或未经验证的结论。
