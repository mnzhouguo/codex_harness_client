# 领域文档：Agent 运行时与对话引擎

> **地位**：本文件是 Agent / 对话 / 运行时相关工作的**事实来源（source of truth）**。  
> 改对话、Codex、NAR、JSON-RPC、进程托管、路径探测前，必须先读本文；信息以本文为准，禁止凭记忆编造「本机安装了 Codex」等错误前提。

配套细文：

- [进程生命周期与app-server托管.md](./进程生命周期与app-server托管.md)
- [本地存储与目录设计.md](./本地存储与目录设计.md)
- [工作台界面设计.md](./工作台界面设计.md)

---

## 1. 产品边界

| 仓库 | 角色 |
|------|------|
| `D:\code\codex_harness_client`（本仓库） | Flutter Windows 工作台：知识库、Markdown、对话 UI、进程托管、JSON-RPC 客户端 |
| `D:\code\codex_harness` | Codex CLI / `codex-rs` 源码仓；**本机对话用的 `codex.exe` 由此仓自编译**，不是官方安装包、也不是 PATH 里的系统 Codex |
| `D:\code\native-agent-runtime` | 自研 Agent 共享库（Windows: `agent_runtime.dll`） |

客户端是「企业轻办公工作台」，不是 Codex 官方 GUI。Codex 只是可切换的引擎之一。

---

## 2. 双引擎（都必须走 JSON-RPC）

对话面板可切换引擎：

| 引擎 | UI 标签 | 传输 | 后端 |
|------|---------|------|------|
| `ChatEngine.codex` | Codex CLI | 子进程 **stdio** 行分隔 JSON-RPC | `codex app-server --stdio` |
| `ChatEngine.nar` | 自研 NAR | **进程内** JSON-RPC 门面（方法名对齐 Codex 子集） | 底层 FFI → `agent_runtime.dll` |

```mermaid
flowchart LR
  UI["mvp_chat Flutter"] -->|"stdio JSON-RPC"| Codex["codex app-server"]
  UI -->|"in-process JSON-RPC"| NAR["NarJsonRpcServer"]
  NAR -->|"FFI"| DLL["agent_runtime.dll"]
```

关键约束：

- 两种对话方式都要用 JSON-RPC 形态实现；禁止把 NAR 主路径退回「UI 直接 FFI 一锤子 `run`」而丢掉 RPC 会话语义。
- Codex 与 NAR 共用 `AppServerSession` 事件消费逻辑（`item/*`、`turn/completed` 等）。
- 会话绑定 `Conversation.engine` + `threadId`；切换引擎须清空 `threadId` 并重启运行时。
- **app-server 进程重启后**，旧 `threadId` 不在新进程内存中；`startRuntime` / `stopRuntime` **必须清空所有会话的 `threadId`**，直接 `thread/start`，禁止对新进程盲目 `resume` 旧 id。
- 若仍持有 id（同进程内多轮）：发送前可 `thread/resume`；失败、`thread not found` 或 `no rollout found for thread` 时清空并 `thread/start` 重建，禁止一直复用僵死 id。
- 实现：`AdditionalContextBuilder`、`ThreadTurnCoordinator`（`mvp_chat/lib/services/`）。

---

## 3. Codex：自编译产物（强制）

### 3.1 是什么 / 不是什么

- **是**：旁路仓库 `codex_harness` 用 cargo 编出来的 `codex.exe`。
- **不是**：本机 PATH / `where codex` / WindowsApps 官方 Codex / `%USERPROFILE%\.codex` 里的安装版。

探测与默认路径**禁止**调用 `where`/`which` 找系统 `codex`。

### 3.2 默认可执行文件候选（按序）

1. `D:\code\codex_harness\codex-rs\target\debug\codex.exe`
2. `D:\code\codex_harness\codex-rs\target\release\codex.exe`
3. 相对本仓：`../codex_harness/codex-rs/target/debug/codex.exe`
4. 相对本仓：`../codex_harness/codex-rs/target/release/codex.exe`

实现：`mvp_chat/lib/services/path_defaults.dart` → `detectDefaultCodexBinaryPath()`。  
设置页可改路径；文案须写明「codex_harness 构建产物」。

### 3.3 CODEX_HOME（二次开发隔离）

- 默认：`D:\code\codex_harness_client\runtime\codex-home`
- **禁止**与官方 `%USERPROFILE%\.codex` 混用
- 启动子进程时注入环境变量 `CODEX_HOME`
- 建议同时注入 `CODEX_INTERNAL_APP_SERVER_REMOTE_CONTROL_DISABLED=1`，避免远程控制干扰本地 stdio

配置文件：`runtime/codex-home/config.toml`（model / model_provider；Talkweb 示例 `env_key = "NAR_API_KEY"`，`wire_api = "responses"`）。  
Talkweb 注意：Codex 走 `/v1/responses` 时须用该接口支持的模型（当前用 `glm-5.3`）；`glm-5.3-flash` 仅 `/v1/chat/completions` 可用，配进 responses 会报「接口地址或模型不存在」。

