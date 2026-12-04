# 0.9.0 分支变更记录

更新时间：2026-12-04

## 分支说明

- `main`：0.8.7 发布分支；合并/发布从这里进行。
- `snbc_win`：0.9.0 开发与 Windows 验证分支。
- `mac`：0.9.0-mac 验证分支；先合并 `snbc_win`，再修改/验证。
- `publish`、`feat/0.9.0`：已删除；历史保存在 `archive/*` 标签。
- `v0.8.7`：0.8.7 发布标签。

## 同步方式

```bash
# Windows 开发分支
git fetch origin
git switch snbc_win
git pull --ff-only

# Mac 验证分支：先合并最新 snbc_win
git switch mac
git pull --ff-only
git merge origin/snbc_win

# Mac 通过后合并到 main，并从 main 打包
git switch main
git pull --ff-only
git merge --no-ff mac
```

## 0.9.0 提交记录

| 提交 | 修改 |
|---|---|
| `d743630` | feat(0.9.0): configurable scan keywords with settings UI |
| `e9ff56d` | feat(0.9.0): undo, persistent scan cache, jump preflight and meta dedup |
| `beac8d9` | fix(0.9.0): close expert-review locate, undo, cache and doc gaps |
| `99f4c58` | docs(0.9.0): align test counts, screenshots and release evidence |
| `f37c773` | fix(0.9.0): restrict planbox data file permissions |
| `a10c32a` | docs(0.9.0): refresh current release evidence |
| `90e9071` | fix(0.9.0): keep jump notice across remount and simplify undo UI |
| `9bf9700` | feat(0.9.0): show missing badge for absent sessions or turns |
| `c013b20` | fix(0.9.0): mark missing after failed turn reveal |
| `ad19c00` | fix(0.9.0): surface missing badge sooner after failed reveal |
| `5d0d04c` | fix(0.9.0): show undo progress and keep it through reload |
| `ebcb292` | fix(0.9.0): remove ellipsis from undo progress label |
| `6dd37e0` | fix(0.9.0): mark unresolved turn anchors immediately |
| `8bbb44d` | fix(0.9.0): clear missing badge after successful jump |
| `9ce8020` | docs(0.9.0): add bilingual screenshots with turn action |
| `5196540` | fix(0.9.0): persist missing badge across page reloads |
| `d619c94` | docs(0.9.0): align detail screenshot counts |
| `c67abef` | fix(0.9.0): mark queue anchors past latest turn as missing |
| `79f393f` | fix(0.9.0): honor dsh-rewind hidden ranges when marking missing |
| `1c519cc` | fix(0.9.0): read rewind surface metadata from wire events |
| `3bd05e7` | docs(0.9.0): record Windows UI smoke and macOS gate |
| `c2ccd6a` | fix(0.9.0): gate model resume and harden data permissions |
| `ab055e4` | docs(0.9.0): record security closure |
| `f4cdd80` | docs(0.9.0): record Windows tarball and clean install evidence |
| `558ec1e` | docs: put Chinese README before English |
| `bc06611` | docs: adopt main release and snbc_win development flow |
| `7026952` | docs: route mac validation through mac branch |
| `67a0915` | fix(0.9.0): keep restore button label during undo |
| `8f525c8` | fix(0.9.0): remove success toasts for ignore and related actions |
| `33489d8` | fix(0.9.0): show save confirmation beside button without layout shift |
| `7a8132c` | fix(0.9.0): keep custom keyword list and avoid ignore layout jump |
| `95e65b2` | feat(0.9.0): fuzzy keywords and restart-followup detection |
| `7a8132c` | fix(0.9.0): keep custom keyword list and avoid ignore layout jump |
| `95e65b2` | feat(0.9.0): fuzzy keywords and restart-followup detection |

## 当前验证

- 宿主：73/73（Windows）
- 客户端：23/23（Windows）
- 0.9.0 tarball：14 个文件；最近 dry-run 约 575.1 kB
- 中英各 3 张界面示意图已加入 `dsh-planbox-dyb/assets/screenshots`
- macOS：待验证（使用 `mac` 分支，合并最新 `snbc_win` 后运行 73 + 23）

## 发布前待办

1. Mac 验证通过并记录；
2. 合并 `mac` 到 `main`；
3. 在 `main` 复跑 `npm test`、打 0.9.0 tarball；
4. 更新 `market/index.json`、`PUBLISHING.md`、CHANGELOG 日期；
5. npm publish 0.9.0。

> 本文件只记录 0.9.0 分支变更；更早版本见 `CHANGELOG.md`。
