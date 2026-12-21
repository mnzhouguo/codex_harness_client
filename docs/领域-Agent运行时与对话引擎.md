# 领域文档：对话 · 运行环境 · 引擎

> **地位**：本文件是**对话 / 运行环境 / 引擎**相关工作的**事实来源（source of truth）**。  
> 改对话、环境加载、Codex、JSON-RPC、进程托管、路径探测前，必须先读本文；信息以本文为准，禁止凭记忆编造「本机安装了 Codex」等错误前提。
> **本阶段领域叙述以 Codex 为唯一引擎**，不混入其它引擎实现细节。

配套细文：

- [对话运行环境与能力装配设计.md](./对话运行环境与能力装配设计.md) — 云端能力到 Codex 对话的装配流程
- [本地存储与目录设计.md](./本地存储与目录设计.md) — 能力缓存与对话记录落盘
- [进程生命周期与app-server托管.md](./进程生命周期与app-server托管.md) — 引擎进程托管
- [工作台界面设计.md](./工作台界面设计.md) — UI 布局
- [项目与任务.md](./项目与任务.md) — **外围**经营协同（非对话内核）

---

## 0. 领域语言（强制统一）

下文与代码、UI 文案须使用同一套词，禁止混用导致「Agent / 引擎 / 对话」互相顶替。

| 术语 | 英文/代码倾向 | 是什么 | 不是什么 |
|------|---------------|--------|----------|
| **对话** | Conversation | 一次连续的人机交互单元：绑定环境、承载消息时间线、拥有本地记录 | 不是项目、不是任务单 |
| **运行环境** | ConversationEnvironment（目标模型） | 该对话开跑前要装上的一套能力与上下文：档案、提示词、Skill/专家、知识库、MCP、cwd、引擎、模型提供商 | 不是全局唯一「当前设置」偷换所有对话 |
| **能力** | Capability | 可发布、可同步、可被引擎加载的配置物：系统提示词、Skill、专家、MCP 等 | 不是运行日志 |
| **档案** | Agent Profile（云端） | 云端上的能力发布单元与知识库归属；对话通过环境引用某个档案 | **不是**本机 `codex.exe`；口语勿再把引擎叫成 Agent |
| **引擎** | Engine / Codex | 本阶段即 **Codex CLI**（`app-server`）；按对话环境加载能力并跑 Loop | 不是能力真源；不是项目调度器 |
| **能力缓存** | Local capability cache | 端侧从云端同步下来的可加载副本（如 `APP_ROOT/skills`） | 不是会话账本 |
| **对话记录** | Conversation record / ledger | 该对话运行产物：UI 消息投影、Codex rollout/sqlite、附件副本 | 不是云端能力定义 |
| **工作目录** | cwd / workDirectory | 该对话环境中的默认可写工程树 | 不是知识库根，不是 CODEX_HOME |
| **分组** | 新建任务时选择的工作目录分组 | 每个分组对应一个本地工作目录。新建任务可选择之前的分组、新建分组，或选择本地文件夹作为分组 | 不是侧栏「分支」里的云端项目 |
| **知识库** | Knowledge base | 可检索/可编辑的文档集（多属某档案）；经环境挂到对话 | 不是 cwd |
| **项目 / 任务** | Project / Task（`/api/work`） | **外围**经营协同：目标、领取、验收、资产；可引用能力 ID，但不构成对话内核 | 不替代对话；不复用前台 thread |

**一句话**：内核只做三件事——**对话**、**该对话的运行环境**、**该对话的记录**。档案在云端供环境引用；引擎只负责执行；项目任务在外围。

---

## 1. 整体架构（文件存储视角 · 仅 Codex）

> 只看「文件落在哪」。细则见 [本地存储与目录设计.md](./本地存储与目录设计.md)。

