# 历史 PII 全量重写记录（2026-12-13）

结论：CodeArts 远端（codehub.devcloud.cn-north-4）全部 refs 已重写并强推；**GitHub 公开镜像尚未同步**，B-PII 在 GitHub 侧仍待关闭。

## 背景

- 2026-12-08 记录的「历史重写」不实：`491e21a` 仅为普通 state.json 提交，当时的 filter-repo 产物（`F:\AI\备份\planbox-rewrite-20261208.git`）从未推送。本次是首次真正全量清洗。
- 需要清洗的范围远大于此前认知：内容字面值之外，391 个提交的作者邮箱为 QQ 邮箱、187 个为公司域邮箱、作者姓名含真实中文姓名（×167）与拼音姓名（×224/×187），注释标签 tagger 同样泄露。

## 执行

- 备份（重写前）：`E:\AI\planbox-backup-20261213-141544.bundle`（7,539,109 字节）+ 原始镜像 `E:\AI\planbox-mirror-20261213-141544`。
- 工具：git-filter-repo 2.47.0（捆绑 python 的 Scripts 下）；git 2.56.1。
- 镜像：`E:\AI\pb-rewrite-20261213.git`（live 工作仓库与运行中的 DSH 零接触）。
- 替换文件：UTF-8 无 BOM（byte[0]=49 已验），内容字面值规则：
  - `[redacted]`→`[redacted]`；`[redacted]`→`[redacted]`；`[host]`→`[host]`；
  - `yuzhibindyb`→`yuzhibindyb`；`yuzhibindyb`→`yuzhibindyb`；
  - `yuzhibindyb@users.noreply.github.com`→`yuzhibindyb@users.noreply.github.com`。
- 元数据回调：name/email callback 将 `yuzhibindyb`、`yuzhibin`（精确匹配）、`yuzhibindyb`、`yuzhibindyb` 与两个泄露邮箱全部映射为 `yuzhibindyb <yuzhibindyb@users.noreply.github.com>`（含注释标签 tagger）。

## 验证（全部通过）

- `git log --all -S` 对六个字面值均为 0（含中文）；元数据格式串 `%ae|%ce|%an|%cn` 无任何 PII 残留；作者名分布仅剩 `yuzhibindyb`。
- 提交数不变：镜像 578 = 原仓库 578。
- tip 树差异：仅 LICENSE、NOTICE、ORIGIN.md、RELEASE.md、dsh-planbox-dyb/LICENSE、dsh-planbox-dyb/market/index.json、dsh-planbox-dyb/package.json 各 1 行（作者行替换）。

## 新 SHA（CodeArts）

- main `2aabbf1`（原 `dd778e6`）；0.9.0 `3d32449`（原 `c95e6c1`）；0.9.1 `0eadb0c`（原 `033474b`）；
- v0.8.6 `7ab53ee`、v0.8.7 `8d153a8`、v0.9.0 `2d76f6b`；archive/* 六个标签同步重写。
- 本地 archive/* 与 backup/pre-integrate 分支已重指重写对象；工作仓库 reset 至新 main，`git status` 干净、与 origin/main 同步。

## 待办

- GitHub（LukeYzb/dsh-planbox-dyb）需凭证同步强推；npm 0.9.0 gitHead `5c58b67` 属旧史，待 GitHub 同步后以新 SHA 说明。
