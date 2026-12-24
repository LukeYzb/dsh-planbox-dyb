# PlanBox 市场介绍图（0.9.7 面板版，2026-12-24 修订）

6 张 3200×1800 纯面板截图：三种状态 × 中英，均为示意 / mock 数据，不含真实会话内容。面板按 1600×900 画布放大 1.35 倍渲染。

## 文件

- `pure6.html`：唯一生成源，`?view=normal|success|failure&lang=zh|en`
- 输出示例：`assets/screenshots/10-normal.zh.png`、`11-success.zh.png`、`12-failure.zh.png` 及对应 `.en.png`
- `pure6/`：同源 3200×1800 备份图，已同步为 2026-12-24 修订版本

## 三种状态

- `normal`：自动继续默认关闭（开关 off），列表含发现 / 手动 / 中断三类任务；每行带备注输入框，动作只有「建议 / 详情 / 忽略」；顶部显示 0.9.7 的恢复等待提示（琥珀色 notice 提示条）；恢复入口只在底部「中断恢复 (1)」
- `success`：上次自动重启完成、续跑 1 条（开关 on）；列表只放 1 个「发现」任务（手动/中断任务不参与自动继续）；任务行同样带备注输入框和「建议 / 详情 / 忽略」
- `failure`：上次自动重启异常、续跑失败、任务保留（开关 on）；顶部只保留一条自动重启异常横幅；任务行展开，失败提示与确认按钮在展开行内显示，不再画第二条整宽横幅

倒计时判断卡与宿主问询卡属于 composer 状态，不在本组纯面板图中；图中出现的倒计时文案以当前默认 180 秒为准。

2026-12-24 复核修正：面板标题改为「计划箱 / PlanBox」且不显示数量角标；分组标题带条数；分组内任务行隐藏重复标题（与当前 `hideTitle` 一致）；行内动作统一在右上角；提示条改用当前 `.dpb-notice` 的琥珀色样式；meta 统一为“锚点在前后接相对时间”。

## 重新生成

```bash
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
for view in normal success failure; do
  for lang in zh en; do
    case "$view" in
      normal) out="10-normal" ;;
      success) out="11-success" ;;
      failure) out="12-failure" ;;
    esac
    "$CHROME" --headless=new --disable-gpu --hide-scrollbars \
      --force-device-scale-factor=2 --window-size=1600,900 \
      --screenshot="assets/screenshots/${out}.png" \
      "file://$PWD/mockup/market-v2/pure6.html?view=${view}&lang=${lang}"
  done
done
```

生成后同步 `screenshots.json` 的 `uiCommit`、尺寸和字节数；`pure6/` 备份可从 `assets/screenshots/` 同源复制。

## 市场落地（2026-12-24 修订）

这 6 张已复制到 `dsh-planbox-dyb/assets/screenshots/` 并更新 `screenshots.json`（version 4，`uiCommit=3e42fbb`）：

- `10-normal.zh/en.png`
- `11-success.zh/en.png`
- `12-failure.zh/en.png`

`market/LukeYzb__dsh-planbox-dyb.yml` 的截图引用已指向这些文件；`mockup/` 只保留生成源与同源备份。