```mermaid
flowchart TB
  subgraph Cloud["云端"]
    CloudCaps["档案已发布能力 / 知识库正文"]
  end

  subgraph AppRoot["客户端应用数据根 APP_ROOT"]
    State["mvp_chat_state_v2.json<br/>对话列表 · 环境指针 · Key"]
    Skills["skills/…/SKILL.md<br/>能力缓存"]
    WorkId["work-*.json 等<br/>外围"]
  end

  subgraph CodexHome["CODEX_HOME"]
    Cfg["config.toml"]
    Rollout["sessions/**/rollout-*.jsonl<br/>Thread 真源"]
    Sqlite["*.sqlite<br/>Thread/Turn/Item 索引"]
    SysSkill["skills/.system<br/>引擎自带"]
  end

  subgraph Cwd["工作目录 cwd"]
    Proj["工程源码 / 文档"]
    Attach[".chat-attachments/{对话id}/"]
  end

  CloudCaps -->|"同步"| Skills
  State -.->|"threadId 等指针"| Rollout
  Skills -.->|"extraRoots 加载"| CodexHome
  Rollout --- Sqlite
  Cwd -->|"thread/start.cwd"| CodexHome
```

| 位置 | 存什么 |
|------|--------|
| 云端 | 能力与知识库真源 |
| **APP_ROOT** | UI/对话状态、Skill 缓存、外围 |
| **CODEX_HOME** | Codex 配置 + Thread 账本（rollout 真源 + sqlite 投影） |
| **工作目录 cwd** | 引擎默认干活与改文件的地方；聊天附件 |

