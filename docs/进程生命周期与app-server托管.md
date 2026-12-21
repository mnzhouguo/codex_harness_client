# 运行时接入

> `pc_client` Electron 工作台本阶段以 **Codex CLI** 为引擎。`mvp_chat/` 本阶段保留作对照。  
> **完整领域约定**见 [领域-Agent运行时与对话引擎.md](./领域-Agent运行时与对话引擎.md)（以领域文档为准）。

## 形态

```mermaid
flowchart LR
  UI["pc_client Electron"] -->|"stdio JSON-RPC"| Codex["codex app-server"]
```

1. **Codex**：父进程拉起 `codex app-server --stdio`，注入 `CODEX_HOME`，握手 `initialize` → `initialized`，再 `thread/start` / `turn/start`，订阅 `item/*` / `turn/completed` 流式更新时间线。
2. 应用退出或关窗时停止 Codex 子进程 / 关闭会话，并等待子进程退出。

## 审批

客户端在只读沙箱内运行回合并拒绝引擎提权。文档写入由聊天中的逐项确认触发。
