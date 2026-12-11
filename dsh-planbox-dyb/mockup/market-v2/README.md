# PlanBox 市场介绍图（最终版）

6 张 2400×1350 纯面板截图：三种状态 × 中英，均为示意 / mock 数据，不含真实会话内容。

## 文件

- `pure6.html`：唯一生成源，`?view=normal|success|failure&lang=zh|en`
- `pure6/normal-zh.png`、`pure6/normal-en.png`
- `pure6/success-zh.png`、`pure6/success-en.png`
- `pure6/failure-zh.png`、`pure6/failure-en.png`

## 三种状态

- `normal`：自动继续默认关闭（开关 off），列表含发现 / 手动 / 中断三类任务
- `success`：上次自动重启完成、续跑 1 条（开关 on）
- `failure`：上次自动重启异常、续跑失败、任务保留，提示人工处理（开关 on）

## 重新生成

```bash
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
for view in normal success failure; do
  for lang in zh en; do
    "$CHROME" --headless=new --disable-gpu --hide-scrollbars \
      --force-device-scale-factor=1.5 --window-size=1600,900 \
      --screenshot="mockup/market-v2/pure6/${view}-${lang}.png" \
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
