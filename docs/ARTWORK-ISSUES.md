# 作图问题记录（界面截图）

> **状态**：已完成（2026-12-23；2026-12-24 复核修订），面板图范围；不并入 0.9.7 的恢复修复，也不作为 0.9.7 发布门禁。
> **记录日期**：2026-12-23
> **核对基线**：`0.9.7` 分支；截图源 `3e42fbb`；截图元数据 `uiCommit=3e42fbb`、`version: 4`（2026-12-24 重渲）。

## 范围

- 文件：`dsh-planbox-dyb/assets/screenshots/` 下的 6 张面板图（`10-normal` / `11-success` / `12-failure` × `zh` / `en`，3200×1800）。
- 生成源：[mockup/market-v2/pure6.html](../dsh-planbox-dyb/mockup/market-v2/pure6.html)；生成说明见 [mockup/market-v2/README.md](../dsh-planbox-dyb/mockup/market-v2/README.md)。
- 元数据：[screenshots.json](../dsh-planbox-dyb/screenshots.json)（`version: 4`，`uiCommit=3e42fbb`）。
- 使用位置：根 [README.md](../README.md) 与包内 [dsh-planbox-dyb/README.md](../dsh-planbox-dyb/README.md)；当前两处均标注为“0.9.7 时期面板状态的模拟示意”。

**不属于本记录**：awesome-dsh-plugin 条目 YAML 的“60 秒”描述是上游**文本字段**，不是作图问题。

## 初版核对的问题（已修复，保留追溯）

1. **缺少每行的可编辑备注框。** 0.9.5 起每个任务行都有备注输入区；6 张图只有摘要文字，没有输入框。当前实现见 [01-helpers.js](../dsh-planbox-dyb/src/client/01-helpers.js) 的 `Row`（`dpb-note-input`）。
2. **行内按钮与当前交互不一致。** [10-normal.zh.png](../dsh-planbox-dyb/assets/screenshots/10-normal.zh.png) 的中断行和 [12-failure.zh.png](../dsh-planbox-dyb/assets/screenshots/12-failure.zh.png) 的发现行仍画蓝色「继续」；当前行内只有「建议 / 详情 / 忽略」，中断恢复统一由底部的「中断恢复」批量按钮触发。
3. **自动续跑失败提示的位置过时。** 12-failure 把“自动续跑失败……确认”画成第二条整宽红色横幅；当前只在展开该行后显示行内失败提示与确认按钮（`dpb-auto-fail`），未展开时不显示。
4. **成功场景语义容易误导。** [11-success.zh.png](../dsh-planbox-dyb/assets/screenshots/11-success.zh.png) 顶部写“上次自动重启……续跑 1 条”，列表里却只剩一个「手动」任务。自动继续只处理「发现」项；画面没有说明这一点，读者可能以为手动任务也会自动续跑。
5. **新版界面状态没有体现。** 默认倒计时已改为 180 秒；0.9.6 增加宿主问询卡；0.9.7 的恢复投递有“等待本轮结果、异常中断项未正常完成会重新出现”的状态提示。上述界面均未出现在图中。图注已声明是 0.9.2 示意，因此不是虚假截图，但不适合作为 0.9.7 的主宣传图。
6. **备用 mock 源也已过时。** [mockup/market-v2/pure6/normal-zh.png](../dsh-planbox-dyb/mockup/market-v2/pure6/normal-zh.png) 仍是旧行布局（无备注框、异常行有「继续」；该目录下图片为 2400×1350）。如果要把 `pure6/` 当作替换稿，需要先核对并更新，不能直接使用。

## 建议的处理方式（供重渲时执行）

- 更新 `mockup/market-v2/pure6.html`（或改用真实截图源）并重新生成 6 张图，至少做到：
  - 每个任务行渲染当前备注输入区；
  - 行内动作改为「建议 / 详情 / 忽略」，恢复入口只使用底部「中断恢复（N）」；
  - 自动续跑失败提示放在展开后的行内，不放第二条通栏横幅；
  - 成功场景明确只有「发现」项参与自动继续；不要把未参与的手动项放进“续跑 1 条”的画面中心；
  - 若图中包含倒计时，使用当前 180 秒默认值；若展示 0.9.7 的恢复流程，加入“等待本轮结果”的提示状态。
- 保留“模拟数据示意”声明，并在重渲后更新 [根 README.md](../README.md) / [包 README.md](../dsh-planbox-dyb/README.md) 的“0.9.2 时期界面”说明；不要隐去这是模拟数据。
- 更新 [screenshots.json](../dsh-planbox-dyb/screenshots.json) 的 `uiCommit`、尺寸、字节数（必要时提升 `version`），确保与实际文件一致。
- 同步截图相关文档：当前 [RELEASE.md](../RELEASE.md) 仍写“中文 6 张 + 英文 3 张”，实际为中文 3 张 + 英文 3 张；更新 `mockup/market-v2/README.md` 的“市场落地（已完成）”状态。
- 作图不混入 0.9.7 代码修复提交；如果 0.9.7 发布前来不及重渲，继续保留现有“0.9.2 时期示意”标注，不把这些图当作 0.9.7 新界面宣传图。

## 完成判据

- [x] 6 张图的内容与当前面板交互一致，或已明确改用当前真实截图并保留示意声明；
- [x] `screenshots.json` 的 `uiCommit` / 尺寸 / 字节数与实际文件一致，中英文与 6 个文件无缺漏；
- [x] 根/包 README 的图注与免责声明同步，`RELEASE.md` 的截图数量描述已修正；
- [x] `mockup/market-v2` 的生成源与说明同步，不再把过时 mock 当作可发布备选。

## 实施结果（2026-12-23）

- 以当前面板交互更新 `pure6.html` 并重渲 6 张 3200×1800 截图：每行加入可编辑备注框；行内动作统一为「建议 / 详情 / 忽略」；恢复入口只保留底部「中断恢复 (N)」；成功场景只展示参与自动继续的「发现」任务；失败提示在展开行内，不再画第二条整宽横幅；`normal` 增加 0.9.7 恢复等待提示。
- 倒计时判断卡与宿主问询卡属于 composer 状态，未混入纯面板图；根/包 README 图注已明确该范围，并重申模拟数据。
- `screenshots.json` 升级为 `version: 3`，`uiCommit=daca70d`，尺寸与字节数与 6 张新图一致。
- `mockup/market-v2/pure6/` 旧备用图已替换为同源 3200×1800 的新版本；`mockup/market-v2/README.md` 已同步状态说明。
- `RELEASE.md` 的当前截图数量修正为中文 3 张 + 英文 3 张；根/包 README 图注更新为 0.9.7 时期面板状态示意。

## 复核修订（2026-12-24）

- 前端复核发现新图仍有四处与当前面板不一致：标题仍为“计划任务”并带数量角标；恢复提示用的是旧蓝色条；分组行重复显示条目标题；normal 的 meta 顺序与当前相反。本轮已修正 `pure6.html` 并重渲 6 张 3200×1800 图：
  - 标题改为“计划箱 / PlanBox”，去掉数量角标；分组标题增加条数；分组行仅显示标签，备注输入框保留；
  - 恢复提示改用当前 `.dpb-notice` 的琥珀色样式；
  - 元信息统一为“回合锚点在前、相对时间在后”；
  - 同步更新 `screenshots.json`（version 4、`uiCommit=3e42fbb`）、`mockup/market-v2/README.md` 与 `pure6/` 备份图。
