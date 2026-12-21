# 企业 AI 空间 · 客户端

独立客户端仓库。新实现为 Electron Windows 工作台 `pc_client/`，通过 **JSON-RPC** 对话，引擎为本阶段唯一的 **Codex CLI**（拉起自编译 `codex app-server --stdio`）。

`mvp_chat/` 本阶段保留，作为旧工程与 UI 对照，不删除。

## 目录

| 路径 | 说明 |
|------|------|
| [`pc_client/`](./pc_client/) | Electron + React 工作台实现 |
| [`mvp_chat/`](./mvp_chat/) | 旧 Flutter 工程（本阶段保留对照） |
| [`docs/`](./docs/) | 本地存储、界面设计等产品文档 |
| [`packaging/windows/`](./packaging/windows/) | Windows 安装包 |
| [`runtime/codex-home/`](./runtime/codex-home/) | 二次开发专用 `CODEX_HOME`（与官方 `~/.codex` 隔离） |
| [`AGENTS.md`](./AGENTS.md) | 工程规范 |

## 运行

```powershell
cd pc_client
npm install
npm run dev
```

## Codex（自编译，非本机安装）

Codex 来自旁路仓库 [`codex_harness`](../codex_harness) 的 cargo 构建产物，**不**使用本机 PATH / 官方安装版。

1. 在 `codex_harness/codex-rs` 编译出 `target/debug/codex.exe`（或 `release`）
2. 客户端默认探测该路径；设置页也可手动指定
3. 使用本仓库 `runtime/codex-home` 作为 `CODEX_HOME`（与官方 `~/.codex` 隔离）
4. 在 `runtime/codex-home/config.toml` 配置 `model` / `model_provider`

## Windows 安装包

```powershell
powershell -ExecutionPolicy Bypass -File packaging/windows/build_installer.ps1
```

产物：`dist/windows/企业AI空间-Setup-<version>.exe`（内含自编译 `engine\codex.exe` + `runtime\codex-home`）。细则见 [`packaging/windows/README.md`](./packaging/windows/README.md)。

## 开发约定

- 遵循根目录 [`AGENTS.md`](./AGENTS.md)：极简、改完即清理、验证后再交付。
- 技术栈与分层见 [`docs/技术与架构选型.md`](./docs/技术与架构选型.md)。
