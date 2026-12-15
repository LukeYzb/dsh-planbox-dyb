# PlanBox 市场介绍图（最终版）

6 张 3200×1800 纯面板截图：三种状态 × 中英，均为示意 / mock 数据，不含真实会话内容。面板按 1600×900 画布放大 1.35 倍渲染。

## 文件

- `pure6.html`：唯一生成源，`?view=normal|success|failure&lang=zh|en`
- 输出示例：`assets/screenshots/10-normal.zh.png`、`11-success.zh.png`、`12-failure.zh.png` 及对应 `.en.png`

## 三种状态

- `normal`：自动继续默认关闭（开关 off），列表含发现 / 手动 / 中断三类任务
- `success`：上次自动重启完成、续跑 1 条（开关 on）
- `failure`：上次自动重启异常、续跑失败、任务保留，提示人工处理（开关 on）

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

## 市场落地（已完成）

这 6 张已复制到 `dsh-planbox-dyb/assets/screenshots/` 并更新 `screenshots.json`：

- `10-normal.zh/en.png`
- `11-success.zh/en.png`
- `12-failure.zh/en.png`

`market/LukeYzb__dsh-planbox-dyb.yml` 的截图引用已指向这些文件；`mockup/` 只保留生成源。
