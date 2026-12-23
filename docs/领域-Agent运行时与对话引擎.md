# 对话与 Agent 运行时

本文是本仓库对话、Codex、JSON-RPC、进程与路径约定的事实来源。涉及这些内容时先读本文，变更时先修订本文，再改代码和相关文档。业务概念见[业务领域模型](./业务领域模型.md)，项目状态转换见[业务流程与状态](./业务流程与状态.md)。技术状态不得直接推导员工任务的业务状态。

## 0. 对话与执行边界

| 对象 | 含义与边界 |
|---|---|
| Conversation | 一名员工在一个工作空间内的一场对话。可关联一个项目，在项目内可进一步关联一个任务。保存消息投影和可失效的 threadId。 |
| ConversationEnvironment | 这场对话的环境快照。包含工作目录、模型、能力与知识引用。业务选择与运行时实际授权的区别见[能力装配](./对话运行环境与能力装配设计.md)。 |
| RuntimeManager | 本地执行服务。负责进程复用、并发控制、回合归属、审批路由和退出清理。 |
| Thread | Codex 的上下文载体。对话同一时刻最多绑定一个有效 Thread，重建后可能先后使用多个 Thread。不同对话禁止共用。 |
| Turn / Item | 对话下面的两级。一个回合从一次正式请求到结束，包含多个消息、工具活动或文件修改等条目。插话可加入当前回合。界面将条目投影为时间线。 |
| 档案 / 引擎 | 档案是云端发布配置的单元。引擎是托管的自编译 Codex。专家配置、员工身份、引擎进程各自独立。 |
| 分组 / cwd | 分组是本机目录快捷方式。cwd 是本对话的工作目录。它们都不能证明云端项目归属或授权。 |

### 业务执行与技术执行

[业务领域模型](./业务领域模型.md)中的 Execution 记录一次工作尝试，可以由人、Agent 或程序完成。对话可以协助其中一段，也可以只用于讨论。一次 Execution 可以关联多轮对话，也可以完全没有对话。Turn 结束只报告本轮结果。

目标设计中，目标管理 Agent 根据事件或定时检查唤醒，在云端授权范围内规划和调度。RuntimeManager 只负责本地执行。拟将对话与自主执行共用的配置抽取为 ExecutionEnvironment，后台工作使用独立执行身份、环境和记录，不借用员工私有 Thread 或审批。当前客户端尚未实现该后台调度链路，现行前台协议保持不变。

## 1. 现行实现

在 `pc_client` 执行 `npm run dev` 启动支持界面热更新的 Electron 客户端。浏览器调试请执行 `npm run dev:browser`，访问 `http://localhost:5173/`。Vite 在本机 Node 进程中加载 `AppStore`，通过仅限本机同源的开发通道向 React 提供 `window.api` 和状态推送。桌面端仍通过 preload 和 IPC 访问同一组业务处理函数。两种模式共用本地数据，开发时只运行其中一种。

浏览器打开页面时不预启动引擎。发送对话时仍由 `RuntimeManager` 和 `RuntimeSupervisor` 管理自编译引擎，路径、协议和 `CODEX_HOME` 规则沿用下文。浏览器不直接访问 JSON-RPC，模型和语音密钥留在本机服务。

