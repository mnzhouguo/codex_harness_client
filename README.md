# 企业 AI 空间 · 客户端

独立客户端仓库。Flutter Windows 工作台通过 **JSON-RPC** 对话，可切换：

- **Codex CLI**：拉起 `codex app-server --stdio`
- **自研 NAR**：进程内 JSON-RPC 门面（底层 FFI 加载 `agent_runtime.dll`）

## 目录

| 路径 | 说明 |
|------|------|
| [`mvp_chat/`](./mvp_chat/) | Flutter Windows 工作台实现 |
| [`docs/`](./docs/) | 本地存储、界面设计等产品文档 |
| [`runtime/codex-home/`](./runtime/codex-home/) | 二次开发专用 `CODEX_HOME`（与官方 `~/.codex` 隔离） |
| [`AGENTS.md`](./AGENTS.md) | 工程规范 |

## 运行

```powershell
cd mvp_chat
flutter pub get
flutter run -d windows
```

本机 Flutter 常用路径：`D:\devtools\flutter\bin\flutter.bat`。

## Codex（自编译，非本机安装）

Codex 来自旁路仓库 [`codex_harness`](../codex_harness) 的 cargo 构建产物，**不**使用本机 PATH / 官方安装版。

1. 在 `codex_harness/codex-rs` 编译出 `target/debug/codex.exe`（或 `release`）
2. 客户端默认探测该路径；设置页也可手动指定
3. 使用本仓库 `runtime/codex-home` 作为 `CODEX_HOME`（与官方 `~/.codex` 隔离）
4. 在 `runtime/codex-home/config.toml` 配置 `model` / `model_provider`；Talkweb 网关示例使用 `env_key = "NAR_API_KEY"`
5. 对话面板切换到 **Codex CLI**

## 自研 NAR

- 设置页配置 `agent_runtime.dll`、Base URL、API Key、Model
- 开发默认 DLL：`D:\code\native-agent-runtime\build\tdd\src\Release\agent_runtime.dll`
- 也可通过 `NAR_API_KEY` / `NAR_BASE_URL` / `NAR_MODEL` 注入

## 开发约定

- 遵循根目录 [`AGENTS.md`](./AGENTS.md)：极简、改完即清理、验证后再交付。