> `APP_ROOT` = 客户端应用数据根；Windows 实现路径为 `%LOCALAPPDATA%\<产品目录>\`（实现细节，勿当领域概念名）。

### 1.1 内核原则（强制）

0. **尽可能保留 Codex 引擎的核心能力**：端侧是编排壳与企业能力注入层，**不是**再造一套对抗 Codex 的对话内核。沿用 `app-server` JSON-RPC、`thread`/`turn`、`CODEX_HOME`（config / `sessions` rollout / sqlite）、沙箱与审批、`skills`（`.system` + `extraRoots`）、MCP、`wire_api=responses` 等。禁止旁路复制 thread 历史真源、自研第二套工具循环、或掏空 Codex 只当无状态 HTTP 代理。
1. **对话是一等公民**：新建对话时选定（或默认）一套**运行环境**；之后该对话只使用自己的环境，不与其它对话串用。新建任务的输入框下方提供「选择分组」：可搜索并选择之前的分组，可新建分组，也可选择本地文件夹作为分组。选定或创建分组后，当前工作目录以及这个新任务的 `cwd` 改为该分组的工作目录。新建分组会在所选保存位置下创建以分组名命名的目录。已有消息的对话保留自己的 `cwd`。右侧文件栏默认关闭。新建对话、切换对话，以及新对话开始发送消息后，都不自动打开右侧文件栏。只有用户主动打开时才显示：点击对话中的文件、点击对话标题栏的「交付」、通过「视图」菜单显示交付区，或打开资料库。收起后保持关闭，直到再次主动打开。
2. **环境可动态换装**：不同对话可加载不同档案与能力组合；切换对话 = 按该对话环境加载缓存（缺则先同步），再交给 Codex 按原生协议开跑。
3. **能力真源在云、加载走本地缓存**：提示词 / Skill / 专家 / MCP 等由**档案**发布；端侧同步到能力缓存后，经 Codex 原生机制加载（如 `developerInstructions`、`skills/extraRoots`、MCP 网关），不以「每次裸打云端读正文」为主路径；禁止端侧长期手写死另一套业务能力。
4. **引擎侧记录以 Codex 账本为准**：thread 轨迹真源是 `CODEX_HOME/sessions/**/rollout-*.jsonl`（sqlite 为索引/投影）；客户端 UI 时间线是投影与交互态，须能绑定/恢复 `threadId`，禁止另起炉灶当唯一真源。附件与工程改动仍落 cwd。
5. **项目与任务是外围**：不进入对话内核模型；交互追问若需要智能体，仍**开/用对话**走 Codex，而不是把任务单当成 Conversation。
6. **端侧落盘分桶**（能力缓存 / 对话相关状态 / 应用状态 / CODEX_HOME / 外围）：见 [本地存储与目录设计.md](./本地存储与目录设计.md) §2.1；**CODEX_HOME 保持 Codex 原生布局与语义**，客户端只同步必要 config / 注入环境变量，不私自改引擎库表结构。

### 1.2 仓库边界（实现载体）

| 仓库 | 角色 |
|------|------|
| `D:\code\codex_harness_client`（本仓库） | 新实现为 Electron 工作台 `pc_client/`：对话 UI、**运行环境编排**、能力同步、托管自编译 Codex。`mvp_chat/` 本阶段保留，作为旧工程与 UI 对照，不删除 |
| `D:\code\codex_harness` | Codex CLI 源码仓；本机用的 `codex.exe` **由此自编译**，不是 PATH/官方安装版；**引擎核心能力所在** |

客户端是「企业轻办公工作台」，不是 Codex 官方 GUI；**最大化复用 Codex，而不是替换引擎。** 档案在云端；**引擎 = Codex**。

### 1.3 现状差距（实现须朝此收敛，不得写成已完成）

- `Conversation` 今日仅持久化 `engine` + `threadId`；档案 / 知识库 / 提供商 / 提示词仍偏全局 `AppStore`——环境换装未落地。
- 系统提示词：无专家时不传 `developerInstructions`（Codex 原生）；有专家时用云端档案 `systemPrompt` + 极薄 `protocol.txt`。旧 `assistant.txt` 办公人设已废止。
- 专家多为项目字段对 Skill 的引用，尚未统一为「对话环境 → Codex extraRoots / 输入」可加载能力（驱动适配专家包路径已通）。
- UI 消息与 Codex rollout **双写且弱绑定**：进程重启清空 `threadId` 后未稳定走 resume/rollout 对齐，存在「客户端自建真源」倾向，违背「保留 Codex 核心能力」方针。
- 项目工作台底部复用同一套发送入口，属于**外围 UI 挂载内核对话能力**，须保持「项目 ≠ 对话」。

目标：在**不削弱 Codex thread/rollout/skills/MCP/沙箱**的前提下，补齐会话级**运行环境**快照与云端能力同步注入。

---

## 2. 引擎：Codex（本阶段唯一）

Electron 壳（`pc_client/`）通过子进程托管自编译 Codex：

| 项 | 约定 |
|----|------|
| UI 标签 | Codex CLI |
| 传输 | 子进程 **stdio** 行分隔 JSON-RPC |
| 后端 | `codex app-server --stdio` |

```mermaid
flowchart LR
  UI["pc_client Electron"] -->|"stdio JSON-RPC"| Codex["codex app-server"]
```

关键约束：

- 必须走 JSON-RPC（`AppServerSession` + `ThreadTurnCoordinator`），保留 thread/turn、rollout、skills、MCP、沙箱等原生语义。
- **对话**绑定完整**运行环境**（目标）；今日至少已绑定 `threadId`。换档案/cwd 等环境时不得复用僵死 thread。
- **Codex app-server 进程重启后**，旧 `threadId` 不在新进程内存中；`startRuntime` / `stopRuntime` **必须清空所有会话的 `threadId`**，直接 `thread/start`，禁止对新进程盲目 `resume` 旧 id。
- 若仍持有 id（同进程内多轮）：发送前可 `thread/resume`；失败、`thread not found` 或 `no rollout found for thread` 时清空并 `thread/start` 重建。
- 实现：`AdditionalContextBuilder`、`ThreadTurnCoordinator`、`RuntimeSupervisor`、`JsonRpcClient`、`AppServerSession`。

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

实现：`pc_client/src/core/path_defaults.ts` → `detectDefaultCodexBinaryPath()`。  
设置页可改路径；文案须写明「codex_harness 构建产物」。

### 3.3 CODEX_HOME（二次开发隔离）

- 默认：`D:\code\codex_harness_client\runtime\codex-home`
- **禁止**与官方 `%USERPROFILE%\.codex` 混用
- 启动子进程时注入环境变量 `CODEX_HOME`
- 建议同时注入 `CODEX_INTERNAL_APP_SERVER_REMOTE_CONTROL_DISABLED=1`，避免远程控制干扰本地 stdio

### 3.3.1 模型提供商（客户端管理）

设置页维护提供商列表（预置 **Talkweb**、**DeepSeek**，可新增自定义）。每项含：显示名、`baseUrl`、API Key、默认模型、`wireApi`。供 Codex 使用（目标为按对话环境绑定）。

| 预置 | baseUrl | wireApi |
|------|---------|---------|
| `talkweb` | `https://llm.talkweb.com.cn/v1` | `responses` |
| `deepseek` | `https://api.deepseek.com` | `responses` |

