# 运行时接入（JSON-RPC）

> Flutter 工作台通过 **JSON-RPC** 对话；可在 UI 中切换 **Codex CLI** 与 **自研 NAR**。  
> **完整领域约定**见 [领域-Agent运行时与对话引擎.md](./领域-Agent运行时与对话引擎.md)（以领域文档为准）。

## 形态

```mermaid
flowchart LR
  UI["mvp_chat Flutter"] -->|"stdio JSON-RPC"| Codex["codex app-server"]
  UI -->|"in-process JSON-RPC"| NAR["NarJsonRpcServer"]
  NAR -->|"FFI"| DLL["agent_runtime.dll"]
```

1. **Codex**：父进程拉起 `codex app-server --stdio`，注入 `CODEX_HOME`，握手 `initialize` → `initialized`，再 `thread/start` / `turn/start`，订阅 `item/*` / `turn/completed` 流式更新时间线。
2. **NAR**：进程内 JSON-RPC 门面，方法名与 Codex 子集对齐；底层仍走 FFI `nar_agent_run`，并把 trace 映射为 `item/commandExecution` 通知。
3. 应用退出时停止子进程 / 关闭会话。

## 审批

当前客户端对 `item/commandExecution/requestApproval` 与 `item/fileChange/requestApproval` **自动 accept**（配合 `approvalPolicy: never` + `sandbox: danger-full-access`）。
