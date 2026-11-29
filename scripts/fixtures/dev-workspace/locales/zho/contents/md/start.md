# dooc playground

选择页面，开始体验功能。editor 和 reader 共用这些示例文件，保存后的修改会同时出现在两个视图中。

- [Documents](contents/md/index.md) — 编写、编辑和发布的完整指南。
- [Features](contents/md/features.md) — 功能示例，以及已发布、计划中和缺失功能的完整记录。
- [Project delivery](contents/md/atlas.md) — 使用关联 JSON、YAML 和 TOML 记录的虚构项目。
- [Formats](contents/md/collections.md) — 图片、视频、代码、图表、表格和文档集合。
- [Library](contents/md/library.md) — URL 引用、链接预览、项目 skill 和本地集成。

## 每个页面可以体验什么

| 页面 | 功能 |
| --- | --- |
| [Features](contents/md/features.md#feature-status) | 搜索全部功能记录，按状态和分类筛选，查看尚未完成的功能 |
| [编辑练习](contents/md/playground.md) | 编辑、保存和撤销 Markdown，折叠标题，跳转链接 |
| [内容块](contents/md/blocks.md) | Mermaid、graphth、schemath、提示块、术语、CSV 和 TSV |
| [文件嵌入](contents/md/embeds.md) | 编辑共享源文件，选择行范围，对表格排序 |
| [媒体示例](contents/md/media.md) | 放大、移动、播放和下载图片、视频、HTML、PDF 和 CAD |
| [draw.io 图](contents/svg/hosting.drawio.svg) | 查看保留原始图数据的 SVG |
| [表单](contents/md/form-controls.md) | 日期、枚举、数字、布尔值、数组、嵌套字段、验证和 schema 编辑 |
| [嵌入记录](contents/md/form-controls.md#embedded-records) | 切换卡片、列表和表格，筛选记录，选择显示字段 |
| [Formats](contents/md/collections.md) | 调整网格行列、筛选文件夹、排序、翻页和展开预览 |
| [主题和语言](contents/md/variants.md) | 比较明暗主题，在本页切换英语、日语和中文 |
| [字体和语法](contents/md/playground.md#custom-highlighting) | 选择附带字体，查看 taskplan 语法高亮 |
| [格式化和验证](contents/md/playground.md#format-and-validate) | 用 Shift+Alt+F 格式化 JSON，查看警告和错误 |
| [Library](contents/md/library.md) | 使用鼠标或键盘预览链接，检查引用来源和示例 skill |
| [本地集成](contents/md/integrations.md) | 编辑工单、审查代码、回复、回应和体验演示登录 |
| [历史](contents/md/history.md) | 比较 main 和 example，检查修改，切换文档版本 |
| [编辑器](contents/md/editor.md) | 搜索、上传、重命名、移动文件和检查引用 |
| [设置](contents/md/manifest-editor.md) | 添加和排序页面，配置 Format、Library，与 YAML 对照 |
| [工作区](contents/md/workspaces.md) | 添加窗格、创建分支、连接其他客户端 |
| [LLM](contents/md/llm.md) | 附加选中内容、文件或 `$review-playground`，发送前检查上下文 |
| [MCP 和发布](contents/md/integrations.md#mcp-and-export) | 连接选定的助手、导出源文件或构建 reader |

开发服务器运行时，可在 **Features → Iframe test page** 体验嵌入网站。比较明暗主题，再用 **Features → dooc.dev** 检查外部网站的显示。

## 项目页面

- [项目概览](contents/md/atlas.md) — 团队、项目和关联记录。
- [路线图](contents/md/roadmap.md) — 日期、优先级、进度和里程碑。
- [工作与验收](contents/md/workflow.md) — 任务、状态变化和验收条件。
- [决策与审查](contents/md/decisions.md) — 决策记录及其相关工作。
- [记录模型](contents/md/atlas-records.md) — JSON、YAML 和 TOML 之间的 schema 关系。

## 指南和使用方法

从 [Documents](contents/md/index.md) 打开全部指南，包括 [Markdown](contents/md/markdown.md)、[记录](contents/md/records.md)、[发布](contents/md/publishing.md)、[配置](contents/md/manifest.md)、[命令](contents/md/cli.md) 和[开发](contents/md/development.md)。没有翻译的页面显示英文原文。

编辑并保存[第一个任务](contents/task/first.task)，在 **Features → Form controls → Tasks** 查看结果。也可以体验 Git 和 Version 操作。

重新运行 `mise run dev` 会重置这个临时工作区；运行期间的热重载会保留本地修改。请使用终端显示的 URL。指定 `--port 4900` 时，editor 使用 4900，reader 使用 4901。

记录和服务身份均为虚构示例。本地插件示例无需外部账户。LLM 回复、外部 Git 和 MCP 客户端使用你选择的连接。尚未实现的功能会在 Features 中标明状态。
