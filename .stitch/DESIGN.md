# Design System: 企业 AI 空间（商业级桌面工作台）

**Skill:** taste-design + design-md
**Platform:** Flutter Windows 桌面工作台（商业生产力软件）

---

## Configuration

| Dial | Level | Rationale |
|------|-------|-----------|
| **Creativity** | `4` | 商业级克制美感：建筑感留白、精雕微交互与精密细节，不做花哨实验 |
| **Density** | `7` | 桌面生产力高信息密度：目录与时间线紧凑利落，文档正文区舒展易读 |
| **Variance** | `3` | 稳定多栏工作台，空间角色清晰可预期，支持面板折叠专注写作 |
| **Motion Intent** | `3` | 克制而精准的悬停/焦点/按压微反馈，120–180ms cubic 缓动 |

---

## 1. Visual Theme & Atmosphere

**精密建筑感浅色工作台（Precision Architectural Light）**。如同一款一线商业桌面知识工程产品（Linear × Craft × Cursor 的冷静浅色体系）：用冷矿石灰阶区分功能纵深，以纯白纸面锁定阅读与写作主焦点，用 `1px` 发丝线建立秩序，拒绝廉价高饱和蓝、重阴影卡片墙与移动端分组表单套路。

---

## 2. Color Palette & Roles

- **Chrome White** (`#FCFCFD`) — 顶栏与工具栏表面
- **Workspace Canvas** (`#F4F6F8`) — 应用底层画布与设置背景
- **Files Rail** (`#F1F3F6`) — 左知识库导航轨（最深一层，静默退后）
- **Outline Rail** (`#F6F8FA`) — 文档标题大纲轨（过渡层）
- **Assistant Rail** (`#F8F9FB`) — 右工作助理协作坞
- **Paper White** (`#FFFFFF`) — 文档正文唯一最高亮度主焦点区
- **Ink Obsidian** (`#111827`) — 主标题与正文（禁止 `#000000`）
- **Ink Slate** (`#475467`) — 次级文案、工具图标、栏标题
- **Ink Faint** (`#667085`) — 元数据、占位符、辅助说明
- **Rule Line** (`#E4E7EC`) — 1px 结构发丝线
- **Rule Strong** (`#D0D5DD`) — 控件描边、输入框边框
- **Studio Sapphire** (`#2457C5`) — **唯一强调色**（饱和度 < 80%）：选中指示、焦点环、主 CTA
- **Sapphire Hover** (`#1D47A6`) — 主 CTA 悬停态
- **Sapphire Soft** (`#EEF4FF`) — 选中底色、轻提示底
- **Sapphire Border** (`#C7D9FC`) — 选中标签或上下文胶囊描边
- **Signal Green** (`#0E9F6E`) / **Green Soft** (`#ECFDF5`) — 运行时就绪 / 文件变更
- **Caution Amber** (`#D97706`) / **Amber Soft** (`#FFFBEB`) — 未保存 / 需配置工程
- **Alert Red** (`#DC2626`) / **Red Soft** (`#FEF2F2`) — 错误与失败告警

### Banned Colors
- 消费级 iOS 亮蓝 `#007AFF` 与 `#EBEBF0`/`#F2F2F7` 移动端灰阶
- 纯黑 `#000000`
- 紫红霓虹 AI 渐变、外发光阴影
- 第二品牌强调色

---

## 3. Typography Rules

- **UI / Body:** `Segoe UI` + `Microsoft YaHei UI`
- **Mono:** `Consolas` + `Cascadia Code` — 命令、路径、模型标识、计数徽章
- **Scale:** 顶栏品牌 `13.5px` 半粗；栏标题 `14px` 半粗；小标题标签 `11px` 半粗；树与时间线 `13px`；正文 `15–16px`，行高 `1.7`，最大阅读栏宽 `780px`
- **Banned:** `Inter`、通用衬线体、emoji、`LABEL // YEAR` 套路

---

## 4. Component Stylings

* **Buttons:** 扁平精炼。主 CTA = Studio Sapphire 填色白字（圆角 `8px`），无外发光；次按钮 = 白底 + `1px #D0D5DD` 描边；工具图标按钮 = `28×28`（圆角 `6px`），hover 仅极淡底色。
* **Inputs:** 标签置于输入框上方；白底 + `1px #D0D5DD` 描边，焦点 `1.5px #2457C5`；圆角 `8px`。
* **Lists / Tree:** 固定行高 `30px`；左展开箭头；选中项使用 `Sapphire Soft` 底 + 左侧 `2.5px` 强调条；支持客户端实时筛选。
* **Chat / Timeline:** 用户消息采用克制的 Sapphire 气泡；助理输出采用无重边框的阅读级文本块；命令与文件变更采用等宽字体工具检查块；思考过程使用轻量自定义折叠块。
* **Settings & Dialogs:** 桌面端两栏/分栏设置工作区（顶部固定操作栏，非 iOS 全屏居中列表）；弹窗顶部带标题与关闭按钮，右下角对齐取消与确认按钮。
* **Empty States:** 建筑感图标徽章 + 明确单句指引 + 可直接点击的主操作按钮。

---

## 5. Layout Principles

四级光学纵深工作台（支持左右侧栏折叠进入专注模式）：

```text
┌──────────────────────────────────────────────────────────────┐
│ [Logo] 企业 AI 空间  [折叠左栏] │ 文档 / 知识库 / 工程 │ 状态 [折叠右栏] [设置] │
├────────────┬──────────┬────────────────────────┬─────────────┤
│ 知识库轨    │ 标题大纲  │ 文档工作区（主焦点白纸） │ 工作助理     │
│ #F1F3F6    │ #F6F8FA  │ #FFFFFF (max 780px)    │ #F8F9FB     │
└────────────┴──────────┴────────────────────────┴─────────────┘
```