### 3.4 启动与协议要点

启动参数：

```text
<codex.exe> app-server --stdio
```

握手与回合（无 `jsonrpc: "2.0"` 字段的行分隔 JSON-RPC）：

1. `initialize`（`clientInfo` + `capabilities.experimentalApi: true`）
2. 客户端通知 `initialized`
3. `thread/start`：`cwd`、`approvalPolicy: never`、`sandbox: danger-full-access`，可选 `runtimeWorkspaceRoots` / `model` / `modelProvider`
4. `turn/start`：`threadId` + `input: [{type:text,...}]`，可选 `additionalContext`
5. 订阅通知：`item/agentMessage/delta`、`item/started`、`item/completed`、`item/commandExecution/outputDelta`、reasoning deltas、`turn/completed` 等
6. 服务端请求审批：`item/commandExecution/requestApproval`、`item/fileChange/requestApproval` —— 当前客户端**自动 accept**

关键实现文件：

- `mvp_chat/lib/services/runtime_supervisor.dart` — 子进程生命周期
- `mvp_chat/lib/services/json_rpc_client.dart` — 行分隔 JSON-RPC
- `mvp_chat/lib/services/app_server_session.dart` — thread/turn + 时间线映射
- `mvp_chat/lib/services/app_store.dart` — 引擎切换与发送编排

协议权威源码（勿靠猜）：`D:\code\codex_harness\codex-rs\app-server-protocol\`。

---

## 4. 自研 NAR

- DLL 默认开发路径：`D:\code\native-agent-runtime\build-core\src\Debug\agent_runtime.dll`（设置页可配）
- JSON-RPC 门面：`mvp_chat/lib/services/nar_json_rpc.dart`
- FFI 封装：`mvp_chat/lib/services/nar_runtime.dart`
- 凭证：`NAR_API_KEY` / `NAR_BASE_URL` / `NAR_MODEL`（设置页或环境变量）
- 启动 Codex 子进程时，若设置了 NAR API Key，可注入 `NAR_API_KEY` 供 `config.toml` 的 provider 使用

流式现状：NAR 底层仍是阻塞 `nar_agent_run`；门面在跑完后把 reply 分块回放为 delta，并把 `last_trace` 映射为 `commandExecution` 项。真正边跑边推需 runtime 侧事件回调（未做则勿谎称已实时流式）。

---

## 5. 对话 UI 约定

- 引擎切换：右栏标题旁芯片（Codex CLI / 自研 NAR）
- 助手消息：**Markdown 渲染**（`flutter_markdown_plus`），禁止只甩 Markdown 原文
- 时间线需展示：助手文本流、工具/命令、执行输出、文件变更、推理摘要
- **`additionalContext` 只传路径类说明**：知识库根路径 + 当前打开文件路径；禁止塞编辑器正文，禁止塞 `kb_snippet_*`（untrusted+name 经 Codex 会变成网关 `input[].name`，Talkweb 报 `invalid_parameter`）
- 需要读文件内容时由 Agent 按路径自行打开并总结
- **Windows 读中文 Markdown 必须 UTF-8**：PowerShell 默认 `Get-Content` 会按系统 ANSI/GBK 解码 UTF-8 文件，时间线里出现「乱码」。`open_document` 须提示 Agent 使用 `Get-Content -LiteralPath '...' -Encoding utf8`（或等价 UTF-8 读法），禁止默认编码读取
- 加载本地状态时须清除消息上残留的 `running=true`（异常退出遗留）
- **`additionalContext` 协议约束**：`kind: application` **禁止**带 `name`；仅 `kind: untrusted` 可带 `name`（且需匹配 `[a-z][a-z0-9_]{0,63}`）。违反会返回 JSON-RPC `-32600`：`additional context name is only supported for untrusted context`

---

## 6. Agent 执行本领域任务时的检查清单

开工前确认：

1. [ ] 已读本文；未假设「系统已安装 Codex」
2. [ ] Codex 路径指向 `codex_harness` 构建产物；`CODEX_HOME` 指向本仓 `runtime/codex-home`
3. [ ] 双引擎仍保持 JSON-RPC；不恢复「仅 FFI」为 Codex/NAR 主路径并存的旧方案
4. [ ] 协议字段以 `app-server-protocol` 为准；不确定时读源码或做 stdio 冒烟，不编造 method 名
5. [ ] 改完清理死代码；旧方案删除，禁止双路径残留
6. [ ] 验证：至少 `flutter analyze`（无 error）+ 相关测试；触及运行时则尽量做 initialize/thread/turn 冒烟

---

## 7. 变更规则

- 更新路径、引擎形态、协议约束时：**先改本文**，再改代码与其它 docs，避免文档分叉。
- 与本文冲突的旧描述以本文为准并立即修正其它文档。