- 侧栏按对话 ID 校验当前成员和工作空间归属后执行重命名、置顶或删除。删除仅移除本地对话记录和草稿，释放空闲会话，保留工作目录和文件。运行中禁止删除。
- `Conversation` 持有归属（员工 ID、工作空间、可选项目和任务）、消息、threadId 与一份 `ConversationEnvironment`。历史记录首次加载按原 cwd、专家和当前默认模型迁移，旧进程的 threadId 失效。按平台地址、工作空间和员工 ID 隔离对话。无归属的历史记录不会自动分配给登录员工。
- 环境保存 cwd、提供商 ID、模型、知识库引用、专家配置、本地 Skill 根以及项目的专家、Skill、连接器引用。密钥仅在进程启动时从本机配置解析。已有消息的 cwd 保持固定。交付区读取、打开、保存、定位文件时携带发起请求的对话 ID，主进程拒绝已切换对话的请求，按该对话 cwd 校验文件路径。每轮使用该对话的配置，项目对话重新校验成员和任务归属。云端能力引用不授予执行权限。
- `RuntimeManager` 按对话托管独立的前台执行实例。同一对话内按回合推进，不同工作目录可并行，重叠目录排队。运行、排队、提问、停止和释放按对话隔离，每次操作，绑定 conversationId 和本次运行 ID。排队消息进入下一回合时分配新的运行 ID，旧回合的操作随之失效。进程兼容时复用，不兼容时先释放再启动并清理失效 Thread。插话、停止、审批按归属校验。切换页面不改变执行归属。结束事件按 threadId 和 turnId 匹配，进程退出或回合失败也要释放占用。
- 系统提示词：无专家时不传 `developerInstructions`（Codex 原生）；有专家时使用已有的专家提示词或角色兜底文案，加极薄的 `protocol.txt`。
- 已有专家快照可注入提示词并注册本地 Skill 根。云端专家包同步、按员工授权的 MCP 网关和知识库同步仍待接入。
- Codex rollout 保存执行轨迹，SQLite 用于索引。UI 消息仅是本地投影。目前重启后可看历史，但新 Thread 不会自动得到前文。恢复旧上下文须另行验证绑定与权限。
- 项目和任务可以显式创建关联对话。项目首次使用时要单独选择工作目录，之后只从同项目已有对话继承默认目录。关联对话按当前成员及工作空间校验，前台执行不改任务状态。

员工登录只提交用户名和密码，不携带空间编号。服务端验证后返回唯一匹配的员工和所属空间编号；多个空间的凭据完全相同时拒绝登录并提示联系管理员。后续请求使用服务端返回的空间编号。客户端仅在登录成功后切换空间，对话按空间和员工身份隔离。系统管理员可在控制台切换目标空间，空间管理员管理本空间全部项目，项目负责人和获授权的项目管理员管理指定项目，普通员工仅访问参与的项目。团队项目的 canManage 由服务端判定，允许管理资产、授权和验收，不改变开发与测试的分工。项目授权、角色和创建权限变更只撤销限时会话。桌面端保持登录，每次请求按最新权限校验。客户端的项目全部来自云端团队。员工通过 `/api/work/team` 请求 `list`，限定 `scope: member`。仅返回本人担任负责人、开发、测试、指定项目管理员或列入成员名单的项目。空间管理权和 canManage 标志本身不构成成员关系。没有员工会话时不请求项目。停用、重置密码或明确撤销会话时清除全部旧会话。

### 生命周期与数据边界

- 启动桌面窗口时可按设置预热。浏览器通过 Vite 本机服务按需启动。使用同一套 [handlers](../pc_client/src/main/handlers.ts) 和 [RuntimeManager](../pc_client/src/main/runtime_manager.ts)。退出时停止子进程，释放 RPC、待审批和前台占用。
- 并行实例共享仓库指定的 CODEX_HOME，串行化配置写入与引擎初始化。每个实例独占监督器、RPC 和 Thread 归属，禁止为重置一场对话清空其他对话。工作目录锁覆盖前后台作业和手动写入。
- 进程兼容性依据引擎路径、CODEX_HOME、提供商及凭证、平台、工作空间、成员、项目和额外 Skill 目录。复用进程仍需按对话绑定 Thread。共享目录中的文件对使用该目录的对话可见，Thread 隔离不能代替文件隔离。
- 保留 Codex 的原生工具循环、Skill 发现、沙箱、审批和账本。禁止二次实现推理循环、直接改写引擎库表或将后台自动领取任务接入个人对话 Thread。[本地存储与目录设计](./本地存储与目录设计.md) 规定各类数据的位置。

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

