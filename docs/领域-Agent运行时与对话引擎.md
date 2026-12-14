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

## 2. 双引擎

对话面板可切换引擎：

| 引擎 | UI 标签 | 传输 | 后端 |
|------|---------|------|------|
| `ChatEngine.codex` | Codex CLI | 子进程 **stdio** 行分隔 JSON-RPC | `codex app-server --stdio` |
| `ChatEngine.nar` | 自研 NAR | **直接 FFI 调用**（无 JSON-RPC 门面） | `NarRuntime.executeAsync` → `agent_runtime.dll` |

```mermaid
flowchart LR
  UI["mvp_chat Flutter"] -->|"stdio JSON-RPC"| Codex["codex app-server"]
  UI -->|"直接 FFI"| DLL["agent_runtime.dll"]
```

关键约束：

- **Codex** 必须走 JSON-RPC（`AppServerSession` + `ThreadTurnCoordinator`）。
- **NAR** 走直接调用：发送时拼好 prompt（含知识库路径，以及当前打开文档的路径和编辑器正文），在后台 isolate 调 `NarRuntime.executeAsync`；把 reply 写入助手气泡，把 `last_trace` 映射为时间线 `command` 项。禁止再引入 `NarJsonRpcServer` 双路径。
- 会话绑定 `Conversation.engine` +（仅 Codex）`threadId`；切换引擎须清空 `threadId` 并重启/重置运行时状态。
- **Codex app-server 进程重启后**，旧 `threadId` 不在新进程内存中；`startRuntime` / `stopRuntime` **必须清空所有会话的 `threadId`**，直接 `thread/start`，禁止对新进程盲目 `resume` 旧 id。
- 若仍持有 id（同进程内多轮）：发送前可 `thread/resume`；失败、`thread not found` 或 `no rollout found for thread` 时清空并 `thread/start` 重建，禁止一直复用僵死 id。
- 实现：`AdditionalContextBuilder`、`ThreadTurnCoordinator`（Codex）；`NarRuntime`（NAR）。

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

Codex 默认模型为 `gpt-6.3-astra`，在 `runtime/codex-home/config.toml` 中配置。Talkweb 使用 `wire_api = "responses"`，实际可用性取决于网关和账号权限。客户端未指定模型时沿用该默认值，显式选择的模型优先。
Codex 使用 Talkweb 时，输入框下方显示其 provider 的模型目录，仅列出支持 Responses 的模型。所选 ID 在 `thread/start` 和 `turn/start` 中传入，因此已有对话也可切换模型。NAR 独立保存所选的 Chat Completions 模型。

### 3.4 启动与协议要点

启动参数：

```text
<codex.exe> app-server --stdio
```

握手与回合（无 `jsonrpc: "2.0"` 字段的行分隔 JSON-RPC）：

1. `initialize`（`clientInfo` + `capabilities.experimentalApi: true`）
2. 客户端通知 `initialized`
3. `thread/start`、`thread/resume` 和每轮 `turn/start` 使用只读沙箱并禁止提权，可选 `runtimeWorkspaceRoots` / `model` / `modelProvider`。
4. `turn/start`：`threadId` + `input: [{type:text,...}]`，可选 `additionalContext`
5. 订阅通知：`item/agentMessage/delta`、`item/started`、`item/completed`、`item/commandExecution/outputDelta`、reasoning deltas、`turn/completed` 等
6. 客户端拒绝 Codex 额外请求的命令执行和文件修改权限。Windows 自编译的 Codex 进程使用未打包运行时模式（`CODEX_WINDOWS_REGISTERED_CORE=0`）。

关键实现文件：

- `mvp_chat/lib/services/runtime_supervisor.dart` — 子进程生命周期
- `mvp_chat/lib/services/json_rpc_client.dart` — 行分隔 JSON-RPC
- `mvp_chat/lib/services/app_server_session.dart` — thread/turn + 时间线映射
- `mvp_chat/lib/services/app_store.dart` — 引擎切换与发送编排

