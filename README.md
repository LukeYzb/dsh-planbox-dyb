# dsh-auto-resume-dyb · 开发仓库

DSH 插件「待续任务」：模型主动登记 + 兜底扫描 + 一键续跑。

- 插件本体：[`dsh-auto-resume-dyb/`](./dsh-auto-resume-dyb/)
- 使用说明：[dsh-auto-resume-dyb/README.md](./dsh-auto-resume-dyb/README.md)
- 接手/迁移：[dsh-auto-resume-dyb/HANDOFF.md](./dsh-auto-resume-dyb/HANDOFF.md)

## 远端

华为云 CodeArts（IPD 项目 `dsh-auto-resume-dyb`）：

```
git@codehub.devcloud.cn-north-4.huaweicloud.com:b4473ce753cd4612a33af528532fd6c3/dsh-auto-resume-dyb.git
```

## 双设备开发

新设备完整清单见 [NEW-DEVICE.md](./NEW-DEVICE.md)（含 SSH 密钥、clone、安装、验证、禁止事项）。最短路径：

```bash
git clone git@codehub.devcloud.cn-north-4.huaweicloud.com:b4473ce753cd4612a33af528532fd6c3/dsh-auto-resume-dyb.git dsh-auto-resume-dyb
node dsh-auto-resume-dyb/apply-profile.mjs "$HOME/.dsh/profiles/web" "$PWD/dsh-auto-resume-dyb"
```

Windows 用 `dsh-auto-resume-dyb/install-target.ps1 -ProfileName web`。

改完两台都跑：

```bash
node dsh-auto-resume-dyb/test/host.test.mjs
node dsh-auto-resume-dyb/test/client.test.mjs
```

## 不要提交

`~/.dsh/profiles/web`（里面是 `link:` 绝对路径和本机 HMR 配置）、`~/.dsh/auto-resume`（待续队列）、`~/.dsh/sessions`（会话日志）、旧源码 `*.zip`。这些已写进 `.gitignore` 或本就不在仓库内。