- Key 与提供商列表只存 `APP_ROOT/mvp_chat_state_v2.json`，禁止写入仓库。
- 对话输入栏的模型列表与默认模型**必须**来自当前提供商，禁止静默改用其它提供商。
- 当前提供商 `wireApi` 必须为 `responses` 方可启动 Codex；否则启动失败并说明原因。
- 保存/切换时：把所有 `wireApi=responses` 的提供商同步进 `CODEX_HOME/config.toml`；写入当前 `model_provider` / `model`，并写入 `web_search = "live"`、`features.standalone_web_search = true`，以及各提供商 `supports_standalone_web_search = true`，使 Codex 能发出原生 `webSearch` 条目。
- 启动 Codex 子进程时注入当前提供商的 `env_key`（见设置/同步逻辑；DeepSeek 为 `DEEPSEEK_API_KEY`）。
- Codex 用当前提供商的 `baseUrl` + Key + 模型；`GET /models` 拉目录。DeepSeek 推荐如 `deepseek-flash` / `deepseek-v4-pro`。

Codex 默认模型为 `gpt-6.3-astra`（Talkweb）。客户端未指定时沿用 `config.toml`；显式选择优先。

### 3.4 启动与协议要点

启动参数：

```text
<codex.exe> app-server --stdio
```

握手与回合（无 `jsonrpc: "2.0"` 字段的行分隔 JSON-RPC）：

1. `initialize`（`clientInfo` + `capabilities.experimentalApi: true`）
2. 客户端通知 `initialized`
3. `thread/start`、`thread/resume` 的沙箱模式为 `workspace-write`（不提权：`windows.sandbox = unelevated`）。每轮 `turn/start` 的 `sandboxPolicy` 为 `workspaceWrite`，可写根是该对话 cwd，`networkAccess: true`（对齐常见 Codex workspace-write 联网能力）。`approvalPolicy` 为 `on-request`：沙箱内能完成的工具直接执行；要越出沙箱或索取额外权限时，引擎停住等用户。可选 `runtimeWorkspaceRoots` / `model` / `modelProvider`。
   - **`developerInstructions`（强制）**：无专家时 **不传该字段**，沿用 Codex 引擎自带系统指令与能力，**禁止**客户端自写默认人设（旧 `assistant.txt` 办公助手已废止）。仅当对话选定云端专家时，才注入「专家人设 + 极薄 document-edit 协议」；协议不得禁止引擎原生写文件 / 命令 / 联网。