协议权威源码（勿靠猜）：`D:\code\codex_harness\codex-rs\app-server-protocol\`。

---

## 4. 自研 NAR（直接调用）

- DLL 默认开发路径：`D:\code\native-agent-runtime\build\tdd\src\Release\agent_runtime.dll`（设置页可配；优先用本机最新构建产物）
- FFI 封装：`mvp_chat/lib/services/nar_runtime.dart`（`executeAsync` / `probeAsync`）
- Flutter 从 `assets/prompts/assistant.txt` 读取系统提示词。探测使用 `nar_agent_create_with_prompt`，发送时用 `nar_agent_open_session` 打开当前对话目录。提示词与本轮用户消息分开传递。旧 C 入口可通过进程环境变量 `NAR_SYSTEM_PROMPT` 指定提示词，否则读取运行库随附的默认模板。原生默认角色和上下文摘要模板放在运行库旁的 `prompts/`，支持用 `NAR_PROMPT_DIR` 指定目录。
- Talkweb 模型目录由配置的服务地址 `GET /models` 实时获取，模型 ID 随选择持久化并用于后续请求。
- 编排：`AppStore.sendUserMessage` 在 NAR 模式直接调用 `NarRuntime.executeAsync`。
- NAR 的技术错误保留在诊断接口及会话日志中。DLL 通过 `nar_user_error_message` 将诊断转换为用户提示，Flutter 用同一接口处理当前和旧版保存的模型服务错误。错误说明由本地规则产生。
- NAR 当前每轮最多向模型请求 16 次。普通附件阅读请求在取得各文件的可读片段后即可答复；达到上限时客户端保留 DLL 已返回的工具记录，在对话内可展开查看输出。
- Windows 上 NAR Bash 默认经自编译 Codex 运行在只读沙箱内。临时以本机用户权限调试时，在 `flutter run -d windows` 后加 `--dart-define=NAR_USE_SYSTEM_BASH=true`，由 NAR 直接选择 Git Bash。常规启动恢复沙箱。直接启动 Bash 时，文件访问权限与客户端相同，改稿仍按提示词生成确认提案。
- Bash 工具在返回结果前将标准输出与错误输出规范化为 UTF-8。Windows 按行保留合法 UTF-8，对其他行尝试当前系统代码页，确保中文计算结果可写入 JSON 日志并传入下一轮。
- 客户端使用 Conversation.id 定位本地应用数据中的 `nar-sessions/<id>/context.json`。连续发送复用活跃句柄，切换或重启后从该对话的独立快照恢复。引擎保存原生消息、工具调用和对应结果，使用当前外部系统提示词。旧对话首次进入时补入客户端已保存的历史，后续只传本轮输入。运行日志也在该对话目录内。
- 凭证：`NAR_API_KEY` / `NAR_BASE_URL` / `NAR_MODEL`（设置页或环境变量）；模型须为 NAR/Talkweb 可用模型（如 `glm-5.3`），不要把仅 Codex 可用的模型写进 `narModel`
- 启动 Codex 子进程时，若设置了 NAR API Key，可注入 `NAR_API_KEY` 供 `config.toml` 的 provider 使用

NAR 在后台 isolate 执行阻塞的 `nar_agent_run`。支持 `nar_agent_set_tool_activity_callback` 的 DLL 在 Bash 开始和返回时通知客户端。开始时在本轮回复前记录调用，返回时更新该条状态。连续调用默认合并为一行，整轮结束后从 trace 填入具体命令和输出。旧 DLL 直接从 trace 恢复记录。Codex 使用条目通知和正文增量更新状态。

---

## 5. 对话 UI 约定

- 编辑器提供事实核验、扩写、语法打磨入口。选择团队知识库或同步当前 Agent 时，客户端安装该 Agent 全部已发布的 `SKILL.md`，包括自定义 Skill。选区运行前重新读取发布列表，以云端版本为准。Codex 将本轮 Skill 的版本目录注册为 extra root，核对发现结果后通过 `turn/start` 的 Skill 输入调用。NAR 通过直接 FFI 路径接收本轮 Skill 内容。每次运行绑定当前编辑器全文和选区，用户确认提案后按云端文档版本保存。
- 云端在 Agent 档案管理 MCP 连接器，并部署 DuckDuckGo 搜索 MCP。Codex 通过当前 Agent 的 Streamable HTTP 网关发现工具，NAR 在每轮运行前通过 `nar_agent_configure_mcp(agent, base_url, workspace_id, agent_id)` 加载同一 Agent 的云端工具。事实核验以当轮搜索调用返回的来源为依据。连接器停用、工具错误和没有可追溯结果时，客户端提示核验未完成。

- 发起新一轮时定位到最新消息。用户上滚查看历史后，后续回复更新保留手动滚动控制。
- 聊天附件在发送前列于输入框上方。发送时将原文件异步复制到工程目录下按对话隔离的 `.chat-attachments` 附录，保留原格式。当前和历史附件的名称、路径通过 `additionalContext.chat_attachments` 传给两个引擎，由 Agent 使用只读工具按需读取。显式选择的文件夹沿用目录引用。右侧编辑器仍有独立的正文和选区上下文。

- 引擎切换：工作台输入框底部菜单（Codex CLI / 自研 NAR）
- 助手消息：**Markdown 渲染**（`flutter_markdown_plus`），禁止只甩 Markdown 原文
- 每轮成功结束时，助手名称下显示从创建本轮回复到引擎完成的耗时，例如“已完成 1m12s”。耗时随消息保存。失败、中断及缺少耗时的旧消息不显示完成标记。
- 时间线需展示：助手文本流、工具/命令、执行输出、文件变更、推理摘要
- **打开文档后，每一轮都带上这篇文档的当前正文**。正文用编辑器缓冲（含未保存修改），放在 `additionalContext.open_document` 的 `value` 里，同时带上文件路径。Agent 直接依据这段正文回答和修改，不要再为了「了解内容」去读盘。
- **禁止**把正文放进带 `name` 的 `untrusted` 项，禁止塞 `kb_snippet_*`（untrusted+name 经 Codex 会变成网关 `input[].name`，Talkweb 报 `invalid_parameter`）
- 知识库只传库名和根路径，禁止用知识库路径顶替工程 cwd
- 对话改稿由模型输出逐项提案，客户端绑定本轮打开的文件和原文，在聊天中展示位置、原文和新文。只有用户点击当项确认且版本匹配时才写入，取消和过期提案不写盘。右侧编辑器同步并定位本次修改。
- “把这段压缩到 30 字”等直接改稿请求在本轮返回可确认的提案。“这段怎么压缩”“先给建议”等咨询以聊天正文回答。规范提案使用 `document-edit` 围栏；对明确改稿请求，客户端也识别普通 JSON 围栏、无标签围栏或整条 JSON 对象中的同结构提案，继续执行原文和选区校验。
- 用户在文档中选中文字后，转到聊天输入框时保留选区高亮。发送时客户端将该版本的 Markdown 选区作为本轮上下文交给两个引擎，提案只允许匹配该范围内的原文。切换文档、对话、编辑正文或手动取消引用时清除选区。
- 加载本地状态时须清除消息上残留的 `running=true`（异常退出遗留）
- **`additionalContext` 协议约束**：`kind: application` **禁止**带 `name`；仅 `kind: untrusted` 可带 `name`（且需匹配 `[a-z][a-z0-9_]{0,63}`）。违反会返回 JSON-RPC `-32600`：`additional context name is only supported for untrusted context`

---

## 6. Agent 执行本领域任务时的检查清单

开工前确认：

1. [ ] 已读本文；未假设「系统已安装 Codex」
2. [ ] Codex 路径指向 `codex_harness` 构建产物；`CODEX_HOME` 指向本仓 `runtime/codex-home`
3. [ ] Codex 走 JSON-RPC；NAR 走直接 FFI；禁止为 NAR 再加 JSON-RPC 门面双路径
4. [ ] 协议字段以 `app-server-protocol` 为准；不确定时读源码或做 stdio 冒烟，不编造 method 名
5. [ ] 改完清理死代码；旧方案删除，禁止双路径残留
6. [ ] 验证：默认用已打开的 `flutter run` 窗口热重载后目视/点按确认；**不**默认跑 `flutter analyze` / `flutter test`。仅当用户点名，或窗口无法覆盖的协议问题时，再做定点冒烟（initialize/thread/turn）

---

## 7. 变更规则

- 更新路径、引擎形态、协议约束时：**先改本文**，再改代码与其它 docs，避免文档分叉。
- 与本文冲突的旧描述以本文为准并立即修正其它文档。

## 8. 项目任务执行边界

项目任务通过独立的 /api/work 同步。后台节点只运行客户端内置、显式授权的结构化处理器，输入为版本化的项目资料与已验收前序成果，不解释云端命令、路径或脚本，不复用前台会话。政策任务按已发布 Skill 版本检查证据，缺少资料时转人工。交互追问仍走既有对话引擎。详见 [项目与任务](项目与任务.md)。
