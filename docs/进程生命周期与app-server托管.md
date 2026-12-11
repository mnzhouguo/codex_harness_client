# 运行时接入

> Flutter 工作台可在 UI 中切换 **Codex CLI** 与 **自研 NAR**。  
> **完整领域约定**见 [领域-Agent运行时与对话引擎.md](./领域-Agent运行时与对话引擎.md)（以领域文档为准）。

## 形态

```mermaid
flowchart LR
  UI["mvp_chat Flutter"] -->|"stdio JSON-RPC"| Codex["codex app-server"]
  UI -->|"直接 FFI"| DLL["agent_runtime.dll"]
```

1. **Codex**：父进程拉起 `codex app-server --stdio`，注入 `CODEX_HOME`，握手 `initialize` → `initialized`，再 `thread/start` / `turn/start`，订阅 `item/*` / `turn/completed` 流式更新时间线。
2. **NAR**：不启子进程、不经 JSON-RPC；`startRuntime` 只校验 DLL/凭证；发送时 `NarRuntime.executeAsync`，回填助手文本与 trace 工具卡。
3. 应用退出时停止 Codex 子进程 / 关闭会话。

## 审批（仅 Codex）

客户端在只读沙箱内运行回合并拒绝引擎提权。文档写入由聊天中的逐项确认触发。
