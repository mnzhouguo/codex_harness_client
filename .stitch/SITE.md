# SITE.md — 企业 AI 空间

## 1. Core Identity

- **Project Name:** 企业 AI 空间
- **Stitch Project ID:** `[未接入 — 需配置 Stitch MCP / API Key]`
- **Mission:** 面向 B 端轻办公的桌面工作台：知识库目录 + Markdown 文档 + Agent 助理，帮助员工在本机资料与工程上下文中读写协作。
- **Target Audience:** 企业内部知识工作者、需要本地文档与工程目录联动的办公用户。
- **Voice:** 克制、清晰、可信、短句可执行。

## 2. Visual Language

UI 必须 100% 按 WorkBuddy 桌面端实现。只做桌面端，不考虑手机端。详见 [设计规范](./DESIGN.md)。

## 3. Architecture & File Structure

- 客户端：`pc_client/`（Electron）
- 设计源：`.stitch/DESIGN.md`、本文件
- Skills：`.agents/skills/`（Stitch skills，工程内安装）

导航策略：单页工作台 + 设置子页；无多落地页站点。

## 4. Live Sitemap

- [x] 工作台三栏（知识库 / 文档 / 工作助理）
- [x] 设置（工程目录 + NAR 运行时）
- [ ] （可选）Stitch 云端屏幕同步 — 依赖 MCP

## 5. Roadmap

### High
- 按 DESIGN.md 逐页核对 WorkBuddy 桌面端并记录差异
- 保持现有业务能力：知识库、文档读写、Agent 对话

### Medium
- 配置 Stitch MCP 后可用 generate-design 产出对照稿

### Low
- 深色模式（当前不在范围）

## 6. 设计约束

- 遵守 [AGENTS.md 第三节](../AGENTS.md)，禁止设计插件自行更改风格。
- 禁止新增与需求无关的功能模块。
