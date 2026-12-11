# PlanBox 市场介绍图 v2（草稿，未发布）

5 张横版 16:9 示意图，用于市场介绍图评审；**未修改** `assets/screenshots`、`screenshots.json` 或 `market/` 条目。

## 文件

- `slides.html`：统一模板，`?slide=1..5` 切换
- `out/01-zh.png` ~ `out/05-zh.png`：2400×1350（1600×900 CSS，1.5x）
- `out/contact-sheet.png`：评审用缩略图总览

## 5 张结构

1. Hero：重启之后，接着做
2. 自动发现：发现 / 中断 / 手动
3. 审核与恢复：详情、建议、继续/忽略
4. 自动继续：倒计时 → 唤醒 → 重启 → 续跑
5. 失败兜底：失败可见、人工处理

## 统一元素

- 顶部 PlanBox 品牌 + 页面功能副标题
- 右上「示意图 · mock data」
- 底部一句话价值 + 版本
- 深色 UI、蓝绿状态色、横版留白

## 重新生成

```bash
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
for i in 1 2 3 4 5; do
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars \
    --force-device-scale-factor=1.5 --window-size=1600,900 \
    --screenshot="mockup/market-v2/out/0${i}-zh.png" \
    "file://$PWD/mockup/market-v2/slides.html?slide=${i}"
done
```

## 待定

- 英文版
- 真实截图替换示意图
- 选择最终 3–5 张再更新 `screenshots.json` / `market/`

## 纯页面截图版（无宣传语）

- `pure.html`：`?view=overview|detail|confirm|success|failure|settings`
- `pure/*.png`：1600×900 画布内的纯面板截图，无标题/品牌语/角标
- 生成命令把 `slides.html?slide=` 换成 `pure.html?view=`，输出到 `pure/`

## 六张纯面板（三种状态 × 中英）

- `pure6.html`：`?view=normal|success|failure&lang=zh|en`
- `pure6/*.png`：2400×1350，居中面板，含顶部、横幅（可选）、底部按钮
- 三种状态：无横幅 / 自动重启完成 / 自动重启失败
