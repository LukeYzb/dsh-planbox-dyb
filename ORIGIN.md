# Origin & Provenance

本文件记录 PlanBox 的来源、公开时间线和技术独立性，用于原创性与发布时间核验。

## 项目

- 名称：PlanBox
- npm 包：`dsh-planbox-dyb`
- 作者：yuzhibindyb
- 许可证：MIT
- 公开仓库：<https://github.com/LukeYzb/dsh-planbox-dyb>
- 首次公开版本：`0.8.0`（npm，2026-11-24）

## 开发起点

当前 Git 仓库的首次提交为 `26b74d9`（2026-11-22），内容为导入的前身 `dsh-auto-resume-dyb@0.1.2` 源码。此后在本仓库完成 PlanBox 的设计、实现、测试和发布。

## 公开时间线

发布时间取自 npm registry 的版本时间戳，按 UTC 日期记录。

| 日期 | 事件 |
|---|---|
| 2026-11-22 | 当前仓库首次提交，导入前身 `0.1.2` 源码 |
| 2026-11-24 | npm `0.8.0` 首次公开发布 |
| 2026-11-24 | npm `0.8.1` / `0.8.2` / `0.8.3` 发布 |
| 2026-11-24 | npm `0.8.4` 发布 |
| 2026-11-25 | npm `0.8.5` 发布 |
| 2026-12-01 | GitHub 仓库公开 |
| 2026-12-01 | npm `0.8.6` 发布，含 format-1 市场索引 |

## 原创性说明

- 本项目的设计、代码、测试和文档由作者完成，AI 助手用于实现辅助、代码审查和文档润色；
- 未复制第三方插件的源码；
- 运行时仅依赖 Node.js 内置模块和 DSH 提供的公共接口；
- 客户端使用 DSH 注入的 React 运行时，没有打包第三方 UI 组件；
- 依赖与许可证以 `package.json` 和实际发布的 tarball 为准。

## 权属说明

本文件记录开发与发布事实，不构成法律意见。代码与文档的权属可能受劳动合同、委托开发协议或其他约定影响；对外主张权利前应先确认相关约定。

## 核验方式

- npm 版本与发布时间：<https://www.npmjs.com/package/dsh-planbox-dyb>
- GitHub 提交历史与 tag：<https://github.com/LukeYzb/dsh-planbox-dyb>
- 发布 tarball 的版本号、文件列表和许可证：`npm view dsh-planbox-dyb@0.8.6`
- 第三方独立存档（如已配置）：Zenodo / Software Heritage