4. `turn/start`：`threadId` + `input: [{type:text,...}]`，可选 `additionalContext`。回合进行中再发送走 `turn/steer`（`expectedTurnId` 为当前回合）。不能插话（例如压缩）时把这句排到本轮成功结束，再用新的 `turn/start` 发出。停止按钮发 `turn/interrupt`；若停止发生在 `turn/started` 之前，等到回合开始后再发一次。停止后排队内容回到输入框，不自动再跑。
5. 订阅通知：`item/agentMessage/delta`、`item/started`、`item/completed`、`item/commandExecution/outputDelta`、reasoning deltas、`turn/completed` 等。一条助手消息的文字还在流时，随后的工具、审批和提问先排上，这条文字完成后再按到达顺序出现。
6. 审批和提问是 JSON-RPC 请求，客户端停住回合等用户，不自动拒绝。命令与改文件回 `accept` / `decline` / `cancel`；`decline` 后回合继续，`cancel` 同时打断。额外权限同意则回传所请求的 profile，拒绝回空权限。`item/tool/requestUserInput` 回各题答案。Windows 自编译的 Codex 进程使用未打包运行时模式（`CODEX_WINDOWS_REGISTERED_CORE=0`）。

关键实现文件：

- `pc_client/src/main/runtime_supervisor.ts` — 子进程生命周期
- `pc_client/src/core/json_rpc_client.ts` — 行分隔 JSON-RPC
- `pc_client/src/main/app_server_session.ts` — thread/turn + 时间线映射
- `pc_client/src/main/codex_conversation.ts` — **对话深模块**：托管真实 Codex 进程，把回合事件流投影为时间线；UI 只消费 `TimelineItem` / `TurnPrompt`，不直接拼 JSON-RPC
- `pc_client/src/core/conversation_surface.ts` — 引擎时间线 → Codex 对话面投影（活动分层）
- `pc_client/src/core/file_citation.ts` / `file_delivery.ts` — 路径识别、打开路由、右侧交付汇聚
- `pc_client/src/main/app_store.ts` — 发送编排与运行时托管（接入深模块）

对话交付正确性以**真实 Codex `app-server` 事件流**的具体任务直播测试为准（`pc_client/tests/live/`），不是手写假事件。页面经渲染进程 Zustand → IPC → 主进程 `AppStore` → `CodexConversation` 接入，禁止在 UI 层直连 JSON-RPC。

