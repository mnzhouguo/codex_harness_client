# SITE.md — 企业 AI 空间

## 1. Core Identity

- **Project Name:** 企业 AI 空间
- **Stitch Project ID:** `[未接入 — 需配置 Stitch MCP / API Key]`
- **Mission:** 面向 B 端轻办公的桌面工作台：知识库目录 + Markdown 文档 + Agent 助理，帮助员工在本机资料与工程上下文中读写协作。
- **Target Audience:** 企业内部知识工作者、需要本地文档与工程目录联动的办公用户。
- **Voice:** 克制、清晰、可信、短句可执行。

## 2. Visual Language

- **Primary:** 冷静办公（cool office）
- **Secondary:** 扁平分区（flat panes）
- **Tertiary:** 单一蓝强调（single office blue）

详见 `.stitch/DESIGN.md`。

## 3. Architecture & File Structure

- 客户端：`mvp_chat/`（Flutter Windows）
- 主题令牌：`mvp_chat/lib/theme.dart`
- 主界面：`mvp_chat/lib/screens/workspace_screen.dart`
- 三栏：`kb_nav_pane` / `markdown_editor_pane` / `chat_side_pane`
- 设计源：`.stitch/DESIGN.md`、本文件
- Skills：`.agents/skills/`（Stitch skills，工程内安装）

导航策略：单页工作台 + 设置子页；无多落地页站点。

## 4. Live Sitemap

- [x] 工作台三栏（知识库 / 文档 / 工作助理）
- [x] 设置（工程目录 + NAR 运行时）
- [ ] （可选）Stitch 云端屏幕同步 — 依赖 MCP

## 5. Roadmap

### High
- 按 DESIGN.md 完成轻办公视觉重规划并落地 Flutter
- 保持现有业务能力：知识库、文档读写、Agent 对话

### Medium
- 配置 Stitch MCP 后可用 generate-design 产出对照稿
- 窄屏栏宽自适应

### Low
- 深色模式（当前不在范围）

## 6. Creative Freedom

- 允许在 DESIGN.md 令牌内微调间距与字号
- 禁止偏离「B 端轻办公」定位引入营销站或消费级聊天 UI 气质
- 禁止新增与需求无关的功能模块