- 必须走 JSON-RPC（`AppServerSession` + `RuntimeManager`），保留 thread/turn、rollout、skills、MCP、沙箱等原生语义。
- **对话**绑定完整**运行环境**（目标）；现已保存本地环境快照。换档案/cwd 等环境时不得复用僵死 thread。
- **Codex app-server 进程重启后**，旧 `threadId` 不在新进程内存中；`startRuntime` / `stopRuntime` **必须清空所有会话的 `threadId`**，直接 `thread/start`，禁止对新进程盲目 `resume` 旧 id。
- 若仍持有 id（同进程内多轮）：发送前使用 `thread/resume`；仅遇到 `thread not found` 或 `no rollout found for thread` 时清空并 `thread/start` 重建。其他错误向上报告。
- 实现：`AdditionalContextBuilder`、`RuntimeManager`、`RuntimeSupervisor`、`JsonRpcClient`、`AppServerSession`。

---

## 3. Codex：自编译产物（强制）

### 3.1 是什么 / 不是什么

- **是**：旁路仓库 `codex_harness` 用 cargo 编出来的 `codex.exe`。
- **不是**：本机 PATH / `where codex` / WindowsApps 官方 Codex / `%USERPROFILE%\.codex` 里的安装版。

探测与默认路径**禁止**调用 `where`/`which` 找系统 `codex`。

### 3.2 默认可执行文件候选（按序）

首先检查安装目录、进程当前目录下的 `engine/codex.exe` 随包自编译产物，再使用以下开发路径。相对路径以进程当前目录为准。

1. `D:\code\codex_harness\codex-rs\target\debug\codex.exe`
2. `D:\code\codex_harness\codex-rs\target\release\codex.exe`
3. `../codex_harness/codex-rs/target/debug/codex.exe`
4. `../codex_harness/codex-rs/target/release/codex.exe`

实现：`pc_client/src/core/path_defaults.ts` → `detectDefaultCodexBinaryPath()`。  
设置页可改路径；文案须写明「codex_harness 构建产物」。

### 3.3 CODEX_HOME（二次开发隔离）

- 默认：`D:\code\codex_harness_client\runtime\codex-home`
- **禁止**与官方 `%USERPROFILE%\.codex` 混用
- 启动子进程时注入环境变量 `CODEX_HOME`
- 同时注入 `CODEX_INTERNAL_APP_SERVER_REMOTE_CONTROL_DISABLED=1`，避免远程控制干扰本地 stdio

### 3.3.1 模型提供商（客户端管理）

提供商配置预置 Talkweb 和 DeepSeek。每项含：显示名、`baseUrl`、API Key、默认模型、`wireApi`。供 Codex 使用，按对话环境绑定。

| 预置 | baseUrl | wireApi |
|------|---------|---------|
| `talkweb` | `https://llm.talkweb.com.cn/v1` | `responses` |
| `deepseek` | `https://api.deepseek.com` | `responses` |

- Key 与提供商列表只存 `APP_ROOT/mvp_chat_state_v2.json`，禁止写入仓库。
- 对话输入栏的模型列表与默认模型**必须**来自当前提供商，禁止静默改用其它提供商。
- 当前提供商 `wireApi` 必须为 `responses` 方可启动 Codex；否则启动失败并说明原因。
- 启动新引擎进程前：把所有 `wireApi=responses` 的提供商同步进 `CODEX_HOME/config.toml`；写入当前 `model_provider` / `model`，并写入 `web_search = "live"`、`features.standalone_web_search = true`，以及各提供商 `supports_standalone_web_search = true`，使 Codex 能发出原生 `webSearch` 条目。
- 启动 Codex 子进程时注入当前提供商的 `env_key`（见设置/同步逻辑；DeepSeek 为 `DEEPSEEK_API_KEY`）。
- 当前提供商缺失或不支持时拒绝执行。默认模型取自该提供商，回合优先使用对话显式选择的模型。

### 3.4 启动与协议要点

启动参数：

```text
<codex.exe> app-server --stdio
```

