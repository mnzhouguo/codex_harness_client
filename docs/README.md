# 客户端设计文档

本仓库为**独立客户端**（原 `codex_harness/clients`）。与 `codex-rs` 运行时仓库分工：此处只描述端侧产品与实现约定。

| 文档 | 内容 |
|------|------|
| [**领域-Agent运行时与对话引擎.md**](./领域-Agent运行时与对话引擎.md) | **领域事实来源**：双引擎 JSON-RPC、自编译 Codex、路径与协议约定（Agent 必读） |
| [本地存储与目录设计.md](./本地存储与目录设计.md) | 本机两进程、stdio、知识库 / 工程 / 记忆 / Codex Home |
| [进程生命周期与app-server托管.md](./进程生命周期与app-server托管.md) | JSON-RPC 双引擎与进程托管摘要 |
| [工作台界面设计.md](./工作台界面设计.md) | 文档工作台布局与视觉规范 |

实现工程见：[`../mvp_chat/`](../mvp_chat/)。

## 开发约定

改 UI / 功能后须 **编译并启动** Windows Debug，直接预览最终效果；规则见仓库 `.cursor/rules/clients-preview.mdc`。