协议权威源码（勿靠猜）：`D:\code\codex_harness\codex-rs\app-server-protocol\`。

---

## 4. 对话与文件交付 UI（Codex 对齐 · 2026-12 重建）

> **推翻旧设计**：不再使用「每条回复挂鸿蒙品牌头 + 工具卡/思考过程卡 + 右侧常驻 WYSIWYG 文档工作室」心智。  
> 对话面与右侧 **文件交付区** 按 Codex / 顶尖 Agent 产品重建；引擎账本仍是 `TimelineItem` 条目流，**UI 只消费投影**，禁止在 Widget 里再拼一套工具调试台。

### 4.1 对话面分层（强制）

| 层 | 内容 | 默认可见 |
|----|------|----------|
| **L0** | 用户话；过程说明（`commentary`）；终稿（`final_answer`）Markdown | 是 |
| **L1** | 活动摘要一行灰字（「编辑了 N 个文件，执行了 M 个命令，搜索了网络」） | 是（可点开） |
| **L2** | 短调用行（截断命令 / 文件名），点开 L1 后出现 | 否 |
| **L3** | 单条输出 / 推理正文 / 原始 diff | 否（点 L2 再开） |
| **L4** | 审批、改文件确认、向用户提问 | 占住输入区，不进气泡墙 |

规则：

- 引擎账本仍按条目保存；投影模块（`conversation_surface`）把工具与推理收成活动，**禁止**默认铺 PowerShell 框、「工具输出」卡、「思考过程」折叠条。
- 紧挨终稿前的活动挂在终稿块**内部**（正文之上），禁止飘在对话标题或整栏顶上。
- 过程说明与终稿之间的活动可单独成行，夹在两段正文中间。
- 无品牌头轰炸：终稿可有极轻身份行（产品名），过程说明与活动无头像。
- 复制 / 反馈等操作条只挂终稿。耗时（「已完成 1m12s」）只挂成功终稿。
- 回合进行中且无文字在流、无 L4 时，列表底显示「正在工作」。输入区回合中可用：有内容即插话，空则停止。
- 发起新一轮滚到最新；用户上滚后保留手动滚动。

### 4.2 文件识别与打开（强制）

识别来源（投影与交付区共用）：

1. Codex citation：`:codex-file-citation{path="…" line=? purpose="…"}`
2. `fileChange` 条目的 `paths`
3. 正文中的路径 / `` `path` `` / `path:line`（相对 **cwd** 解析）
4. 用户确认后的 `document-edit` 提案路径
5. 命令改文件结果中的路径，例如 `Update File: notes.txt`、`M notes.txt`

打开路由（对齐 Codex 官方演进）：

| 类型 | 行为 |
|------|------|
| 工作区内文本 / Markdown / 源码 / 常见配置 | **右侧文件交付区**预览，可编辑保存；支持行定位。代码按语言做语法高亮 |
| HTML | **右侧文件交付区**按网页效果预览，可切换查看源码 |
| Word（`.doc`、`.docx`）、Excel（`.xls`、`.xlsx`）、PowerPoint（`.ppt`、`.pptx`）、PDF | **右侧文件交付区**使用对应的成熟预览组件只读展示 |
| 图片、音频、视频 | **右侧文件交付区**使用浏览器原生媒体元素展示 |
| 压缩包 / 安装包等 | 资源管理器中显示（Reveal） |

相对路径相对该对话 cwd 规范化；禁止跟随 symlink 逃出工作区（解析失败则不可点）。Markdown `onTapLink` 与活动里的文件行共用同一打开入口。

### 4.3 右侧「文件交付区」（强制 · 替换旧文档工作室）

右侧栏不再是「常驻知识库 WYSIWYG 工作室」，而是 **本对话的文件交付与审查面**：

1. **文件标签**：本对话打开过的文件以顶部标签显示，Markdown 文件使用青绿色文档图标和白色「M」。标签标题省略扩展名。标签栏右侧为全屏和收起按钮。第二行显示完整文件名，右侧为上传、更多和黑色「分享」按钮。「+」菜单列出本对话出现过的改动文件、citation、用户打开过的文件，并可打开工作区文件。
2. **预览 / 轻编辑**：选中文本类文件后在交付区内预览；可切换编辑并保存（仍走原有落盘 / 云端版本约束）。回合结束或当前打开文件被改写后，交付区重新读盘刷新预览。文件名旁的预览图标切换预览与编辑。不同文件类型使用不同展示：Markdown 用 `react-markdown`；代码用 CodeMirror 和 `@codemirror/language-data` 按扩展名高亮；HTML 用受限的内嵌页面显示网页效果；Word 用 `@extend-ai/react-docx`；Excel 用 `@extend-ai/react-xlsx`；PowerPoint 用 `@extend-ai/react-pptx`；PDF 用 `react-pdf`（基于 Mozilla PDF.js）。Office 与 PDF 预览为只读，文件内容在本机解析。
3. **与对话联动**：点对话中的路径或活动里的「编辑 xxx」→ 打开交付区并聚焦该文件；有行号则定位。
4. **空态**：无交付物时说明「Agent 改动或引用的文件会出现在这里」，提供打开工作区文件入口。右侧文件栏默认关闭，只有用户主动打开时才显示。新建对话和切换对话后保持关闭。
5. 事实核验 / 扩写 / 语法打磨等选区能力挂在交付区预览选区上（仍经 Codex）。右侧打开的文件只用于预览和编辑，发送消息时**不**把其正文作为 `additionalContext.open_document` 交给 Codex。输入框也不显示右侧打开文件的文件名。用户要求**新建/输出文件**时走 Codex 原生写文件并出现在交付区。document-edit 仅用于用户明确要求提案确认后再改当前打开文档。用户通过输入框主动添加的附件仍经 `additionalContext.chat_attachments` 交给 Codex。

旧「中间文档工作室 + 大纲 + 重型 WYSIWYG 为中心」交互废止；实现上删除对旧路径的依赖，禁止双 UI 并存。

### 4.4 仍保留的业务约束

- **头脑风暴**：侧栏独立工作台（非聊天）；豆包 ASR + Codex Skill `brainstorm-minutes`；确认后写知识库 / 待办 / 资产。ASR Key 本地，禁止入库。
- **专家包 / 专家隔离 / 专家人设 / 对话内门禁**：驱动适配只随当前专家；有专家才注入 `developerInstructions`；无专家 = Codex 原生；门禁在时间线确认。
- 聊天附件 → cwd 下 `.chat-attachments/{对话id}/`；经 `additionalContext.chat_attachments` 只读交给引擎。
- 助手正文 **Markdown 渲染**；`document-edit` 提案确认后写入；选区引用规则不变。
- **禁止** `additionalContext` 里 `kind: application` 带 `name`；禁止 `kb_snippet_*` 那类 untrusted+name。
- 知识库只传库名和根路径，禁止用知识库路径顶替 cwd。
- 加载本地状态时清除消息上残留的 `running=true`。

### 4.5 实现锚点

- 投影：`pc_client/src/core/conversation_surface.ts`
- 文件引用：`pc_client/src/core/file_citation.ts`
- 交付汇聚：`pc_client/src/core/file_delivery.ts`
- 对话列表 UI：`pc_client/src/renderer/src/components/conversation/ConversationTurnList.tsx`
- 右侧交付 UI：`pc_client/src/renderer/src/components/delivery/FileDeliveryPane.tsx`
- 正确性以投影 / citation / delivery 的**单元测试**，以及真实 Codex 具体任务直播测试为准；必须观察 UI 与 Codex wire。UI 以当前 `mvp_chat` 为对照。页面经 IPC / `AppStore` 消费，禁止 UI 直连 JSON-RPC。

---

## 5. Agent 执行本领域任务时的检查清单

开工前确认：

1. [ ] 已读本文；未假设「系统已安装 Codex」
2. [ ] Codex 路径指向 `codex_harness` 构建产物；`CODEX_HOME` 指向本仓 `runtime/codex-home`
3. [ ] Codex 走 JSON-RPC（app-server）；保留 thread/turn/rollout/skills/MCP/沙箱原生语义
4. [ ] 协议字段以 `app-server-protocol` 为准；不确定时读源码或做 stdio 冒烟，不编造 method 名
5. [ ] 术语：档案 ≠ 引擎 ≠ 对话；**尽可能保留 Codex 核心能力**（thread/rollout/skills/MCP/沙箱），客户端不另造对抗性真源
6. [ ] 能力真源在云、经 Codex 原生机制加载；新对话按**运行环境**加载；项目/任务保持外围
7. [ ] 改完清理死代码；旧方案删除，禁止双路径残留
8. [ ] 验证：`pc_client` 下 `npm test`、`npm run dev` 窗口点检；具体任务必须用真实 Codex CLI 在真实 UI 上跑通，并对照 UI 与 Codex wire。UI 对照当前保留的 `mvp_chat`。

---

## 6. 变更规则

- 更新领域语言、路径、引擎形态、协议约束时：**先改本文**，再改代码与其它 docs，避免文档分叉。
- 与本文冲突的旧描述以本文为准并立即修正其它文档。
- 新增概念时必须先进入 §0 术语表，禁止同一事物多个名字长期并存（例如把引擎再叫成 Agent）。

## 7. 外围：项目与任务（非内核）

**项目 / 任务不属于对话域内核。** 它们通过独立的 `/api/work` 做经营协同（目标、领取、验收、资产）。后台节点只跑客户端内置、显式授权的结构化处理器，输入为版本化资料与已验收前序成果；不解释任意云端命令/路径/脚本；**不复用前台对话的 thread / 对话记录**。

与内核的唯一正当接点：

- 项目配置可**引用**档案已发布能力（Skill / 专家 / 连接器 ID）；
- 需要自然语言协助时，**另开或进入对话**，由该对话的运行环境 + 引擎执行。

细则见 [项目与任务](项目与任务.md)。