协议约定与目标行为（无 `jsonrpc: "2.0"` 字段的行分隔 JSON-RPC）：

1. `initialize`（`clientInfo` + `capabilities.experimentalApi: true`）
2. 客户端通知 `initialized`
3. `thread/start`、`thread/resume` 的沙箱模式为 `workspace-write`（不提权：`windows.sandbox = unelevated`）。每轮 `turn/start` 的 `sandboxPolicy` 为 `workspaceWrite`，可写根是该对话 cwd，`networkAccess: true`（对齐常见 Codex workspace-write 联网能力）。`approvalPolicy` 为 `on-request`：沙箱内能完成的工具直接执行；要越出沙箱或索取额外权限时，引擎停住等用户。可选 `runtimeWorkspaceRoots` / `model` / `modelProvider`。
   - **`developerInstructions`（强制）**：无专家时 **不传该字段**，沿用 Codex 引擎自带系统指令与能力，**禁止**客户端自写默认人设（旧 `assistant.txt` 办公助手已废止）。仅当对话选定专家时，才注入「专家人设 + 极薄 document-edit 协议」；协议不得禁止引擎原生写文件 / 命令 / 联网。
4. `turn/start`：`threadId` + `input: [{type:text,...}]`，可选 `additionalContext`。回合进行中再发送走 `turn/steer`（`expectedTurnId` 为当前回合）。不能插话（例如压缩）时把这句排到本轮成功结束，再用新的 `turn/start` 发出。停止按钮发 `turn/interrupt`；若停止发生在 `turn/started` 之前，等到回合开始后再发一次。停止后排队内容回到输入框，不自动再跑。
5. 订阅通知：`item/agentMessage/delta`、`item/started`、`item/completed`、`item/commandExecution/outputDelta`、reasoning deltas、`turn/completed` 等。一条助手消息的文字还在流时，随后的工具、审批和提问先排上，这条文字完成后再按到达顺序出现。
6. 审批和提问是 JSON-RPC 请求，客户端停住回合等用户，不自动拒绝。命令与改文件回 `accept` / `decline` / `cancel`；`decline` 后回合继续，`cancel` 同时打断。额外权限同意则回传所请求的 profile，拒绝回空权限。`item/tool/requestUserInput` 应回各题答案，当前表单尚未实现完整作答。Windows 自编译的 Codex 进程使用未打包运行时模式（`CODEX_WINDOWS_REGISTERED_CORE=0`）。

关键实现文件：

- `pc_client/src/main/runtime_supervisor.ts` — 子进程生命周期
- `pc_client/src/core/json_rpc_client.ts` — 行分隔 JSON-RPC
- `pc_client/src/main/app_server_session.ts` — thread/turn + 时间线映射
- `pc_client/src/main/runtime_manager.ts` — 托管真实 Codex 进程，把回合事件流投影为时间线；UI 只消费 `TimelineItem` / `TurnPrompt`，不直接拼 JSON-RPC
- `pc_client/src/core/conversation_surface.ts` — 引擎时间线 → Codex 对话面投影（活动分层）
- `pc_client/src/core/file_citation.ts` / `file_delivery.ts` — 路径识别、打开路由、右侧交付汇聚
- `pc_client/src/main/app_store.ts` — 发送编排与运行时托管（通过 RuntimeManager 按对话执行）

对话交付正确性以**真实 Codex `app-server` 事件流**的具体任务直播测试为准（`pc_client/tests/live/`），不是手写假事件。桌面端经 Zustand → IPC → 主进程 `AppStore` → `RuntimeManager` 接入，禁止在 UI 层直连 JSON-RPC。

协议权威源码（勿靠猜）：`D:\code\codex_harness\codex-rs\app-server-protocol\`。

---



## 4. 对话与交付的交互约定

以下是交互要求。功能是否已接入见[现状与验收](./实现差距与验收.md)。同一任务下可以单独命名、打开多场对话。对话入口称“新建对话”，任务入口管理真实指派。显示项目、任务及本轮可用能力，尚未加载的能力不得标为可用。工作目录尚未选择时应提供同名入口。分组可搜索、新建或关联已有文件夹。

### 4.1 对话面分层（强制）

| 层 | 内容 | 默认可见 |
|----|------|----------|
| **L0** | 用户话、终稿（`final_answer`）Markdown，尚无终稿时展示最近一条过程说明 | 是 |
| **L1** | 一行灰字显示活动摘要。成功终稿有耗时则用「已完成 15s」作为入口，展开后显示文件、命令和搜索计数 | 有明细时可展开 |
| **L2** | 短调用行（截断命令 / 文件名），点开 L1 后出现 | 否 |
| **L3** | 单条输出 / 推理正文 / 原始 diff | 否（点 L2 再开） |
| **L4** | 审批、改文件确认、向用户提问 | 占住输入区，不进气泡墙 |

规则：

- 引擎账本仍按条目保存；投影模块（`conversation_surface`）把工具与推理收成活动，**禁止**默认铺 PowerShell 框、「工具输出」卡、「思考过程」折叠条。
- 同一轮的过程说明、命令与文件改动按发生顺序收在终稿上方同一个入口中。展开后可查看过程说明、执行明细和文件。推理条目不单独显示「已完成工作」。
- 用户消息、状态提示和终稿各自划定边界。没有终稿时保留最新说明，不能把中断或报错前的执行记录并入下一轮。
- 按 WorkBuddy 桌面端的具体对话布局，用户消息用右对齐浅灰气泡，终稿以小图标和本平台名称开头，过程说明与活动无头像。
- 复制 / 反馈等操作条只挂终稿。耗时（「已完成 1m12s」）只挂成功终稿，从本回合发起到成功结束计时。带执行明细但耗时记为零时显示活动摘要，避免旧记录误报整轮耗时。
- 回合进行中且无文字在流、无 L4 时，列表底显示「正在工作」。输入区回合中可插话，独立停止按钮保留草稿，中文选词不触发发送。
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

相对路径相对该对话 cwd 规范化；禁止跟随 symlink 逃出工作区（解析失败则不可点）。Markdown 链接 与活动里的文件行共用同一打开入口。

### 4.2.1 导航与键盘

客户端 UI 遵循 [AGENTS.md 第三节](../AGENTS.md) 的桌面端验收约定。云端管理台按独立的共享组件和桌面浏览器规范验收。“我的任务”将待处理与等待前置工作分开。列表或侧栏点击具体任务时，项目详情打开「任务」并定位对应工作项。项目对话标题可返回其所属任务。桌面客户端启动时恢复系统加密保存的员工会话，并向服务端刷新账号信息。没有员工会话时只显示登录页，点击「登录」打开员工登录弹窗，登录成功后进入工作台。设置中的「主动退出」、项目页退出账号或团队接口确认会话失效时回到登录页。保存本机配置不改变登录状态。桌面端使用 Electron safeStorage 加密保存令牌与账号摘要，不保存密码。桌面员工会话无固定期限，重启和临时断网保留登录，主动退出或服务端撤销时清除。浏览器开发版仅在进程内保留会话。创建权限随账号校验。项目详情固定为「动态、计划、任务、资产」。默认展示项目事件和进度。「计划」展示云端计划项，尚无单列计划项时根据云端阶段任务显示进度。「任务」保留授权、执行、交付与验收。页头提供「发起项目对话」，各页签共用可收起的项目配置栏。任务对话仍只对受派人开放。菜单和 Alt + N 新建对话后直接进入输入区。运行环境、交付与文件属于当前对话，按 Escape 可以关闭浮层。只在文件编辑区提供可用的保存操作。

桌面版参考 WorkBuddy 的导航密度、排版、输入框与菜单样式。保留原有项目、任务、资料库和头脑风暴流程。选择提示词只写入草稿，权限入口展示当前实际运行环境。

### 4.3 右侧文件交付区

项目「资产」与对话交付区共用文档预览组件。项目仍由云端团队及成员关系确定。资产按平台、空间、员工和项目隔离，前台只读写本机目录与正文。每次修改先将正文、目录和待同步操作持久化，成功后立即返回。独立后台任务按项目顺序推送，按版本下载缺少或更新的正文。首次未下载的文件显示等待同步。断网和重启保留已落盘内容与队列，恢复员工会话后可用上次确认的成员项目，联网重新核验权限，撤权或退出后停止对应同步和访问。重复推送按客户端和序号去重，出现冲突时保留本地修改并提示，不静默覆盖云端或本地。确认处理冲突后，先在本机备份该项目待同步的各版正文，再按云端目录恢复同步。项目资产不通过当前对话的工作目录打开，也不自动传入模型。项目成员可读，有管理权的成员可新建文件夹和 Markdown、确认上传、按版本保存 Markdown。文件树支持右键在指定文件夹内新建文档和文件夹、拖动文件或整个文件夹进行同级排序或跨目录移动、确认后删除文件或整个文件夹。放在文件夹中部可移入，放在行上沿或下沿可插到该项前后，放在「全部文件」可移回根目录。移动保留子树和正文版本，禁止移入自身、下级目录或存在同名项的目录。本机和云端各自原子更新父目录与目标顺序，后台同步时校验原位置和目标目录内容。删除前核对目标及所有后代的编号与版本，目录内容有变化时拒绝删除。搜索结果不提供排序。资产页的 Markdown 按需加载 Milkdown。左侧按标题层级导航，右侧直接编辑或阅读正文，目录随标题变化。具有项目管理权的成员可通过工具栏、粘贴或拖放插入 PNG、JPEG、GIF 和 WebP 图片。图片以内嵌数据随 Markdown 一起保存和下载，整份文档上限为 10 MB。显示正文时不自动请求外部图片或读取本机路径。其他成员只读。共享预览组件提供可收起的目录，PDF 按书签、Word 按标题、PowerPoint 按幻灯片、Excel 按可见工作表导航。缺少书签或标题时支持按页定位。

右侧栏供本对话预览、编辑和审查交付文件。首次打开时与对话等宽，拖动分隔线后沿用用户设置。文件标签和对话标题同高，工作区文件与运行环境入口放在同一栏。

1. **文件标签**：本对话打开过的文件以顶部标签显示，Markdown 文件使用青绿色文档图标和白色「M」。Word 在终稿引用、文件标签、标题和打开列表统一用蓝色 W 图标。终稿独立成段的 Word 文件显示文件名、类型与预览入口。标签标题省略扩展名。标签栏右侧为全屏和收起按钮。第二行显示完整文件名。复制路径必须明确标为复制路径，只有实际完成受控发布才可称为分享。「+」菜单列出本对话出现过的改动文件、citation、用户打开过的文件，并可打开工作区文件。
2. **预览 / 轻编辑**：选中文本类文件后在交付区内预览；可切换编辑并保存（仍走原有落盘 / 云端版本约束）。回合结束或当前打开文件被改写后，交付区重新读盘刷新预览。文件名旁的预览图标切换预览与编辑。不同文件类型使用不同展示：Markdown 用 `react-markdown`；代码用 CodeMirror 和 `@codemirror/language-data` 按扩展名高亮；HTML 用受限的内嵌页面显示网页效果；Word 用 `@extend-ai/react-docx`；Excel 用 `@extend-ai/react-xlsx`；PowerPoint 用 `@extend-ai/react-pptx`；PDF 用 `react-pdf`（基于 Mozilla PDF.js）。Office 与 PDF 预览为只读，文件内容在本机解析。Word 的预览模块与表格、演示文稿分开加载。可在空闲时准备本地预览代码，用户打开后才读取文档，优先显示正文，后续完成精确分页。
3. **与对话联动**：点对话中的路径或活动里的「编辑 xxx」→ 打开交付区并聚焦该文件，有行号则定位。正文链接打开分栏后应保持在可视范围内。
4. **空态**：无交付物时说明「Agent 改动或引用的文件会出现在这里」，提供打开工作区文件入口。右侧文件栏默认关闭，只有用户主动打开时才显示。新建对话和切换对话后保持关闭。
5. 事实核验 / 扩写 / 语法打磨等选区能力挂在交付区预览选区上（仍经 Codex）。右侧打开的文件只用于预览和编辑，发送消息时**不**把其正文作为 `additionalContext.open_document` 交给 Codex。输入框也不显示右侧打开文件的文件名。用户要求**新建/输出文件**时走 Codex 原生写文件并出现在交付区。document-edit 仅用于用户明确要求提案确认后再改当前打开文档。用户通过输入框主动添加的附件仍经 `additionalContext.chat_attachments` 交给 Codex。

### 4.4 上下文规则

- 专家专属流程仅在当前对话加载相应专家且获得授权时启用。例如驱动适配的确认操作必须留在该对话内。

- 附件副本位于该对话 cwd 下的 `.chat-attachments/{conversationId}/`，引用经 `additionalContext.chat_attachments` 传递。知识库只传授权引用，不能顶替 cwd。项目和任务描述作为 `project_context` 的不可信内容传入。
- `kind: application` 禁带 `name`。`untrusted` 名称须满足 [AdditionalContextBuilder](../pc_client/src/core/additional_context_builder.ts) 的约束，禁止 `kb_snippet_*`。会议转录和知识正文不能提升为专家指令。
- 头脑风暴是独立的会议工作台。新建时项目可选，记录按平台、空间和员工保存在本机。旧版无归属记录沿用本机历史列表，已入库原件只读。只有用户主动开始录音才打开麦克风并向豆包 ASR 发送音频，停止或离开时结束转录。可以直接录入文字。
- 用户点击整理时，RuntimeManager 用单独的临时工作目录和只读 Thread 执行随包的 `brainstorm-minutes`，关闭沙箱联网和网页搜索。转录只作为 `meeting_transcript` 不可信上下文，禁止沿用个人对话、草稿和知识库。结果保存在本机，行动项由人核对。关联项目、勾选建议和整理完成均不代表发布纪要或创建正式计划。正式审核与发布的目标见[业务流程与状态](./业务流程与状态.md#会议审核)。

### 4.5 鸿蒙适配试点

云端按项目成员和任务职责返回可用能力。开发任务仅用项目指定的 ArkUI / ArkTS 开发 Agent、适配技能和工程查询工具。测试及验收任务仅用真机核验技能。项目级对话使用本人在本项目各职责的并集。每轮开始时重新计算范围，和创建时不一致就要求重新开对话。专家指令与技能内容使用本地随版本分发的受控资源，远程项目描述和测试记录作为不可信上下文。

项目创建时选用随客户端发布的 v1 能力包。项目负责人可在项目内停用或重新启用，云端将决定写入事件并更新项目修订号。停用期间禁止新开项目回合或领取适配作业。已经启动的执行在下一次授权检查时停止，已上传成果和验收记录继续可查。恢复后需重新授权被暂停的作业。每次启动记录实际选用的版本和任务范围。

本地作业在员工选择的工程调用项目查询、构建与摘要核对工具。成功时只上报运行标识和安装包摘要。选择共享时先在本机匹配该摘要，员工确认后再校验并上传，服务端再次比对本次构建。测试记录和证据跟随具体送测版本，验收以当前版本为准。

## 5. 验证与变更

先核对自编译路径和 CODEX_HOME。加载本地状态时清理残留 running 标志。修改后清理过期路径、更新引用，在 pc_client 运行 `npm test` 和 `npm run dev`。涉及真实回合须用自编译 Codex 在真实界面验证，并比对 UI、事件流与文件结果。覆盖正常完成、主动停止、校验失败、过期审批、进程退出和切换对话。测试替身只验证局部逻辑，不能作为端到端通过的证据。
